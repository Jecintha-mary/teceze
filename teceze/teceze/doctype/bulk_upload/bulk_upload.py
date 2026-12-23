# Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
# For license information, please see license.txt
"""
Generic Bulk Upload engine for Frappe.

Install as:  apps/teceze/teceze/teceze/bulk_upload.py
API prefix:  teceze.teceze.bulk_upload

HOW IT WORKS
------------
1. UI asks for importable DocTypes + fields   -> get_importable_doctypes / get_doctype_metadata
2. UI downloads a real .xlsx template          -> download_template
3. UI posts the filled file                    -> create_job   (creates a "Bulk Upload" row, queues validation)
4. Worker validates the file in chunks         -> run_validation
      * converts types, checks Select / Email / Phone / length / mandatory
      * resolves Link fields with ONE query per field per chunk (cached)
      * finds duplicates: inside the file and against existing records
      * Update mode: resolves the target record by the match field
      * writes valid rows to a private staging file, errors to a private errors file
5. UI confirms                                  -> start_import
6. Worker imports valid rows                    -> run_import
      * normal controller APIs (hooks, naming, permissions all respected)
      * one commit per batch, one savepoint per row (a bad row never blocks the rest)
7. UI shows progress / errors / report          -> get_job_status / get_errors / download_error_report

ADDING A NEW DOCTYPE
--------------------
Add one entry to DOCTYPE_CONFIG below. That's all. Example: "Opportunity": {}
Child tables (e.g. Quotation items) are NOT supported by this flat engine.

REQUIRED FIELDS ON THE "Bulk Upload" DOCTYPE (make everything optional/hidden except vision)
-------------------------------------------------------------------------------------------
vision                HTML
reference_doctype     Data
operation             Select   (Insert New Records / Update Existing Records)
selected_fields       Code (JSON)
update_match_field    Data
campaign             Link (Campaign; job-level selection)
uploaded_file         Attach
status                Select   Draft, Validating, Ready, Queued, Processing,
                               Completed, Partially Completed, Failed, Cancelled   (default Draft)
total_records, valid_records, invalid_records, duplicate_records,
processed_records, successful_records, failed_records   Int
progress_percent      Percent
validation_results    Code (JSON, hidden)
cancel_requested      Check (hidden)
"""

import base64
import csv
import io
import json
import re
import traceback
from collections import Counter, defaultdict
from contextlib import contextmanager
from datetime import date, datetime
from datetime import time as dtime
from decimal import Decimal, InvalidOperation
from itertools import islice

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import (
    cint,
    flt,
    get_datetime,
    get_time,
    getdate,
    validate_email_address,
    validate_phone_number,
)


class BulkUpload(Document):
    def autoname(self):
        from frappe.model.naming import make_autoname
        self.name = make_autoname("BULK-.YYYY.-.MM.-.DD.-.#####")
    


# ---------------------------------------------------------------------------
# CONFIGURATION  (the only place you edit to support another DocType)
# ---------------------------------------------------------------------------
# default_fields   : pre-selected columns in the UI
# duplicate_fields : list of field groups; a group of 2+ fields is a composite key
# match_field      : default "match existing records by" field for Update mode
# max_rows         : hard row limit per file
# exclude_fields   : fieldnames never offered for import
# link_match       : {link_fieldname: field_on_target_doctype}; default is "name"
# user_link_role   : one role or a list of allowed roles (any match) for User links

DEFAULT_CONFIG = {
    "default_fields": [],
    "duplicate_fields": [],
    "match_field": "name",
    "max_rows": 50000,
    "exclude_fields": [],
    "link_match": {},
    "user_link_role": ["Sales User", "Sales Manager"],
}

DOCTYPE_CONFIG = {
    #  "Marketing Lead": {
    #     "default_fields": [
    #         "first_name",
    #         "last_name",
    #         "email_id",
    #         "mobile_no",
    #         "company_name",
    #         "source",
    #         "industry",
    #         "territory",
    #         "custom_service_vertical",
    #     ],
    #     "duplicate_fields": [
    #         ["email_id"],
    #         ["mobile_no"],
    #     ],
    #     "match_field": "email_id",
    #     "max_rows": 100000,
    # },
    "Lead": {
            "default_fields": [
                "first_name",
                "last_name",
                "email_id",
                "mobile_no",
                "company_name",
                "source",
                "industry",
                "territory",
                "custom_service_vertical",
            ],
            "duplicate_fields": [
                ["email_id"],
                ["mobile_no"],
            ],
            "match_field": "email_id",
            "max_rows": 100000,
        },
    # "Opportunity": {},
    # "Customer": {
    #     "duplicate_fields": [["customer_name"]],
    #     "match_field": "name",
    # },
    # "Contact": {
    #     "duplicate_fields": [["email_id"], ["mobile_no"]],
    #     "match_field": "email_id",
    # },
}

INSERT = "Insert New Records"
UPDATE = "Update Existing Records"

# One mandatory campaign per insert job, mapped to the target DocType.
CAMPAIGN_FIELDS = {
    "Lead": "custom_campaign",
    "Marketing Lead": "campaign",
}

CHUNK = 500            # rows validated per chunk (also the DB IN() batch)
IN_SIZE = 500          # max values per IN() query
IMPORT_BATCH = 200     # rows per commit during import
MAX_UPLOAD_MB = 25
MAX_ERROR_LINES = 50000
MAX_ROW_ERRORS = 10
PREVIEW_LIMIT = 200
VALIDATION_TIMEOUT = 7200
IMPORT_TIMEOUT = 14400
ACTIVE_STATUSES = ("Validating", "Queued", "Processing")

SUPPORTED_TYPES = {
    "Data", "Small Text", "Text", "Long Text", "Phone", "Autocomplete", "Color",
    "Link", "Select", "Int", "Float", "Currency", "Percent", "Check",
    "Date", "Datetime", "Time","Table MultiSelect"
}
SYSTEM_FIELDS = {
    "name", "owner", "creation", "modified", "modified_by", "docstatus",
    "idx", "parent", "parenttype", "parentfield",
}
JOB_FIELDS = [
    "name", "owner", "status", "reference_doctype", "operation", "selected_fields",
    "campaign", "update_match_field", "uploaded_file", "validation_results", "cancel_requested",
    "total_records", "valid_records", "invalid_records", "duplicate_records",
    "processed_records", "successful_records", "failed_records", "progress_percent",
]


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def _json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=str)


