import traceback
import frappe
import json
import re

from frappe import _
from frappe.model.workflow import apply_workflow
from frappe.utils import now_datetime

from teceze.teceze.overrides.job_applicant_ats_utils import (
    ATSResumeError,
    calculate_ats_score,
)

COVER_LETTER_MAX_LENGTH = 2000
RESUME_EXTENSIONS = ("pdf", "doc", "docx")
def update_required_skills_display(doc, method=None):

    skills = []

    for row in doc.get("custom_required_skils") or []:

        if row.skills:
            skills.append(row.skills)

    doc.custom_skills_ = ", ".join(skills)


# ---------------------------------------------------------
# Job Applicant Validation
# ---------------------------------------------------------

def validate_job_applicant(doc, method=None):
    set_ats_score(doc)
    set_initial_workflow_state(doc)
    validate_cover_letter(doc)
    validate_resume_extension(doc)
    validate_shortlist_requires_feedback(doc)
    validate_onboarding_checklist_before_joined(doc)
    validate_phone_number(doc, method)
    set_collected_document(doc)

    if doc.status == "Open":
        return
    state = (doc.get("workflow_state") or "").strip().lower()

    if state == "supporting documents verified":
        if not (
            doc.get("custom_supporting_docs_collected")
            or doc.get("custom_supporting_docs_pending")
        ):
            frappe.throw(
            _(
                "Please select either 'Supporting Docs Collected' or "
                "'Supporting Docs Pending' in the Onboarding Progress tab to proceed."
            ),
            title=_("Onboarding Checklist Incomplete"),
        )

    if not doc.job_title:
        frappe.throw(
            _("Please select a Job Opening before associating the candidate."),
            title=_("Job Opening Required"),
        )


def set_initial_workflow_state(doc):
    """
    Set initial state only for new Job Applicants.
    Do not directly set Associated here.
    """

    if not doc.is_new():
        return

    doc.workflow_state = "Open"
    doc.status = "Open"


def validate_shortlist_requires_feedback(doc):
    """
    Block moving the applicant to Shortlist
    unless at least one submitted Interview Feedback exists.
    """

    if doc.is_new():
        return

    if "Shortlist" not in (doc.workflow_state, doc.status):
        return

    before = doc.get_doc_before_save()

    if before and "Shortlist" in (before.workflow_state, before.status):
        return

    has_feedback = frappe.db.exists(
        "Interview Feedback",
        {
            "job_applicant": doc.name,
            "docstatus": 1,
        },
    )

    if not has_feedback:
        frappe.throw(
            _("Cannot move to Shortlist. Please submit Interview Feedback first."),
            title=_("Interview Feedback Required"),
        )


def validate_onboarding_checklist_before_joined(doc):
    """Require onboarding checklist items based on work type before Onboarded."""

    if doc.workflow_state != "Onboarding":
        return

    previous = doc.get_doc_before_save()

    # Allow normal edits after the applicant has already been onboarded.
    if previous and previous.workflow_state == "Onboarding":
        return

    work_type = (doc.get("custom_work_type") or "").strip().lower()

    # Internal employees: all five checklist items are mandatory.
    if work_type == "internal":
        required_fields = {
            "custom_supporting_docs_collected": "Supporting Docs Collected",
            "custom_signed_offercontract_received": "Signed Offer/Contract Received",
            "custom_hr_induction": "HR Induction",
            "custom_microsoft_account_access": "Microsoft Account Access",
            "custom_pottu_account_creation": "Pottu Account Creation",
        }

    # External employees: only three checklist items are mandatory.
    elif work_type == "external":
        required_fields = {
            "custom_supporting_docs_collected": "Supporting Docs Collected",
            "custom_signed_offercontract_received": "Signed Offer/Contract Received",
            "custom_microsoft_account_access": "Microsoft Account Access",
        }

    else:
        frappe.throw(
            _("Please select a valid Work Type (Internal or External)."),
            title=_("Work Type Required"),
        )

    missing_items = [
        label
        for fieldname, label in required_fields.items()
        if not doc.get(fieldname)
    ]

    if missing_items:
        frappe.throw(
            _(
                "Complete the following onboarding checklist items "
                "before moving to Onboarded: {0}"
            ).format("<br>".join(missing_items)),
            title=_("Onboarding Checklist Incomplete"),
        )

