import frappe
from frappe.model.document import Document
from frappe.utils import cint


class LeadScoringConfiguration(Document):

    @staticmethod
    def evaluate_rule(lead_value, operator, expected_value):
        operator = (operator or "").strip()

        expected = (
            "" if expected_value is None
            else str(expected_value).strip()
        )

        if isinstance(lead_value, (list, tuple, set)):
            values = [
                value for value in lead_value
                if value not in (None, "")
            ]

            if operator == "Is Set":
                return bool(values)

            if operator == "Is Not Set":
                return not values

            if operator == "Not Equals":
                return not any(
                    LeadScoringConfiguration.evaluate_rule(
                        value, "Equals", expected_value
                    )
                    for value in values
                )

            return any(
                LeadScoringConfiguration.evaluate_rule(
                    value, operator, expected_value
                )
                for value in values
            )

        actual = (
            "" if lead_value is None
            else str(lead_value).strip()
        )

        if operator == "Equals":
            return actual.casefold() == expected.casefold()

        if operator == "Not Equals":
            return actual.casefold() != expected.casefold()

        if operator == "Contains":
            return bool(expected) and (
                expected.casefold() in actual.casefold()
            )

        if operator == "Is Set":
            return lead_value not in (None, "")

        if operator == "Is Not Set":
            return lead_value in (None, "")

        if operator in ("Greater Than", "Less Than"):
            if lead_value in (None, "") or not expected:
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
        config = config or frappe.get_cached_doc(
            "Lead Scoring Configuration"
        )

        score = cint(score)

        if score >= cint(config.hot_threshold):
            return "Hot"

        if score >= cint(config.warm_threshold):
            return "Warm"

        return "Cold"

    @staticmethod
    def get_lead_field_value(lead, fieldname):
        meta = frappe.get_meta(lead.doctype)

        if "." in fieldname:
            table_fieldname, child_fieldname = fieldname.split(".", 1)

            table_field = meta.get_field(table_fieldname)

            if not table_field or table_field.fieldtype not in (
                "Table", "Table MultiSelect"
            ):
                return None

            child_meta = frappe.get_meta(table_field.options)

            if not child_meta.get_field(child_fieldname):
                return None

            return [
                row.get(child_fieldname)
                for row in (lead.get(table_fieldname) or [])
                if row.get(child_fieldname) not in (None, "")
            ]

        field = meta.get_field(fieldname)

        if not field:
            return None

        if field.fieldtype == "Table MultiSelect":
            child_meta = frappe.get_meta(field.options)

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
                if row.get(link_field.fieldname) not in (None, "")
            ]

        return lead.get(fieldname)

    @staticmethod
    def calculate_single_lead_score(lead, config=None):
        config = config or frappe.get_cached_doc(
            "Lead Scoring Configuration"
        )

        if not config.enable_scoring:
            return 0

        maximum_score = max(cint(config.maximum_score), 0)

        field_scores = {}
        field_values = {}

        for rule in config.scoring_rule:
            if not rule.enabled or not rule.field_name:
                continue

            fieldname = rule.field_name

            if fieldname not in field_values:
                field_values[fieldname] = (
                    LeadScoringConfiguration.get_lead_field_value(
                        lead, fieldname
                    )
                )

            if LeadScoringConfiguration.evaluate_rule(
                field_values[fieldname],
                rule.operator,
                rule.expected_value
            ):
                points = cint(rule.points)

                field_scores[fieldname] = max(
                    field_scores.get(fieldname, points),
                    points
                )

        score = sum(field_scores.values())

        return min(max(score, 0), maximum_score)

    @staticmethod
    def update_lead_score(doc):
        if doc.doctype not in ("Lead", "Marketing Lead"):
            return

        config = frappe.get_cached_doc(
            "Lead Scoring Configuration"
        )

        doc.custom_lead_score = (
            LeadScoringConfiguration.calculate_single_lead_score(
                doc, config
            )
        )

        doc.custom_lead_potential = (
            LeadScoringConfiguration.get_lead_potential(
                doc.custom_lead_score,
                config
            )
        )