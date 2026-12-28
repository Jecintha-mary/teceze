# Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document


class SalarySlipEmailLog(Document):
	"""Audit trail of every attempt to email a Salary Slip to an employee's Personal Email.

	Rows are written by the system only (see teceze.teceze.overrides.salary_slip)."""

	def on_trash(self):
		if not frappe.flags.in_test:
			frappe.throw(frappe._("Salary Slip Email Log entries cannot be deleted."))
