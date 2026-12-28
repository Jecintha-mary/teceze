from datetime import datetime, time, timedelta
from functools import lru_cache
from heapq import merge
from inspect import signature

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit
from frappe.utils import cint, get_datetime, getdate, strip_html_tags, today
from pypika import Order
from pypika.functions import Coalesce

DOCTYPE = "Lead"
SOURCES = {
    "sales": "custom_activity_table",
    "marketing": "custom_marketing_side_activity",
}
CATEGORIES = ("Call", "Email", "Message", "Meeting", "Visit", "Proposal")
PERIODS = {"today": 1, "7": 7, "30": 30, "90": 90, "all": None}
DETAIL_FIELDS = (
    "subject", "description", "email_subject", "call_outcome",
    "call_duration_minutes", "message_channel", "meeting_mode",
    "visit_location", "proposal_reference", "is_followup",
    "is_follow_completed", "follow_up_date",
)
PAGE_SIZE = 30
BATCH_SIZE = 60
MAX_SCAN = 1500

RATE_LIMIT = {"limit": 60, "seconds": 60}
if "user_based" in signature(rate_limit).parameters:
    RATE_LIMIT.update(ip_based=False, user_based=True)


def readable(meta, fieldname, levels):
    df = meta.get_field(fieldname)
    if not df or df.get("is_virtual"):
        return False
    if frappe.session.user == "Administrator":
        return True
    # Conservatively omit masked data for non-Administrator accounts.
    return not cint(df.get("mask")) and (
        not cint(df.permlevel) or cint(df.permlevel) in levels
    )


def source_configs(meta, levels, source):
    configs = {}
    for key, fieldname in SOURCES.items():
        if source != "all" and source != key:
            continue
        df = meta.get_field(fieldname)
        if not readable(meta, fieldname, levels):
            continue
        if df.fieldtype != "Table" or not df.options:
            frappe.throw(_("Invalid Lead activity table configuration."))
        child_meta = frappe.get_meta(df.options)
        if not child_meta.istable:
            frappe.throw(_("Activity source must be a child table."))
        if not all(readable(child_meta, field, levels)
                   for field in ("activity_type", "activity_date")):
            continue
        configs[key] = (fieldname, child_meta)
    return configs


def parse_cursor(cursor, start, end):
    if not cursor:
        return None
    try:
        value = frappe.parse_json(cursor) if isinstance(cursor, str) else cursor
        if not isinstance(value, dict):
            raise ValueError
        name, source, stamp = value["name"], value["source"], value["date"]
        if (not isinstance(name, str) or not 1 <= len(name) <= 140
                or source not in SOURCES or not isinstance(stamp, str)
                or len(stamp) > 32):
            raise ValueError
        stamp = datetime.fromisoformat(stamp)
        if stamp.tzinfo or (start and stamp < start) or (end and stamp >= end):
            raise ValueError
        return stamp, source, name
    except (ValueError, TypeError, KeyError, OverflowError):
        frappe.throw(_("Invalid activity cursor."))


def candidates(source, config, permitted, category, start, end, cursor):
    fieldname, meta = config
    a = frappe.qb.DocType(meta.name)
    stamp = Coalesce(a.activity_date, a.creation)
    query = (frappe.qb.from_(a)
             .select(a.name, a.parent, stamp.as_("event_date"))
             .where((a.parenttype == DOCTYPE)
                    & (a.parentfield == fieldname)
                    & (a.docstatus < 2)
                    & a.parent.isin(permitted)))
    if start:
        query = query.where(stamp >= start)
    if end:
        query = query.where(stamp < end)
    if category:
        query = query.where(a.activity_type == category)
    if cursor:
        before, last_source, last_name = cursor
        if source == last_source:
            query = query.where(
                (stamp < before) | ((stamp == before) & (a.name < last_name))
            )
        elif source < last_source:
            query = query.where(stamp <= before)
        else:
            query = query.where(stamp < before)

    query = query.orderby(stamp, order=Order.desc).orderby(a.name, order=Order.desc)
    batch_query = query
    while True:
        rows = batch_query.limit(BATCH_SIZE).run(as_dict=True)
        for row in rows:
            yield dict(row, source=source, event_date=get_datetime(row["event_date"]))

        if len(rows) < BATCH_SIZE:
            return
        last = rows[-1]
        before = get_datetime(last["event_date"])
        batch_query = query.where(
            (stamp < before) | ((stamp == before) & (a.name < last["name"]))
        )


