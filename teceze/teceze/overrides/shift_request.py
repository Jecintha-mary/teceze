
import frappe
from frappe import _
from frappe.utils import (
    getdate,
    add_days,
    get_datetime,
    get_time,
    cint,
    flt,
)
from datetime import datetime, timedelta

from hrms.hr.doctype.shift_request.shift_request import ShiftRequest
from hrms.hr.doctype.employee_checkin.employee_checkin import get_overtime_data
from erpnext.setup.doctype.employee.employee import get_holiday_list_for_employee


# =========================================================
# VALIDATE SHIFT REQUEST
# =========================================================

def validate(doc, method=None):

    if doc.workflow_state == "Approved":
        doc.status = "Approved"

    elif doc.workflow_state == "Rejected":
        doc.status = "Rejected"

    if doc.status != "Approved":
        return

    if not doc.employee:
        frappe.throw(_("Employee is mandatory."))

    if not doc.shift_type:
        frappe.throw(_("Shift Type is mandatory."))

    if not doc.from_date or not doc.to_date:
        frappe.throw(_("From Date and To Date are mandatory."))

    if getdate(doc.from_date) > getdate(doc.to_date):
        frappe.throw(_("From Date cannot be after To Date."))

    validate_roster_coverage(doc)


# =========================================================
# GET OVERLAPPING SUBMITTED ASSIGNMENTS
# =========================================================

def get_overlapping_shift_assignments(doc):

    return frappe.get_all(
        "Shift Assignment",
        filters={
            "employee": doc.employee,
            "docstatus": 1,
            "start_date": ["<=", doc.to_date],
        },
        or_filters=[
            ["end_date", ">=", doc.from_date],
            ["end_date", "is", "not set"],
        ],
        fields=[
            "name",
            "employee",
            "company",
            "shift_type",
            "start_date",
            "end_date",
        ],
        order_by="start_date asc",
    )


# =========================================================
# VALIDATE ROSTER COVERAGE AND DUPLICATES
# =========================================================

def validate_roster_coverage(doc):

    assignments = get_overlapping_shift_assignments(doc)

    current_date = getdate(doc.from_date)
    end_date = getdate(doc.to_date)

    while current_date <= end_date:

        matching = []

        for assignment in assignments:

            assignment_start = getdate(assignment.start_date)

            assignment_end = (
                getdate(assignment.end_date)
                if assignment.end_date
                else None
            )

            if (
                assignment_start <= current_date
                and (
                    assignment_end is None
                    or assignment_end >= current_date
                )
            ):
                matching.append(assignment)

        if len(matching) > 1:
            frappe.throw(
                _(
                    "Multiple submitted Shift Assignments found for Employee {0} on {1}: {2}"
                ).format(
                    doc.employee,
                    current_date,
                    ", ".join([a.name for a in matching]),
                )
            )

        current_date = add_days(current_date, 1)


# =========================================================
# CREATE PRESERVED SHIFT ASSIGNMENT
# =========================================================

def create_preserved_shift_assignment(
    original,
    start_date,
    end_date
):

    meta = frappe.get_meta("Shift Assignment")

    excluded_fields = {
        "name",
        "owner",
        "creation",
        "modified",
        "modified_by",
        "docstatus",
        "idx",
        "status",
        "employee",
        "company",
        "shift_type",
        "start_date",
        "end_date",
        "shift_request",
        "amended_from",
        "naming_series",
    }

    excluded_fieldtypes = {
        "Table",
        "Table MultiSelect",
        "Section Break",
        "Column Break",
        "Tab Break",
        "HTML",
        "Button",
        "Password",
    }

    assignment_data = {
        "doctype": "Shift Assignment",
        "employee": original.employee,
        "company": original.company,
        "shift_type": original.shift_type,
        "start_date": start_date,
        "end_date": end_date,
    }

    for field in meta.fields:

        fieldname = field.fieldname

        if (
            fieldname
            and fieldname not in excluded_fields
            and field.fieldtype not in excluded_fieldtypes
            and not field.no_copy
        ):

            value = original.get(fieldname)

            if value is not None:
                assignment_data[fieldname] = value

    assignment = frappe.get_doc(assignment_data)
    assignment.insert(ignore_permissions=True)
    assignment.submit()

    return assignment


