import frappe
from frappe import _
from frappe.model.document import Document
from frappe.model.naming import append_number_if_name_exists


class EmployeePolicyTracking(Document):

    def autoname(self):
        if not self.employee or not self.policy_and_agreement:
            frappe.throw(_("Employee and Policy and Agreement are required"))

        employee_name = (
            frappe.db.get_value("Employee", self.employee, "employee_name")
            or self.employee
        )

        policy_title = (
            frappe.db.get_value("Policy and agreement", self.policy_and_agreement, "title")
            or self.policy_and_agreement
        )

        name = f"{employee_name} - {policy_title}"[:130].strip()

        # Adds -1, -2, ... if the name is already taken
        self.name = append_number_if_name_exists(self.doctype, name)