def text_value(value, limit=5000):
    return strip_html_tags(str(value))[:limit] if value is not None else ""


def payload(candidate, doc, config, category, start, end):
    fieldname, child_meta = config
    levels = set(doc.get_permlevel_access("read"))
    if not readable(doc.meta, fieldname, levels):
        return None
    if not all(readable(child_meta, field, levels)
               for field in ("activity_type", "activity_date")):
        return None

    row = next((row for row in doc.get(fieldname) or []
                if row.name == candidate["name"]), None)
    if row is None or cint(row.docstatus) >= 2:
        return None
    kind = row.get("activity_type")
    raw_date = row.get("activity_date") or row.creation
    if not raw_date:
        return None
    stamp = get_datetime(raw_date)
    if (category and kind != category) or (start and stamp < start) or (end and stamp >= end):
        return None
    # Do not display a changed record with an inconsistent pagination key.
    if stamp != candidate["event_date"]:
        return None

    result = {
        "name": row.name,
        "lead": doc.name,
        "lead_name": (text_value(doc.get("lead_name"), 250)
                      if readable(doc.meta, "lead_name", levels) else ""),
        "company": (text_value(doc.get("custom_client_company"), 250)
                    if readable(doc.meta, "custom_client_company", levels) else ""),
        "source": candidate["source"],
        "activity_type": kind or "Activity",
        "event_date": stamp.isoformat(sep=" "),
        "recorded_by": row.owner,
    }
    for field in DETAIL_FIELDS:
        if readable(child_meta, field, levels):
            value = row.get(field)
            if field in ("is_followup", "is_follow_completed"):
                result[field] = cint(value)
            elif field == "follow_up_date":
                result[field] = str(value) if value else ""
            else:
                result[field] = text_value(value)
    return result


@frappe.whitelist(methods=["POST"])
@rate_limit(**RATE_LIMIT)
def get_activities(source="all", category="", period="today", cursor=None):
    if (not all(isinstance(v, str) for v in (source, category, period))
            or source not in ("all", *SOURCES)
            or category not in ("", *CATEGORIES)
            or period not in PERIODS):
        frappe.throw(_("Invalid activity filters."))

    frappe.has_permission(DOCTYPE, "read", throw=True)
    meta = frappe.get_meta(DOCTYPE)
    levels = set(meta.get_permlevel_access("read", user=frappe.session.user))
    configs = source_configs(meta, levels, source)

    days = PERIODS[period]
    end = datetime.combine(getdate(today()) + timedelta(days=1), time.min) if days else None
    start = end - timedelta(days=days) if days else None
    cursor = parse_cursor(cursor, start, end)

    if not configs:
        return {"rows": [], "cursor": None}

    # SQL restricts candidate parents; actual document access is checked again below.
    permitted = frappe.qb.get_query(
        DOCTYPE, fields=["name"], filters={"docstatus": ["<", 2]},
        ignore_permissions=False, distinct=True,
    )

    @lru_cache(maxsize=32)
    def read_lead(name):
        previous = frappe.flags.get("mute_messages")
        try:
            frappe.flags.mute_messages = True
            doc = frappe.get_doc(DOCTYPE, name)
            if cint(doc.docstatus) >= 2 or not doc.has_permission("read"):
                return None
            doc.apply_fieldlevel_read_permissions()
            return doc
        except (frappe.DoesNotExistError, frappe.PermissionError):
            return None
        finally:
            frappe.flags.mute_messages = previous

    streams = [
        candidates(key, cfg, permitted, category, start, end, cursor)
        for key, cfg in configs.items()
    ]

    rows = []
    for scanned, candidate in enumerate(
        merge(*streams, key=lambda r: (r["event_date"], r["source"]), reverse=True), 1
    ):
        if scanned > MAX_SCAN:
            frappe.throw(_("Choose a shorter activity period or a specific source."))
        doc = read_lead(candidate["parent"])
        if doc is None:
            continue
        result = payload(candidate, doc, configs[candidate["source"]], category, start, end)
        if result is not None:
            rows.append(result)
        if len(rows) > PAGE_SIZE:
            break

    # A cursor is issued only from a returned, permitted activity.
    next_cursor = None
    if len(rows) > PAGE_SIZE:
        rows = rows[:PAGE_SIZE]
        last = rows[-1]
        next_cursor = {"name": last["name"], "source": last["source"],
                       "date": last["event_date"]}
    return {"rows": rows, "cursor": next_cursor}
