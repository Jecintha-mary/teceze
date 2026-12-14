
import frappe
from frappe import _
from hrms.hr.doctype.job_opening.job_opening import JobOpening


# --------------------------------------------------
# Job Opening KPI Dashboard API
# --------------------------------------------------

@frappe.whitelist()
def get_job_opening_kpi_data():

    openings = frappe.get_list(
        "Job Opening",
        fields=["name", "status", "vacancies"],
        limit_page_length=0
    )

    total_openings = len(openings)
    in_progress = 0
    on_hold = 0
    filled = 0 
    total_vacancies = 0

    for opening in openings:

        if opening.status == "In Progress":
            in_progress += 1

        elif opening.status == "On Hold":
            on_hold += 1

        elif opening.status == "Filled":
            filled += 1

        vacancies = frappe.utils.flt(opening.vacancies)
        total_vacancies += vacancies


    remaining_vacancies = total_vacancies 
    return {
        "total_openings": total_openings,
        "in_progress": in_progress,
        "on_hold": on_hold,
        "filled": filled,
        "total_vacancies": total_vacancies,
        "remaining_vacancies": remaining_vacancies
    }


# --------------------------------------------------
# Associated Applicants API
# --------------------------------------------------

@frappe.whitelist()
def get_job_opening_details(job_opening):

    if not job_opening:
        frappe.throw(_("Job Opening is required."))

    if not frappe.db.exists("Job Opening", job_opening):
        frappe.throw(_("Job Opening not found."))

    opening = frappe.get_doc("Job Opening", job_opening)
    opening.check_permission("read")

    applicants = frappe.get_list(
        "Job Applicant",
        filters={
            "job_title": job_opening
        },
        fields=[
            "name",
            "applicant_name",
            "email_id",
            "custom_work_type",
            "status",
            "custom_assigned_recruiter",
            "creation"
        ],
        order_by="creation desc",
        limit_page_length=0
    )

    return {
        "applicants": applicants,
        "total_applicants": len(applicants)
    }


# --------------------------------------------------
# Job Opening Workflow Activity API
# --------------------------------------------------

@frappe.whitelist()
def get_job_opening_activity_log(job_opening):

    if not job_opening:
        frappe.throw(_("Job Opening is required."))

    if not frappe.db.exists("Job Opening", job_opening):
        frappe.throw(_("Job Opening not found."))

    doc = frappe.get_doc("Job Opening", job_opening)
    doc.check_permission("read")

    def full_name(user):
        if not user:
            return "System"

        return (
            frappe.db.get_value("User", user, "full_name")
            or user
        )

    activities = [{
        "old_state": "",
        "new_state": "Created",
        "user": doc.owner,
        "user_name": full_name(doc.owner),
        "creation": str(doc.creation)
    }]

    previous = "Created"

    comments = frappe.get_all(
        "Comment",
        filters={
            "reference_doctype": "Job Opening",
            "reference_name": job_opening,
            "comment_type": "Workflow"
        },
        fields=[
            "content",
            "comment_email",
            "creation"
        ],
        order_by="creation asc"
    )

    for comment in comments:

        new_state = (comment.content or "").strip()

        if not new_state or new_state == previous:
            continue

        user = comment.comment_email or doc.owner

        activities.append({
            "old_state": previous,
            "new_state": new_state,
            "user": user,
            "user_name": full_name(user),
            "creation": str(comment.creation)
        })

        previous = new_state

    current = doc.get("workflow_state") or doc.get("status")

    if current and current != previous:

        user = doc.modified_by or doc.owner

        activities.append({
            "old_state": previous,
            "new_state": current,
            "user": user,
            "user_name": full_name(user),
            "creation": str(doc.modified)
        })

    return {
        "activities": activities
    }


# --------------------------------------------------
# Custom Job Opening Controller
# --------------------------------------------------

class CustomJobOpening(JobOpening):

    def validate(self):

        super().validate()

        duplicate_route = frappe.db.exists(
            "Job Opening",
            {
                "route": self.route,
                "name": ["!=", self.name]
            }
        )

        if duplicate_route:
            self.route = (
                f"{self.route}-{frappe.scrub(self.name)}"
            )

    def validate_current_vacancies(self):

        if not self.designation:
            return

        current_user = frappe.session.user
        frappe.set_user("Administrator")

        try:
            super().validate_current_vacancies()
        finally:
            frappe.set_user(current_user)
