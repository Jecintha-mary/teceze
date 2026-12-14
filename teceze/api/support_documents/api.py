
import json
import re

import frappe
from frappe.utils import get_datetime, now_datetime
from frappe.utils.file_manager import save_file

from teceze.esign.token import TokenService


DOCTYPE = "Support Documents"
CHILD_DOCTYPE = "Support Document File"
CHILD_TABLE_FIELD = "other_documents"

ALLOWED_EXTENSIONS = {"pdf", "jpg", "jpeg", "png"}
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB

ATTACH_FIELD_TYPES = ("Attach", "Attach Image")


def is_field_visible(field, work_type):
    """
    Evaluate the supported depends_on condition for a Support Documents field.

    Supported examples:
        eval:doc.work_type == "External"
        eval:doc.work_type == "Internal"

    Fields without depends_on are available to both Work Types.
    """

    condition = (field.depends_on or "").strip()

    if not condition:
        return True

    if not condition.startswith("eval:"):
        frappe.throw(
            f"Unsupported depends_on condition for field '{field.fieldname}'. "
            "Use an eval condition based on doc.work_type."
        )

    expression = condition[5:].strip()

    match = re.fullmatch(
        r"""doc\.work_type\s*(==|!=)\s*(['"])(Internal|External)\2""",
        expression,
    )

    if not match:
        frappe.throw(
            f"Unsupported depends_on condition for field '{field.fieldname}'. "
            "Supported conditions compare doc.work_type with Internal or External."
        )

    operator, _, expected_value = match.groups()
    is_match = work_type == expected_value

    return is_match if operator == "==" else not is_match


def get_allowed_upload_fields(work_type):
    """Get visible Attach fields dynamically from the DocType metadata."""

    if work_type not in ("Internal", "External"):
        frappe.throw("Invalid applicant Work Type.")

    meta = frappe.get_meta(DOCTYPE)

    return [
        field.fieldname
        for field in meta.fields
        if field.fieldtype in ATTACH_FIELD_TYPES
        and is_field_visible(field, work_type)
    ]


def get_optional_upload_fields(work_type):
    """Get the visibility of Bank Details and Other Documents from metadata."""

    if work_type not in ("Internal", "External"):
        frappe.throw("Invalid applicant Work Type.")

    meta = frappe.get_meta(DOCTYPE)

    bank_details_field = meta.get_field("bank_details")
    other_documents_field = meta.get_field(CHILD_TABLE_FIELD)

    bank_details_visible = bool(
        bank_details_field
        and bank_details_field.fieldtype == "Small Text"
        and is_field_visible(bank_details_field, work_type)
    )

    other_documents_visible = bool(
        other_documents_field
        and other_documents_field.fieldtype == "Table"
        and other_documents_field.options == CHILD_DOCTYPE
        and is_field_visible(other_documents_field, work_type)
    )

    return {
        "bank_details": bank_details_visible,
        "other_documents": other_documents_visible,
    }


def get_upload_field_details(work_type):
    """Return upload field information for rendering the public upload page."""

    meta = frappe.get_meta(DOCTYPE)
    fields = []

    for field in meta.fields:
        if (
            field.fieldtype in ATTACH_FIELD_TYPES
            and is_field_visible(field, work_type)
        ):
            fields.append({
                "fieldname": field.fieldname,
                "label": field.label or field.fieldname.replace("_", " ").title(),
                "fieldtype": field.fieldtype,
                "description": field.description or "",
                "reqd": bool(field.reqd),
            })

    optional_fields = get_optional_upload_fields(work_type)

    bank_details_field = meta.get_field("bank_details")
    bank_details = None

    if optional_fields["bank_details"]:
        bank_details = {
            "fieldname": bank_details_field.fieldname,
            "label": bank_details_field.label or "Bank Details",
            "fieldtype": bank_details_field.fieldtype,
            "description": bank_details_field.description or "",
            "reqd": bool(bank_details_field.reqd),
        }

    return {
        "upload_fields": fields,
        "bank_details": bank_details,
        "other_documents": optional_fields["other_documents"],
    }


