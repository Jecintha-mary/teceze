import frappe
from frappe.model.document import Document
from frappe import _

class ITClearance(Document):
    pass


def get_it_clearance_permission_query(user=None):

    user = user or frappe.session.user
    roles = frappe.get_roles(user)

    if user == "Administrator":
        return None

    if "System Manager" in roles or "HR Manager" in roles:
        return None

    if "IT" in roles:
        return "1=1"

    return "1=0"
