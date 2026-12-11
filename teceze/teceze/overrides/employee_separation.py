import json
import re

import frappe
from frappe import _
from frappe.model.workflow import apply_workflow
from frappe.utils import add_days, add_months, getdate


CLEARANCES = {
    "IT Clearance": {
        "role": "IT",
        "status_fields": ["it_clearance_status", "custom_it_clearance_status"],
    },
    "Finance Clearance": {
        "role": "Finance",
        "status_fields": ["custom_finance_clearance_status", "finance_clearance_status"],
    },
}

FULL_ACCESS_ROLES = {"System Manager", "HR Manager"}

CLEARANCE_LINK_FIELDS = {
    "IT Clearance": "custom_it",
    "Finance Clearance": "custom_finance_",
}

EXIT_INTERVIEW_FIELDS = (
    "custom_reason_for_leaving",
    "custom_organizational_feedback",
    "custom_work_environment_feedback",
    "custom_management_feedback",
    "custom_suggestions_for_improvement",
)
EXIT_INTERVIEW_SUBMITTED_FIELD = "custom_exit_interview_submitted"

FINAL_CLOSURE_FIELDS = (
    "custom_kt_verified",
    "custom_it__finance_clearances_verified",
    "custom_exit_interview_verified",
    "custom_final_hr_comments",
)

ACTIVITY_FIELD = "custom_activity_history"


#helpers

def _get_state_field(doctype):
    return (
        frappe.db.get_value(
            "Workflow",
            {"document_type": doctype, "is_active": 1},
            "workflow_state_field",
        )
        or "workflow_state"
    )


def _get_status_field(doctype, candidates):
    meta = frappe.get_meta(doctype)
    for fieldname in candidates:
        if meta.has_field(fieldname):
            return fieldname
    return None


def _get_clearance_state(doctype, separation):
    return frappe.db.get_value(
        doctype, {"employee_separation": separation}, _get_state_field(doctype)
    )


def _to_date(value):
    return getdate(value) if value else None


def _has_full_access(user, roles):
    return user == "Administrator" or bool(FULL_ACCESS_ROLES & roles)


def _is_admin(user=None):
    user = user or frappe.session.user
    return user == "Administrator" or "System Manager" in frappe.get_roles(user)


def _moved(doc, from_state, to_state):
    """True only on the save where the workflow moves from_state -> to_state."""
    old_doc = doc.get_doc_before_save()
    return bool(
        old_doc
        and old_doc.custom_workflow_state == from_state
        and doc.custom_workflow_state == to_state
    )


def _exit_interview_done(doc):
    """True when all five exit interview fields are filled."""
    return all(doc.get(field) for field in EXIT_INTERVIEW_FIELDS)


def _get_policy_notice_period():
    return (frappe.db.get_single_value("Teceze Settings", "notice_period") or "").strip()


def _add_notice_period(start_date, notice_period):
    """Understands '3 Months', '1 Month', '45 Days', '2 Weeks'. Returns None if unreadable."""
    match = re.match(
        r"^\s*(\d+)\s*(day|days|week|weeks|month|months)\s*$",
        notice_period or "",
        re.IGNORECASE,
    )
    if not start_date or not match:
        return None

    value = int(match.group(1))
    unit = match.group(2).lower()

    if unit.startswith("month"):
        return add_months(start_date, value)
    if unit.startswith("week"):
        return add_days(start_date, value * 7)
    return add_days(start_date, value)


@frappe.whitelist()
def get_default_notice_period():
    """Returns only the notice period, so employees don't need
    permission on Teceze Settings. Used by the form to show the value
    before the resignation is saved or submitted."""
    return _get_policy_notice_period()

# TEAM EMAIL FETCHING


def set_team_emails(doc, method=None):
    """Fetch team emails from Teceze Settings."""

    it_email = frappe.db.get_single_value("Teceze Settings", "it_team") or ""
    hr_email = frappe.db.get_single_value("Teceze Settings", "hr_team") or ""

    if doc.doctype == "Employee Separation":
        doc.custom_it_team_mail = it_email

    elif doc.doctype == "IT Clearance":
        doc.it_team = it_email
        doc.hr_team = hr_email

    elif doc.doctype == "Finance Clearance":
        doc.custom_hr_team_mail = hr_email


