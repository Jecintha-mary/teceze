import json

import frappe
from frappe.utils import get_datetime, now_datetime
from frappe.utils.file_manager import save_file

from teceze.esign.token import TokenService


DOCTYPE = "Support Documents"
CHILD_DOCTYPE = "Support Document File"
CHILD_TABLE_FIELD = "other_documents"

ALLOWED_EXTENSIONS = {"pdf", "jpg", "jpeg", "png"}
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB
MAX_TEXT_LENGTH = 500

ATTACH_FIELD_TYPES = ("Attach", "Attach Image")
TEXT_FIELD_TYPES = ("Data", "Small Text", "Phone","Date")


# ---------------------------------------------------------------------------
# FIELD LIST PER WORK TYPE  (edit only this block to change what each
# applicant sees). The public page AND the server both read this one list.
#
#   attach          -> file upload fields (shown in this order)
#   text            -> typable fields
#   bank_details    -> show the "Bank Details" text box (True / False)
#   other_documents -> show the "Other Documents" repeatable rows
# ---------------------------------------------------------------------------

FIELDS_BY_WORK_TYPE = {
    "External": {
        "attach": [
            "resume",
            "education_proof",
            "visa",
            "local_id_proof",
            "passport",
            "bank",
            "permanent_address_proof",
        ],
        "text": [
            "candidate_name",
            "personal_email",
            "mobile_number",
            "permanent_address",
            "current_living_address",
            "mention_nationality",
            "visa_type",
            "visa_validity"
        ],
        "bank_details": False,
        "other_documents": False,
    },
    "Internal": {
        "attach": [
            "tenth_mark_sheet",
            "twelfth_mark_sheet",
            "graduation_marksheets",
            "graduation_provisional_certificate",
            "graduation_degree_certificate",
            "post_graduation_marksheets",
            "post_graduation_provisional_certificate",
            "post_graduation_degree_certificate",
            "professional_certifications",
            "pan_card",
            "aadhaar_front",
            "aadhaar_back",
            "passport",
            "permanent_address_proof",
        ],
        "text": [],
        "bank_details": True,
        "other_documents": True,
    },
}


def get_work_type_config(work_type):
    """Return the field configuration for a Work Type."""

    config = FIELDS_BY_WORK_TYPE.get(work_type)

    if not config:
        frappe.throw("Invalid applicant Work Type.")

    return config


def get_allowed_upload_fields(work_type):
    """Attach fields allowed for this Work Type (must exist in the DocType)."""

    meta = frappe.get_meta(DOCTYPE)
    allowed = []

    for fieldname in get_work_type_config(work_type)["attach"]:
        field = meta.get_field(fieldname)

        if not field or field.fieldtype not in ATTACH_FIELD_TYPES:
            frappe.log_error(
                f"Support Documents: '{fieldname}' is in FIELDS_BY_WORK_TYPE "
                f"({work_type}) but is not an Attach field in the DocType.",
                "Support Documents Config",
            )
            continue

        allowed.append(fieldname)

    return allowed


def get_allowed_text_fields(work_type):
    """Typable fields allowed for this Work Type (must exist in the DocType)."""

    meta = frappe.get_meta(DOCTYPE)
    allowed = []

    for fieldname in get_work_type_config(work_type)["text"]:
        field = meta.get_field(fieldname)

        if not field or field.fieldtype not in TEXT_FIELD_TYPES:
            frappe.log_error(
                f"Support Documents: '{fieldname}' is in FIELDS_BY_WORK_TYPE "
                f"({work_type}) but is not a text field in the DocType.",
                "Support Documents Config",
            )
            continue

        allowed.append(fieldname)

    return allowed


def get_optional_upload_fields(work_type):
    """Whether Bank Details and Other Documents are available."""

    config = get_work_type_config(work_type)
    meta = frappe.get_meta(DOCTYPE)

    bank_details_field = meta.get_field("bank_details")
    other_documents_field = meta.get_field(CHILD_TABLE_FIELD)

    bank_details_visible = bool(
        config["bank_details"]
        and bank_details_field
        and bank_details_field.fieldtype == "Small Text"
    )

    other_documents_visible = bool(
        config["other_documents"]
        and other_documents_field
        and other_documents_field.fieldtype == "Table"
        and other_documents_field.options == CHILD_DOCTYPE
    )

    return {
        "bank_details": bank_details_visible,
        "other_documents": other_documents_visible,
    }


