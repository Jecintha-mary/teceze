
import frappe
from frappe import _
from hrms.hr.doctype.job_opening.job_opening import JobOpening

@frappe.whitelist()
@frappe.validate_and_sanitize_search_inputs
def get_recruitment_users(doctype, txt, searchfield, start, page_len, filters):
    allowed_roles = (
        "Recruiter Lead",
        "Recruiter",
        "HR Manager",
        "HR User"
    )

    return frappe.db.sql("""
        SELECT DISTINCT u.name
        FROM `tabUser` u
        INNER JOIN `tabHas Role` r ON r.parent = u.name
        WHERE
            u.enabled = 1
            AND u.name NOT IN ('Administrator', 'Guest')
            AND r.role IN %(roles)s
            AND u.name LIKE %(txt)s
        ORDER BY u.name
        LIMIT %(start)s, %(page_len)s
    """, {
        "roles": allowed_roles,
        "txt": f"%{txt}%",
        "start": start,
        "page_len": page_len
    })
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
        session_sid = frappe.local.session.sid
        session_data = frappe.local.session.data
        form_dict = frappe.local.form_dict

        frappe.set_user("Administrator")

        try:
            super().validate_current_vacancies()
        finally:
            frappe.set_user(current_user)
            # set_user() wipes these, so put them back
            frappe.local.session.sid = session_sid
            frappe.local.session.data = session_data
            frappe.local.form_dict = form_dict
    def on_update(self):
        parent_on_update = getattr(super(), "on_update", None)
        if parent_on_update:
            parent_on_update()

        old_doc = self.get_doc_before_save()
        old_rows = old_doc.get("custom_assigned_recruiter", []) if old_doc else []

        old_recruiters = {
            row.assign_recruiter
            for row in old_rows
            if row.assign_recruiter
        }

        new_recruiters = {
            row.assign_recruiter
            for row in self.get("custom_assigned_recruiter", [])
            if row.assign_recruiter
        }

        # Normal string (no f): Jinja fills in the {{ }} values
        template = """
        <div style="font-family: Arial, Helvetica, sans-serif; background-color: #f5f7fa; padding: 30px 15px;">
        <div style="max-width: 650px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">

            <div style="background-color: #12344d; padding: 20px 25px;">
            <h2 style="margin: 0; color: #ffffff; font-size: 20px;">Job Opening Assigned</h2>
            </div>

            <div style="padding: 25px; color: #334155; font-size: 14px; line-height: 1.6;">
            <p style="margin-top: 0;">Dear <strong style="color: #12344d;">{{ frappe.get_fullname(recruiter) }}</strong>,</p>
            <p>You have been assigned as a recruiter for the Job Opening below.</p>

            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                {% for label, value in [
                ("Job Opening", doc.name),
                ("Job Title", doc.job_title),
                ("Department", doc.custom_department_external if doc.custom_work_type == "External" else doc.department),
                ("Positions", doc.custom_number_of_positions),
                ("Priority", doc.custom_priority_),
                ("Target Date", frappe.utils.formatdate(doc.custom_target_date) if doc.custom_target_date else "")
                ] %}
                <tr>
                <td style="padding: 10px 12px; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0; width: 40%; color: #64748b;"><strong>{{ label }}</strong></td>
                <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0;">{{ value or "-" }}</td>
                </tr>
                {% endfor %}
            </table>

            <div style="text-align: center; margin: 25px 0;">
                <a href="{{ frappe.utils.get_url_to_form('Job Opening', doc.name) }}" style="display: inline-block; background-color: #168aad; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 5px; font-weight: 600;">View Job Opening</a>
            </div>

            <p style="margin-bottom: 0;">Kind regards,<br><strong style="color: #12344d;">HR Team</strong><br><span style="color: #94a3b8; font-size: 12px;">TECEZE Portal</span></p>
            </div>

            <div style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 12px 25px; text-align: center;">
            <span style="font-size: 11px; color: #94a3b8;">This is an automated notification from TECEZE Portal. Please do not reply to this email.</span>
            </div>
        </div>
        </div>
        """

        for recruiter in new_recruiters - old_recruiters:

            email = frappe.db.get_value(
                "User",
                {"name": recruiter, "enabled": 1},
                "email"
            )

            if not email:
                continue

            frappe.sendmail(
                recipients=[email],
                subject=f"Job Opening Assigned: {self.name}",
                message=frappe.render_template(
                    template, {"doc": self, "recruiter": recruiter}
                ),
                reference_doctype=self.doctype,
                reference_name=self.name,
                delayed=True
            )