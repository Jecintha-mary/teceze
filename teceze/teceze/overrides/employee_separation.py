import json
import re

import frappe
from frappe import _
from frappe.model.workflow import apply_workflow
from frappe.utils import add_days, add_months, cint, flt, getdate

# Employee Separation workflow state field (custom field)
STATE_FIELD = "custom_workflow_state"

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

# Field on Employee Separation holding the link to each clearance
CLEARANCE_LINK_FIELDS = {
    "IT Clearance": "custom_it",
    "Finance Clearance": "custom_finance_",
}

# Fields on Employee Separation updated when a clearance completes
SEPARATION_COMPLETION_FIELDS = {
    "IT Clearance": {
        "status": "custom_it_clearance_status",
        "completed_on": "custom_it_clearance_completed_on",
        "completed_by": "custom_it_clearance_completed_by",
        "title": "IT Clearance Completed",
    },
    "Finance Clearance": {
        "status": "custom_finance_clearance_status",
        "completed_on": "custom_finance_clearance_completed_on",
        "completed_by": "custom_cleared_by",
        "title": "Finance Clearance Completed",
    },
}

FULL_ACCESS_ROLES = {"System Manager", "HR Manager"}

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

MANAGER_FIELDS = (
    "custom_kt_transfer_employee_name",
    "custom_kt_handover_plan",
    "custom_pending_tasks__responsibilities",
    "custom_manager_comments",
)

# custom_early_exit_requested is NOT listed here: the system sets it from the
# employee's early exit request (see sync_early_exit_request).
HR_FIELDS = (
    "custom_early_exit_approval",
    "custom_early_exit_payout_amount",
    "custom_notice_period_waiver",
    "custom_waived_notice_period_days",
    "custom_hr_comments",
    "custom_revised_last_working_date",
)

# HR's early exit decision. Cleared automatically when the employee changes or
# withdraws the request while the resignation is still a Draft.
EARLY_EXIT_DECISION_FIELDS = (
    "custom_early_exit_approval",
    "custom_early_exit_payout_amount",
)

# Employee fields locked once the resignation is raised
EMPLOYEE_LOCKED_FIELDS = (
    "custom_resignation_date",
    "custom_notice_period",
    "custom_request_for_early_leaving",
    "custom_requested_early_exit_date",
)

ACTIVITY_FIELD = "custom_activity_history"