#  EMPLOYEE -> MANAGER -> HR

def fetch_reporting_manager_email(doc, method=None):
    # the resigning employee's own user (used to stop self-approval)
    doc.custom_employee_user = (
        frappe.db.get_value("Employee", doc.employee, "user_id") if doc.employee else None
    )

    reporting_manager = (
        frappe.db.get_value("Employee", doc.employee, "reports_to") if doc.employee else None
    )

    if not reporting_manager:
        doc.custom_reporting_manager_user = None
        return

    manager = frappe.db.get_value(
        "Employee", reporting_manager, ["user_id", "company_email"], as_dict=True
    )
    doc.custom_reporting_manager_user = (
        (manager.user_id or manager.company_email) if manager else None
    )


def calculate_last_working_date(doc, method=None):
    # Notice period comes from Teceze Settings. 
    if doc.is_new() or not doc.get("custom_resignation_submitted"):
        policy = _get_policy_notice_period()
        if policy:
            doc.custom_notice_period = policy

    # Last Working Date is calculated
    doc.custom_last_working_date = _add_notice_period(
        doc.custom_resignation_date, doc.custom_notice_period
    )

    # HR's revised date cannot be before the resignation date
    if (
        doc.get("custom_revised_last_working_date")
        and doc.custom_resignation_date
        and getdate(doc.custom_revised_last_working_date) < getdate(doc.custom_resignation_date)
    ):
        frappe.throw(_("Revised Last Working Date cannot be before the Resignation Date."))

    # Mirror HR's revised date into the Details tab (read only there)
    doc.custom_revised_lwd = doc.get("custom_revised_last_working_date") or None


def validate_own_resignation(doc, method=None):
    if not doc.is_new():
        return

    user = frappe.session.user
    if _has_full_access(user, set(frappe.get_roles(user))):
        return

    if frappe.db.get_value("Employee", doc.employee, "user_id") != user:
        frappe.throw("You can only create a resignation for yourself.")


def validate_duplicate_resignation(doc, method=None):
    if not doc.is_new():
        return

    if not doc.employee:
        return

    existing = frappe.db.sql(
        """
        SELECT name, custom_workflow_state
        FROM `tabEmployee Separation`
        WHERE employee = %s
          AND docstatus < 2
          AND IFNULL(custom_workflow_state, 'Draft') NOT IN ('Cancelled', 'Rejected')
          AND (
              IFNULL(custom_resignation_submitted, 0) = 1
              OR custom_workflow_state != 'Draft'
          )
        LIMIT 1
        """,
        (doc.employee,),
        as_dict=True,
    )

    if existing:
        frappe.throw(
            _("You already have an active or submitted resignation: {0}").format(
                existing[0].name
            )
        )


def track_resignation_submission(doc, method=None):
    old_doc = doc.get_doc_before_save()

    if (
        old_doc
        and old_doc.custom_workflow_state != "Pending Manager Approval"
        and doc.custom_workflow_state == "Pending Manager Approval"
    ):
        doc.custom_resignation_submitted = 1


def validate_reporting_manager_exists(doc, method=None):
    if not _moved(doc, "Draft", "Pending Manager Approval"):
        return

    if not doc.custom_reporting_manager_user:
        frappe.throw(
            _("No reporting manager (with a user ID) is set for this employee. Please contact HR.")
        )


def prevent_self_approval(doc, method=None):
    """The resigning employee cannot move their own request forward.
    Covers a reporting manager or HR Manager who is also the employee.
    The employee may still raise or cancel (withdraw) their own request."""
    old_doc = doc.get_doc_before_save()
    if not old_doc or old_doc.custom_workflow_state == doc.custom_workflow_state:
        return

    user = frappe.session.user
    if _is_admin(user):
        return

    if not doc.employee or frappe.db.get_value("Employee", doc.employee, "user_id") != user:
        return

    # Raising the request is allowed
    if (
        old_doc.custom_workflow_state == "Draft"
        and doc.custom_workflow_state == "Pending Manager Approval"
    ):
        return

    # cancelling their own request is allowed
    if doc.custom_workflow_state == "Cancelled":
        return

    frappe.throw(
        _("You cannot approve or process your own separation request. Another approver must do this."),
        title=_("Not Allowed"),
    )


