# Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document


class ProjectPhase(Document):
	def validate(self):
		self.phase_name = (self.phase_name or "").strip()
		if not self.phase_name:
			frappe.throw(_("Phase name is required."))

		filters = {
			"phase_name": self.phase_name,
		}
		if not self.is_new():
			filters["name"] = ["!=", self.name]
		existing = frappe.db.exists("Project Phase", filters)
		if existing:
			frappe.throw(_("Phase {0} already exists.").format(self.phase_name))

	def on_update(self):
		previous = self.get_doc_before_save()
		if previous and previous.phase_name != self.phase_name:
			frappe.db.sql(
				"""
				UPDATE `tabTask`
				SET subject = %s
				WHERE is_group = 1 AND subject = %s
				""",
				(self.phase_name, previous.phase_name),
			)

	def on_trash(self):
		if frappe.db.exists(
			"Task",
			{
				"is_group": 1,
				"subject": self.phase_name,
			},
		):
			frappe.throw(
				_("Cannot delete a phase that is used by project tasks.")
			)