def get_text_field_details(work_type, doc):
    """Typable fields for the page, with their current values."""

    meta = frappe.get_meta(DOCTYPE)
    fields = []

    for fieldname in get_allowed_text_fields(work_type):
        field = meta.get_field(fieldname)

        fields.append({
            "fieldname": field.fieldname,
            "label": field.label or field.fieldname.replace("_", " ").title(),
            "fieldtype": field.fieldtype,    # Data / Phone / Small Text
            "options": field.options or "",  # "Email" for personal_email
            "description": field.description or "",
            "reqd": bool(field.reqd),
            "value": doc.get(fieldname) or "",
        })

    return fields


def get_upload_field_details(work_type):
    """Return upload field information for rendering the public upload page."""

    meta = frappe.get_meta(DOCTYPE)
    fields = []

    for fieldname in get_allowed_upload_fields(work_type):
        field = meta.get_field(fieldname)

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
    """Check allowed Attach fields, Other Documents rows, and Bank Details."""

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
    """Return applicant information and allowed fields for the public page."""

    doc = get_support_document(key)

    return {
        "candidate_name": doc.candidate_name,
        "status": doc.status,
        "work_type": doc.work_type,
        "text_fields": get_text_field_details(doc.work_type, doc),
        **get_upload_field_details(doc.work_type),
    }


@frappe.whitelist(allow_guest=True)
def submit_documents(key):
    """Upload supporting documents through the public page."""

    doc = get_support_document(key)

    uploaded_files = frappe.request.files
    form_data = frappe.request.form

    allowed_fields = set(get_allowed_upload_fields(doc.work_type))
    allowed_text_fields = get_allowed_text_fields(doc.work_type)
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

    # Reject file inputs that are not in the list for this Work Type.
    for fieldname in uploaded_files.keys():
        if fieldname not in expected_file_keys:
            frappe.throw("Invalid document upload field.")

    # Reject typed values that are not in the list for this Work Type.
    all_text_fields = {
        name
        for config in FIELDS_BY_WORK_TYPE.values()
        for name in config["text"]
    }

    for fieldname in all_text_fields:
        if form_data.get(fieldname) and fieldname not in allowed_text_fields:
            frappe.throw(f"{fieldname} is not available for this Work Type.")

    # Process the allowed Attach fields.
    for fieldname in allowed_fields:
        uploaded_file = uploaded_files.get(fieldname)

        if not uploaded_file or not uploaded_file.filename:
            continue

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

    # Process Bank Details only when this Work Type allows it.
    bank_details = form_data.get("bank_details")

    if bank_details and not optional_fields["bank_details"]:
        frappe.throw("Bank Details are not available for this Work Type.")

    if optional_fields["bank_details"] and bank_details:
        doc.bank_details = bank_details.strip()
        updates["bank_details"] = bank_details.strip()

    # Process typable fields.
    for fieldname in allowed_text_fields:
        value = form_data.get(fieldname)

        if value is None:
            continue

        value = value.strip()

        if not value:
            continue

        if len(value) > MAX_TEXT_LENGTH:
            frappe.throw(f"{fieldname} is too long.")

        doc.set(fieldname, value)
        updates[fieldname] = value

    # Validate the linked Job Applicant.
    if not doc.job_applicant:
        frappe.throw("Job Applicant is missing.")

    if not frappe.db.exists("Job Applicant", doc.job_applicant):
        frappe.throw("Linked Job Applicant does not exist.")

    # Require at least one document or Bank Details entry.
    if not has_uploaded_documents(doc):
        frappe.throw("Please provide at least one document.")

    # Save uploaded fields and child-table rows.
    doc.acknowledgement = 1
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