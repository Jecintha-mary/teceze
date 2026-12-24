
import frappe
from frappe import _
from frappe.utils import get_link_to_form, now_datetime


def create_job_opening(doc, method=None):
    allowed_states = ("Approved","Job Created")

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
        "custom_budget_range": doc.custom_budget_range,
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

    opening = frappe.get_doc(values)
    opening.insert()

    frappe.msgprint(
        _("Job Opening {0} has been created.").format(
            get_link_to_form("Job Opening", opening.name)
        ),
        title=_("Job Opening Created"),
        indicator="green",
    )


# def update_job_requisition_owner(doc, method=None):

#     if not doc.job_requisition:
#         return

#     # Stop if Job Requisition has no owner table field
#     if not frappe.get_meta("Job Requisition").has_field("custom_job_owner_copy"):
#         return

#     requisition = frappe.get_doc("Job Requisition", doc.job_requisition)

#     new_owners = {
#         row.job_owner
#         for row in (doc.get("custom_job_owner_copy") or [])
#         if row.job_owner
#     }
#     old_owners = {
#         row.job_owner
#         for row in (requisition.get("custom_job_owner_copy") or [])
#         if row.job_owner
#     }

#     if new_owners == old_owners:
#         return

#     requisition.set("custom_job_owner_copy", [])
#     for owner in new_owners:
#         requisition.append("custom_job_owner_copy", {"job_owner": owner})

#     requisition.save()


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

@frappe.whitelist()
def get_country_salary_ranges(country):
    if not country:
        return []

    if not frappe.db.exists("Country", country):
        return []

    ranges = frappe.get_all(
        "Country Salary Range",
        filters={
            "parent": country,
            "parenttype": "Country",
            "parentfield": "custom_salary_ranges"
        },
        fields=["range_label"],
        order_by="idx asc"
    )

    return [
        {
            "label": row.range_label,
            "value": row.range_label
        }
        for row in ranges
        if row.range_label
    ]