def _parse_json(value, default=None):
    try:
        data = json.loads(value) if value else default
    except (TypeError, ValueError):
        return default
    return data


def _blank(value):
    return value is None or (isinstance(value, str) and not value.strip())


def _chunks(items, size):
    for start in range(0, len(items), size):
        yield items[start:start + size]


def _user_ids_with_role(role):
    """Enabled users explicitly assigned at least one configured role."""
    roles = [role] if isinstance(role, str) else list(role or [])
    if not roles:
        return []

    user_ids = sorted(set(frappe.get_all(
        "Has Role",
        filters={
            "parenttype": "User",
            "parentfield": "roles",
            "role": ["in", roles],
        },
        pluck="parent",
        limit_page_length=0,
    )))
    enabled = set()
    for chunk in _chunks(user_ids, IN_SIZE):
        enabled.update(frappe.get_all(
            "User",
            filters={"name": ["in", chunk], "enabled": 1},
            pluck="name",
            limit_page_length=0,
        ))
    return sorted(enabled)


def _user_role_label(role):
    return role if isinstance(role, str) else " or ".join(role or [])


def _invalid_user_message(role):
    return _("Select an enabled User with an allowed role: {0}.").format(
        _user_role_label(role)
    )


def _clean_message(exc):
    text = re.sub(r"<[^>]+>", "", str(exc) or exc.__class__.__name__)
    return text.strip()[:300]


def _config(doctype):
    if doctype not in DOCTYPE_CONFIG:
        frappe.throw(_("Bulk import is not enabled for {0}.").format(doctype))
    meta = frappe.get_meta(doctype)
    if meta.istable or meta.issingle:
        frappe.throw(_("{0} cannot be imported in bulk.").format(doctype))
    return {**DEFAULT_CONFIG, **DOCTYPE_CONFIG[doctype]}


def _campaign_field(doctype, operation):
    return CAMPAIGN_FIELDS.get(doctype) if operation == INSERT else None


def _validate_campaign(doctype, operation, campaign):
    fieldname = _campaign_field(doctype, operation)
    if not fieldname:
        return None

    meta = frappe.get_meta(doctype)
    df = meta.get_field(fieldname)
    if not df or df.fieldtype != "Link" or df.options != "Campaign" or df.is_virtual or df.fetch_from:
        frappe.throw(_("Configure {0}.{1} as a Link to Campaign.").format(doctype, fieldname))

    # This configured field is populated by the server, including when read-only in the form.
    level = cint(df.permlevel)
    if level and level not in set(meta.get_permlevel_access("write")):
        frappe.throw(_("No permission to set the Campaign field."), frappe.PermissionError)

    if not isinstance(campaign, str) or not campaign.strip():
        frappe.throw(_("Campaign is mandatory for new {0} records.").format(doctype))

    doc = frappe.get_doc("Campaign", campaign.strip())
    doc.check_permission("read")
    if cint(doc.docstatus) == 2:
        frappe.throw(_("Select a non-cancelled Campaign."))
    return doc.name


def _check_operation(operation):
    if operation not in (INSERT, UPDATE):
        frappe.throw(_("Invalid import operation."))
    return operation


def _permission_type(operation):
    return "write" if operation == UPDATE else "create"


# ---------------------------------------------------------------------------
# Job row helpers
# ---------------------------------------------------------------------------

def _job(name):
    return frappe.db.get_value("Bulk Upload", name, JOB_FIELDS, as_dict=True)


def _set(name, **values):
    frappe.db.set_value("Bulk Upload", name, values, update_modified=False)


def _merge_summary(name, **updates):
    current = _parse_json(
        frappe.db.get_value("Bulk Upload", name, "validation_results"), {}
    ) or {}
    current.update(updates)
    _set(name, validation_results=_json(current))
    return current


def _fail(name, message):
    _merge_summary(name, message=message)
    _set(name, status="Failed")
    frappe.db.commit()


def _transition(name, expected, new_status, **values):
    """Atomic status change guarded by a row lock. Returns True if it happened."""
    current = frappe.db.get_value("Bulk Upload", name, "status", for_update=True)
    if current != expected:
        frappe.db.rollback()
        return False
    _set(name, status=new_status, **values)
    frappe.db.commit()
    return True


def _access(name, ptype):
    if not frappe.db.exists("Bulk Upload", name):
        frappe.throw(_("Bulk Upload {0} was not found.").format(name), frappe.DoesNotExistError)
    frappe.has_permission("Bulk Upload", ptype, doc=name, throw=True)
    job = _job(name)
    if job.owner != frappe.session.user and "System Manager" not in frappe.get_roles():
        frappe.throw(_("You can only manage your own import jobs."), frappe.PermissionError)
    return job


# ---------------------------------------------------------------------------
# Private file helpers
# ---------------------------------------------------------------------------

def _save_private_file(filename, content, job_name):
    from frappe.utils.file_manager import save_file

    if isinstance(content, str):
        content = content.encode("utf-8")
    return save_file(filename, content, "Bulk Upload", job_name, is_private=1).file_url


def _read_file(file_url):
    name = frappe.db.get_value("File", {"file_url": file_url}, "name") if file_url else None
    if not name:
        frappe.throw(_("The uploaded file could not be found."))
    file_doc = frappe.get_doc("File", name)
    if not file_doc.is_private:
        frappe.throw(_("Import files must be private."), frappe.PermissionError)
    with open(file_doc.get_full_path(), "rb") as handle:
        return handle.read(), file_doc.file_name


def _delete_file(file_url):
    if not file_url:
        return
    try:
        name = frappe.db.get_value("File", {"file_url": file_url}, "name")
        if name:
            frappe.delete_doc("File", name, ignore_permissions=True, force=True)
    except Exception:
        pass


# ---------------------------------------------------------------------------
# Field specs: one small object per importable field, built once per job
# ---------------------------------------------------------------------------

class Spec:
    __slots__ = (
        "fieldname", "label", "fieldtype", "options", "length", "group",
        "select_map", "link_doctype", "link_match", "kind", "required",
    )


