
import frappe
from frappe import _

from frappe.model.workflow import get_transitions

from teceze.api.support_documents.service import SupportDocumentsService
from teceze.esign.service import ESignService


@frappe.whitelist()
def get_recruitment_details(job_applicant):
    """
    Fetch associated recruitment records and available
    workflow transitions for a Job Applicant.
    """

    if not job_applicant:
        frappe.throw(_("Job Applicant is required."))

    if not frappe.db.exists("Job Applicant", job_applicant):
        frappe.throw(_("Job Applicant not found."))

    applicant = frappe.get_doc("Job Applicant", job_applicant)
    applicant.check_permission("read")

    # Fetch currently available workflow transitions.
    # Frappe checks the current state, user roles,
    # transition conditions and permissions.
    workflow_transitions = get_transitions(applicant)

    transitions = [
        {
            "action": transition.get("action"),
            "next_state": transition.get("next_state"),
        }
        for transition in workflow_transitions
    ]

    interviews = frappe.get_list(
        "Interview",
        filters={"job_applicant": job_applicant},
        fields=[
            "name",
            "custom_interview_detail",
            "scheduled_on",
            "from_time",
            "to_time",
            "designation",
            "status",
            "average_rating",
        ],
        order_by="scheduled_on desc",
    )

    for row in interviews:
        interview_doc = frappe.get_doc("Interview", row.name)

        row["assigned_interviewers"] = [
            frappe.db.get_value("User", detail.interviewer, "full_name")
            or detail.interviewer
            for detail in interview_doc.get("interview_details", [])
            if detail.interviewer
        ]

    return {
        "workflow": {
            "workflow_state": applicant.get("workflow_state"),
            "transitions": transitions,
        },

        "interviews": interviews,

        "support_documents": frappe.get_list(
            "Support Documents",
            filters={"job_applicant": job_applicant},
            fields=[
                "name",
                "candidate_name",
                "status",
                "link_sent_on",
                "submitted_on",
            ],
            order_by="creation desc",
        ),

        "offer_requests": frappe.get_list(
            "Offer Request",
            filters={"job_applicant": job_applicant},
            fields=[
                "name",
                "role",
                "site_address",
                "salary",
                "contract_duration",
                "status",
                "workflow_state",
            ],
            order_by="creation desc",
        ),

        "job_offers": frappe.get_list(
            "Job Offer",
            filters={"job_applicant": job_applicant},
            fields=[
                "name",
                "applicant_name",
                "custom_job_title",
                "offer_date",
                "custom_joining_date",
                "custom_annual_ctc",
                "status",
                "workflow_state",
            ],
            order_by="creation desc",
        ),

        "esign_requests": frappe.get_list(
            "E-Sign Request",
            filters={"job_applicant": job_applicant},
            fields=[
                "name",
                "job_offer",
                "document_type",
                "status",
                "requested_on",
                "viewed_on",
                "signed_on",
                "expires_on",
            ],
            order_by="creation desc",
        ),
    }


@frappe.whitelist()
def create_support_documents_request(job_applicant):
    """
    Create or reuse a Support Documents request
    and send the upload link.
    """

    if not job_applicant:
        frappe.throw(_("Job Applicant is required."))

    if not frappe.db.exists("Job Applicant", job_applicant):
        frappe.throw(_("Job Applicant not found."))

    applicant = frappe.get_doc("Job Applicant", job_applicant)
    applicant.check_permission("write")

    if not frappe.has_permission("Support Documents", "create"):
        frappe.throw(
            _("You do not have permission to create Support Documents."),
            frappe.PermissionError,
        )

    doc = SupportDocumentsService.create_request(job_applicant)

    return {
        "name": doc.name,
        "status": doc.status,
    }


@frappe.whitelist()
def create_esign_requests(job_offer):
    """
    Create E-Sign requests for a Job Offer.

    The E-Sign service creates the Offer Letter, NDA
    and Terms of Employment requests.
    """

    if not job_offer:
        frappe.throw(_("Job Offer is required."))

    if not frappe.db.exists("Job Offer", job_offer):
        frappe.throw(_("Job Offer not found."))

    offer = frappe.get_doc("Job Offer", job_offer)
    offer.check_permission("read")

    if offer.job_applicant:
        applicant = frappe.get_doc("Job Applicant", offer.job_applicant)
        applicant.check_permission("read")

    if not frappe.has_permission("E-Sign Request", "create"):
        frappe.throw(
            _("You do not have permission to create E-Sign Requests."),
            frappe.PermissionError,
        )

    request = ESignService().create_request(job_offer)

    return {
        "name": request.name,
        "job_offer": job_offer,
    }