# =========================================================
# SPLIT ASSIGNMENTS WITHOUT CANCELLING ORIGINAL
# =========================================================


def split_existing_shift_assignments(doc):

    assignments = get_overlapping_shift_assignments(doc)

    if not assignments:
        return

    validate_roster_coverage(doc)

    request_start = getdate(doc.from_date)
    request_end = getdate(doc.to_date)

    for assignment in assignments:

        original = frappe.get_doc(
            "Shift Assignment",
            assignment.name
        )

        original_start = getdate(original.start_date)

        original_end = (
            getdate(original.end_date)
            if original.end_date
            else None
        )

        if original_end and original_end < request_start:
            continue

        if original_start > request_end:
            continue

        before_end = add_days(request_start, -1)
        after_start = add_days(request_end, 1)

        has_before = original_start <= before_end

        has_after = (
            original_end is None
            or after_start <= original_end
        )

        # CASE 1:
        # Original assignment has dates before and after request.
        # Keep original for BEFORE portion.
        # Create new assignment for AFTER portion.

        if has_before and has_after:

            original.db_set(
                "end_date",
                before_end,
                update_modified=True
            )

            create_preserved_shift_assignment(
                original,
                after_start,
                original_end
            )

        # CASE 2:
        # Original assignment has dates before the request,
        # but no dates after the request.
        # Shorten the original assignment before the requested date.

        elif has_before:

            original.db_set(
                "end_date",
                before_end,
                update_modified=True
            )

        # CASE 3:
        # Original assignment has only dates after request.
        # Move original start date forward.

        elif has_after:

            original.db_set(
                "start_date",
                after_start,
                update_modified=True
            )

        # for the same dates.
        #CASE 4:
        # Original assignment is entirely within requested dates.
        # Update the existing assignment with the requested shift.

        else:

            original.db_set(
                "shift_type",
                doc.shift_type,
                update_modified=True
            )



# =========================================================
# BEFORE SUBMIT
# =========================================================

def before_submit(doc, method=None):

    if doc.workflow_state != "Approved":
        return

    split_existing_shift_assignments(doc)


# =========================================================
# CUSTOM SHIFT REQUEST CONTROLLER
# =========================================================

class CustomShiftRequest(ShiftRequest):
    def validate_default_shift(self):
        # Allow employees to request their default shift
        return

    def get_overlapping_dates(self):

        if not self.employee:
            return []

        return frappe.get_all(
            "Shift Request",
            filters={
                "employee": self.employee,
                "docstatus": ["<", 2],
                "name": ["!=", self.name or ""],
                "workflow_state": [
                    "not in",
                    ["Approved", "Rejected", "Cancelled"],
                ],
                "from_date": ["<=", self.to_date],
            },
            or_filters=[
                ["to_date", ">=", self.from_date],
                ["to_date", "is", "not set"],
            ],
            fields=[
                "name",
                "shift_type",
                "from_date",
                "to_date",
            ],
        )

    def on_submit(self):

        existing_assignment = frappe.get_all(
            "Shift Assignment",
            filters={
                "employee": self.employee,
                "docstatus": 1,
                "shift_type": self.shift_type,
                "start_date": ["<=", self.from_date],
            },
            or_filters=[
                ["end_date", ">=", self.to_date],
                ["end_date", "is", "not set"],
            ],
            fields=["name"],
            limit=1,
        )

        if existing_assignment:

            frappe.msgprint(
                _(
                    "Existing Shift Assignment {0} already covers this period. "
                    "The existing assignment has been updated."
                ).format(existing_assignment[0].name)
            )

            return

        super().on_submit()