def get_support_document(key):
    """Validate the upload token and return the linked Support Documents record."""

    if not key:
        frappe.throw("Upload link is invalid.")

    try:
        token = TokenService.decrypt(key)
    except Exception:
        frappe.throw("Upload link is invalid.")

    name = frappe.db.get_value(DOCTYPE, {"token": token}, "name")

    if not name:
        frappe.throw("Upload link is invalid.")

    doc = frappe.get_doc(DOCTYPE, name)

    if doc.status in ("Submitted", "Verified", "Rejected", "Cancelled"):
        frappe.throw("This document submission is no longer available.")

    if doc.status == "Expired":
        frappe.throw("This upload link has expired.")

    if doc.expires_on and now_datetime() > get_datetime(doc.expires_on):
        doc.db_set("status", "Expired")
        frappe.throw("This upload link has expired.")

    return doc


def has_uploaded_documents(doc):
    """Check visible Attach fields, Other Documents rows, and Bank Details."""

    allowed_fields = get_allowed_upload_fields(doc.work_type)
    optional_fields = get_optional_upload_fields(doc.work_type)

    for fieldname in allowed_fields:
        if doc.get(fieldname):
            return True

    if optional_fields["other_documents"] and doc.get(CHILD_TABLE_FIELD):
        if any(row.document_name and row.file for row in doc.get(CHILD_TABLE_FIELD)):
            return True

    if optional_fields["bank_details"] and doc.get("bank_details"):
        return True

    return False


def validate_uploaded_file(uploaded_file):
    """Validate an uploaded file and return its content and filename."""

    filename = uploaded_file.filename or ""

    if not filename or "." not in filename:
        frappe.throw("Invalid file name.")

    extension = filename.rsplit(".", 1)[-1].lower()

    if extension not in ALLOWED_EXTENSIONS:
        frappe.throw(
            f"Invalid file format for {filename}. "
            "Allowed formats: PDF, JPG, JPEG and PNG."
        )

    content = uploaded_file.read()

    if not content:
        frappe.throw(f"{filename} is empty.")

    if len(content) > MAX_FILE_SIZE:
        frappe.throw(f"{filename} exceeds the 10 MB limit.")

    return filename, content


def save_private_file(filename, content, doctype, docname):
    """Save an uploaded file privately against the given document."""

    file_doc = save_file(
        fname=filename,
        content=content,
        dt=doctype,
        dn=docname,
        is_private=1,
    )

    return file_doc.file_url


def update_job_applicant_status(job_applicant):
    """Update Job Applicant after supporting documents are received."""

    if not job_applicant:
        frappe.throw("Job Applicant is missing.")

    if not frappe.db.exists("Job Applicant", job_applicant):
        frappe.throw("Linked Job Applicant does not exist.")

    frappe.db.set_value(
        "Job Applicant",
        job_applicant,
        {
            "status": "Supporting Documents Received",
            "workflow_state": "Supporting Documents Received",
        },
    )

    frappe.publish_realtime(
        "doc_update",
        {"doctype": "Job Applicant", "name": job_applicant},
        doctype="Job Applicant",
        docname=job_applicant,
    )


@frappe.whitelist(allow_guest=True)
def get_upload_details(key):
    """Return applicant information and visible upload fields for the Web Form."""

    doc = get_support_document(key)

    return {
        "candidate_name": doc.candidate_name,
        "status": doc.status,
        "work_type": doc.work_type,
        **get_upload_field_details(doc.work_type),
    }


