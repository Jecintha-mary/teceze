import frappe
from frappe.model.document import Document

from teceze.teceze.overrides.employee_separation import (
    link_clearance_to_separation,
    prevent_completed_clearance_edit,
    push_clearance_values_to_separation,
    set_team_emails,
    track_clearance_completion,
)

class FinanceClearance(Document):
    def validate(self):
        set_team_emails(self)
        prevent_completed_clearance_edit(self)

    def after_insert(self):
        link_clearance_to_separation(self)

    def on_update(self):
        # Order matters: completion first, then the push
        track_clearance_completion(self)
        push_clearance_values_to_separation(self)