def validate_reporting_manager_fields(doc, method=None):

    if not _moved(doc, "Pending Manager Approval", "Pending HR Review"):
        return

    if frappe.session.user != doc.custom_reporting_manager_user:
        return

    for field in (
        "custom_kt_transfer_employee_name",
        "custom_kt_handover_plan",
        "custom_pending_tasks__responsibilities",
        "custom_manager_comments",
    ):
        if not doc.get(field):
            frappe.throw(f"{doc.meta.get_label(field)} is mandatory.")


def validate_hr_fields(doc, method=None):
    old_doc = doc.get_doc_before_save()

    if not old_doc or old_doc.custom_workflow_state == doc.custom_workflow_state:
        return

    if old_doc.custom_workflow_state != "Pending HR Review":
        return

    if doc.custom_workflow_state == "Pending Exit Process":
        # HR clicks "Approve"
        if not (doc.get("custom_revised_last_working_date") or doc.custom_last_working_date):
            frappe.throw(
                _("Last Working Date could not be calculated. Check the Notice Period in Teceze Settings (for example: 3 Months).")
            )
        required = ["custom_hr_comments"]
    elif doc.custom_workflow_state == "Rejected":
        required = ["custom_hr_comments"]
    else:
        return

    for field in required:
        if not doc.get(field):
            frappe.throw(f"{doc.meta.get_label(field)} is mandatory.")


# EXIT PROCESS: EXIT INTERVIEW + IT + FINANCE

def validate_exit_interview_submission(doc, method=None):
    """Auto-submit: the exit interview counts as submitted the first time the
    employee saves it with all five fields filled (during the exit process).
    The hidden 'submitted' marker is what opens the tab to the manager and HR
    and locks the interview. Nobody ticks it by hand."""
    if (
        doc.custom_workflow_state == "Pending Exit Process"
        and not doc.get(EXIT_INTERVIEW_SUBMITTED_FIELD)
        and _exit_interview_done(doc)
    ):
        doc.set(EXIT_INTERVIEW_SUBMITTED_FIELD, 1)


def validate_department_clearances_completed(doc, method=None):
    # HR clicks "Complete Process" (the three tasks can finish in any order)
    if not _moved(doc, "Pending Exit Process", "Pending Final Closure"):
        return

    pending = []

    for doctype in CLEARANCES:
        state = _get_clearance_state(doctype, doc.name)
        if (state or "").strip().lower() != "completed":
            pending.append(f"{doctype} is {state or 'not created'}")

    if not _exit_interview_done(doc):
        pending.append("Exit Interview is not filled by the employee")

    if pending:
        frappe.throw(
            "Cannot complete the exit process. " + "; ".join(pending) + ".",
            title="Exit Process Pending",
        )


def validate_final_closure_fields(doc, method=None):
    # HR clicks "Close Exit"
    if not _moved(doc, "Pending Final Closure", "Completed"):
        return

    for field in FINAL_CLOSURE_FIELDS:
        if not doc.get(field):
            frappe.throw(f"{doc.meta.get_label(field)} is mandatory.")


# FIELD ACCESS VALIDATION

