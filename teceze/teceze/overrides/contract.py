import frappe
from frappe import _
from erpnext.selling.doctype.quotation.quotation import make_sales_order


FROM_STATE = "Compliance Approved"
TARGET_STATE = "Sales Order Created"


def create_sales_order(doc, method=None):

    # Workflow validation
    if doc.docstatus != 1 or doc.workflow_state != TARGET_STATE:
        return

    previous = doc.get_doc_before_save()

    if not previous or previous.workflow_state == TARGET_STATE:
        return

    if previous.workflow_state != FROM_STATE:
        frappe.throw(
            _("Sales Order creation requires compliance approval.")
        )

    # Customer and permissions
    if doc.party_type != "Customer" or not doc.party_name:
        frappe.throw(_("A Customer is required on the Contract."))

    if not frappe.has_permission("Sales Order", "create"):
        frappe.throw(
            _("You cannot create a Sales Order."),
            frappe.PermissionError
        )

    # Validate Contract reference field
    field = frappe.get_meta("Sales Order").get_field("custom_contract")

    if (
        not field
        or field.fieldtype != "Link"
        or field.options != "Contract"
        or not field.unique
    ):
        frappe.throw(
            _("Configure Sales Order.custom_contract as a unique Contract link.")
        )

    # Get linked Opportunity
    if not doc.custom_opportunity:
        frappe.throw(_("Link an Opportunity to the Contract."))

    opportunity = frappe.get_doc(
        "Opportunity",
        doc.custom_opportunity
    )

    opportunity.check_permission("read")

    quotation_name = opportunity.get("custom_quotation_number")

    if not quotation_name:
        frappe.throw(
            _("Link the approved Quotation to the Opportunity.")
        )

    # Get submitted Quotation with row lock
    quotation = frappe.get_doc(
        "Quotation",
        quotation_name,
        for_update=True
    )

    quotation.check_permission("read")

    if (
        quotation.docstatus != 1
        or quotation.opportunity != opportunity.name
    ):
        frappe.throw(
            _("A submitted Quotation for this Opportunity is required.")
        )

    # Validate Customer
    customer = frappe.get_doc("Customer", doc.party_name)

    customer.check_permission("read")

    matches_customer = (
        quotation.quotation_to == "Customer"
        and quotation.party_name == customer.name
    ) or (
        quotation.quotation_to == "Lead"
        and customer.get("lead_name") == quotation.party_name
    )

    if not matches_customer:
        frappe.throw(
            _("The Quotation does not belong to the Contract customer.")
        )

    # Prevent duplicate Sales Order
    existing = frappe.db.get_value(
        "Sales Order",
        {"custom_contract": doc.name},
        ["name", "customer", "custom_quotation", "docstatus"],
        as_dict=True,
        for_update=True
    )

    if existing:
        if (
            existing.docstatus == 2
            or existing.customer != customer.name
            or existing.custom_quotation != quotation.name
        ):
            frappe.throw(
                _("An existing Sales Order for this Contract needs review.")
            )

        return

    # Prevent duplicate orders from Opportunity workflow
    if frappe.db.exists("Sales Order", {
        "custom_quotation": quotation.name,
        "docstatus": ["<", 2]
    }) or frappe.db.exists("Sales Order Item", {
        "prevdoc_docname": quotation.name,
        "parenttype": "Sales Order",
        "parentfield": "items",
        "docstatus": ["<", 2]
    }):
        frappe.throw(
            _("An active Sales Order already links to this Quotation.")
        )

    # Create Sales Order using standard ERPNext mapping
    order = make_sales_order(quotation.name)

    if order.customer != customer.name or not order.items:
        frappe.throw(
            _("The mapped Sales Order has a different customer "
              "or no remaining items.")
        )

    order.custom_contract = doc.name
    order.custom_quotation = quotation.name

    # Save as Draft
    order.insert()