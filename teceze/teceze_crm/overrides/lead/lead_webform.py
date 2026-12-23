import frappe
from frappe.model.document import Document


class LeadWebFormMixin(Document):

    def _get_missing_mandatory_fields(self):
        missing = super()._get_missing_mandatory_fields()

        if not (
            self.is_new()
            and frappe.flags.get("in_web_form")
            and frappe.form_dict.get("web_form") == "lead"
        ):
            return missing

        configured_fields = frappe.db.get_value(
            "Web Form",
            "lead",
            "custom_optional_fields"
        ) or ""

        optional_fields = {
            field.strip()
            for field in configured_fields.splitlines()
            if field.strip()
        }

        # Essential fields cannot be exempted.
        required_fields = {"first_name", "email_id"}
        optional_fields -= required_fields

        missing = [
            (fieldname, message)
            for fieldname, message in missing
            if fieldname not in optional_fields
        ]

        for fieldname in required_fields:
            if not self.get(fieldname) and not any(
                field == fieldname for field, _ in missing
            ):
                missing.append((
                    fieldname,
                    f"{self.meta.get_label(fieldname)} is required."
                ))

        return missing