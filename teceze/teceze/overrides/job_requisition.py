
import frappe
from frappe import _
from frappe.utils import get_link_to_form, now_datetime


def create_job_opening(doc, method=None):

    if doc.workflow_state != "Approved":
        return

    previous_doc = doc.get_doc_before_save()

    if not previous_doc or previous_doc.workflow_state == "Approved":
        return

    if frappe.db.exists("Job Opening", {"job_requisition": doc.name}):
        return

    # Create Job Opening with mapped fields
    opening = frappe.get_doc({
        "doctype": "Job Opening",

        "job_title": doc.designation,
        "employment_type": doc.custom_job_type,
        "custom_budget_range": doc.custom_budget_range,
        "custom_priority_": doc.custom_priority,
        "department": doc.department,
        "custom_number_of_positions": doc.no_of_positions,
        "custom_country": doc.custom_country,
        "custom_city": doc.custom_city,
        "currency": doc.custom_currency,
        "description": doc.description,
        "custom_target_date": doc.expected_by,
        "custom_work_type": "Internal",
        "posted_on": now_datetime(),
        "status": "In Progress",
        ""

        # Link to Job Requisition
        "job_requisition": doc.name,
    })

    opening.insert()

    frappe.msgprint(
        _("Job Opening {0} has been created.").format(
            get_link_to_form("Job Opening", opening.name)
        ),
        title=_("Job Opening Created"),
        indicator="green",
    )


def update_job_requisition_owner(doc, method=None):

    if not doc.job_requisition:
        return

    requisition = frappe.get_doc(
        "Job Requisition",
        doc.job_requisition
    )

    # Skip if Job Owner is unchanged
    if requisition.get("custom_job_owner") == doc.custom_job_owner:
        return

    # Update Job Owner in Job Requisition
    requisition.custom_job_owner = doc.custom_job_owner
    requisition.save()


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
    requisitions = frappe.get_list(
        "Job Requisition",
        fields=["no_of_positions"],
        limit_page_length=0
    )

    total_positions = sum(
        int(row.no_of_positions or 0)
        for row in requisitions
    )

    # Get requisitions linked to Job Openings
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

@frappe.whitelist()
def get_country_salary_ranges(country):
    if not country:
        return []

    country_doc = frappe.get_doc("Country", country)

    return [
        {
            "label": row.range_label,
            "value": row.range_label
        }
        for row in country_doc.custom_salary_ranges
        if row.range_label
    ]