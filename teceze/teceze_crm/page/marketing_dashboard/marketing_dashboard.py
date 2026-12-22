from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from inspect import signature

import frappe
from frappe import _
from frappe.model.base_document import get_controller
from frappe.model.document import Document
from frappe.rate_limiter import rate_limit
from frappe.utils import cint, getdate, today
from pypika import Case
from pypika.functions import Count, Date, Sum

DOCTYPE = "Lead"
CAMPAIGN = "custom_campaign"
CAMPAIGN_DOCTYPE = "Campaign"
SPEND_CURRENCY = "USD"
CAMPAIGN_FIELDS = ("custom_date", "custom_channel", "custom_spends")
SOURCE = "custom_lead_source_"
STAGE = "custom_lead_stage"
STATUS = "status"

# Current stage or a later stage counts toward the funnel.
MQL_STAGE = "MQL - Marketing Qualified"
SAL_STAGE = "SAL - Sales Acceptance"
SQL_STAGE = "SQL - Sales Qualified"
CONVERTED_STAGE = "Converted"
CONVERTED_STATUS = "Converted"
# Exclusive groups: each lead belongs to exactly one group.
STAGE_GROUPS = {
    "early": ("New", "Prospect", "Assigned", "Contacted"),
    "mql_only": (MQL_STAGE,),
    "sal_only": (SAL_STAGE,),
    "sql_only": (SQL_STAGE,),
    "disqualified": ("Disqualified",),
    "archived": ("Archived",),
}
STAGE_LOOKUP = {
    stage: key for key, stages in STAGE_GROUPS.items() for stage in stages
}
METRICS = ("leads", *STAGE_GROUPS, "converted", "other")
MAX_GROUPS = 10000
MAX_PERMISSION_CANDIDATES = 5000
BATCH_SIZE = 200

# Prefer per-user throttling where the installed Frappe supports it.
RATE_LIMIT = {"limit": 20, "seconds": 60}
if "user_based" in signature(rate_limit).parameters:
    RATE_LIMIT.update(ip_based=False, user_based=True)


def has_document_rules(doctype):
    if frappe.session.user == "Administrator":
        return False

    hooks = frappe.get_hooks("has_permission") or {}
    return bool(
        hooks.get(doctype)
        or hooks.get("*")
        or getattr(get_controller(doctype), "has_permission", None)
        is not getattr(Document, "has_permission", None)
    )


def can_read_fields(doctype, fields):
    if not frappe.has_permission(doctype, "read"):
        return False

    meta = frappe.get_meta(doctype)
    for field in fields:
        df = meta.get_field(field)
        if not df or cint(df.permlevel) or cint(df.get("mask")):
            return False
    return True


def check_access():
    if not can_read_fields(DOCTYPE, (CAMPAIGN, SOURCE, STAGE, STATUS)):
        frappe.throw(
            _("Review {0} read access and dashboard field permissions.").format(DOCTYPE),
            frappe.PermissionError,
        )