# =========================================================
# GET EXACT SHIFT ASSIGNMENT FOR A DATE
# =========================================================

def get_shift_assignment_for_date(employee, attendance_date):

    assignments = frappe.get_all(
        "Shift Assignment",
        filters={
            "employee": employee,
            "docstatus": 1,
            "start_date": ["<=", attendance_date],
        },
        or_filters=[
            ["end_date", ">=", attendance_date],
            ["end_date", "is", "not set"],
        ],
        fields=[
            "name",
            "shift_type",
            "start_date",
            "end_date",
        ],
    )

    if len(assignments) > 1:
        frappe.throw(
            _("Multiple submitted Shift Assignments found for {0} on {1}")
            .format(employee, attendance_date)
        )

    return assignments[0] if assignments else None


# =========================================================
# GET HOLIDAY INFORMATION
# =========================================================

def get_attendance_holiday_info(employee, attendance_date):

    holiday_list = get_holiday_list_for_employee(
        employee,
        False,
        as_on=attendance_date,
    )

    if not holiday_list:
        return frappe._dict(
            weekly_off=False,
            custom_status=None,
        )

    fields = ["weekly_off"]

    if frappe.get_meta("Holiday").has_field("custom_status"):
        fields.append("custom_status")

    holiday = frappe.db.get_value(
        "Holiday",
        {
            "parent": holiday_list,
            "holiday_date": attendance_date,
        },
        fields,
        as_dict=True,
    )

    return frappe._dict(
        weekly_off=bool(holiday.weekly_off) if holiday else False,
        custom_status=holiday.get("custom_status") if holiday else None,
    )


# =========================================================
# GET SHIFT DATETIME RANGE
# =========================================================

def get_shift_datetime_range(shift, attendance_date):

    shift_start = datetime.combine(
        getdate(attendance_date),
        get_time(shift.start_time),
    )

    shift_end = datetime.combine(
        getdate(attendance_date),
        get_time(shift.end_time),
    )

    if shift_end <= shift_start:
        shift_end += timedelta(days=1)

    return shift_start, shift_end


# =========================================================
# GET READ-ONLY CHECKINS FOR THE REQUESTED SHIFT
# =========================================================

def get_readonly_shift_checkins(employee, attendance_date, shift):

    shift_start, shift_end = get_shift_datetime_range(
        shift,
        attendance_date,
    )

    actual_query_start = shift_start - timedelta(
        minutes=cint(
            shift.begin_check_in_before_shift_start_time
        )
    )

    actual_query_end = shift_end + timedelta(
        minutes=cint(
            shift.allow_check_out_after_shift_end_time
        )
    )

    checkins = frappe.get_all(
        "Employee Checkin",
        filters=[
            ["employee", "=", employee],
            ["time", ">=", actual_query_start],
            ["time", "<=", actual_query_end],
            ["skip_auto_attendance", "=", 0],
        ],
        fields=[
            "name",
            "employee",
            "time",
            "log_type",
            "overtime_type",
        ],
        order_by="time asc",
    )

    logs = []

    for checkin in checkins:

        logs.append(
            frappe._dict({
                "name": checkin.name,
                "employee": checkin.employee,
                "time": get_datetime(checkin.time),
                "log_type": checkin.log_type,
                "overtime_type": checkin.overtime_type,
                "shift_start": shift_start,
                "shift_end": shift_end,
            })
        )

    return logs


# =========================================================
# CHECK PROTECTED ATTENDANCE
# =========================================================

def attendance_is_protected(attendance):

    return attendance.status in (
        "Work From Home",
        "On Leave",
    )


# =========================================================
# GET APPROVED LEAVE
# =========================================================

