
import frappe
from frappe.model.document import Document
from frappe.utils import cint


class LeadScoringConfiguration(Document):

    @staticmethod
    def evaluate_rule(lead_value, operator, expected_value):
        operator = (operator or "").strip()
        expected = str(expected_value or "").strip()

        # Handle Table MultiSelect values
        if isinstance(lead_value, (list, tuple, set)):

            actual_values = [
                str(value).strip().lower()
                for value in lead_value
                if value not in (None, "")
            ]

            expected_lower = expected.lower()

            if operator == "Equals":
                return expected_lower in actual_values

            elif operator == "Not Equals":
                return expected_lower not in actual_values

            elif operator == "Contains":
                return any(
                    expected_lower in value
                    for value in actual_values
                )

            elif operator == "Is Set":
                return bool(actual_values)

            elif operator == "Is Not Set":
                return not actual_values

            return False

        # Handle normal Lead fields
        actual = str(lead_value or "").strip()

        if operator == "Equals":
            return actual.lower() == expected.lower()

        elif operator == "Not Equals":
            return actual.lower() != expected.lower()

        elif operator == "Contains":
            return expected.lower() in actual.lower()

        elif operator == "Is Set":
            return lead_value not in (None, "")

        elif operator == "Is Not Set":
            return lead_value in (None, "")

        elif operator in ("Greater Than", "Less Than"):

            if lead_value in (None, "") or expected == "":
                return False

            try:
                actual_number = float(lead_value)
                expected_number = float(expected)
            except (ValueError, TypeError):
                return False

            if operator == "Greater Than":
                return actual_number > expected_number

            return actual_number < expected_number

        return False

    @staticmethod
    def get_lead_potential(score, config=None):

        config = config or frappe.get_single(
            "Lead Scoring Configuration"
        )

        score = cint(score)

        if score >= cint(config.hot_threshold):
            return "Hot"

        elif score >= cint(config.warm_threshold):
            return "Warm"

        elif score >= cint(config.potential_threshold):
            return "Cold"

        return "Cold"

    @staticmethod
    def get_lead_field_value(lead, fieldname):

        meta = frappe.get_meta("Lead")
        field = meta.get_field(fieldname)

        if not field:
            return None

        # Extract actual linked values from Table MultiSelect
        if field.fieldtype == "Table MultiSelect":

            child_doctype = field.options
            child_meta = frappe.get_meta(child_doctype)

            link_field = next(
                (
                    df for df in child_meta.fields
                    if df.fieldtype == "Link"
                ),
                None
            )

            if not link_field:
                return []

            return [
                row.get(link_field.fieldname)
                for row in (lead.get(fieldname) or [])
                if row.get(link_field.fieldname)
            ]

        return lead.get(fieldname)

    @staticmethod
    def calculate_single_lead_score(lead):

        """Calculate score for one Lead using active scoring configuration."""

        config = frappe.get_single(
            "Lead Scoring Configuration"
        )

        if not config.enable_scoring:
            return 0

        maximum_score = cint(config.maximum_score)
        score = 0

        for rule in config.scoring_rule:

            if not rule.enabled or not rule.field_name:
                continue

            lead_value = LeadScoringConfiguration.get_lead_field_value(
                lead,
                rule.field_name
            )

            if LeadScoringConfiguration.evaluate_rule(
                lead_value,
                rule.operator,
                rule.expected_value
            ):
                score += cint(rule.points)

        return min(max(score, 0), maximum_score)
