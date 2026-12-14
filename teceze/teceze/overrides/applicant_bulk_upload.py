import io
import json
import re

import frappe
from frappe import _
from frappe.utils import now_datetime

MAX_ROWS = 50
EMAIL_OK = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")
BATCH_DOCTYPE = "Job Applicant Bulk Upload"

# Excel header (normalised: lower-case, only letters/digits) -> internal key
HEADER_MAP = {
    "email": "email", "emailid": "email", "emailaddress": "email",
    "worktype": "work_type",
    "fullname": "full_name", "name": "full_name", "applicantname": "full_name",
    "mobile": "mobile", "mobilenumber": "mobile", "phone": "mobile", "phonenumber": "mobile",
    "resume": "resume", "resumeurl": "resume", "resumepath": "resume",
}


# ------------------------------------------------------------
# Helpers
# ------------------------------------------------------------

def _norm(h):
    return re.sub(r"[^a-z0-9]", "", str(h or "").lower())


def _clean_mobile(v):
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return re.sub(r"[^\d+]", "", str(v).strip())


def _find_duplicate(email, mobile):
    if email:
        name = frappe.db.get_value("Job Applicant", {"email_id": email}, "name")
        if name:
            return f"Email already exists in {name}"

    digits = re.sub(r"\D", "", mobile or "")[-10:]
    if len(digits) == 10:
        name = frappe.db.get_value(
            "Job Applicant", {"phone_number": ["like", f"%{digits}"]}, "name"
        )
        if name:
            return f"Mobile already exists in {name}"
    return ""


def _work_type_error(work_type):
    """Return an error text if work_type is not valid for the custom field."""
    if not work_type:
        return ""
    df = frappe.get_meta("Job Applicant").get_field("custom_work_type")
    if not df:
        return ""
    if df.fieldtype == "Link" and not frappe.db.exists(df.options, work_type):
        return f"Work Type '{work_type}' not found"
    if df.fieldtype == "Select":
        opts = [o for o in (df.options or "").split("\n") if o]
        if opts and work_type not in opts:
            return f"Work Type '{work_type}' not in {', '.join(opts)}"
    return ""


def _save_excel(batch_name, fieldname, filename, headers, data_rows):
    """Build an .xlsx, attach it (private) to the batch record, return file_url."""
    from openpyxl import Workbook

    wb = Workbook()
    ws = wb.active
    ws.append(headers)
    for r in data_rows:
        ws.append(r)

    buf = io.BytesIO()
    wb.save(buf)

    file_doc = frappe.get_doc({
        "doctype": "File",
        "file_name": filename,
        "content": buf.getvalue(),
        "is_private": 1,
        "attached_to_doctype": BATCH_DOCTYPE,
        "attached_to_name": batch_name,
        "attached_to_field": fieldname,
    }).insert(ignore_permissions=True)

    return file_doc.file_url


def _read_sheet(file_url):
    """Read the first sheet of an uploaded .xlsx and return all rows."""
    from openpyxl import load_workbook

    file_doc = frappe.get_doc("File", {"file_url": file_url})
    ext = (file_doc.file_name or "").rsplit(".", 1)[-1].lower()
    if ext not in ("xlsx", "xlsm"):
        frappe.throw(_("Please upload an .xlsx file."))

    wb = load_workbook(file_doc.get_full_path(), read_only=True, data_only=True)
    ws = wb.worksheets[0]
    data = list(ws.iter_rows(values_only=True))
    wb.close()

    if len(data) < 2:
        frappe.throw(_("Excel has no data rows."))
    return data


# ------------------------------------------------------------
# APIs
# ------------------------------------------------------------

@frappe.whitelist()
def get_excel_headers(file_url):
    """Step 1: return Excel headers + auto-suggested mapping (field -> column index)."""
    frappe.has_permission("Job Applicant", "create", throw=True)
    data = _read_sheet(file_url)

    headers = [str(h).strip() if h is not None else "" for h in data[0]]
    suggested = {}
    for idx, h in enumerate(headers):
        key = HEADER_MAP.get(_norm(h))
        if key and key not in suggested:
            suggested[key] = idx

    return {"headers": headers, "suggested": suggested, "row_count": len(data) - 1}


@frappe.whitelist()
def parse_excel(file_url, mapping=None):
    """Step 2: read rows using the user's mapping {field_key: column_index}."""
    frappe.has_permission("Job Applicant", "create", throw=True)
    data = _read_sheet(file_url)

    mapping = json.loads(mapping) if isinstance(mapping, str) else (mapping or {})
    cols = {k: int(v) for k, v in mapping.items() if v not in (None, "", -1)}

    missing = [k for k in ("email", "full_name") if k not in cols]
    if missing:
        frappe.throw(_("Please map required field(s): {0}").format(", ".join(missing)))

    body = [r for r in data[1:] if r and any(c not in (None, "") for c in r)]
    if len(body) > MAX_ROWS:
        frappe.throw(_("Maximum {0} rows allowed per upload.").format(MAX_ROWS))

    def cell(r, key):
        i = cols.get(key)
        return "" if i is None or i >= len(r) or r[i] is None else str(r[i]).strip()

    results, seen_emails = [], set()
    for n, r in enumerate(body, start=2):
        row = {
            "row_no": n,
            "full_name": cell(r, "full_name"),
            "email": cell(r, "email").lower(),
            "mobile": _clean_mobile(r[cols["mobile"]]) if "mobile" in cols and cols["mobile"] < len(r) else "",
            "work_type": cell(r, "work_type"),
            "resume": cell(r, "resume"),
            "duplicate": 0, "duplicate_reason": "", "review": 0, "error": "",
        }

        if not row["full_name"] or not row["email"]:
            row["review"] = 1
            row["error"] = "Name or Email missing"
        elif not EMAIL_OK.match(row["email"]):
            row["review"] = 1
            row["error"] = "Invalid email"
        else:
            reason = _find_duplicate(row["email"], row["mobile"])
            if not reason and row["email"] in seen_emails:
                reason = "Duplicate within this Excel"
            if reason:
                row["duplicate"] = 1
                row["duplicate_reason"] = reason
            seen_emails.add(row["email"])

        err = _work_type_error(row["work_type"])
        if err:
            row["review"] = 1
            row["error"] = err

        results.append(row)

    return results