def reporting_period(from_date, to_date):
    current = getdate(today())
    quarter = current.replace(month=((current.month - 1) // 3) * 3 + 1, day=1)
    try:
        start = date.fromisoformat(from_date) if from_date else quarter
        end = date.fromisoformat(to_date) if to_date else current
    except (ValueError, TypeError):
        frappe.throw(_("Use valid dates (YYYY-MM-DD)."))
    if start > end or end > current or (end - start).days >= 366:
        frappe.throw(_("Choose a valid period of at most 366 days, ending by today."))
    return start, end


def counts():
    return dict.fromkeys(METRICS, 0)


def add_counts(target, row):
    for key in METRICS:
        target[key] += cint(row.get(key))


def percentage(value, total):
    return round(100 * value / total, 1) if total else None


def with_funnel(row):
    # Derive nested funnel counts from exclusive groups, never the reverse.
    sql = row["sql_only"] + row["converted"]
    sal = row["sal_only"] + sql
    mql = row["mql_only"] + sal
    return dict(row, sql=sql, sal=sal, mql=mql,
                mql_rate=percentage(mql, row["leads"]))


def funnel_summary(total):
    stages = (
        ("leads", _("Total leads")),
        ("mql", _("MQL or beyond")),
        ("sal", _("SAL or beyond")),
        ("sql", _("SQL or beyond")),
        ("converted", _("Converted")),
    )
    result = []
    previous = None
    for key, label in stages:
        value = total[key]
        result.append({
            "key": key, "label": label, "value": value,
            "rate_from_previous": percentage(value, previous),
            "rate_from_total": percentage(value, total["leads"]),
        })
        previous = value
    return result


def stage_distribution(total):
    labels = (
        ("early", _("Before MQL")),
        ("mql_only", _("MQL only")),
        ("sal_only", _("SAL only")),
        ("sql_only", _("SQL only")),
        ("converted", _("Converted")),
        ("disqualified", _("Disqualified")),
        ("archived", _("Archived")),
        ("other", _("Other / unspecified")),
    )
    return [
        {"key": key, "name": label, "leads": total[key],
         "percent": percentage(total[key], total["leads"])}
        for key, label in labels
    ]


def aggregate_fields(lead):
    stage = lead[STAGE]
    converted = (lead[STATUS] == CONVERTED_STATUS) | (stage == CONVERTED_STAGE)
    # Checking Converted first also handles stale or empty stage values.
    fields = [
        Count(lead.name).as_("leads"),
        Sum(Case().when(converted, 1).else_(0)).as_("converted"),
    ]
    for key, stages in STAGE_GROUPS.items():
        fields.append(Sum(
            Case().when(converted, 0).when(stage.isin(list(stages)), 1).else_(0)
        ).as_(key))
    fields.append(Sum(
        Case().when(converted, 0).when(stage.isin(list(STAGE_LOOKUP)), 0).else_(1)
    ).as_("other"))
    return tuple(fields)


def campaign_groups(base, lead):
    return (
        base.select(lead[CAMPAIGN].as_("campaign"), lead[SOURCE].as_("source"),
                    *aggregate_fields(lead))
        .groupby(lead[CAMPAIGN], lead[SOURCE])
        .limit(MAX_GROUPS + 1).run(as_dict=True)
    )


def campaign_summary(rows):
    if len(rows) > MAX_GROUPS:
        frappe.throw(_("Too many campaign/source groups. Select a shorter date period."))

    total = counts()
    campaigns = defaultdict(counts)
    channels = defaultdict(counts)
    campaign_channels = defaultdict(set)

    for row in rows:
        campaign = row.get("campaign") or ""
        channel = row.get("source") or ""
        add_counts(total, row)
        add_counts(campaigns[campaign], row)
        add_counts(channels[channel], row)
        campaign_channels[campaign].add(channel)

    campaign_rows = [
        {"name": name, "channels": sorted(campaign_channels[name]),
         **with_funnel(values)}
        for name, values in campaigns.items()
    ]
    channel_rows = [{"name": name, **with_funnel(values)} for name, values in channels.items()]
    return (with_funnel(total),
            sorted(campaign_rows, key=lambda row: (-row["leads"], row["name"])),
            sorted(channel_rows, key=lambda row: (-row["leads"], row["name"])))


def spend_amount(value):
    # Preserve the distinction between zero spend and missing/invalid spend.
    if value is None or value == "":
        return None
    try:
        amount = Decimal(str(value))
        return amount if amount.is_finite() and amount >= 0 else None
    except (InvalidOperation, ValueError):
        return None


def money(value):
    return float(round(value, 2)) if value is not None else None


def cost_per_lead(spend, leads):
    return money(spend / leads) if spend is not None and leads else None


def campaign_finance(campaigns, start, end):
    # Finance is optional for users who cannot read Campaign financial fields.
    if (not can_read_fields(CAMPAIGN_DOCTYPE, CAMPAIGN_FIELDS)
            or has_document_rules(CAMPAIGN_DOCTYPE)):
        return None

    rows = frappe.get_list(
        CAMPAIGN_DOCTYPE,
        filters=[
            ["docstatus", "<", 2],
            ["custom_date", ">=", start.isoformat()],
            ["custom_date", "<", (end + timedelta(days=1)).isoformat()],
        ],
        fields=["name", *CAMPAIGN_FIELDS],
        order_by="name asc",
        page_length=MAX_GROUPS + 1,
    )
    if len(rows) > MAX_GROUPS:
        frappe.throw(_("Too many campaigns. Select a shorter date period."))

    # Count each Campaign once even if a custom list query produces duplicates.
    rows = list({row["name"]: row for row in rows}.values())
    by_name = {row["name"]: row for row in campaigns}
    by_channel = defaultdict(lambda: {"spend": Decimal(0), "leads": 0})
    total_spend = Decimal(0)
    covered_leads = known = 0

    for record in rows:
        name = record["name"]
        row = by_name.get(name)
        if row is None:
            # Spend must include authorized campaigns with zero acquired leads.
            row = {"name": name, "channels": [], **with_funnel(counts())}
            campaigns.append(row)

        channel = record.get("custom_channel") or ""
        row["campaign_channel"] = channel
        spend = spend_amount(record.get("custom_spends"))
        row["spend"] = money(spend)
        row["cpl"] = cost_per_lead(spend, row["leads"])

        if spend is None:
            continue
        known += 1
        total_spend += spend
        covered_leads += row["leads"]
        by_channel[channel]["spend"] += spend
        by_channel[channel]["leads"] += row["leads"]

    # If every selected campaign has missing spend, do not report a false zero.
    total = total_spend if known or not rows else None
    return {
        "currency": SPEND_CURRENCY,
        "spend": money(total),
        "cpl": cost_per_lead(total, covered_leads),
        "covered_leads": covered_leads,
        "campaign_count": len(rows),
        "missing_spend": len(rows) - known,
        "channels": [
            {"name": name, "spend": money(values["spend"]), "leads": values["leads"]}
            for name, values in sorted(by_channel.items(),
                                       key=lambda item: -item[1]["spend"])
        ],
    }


def weekly_groups(base, lead, first):
    day = Date(lead.creation)
    return (
        base.where(lead.creation >= first.isoformat())
        .select(day.as_("day"), *aggregate_fields(lead))
        .groupby(day).run(as_dict=True)
    )


def weekly_acquisition(rows, start, end):
    first = max(start, end - timedelta(days=55))
    weeks = []
    cursor = first

    while cursor <= end:
        last = min(cursor + timedelta(days=6), end)
        weeks.append({"from_date": cursor.isoformat(), "to_date": last.isoformat(),
                      **counts()})
        cursor += timedelta(days=7)

    for row in rows:
        day = getdate(row["day"])
        if first <= day <= end:
            add_counts(weeks[(day - first).days // 7], row)
    return [with_funnel(week) for week in weeks]


def period_filters(start, end):
    return [
        ["docstatus", "<", 2],
        ["creation", ">=", start.isoformat()],
        ["creation", "<", (end + timedelta(days=1)).isoformat()],
    ]


def permitted_query(start, end):
    return frappe.qb.get_query(
        DOCTYPE,
        fields=["name"],
        filters=period_filters(start, end),
        ignore_permissions=False,
        distinct=True,
    )


def document_counts(doc):
    stage = doc.get(STAGE)
    converted = doc.get(STATUS) == CONVERTED_STATUS or stage == CONVERTED_STAGE
    key = "converted" if converted else STAGE_LOOKUP.get(stage, "other")
    result = counts()
    result["leads"] = 1
    result[key] = 1
    return result


def load_documents(names):
    # Frappe 16 loads full documents and their child tables in batches.
    loader = getattr(frappe, "get_docs", None)
    if callable(loader):
        return loader(
            DOCTYPE,
            filters={"name": ["in", names]},
            chunk_size=BATCH_SIZE,
        )
    return (frappe.get_doc(DOCTYPE, name) for name in names)


def document_groups(permitted, start, end):
    # The list query is only the candidate set. Check read permission on every
    # complete document as the current user before including it in any total.
    candidates = permitted.limit(MAX_PERMISSION_CANDIDATES + 1).run(as_dict=True)
    if len(candidates) > MAX_PERMISSION_CANDIDATES:
        frappe.throw(_(
            "The selected period contains too many Leads for document permission "
            "checks. Choose a shorter date range (maximum {0} candidate Leads)."
        ).format(MAX_PERMISSION_CANDIDATES))

    names = list(dict.fromkeys(row["name"] for row in candidates))
    first = max(start, end - timedelta(days=55))
    campaigns = defaultdict(counts)
    days = defaultdict(counts)

    for offset in range(0, len(names), BATCH_SIZE):
        batch = names[offset:offset + BATCH_SIZE]
        for doc in load_documents(batch):
            if not doc.has_permission("read"):
                continue

            day = getdate(doc.creation)
            if cint(doc.docstatus) >= 2 or not start <= day <= end:
                continue

            values = document_counts(doc)
            key = (doc.get(CAMPAIGN) or "", doc.get(SOURCE) or "")
            add_counts(campaigns[key], values)

            if day >= first:
                add_counts(days[day], values)

    return (
        [{"campaign": name, "source": source, **values}
         for (name, source), values in campaigns.items()],
        [{"day": day, **values} for day, values in days.items()],
    )


@frappe.whitelist(methods=["POST"])
@rate_limit(**RATE_LIMIT)
def get_dashboard(from_date=None, to_date=None):
    check_access()
    start, end = reporting_period(from_date, to_date)
    permitted = permitted_query(start, end)

    if has_document_rules(DOCTYPE):
        campaign_rows, daily_rows = document_groups(permitted, start, end)
    else:
        lead = frappe.qb.DocType(DOCTYPE)
        base = frappe.qb.from_(lead).where(lead.name.isin(permitted))
        campaign_rows = campaign_groups(base, lead)
        daily_rows = weekly_groups(base, lead, max(start, end - timedelta(days=55)))

    totals, campaigns, channels = campaign_summary(campaign_rows)
    finance = campaign_finance(campaigns, start, end)

    return {
        "source_doctype": DOCTYPE,
        "period": {"from_date": start.isoformat(), "to_date": end.isoformat()},
        "totals": totals,
        "funnel": funnel_summary(totals),
        "stage_distribution": stage_distribution(totals),
        "campaigns": campaigns,
        "channels": channels,
        "weekly": weekly_acquisition(daily_rows, start, end),
        "finance": finance,
    }