def _make_spec(df, config):
    spec = Spec()
    spec.fieldname = df.fieldname
    spec.label = df.label or df.fieldname
    spec.fieldtype = df.fieldtype
    spec.options = df.options or ""
    spec.length = 0
    if df.fieldtype in ("Data", "Link", "Phone", "Autocomplete", "Color"):
        spec.length = cint(df.length) or 140
    spec.select_map = {}
    if df.fieldtype == "Select":
        spec.select_map = {
            o.strip().casefold(): o.strip()
            for o in spec.options.split("\n") if o.strip()
        }
    spec.link_doctype = spec.options if df.fieldtype == "Link" else None
    spec.link_match = (
        "name" if spec.link_doctype == "User"
        else config["link_match"].get(df.fieldname, "name")
    )
    spec.kind = None
    if df.fieldtype == "Data" and spec.options in ("Email", "Phone"):
        spec.kind = spec.options
    elif df.fieldtype == "Phone":
        spec.kind = "Phone"
    spec.group = (
        "Link" if df.fieldtype == "Link"
        else "Select" if df.fieldtype == "Select"
        else "Data" if df.fieldtype in ("Data", "Small Text", "Text", "Long Text", "Phone", "Autocomplete", "Color")
        else "Other"
    )
    spec.required = bool(
        df.reqd
        and not df.default
        and df.fieldtype != "Check"
        and df.fieldname != "naming_series"
    )
    return spec


def _specs(doctype, operation):
    config = _config(doctype)
    meta = frappe.get_meta(doctype)
    try:
        levels = set(meta.get_permlevel_access("write")) or {0}
    except Exception:
        levels = {0}

    specs = {}
    if operation == UPDATE:
        pseudo = Spec()
        pseudo.fieldname, pseudo.label, pseudo.fieldtype = "name", "ID", "Data"
        pseudo.options, pseudo.length, pseudo.group = "", 140, "Data"
        pseudo.select_map, pseudo.link_doctype, pseudo.link_match = {}, None, "name"
        pseudo.kind, pseudo.required = None, False
        specs["name"] = pseudo

    campaign_field = _campaign_field(doctype, operation)
    for df in meta.fields:
        if not df.fieldname or df.fieldtype not in SUPPORTED_TYPES:
            continue
        if df.fieldname in SYSTEM_FIELDS or df.fieldname in config["exclude_fields"]:
            continue
        if df.fieldname == campaign_field:
            continue
        if df.hidden or df.is_virtual or df.fetch_from or cint(df.permlevel) not in levels:
            continue
        specs[df.fieldname] = _make_spec(df, config)
    return specs


def _validate_selection(doctype, operation, selected_raw, match_field=None, check_match=False):
    operation = _check_operation(operation)
    config = _config(doctype)
    frappe.has_permission(doctype, _permission_type(operation), throw=True)

    selected = _parse_json(selected_raw, [])
    if not isinstance(selected, list) or not selected:
        frappe.throw(_("Select at least one field."))
    selected = list(dict.fromkeys(str(f) for f in selected))

    specs = _specs(doctype, operation)
    unknown = [f for f in selected if f not in specs]
    if unknown:
        frappe.throw(_("Invalid fields: {0}").format(", ".join(unknown)))

    if operation == UPDATE:
        if check_match and (not match_field or match_field not in selected):
            frappe.throw(_("Choose a match field and include it in the selected fields."))
    else:
        missing = [
            s.label for name, s in specs.items()
            if s.required and name not in selected
        ]
        if missing:
            frappe.throw(_("Required fields are not selected: {0}").format(", ".join(missing)))

    return config, specs, selected


# ---------------------------------------------------------------------------
# Value conversion
# ---------------------------------------------------------------------------

def _to_text(value):
    if isinstance(value, bool):
        return "1" if value else "0"
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    if isinstance(value, (datetime, date)):
        value = value.isoformat()
    return str(value).strip()


def _to_decimal(value):
    if isinstance(value, bool):
        raise ValueError(_("Expected a number."))
    try:
        number = Decimal(_to_text(value).replace(",", ""))
    except InvalidOperation:
        raise ValueError(_("Expected a valid number."))
    if not number.is_finite():
        raise ValueError(_("Expected a valid number."))
    return number


def _to_int(value):
    number = _to_decimal(value)
    if number != number.to_integral_value():
        raise ValueError(_("Expected a whole number."))
    return int(number)


def _to_float(value):
    return float(_to_decimal(value))


def _to_check(value):
    if isinstance(value, bool):
        return int(value)
    text = _to_text(value).casefold()
    if text in ("1", "yes", "y", "true", "t"):
        return 1
    if text in ("0", "no", "n", "false", "f"):
        return 0
    raise ValueError(_("Expected Yes/No or 1/0."))


def _to_date(value):
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    try:
        return getdate(str(value).strip()).isoformat()
    except Exception:
        raise ValueError(_("Invalid date. Use YYYY-MM-DD."))


def _to_datetime(value):
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(value, date):
        return f"{value.isoformat()} 00:00:00"
    try:
        return get_datetime(str(value).strip()).strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        raise ValueError(_("Invalid date and time."))


def _to_time(value):
    if isinstance(value, (datetime, dtime)):
        return value.strftime("%H:%M:%S")
    try:
        return str(get_time(str(value).strip()))
    except Exception:
        raise ValueError(_("Invalid time."))


_CONVERTERS = {
    "Int": _to_int,
    "Float": _to_float,
    "Currency": _to_float,
    "Percent": _to_float,
    "Check": _to_check,
    "Date": _to_date,
    "Datetime": _to_datetime,
    "Time": _to_time,
}


def _convert(spec, value):
    converter = _CONVERTERS.get(spec.fieldtype)
    if converter:
        return converter(value)

    text = _to_text(value)

    if spec.fieldtype == "Select":
        if not spec.select_map:
            return text
        canonical = spec.select_map.get(text.casefold())
        if canonical is None:
            allowed = ", ".join(list(spec.select_map.values())[:6])
            raise ValueError(_("'{0}' is not a valid option. Allowed: {1}").format(text, allowed))
        return canonical

    if spec.length and len(text) > spec.length:
        raise ValueError(_("Maximum {0} characters allowed.").format(spec.length))
    if spec.kind == "Email" and not validate_email_address(text, throw=False):
        raise ValueError(_("Invalid email address."))
    if spec.kind == "Phone" and not validate_phone_number(text):
        raise ValueError(_("Invalid phone number."))
    return text


# ---------------------------------------------------------------------------
# File reading (streaming, CSV + XLSX)
# ---------------------------------------------------------------------------

