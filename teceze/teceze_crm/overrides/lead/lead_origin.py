import frappe
from frappe import _


def set_lead_origin(doc, method=None):

    user = frappe.session.user

    if not hasattr(frappe.local, "lead_origin_cache"):
        frappe.local.lead_origin_cache = {}

    cache = frappe.local.lead_origin_cache

    if user not in cache:

        mapping = frappe.db.get_value(
            "Marketing Company",
            {"user": user},
            ["name", "company"],
            as_dict=True
        )

        if mapping and not mapping.company:
            frappe.throw(_("Marketing Company is not configured."))

        cache[user] = {
            "custom_lead_origin": "External" if mapping else "Internal",
            "custom_source_company": mapping.company if mapping else None
        }

    doc.update(cache[user])