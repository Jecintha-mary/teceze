# Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class ESignRequest(Document):

	def on_change(self):
		from teceze.esign.esign import sync_job_offer_status

		sync_job_offer_status(self)