@contextmanager
def _open_table(content, filename):
    """Yields (headers, rows, estimated_row_count). rows -> (row_number, values_list)."""
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""

    if ext == "csv":
        try:
            text = content.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = content.decode("cp1252", errors="replace")
        reader = csv.reader(io.StringIO(text, newline=""))
        headers = next(reader, None)
        yield headers, enumerate(reader, start=2), text.count("\n")

    elif ext == "xlsx":
        from openpyxl import load_workbook

        try:
            workbook = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        except Exception:
            frappe.throw(_("The file is not a valid XLSX workbook."))
        try:
            sheet = workbook["Import Data"] if "Import Data" in workbook.sheetnames else workbook.worksheets[0]
            estimate = sheet.max_row or 0
            try:
                sheet.reset_dimensions()  # some tools write wrong dimensions
            except Exception:
                pass
            iterator = sheet.iter_rows(values_only=True)
            headers = next(iterator, None)
            yield headers, enumerate(iterator, start=2), estimate
        finally:
            workbook.close()
    else:
        frappe.throw(_("Only CSV and XLSX files are supported."))


def _header_text(spec, label_counts):
    if label_counts[spec.label.casefold()] > 1:
        return f"{spec.label} ({spec.fieldname})"
    return spec.label

def _normalize_header(value):
    if value is None:
        return ""

    value = str(value).replace("\ufeff", "")
    value = " ".join(value.split())

    return value.casefold()


def _map_columns(headers, selected_specs):
    """Match headers using fieldname, label or Label (fieldname)."""

    if not headers or not any(not _blank(h) for h in headers):
        frappe.throw(_("The file has no header row."))

    counts = Counter(
        _normalize_header(s.label)
        for s in selected_specs
    )

    alias = {}

    for spec in selected_specs:
        label = str(spec.label or "").strip()
        fieldname = str(spec.fieldname or "").strip()

        keys = {
            _normalize_header(fieldname),
            _normalize_header(_header_text(spec, counts)),
            _normalize_header(f"{label} ({fieldname})"),
        }

        if counts[_normalize_header(label)] == 1:
            keys.add(_normalize_header(label))

        for key in keys:
            if key:
                alias[key] = spec

    found = {}
    ignored = []

    for index, header in enumerate(headers):
        key = _normalize_header(header)

        spec = alias.get(key)

        if not spec:
            if key:
                ignored.append(str(header).strip())
            continue

        if spec.fieldname in found:
            frappe.throw(
                _("Column '{0}' appears more than once.")
                .format(spec.label)
            )

        found[spec.fieldname] = (index, spec)

    missing = [
        s.label
        for s in selected_specs
        if s.fieldname not in found
    ]

    if missing:
        frappe.throw(
            _("Missing columns in the file: {0}")
            .format(", ".join(missing))
        )

    return [
        found[s.fieldname]
        for s in selected_specs
    ], ignored

# ---------------------------------------------------------------------------
# Link cache: one query per (field, chunk); results reused for the whole file
# ---------------------------------------------------------------------------

class LinkCache:
    def __init__(self):
        self.found = defaultdict(dict)
        self.ambiguous = defaultdict(set)
        self.checked = defaultdict(set)

    def prefetch(self, key, values):
        doctype, match = key
        todo = [v for v in values if v.casefold() not in self.checked[key]]
        if not todo:
            return
        fields = ["name"] if match == "name" else ["name", match]
        for chunk in _chunks(todo, IN_SIZE):
            names_by_value = defaultdict(set)
            rows = frappe.get_all(
                doctype, filters={match: ["in", chunk]}, fields=fields, limit_page_length=0
            )
            for row in rows:
                names_by_value[str(row.get(match) or "").casefold()].add(row["name"])
            for value, names in names_by_value.items():
                if len(names) == 1:
                    self.found[key][value] = next(iter(names))
                else:
                    self.ambiguous[key].add(value)
            for value in chunk:
                self.checked[key].add(value.casefold())

    def lookup(self, key, value):
        folded = value.casefold()
        if folded in self.found[key]:
            return "ok", self.found[key][folded]
        if folded in self.ambiguous[key]:
            return "ambiguous", None
        return "missing", None


# ---------------------------------------------------------------------------
# Validator
# ---------------------------------------------------------------------------

