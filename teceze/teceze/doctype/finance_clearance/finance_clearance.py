import frappe
from frappe.model.document import Document


class FinanceClearance(Document):
    pass


def get_finance_clearance_permission_query(user=None):
    user = user or frappe.session.user
    roles = frappe.get_roles(user)

    if user == "Administrator" or {"System Manager", "HR Manager", "Finance"} & set(roles):
        return ""

    return "1=0"