def validate_field_access(doc, method=None):
    user = frappe.session.user
    roles = frappe.get_roles(user)

    if user == "Administrator" or "System Manager" in roles:
        return

    old_doc = doc.get_doc_before_save()
    if not old_doc:
        return

    own_record = bool(doc.employee) and (
        frappe.db.get_value("Employee", doc.employee, "user_id") == user
    )
    is_hr = "HR Manager" in roles and not own_record
    is_manager = user == doc.custom_reporting_manager_user and not own_record

    # Resignation date and notice period are locked once the resignation is raised
    if (old_doc.custom_workflow_state or "Draft") != "Draft":
        if _to_date(old_doc.custom_resignation_date) != _to_date(doc.custom_resignation_date):
            frappe.throw(
                _("{0} cannot be changed after the resignation is raised.").format(
                    doc.meta.get_label("custom_resignation_date")
                )
            )

        if (old_doc.custom_notice_period or None) != (doc.custom_notice_period or None):
            frappe.throw(
                _("{0} cannot be changed after the resignation is raised.").format(
                    doc.meta.get_label("custom_notice_period")
                )
            )

    manager_fields = {
        "custom_kt_transfer_employee_name",
        "custom_kt_handover_plan",
        "custom_pending_tasks__responsibilities",
        "custom_manager_comments",
    }
    hr_fields = {
        "custom_early_exit_requested",
        "custom_early_exit_approval",
        "custom_notice_period_waiver",
        "custom_waived_notice_period_days",
        "custom_hr_comments",
        "custom_revised_last_working_date",
    }

    for field in manager_fields | hr_fields:
        if (old_doc.get(field) or None) == (doc.get(field) or None):
            continue

        if field in manager_fields and not (is_manager or is_hr):
            frappe.throw("You are not allowed to modify Reporting Manager Review fields.")

        if field in hr_fields and not is_hr:
            frappe.throw("You are not allowed to modify HR Manager Review fields.")

    # Exit interview: only the resigning employee fills it, only during the exit
    interview_changed = any(
        (old_doc.get(field) or None) != (doc.get(field) or None)
        for field in EXIT_INTERVIEW_FIELDS
    )
    if interview_changed:
        if not own_record:
            frappe.throw("Only the employee can fill the Exit Interview.")
        if old_doc.custom_workflow_state != "Pending Exit Process":
            frappe.throw("The Exit Interview can only be filled during the exit process.")
        if _exit_interview_done(old_doc):
            frappe.throw(
                "The Exit Interview has already been submitted and can no longer be changed."
            )


# CLEARANCES

def create_department_clearances(doc, method=None):
    if doc.custom_workflow_state != "Pending Exit Process":
        return

    if not doc.employee:
        frappe.throw("Employee is mandatory to initiate department clearances.")

    for doctype, config in CLEARANCES.items():
        if frappe.db.exists(doctype, {"employee_separation": doc.name}):
            continue

        clearance = frappe.new_doc(doctype)
        clearance.employee_separation = doc.name
        clearance.employee = doc.employee

        state_field = _get_state_field(doctype)
        status_field = _get_status_field(doctype, config["status_fields"])

        if status_field:
            clearance.set(status_field, "Pending")

        if doctype == "IT Clearance":
            clearance.set(state_field, "Draft")
            clearance.insert(ignore_permissions=True)
            apply_workflow(clearance, "Initiate IT Clearance")
        else:
            clearance.set(state_field, "Pending Finance Clearance")
            clearance.insert(ignore_permissions=True)


def link_clearance_to_separation(doc, method=None):
    """Runs on IT / Finance Clearance insert. Sets the link on the separation
    so the Fetch From fields in the IT / Finance tabs can read the clearance values."""
    link_field = CLEARANCE_LINK_FIELDS.get(doc.doctype)
    if not link_field or not doc.get("employee_separation"):
        return

    if not frappe.get_meta("Employee Separation").has_field(link_field):
        return

    frappe.db.set_value(
        "Employee Separation",
        doc.employee_separation,
        link_field,
        doc.name,
        update_modified=False,
    )


def push_clearance_values_to_separation(doc, method=None):
    """Runs on every IT / Finance Clearance save. Copies the values into the
    Employee Separation fields that use Fetch From, so the tabs show current
    values even though the separation itself was not saved."""
    link_field = CLEARANCE_LINK_FIELDS.get(doc.doctype)
    separation = doc.get("employee_separation")
    if not link_field or not separation:
        return

    values = {}
    for df in frappe.get_meta("Employee Separation").fields:
        fetch_from = df.fetch_from or ""
        if fetch_from.startswith(link_field + "."):
            values[df.fieldname] = doc.get(fetch_from.split(".", 1)[1])

    if values:
        frappe.db.set_value(
            "Employee Separation", separation, values, update_modified=False
        )


def prevent_completed_clearance_edit(doc, method=None):
    """Prevent editing IT and Finance Clearance after completion (admin excepted)."""
    if _is_admin():
        return

    if doc.is_new():
        return

    state_field = _get_state_field(doc.doctype)

    old_doc = doc.get_doc_before_save()

    if not old_doc:
        return

    old_state = old_doc.get(state_field)

    if old_state == "Completed":
        frappe.throw(
            _("This clearance is already Completed. Further modifications are not allowed.")
        )


# PERMISSIONS