class Validator:
    def __init__(self, doctype, operation, cols, match_field, config, campaign=None):
        self.campaign = campaign
        self.campaign_field = _campaign_field(doctype, operation)
        if self.campaign_field and not self.campaign:
            frappe.throw(_("Select a Campaign before validation."))
        self.doctype = doctype
        self.insert = operation == INSERT
        self.cols = cols
        self.specs = {spec.fieldname: spec for index, spec in cols}
        self.link_specs = [spec for index, spec in cols if spec.link_doctype]
        self.user_link_role = config["user_link_role"]
        self.allowed_users = set(_user_ids_with_role(self.user_link_role)) if any(
            spec.link_doctype == "User" for spec in self.link_specs
        ) else set()
        self.match_field = match_field

        if self.insert:
            self.dup_groups = [
                g for g in config["duplicate_fields"] if all(f in self.specs for f in g)
            ]
        else:
            self.dup_groups = [[match_field]] if match_field else []

        self.seen = [set() for group in self.dup_groups]
        self.existing = [set() for group in self.dup_groups]
        self.targets = defaultdict(list)
        self.links = LinkCache()

        self.total = self.valid = self.invalid = self.duplicate = 0
        self.error_lines = 0
        self.staged = io.StringIO()
        self.errors = io.StringIO()

    # ---- per chunk ---------------------------------------------------------

    def process_chunk(self, rows):
        states = [self._convert_row(number, values) for number, values in rows]
        self._prefetch(states)
        for state in states:
            self._finalize(state)
        self.total += len(states)

    def _convert_row(self, row_number, values):
        clean, errors, label_parts = {}, [], []
        width = len(values)
        for index, spec in self.cols:
            raw = values[index] if index < width else None
            if _blank(raw):
                if self.insert and spec.required:
                    errors.append((spec.label, "Mandatory Field", _("This field is mandatory.")))
                continue
            try:
                value = _convert(spec, raw)
            except ValueError as exc:
                errors.append((spec.label, "Invalid Value", str(exc)))
                continue
            except Exception:
                errors.append((spec.label, "Invalid Value", _("Invalid value.")))
                continue
            clean[spec.fieldname] = value
            if len(label_parts) < 2 and isinstance(value, str):
                label_parts.append(value)
        return {
            "row": row_number,
            "clean": clean,
            "errors": errors,
            "label": " · ".join(label_parts)[:80],
        }

    def _prefetch(self, states):
        needed = defaultdict(set)
        for state in states:
            for spec in self.link_specs:
                value = state["clean"].get(spec.fieldname)
                if value:
                    needed[(spec.link_doctype, spec.link_match)].add(value)
        for key, values in needed.items():
            self.links.prefetch(key, values)

        if self.insert:
            for index, group in enumerate(self.dup_groups):
                self._prefetch_existing(index, group, states)
        elif self.match_field:
            self._prefetch_targets(states)

    def _prefetch_existing(self, index, group, states):
        first = group[0]
        values = {
            str(s["clean"][first]) for s in states
            if all(f in s["clean"] for f in group)
        }
        for chunk in _chunks(list(values), IN_SIZE):
            rows = frappe.get_all(
                self.doctype, filters={first: ["in", chunk]},
                fields=list(group), limit_page_length=0,
            )
            for row in rows:
                self.existing[index].add(
                    tuple(str(row.get(f) or "").strip().casefold() for f in group)
                )

    def _prefetch_targets(self, states):
        match = self.match_field
        values = {str(s["clean"][match]) for s in states if match in s["clean"]}
        fields = ["name"] if match == "name" else ["name", match]
        for chunk in _chunks(list(values), IN_SIZE):
            rows = frappe.get_all(
                self.doctype, filters={match: ["in", chunk]},
                fields=fields, limit_page_length=0,
            )
            for row in rows:
                self.targets[str(row.get(match) or "").casefold()].append(row["name"])

    # ---- per row -----------------------------------------------------------

    def _finalize(self, state):
        clean, errors = state["clean"], state["errors"]

        for spec in self.link_specs:
            value = clean.get(spec.fieldname)
            if not value:
                continue
            status, name = self.links.lookup((spec.link_doctype, spec.link_match), value)
            if status == "ok":
                if spec.link_doctype == "User" and name not in self.allowed_users:
                    errors.append((
                        spec.label, "Invalid User",
                        _invalid_user_message(self.user_link_role),
                    ))
                else:
                    clean[spec.fieldname] = name
            elif status == "ambiguous":
                errors.append((spec.label, "Ambiguous Link", _("More than one {0} matches '{1}'.").format(spec.link_doctype, value)))
            else:
                errors.append((spec.label, "Link Not Found", _("{0} '{1}' does not exist.").format(spec.link_doctype, value)))

        target = None
        if not self.insert:
            match_label = self.specs[self.match_field].label
            if self.match_field not in clean:
                if not any(e[0] == match_label for e in errors):
                    errors.append((match_label, "Mandatory Field", _("Match value is required.")))
            else:
                names = self.targets.get(str(clean[self.match_field]).casefold(), [])
                if not names:
                    errors.append((match_label, "Record Not Found", _("No existing record matches this value.")))
                elif len(names) > 1:
                    errors.append((match_label, "Multiple Matches", _("More than one record matches this value.")))
                else:
                    target = names[0]

        dup_keys = []
        for index, group in enumerate(self.dup_groups):
            if not all(f in clean for f in group):
                continue
            key = tuple(str(clean[f]).strip().casefold() for f in group)
            dup_keys.append((index, key))
            label = ", ".join(self.specs[f].label for f in group)
            if self.insert and key in self.existing[index]:
                errors.append((label, "Duplicate (existing)", _("A record with this value already exists.")))
            elif key in self.seen[index]:
                errors.append((label, "Duplicate (file)", _("This value appears more than once in the file.")))

        if self.campaign_field:
            clean[self.campaign_field] = self.campaign
        data = clean
        if not self.insert:
            data = {k: v for k, v in clean.items() if k not in ("name", self.match_field)}
            if not data and not errors:
                errors.append((self.specs[self.match_field].label, "Nothing To Update", _("No values to update in this row.")))

        if errors:
            if all(e[1].startswith("Duplicate") for e in errors):
                self.duplicate += 1
            else:
                self.invalid += 1
            self._write_errors(state, errors)
            return

        for index, key in dup_keys:
            self.seen[index].add(key)
        self.valid += 1
        self.staged.write(_json({"r": state["row"], "l": state["label"], "d": data, "n": target}))
        self.staged.write("\n")

    def _write_errors(self, state, errors):
        for field, error_type, message in errors[:MAX_ROW_ERRORS]:
            if self.error_lines >= MAX_ERROR_LINES:
                return
            self.errors.write(_json({
                "row": state["row"], "record": state["label"],
                "field": field, "type": error_type, "message": str(message),
            }))
            self.errors.write("\n")
            self.error_lines += 1


# ---------------------------------------------------------------------------
# API: metadata & template
# ---------------------------------------------------------------------------

@frappe.whitelist()
def get_importable_doctypes():
    return [
        dt for dt in DOCTYPE_CONFIG
        if frappe.db.exists("DocType", dt)
        and (frappe.has_permission(dt, "create") or frappe.has_permission(dt, "write"))
    ]


@frappe.whitelist()
def get_doctype_metadata(doctype, operation=INSERT):
    operation = _check_operation(operation)
    config = _config(doctype)
    frappe.has_permission(doctype, "read", throw=True)

    specs = _specs(doctype, operation)
    insert = operation == INSERT
    fields = [
        {
            "fieldname": s.fieldname,
            "label": s.label,
            "fieldtype": s.fieldtype,
            "group": s.group,
            "required": bool(s.required and insert),
        }
        for s in specs.values()
    ]

    default_fields = [f for f in config["default_fields"] if f in specs]
    if not default_fields:
        default_fields = [f["fieldname"] for f in fields if f["required"]]
        default_fields += [f["fieldname"] for f in fields if not f["required"]][:6]

    match_field = config["match_field"] if config["match_field"] in specs else (
        "name" if "name" in specs else ""
    )
    if not insert and match_field and match_field not in default_fields:
        default_fields.insert(0, match_field)

    return {
        "doctype": doctype,
        "operation": operation,
        "campaign_field": _campaign_field(doctype, operation),
        "fields": fields,
        "default_fields": default_fields,
        "match_field": match_field,
        "max_rows": config["max_rows"],
    }


