import frappe


@frappe.whitelist()
@frappe.validate_and_sanitize_search_inputs
def get_projects_for_employee(doctype, txt, searchfield, start, page_len, filters):
    search_text = f"%{txt}%"
    return frappe.get_list(
        "Project",
        filters={"status": "Open"},
        or_filters=[
            ["Project", "name", "like", search_text],
            ["Project", "project_name", "like", search_text],
        ],
        fields=["name", "project_name"],
        order_by="project_name asc",
        start=int(start or 0),
        page_length=int(page_len or 20),
        as_list=True,
    )
