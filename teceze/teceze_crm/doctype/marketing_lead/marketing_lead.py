from frappe.model.document import Document
import frappe
from teceze.teceze.doctype.lead_scoring_configuration.lead_scoring_configuration import (
    LeadScoringConfiguration,
)


class MarketingLead(Document):

    def validate(self):
        LeadScoringConfiguration.update_lead_score(self)

    def autoname(self):
        company = (self.custom_client_company or "").strip()
        first_name = (self.first_name or "").strip()
        campaign_name = (self.campaign or "").strip()

        if not company or not first_name:
            frappe.throw(
                _("Client Company and First Name are required.")
            )

        self.name = f"{campaign_name}-{company}-{first_name}"
        self.title = self.name