def get_permission_query_conditions(user=None):
    user = user or frappe.session.user
    roles = set(frappe.get_roles(user))

    if _has_full_access(user, roles):
        return ""

    u = frappe.db.escape(user)

    conditions = [
        f"`tabEmployee Separation`.owner = {u}",
        f"""(`tabEmployee Separation`.custom_reporting_manager_user = {u}
            and IFNULL(`tabEmployee Separation`.custom_workflow_state, 'Draft') != 'Draft')""",
        f"""`tabEmployee Separation`.employee in (
            select name from `tabEmployee` where user_id = {u})""",
        f"""(`tabEmployee Separation`.employee in (
            select name from `tabEmployee` where reports_to in (
                select name from `tabEmployee` where user_id = {u}))
            and IFNULL(`tabEmployee Separation`.custom_workflow_state, 'Draft') != 'Draft')""",
    ]

    # IT / Finance see only separations that have their clearance record
    for doctype, config in CLEARANCES.items():
        if config["role"] in roles:
            conditions.append(
                f"""`tabEmployee Separation`.name in (
                    select employee_separation from `tab{doctype}`
                    where employee_separation is not null)"""
            )

    return "(" + " or ".join(conditions) + ")"


def _is_hidden_draft(doc):
    """True only if the SAVED record is already in Draft (or is a saved Draft).
    During Revoke the saved state is still the earlier state."""
    saved_state = frappe.db.get_value(
        "Employee Separation", doc.name, "custom_workflow_state"
    )
    return (saved_state or "Draft") == "Draft"


def _is_reporting_manager(doc, user, employee):
    if user == doc.get("custom_reporting_manager_user"):
        return True

    if employee and employee.reports_to:
        return frappe.db.get_value("Employee", employee.reports_to, "user_id") == user

    return False


def has_employee_separation_permission(doc, ptype=None, user=None, **kwargs):
    """Must return True or False. Role Permissions are still required."""
    user = user or frappe.session.user
    roles = set(frappe.get_roles(user))
    ptype = ptype or kwargs.get("permission_type") or "read"

    if _has_full_access(user, roles) or ptype == "create":
        return True

    employee = (
        frappe.db.get_value(
            "Employee", doc.employee, ["user_id", "reports_to"], as_dict=True
        )
        if doc.employee
        else None
    )

    # Owner and the resigning employee: every state
    if user == doc.owner or (employee and employee.user_id == user):
        return True

    # Reporting manager: every state except a saved Draft
    if _is_reporting_manager(doc, user, employee):
        if ptype in ("write", "submit", "cancel", "delete"):
            return not _is_hidden_draft(doc)
        return True

    # IT / Finance: read only, once their clearance exists
    if ptype in ("read", "select"):
        for doctype, config in CLEARANCES.items():
            if config["role"] in roles and frappe.db.exists(
                doctype, {"employee_separation": doc.name}
            ):
                return True

    return False


# ACTIVITY LOG


def track_state_history(doc, method=None):
    """Track meaningful Employee Separation workflow transitions."""

    new_state = doc.get("custom_workflow_state")
    if not new_state:
        return

    old_doc = doc.get_doc_before_save()
    old_state = old_doc.get("custom_workflow_state") if old_doc else None

    if old_state == new_state:
        return

    if doc.is_new() and new_state == "Draft":
        return

    if not old_doc and new_state != "Pending Manager Approval":
        return

    try:
        history = json.loads(doc.get(ACTIVITY_FIELD) or "[]")
        if not isinstance(history, list):
            history = []
    except (ValueError, TypeError):
        history = []

    transition_titles = {
        ("Draft", "Pending Manager Approval"): "Resignation Submitted",
        ("Draft", "Cancelled"): "Resignation Cancelled",
        ("Pending Manager Approval", "Pending HR Review"): "Manager Approved",
        ("Pending Manager Approval", "Rejected"): "Manager Rejected",
        ("Pending Manager Approval", "Draft"): "Manager Revoked",
        ("Pending HR Review", "Pending Exit Process"): "HR Approved - Exit Process Initiated",
        ("Pending HR Review", "Rejected"): "HR Rejected",
        ("Pending HR Review", "Draft"): "HR Revoked",
        ("Pending Exit Process", "Exit Interview Submitted"): "Exit Interview Submitted",
        ("Exit Interview Submitted", "Pending Final Closure"): "Exit Process Approved",
        ("Pending Final Closure", "Completed"): "Final Exit Completed",
        ("Pending Final Closure", "Draft"): "Final Closure Revoked",
    }

    user = frappe.session.user
    user_name = frappe.db.get_value("User", user, "full_name") or user

    title = transition_titles.get(
        (old_state, new_state),
        "Workflow Updated"
    )

    history.append({
        "event": "Raised" if not old_state and new_state == "Pending Manager Approval" else "Transition",
        "title": title,
        "old_state": old_state,
        "new_state": new_state,
        "user": user,
        "user_name": user_name,
        "creation": frappe.utils.now(),
    })

    doc.set(ACTIVITY_FIELD, json.dumps(history))


