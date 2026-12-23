
import frappe
from frappe import _

from teceze.api.user_profile import get_user_role_details
from teceze.api.mobile_app.crud import (
    mark_checkin as mobile_mark_checkin,
    get_my_checkin_status,
)
from teceze.api.employee_login import get_logged_employee
from teceze.api.employee_attendance import get_recent_attendance


def _own_employee_as_engineer():
    """Verify Engineer role and resolve the logged-in user's active Employee."""

    role_details = get_user_role_details()

    if not role_details.get("is_engineer"):
        frappe.throw(
            _("Not permitted. Engineer access required."),
            frappe.PermissionError
        )

    employee = frappe.db.get_value(
        "Employee",
        {
            "user_id": frappe.session.user,
            "status": "Active"
        },
        "name"
    )

    if not employee:
        frappe.throw(
            _("No active Employee is mapped to this Engineer user."),
            frappe.PermissionError
        )

    return employee


@frappe.whitelist(allow_guest=False, methods=["GET", "POST"])
def get_engineer_profile():
    employee = _own_employee_as_engineer()

    return get_logged_employee()


@frappe.whitelist(allow_guest=False, methods=["GET", "POST"])
def get_engineer_today_status():
    _own_employee_as_engineer()

    return get_my_checkin_status()


@frappe.whitelist(allow_guest=False, methods=["POST"])
def engineer_check_in(latitude=None, longitude=None):
    _own_employee_as_engineer()

    return mobile_mark_checkin(
        log_type="IN",
        latitude=latitude,
        longitude=longitude
    )


@frappe.whitelist(allow_guest=False, methods=["POST"])
def engineer_check_out(latitude=None, longitude=None):
    _own_employee_as_engineer()

    return mobile_mark_checkin(
        log_type="OUT",
        latitude=latitude,
        longitude=longitude
    )


@frappe.whitelist(allow_guest=False, methods=["GET", "POST"])
def get_engineer_recent_attendance():
    employee = _own_employee_as_engineer()

    return get_recent_attendance(employee)