def auto_associate_job_applicant(doc, method=None):
    """Imported/created applicants with a Job Opening become Associated."""
    if not doc.job_title or doc.workflow_state != "Open":
        return

    try:
        applicant = frappe.get_doc("Job Applicant", doc.name)
        apply_workflow(applicant, "Associate")
    except Exception:
        # Fallback: user may not have the workflow transition permission
        frappe.log_error(
            title=f"Auto associate failed: {doc.name}",
            message=traceback.format_exc(),
        )
        frappe.db.set_value(
            "Job Applicant",
            doc.name,
            {"workflow_state": "Associated", "status": "Associated"},
            update_modified=False,
        )


# ---------------------------------------------------------
# Cover Letter Validation
# ---------------------------------------------------------

def validate_cover_letter(doc):
    letter = doc.cover_letter or ""

    if len(letter) > COVER_LETTER_MAX_LENGTH:
        frappe.throw(
            _("Cover Letter must be within {0} characters. Current: {1}").format(
                COVER_LETTER_MAX_LENGTH,
                len(letter),
            )
        )


# ---------------------------------------------------------
# Resume Validation
# ---------------------------------------------------------

def validate_resume_extension(doc):
    if not doc.resume_attachment:
        return

    ext = doc.resume_attachment.rsplit(".", 1)[-1].lower()

    if ext not in RESUME_EXTENSIONS:
        frappe.throw(
            _("Resume must be a PDF, DOC or DOCX file.")
        )


# ---------------------------------------------------------
# ATS Score Calculation
# ---------------------------------------------------------

def set_ats_score(doc):
    """
    Recalculate ATS Score only when resume,
    cover letter or Job Opening changes.
    """

    inputs = (
        "resume_attachment",
        "cover_letter",
        "job_title",
    )

    if not doc.meta.has_field("custom_ats_score") or (
        not doc.is_new()
        and not any(doc.has_value_changed(field) for field in inputs)
    ):
        return

    doc.custom_ats_score = 0

    try:
        doc.custom_ats_score = calculate_ats_score(doc) or 0

    except Exception as e:
        resume_problem = isinstance(e, ATSResumeError)

        title = (
            _("ATS Score not calculated")
            if resume_problem
            else _("ATS Score calculation failed")
        )

        frappe.log_error(
            title=f"{title}: {doc.name or doc.email_id}",
            message=(
                f"{e}\n"
                f"Resume: {doc.resume_attachment or '-'}\n"
                f"Job Opening: {doc.job_title or '-'}\n\n"
                + traceback.format_exc()
            ),
            reference_doctype=doc.doctype,
            reference_name=doc.name,
        )

        if resume_problem and frappe.session.user != "Guest":
            frappe.msgprint(
                str(e),
                title=title,
                indicator="orange",
                alert=True,
            )


# ---------------------------------------------------------
# Mobile Number Validation
# ---------------------------------------------------------
def validate_mobile_number_format(mobile):
    try:
        frappe.utils.validate_phone_number_with_country_code(
            mobile,
            fieldname="custom_mobile_number",
        )
    except frappe.ValidationError:
        frappe.throw(
            _(
                "Please enter a valid mobile number. "
                "Check the country code and number of digits."
            ),
            title=_("Invalid Mobile Number"),
        )

def validate_phone_number(doc, method=None):
    mobile = (doc.custom_mobile_number or "").strip()

    # Mandatory validation is handled by Customize Form
    if not mobile:
        return

    # Allow digits and valid phone formatting characters
    if not re.fullmatch(r"\+?[0-9\s().-]+", mobile):
        frappe.throw(
            _(
                "Mobile Number can contain only digits "
                "and valid phone formatting characters."
            )
        )

    # General validation when Country is not selected
    if not doc.country:
        validate_mobile_number_format(mobile)
        return

    # Fetch country-specific phone rules
    code, max_length = frappe.db.get_value(
        "Country",
        doc.country,
        ["custom_phone_code", "custom_max_length"],
    ) or (None, None)

    if not code:
        frappe.throw(
            _("Phone code is not configured for {0}.").format(
                doc.country
            )
        )

    code_digits = re.sub(r"\D", "", code)
    number_digits = re.sub(r"\D", "", mobile)

    # Validate country calling code
    if not number_digits.startswith(code_digits):
        frappe.throw(
            _("Mobile Number must use the {0} country code (+{1}).").format(
                doc.country,
                code_digits,
            )
        )

    # Extract local number after country code
    local_number = number_digits[len(code_digits):]

    if not local_number:
        frappe.throw(
            _("Please enter the Mobile Number after the country code.")
        )

    # Validate country-specific number length
    if max_length and len(local_number) != int(max_length):
        frappe.throw(
            _(
                "For {0}, Mobile Number must contain exactly "
                "{1} digits after the country code."
            ).format(
                doc.country,
                max_length,
            )
        )

    validate_mobile_number_format(mobile)


