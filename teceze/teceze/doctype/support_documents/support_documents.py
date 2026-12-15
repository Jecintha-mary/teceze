from frappe.model.document import Document

from teceze.api.support_documents.service import (
	on_support_documents_update,
	validate_support_documents,
)


class SupportDocuments(Document):

	def validate(self):
		validate_support_documents(self)

	def on_update(self):
		on_support_documents_update(self)