# Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
# For license information, please see license.txt

# import frappe
import frappe
from frappe import _
from frappe.utils import date_diff, getdate, today


def execute(filters=None):
    filters = frappe._dict(filters or {})
    columns = get_columns()
    data = get_data(filters)
    chart = get_chart(data)
    summary = get_summary(data)
    return columns, data, None, chart, summary


def get_columns():
    return [
        {"label": _("Separation ID"), "fieldname": "name", "fieldtype": "Link", "options": "Employee Separation", "width": 150},
        {"label": _("Employee"), "fieldname": "employee", "fieldtype": "Link", "options": "Employee", "width": 110},
        {"label": _("Employee Name"), "fieldname": "employee_name", "fieldtype": "Data", "width": 160},
        {"label": _("Company"), "fieldname": "company", "fieldtype": "Link", "options": "Company", "width": 140},
        {"label": _("Department"), "fieldname": "department", "fieldtype": "Link", "options": "Department", "width": 150},
        {"label": _("Designation"), "fieldname": "designation", "fieldtype": "Link", "options": "Designation", "width": 140},
        {"label": _("Reporting Manager"), "fieldname": "custom_reporting_manager", "fieldtype": "Data", "width": 150},
        {"label": _("Reason For Resignation"), "fieldname": "custom_reason_for_resignation", "fieldtype": "Data", "width": 150},
        {"label": _("Resignation Date"), "fieldname": "custom_resignation_date", "fieldtype": "Date", "width": 110},
        {"label": _("Notice Period"), "fieldname": "custom_notice_period", "fieldtype": "Data", "width": 100},
        {"label": _("Last Working Date"), "fieldname": "custom_last_working_date", "fieldtype": "Date", "width": 115},
        {"label": _("Effective LWD"), "fieldname": "effective_lwd", "fieldtype": "Date", "width": 110},
        {"label": _("Days Left"), "fieldname": "days_left", "fieldtype": "Int", "width": 80},
        {"label": _("Early Leaving Req."), "fieldname": "custom_request_for_early_leaving", "fieldtype": "Check", "width": 100},
        {"label": _("Early Leaving Approval"), "fieldname": "custom_early_leaving_approval", "fieldtype": "Data", "width": 120},
        {"label": _("Notice Waived (Days)"), "fieldname": "custom_waived_notice_period_days", "fieldtype": "Int", "width": 110},
        {"label": _("KT Transfer Employee"), "fieldname": "custom_kt_transfer_employee_name", "fieldtype": "Data", "width": 160},
        {"label": _("KT Verified"), "fieldname": "custom_kt_verified", "fieldtype": "Check", "width": 90},
        {"label": _("Workflow State"), "fieldname": "custom_workflow_state", "fieldtype": "Data", "width": 150},
        {"label": _("Exit Interview"), "fieldname": "custom_exit_interview_status", "fieldtype": "Data", "width": 110},
        {"label": _("IT Clearance"), "fieldname": "custom_it_clearance_status", "fieldtype": "Data", "width": 100},
        {"label": _("Finance Clearance"), "fieldname": "custom_finance_clearance_status", "fieldtype": "Data", "width": 120},
        {"label": _("Clearances Verified"), "fieldname": "custom_it__finance_clearances_verified", "fieldtype": "Check", "width": 110},
        {"label": _("Exit Completion Date"), "fieldname": "custom_exit_completion_date", "fieldtype": "Date", "width": 120},
        {"label": _("Days In Process"), "fieldname": "days_in_process", "fieldtype": "Int", "width": 100},
        {"label": _("Pending With"), "fieldname": "pending_with", "fieldtype": "Data", "width": 170},
    ]


# Who is expected to act at each workflow state
PENDING_WITH = {
    "Draft": "Employee",
    "Pending Manager Approval": "Reporting Manager",
    "Pending HR Review": "HR Manager",
    "Pending Exit Process": "Employee / IT / Finance",
    "Pending Final Closure": "HR Manager",
    "Completed": "-",
    "Rejected": "-",
    "Cancelled": "-",
}