@frappe.whitelist(allow_guest=True)
def submit_documents(key):
    """Upload visible supporting documents through the public page."""

    doc = get_support_document(key)

    uploaded_files = frappe.request.files
    form_data = frappe.request.form

    allowed_fields = set(get_allowed_upload_fields(doc.work_type))
    optional_fields = get_optional_upload_fields(doc.work_type)

    updates = {}

    # Parse the Other Documents manifest.
    other_documents_raw = form_data.get("other_documents") or "[]"

    try:
        other_documents = json.loads(other_documents_raw)
    except (TypeError, ValueError):
        frappe.throw("Invalid Other Documents information.")

    if not isinstance(other_documents, list):
        frappe.throw("Invalid Other Documents information.")

    # Do not accept Other Documents when its depends_on condition is false.
    if other_documents and not optional_fields["other_documents"]:
        frappe.throw("Other Documents are not available for this Work Type.")

    # Validate the Other Documents file references.
    expected_file_keys = set(allowed_fields)
    seen_file_keys = set()
    seen_document_names = set()

    for row in other_documents:
        if not isinstance(row, dict):
            frappe.throw("Invalid Other Documents row.")

        file_key = row.get("file_key")

        if (
            not isinstance(file_key, str)
            or not file_key.startswith("other_document_file_")
        ):
            frappe.throw("Invalid Other Documents file reference.")

        if file_key in expected_file_keys or file_key in seen_file_keys:
            frappe.throw("Duplicate document file reference.")

        seen_file_keys.add(file_key)
        expected_file_keys.add(file_key)

        document_name = (row.get("document_name") or "").strip().lower()

        if document_name:
            if document_name in seen_document_names:
                frappe.throw("Duplicate Other Documents names.")

            seen_document_names.add(document_name)

    # Reject file inputs that are not allowed by the DocType conditions.
    for fieldname in uploaded_files.keys():
        if fieldname not in expected_file_keys:
            frappe.throw("Invalid document upload field.")

    meta = frappe.get_meta(DOCTYPE)

    # Process the visible standard Attach fields.
    for fieldname in allowed_fields:
        uploaded_file = uploaded_files.get(fieldname)

        if not uploaded_file or not uploaded_file.filename:
            continue

        field = meta.get_field(fieldname)

        if not field or field.fieldtype not in ATTACH_FIELD_TYPES:
            frappe.throw(f"Invalid document field: {fieldname}")

        filename, content = validate_uploaded_file(uploaded_file)
        file_url = save_private_file(filename, content, DOCTYPE, doc.name)

        doc.set(fieldname, file_url)
        updates[fieldname] = file_url

    # Process the Other Documents child table.
    for row in other_documents:
        document_name = (row.get("document_name") or "").strip()
        file_key = row["file_key"]
        uploaded_file = uploaded_files.get(file_key)

        # Ignore a completely empty row.
        if not document_name and (
            not uploaded_file or not uploaded_file.filename
        ):
            continue

        if not document_name:
            frappe.throw("Enter a name for every Other Document.")

        if not uploaded_file or not uploaded_file.filename:
            frappe.throw(f"Please attach the file for '{document_name}'.")

        filename, content = validate_uploaded_file(uploaded_file)
        file_url = save_private_file(filename, content, DOCTYPE, doc.name)

        doc.append(
            CHILD_TABLE_FIELD,
            {
                "document_name": document_name,
                "file": file_url,
            },
        )

    # Process Bank Details only when the DocType condition allows it.
    bank_details = form_data.get("bank_details")

    if bank_details and not optional_fields["bank_details"]:
        frappe.throw("Bank Details are not available for this Work Type.")

    if optional_fields["bank_details"] and bank_details:
        doc.bank_details = bank_details.strip()
        updates["bank_details"] = bank_details.strip()

    # Validate the linked Job Applicant.
    if not doc.job_applicant:
        frappe.throw("Job Applicant is missing.")

    if not frappe.db.exists("Job Applicant", doc.job_applicant):
        frappe.throw("Linked Job Applicant does not exist.")

    # Require at least one document or Bank Details entry.
    if not has_uploaded_documents(doc):
        frappe.throw("Please provide at least one document.")

    # Save uploaded fields and child-table rows.
    doc.save(ignore_permissions=True)

    # Update submission status separately from the HR Workflow.
    frappe.db.set_value(
        DOCTYPE,
        doc.name,
        {
            "status": "Submitted",
            "submitted_on": now_datetime(),
        },
    )

    update_job_applicant_status(doc.job_applicant)

    return {
        "success": True,
        "message": "Supporting documents submitted successfully.",
    }
