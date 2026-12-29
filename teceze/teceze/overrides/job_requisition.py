import frappe
from frappe import _
from frappe.utils import get_link_to_form, now_datetime


def create_job_opening(doc, method=None):
    allowed_states = ("Approved", "Job Created")

    if doc.workflow_state not in allowed_states:
        return

    previous_doc = doc.get_doc_before_save()

    if not previous_doc or previous_doc.workflow_state == "Approved":
        return

    if frappe.db.exists("Job Opening", {"job_requisition": doc.name}):
        return

    # Create Job Opening with mapped fields
    values = {
        "doctype": "Job Opening",
        "employment_type": doc.custom_job_type,
        "custom_budget_range": doc.custom_budgetrange,
        "custom_priority_": doc.custom_priority,
        "custom_number_of_positions": doc.no_of_positions,
        "custom_country": doc.custom_country,
        "custom_city": doc.custom_city,
        "currency": doc.custom_currency,
        "description": doc.description,
        "custom_target_date": doc.expected_by,
        "custom_work_type": doc.custom_work_type,
        "posted_on": now_datetime(),
        "status": "In Progress",
        "custom_hiring_manager": doc.custom_request_owner,
        "custom_required_skillss": doc.custom_required_skills,
        "job_requisition": doc.name,
    }

    # Work type base department mapping
    if doc.custom_work_type == "Internal":
        values["department"] = doc.department
        values["job_title"] = doc.designation
        values["designation"] =doc.designation
    else:
        values["custom_department_external"] = doc.custom_department_external
        values["job_title"] = doc.custom_posting_title
        values["custom_client"] = doc.custom_client
        values["custom_project"] = doc.custom_project

    opening = frappe.get_doc(values)
    opening.insert()

    frappe.msgprint(
        _("Job Opening {0} has been created.").format(
            get_link_to_form("Job Opening", opening.name)
        ),
        title=_("Job Opening Created"),
        indicator="green",
    )

@frappe.whitelist()
def get_job_requisition_kpi_data():
    # Count requisitions grouped by workflow state
    rows = frappe.get_list(
        "Job Requisition",
        fields=["workflow_state", {"COUNT": "*", "as": "count"}],
        group_by="workflow_state",
        limit_page_length=0
    )

    statuses = {}
    total = 0

    for row in rows:
        status = row.workflow_state or "Not Set"
        count = int(row.count or 0)

        statuses[status] = count
        total += count

    # Calculate total requested positions
    position_data = frappe.db.sql("""
        SELECT COALESCE(SUM(no_of_positions), 0) AS total_positions
        FROM `tabJob Requisition`
        """, as_dict=True)
    total_positions = int(position_data[0].total_positions or 0)
    openings = frappe.get_list(
        "Job Opening",
        filters={"job_requisition": ["is", "set"]},
        fields=["job_requisition"],
        limit_page_length=0
    )

    opening_names = list({
        row.job_requisition
        for row in openings
        if row.job_requisition
    })

    return {
        "total": total,
        "statuses": statuses,
        "total_positions": total_positions,
        "openings_created": len(opening_names),
        "opening_requisitions": opening_names
    }