def get_approved_leave_for_date(employee, attendance_date):

    leave = frappe.get_all(
        "Leave Application",
        filters={
            "employee": employee,
            "from_date": ["<=", attendance_date],
            "to_date": [">=", attendance_date],
            "status": "Approved",
            "docstatus": 1,
        },
        fields=[
            "name",
            "leave_type",
            "half_day",
            "half_day_date",
        ],
        order_by="creation desc",
        limit=1,
    )

    return leave[0] if leave else None


# =========================================================
# GET APPROVED REGULARIZATION
# =========================================================

def get_approved_regularization(employee, attendance_date):

    requests = frappe.get_all(
        "Attendance Request",
        filters={
            "employee": employee,
            "from_date": ["<=", attendance_date],
            "to_date": [">=", attendance_date],
            "reason": "Regularization",
            "workflow_state": "Approved",
            "docstatus": 1,
        },
        fields=[
            "name",
            "custom_check_in",
            "custom_check_out",
        ],
        order_by="creation desc",
        limit=1,
    )

    return requests[0] if requests else None


# =========================================================
# GET APPROVED ON DUTY
# =========================================================

def get_approved_on_duty_request(employee, attendance_date):

    requests = frappe.get_all(
        "Attendance Request",
        filters={
            "employee": employee,
            "from_date": ["<=", attendance_date],
            "to_date": [">=", attendance_date],
            "reason": "On Duty",
            "workflow_state": "Approved",
            "docstatus": 1,
        },
        fields=["name"],
        order_by="creation desc",
        limit=1,
    )

    return requests[0] if requests else None

# =========================================================
# GET APPROVED EMPLOYEE PERMISSIONS
# =========================================================

def get_approved_permissions(employee, attendance_date):

    return frappe.get_all(
        "Employee Permission Request",
        filters={
            "employee": employee,
            "permission_on": attendance_date,
            "status": "Approved",
            "docstatus": 1,
        },
        fields=[
            "name",
            "permission_on",
            "from_time",
            "to_time",
        ],
    )


# =========================================================
# CALCULATE TIME DIFFERENCE IN HOURS
# =========================================================

def calculate_working_hrs(start_time, end_time):

    start_time = get_time(start_time)
    end_time = get_time(end_time)

    start = datetime.combine(
        datetime.today().date(),
        start_time,
    )

    end = datetime.combine(
        datetime.today().date(),
        end_time,
    )

    if end <= start:
        end += timedelta(days=1)

    return round(
        (end - start).total_seconds() / 3600,
        2,
    )


# =========================================================
# CALCULATE APPROVED PERMISSION HOURS
# =========================================================

def calculate_approved_permission_hours(permissions):

    total_permission_hours = 0

    for permission in permissions:

        permission_hours = calculate_working_hrs(
            permission.from_time,
            permission.to_time,
        )

        total_permission_hours += permission_hours

    return round(total_permission_hours, 2)


# =========================================================
# CHECK COMPLETE CHECKIN / CHECKOUT
# =========================================================

def has_complete_checkin_checkout(logs, shift):

    if not logs:
        return False

    mode = shift.determine_check_in_and_check_out

    if mode == "Alternating entries as IN and OUT during the same shift":

        return (
            len(logs) >= 2
            and len(logs) % 2 == 0
        )

    pending_in = False
    completed_pairs = 0

    for log in logs:

        if log.log_type == "IN":
            pending_in = True

        elif log.log_type == "OUT" and pending_in:
            completed_pairs += 1
            pending_in = False

    return completed_pairs > 0 and not pending_in


# =========================================================
# CANCEL PREVIOUS ATTENDANCE
# =========================================================