def get_data(filters):
    conditions = {"docstatus": ["!=", 2]}

    for key in ("company", "department", "designation", "employee"):
        if filters.get(key):
            conditions[key] = filters[key]

    for key in ("custom_workflow_state", "custom_it_clearance_status",
                "custom_finance_clearance_status", "custom_exit_interview_status",
                "custom_reason_for_resignation"):
        if filters.get(key):
            conditions[key] = filters[key]

    if filters.get("from_date") and filters.get("to_date"):
        conditions["custom_resignation_date"] = ["between", [filters.from_date, filters.to_date]]
    elif filters.get("from_date"):
        conditions["custom_resignation_date"] = [">=", filters.from_date]
    elif filters.get("to_date"):
        conditions["custom_resignation_date"] = ["<=", filters.to_date]

    if filters.get("early_leaving_only"):
        conditions["custom_request_for_early_leaving"] = 1

    fields = [
        "name", "employee", "employee_name", "company", "department", "designation",
        "custom_reporting_manager", "custom_reason_for_resignation",
        "custom_resignation_date", "custom_notice_period", "custom_last_working_date",
        "custom_revised_lwd", "custom_revised_last_working_date",
        "custom_request_for_early_leaving", "custom_early_leaving_approval",
        "custom_waived_notice_period_days", "custom_kt_transfer_employee_name",
        "custom_kt_verified", "custom_workflow_state", "custom_exit_interview_status",
        "custom_it_clearance_status", "custom_finance_clearance_status",
        "custom_it__finance_clearances_verified", "custom_exit_completion_date",
    ]

    rows = frappe.get_all(
        "Employee Separation",
        filters=conditions,
        fields=fields,
        order_by="custom_resignation_date desc, creation desc",
    )

    today_date = getdate(today())
    out = []
    for r in rows:
        # HR-revised date wins over the original last working date
        r.effective_lwd = (
            r.custom_revised_last_working_date
            or r.custom_revised_lwd
            or r.custom_last_working_date
        )
        state = r.custom_workflow_state or "Draft"
        r.custom_workflow_state = state
        r.custom_it_clearance_status = r.custom_it_clearance_status or "Pending"
        r.custom_finance_clearance_status = r.custom_finance_clearance_status or "Pending"
        r.custom_exit_interview_status = r.custom_exit_interview_status or "Pending"

        r.days_left = date_diff(r.effective_lwd, today_date) if (
            r.effective_lwd and state not in ("Completed", "Rejected", "Cancelled")
        ) else None

        if r.custom_resignation_date:
            end = getdate(r.custom_exit_completion_date) if (
                state == "Completed" and r.custom_exit_completion_date
            ) else today_date
            r.days_in_process = date_diff(end, r.custom_resignation_date)
        else:
            r.days_in_process = None

        r.pending_with = PENDING_WITH.get(state, "-")
        out.append(r)

    # Optional filter: overdue = last working date passed but exit not completed
    if filters.get("overdue_only"):
        out = [r for r in out if r.days_left is not None and r.days_left < 0]

    return out


def get_chart(data):
    if not data:
        return None
    order = ["Draft", "Pending Manager Approval", "Pending HR Review",
             "Pending Exit Process", "Pending Final Closure", "Completed",
             "Rejected", "Cancelled"]
    counts = {}
    for r in data:
        counts[r.custom_workflow_state] = counts.get(r.custom_workflow_state, 0) + 1
    labels = [s for s in order if s in counts] + [s for s in counts if s not in order]
    return {
        "data": {
            "labels": labels,
            "datasets": [{"name": _("Separations"), "values": [counts[s] for s in labels]}],
        },
        "type": "bar",
        "height": 260,
    }


def get_summary(data):
    total = len(data)
    completed = sum(1 for r in data if r.custom_workflow_state == "Completed")
    in_progress = sum(1 for r in data if r.custom_workflow_state not in ("Completed", "Rejected", "Cancelled"))
    it_pending = sum(1 for r in data if r.custom_it_clearance_status != "Completed"
                     and r.custom_workflow_state not in ("Completed", "Rejected", "Cancelled"))
    fin_pending = sum(1 for r in data if r.custom_finance_clearance_status != "Completed"
                      and r.custom_workflow_state not in ("Completed", "Rejected", "Cancelled"))
    overdue = sum(1 for r in data if r.days_left is not None and r.days_left < 0)

    return [
        {"value": total, "label": _("Total Separations"), "datatype": "Int", "indicator": "Blue"},
        {"value": in_progress, "label": _("In Progress"), "datatype": "Int", "indicator": "Orange"},
        {"value": completed, "label": _("Completed"), "datatype": "Int", "indicator": "Green"},
        {"value": it_pending, "label": _("IT Clearance Pending"), "datatype": "Int", "indicator": "Red"},
        {"value": fin_pending, "label": _("Finance Clearance Pending"), "datatype": "Int", "indicator": "Red"},
        {"value": overdue, "label": _("Past Last Working Date"), "datatype": "Int", "indicator": "Red"},
    ]