def track_clearance_completion(doc, method=None):
    """
    When IT or Finance Clearance reaches Completed:
    1. Update the linked Employee Separation status.
    2. Save completion date and completed-by details.
    3. Append a milestone to the Employee Separation Activity Log.
    """

    if doc.doctype not in ("IT Clearance", "Finance Clearance"):
        return

    if not doc.employee_separation:
        return

    # Get the workflow state field for the clearance DocType.
    state_field = _get_state_field(doc.doctype)
    new_state = doc.get(state_field)

    # Continue only when clearance reaches Completed.
    if new_state != "Completed":
        return

    old_doc = doc.get_doc_before_save()
    old_state = old_doc.get(state_field) if old_doc else None

    # Prevent duplicate completion entries on ordinary saves.
    if old_state == "Completed":
        return

    separation_name = doc.employee_separation

    user = frappe.session.user
    user_name = frappe.db.get_value("User", user, "full_name") or user

    completed_on = frappe.utils.now_datetime()

    # IT CLEARANCE FIELD MAPPING
    if doc.doctype == "IT Clearance":
        status_field = "custom_it_clearance_status"
        completed_on_field = "custom_it_clearance_completed_on"
        completed_by_field = "custom_it_clearance_completed_by"

        # IT Clearance does not have a cleared_by field.
        completed_by_value = user
        title = "IT Clearance Completed"

    # FINANCE CLEARANCE FIELD MAPPING
    else:
        status_field = "custom_finance_clearance_status"
        completed_on_field = "custom_finance_clearance_completed_on"
        completed_by_field = "custom_cleared_by"

        # Finance Clearance has the cleared_by field.
        completed_by_value = doc.get("cleared_by") or user

        title = "Finance Clearance Completed"

    # READ EXISTING PARENT ACTIVITY HISTORY
    history_value = frappe.db.get_value(
        "Employee Separation",
        separation_name,
        ACTIVITY_FIELD,
    )

    try:
        history = json.loads(history_value or "[]")

        if not isinstance(history, list):
            history = []

    except (ValueError, TypeError):
        history = []

    # PREVENT DUPLICATE MILESTONE ENTRIES
    already_recorded = any(
        entry.get("event") == "Milestone"
        and entry.get("title") == title
        and entry.get("clearance_id") == doc.name
        for entry in history
    )

    if already_recorded:
        return

    # APPEND ACTIVITY LOG MILESTONE
    history.append({
        "event": "Milestone",
        "title": title,
        "clearance_id": doc.name,
        "user": user,
        "user_name": user_name,
        "creation": str(completed_on),
    })

    # UPDATE EMPLOYEE SEPARATION
    frappe.db.set_value(
        "Employee Separation",
        separation_name,
        {
            status_field: "Completed",
            completed_on_field: completed_on,
            completed_by_field: completed_by_value,
            ACTIVITY_FIELD: json.dumps(history),
        },
        update_modified=False,
    )


# ADMIN DELETE

def delete_separation_clearances(doc, method=None):
    """Admin / System Manager deleting a separation also removes its clearances,
    which breaks the circular link between the two records."""
    if not _is_admin():
        return

    meta = frappe.get_meta("Employee Separation")
    for doctype, link_field in CLEARANCE_LINK_FIELDS.items():
        if meta.has_field(link_field):
            frappe.db.set_value(
                "Employee Separation", doc.name, link_field, None, update_modified=False
            )
        for name in frappe.get_all(doctype, {"employee_separation": doc.name}, pluck="name"):
            frappe.delete_doc(doctype, name, force=1, ignore_permissions=True)