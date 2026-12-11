import frappe
from frappe.model.document import Document


class Contacts(Document):

    def autoname(self):
        if not self.parent_account:
            frappe.throw("Parent Account is required")

        if not self.full_name:
            frappe.throw("Full Name is required")

        self.name = f"{self.parent_account} - {self.full_name}"