# ---------------------------------------------------------
# Applicant Activity History
# ---------------------------------------------------------

# def on_update(doc, method=None):
#     prev = doc.get_doc_before_save()
#
#     old_workflow = prev.workflow_state if prev else None
#     new_workflow = doc.workflow_state
#
#     old_status = prev.status if prev else None
#     new_status = doc.status
#
#     # Prefer workflow state changes.
#     if old_workflow != new_workflow and new_workflow:
#         old_state = old_workflow or old_status or ""
#         new_state = new_workflow
#
#     # Track status changes when workflow state remains unchanged.
#     elif old_status != new_status and new_status:
#         old_state = old_status or old_workflow or ""
#         new_state = new_status
#
#     else:
#         return
#
#     # Avoid recording identical transitions.
#     if old_state == new_state:
#         return
#
#     activities = _load(doc.get("custom_activity_history"))
#
#     if activities:
#         last = activities[-1]
#         if (
#             last.get("old_state") == old_state
#             and last.get("new_state") == new_state
#         ):
#             return
#
#     user = frappe.session.user
#
#     activities.append({
#         "old_state": old_state,
#         "new_state": new_state,
#         "user": user,
#         "user_name": frappe.db.get_value("User", user, "full_name") or user,
#         "creation": now_datetime().strftime("%Y-%m-%d %H:%M:%S"),
#     })
#
#     frappe.db.set_value(
#         "Job Applicant",
#         doc.name,
#         "custom_activity_history",
#         json.dumps(activities),
#         update_modified=False
#     )


def _load(raw):
    if not raw:
        return []

    if isinstance(raw, list):
        return raw

    try:
        data = json.loads(raw)
        return data if isinstance(data, list) else []

    except (ValueError, TypeError):
        return []


@frappe.whitelist()
def get_applicant_activity_log(applicant):
    doc = frappe.get_doc("Job Applicant", applicant)

    if not frappe.has_permission(
        "Job Applicant",
        "read",
        doc=doc,
    ):
        frappe.throw(
            _("Not permitted to view this Job Applicant.")
        )

    def full_name(user):
        return frappe.db.get_value(
            "User",
            user,
            "full_name",
        ) or user

    # First row = creation
    activities = [{
        "old_state": "",
        "new_state": "Open",
        "user": doc.owner,
        "user_name": full_name(doc.owner),
        "creation": str(doc.creation),
    }]

    previous = "Open"

    # Fetch workflow comments
    comments = frappe.get_all(
        "Comment",
        filters={
            "reference_doctype": "Job Applicant",
            "reference_name": applicant,
            "comment_type": "Workflow",
        },
        fields=[
            "content",
            "comment_email",
            "creation",
        ],
        order_by="creation asc",
    )

    for c in comments:
        new_state = (c.content or "").strip()

        if not new_state or new_state == previous:
            continue

        activities.append({
            "old_state": previous,
            "new_state": new_state,
            "user": c.comment_email,
            "user_name": full_name(c.comment_email),
            "creation": str(c.creation),
        })

        previous = new_state

    # Add current state if no workflow comment exists
    current = doc.workflow_state or doc.status

    if current and current != previous:
        activities.append({
            "old_state": previous,
            "new_state": current,
            "user": doc.modified_by,
            "user_name": full_name(doc.modified_by),
            "creation": str(doc.modified),
        })

    return {
        "activities": activities
    }


# ---------------------------------------------------------
# Applicant Dashboard Status Counts
# ---------------------------------------------------------

@frappe.whitelist()
def get_applicant_status_counts():
    """
    Dashboard API:
    Returns applicant counts grouped by status.
    """

    rows = frappe.db.sql(
        """
        SELECT
            COALESCE(status, 'Open') AS status,
            COUNT(name) AS count
        FROM `tabJob Applicant`
        GROUP BY status
        ORDER BY status
        """,
        as_dict=True,
    )

    return rows
def set_collected_document(doc):
    # Only when ticked and still empty (HR's manual choice is not overwritten)
    if not doc.get("custom_supporting_docs_collected"):
        return
    if doc.get("custom_collected_document"):
        return

    name = frappe.db.get_value(
        "Support Documents",
        {
            "job_applicant": doc.name,
            "status": ["not in", ["Cancelled", "Expired"]],
        },
        "name",
        order_by="creation desc",
    )

    if name:
        doc.custom_collected_document = name
