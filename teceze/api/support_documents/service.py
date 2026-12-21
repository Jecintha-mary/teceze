
import frappe
from frappe.utils import add_days, get_url, now_datetime

from teceze.esign.token import TokenService
from teceze.api.support_documents.email import SupportDocumentsEmail


DOCTYPE = "Support Documents"

INTERNAL_DOCUMENT_FIELDS = [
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
]

EXTERNAL_DOCUMENT_FIELDS = [
    "visa",
]

COMMON_DOCUMENT_FIELDS = [
    "passport",
    "present_address_proof",
    "permanent_address_proof",
]


@frappe.whitelist()
def get_applicant_details(job_applicant):
    """
    Fetch applicant details from Job Applicant.
    Used by HR form and automatic document collection.
    """

    if not job_applicant:
        frappe.throw("Please select a Job Applicant.")

    if not frappe.db.exists("Job Applicant", job_applicant):
        frappe.throw("Selected Job Applicant does not exist.")

    applicant = frappe.get_doc("Job Applicant", job_applicant)
    meta = frappe.get_meta("Job Applicant")

    def get_field_value(fieldnames):
        for fieldname in fieldnames:
            if meta.has_field(fieldname) and applicant.get(fieldname):
                return applicant.get(fieldname)
        return None

    return {
        "candidate_name": applicant.applicant_name,
        "email": get_field_value(
            ("email_id", "email", "applicant_email")
        ),
        "phone_number": get_field_value(
            ("phone", "mobile_no", "phone_number", "mobile")
        ),
        "job_title": applicant.job_title,
        "work_type": applicant.get("custom_work_type"),
    }


def has_uploaded_documents(doc):
    """
    Check whether at least one document or External bank details
    is available.
    """

    if doc.work_type == "Internal":
        document_fields = (
            INTERNAL_DOCUMENT_FIELDS + COMMON_DOCUMENT_FIELDS
        )

    elif doc.work_type == "External":
        document_fields = (
            EXTERNAL_DOCUMENT_FIELDS + COMMON_DOCUMENT_FIELDS
        )

    else:
        frappe.throw("Invalid applicant Work Type.")

    for fieldname in document_fields:
        if doc.get(fieldname):
            return True

    if doc.work_type == "External" and doc.get("bank_details"):
        return True

    return False


class SupportDocumentsService:

    @staticmethod
    def create_request(job_applicant):
        """
        Create or reuse Support Documents and send
        the applicant upload link.
        """

        existing_name = frappe.db.exists(
            DOCTYPE,
            {"job_applicant": job_applicant}
        )

        if existing_name:
            doc = frappe.get_doc(DOCTYPE, existing_name)

            # Prevent duplicate emails
            if doc.status == "Link Sent":
                return doc

            # Do not reopen completed or inactive requests
            if doc.status in (
                "Submitted",
                "Under Review",
                "Verified",
                "Rejected",
                "Expired",
                "Cancelled",
            ):
                return doc

            if doc.status != "Pending":
                frappe.throw(
                    f"Cannot send an upload link for status: {doc.status}"
                )

        else:
            details = get_applicant_details(job_applicant)

            doc = frappe.new_doc(DOCTYPE)

            doc.job_applicant = job_applicant
            doc.candidate_name = details.get("candidate_name")
            doc.email = details.get("email")
            doc.phone_number = details.get("phone_number")
            doc.job_title = details.get("job_title")
            doc.work_type = details.get("work_type")
            doc.status = "Pending"

            doc.insert(ignore_permissions=True)

        if not doc.email:
            frappe.throw("Applicant email address is missing.")

        if not doc.token:
            doc.token = TokenService.generate()

        encrypted_token = TokenService.encrypt(doc.token)

        if not doc.expires_on:
            doc.expires_on = add_days(now_datetime(), 7)

        doc.save(ignore_permissions=True)

        upload_url = (
            f"{get_url()}/support-documents/new"
            f"?key={encrypted_token}"
        )

        # Existing email implementation is preserved
        SupportDocumentsEmail.send(
            applicant_email=doc.email,
            applicant_name=doc.candidate_name,
            upload_url=upload_url
        )

        doc.db_set("link_sent_on", now_datetime())
        doc.db_set("status", "Link Sent")

        return doc


def validate_support_documents(doc, method=None):
    """
    Populate applicant details and validate document submission.
    """

    if doc.job_applicant:
        details = get_applicant_details(doc.job_applicant)

        doc.candidate_name = details.get("candidate_name")
        doc.email = details.get("email")
        doc.phone_number = details.get("phone_number")
        doc.job_title = details.get("job_title")
        doc.work_type = details.get("work_type")

    # Validate only when entering Submitted status
    previous = doc.get_doc_before_save()  

    entering_submitted = (
        doc.status == "Submitted"
        and (
            not previous
            or previous.status != "Submitted"
        )
    )
    

    if entering_submitted and not has_uploaded_documents(doc):
        frappe.throw(
            "Please attach at least one supporting document "
            "before marking documents as received."
        )

def on_support_documents_update(doc, method=None):
    """
    Update Job Applicant when Support Documents becomes Submitted.
    """

    previous = doc.get_doc_before_save()

    if (
        doc.status == "Submitted"
        and previous
        and previous.status != "Submitted"
    ):
        if not doc.job_applicant:
            frappe.throw("Please select a Job Applicant.")

        if not frappe.db.exists("Job Applicant", doc.job_applicant):
            frappe.throw("Linked Job Applicant does not exist.")

        frappe.db.set_value(
            "Job Applicant",
            doc.job_applicant,
            {
                "status": "Supporting Documents Received",
                "workflow_state": "Supporting Documents Received",
                "custom_collected_document": doc.name, 
            },
        )

        frappe.publish_realtime(
            "doc_update",
            {
                "doctype": "Job Applicant",
                "name": doc.job_applicant,
            },
            doctype="Job Applicant",
            docname=doc.job_applicant,
        )


def on_job_applicant_update(doc, method=None):
    """
    Automatically create or reuse Support Documents when
    Job Applicant status changes to Initiate Document Collection.
    """

    previous = doc.get_doc_before_save()

    if (
        doc.status == "Initiate Document Collection"
        and (not previous or previous.status != doc.status)
    ):
        SupportDocumentsService.create_request(doc.name)