@frappe.whitelist()
def download_template(doctype, operation, selected_fields):
    config, specs, selected = _validate_selection(doctype, operation, selected_fields)
    cols = [specs[f] for f in selected]

    from openpyxl import Workbook
    from openpyxl.workbook.defined_name import DefinedName
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter
    from openpyxl.worksheet.datavalidation import DataValidation

    counts = Counter(s.label.casefold() for s in cols)
    headers = [_header_text(s, counts) for s in cols]

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Import Data"
    sheet.append(headers)
    for cell in sheet[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="0176D3")
        cell.alignment = Alignment(vertical="center")
    sheet.freeze_panes = "A2"

    user_role = config["user_link_role"]
    user_range = None
    if any(spec.link_doctype == "User" for spec in cols):
        users = _user_ids_with_role(user_role)
        if not users:
            frappe.throw(_(
                "No enabled users with any of these roles: {0}. "
                "Deselect the User fields or configure eligible users."
            ).format(_user_role_label(user_role)))
        if len(users) > 1048575:
            frappe.throw(_("Too many users for an Excel dropdown."))

        lookup = workbook.create_sheet("_User Options")
        lookup.append(["User ID"])
        for row, user_id in enumerate(users, start=2):
            lookup.cell(row, 1, user_id).data_type = "s"
        lookup.sheet_state = "hidden"

        user_range = "BulkUserOptions"
        definition = DefinedName(
            user_range,
            attr_text=f"'_User Options'!$A$2:$A${len(users) + 1}",
        )
        if hasattr(workbook.defined_names, "add"):
            workbook.defined_names.add(definition)
        else:
            workbook.defined_names.append(definition)

    for position, spec in enumerate(cols, start=1):
        letter = get_column_letter(position)
        sheet.column_dimensions[letter].width = min(max(16, len(headers[position - 1]) + 4), 36)

        if spec.link_doctype == "User":
            validation = DataValidation(
                type="list",
                formula1=user_range,
                allow_blank=True,
                showDropDown=False,
                showErrorMessage=True,
                errorStyle="stop",
                errorTitle="Invalid User",
                error=_invalid_user_message(user_role),
            )
            sheet.add_data_validation(validation)
            last_row = min(config["max_rows"] + 1, 1048576)
            validation.add(f"{letter}2:{letter}{last_row}")
            continue

        options = None
        if spec.fieldtype == "Select" and spec.select_map:
            options = list(spec.select_map.values())
        elif spec.fieldtype == "Check":
            options = ["Yes", "No"]
        if options and not any("," in o or '"' in o for o in options):
            formula = '"' + ",".join(options) + '"'
            if len(formula) <= 255:
                validation = DataValidation(type="list", formula1=formula, allow_blank=True)
                validation.errorStyle = "warning"
                sheet.add_data_validation(validation)
                validation.add(f"{letter}2:{letter}5000")

    guide = workbook.create_sheet("Guide")
    guide.append(["Column", "Field", "Type", "Required", "Notes"])
    for cell in guide[1]:
        cell.font = Font(bold=True)
    for spec, header in zip(cols, headers):
        notes = []
        if spec.fieldtype == "Select" and spec.select_map:
            notes.append("Allowed: " + ", ".join(spec.select_map.values()))
        elif spec.link_doctype == "User":
            notes.append(f"Select an enabled user with {_user_role_label(user_role)} (User ID)")
        elif spec.fieldtype == "Link":
            notes.append(f"Must match an existing {spec.link_doctype}")
        elif spec.fieldtype == "Date":
            notes.append("Format: YYYY-MM-DD")
        elif spec.fieldtype == "Datetime":
            notes.append("Format: YYYY-MM-DD HH:MM:SS")
        elif spec.fieldtype == "Check":
            notes.append("Yes / No")
        if operation == UPDATE:
            notes.append("Leave blank to keep the current value")
        guide.append([
            header, spec.fieldname, spec.fieldtype,
            "Yes" if (spec.required and operation == INSERT) else "",
            "; ".join(notes),
        ])
    for letter, width in zip("ABCDE", (28, 28, 14, 10, 70)):
        guide.column_dimensions[letter].width = width

    output = io.BytesIO()
    workbook.save(output)
    workbook.close()

    return {
        "filename": f"{frappe.scrub(doctype)}_bulk_import_template.xlsx",
        "content_base64": base64.b64encode(output.getvalue()).decode("ascii"),
        "mime_type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }


# ---------------------------------------------------------------------------
# API: create job (upload + queue validation)
# ---------------------------------------------------------------------------

@frappe.whitelist(methods=["POST"])
def create_job(doctype, operation, selected_fields, match_field=None, campaign=None):
    config, specs, selected = _validate_selection(
        doctype, operation, selected_fields, match_field, check_match=True
    )
    campaign = _validate_campaign(doctype, operation, campaign)
    match_field = match_field if operation == UPDATE else ""

    upload = frappe.request.files.get("file") if frappe.request else None
    if not upload or not upload.filename:
        frappe.throw(_("Please attach a file."))
    filename = upload.filename
    if filename.rsplit(".", 1)[-1].lower() not in ("csv", "xlsx"):
        frappe.throw(_("Only CSV and XLSX files are supported."))
    content = upload.read()
    if not content:
        frappe.throw(_("The selected file is empty."))
    if len(content) > MAX_UPLOAD_MB * 1024 * 1024:
        frappe.throw(_("Maximum file size is {0} MB.").format(MAX_UPLOAD_MB))

    # Fail fast on missing columns, before anything is stored.
    with _open_table(content, filename) as (headers, rows, estimate):
        _map_columns(headers, [specs[f] for f in selected])

    job = frappe.get_doc({
        "doctype": "Bulk Upload",
        "reference_doctype": doctype,
        "operation": operation,
        "selected_fields": _json(selected),
        "update_match_field": match_field,
        "campaign": campaign,
        "status": "Draft",
    }).insert()

    file_url = _save_private_file(filename, content, job.name)
    _set(
        job.name, uploaded_file=file_url, status="Validating",
        total_records=0, valid_records=0, invalid_records=0, duplicate_records=0,
        processed_records=0, successful_records=0, failed_records=0,
        progress_percent=0, cancel_requested=0, validation_results="",
    )

    frappe.enqueue(
        f"{__name__}.run_validation",
        queue="long",
        timeout=VALIDATION_TIMEOUT,
        job_id=f"bulk_validate::{job.name}",
        deduplicate=True,
        enqueue_after_commit=True,
        operation_name=job.name,
    )
    return {"name": job.name, "status": "Validating"}


# ---------------------------------------------------------------------------
# Worker: validation
# ---------------------------------------------------------------------------

def _cancel_requested(name):
    return bool(cint(frappe.db.get_value("Bulk Upload", name, "cancel_requested")))


def _finish_cancel(name):
    _set(name, status="Cancelled")
    frappe.db.commit()


def run_validation(operation_name):
    job = _job(operation_name)
    if not job or job.status != "Validating":
        return
    if frappe.session.user != job.owner:
        frappe.set_user(job.owner)

    try:
        if cint(job.cancel_requested):
            return _finish_cancel(operation_name)

        campaign = _validate_campaign(job.reference_doctype, job.operation, job.campaign)
        config = _config(job.reference_doctype)
        specs = _specs(job.reference_doctype, job.operation)
        selected = _parse_json(job.selected_fields, [])
        selected_specs = [specs[f] for f in selected]
        content, filename = _read_file(job.uploaded_file)
        match_field = job.update_match_field if job.operation == UPDATE else ""

        with _open_table(content, filename) as (headers, rows, estimate):
            cols, ignored = _map_columns(headers, selected_specs)
            validator = Validator(job.reference_doctype, job.operation, cols, match_field, config, campaign)

            batch, scanned, counted = [], 0, 0
            for row_number, values in rows:
                scanned += 1
                if not any(not _blank(v) for v in values):
                    continue
                counted += 1
                if counted > config["max_rows"]:
                    frappe.throw(_("The file exceeds the {0} row limit.").format(config["max_rows"]))
                batch.append((row_number, values))
                if len(batch) >= CHUNK:
                    validator.process_chunk(batch)
                    batch = []
                    percent = min(95, int(scanned * 100 / estimate)) if estimate else 0
                    _set(operation_name, total_records=validator.total, progress_percent=percent)
                    frappe.db.commit()
                    if _cancel_requested(operation_name):
                        return _finish_cancel(operation_name)
            if batch:
                validator.process_chunk(batch)

        staging_url = _save_private_file(
            f"{frappe.scrub(operation_name)}_staging.jsonl",
            validator.staged.getvalue(), operation_name,
        ) if validator.valid else ""
        errors_url = _save_private_file(
            f"{frappe.scrub(operation_name)}_errors.jsonl",
            validator.errors.getvalue(), operation_name,
        ) if validator.error_lines else ""

        if not validator.total:
            message = _("The file has no data rows.")
        elif not validator.valid:
            message = _("No valid records found. Download the error report to see why.")
        else:
            message = ""

        _merge_summary(
            operation_name,
            staging_file=staging_url,
            errors_file=errors_url,
            error_lines=validator.error_lines,
            message=message,
            warning=_("Ignored unrecognised columns: {0}").format(", ".join(ignored[:10])) if ignored else "",
        )
        _set(
            operation_name,
            status="Ready" if validator.valid else "Failed",
            total_records=validator.total,
            valid_records=validator.valid,
            invalid_records=validator.invalid,
            duplicate_records=validator.duplicate,
            progress_percent=100,
        )
        frappe.db.commit()

    except Exception as exc:
        frappe.db.rollback()
        if not isinstance(exc, frappe.ValidationError):
            frappe.log_error(title=f"Bulk validation failed: {operation_name}", message=traceback.format_exc())
        _fail(operation_name, _clean_message(exc))


# ---------------------------------------------------------------------------
# API + worker: import
# ---------------------------------------------------------------------------

@frappe.whitelist()
def start_import(operation_name):
    job = _access(operation_name, "write")
    frappe.has_permission(job.reference_doctype, _permission_type(job.operation), throw=True)
    if not cint(job.valid_records):
        frappe.throw(_("There are no valid records to import."))
    _validate_campaign(job.reference_doctype, job.operation, job.campaign)

    moved = _transition(
        operation_name, "Ready", "Queued",
        processed_records=0, successful_records=0, failed_records=0,
        progress_percent=0, cancel_requested=0,
    )
    if not moved:
        frappe.throw(_("This job is not ready for import."))

    frappe.enqueue(
        f"{__name__}.run_import",
        queue="long",
        timeout=IMPORT_TIMEOUT,
        job_id=f"bulk_import::{operation_name}",
        deduplicate=True,
        enqueue_after_commit=True,
        operation_name=operation_name,
    )
    return {"status": "Queued"}
def _prepare_import_data(doctype, data, operation):
    data = data.copy()
    meta = frappe.get_meta(doctype)

    for df in meta.fields:
        fieldname = df.fieldname

        if fieldname not in data:
            continue

        value = data[fieldname]

        if _blank(value):
            data.pop(fieldname)
            continue

        if df.fieldtype != "Table MultiSelect":
            continue

        child_meta = frappe.get_meta(df.options)

        link_fields = [
            field for field in child_meta.fields
            if field.fieldtype == "Link"
        ]

        if len(link_fields) != 1:
            frappe.throw(
                _("Invalid Table MultiSelect configuration: {0}")
                .format(df.label)
            )

        link_field = link_fields[0]

        if isinstance(value, str):
            values = value.split(",")
        elif isinstance(value, list):
            values = [
                item.get(link_field.fieldname)
                if isinstance(item, dict) else item
                for item in value
            ]
        else:
            frappe.throw(
                _("Invalid value for {0}").format(df.label)
            )

        child_rows = []
        seen = set()

        for item in values:
            if _blank(item):
                continue

            item = str(item).strip()

            if item in seen:
                continue

            if not frappe.db.exists(link_field.options, item):
                frappe.throw(
                    _("{0}: '{1}' does not exist in {2}")
                    .format(df.label, item, link_field.options)
                )

            seen.add(item)

            child_rows.append({
                link_field.fieldname: item
            })

        data[fieldname] = child_rows

    return data
def _write_record(doctype, operation, item):
    data = _prepare_import_data(
        doctype, item["d"], operation
    )

    if operation == INSERT:
        campaign_field = _campaign_field(doctype, operation)
        expected_campaign = data.get(campaign_field) if campaign_field else None
        if campaign_field and not expected_campaign:
            frappe.throw(_("Campaign is missing from the validated row."))

        doc = frappe.new_doc(doctype)
        doc.update(data)
        doc.insert()

        if campaign_field and doc.get(campaign_field) != expected_campaign:
            frappe.throw(_("A {0} validation rule changed the selected Campaign.").format(doctype))

    else:
        doc = frappe.get_doc(doctype, item["n"])
        doc.update(data)
        doc.save()

def run_import(operation_name):
    job = _job(operation_name)
    if not job or job.status != "Queued":
        return
    if frappe.session.user != job.owner:
        frappe.set_user(job.owner)

    if not _transition(operation_name, "Queued", "Processing"):
        return
    if _cancel_requested(operation_name):
        return _finish_cancel(operation_name)

    total_valid = max(cint(job.valid_records), 1)
    processed = succeeded = failed = 0
    error_lines = 0
    errors = io.StringIO()
    cancelled = False

    frappe.flags.in_import = True
    try:
        frappe.has_permission(job.reference_doctype, _permission_type(job.operation), throw=True)
        campaign = _validate_campaign(job.reference_doctype, job.operation, job.campaign)
        campaign_field = _campaign_field(job.reference_doctype, job.operation)
        user_role = _config(job.reference_doctype)["user_link_role"]
        selected_fields = set(_parse_json(job.selected_fields, []) or [])
        user_fields = {
            df.fieldname for df in frappe.get_meta(job.reference_doctype).fields
            if df.fieldtype == "Link" and df.options == "User"
            and df.fieldname in selected_fields
        }
        allowed_users = set(_user_ids_with_role(user_role)) if user_fields else set()
        summary = _parse_json(job.validation_results, {}) or {}
        content, _filename = _read_file(summary.get("staging_file"))

        for line in io.BytesIO(content):
            line = line.strip()
            if not line:
                continue
            item = json.loads(line)

            frappe.db.savepoint("bulk_row")
            try:
                if campaign_field and item["d"].get(campaign_field) != campaign:
                    frappe.throw(_("Campaign changed after validation. Create a new import job."))
                for fieldname in user_fields:
                    user_id = item["d"].get(fieldname)
                    if user_id and user_id not in allowed_users:
                        frappe.throw(_invalid_user_message(user_role))
                _write_record(job.reference_doctype, job.operation, item)
                frappe.db.release_savepoint("bulk_row")
                succeeded += 1
            except Exception as exc:
                frappe.db.rollback(save_point="bulk_row")
                failed += 1
                if error_lines < MAX_ERROR_LINES:
                    errors.write(_json({
                        "row": item.get("r"), "record": item.get("l", ""),
                        "field": "", "type": "Import Error",
                        "message": _clean_message(exc),
                    }))
                    errors.write("\n")
                    error_lines += 1
            frappe.clear_messages()
            processed += 1

            if processed % IMPORT_BATCH == 0:
                _set(
                    operation_name, processed_records=processed,
                    successful_records=succeeded, failed_records=failed,
                    progress_percent=flt(processed * 100 / total_valid, 2),
                )
                frappe.db.commit()
                if _cancel_requested(operation_name):
                    cancelled = True
                    break
                if user_fields:
                    allowed_users = set(_user_ids_with_role(user_role))

        updates = {"staging_file": ""}
        if error_lines:
            updates["import_errors_file"] = _save_private_file(
                f"{frappe.scrub(operation_name)}_import_errors.jsonl",
                errors.getvalue(), operation_name,
            )
            updates["import_error_lines"] = error_lines
        if cancelled:
            updates["message"] = _("Import cancelled after {0} records.").format(processed)
        elif succeeded == 0:
            updates["message"] = _("All records failed to import. Download the error report to see why.")
        _merge_summary(operation_name, **updates)
        _delete_file(summary.get("staging_file"))

        status = (
            "Cancelled" if cancelled
            else "Completed" if failed == 0
            else "Partially Completed" if succeeded
            else "Failed"
        )
        _set(
            operation_name, status=status, processed_records=processed,
            successful_records=succeeded, failed_records=failed,
            progress_percent=100 if not cancelled else flt(processed * 100 / total_valid, 2),
        )
        frappe.db.commit()

    except Exception as exc:
        frappe.db.rollback()
        frappe.log_error(title=f"Bulk import failed: {operation_name}", message=traceback.format_exc())
        _set(
            operation_name, processed_records=processed,
            successful_records=succeeded, failed_records=failed,
        )
        _fail(operation_name, _("Import stopped unexpectedly: {0}").format(_clean_message(exc)))
    finally:
        frappe.flags.in_import = False


# ---------------------------------------------------------------------------
# API: status, errors, report, cancel
# ---------------------------------------------------------------------------

@frappe.whitelist()
def get_job_status(operation_name):
    job = _access(operation_name, "read")
    summary = _parse_json(job.validation_results, {}) or {}
    return {
        "status": job.status,
        "reference_doctype": job.reference_doctype,
        "operation": job.operation,
        "campaign": job.campaign,
        "total_records": cint(job.total_records),
        "valid_records": cint(job.valid_records),
        "invalid_records": cint(job.invalid_records),
        "duplicate_records": cint(job.duplicate_records),
        "processed_records": cint(job.processed_records),
        "successful_records": cint(job.successful_records),
        "failed_records": cint(job.failed_records),
        "progress_percent": flt(job.progress_percent),
        "message": summary.get("message", ""),
        "warning": summary.get("warning", ""),
        "error_total": cint(summary.get("error_lines")) + cint(summary.get("import_error_lines")),
    }


def _iter_errors(summary):
    for key in ("errors_file", "import_errors_file"):
        url = summary.get(key)
        if not url:
            continue
        content, filename = _read_file(url)
        for line in io.BytesIO(content):
            if line.strip():
                yield json.loads(line)


@frappe.whitelist()
def get_errors(operation_name, start=0, limit=100):
    job = _access(operation_name, "read")
    summary = _parse_json(job.validation_results, {}) or {}
    start = max(cint(start), 0)
    limit = min(max(cint(limit), 1), PREVIEW_LIMIT)
    return {
        "errors": list(islice(_iter_errors(summary), start, start + limit)),
        "total": cint(summary.get("error_lines")) + cint(summary.get("import_error_lines")),
    }


@frappe.whitelist()
def download_error_report(operation_name):
    job = _access(operation_name, "read")
    summary = _parse_json(job.validation_results, {}) or {}
    if not (summary.get("errors_file") or summary.get("import_errors_file")):
        frappe.throw(_("There are no errors to report."))

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Row", "Record", "Field", "Error Type", "Message"])
    for error in _iter_errors(summary):
        writer.writerow([
            error.get("row"), error.get("record"), error.get("field"),
            error.get("type"), error.get("message"),
        ])

    return {
        "filename": f"{frappe.scrub(operation_name)}_error_report.csv",
        "content_base64": base64.b64encode(output.getvalue().encode("utf-8-sig")).decode("ascii"),
        "mime_type": "text/csv;charset=utf-8",
    }


@frappe.whitelist()
def cancel_job(operation_name):
    job = _access(operation_name, "write")
    if job.status not in ACTIVE_STATUSES:
        frappe.throw(_("This job cannot be cancelled."))
    _set(operation_name, cancel_requested=1)
    frappe.db.commit()
    return {"status": "Cancellation requested"}