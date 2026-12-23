"""
Run once:
bench --site yoursite execute teceze.teceze.overrides.setup_fields.create_fields
(copy this file next to teams_meeting.py)
"""
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def create_fields():
    create_custom_fields({
        "Interview": [
            {
                "fieldname": "custom_teams_meeting_link",
                "label": "Teams Meeting Link",
                "fieldtype": "Data",
                "options": "URL",
                "read_only": 1,
                "insert_after": "to_time",
                "depends_on": "eval:doc.custom_teams_meeting_link",
            },
            {
                "fieldname": "custom_teams_event_id",
                "label": "Teams Event ID",
                "fieldtype": "Small Text",
                "read_only": 1,
                "hidden": 1,
                "no_copy": 1,
                "insert_after": "custom_teams_meeting_link",
            },
            {
                "fieldname": "custom_teams_organizer",
                "label": "Teams Organizer",
                "fieldtype": "Data",
                "read_only": 1,
                "hidden": 1,
                "no_copy": 1,
                "insert_after": "custom_teams_event_id",
            },
            {
                "fieldname": "custom_hr_assistant",
                "label": "HR Assistant",
                "fieldtype": "Link",
                "options": "User",
                "insert_after": "custom_teams_event_id",
            },
        ]
    })