
import frappe


import frappe


def get_user_permission_query_conditions(user=None):

    user = user or frappe.session.user
    roles = set(frappe.get_roles(user))

    # Administrator, System Manager and HR Manager have full access
    if user == "Administrator" or roles.intersection({
        "System Manager",
        "HR Manager",
        "Recruiter",
        "Recruiter Lead"
    }):
        return ""

    # Presales Manager can view only their reporting employees
    if "Presales Manager" in roles:

        # Get current manager's Employee record
        employee = frappe.db.get_value(
            "Employee",
            {"user_id": user},
            "name"
        )

        if not employee:
            return "1=0"

        # Get users of employees reporting to this manager
        report_users = frappe.get_all(
            "Employee",
            filters={
                "reports_to": employee,
                "status": "Active"
            },
            pluck="user_id"
        )

        report_users = [u for u in report_users if u]

        if not report_users:
            return "1=0"

        user_list = ", ".join(
            frappe.db.escape(u) for u in report_users
        )

        return f"`tabUser`.`name` IN ({user_list})"

    # Other users can view only their own User record
    return f"`tabUser`.`name` = {frappe.db.escape(user)}"


def has_user_permission(doc, user=None, permission_type=None):
    user = user or frappe.session.user

    # Administrator and System Manager can access all User records
    if user == "Administrator" or "System Manager" in frappe.get_roles(user):
        return True

    # Other users can access only their own record
    return doc.name == user