@frappe.whitelist()
def create_applicants(job_opening, rows, source_file=None):
    """Step 3: create Job Applicants + save the upload history (batch) record."""
    frappe.has_permission("Job Applicant", "create", throw=True)

    job_opening = (job_opening or "").strip() or None
    if job_opening and not frappe.db.exists("Job Opening", job_opening):
        frappe.throw(_("Job Opening not found."))

    rows = json.loads(rows) if isinstance(rows, str) else rows

    # One batch record per upload (history + the two Excel files)
    batch = frappe.get_doc({
        "doctype": BATCH_DOCTYPE,
        "job_opening": job_opening,
        "uploaded_by": frappe.session.user,
        "uploaded_on": now_datetime(),
        "source_file": source_file,
        "total_rows": len(rows),
    }).insert(ignore_permissions=True)
    # Save history right away so it survives even if something fails later
    frappe.db.commit()

    counts = {"created": 0, "duplicate": 0, "failed": 0, "review": 0}
    removed = 0
    ok_rows, err_rows, details = [], [], []
    seen_emails = set()

    def add_ok(row, applicant_name):
        ok_rows.append([
            row.get("row_no"), row.get("full_name"), row.get("email"),
            row.get("mobile"), row.get("work_type"), row.get("resume"),
            applicant_name,
        ])
        details.append({
            "row_no": row.get("row_no"), "name": row.get("full_name"),
            "status": "Created", "message": applicant_name,
        })

    def add_err(row, result, message):
        err_rows.append([
            row.get("row_no"), row.get("full_name"), row.get("email"),
            row.get("mobile"), row.get("work_type"), row.get("resume"),
            result, message,
        ])
        details.append({
            "row_no": row.get("row_no"), "name": row.get("full_name"),
            "status": result, "message": message,
        })

    for row in rows:
        email = (row.get("email") or "").strip().lower()
        name = (row.get("full_name") or "").strip()
        mobile = _clean_mobile(row.get("mobile"))
        work_type = (row.get("work_type") or "").strip()
        resume = (row.get("resume") or "").strip()

        # Removed by the user in the preview
        if row.get("removed"):
            removed += 1
            add_err(row, "Removed", "Removed in preview")
            continue

        # Manual review
        if not name or not email or not EMAIL_OK.match(email):
            counts["review"] += 1
            add_err(row, "Manual Review", row.get("error") or "Name / valid Email missing")
            continue

        # Duplicate (DB + same upload) - checked again at create time
        reason = _find_duplicate(email, mobile)
        if not reason and email in seen_emails:
            reason = "Duplicate within this upload"
        if not reason and row.get("duplicate"):
            reason = row.get("duplicate_reason") or "Duplicate"
        if reason:
            counts["duplicate"] += 1
            add_err(row, "Duplicate", reason)
            continue

        wt_err = _work_type_error(work_type)
        if wt_err:
            counts["review"] += 1
            add_err(row, "Manual Review", wt_err)
            continue

        # savepoint: a failed row must not roll back rows already created
        frappe.db.savepoint("applicant_row")
        try:
            doc = frappe.new_doc("Job Applicant")
            doc.applicant_name = name
            doc.email_id = email
            doc.phone_number = mobile

            if job_opening:
                doc.job_title = job_opening
                doc.status = "Associated"
            else:
                doc.status = "Open"

            if work_type and doc.meta.has_field("custom_work_type"):
                doc.custom_work_type = work_type

            if resume and doc.meta.has_field("resume_attachment"):
                doc.resume_attachment = resume

            doc.insert()

            seen_emails.add(email)
            counts["created"] += 1
            add_ok(row, doc.name)

        except Exception as e:
            frappe.db.rollback(save_point="applicant_row")
            counts["failed"] += 1
            add_err(row, "Failed", str(e)[:300])

    # Generate the two Excel files and attach them to the batch.
    # A failure here must never wipe the history, so errors are only logged.
    def safe_excel(fieldname, filename, headers, data_rows):
        if not data_rows:
            return None
        try:
            return _save_excel(batch.name, fieldname, filename, headers, data_rows)
        except Exception:
            frappe.log_error(frappe.get_traceback(), "Bulk Upload Excel Error")
            return None

    success_file = safe_excel(
        "success_file", "imported_rows.xlsx",
        ["Row No", "Name", "Email", "Mobile", "Work Type", "Resume", "Job Applicant ID"],
        ok_rows,
    )
    error_file = safe_excel(
        "error_file", "error_rows.xlsx",
        ["Row No", "Name", "Email", "Mobile", "Work Type", "Resume", "Result", "Reason"],
        err_rows,
    )

    considered = len(rows) - removed
    if counts["created"] == 0:
        status = "Failed"
    elif counts["created"] == considered:
        status = "Completed"
    else:
        status = "Partially Completed"

    batch.db_set({
        "status": status,
        "imported_count": counts["created"],
        "duplicate_count": counts["duplicate"],
        "failed_count": counts["failed"],
        "review_count": counts["review"],
        "success_file": success_file,
        "error_file": error_file,
    })

    frappe.db.commit()

    return {
        "batch": batch.name,
        "total": len(rows),
        "success_file": success_file,
        "error_file": error_file,
        "details": details,
        **counts,
    }