TRANSITION_TITLES = {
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


# GENERAL HELPERS

def _to_date(value):
    return getdate(value) if value else None


def _changed(doc, old_doc, field):
    """Compare by field type: the form sends strings, the DB returns dates."""
    old, new = old_doc.get(field), doc.get(field)
    df = doc.meta.get_field(field)
    fieldtype = df.fieldtype if df else None

    if fieldtype == "Date":
        return _to_date(old) != _to_date(new)

    if fieldtype in ("Check", "Int"):
        return cint(old) != cint(new)

    if fieldtype in ("Float", "Currency", "Percent"):
        return flt(old) != flt(new)

    return (old or None) != (new or None)


def _has_full_access(user, roles):
    return user == "Administrator" or bool(FULL_ACCESS_ROLES & roles)


def _is_admin(user=None):
    user = user or frappe.session.user
    return user == "Administrator" or "System Manager" in frappe.get_roles(user)


def _employee_user(employee):
    return frappe.db.get_value("Employee", employee, "user_id") if employee else None


def _moved(doc, from_state, to_state):
    """True only when the Employee Separation moves between the given states."""
    old_doc = doc.get_doc_before_save()
    return bool(
        old_doc
        and old_doc.get(STATE_FIELD) == from_state
        and doc.get(STATE_FIELD) == to_state
    )


def _exit_interview_done(doc):
    return all(doc.get(field) for field in EXIT_INTERVIEW_FIELDS)


def _keep_server_values(doc, old_doc):
    """
    Clearances write these with db.set_value, so an already open form holds
    stale values. Keep what is in the database.
    """
    if not old_doc:
        return

    fields = list(CLEARANCE_LINK_FIELDS.values())

    for targets in SEPARATION_COMPLETION_FIELDS.values():
        fields += [targets["status"], targets["completed_on"], targets["completed_by"]]

    for field in fields:
        if doc.meta.has_field(field):
            doc.set(field, old_doc.get(field))


def _get_state_field(doctype):
    return (
        frappe.db.get_value(
            "Workflow",
            {"document_type": doctype, "is_active": 1},
            "workflow_state_field",
        )
        or "workflow_state"
    )


def _get_status_field(doctype):
    meta = frappe.get_meta(doctype)

    for fieldname in CLEARANCES[doctype]["status_fields"]:
        if meta.has_field(fieldname):
            return fieldname

    return None


def _get_clearance_state(doctype, separation):
    return frappe.db.get_value(
        doctype, {"employee_separation": separation}, _get_state_field(doctype)
    )


def _get_policy_notice_period(employment_type):
    if employment_type == "Probation":
        field = "probation_notice_period"

    elif employment_type == "Full-Time":
        field = "notice_period"

    else:
        frappe.throw(
            _("Notice period policy is not configured for Employment Type: {0}").format(
                employment_type or _("Not Set")
            )
        )

    return (
        frappe.db.get_single_value("Teceze Settings", field) or ""
    ).strip()


def _add_notice_period(start_date, notice_period):
    """Supports Days, Weeks and Months."""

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


def _load_history(value):
    try:
        history = json.loads(value or "[]")
        return history if isinstance(history, list) else []
    except (ValueError, TypeError):
        return []


def _user_full_name(user):
    return frappe.db.get_value("User", user, "full_name") or user


@frappe.whitelist()
def get_default_notice_period(employee=None):
    """Get notice period based on employee employment type."""

    if not employee:
        return ""

    employment_type = frappe.db.get_value(
        "Employee",
        employee,
        "employment_type"
    )

    if not employment_type:
        return ""

    return _get_policy_notice_period(employment_type)


# DATA FETCHING

def set_team_emails(doc, method=None):
    """Fetch team email addresses from Teceze Settings."""
    it_email = frappe.db.get_single_value("Teceze Settings", "it_team") or ""
    hr_email = frappe.db.get_single_value("Teceze Settings", "hr_team") or ""

    if doc.doctype == "Employee Separation":
        doc.custom_it_team_mail = it_email
        doc.custom_hr_team_mail = hr_email

    elif doc.doctype == "IT Clearance":
        doc.it_team = it_email
        doc.hr_team = hr_email

    elif doc.doctype == "Finance Clearance":
        doc.custom_hr_team_mail = hr_email


def fetch_reporting_manager_email(doc, method=None):
    """Fetch employee user id and reporting manager user id."""
    if doc.doctype != "Employee Separation":
        return

    doc.custom_employee_user = _employee_user(doc.employee)

    reporting_manager = (
        frappe.db.get_value("Employee", doc.employee, "reports_to")
        if doc.employee
        else None
    )

    if not reporting_manager:
        doc.custom_reporting_manager_user = None
        return

    manager = frappe.db.get_value(
        "Employee",
        reporting_manager,
        ["user_id", "company_email"],
        as_dict=True,
    )

    doc.custom_reporting_manager_user = (
        (manager.user_id or manager.company_email) if manager else None
    )


def calculate_last_working_date(doc, method=None):
    """Calculate LWD based on employee employment type and company policy."""

    if doc.is_new() or not doc.get("custom_resignation_submitted"):

        employment_type = frappe.db.get_value(
            "Employee",
            doc.employee,
            "employment_type"
        )

        policy = _get_policy_notice_period(employment_type)

        if policy:
            doc.custom_notice_period = policy

    doc.custom_last_working_date = _add_notice_period(
        doc.custom_resignation_date,
        doc.custom_notice_period,
    )

    if (
        doc.get("custom_revised_last_working_date")
        and doc.custom_resignation_date
        and getdate(doc.custom_revised_last_working_date)
        < getdate(doc.custom_resignation_date)
    ):
        frappe.throw(
            _("Revised Last Working Date cannot be before the Resignation Date.")
        )



def _validate_early_exit_date(doc, date_value, label):
    """The employee's requested early exit date: on or after the resignation date and
    before the normal Last Working Date. Not used for HR's Revised Last Working Date."""
    if not date_value:
        return

    if doc.custom_resignation_date and date_value < getdate(doc.custom_resignation_date):
        frappe.throw(_("{0} cannot be before the Resignation Date.").format(label))

    if doc.custom_last_working_date and date_value >= getdate(doc.custom_last_working_date):
        frappe.throw(
            _("{0} must be before the normal Last Working Date ({1}).").format(
                label, getdate(doc.custom_last_working_date)
            )
        )


def sync_early_exit_request(doc, method=None):
    """
    Employee: ticks the early exit request and selects a date (Draft only).
    HR tab:   the request and date are copied across, and HR approves or rejects.
    Approved: the Revised Last Working Date is the approved early exit date. It
              defaults to the employee's date and HR can modify it.
    Payout:   HR enters the payout amount once the request is approved.
    """
    old_doc = doc.get_doc_before_save()
    state_before = (
        old_doc.get(STATE_FIELD) if old_doc else doc.get(STATE_FIELD)
    ) or "Draft"

    requested = cint(doc.get("custom_request_for_early_leaving"))
    requested_date = _to_date(doc.get("custom_requested_early_exit_date"))
    lwd = _to_date(doc.get("custom_last_working_date"))

    # 1. EMPLOYEE REQUEST (can be changed only while the resignation is a Draft)
    if state_before == "Draft":
        if requested:
            if not requested_date:
                frappe.throw(_("Please select the early exit date you are requesting."))

            _validate_early_exit_date(doc, requested_date, _("Requested Early Exit Date"))
        else:
            doc.custom_requested_early_exit_date = None
            requested_date = None

        # A changed or withdrawn request makes an earlier HR decision invalid
        old_date = (
            _to_date(old_doc.get("custom_requested_early_exit_date")) if old_doc else None
        )

        if not requested or requested_date != old_date:
            for field in EARLY_EXIT_DECISION_FIELDS:
                doc.set(field, None)

            # A Revised Last Working Date that came from the earlier request goes too
            if old_date and _to_date(doc.get("custom_revised_last_working_date")) == old_date:
                doc.custom_revised_last_working_date = None

    # 2. COPY THE REQUEST TO THE HR TAB
    doc.custom_early_exit_requested = requested
    doc.custom_hr_requested_early_exit_date = requested_date if requested else None

    # 3. HR DECISION
    approval = doc.get("custom_early_exit_approval")

    if requested and approval == "Approved":
        # Approved early exit date = Revised Last Working Date.
        # Defaults to the employee's date; HR can modify it.
        revised = _to_date(doc.get("custom_revised_last_working_date"))

        if not revised or revised == lwd:
            doc.custom_revised_last_working_date = requested_date

        # No upper limit here: the Revised Last Working Date is the final date and
        # HR may set it before or after the normal Last Working Date. The only rule
        # (not before the Resignation Date) is checked in calculate_last_working_date.

        if flt(doc.get("custom_early_exit_payout_amount")) < 0:
            frappe.throw(_("Early Exit Payout Amount cannot be negative."))

    else:
        # Switching away from Approved: remove the date that was copied from the request
        old_approval = old_doc.get("custom_early_exit_approval") if old_doc else None

        if (
            old_approval == "Approved"
            and requested_date
            and _to_date(doc.get("custom_revised_last_working_date")) == requested_date
        ):
            doc.custom_revised_last_working_date = None

        doc.custom_early_exit_payout_amount = 0

    # HR must decide before approving the resignation
    if requested and not approval and _moved(doc, "Pending HR Review", "Pending Exit Process"):
        frappe.throw(_("Please approve or reject the Early Exit request."))

    # 4. REVISED LAST WORKING DATE DEFAULTS TO THE LAST WORKING DATE
    # It follows the calculated date until HR changes it.
    old_lwd = _to_date(old_doc.get("custom_last_working_date")) if old_doc else None
    revised = _to_date(doc.get("custom_revised_last_working_date"))

    if lwd and (not revised or revised == old_lwd):
        doc.custom_revised_last_working_date = lwd
        revised = lwd

    # The Details tab shows it only when it differs from the Last Working Date
    doc.custom_revised_lwd = revised if revised and revised != lwd else None


# MASTER EMPLOYEE SEPARATION VALIDATION

def validate_employee_separation(doc, method=None):
    if doc.doctype != "Employee Separation":
        return

    user = frappe.session.user
    roles = set(frappe.get_roles(user))
    old_doc = doc.get_doc_before_save()

    new_state = doc.get(STATE_FIELD)
    old_state = old_doc.get(STATE_FIELD) if old_doc else None

    # 1. FETCH LATEST DATA
    _keep_server_values(doc, old_doc)
    set_team_emails(doc)
    fetch_reporting_manager_email(doc)

    # 2. CALCULATE LAST WORKING DATE AND COPY THE EARLY EXIT REQUEST
    calculate_last_working_date(doc)
    sync_early_exit_request(doc)

    # 3. EMPLOYEE CAN CREATE ONLY OWN RESIGNATION
    if doc.is_new() and not _has_full_access(user, roles):
        if _employee_user(doc.employee) != user:
            frappe.throw(_("You can only create a resignation for yourself."))

    # 4. PREVENT DUPLICATE RESIGNATIONS
    if doc.is_new() and doc.employee:
        existing = frappe.db.sql(
            """
            SELECT name, custom_workflow_state
            FROM `tabEmployee Separation`
            WHERE employee = %s
              AND docstatus < 2
              AND IFNULL(custom_workflow_state, 'Draft')
                    NOT IN ('Cancelled', 'Rejected')
              AND (
                    IFNULL(custom_resignation_submitted, 0) = 1
                    OR IFNULL(custom_workflow_state, 'Draft') != 'Draft'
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

    # 5. RESIGNATION SUBMISSION
    if _moved(doc, "Draft", "Pending Manager Approval") or (
        doc.is_new() and new_state == "Pending Manager Approval"
    ):
        if not doc.custom_reporting_manager_user:
            frappe.throw(
                _(
                    "No reporting manager (with a user ID) is set for this "
                    "employee. Please contact HR."
                )
            )

        doc.custom_resignation_submitted = 1

    # 6. PREVENT SELF APPROVAL
    if old_doc and old_state != new_state and not _is_admin(user):
        if _employee_user(doc.employee) == user:
            allowed_submission = (old_state, new_state) in (
                ("Draft", "Pending Manager Approval"),
                ("Pending Exit Process", "Exit Interview Submitted"),
            )
            allowed_cancellation = new_state == "Cancelled"

            if not (allowed_submission or allowed_cancellation):
                frappe.throw(
                    _(
                        "You cannot approve or process your own separation "
                        "request. Another approver must do this."
                    ),
                    title=_("Not Allowed"),
                )

    # 7. REPORTING MANAGER APPROVAL VALIDATIONS
    if _moved(doc, "Pending Manager Approval", "Pending HR Review"):
        if user == doc.custom_reporting_manager_user:
            for field in MANAGER_FIELDS:
                if not doc.get(field):
                    frappe.throw(_("{0} is mandatory.").format(doc.meta.get_label(field)))

    # 8. HR APPROVAL / REJECTION VALIDATIONS
    if old_state == "Pending HR Review" and old_state != new_state:
        if new_state == "Pending Exit Process":
            if not (
                doc.get("custom_revised_last_working_date")
                or doc.custom_last_working_date
            ):
                frappe.throw(
                    _(
                        "Last Working Date could not be calculated. Check the "
                        "Notice Period in Teceze Settings (for example: 3 Months)."
                    )
                )

        if new_state in ("Pending Exit Process", "Rejected"):
            if not doc.get("custom_hr_comments"):
                frappe.throw(
                    _("{0} is mandatory.").format(
                        doc.meta.get_label("custom_hr_comments")
                    )
                )

    # 9. EXIT INTERVIEW SUBMISSION
    if _moved(doc, "Pending Exit Process", "Exit Interview Submitted"):
        if not _exit_interview_done(doc):
            frappe.throw(_("Please fill all Exit Interview fields before submitting."))

        doc.set(EXIT_INTERVIEW_SUBMITTED_FIELD, 1)

    elif new_state == "Draft":
        # Revoked: the interview can be edited and submitted again
        doc.set(EXIT_INTERVIEW_SUBMITTED_FIELD, 0)

    elif old_doc and not _is_admin(user):
        # Only the submit action may set this flag
        doc.set(
            EXIT_INTERVIEW_SUBMITTED_FIELD,
            old_doc.get(EXIT_INTERVIEW_SUBMITTED_FIELD),
        )

    # 10. DEPARTMENT CLEARANCE COMPLETION VALIDATION
    if _moved(doc, "Exit Interview Submitted", "Pending Final Closure"):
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
                title=_("Exit Process Pending"),
            )

    # 11. FINAL CLOSURE VALIDATIONS
    if _moved(doc, "Pending Final Closure", "Completed"):
        for field in FINAL_CLOSURE_FIELDS:
            if not doc.get(field):
                frappe.throw(_("{0} is mandatory.").format(doc.meta.get_label(field)))

    # 12. FIELD ACCESS VALIDATIONS
    if user == "Administrator" or "System Manager" in roles or not old_doc:
        return

    own_record = bool(doc.employee) and _employee_user(doc.employee) == user
    is_hr = "HR Manager" in roles and not own_record
    is_manager = user == doc.custom_reporting_manager_user and not own_record

    # Resignation date, notice period and early exit request are locked once raised
    if (old_state or "Draft") != "Draft":
        for field in EMPLOYEE_LOCKED_FIELDS:
            if _changed(doc, old_doc, field):
                frappe.throw(
                    _("{0} cannot be changed after the resignation is raised.").format(
                        doc.meta.get_label(field)
                    )
                )

    for field in MANAGER_FIELDS + HR_FIELDS:
        if not _changed(doc, old_doc, field):
            continue

        # Filled by the system with the calculated Last Working Date until HR changes it
        if (
            field == "custom_revised_last_working_date"
            and not old_doc.get(field)
            and _to_date(doc.get(field)) == _to_date(doc.get("custom_last_working_date"))
        ):
            continue

        if field in MANAGER_FIELDS and not (is_manager or is_hr):
            frappe.throw(
                _("You are not allowed to modify Reporting Manager Review fields.")
            )

        if field in HR_FIELDS and not is_hr:
            # Cleared automatically when the employee changes or withdraws the request
            if (
                own_record
                and (old_state or "Draft") == "Draft"
                and field in EARLY_EXIT_DECISION_FIELDS + ("custom_revised_last_working_date",)
            ):
                continue

            frappe.throw(_("You are not allowed to modify HR Manager Review fields."))

    # Exit interview fields
    interview_changed = any(
        _changed(doc, old_doc, field) for field in EXIT_INTERVIEW_FIELDS
    )

    if interview_changed:
        if not own_record:
            frappe.throw(_("Only the employee can fill the Exit Interview."))

        if old_state != "Pending Exit Process":
            frappe.throw(
                _("The Exit Interview can only be filled during the exit process.")
            )

        if old_doc.get(EXIT_INTERVIEW_SUBMITTED_FIELD):
            frappe.throw(
                _(
                    "The Exit Interview has already been submitted and can no "
                    "longer be changed."
                )
            )


# EMPLOYEE SEPARATION ACTIVITY LOG

def track_state_history(doc, method=None):
    """Record Employee Separation workflow transitions (validate hook)."""
    if doc.doctype != "Employee Separation":
        return

    old_doc = doc.get_doc_before_save()

    # Start from the database copy so clearance milestones are not overwritten
    if old_doc:
        doc.set(ACTIVITY_FIELD, old_doc.get(ACTIVITY_FIELD))

    new_state = doc.get(STATE_FIELD)

    if not new_state:
        return

    old_state = old_doc.get(STATE_FIELD) if old_doc else None

    if old_state == new_state:
        return

    if doc.is_new() and new_state == "Draft":
        return

    if not old_doc and new_state != "Pending Manager Approval":
        return

    history = _load_history(doc.get(ACTIVITY_FIELD))
    user = frappe.session.user

    history.append(
        {
            "event": (
                "Raised"
                if not old_state and new_state == "Pending Manager Approval"
                else "Transition"
            ),
            "title": TRANSITION_TITLES.get((old_state, new_state), "Workflow Updated"),
            "old_state": old_state,
            "new_state": new_state,
            "user": user,
            "user_name": _user_full_name(user),
            "creation": frappe.utils.now(),
        }
    )

    doc.set(ACTIVITY_FIELD, json.dumps(history))


# CREATE IT AND FINANCE CLEARANCES

def create_department_clearances(doc, method=None):
    if doc.doctype != "Employee Separation":
        return

    if doc.get(STATE_FIELD) != "Pending Exit Process":
        return

    if not doc.employee:
        frappe.throw(_("Employee is mandatory to initiate department clearances."))

    for doctype in CLEARANCES:
        if frappe.db.exists(doctype, {"employee_separation": doc.name}):
            continue

        clearance = frappe.new_doc(doctype)
        clearance.employee_separation = doc.name
        clearance.employee = doc.employee

        state_field = _get_state_field(doctype)
        status_field = _get_status_field(doctype)

        if status_field:
            clearance.set(status_field, "Pending")

        if doctype == "IT Clearance":
            clearance.set(state_field, "Draft")
            clearance.insert(ignore_permissions=True)
            apply_workflow(clearance, "Initiate IT Clearance")
        else:
            clearance.set(state_field, "Pending Finance Clearance")
            clearance.insert(ignore_permissions=True)


# LINK / PUSH CLEARANCE VALUES TO EMPLOYEE SEPARATION

def link_clearance_to_separation(doc, method=None):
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
    """Copy clearance values into Employee Separation."""
    link_field = CLEARANCE_LINK_FIELDS.get(doc.doctype)
    separation = doc.get("employee_separation")

    if not link_field or not separation:
        return

    values = {}

    for df in frappe.get_meta("Employee Separation").fields:
        fetch_from = df.fetch_from or ""

        if fetch_from.startswith(link_field + "."):
            source_field = fetch_from.split(".", 1)[1]
            values[df.fieldname] = doc.get(source_field)

    # Status is always set directly, whatever Fetch From says
    status_field = _get_status_field(doc.doctype)

    if status_field:
        target = SEPARATION_COMPLETION_FIELDS[doc.doctype]["status"]
        values[target] = doc.get(status_field)

    if values:
        frappe.db.set_value(
            "Employee Separation",
            separation,
            values,
            update_modified=False,
        )


# CLEARANCE COMPLETION TRACKING

def track_clearance_completion(doc, method=None):
    """
    When IT / Finance Clearance reaches Completed:
    1. Mark the clearance status field as Completed.
    2. Save completion date on Employee Separation.
    3. Add a milestone to the Employee Separation activity log.

    Must run BEFORE push_clearance_values_to_separation.
    """
    if doc.doctype not in CLEARANCES:
        return

    separation_name = doc.get("employee_separation")

    if not separation_name:
        return

    if doc.get(_get_state_field(doc.doctype)) != "Completed":
        return

    status_field = _get_status_field(doc.doctype)
    targets = SEPARATION_COMPLETION_FIELDS[doc.doctype]

    # 1. Keep the clearance's own status field in sync, so the push hook
    #    does not overwrite the separation status with "Pending".
    if status_field and doc.get(status_field) != "Completed":
        doc.db_set(status_field, "Completed", update_modified=False)

    # 2. Milestone and completion date (only once per clearance)
    user = frappe.session.user
    completed_on = frappe.utils.now_datetime()

    history = _load_history(
        frappe.db.get_value("Employee Separation", separation_name, ACTIVITY_FIELD)
    )

    already_recorded = any(
        entry.get("event") == "Milestone"
        and entry.get("title") == targets["title"]
        and entry.get("clearance_id") == doc.name
        for entry in history
    )

    values = {targets["status"]: "Completed"}

    if not already_recorded:
        history.append(
            {
                "event": "Milestone",
                "title": targets["title"],
                "clearance_id": doc.name,
                "user": user,
                "user_name": _user_full_name(user),
                "creation": str(completed_on),
            }
        )
        values[targets["completed_on"]] = completed_on
        values[targets["completed_by"]] = (
            doc.get("cleared_by") if doc.doctype == "Finance Clearance" else None
        ) or user
        values[ACTIVITY_FIELD] = json.dumps(history)

    frappe.db.set_value(
        "Employee Separation",
        separation_name,
        values,
        update_modified=False,
    )


# PREVENT EDITING COMPLETED CLEARANCES

def prevent_completed_clearance_edit(doc, method=None):
    if doc.doctype not in CLEARANCES or _is_admin() or doc.is_new():
        return

    old_doc = doc.get_doc_before_save()

    if old_doc and old_doc.get(_get_state_field(doc.doctype)) == "Completed":
        frappe.throw(
            _("This clearance is already Completed. Further modifications are not allowed.")
        )


# PERMISSION QUERY CONDITIONS

def get_permission_query_conditions(user=None):
    user = user or frappe.session.user
    roles = set(frappe.get_roles(user))

    if _has_full_access(user, roles):
        return ""

    u = frappe.db.escape(user)

    conditions = [
        f"`tabEmployee Separation`.owner = {u}",
        f"""
        (
            `tabEmployee Separation`.custom_reporting_manager_user = {u}
            and IFNULL(`tabEmployee Separation`.custom_workflow_state, 'Draft') != 'Draft'
        )
        """,
        f"""
        `tabEmployee Separation`.employee in (
            select name from `tabEmployee` where user_id = {u}
        )
        """,
        f"""
        (
            `tabEmployee Separation`.employee in (
                select name from `tabEmployee`
                where reports_to in (
                    select name from `tabEmployee` where user_id = {u}
                )
            )
            and IFNULL(`tabEmployee Separation`.custom_workflow_state, 'Draft') != 'Draft'
        )
        """,
    ]

    # IT and Finance can see only records that have their clearance
    for doctype, config in CLEARANCES.items():
        if config["role"] in roles:
            conditions.append(
                f"""
                `tabEmployee Separation`.name in (
                    select employee_separation from `tab{doctype}`
                    where employee_separation is not null
                )
                """
            )

    return "(" + " or ".join(conditions) + ")"


# DOCUMENT PERMISSIONS

def _is_hidden_draft(doc):
    saved_state = frappe.db.get_value("Employee Separation", doc.name, STATE_FIELD)
    return (saved_state or "Draft") == "Draft"


def _is_reporting_manager(doc, user, employee):
    if user == doc.get("custom_reporting_manager_user"):
        return True

    if employee and employee.reports_to:
        return frappe.db.get_value("Employee", employee.reports_to, "user_id") == user

    return False


def has_employee_separation_permission(doc, ptype=None, user=None, **kwargs):
    """Document-level permission check. Role Permissions are still required."""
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

    # Owner and resigning employee
    if user == doc.owner or (employee and employee.user_id == user):
        return True

    # Reporting manager
    if _is_reporting_manager(doc, user, employee):
        if ptype in ("write", "submit", "cancel", "delete"):
            return not _is_hidden_draft(doc)

        return True

    # IT and Finance read access
    if ptype in ("read", "select"):
        for doctype, config in CLEARANCES.items():
            if config["role"] in roles and frappe.db.exists(
                doctype, {"employee_separation": doc.name}
            ):
                return True

    return False


# ADMIN DELETE

def delete_separation_clearances(doc, method=None):
    """When an admin deletes an Employee Separation, delete its clearances."""
    if not _is_admin():
        return

    meta = frappe.get_meta("Employee Separation")

    for doctype, link_field in CLEARANCE_LINK_FIELDS.items():
        if meta.has_field(link_field):
            frappe.db.set_value(
                "Employee Separation",
                doc.name,
                link_field,
                None,
                update_modified=False,
            )

        for name in frappe.get_all(
            doctype,
            filters={"employee_separation": doc.name},
            pluck="name",
        ):
            frappe.delete_doc(doctype, name, force=1, ignore_permissions=True)


# SINGLE ENTRY POINT (the only function used in doc_events)

def validate_exit_module(doc, method=None):
    """Register this for every event listed in hooks.py."""
    if doc.doctype == "Employee Separation":
        if method == "validate":
            validate_employee_separation(doc)
            track_state_history(doc)

        elif method == "on_update":
            create_department_clearances(doc)

        elif method == "on_trash":
            delete_separation_clearances(doc)

    elif doc.doctype in CLEARANCES:
        if method == "validate":
            set_team_emails(doc)
            prevent_completed_clearance_edit(doc)

        elif method == "after_insert":
            link_clearance_to_separation(doc)

        elif method == "on_update":
            # Order matters: completion first, then the push
            track_clearance_completion(doc)
            push_clearance_values_to_separation(doc)