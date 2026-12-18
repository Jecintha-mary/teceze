import frappe
from frappe import _


class SalesOrderDeliveryMixin:

    def validate_delivery_date(self):
        items = self.get("items") or []
        first_draft_save = self.is_new() and self.docstatus == 0

        # Allow no delivery date during initial draft creation
        if (
            first_draft_save
            and self.order_type == "Sales"
            and not self.skip_delivery_note
            and not self.delivery_date
            and not any(item.delivery_date for item in items)
        ):
            self.validate_sales_mntc_quotation()
            return

        # Standard ERPNext validation
        super().validate_delivery_date()

        # Validate existing orders and submissions
        if not first_draft_save and not self.skip_delivery_note:
            for item in items:
                if not item.delivery_date:
                    frappe.throw(
                        _("Row {0}: Delivery Date is required.").format(
                            item.idx
                        )
                    )