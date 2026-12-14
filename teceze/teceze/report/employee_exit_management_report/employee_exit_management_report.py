# Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.utils import date_diff, getdate, today

# Workflow stages in process order: (who acts next, chart colour)
STAGES = {
    "Draft": ("Employee", "#A0AEC0"),
    "Pending Manager Approval": ("Reporting Manager", "#F6AD55"),
    "Pending HR Review": ("HR Manager", "#ED8936"),
    "Pending Exit Process": ("Employee / IT / Finance", "#4299E1"),
    "Exit Interview Submitted": ("HR Manager", "#805AD5"),  # confirm against your workflow
    "Pending Final Closure": ("HR Manager", "#319795"),
    "Completed": ("-", "#38A169"),
    "Rejected": ("-", "#E53E3E"),
    "Cancelled": ("-", "#718096"),
}
# Short names so the chart legend is not cut off
CHART_LABELS = {
    "Pending Manager Approval": "Manager Review",
    "Pending HR Review": "HR Review",
    "Pending Exit Process": "Exit Process",
    "Exit Interview Submitted": "Exit Interview",
    "Pending Final Closure": "Final Closure",
}
CLOSED = ("Completed", "Rejected", "Cancelled")


def execute(filters=None):
    filters = frappe._dict(filters or {})
    data = get_data(filters)
    return get_columns(), data, None, get_chart(data), get_summary(data)


def col(label, fieldname, fieldtype="Data", width=130, options=None):
    column = {"label": _(label), "fieldname": fieldname, "fieldtype": fieldtype, "width": width}
    if options:
        column["options"] = options
    return column


def get_columns():
    return [
        # Who
        col("Separation ID", "name", "Link", 200, "Employee Separation"),
        col("Employee", "employee", "Link", 140, "Employee"),
        col("Employee Name", "employee_name", width=170),
        col("Department", "department", "Link", 210, "Department"),
        col("Designation", "designation", "Link", 190, "Designation"),
        # Where it stands
        col("Stage", "custom_workflow_state", width=210),
        col("Pending With", "pending_with", width=170),
        col("Last Working Date", "effective_lwd", "Date", 160),
        col("Time Left", "days_left", "Int", 120),
        # Clearances
        col("IT Clearance", "custom_it_clearance_status", width=120),
        col("Finance Clearance", "custom_finance_clearance_status", width=140),
        col("Exit Interview", "custom_exit_interview_status", width=120),
        col("KT Verified", "custom_kt_verified", "Check", 100),
        # Details
        col("Reporting Manager", "custom_reporting_manager", width=160),
        col("KT Handover To", "custom_kt_transfer_employee_name", width=160),
        col("Resigned On", "custom_resignation_date", "Date", 115),
        col("Reason", "custom_reason_for_resignation", width=150),
        col("Notice Period", "custom_notice_period", width=110),
        col("Early Exit", "early_exit", width=120),
        col("Notice Waived (Days)", "custom_waived_notice_period_days", "Int", 150),
        col("Days In Process", "days_in_process", "Int", 120),
        col("Completed On", "custom_exit_completion_date", "Date", 120),
    ]


def get_data(filters):
    conditions = {"docstatus": ["!=", 2]}

    for key in ("company", "department", "designation", "employee", "custom_workflow_state",
                "custom_it_clearance_status", "custom_finance_clearance_status",
                "custom_exit_interview_status", "custom_reason_for_resignation"):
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

    rows = frappe.get_all(
        "Employee Separation",
        filters=conditions,
        fields=[
            "name", "employee", "employee_name", "department", "designation",
            "custom_reporting_manager", "custom_reason_for_resignation",
            "custom_resignation_date", "custom_notice_period", "custom_last_working_date",
            "custom_revised_lwd", "custom_revised_last_working_date",
            "custom_request_for_early_leaving", "custom_early_leaving_approval",
            "custom_waived_notice_period_days", "custom_kt_transfer_employee_name",
            "custom_kt_verified", "custom_workflow_state", "custom_exit_interview_status",
            "custom_it_clearance_status", "custom_finance_clearance_status",
            "custom_exit_completion_date",
        ],
        order_by="custom_resignation_date desc, creation desc",
    )

    now = getdate(today())
    for r in rows:
        # HR-revised date wins over the original last working date
        r.effective_lwd = (
            r.custom_revised_last_working_date or r.custom_revised_lwd or r.custom_last_working_date
        )
        state = r.custom_workflow_state = r.custom_workflow_state or "Draft"
        for key in ("custom_it_clearance_status", "custom_finance_clearance_status",
                    "custom_exit_interview_status"):
            r[key] = r[key] or "Pending"

        r.pending_with = STAGES.get(state, ("-",))[0]
        r.days_left = (
            date_diff(r.effective_lwd, now) if r.effective_lwd and state not in CLOSED else None
        )
        r.early_exit = (
            (r.custom_early_leaving_approval or "Requested")
            if r.custom_request_for_early_leaving else ""
        )

        r.days_in_process = None
        if r.custom_resignation_date:
            end = r.custom_exit_completion_date if state == "Completed" else None
            r.days_in_process = date_diff(end or now, r.custom_resignation_date)

    if filters.get("overdue_only"):
        rows = [r for r in rows if r.days_left is not None and r.days_left < 0]

    return rows


def get_chart(data):
    if not data:
        return None

    counts = {}
    for r in data:
        counts[r.custom_workflow_state] = counts.get(r.custom_workflow_state, 0) + 1
    labels = [s for s in STAGES if s in counts] + [s for s in counts if s not in STAGES]

    return {
        "title": _("Separations by Stage"),
        "data": {
            "labels": [_(CHART_LABELS.get(s, s)) for s in labels],
            "datasets": [{"name": _("Separations"), "values": [counts[s] for s in labels]}],
        },
        "type": "donut",
        "colors": [STAGES.get(s, ("-", "#CBD5E0"))[1] for s in labels],
        "height": 280,
    }


def get_summary(data):
    active = [r for r in data if r.custom_workflow_state not in CLOSED]

    def card(label, value, indicator):
        return {"label": _(label), "value": value, "datatype": "Int", "indicator": indicator}

    return [
        card("Total Separations", len(data), "Blue"),
        card("In Progress", len(active), "Orange"),
        card("Completed", sum(r.custom_workflow_state == "Completed" for r in data), "Green"),
        card("Awaiting IT", sum(r.custom_it_clearance_status != "Completed" for r in active), "Orange"),
        card("Awaiting Finance", sum(r.custom_finance_clearance_status != "Completed" for r in active), "Orange"),
        card("Overdue Exits", sum(r.days_left is not None and r.days_left < 0 for r in data), "Red"),
    ]