def cancel_previous_attendance(employee, attendance_date):

    existing_records = frappe.get_all(
        "Attendance",
        filters={
            "employee": employee,
            "attendance_date": attendance_date,
            "docstatus": ["<", 2],
        },
        fields=[
            "name",
            "status",
            "docstatus",
        ],
    )

    # Preserve WFH, On Leave and On Duty.
    if any(
        attendance_is_protected(record)
        for record in existing_records
    ):
        return False

    for record in existing_records:

        if record.docstatus == 0:
            frappe.throw(
                _("Draft Attendance {0} exists for {1} on {2}.")
                .format(
                    record.name,
                    employee,
                    attendance_date,
                )
            )

        attendance_doc = frappe.get_doc(
            "Attendance",
            record.name,
        )

        attendance_doc.flags.ignore_permissions = True
        attendance_doc.cancel()

    return True


# =========================================================
# GET REGULARIZATION DATETIME
# =========================================================

def get_regularization_datetime(value, attendance_date):

    if not value:
        return None

    value = get_datetime(value)

    return value


# =========================================================
# RECALCULATE ONE EMPLOYEE AND ONE DATE
# =========================================================

def recalculate_attendance_for_date(employee, attendance_date):

    attendance_date = getdate(attendance_date)

    # -----------------------------------------------------
    # 1. Get exact submitted Shift Assignment.
    # -----------------------------------------------------

    assignment = get_shift_assignment_for_date(
        employee,
        attendance_date,
    )

    if not assignment:
        frappe.throw(
            _("No submitted Shift Assignment found for {0} on {1}")
            .format(employee, attendance_date)
        )

    shift = frappe.get_cached_doc(
        "Shift Type",
        assignment.shift_type,
    )

    shift_start, shift_end = get_shift_datetime_range(
        shift,
        attendance_date,
    )

    # -----------------------------------------------------
    # 2. Get holiday and leave information.
    # -----------------------------------------------------

    holiday = get_attendance_holiday_info(
        employee,
        attendance_date,
    )

    is_weekly_off = cint(holiday.weekly_off)
    is_restricted_holiday = holiday.custom_status == "RH"

    leave = get_approved_leave_for_date(
        employee,
        attendance_date,
    )

    on_duty_request = get_approved_on_duty_request(
    employee,
    attendance_date,
    )

    # -----------------------------------------------------
    # 3. Read existing Employee Checkins.
    #    No Employee Checkin fields are modified here.
    # -----------------------------------------------------

    logs = get_readonly_shift_checkins(
        employee,
        attendance_date,
        shift,
    )

    # Weekly off with no checkins: do not create Attendance.
    if is_weekly_off and not logs:
        return

    # Normal holiday: respect Shift Type attendance setting.
    # Restricted Holiday is handled separately.
    if (
        not is_weekly_off
        and not is_restricted_holiday
        and not leave
        and not shift.should_mark_attendance(
            employee,
            attendance_date,
        )
    ):
        return

    # -----------------------------------------------------
    # 4. Preserve existing protected Attendance.
    #    Do this before cancellation.
    # -----------------------------------------------------

    existing_attendance = frappe.get_all(
        "Attendance",
        filters={
            "employee": employee,
            "attendance_date": attendance_date,
            "docstatus": ["<", 2],
        },
        fields=["name", "status"],
    )

    if any(
        attendance_is_protected(record)
        for record in existing_attendance
    ):
        return

    # -----------------------------------------------------
    # 5. Get approved Regularization and Permissions.
    # -----------------------------------------------------

    regularization = get_approved_regularization(
        employee,
        attendance_date,
    )

    permissions = get_approved_permissions(
        employee,
        attendance_date,
    )

    permission_hours = calculate_approved_permission_hours(
        permissions,
    )

    # -----------------------------------------------------
    # 6. Calculate normal HRMS attendance from checkins.
    # -----------------------------------------------------

    attendance_status = "Absent"
    working_hours = 0
    late_entry = False
    early_exit = False
    in_time = None
    out_time = None
    overtime_type = None

    absent_threshold = flt(
        shift.working_hours_threshold_for_absent
    )

    half_day_threshold = flt(
        shift.working_hours_threshold_for_half_day
    )

    if shift.is_half_holiday(employee, attendance_date):

        absent_threshold = absent_threshold / 2
        half_day_threshold = half_day_threshold / 2

    complete_pair = has_complete_checkin_checkout(
        logs,
        shift,
    )

    if logs:

        (
            attendance_status,
            working_hours,
            late_entry,
            early_exit,
            in_time,
            out_time,
        ) = shift.get_attendance(
            logs,
            absent_threshold,
            half_day_threshold,
        )

        overtime_type = logs[0].get("overtime_type")

    # -----------------------------------------------------
    # 7. Apply approved Regularization.
    #    Use the actual custom fields from your code.
    # -----------------------------------------------------

    if regularization:

        corrected_in = get_regularization_datetime(
            regularization.custom_check_in,
            attendance_date,
        )

        corrected_out = get_regularization_datetime(
            regularization.custom_check_out,
            attendance_date,
        )

        if corrected_in:
            in_time = corrected_in

        if corrected_out:
            out_time = corrected_out

        # Calculate duration only when both times exist.
        if in_time and out_time:

            if out_time <= in_time:
                out_time += timedelta(days=1)

            working_hours = round(
                (out_time - in_time).total_seconds() / 3600,
                2,
            )

            complete_pair = True

            if working_hours >= half_day_threshold:
                attendance_status = "Present"

            elif working_hours > absent_threshold:
                attendance_status = "Half Day"

            else:
                attendance_status = "Absent"

        else:
            # Never mark Present with an incomplete checkout.
            complete_pair = False
            attendance_status = "Absent"

    # 8. Apply Employee Permission calculation.
    # Existing permission rule:
    # Add permission hours only when actual working hours
    # are less than or equal to the half-day threshold.
   

    actual_working_hours = flt(working_hours)

    if (
        permissions
        and half_day_threshold >= actual_working_hours
    ):

        working_hours = round(
            actual_working_hours + permission_hours,
            2,
        )

        if working_hours >= half_day_threshold:
            attendance_status = "Present"

        elif working_hours > absent_threshold:
            attendance_status = "Half Day"

        else:
            attendance_status = "Absent"

    # Never mark Present without a valid checkout.
    # Handle approved On Duty request
    if on_duty_request:
        attendance_status = "Present"

    elif not complete_pair:
        attendance_status = "Absent"

    # -----------------------------------------------------
    # 9. Apply approved leave.
    # -----------------------------------------------------

    half_day_status = None
    modify_half_day_status = 0

    if leave:

        is_half_day_leave = (
            cint(leave.half_day)
            and leave.half_day_date
            and getdate(leave.half_day_date) == attendance_date
        )

        if is_half_day_leave:

            worked_status = attendance_status

            attendance_status = "Half Day"

            if complete_pair and worked_status in (
                "Present",
                "Half Day",
            ):
                half_day_status = "Present"
            else:
                half_day_status = "Absent"

            modify_half_day_status = 1

        else:

            attendance_status = "On Leave"

            half_day_status = None
            modify_half_day_status = 0

    # -----------------------------------------------------
    # 10. Restricted Holiday handling.
    # -----------------------------------------------------

    if is_restricted_holiday and not is_weekly_off:

        # No logs and no leave: RH is treated as a working day.
        if not logs and not leave and not regularization:
            attendance_status = "Absent"
            working_hours = 0

    # -----------------------------------------------------
    # 11. Cancel old Attendance only now.
    #     All skip and preservation conditions are checked.
    # -----------------------------------------------------

    should_recreate = cancel_previous_attendance(
        employee,
        attendance_date,
    )

    if not should_recreate:
        return

    # -----------------------------------------------------
    # 12. Create new Attendance.
    #     Do not manually link Employee Checkins.
    # -----------------------------------------------------

    company = frappe.db.get_value(
        "Employee",
        employee,
        "company",
    )

    attendance = frappe.new_doc("Attendance")

    attendance.update({
        "employee": employee,
        "attendance_date": attendance_date,
        "company": company,
        "shift": shift.name,
        "status": attendance_status,
        "working_hours": flt(working_hours),
        "in_time": in_time,
        "out_time": out_time,
        "late_entry": late_entry,
        "early_exit": early_exit,
        "leave_type": leave.leave_type if leave else None,
        "leave_application": leave.name if leave else None,
        "attendance_request": (
            regularization.name if regularization
            else on_duty_request.name if on_duty_request
            else None
        ),
        "half_day_status": half_day_status,
        "modify_half_day_status": modify_half_day_status,
    })

    # Calculate overtime only for Present attendance.
    if overtime_type and attendance_status == "Present":

        overtime_data = get_overtime_data(
            shift.name,
            working_hours,
        )

        if overtime_data:
            attendance.update(overtime_data)
            attendance.overtime_type = overtime_type

    attendance.flags.ignore_permissions = True

    attendance.insert(ignore_permissions=True)
    attendance.submit()

    # Add a note about permission hours when applicable.
    if permissions:

        attendance.add_comment(
            text=(
                "Shift Request Recalculation: "
                "Checkin Working Hours: "
                + str(round(actual_working_hours, 2))
                + ", Permission Hours: "
                + str(round(permission_hours, 2))
                + ", Total Working Hours: "
                + str(round(working_hours, 2))
            )
        )


