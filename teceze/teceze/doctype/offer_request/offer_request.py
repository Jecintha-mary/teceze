# Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.model.workflow import apply_workflow, get_transitions

# Offer Request workflow_state -> Job Applicant status / workflow_state
STATE_MAP = {
    "Offer Request": "Offer Request",
    "Revision Required": "Offer Request Revision",
    "Offer Request Send to HR": "Offer Request Sent to HR",
}

# Applicant may move to the key only from these states (never backwards)
ALLOWED_FROM = {
    "Offer Request": ("Supporting Documents Verified", "Offer Request Revision"),
    "Offer Request Revision": ("Offer Request",),
    "Offer Request Sent to HR": ("Offer Request",),
}

EDITABLE_FIELDS = (
    "role", "nature_of_contract", "contract_duration", "start_date",
    "willing_to_go_onsite", "site_address", "visa", "currency", "salary",
    "payment_terms", "taxation", "emergency_contact", "bank_details",
    "support_document", "resume_attachment", "id_proof", "job_description",
)


class OfferRequest(Document):
    def validate(self):
        if self.workflow_state == "Offer Request":
            self.status = "Offer Request"

    def on_update(self):
        # Sync only when the workflow state really changed (no duplicate updates)
        if not self.job_applicant or not self.has_value_changed("workflow_state"):
            return

        target = STATE_MAP.get(self.workflow_state)
        if target:
            sync_applicant(self.job_applicant, target)


def sync_applicant(applicant, target):
    """Set Job Applicant status + workflow_state in ONE write.

    db.set_value does not trigger Job Applicant hooks, so there is no save loop.
    """
    current = frappe.db.get_value("Job Applicant", applicant, "workflow_state")

    if current == target or current not in ALLOWED_FROM.get(target, ()):
        return

    frappe.db.set_value(
        "Job Applicant",
        applicant,
        {"status": target, "workflow_state": target},
    )

    frappe.get_doc({
        "doctype": "Comment",
        "comment_type": "Workflow",
        "reference_doctype": "Job Applicant",
        "reference_name": applicant,
        "content": target,
    }).insert(ignore_permissions=True)

    frappe.publish_realtime(
        "doc_update",
        {"doctype": "Job Applicant", "name": applicant},
        doctype="Job Applicant",
        docname=applicant,
        after_commit=True,
    )


def _check_applicant_action(applicant, action):
    """The server does the applicant transition, so check the role here."""
    app = frappe.get_doc("Job Applicant", applicant)
    if action not in {t.action for t in get_transitions(app)}:
        frappe.throw(
            _("You are not allowed to do '{0}' in the current state.").format(action)
        )


@frappe.whitelist()
def create_offer_request(applicant, data):
    data = frappe.parse_json(data)

    if not frappe.has_permission("Job Applicant", "write", doc=applicant):
        frappe.throw(_("Not permitted to update this Job Applicant."))

    offer = frappe.get_doc({
        "doctype": "Offer Request",
        **data,
        "job_applicant": applicant,
    })
    offer.insert()

    apply_workflow(offer, "Send For Approval")

    return offer.name


@frappe.whitelist()
def request_revision_by_applicant(applicant: str, reason: str):
    """Recruiter Lead clicks 'Requested Offer Request Revision' on the Job Applicant."""
    reason = (reason or "").strip()
    if not reason:
        frappe.throw(_("Reason for Revision is mandatory."))

    _check_applicant_action(applicant, "Requested Offer Request Revision")

    name = frappe.db.get_value(
        "Offer Request",
        {"job_applicant": applicant, "workflow_state": "Offer Request"},
        "name",
        order_by="modified desc",
    )
    if not name:
        frappe.throw(_("No Offer Request found in 'Offer Request' state."))

    doc = frappe.get_doc("Offer Request", name)
    doc.check_permission("write")

    # db_set does not fire on_update, so the applicant is synced once, below
    doc.db_set({
        "reason_for_revision": reason,
        "workflow_state": "Revision Required",
        "status": "Revision Required",
    })
    sync_applicant(applicant, "Offer Request Revision")
    doc.add_comment("Comment", _("Revision requested: {0}").format(reason))

    return name


@frappe.whitelist()
def resubmit_offer_request(name: str, data):
    """Recruiter corrects the data and clicks 'Send For Approval' on the Job Applicant."""
    data = frappe.parse_json(data)

    doc = frappe.get_doc("Offer Request", name)
    doc.check_permission("write")

    if doc.workflow_state != "Revision Required":
        frappe.throw(_("Only an Offer Request in 'Revision Required' can be resubmitted."))

    _check_applicant_action(doc.job_applicant, "Send For Approval")

    doc.update({k: data.get(k) for k in EDITABLE_FIELDS if k in data})
    doc.save()

    # No transition exists on the Offer Request for this, so set the state directly
    doc.db_set({"workflow_state": "Offer Request", "status": "Offer Request"})
    sync_applicant(doc.job_applicant, "Offer Request")
    doc.add_comment("Comment", _("Resubmitted for approval after revision."))

    return doc.workflow_state


@frappe.whitelist()
def request_revision(name: str, reason: str):
    """Used when the Lead clicks 'Request Revision' on the Offer Request form itself."""
    reason = (reason or "").strip()
    if not reason:
        frappe.throw(_("Reason for Revision is mandatory."))

    doc = frappe.get_doc("Offer Request", name)
    doc.check_permission("write")

    if doc.workflow_state != "Offer Request":
        frappe.throw(_("Revision can only be requested in the 'Offer Request' state."))

    # apply_workflow reloads the doc, so save the reason first
    doc.db_set("reason_for_revision", reason, update_modified=False)
    apply_workflow(doc, "Request Revision")  # on_update syncs the applicant
    doc.add_comment("Comment", _("Revision requested: {0}").format(reason))

    return doc.workflow_state