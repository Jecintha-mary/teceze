
import frappe
from hrms.payroll.doctype.payroll_entry.payroll_entry import PayrollEntry


class CustomPayrollEntry(PayrollEntry):

    def email_salary_slip(self, submitted_ss):

        teceze_settings = frappe.get_single("Teceze Settings")

        if not teceze_settings.email_salary_slip_to_employee:
            return

        for ss in submitted_ss:
            ss.email_salary_slip()