# =========================================================
# RECALCULATE ALL REQUESTED DATES AFTER APPROVAL
# =========================================================

def recalculate_shift_request_attendance(doc, method=None):

    if doc.docstatus != 1:
        return

    if doc.workflow_state != "Approved":
        return

    today = getdate()

    current_date = getdate(doc.from_date)
    end_date = getdate(doc.to_date)

    while current_date <= end_date:

        # Past dates and today: recalculate Attendance.
        if current_date < today:

            recalculate_attendance_for_date(
                doc.employee,
                current_date,
            )

        # Future dates: Shift Assignment only.
        current_date = add_days(current_date, 1)


@frappe.whitelist()
def get_my_shift_assignments(month):

    employee = frappe.db.get_value(
        "Employee",
        {"user_id": frappe.session.user},
        "name"
    )

    if not employee:
        frappe.throw("No Employee record is linked to your login.")

    selected_date = getdate(month)

    month_start = frappe.utils.get_first_day(selected_date)
    month_end = frappe.utils.get_last_day(selected_date)

    result = []

    # 1. Existing submitted Shift Assignments
    assignments = frappe.get_all(
        "Shift Assignment",
        filters={
            "employee": employee,
            "docstatus": 1,
            "start_date": ["<=", month_end],
        },
        or_filters=[
            {"end_date": [">=", month_start]},
            {"end_date": ["is", "not set"]},
        ],
        fields=[
            "shift_type",
            "start_date",
            "end_date",
        ],
        order_by="start_date asc",
    )

    for d in assignments:
        result.append({
            "shift_type": d.shift_type,
            "start_date": d.start_date,
            "end_date": d.end_date,
            "is_monthly_roster_import": 0
        })

    # 2. Approved monthly roster imports from Shift Request
    roster_records = frappe.get_all(
        "Shift Request",
        filters={
            "employee": employee,
            "custom_is_monthly_roaster_upload": 1,
            "status": "Approved",
            "from_date": ["<=", month_end],
            "to_date": [">=", month_start],
        },
        fields=[
            "shift_type",
            "from_date",
            "to_date",
        ],
        order_by="from_date asc",
    )

    for d in roster_records:
        result.append({
            "shift_type": d.shift_type,
            "start_date": d.from_date,
            "end_date": d.to_date,
            "is_monthly_roster_import": 1
        })

    # 3. Imported roster at the top
    result.sort(
        key=lambda x: (
            -x["is_monthly_roster_import"],
            x["start_date"]
        )
    )

    return result
