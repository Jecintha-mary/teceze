
# Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt


class Accounts(Document):
    pass


@frappe.whitelist()
def get_account_dashboard(account_name):
    """Return read-only Account 360 dashboard data."""

    if not account_name:
        frappe.throw(_("Account is required."))

    account = frappe.get_doc("Accounts", account_name)
    account.check_permission("read")

    # Account information
    account_info = {
        "name": account.name,
        "account_name": account.get("account_name"),
        "type": account.get("type"),
        "industry": account.get("industry"),
        "website": account.get("webiste"),
        "owner": account.get("account_owner"),
        "country": account.get("country"),
        "region": account.get("region"),
        "employees": account.get("no_of_employee"),
    }

    # Contacts linked to Account
    contacts = frappe.get_list(
        "Contacts",
        filters={
            "parent_account": account.name
        },
        fields=[
            "name",
            "full_name",
            "email",
            "mobile_no",
            "phone",
            "buying_role",
            "title",
            "is_primary",
        ],
        order_by="creation desc",
        limit_page_length=500,
    )

    # Get Leads linked to Account
    lead_names = []

    if account.get("account_name"):
        lead_names = frappe.get_list(
            "Lead",
            filters={
                "custom_client_company": account.account_name
            },
            pluck="name",
            limit_page_length=5000,
        )

    # Get Opportunities linked to Leads
    opportunities = []

    if lead_names:
        opportunities = frappe.get_list(
            "Opportunity",
            filters={
                "opportunity_from": "Lead",
                "party_name": ["in", lead_names],
            },
            fields=[
                "name",
                "title",
                "status",
                "opportunity_amount",
                "currency",
                "expected_closing",
                "opportunity_owner",
                "transaction_date",
            ],
            order_by="creation desc",
            limit_page_length=500,
        )

    # Include directly linked Opportunity, if present
    direct_opportunity = account.get("opportunity")

    opportunity_names = {
        row.name for row in opportunities
    }

    if direct_opportunity and direct_opportunity not in opportunity_names:
        direct_rows = frappe.get_list(
            "Opportunity",
            filters={
                "name": direct_opportunity
            },
            fields=[
                "name",
                "title",
                "status",
                "opportunity_amount",
                "currency",
                "expected_closing",
                "opportunity_owner",
                "transaction_date",
            ],
            limit_page_length=1,
        )

        opportunities.extend(direct_rows)

    # Get Quotations linked to Opportunities
    opportunity_names = [
        row.name for row in opportunities
    ]

    quotations = []

    if opportunity_names:
        quotations = frappe.get_list(
            "Quotation",
            filters={
                "opportunity": ["in", opportunity_names]
            },
            fields=[
                "name",
                "opportunity",
                "party_name",
                "transaction_date",
                "grand_total",
                "currency",
                "status",
                "docstatus",
            ],
            order_by="creation desc",
            limit_page_length=500,
        )

    # Account-level Communications
    activities = []

    communications = frappe.get_list(
        "Communication",
        filters={
            "reference_doctype": "Accounts",
            "reference_name": account.name,
        },
        fields=[
            "name",
            "subject",
            "communication_type",
            "communication_medium",
            "content",
            "owner",
            "creation",
        ],
        order_by="creation desc",
        limit_page_length=100,
    )

    for row in communications:
        activities.append({
            "name": row.name,
            "title": row.subject or "Communication",
            "type": row.communication_medium or row.communication_type,
            "description": row.content or "",
            "owner": row.owner,
            "date": row.creation,
        })

    # Account-level Comments
    comments = frappe.get_list(
        "Comment",
        filters={
            "reference_doctype": "Accounts",
            "reference_name": account.name,
            "comment_type": "Comment",
        },
        fields=[
            "name",
            "content",
            "comment_by",
            "creation",
        ],
        order_by="creation desc",
        limit_page_length=100,
        ignore_permissions=True
    )

    for row in comments:
        activities.append({
            "name": row.name,
            "title": "Note added",
            "type": "Comment",
            "description": row.content or "",
            "owner": row.comment_by,
            "date": row.creation,
        })

    activities.sort(
        key=lambda item: str(item.get("date") or ""),
        reverse=True,
    )

    # Calculate open pipeline
    closed_statuses = {
        "Won",
        "Lost",
        "Closed",
        "Converted",
        "Closed Won",
        "Closed Lost",
    }

    open_pipeline = sum(
        flt(row.opportunity_amount)
        for row in opportunities
        if (row.status or "") not in closed_statuses
    )

    # Final response
    return {
        "account": account_info,
        "contacts": contacts,
        "opportunities": opportunities,
        "quotations": quotations,
        "activities": activities,
        "summary": {
            "contacts": len(contacts),
            "opportunities": len(opportunities),
            "quotations": len(quotations),
            "open_pipeline": open_pipeline,
        },
    }
