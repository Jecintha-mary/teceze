"""Mobile API: send Salary Slips to the employee's Personal Email.

The app sends only the employee ID and the salary slip ID(s); everything else
(personal email, PDF, template, password, logging) is handled here on the backend.

Same rules as the web "Send to Personal Email" button: only the logged-in employee can
send their OWN submitted salary slips, and every attempt is logged in
"Salary Slip Email Log" with Source = Mobile.

Endpoints:
    GET  /api/method/teceze.api.mobile_app.salary_slip_mail.personal_email_info?employee=<employee id>
    POST /api/method/teceze.api.mobile_app.salary_slip_mail.send_salary_slips
         {"employee": "<employee id>", "salary_slip": "<salary slip id>"}
         {"employee": "<employee id>", "salary_slip": ["<salary slip id>", ...]}
"""

import frappe
from frappe import _

# Same validation, sending and logging as the web button / list view.
from teceze.teceze.overrides.salary_slip import (
    _log_personal_email_attempt,
    get_my_personal_email_context,
    parse_salary_slip_names,
    send_own_salary_slips,
)


def _response(success, message, data=None, status_code=None):
    if status_code:
        frappe.local.response.http_status_code = status_code
    return {"success": success, "message": message, "data": data}


def _get_payload():
    data = frappe.request.get_json(silent=True) if frappe.request else None
    if not isinstance(data, dict):
        data = dict(frappe.form_dict)
    return data.get("data") if isinstance(data.get("data"), dict) else data


def _validate_employee(employee_id):
    """Returns (employee, error_response, is_other_employee). The employee ID from the
    app must be the logged-in user's own Employee."""
    if not employee_id:
        return None, _response(False, _("Employee ID is required."), status_code=400), False

    employee = get_my_personal_email_context()
    if not employee:
        return (
            None,
            _response(False, _("Employee record not found for the logged-in user."), status_code=404),
            False,
        )

    if employee_id != employee.name:
        return employee, _response(False, _("You can only send your own Salary Slips."), status_code=403), True

    return employee, None, False


@frappe.whitelist(allow_guest=True, methods=["GET"])
def personal_email_info(employee=None):
    """The employee's Personal Email, to show in the confirm dialog."""
    emp, error, _other = _validate_employee(employee)
    if error:
        return error

    return _response(
        True,
        _("Personal Email fetched successfully"),
        {
            "employee": emp.name,
            "employee_name": emp.employee_name,
            "personal_email": emp.personal_email,
            "can_send": bool(emp.personal_email),
        },
    )


@frappe.whitelist(allow_guest=True, methods=["POST"])
def send_salary_slips():
    """Send one or more of the logged-in employee's own salary slips to their Personal Email."""
    data = _get_payload()
    frappe.log_error("data",str(data))
    salary_slips = parse_salary_slip_names(data.get("salary_slip"))

    if not salary_slips:
        return _response(False, _("Salary Slip ID is required."), status_code=400)

    _emp, error, is_other_employee = _validate_employee(data.get("employee"))
    if error:
        if is_other_employee:
            # Employee ID of someone else: log every requested slip as Blocked.
            for name in salary_slips:
                if frappe.db.exists("Salary Slip", name):
                    slip = frappe.get_doc("Salary Slip", name)
                    _log_personal_email_attempt(
                        slip,
                        "Blocked",
                        frappe.db.get_value("Employee", slip.employee, "personal_email"),
                        _("Employee ID {0} sent from the mobile app is not the logged-in user's.").format(
                            data.get("employee")
                        ),
                        source="Mobile",
                    )
            frappe.db.commit()
        return error

    try:
        results = send_own_salary_slips(salary_slips, source="Mobile")
    except frappe.ValidationError as e:  # e.g. more than the allowed number of slips
        frappe.clear_messages()
        return _response(False, str(e), status_code=400)
    sent = [r for r in results if r["status"] == "Queued"]
    not_sent = [r for r in results if r["status"] != "Queued"]

    result = {
        "employee": data.get("employee"),
        "personal_email": sent[0]["message"] if sent else None,
        "sent": [r["salary_slip"] for r in sent],
        "not_sent": [
            {"salary_slip": r["salary_slip"], "status": r["status"], "reason": r["message"]}
            for r in not_sent
        ],
    }

    if sent:
        return _response(
            True,
            _("{0} Salary Slip(s) queued to be sent to your Personal Email.").format(len(sent)),
            result,
        )

    status_code = 403 if any(r["status"] == "Blocked" for r in not_sent) else 400
    return _response(False, not_sent[0]["message"] if not_sent else _("Nothing was sent."), result, status_code)
