from collections import Counter

import frappe
from frappe.utils import get_datetime, getdate, now_datetime, today
from teceze.teceze.doctype.lead_scoring_configuration.lead_scoring_configuration import (
    LeadScoringConfiguration
)
from erpnext.crm.doctype.lead.lead import Lead
from erpnext.crm.doctype.lead.lead import Lead


import frappe
from erpnext.crm.doctype.lead.lead import Lead
import frappe
from erpnext.crm.doctype.lead.lead import Lead

import frappe
from erpnext.crm.doctype.lead.lead import Lead


class CustomLead(Lead):

    def after_insert(self):
        super().after_insert()
        # self.create_account()

    def create_account(self):

        company_name = (self.get("custom_client_company") or "").strip()

        if not company_name:
            return

        # 1. Find or create Account
        account_name = frappe.db.get_value(
            "Accounts",
            {"account_name": company_name},
            "name"
        )

        if not account_name:

            account = frappe.get_doc({
                "doctype": "Accounts",
                "account_name": company_name,
                "type": self.get("type"),
                "webiste": self.get("website"),
                "account_owner": self.get("lead_owner"),
                "industry": self.get("industry"),
                "country": self.get("country"),
                "region": self.get("custom_region_name")
            })

            account.insert(ignore_permissions=True)
            account_name = account.name

        # 2. Find existing Contact
        email = (self.get("email_id") or "").strip().lower()

        contact_name = None

        if email:
            contact_name = frappe.db.get_value(
                "Contacts",
                {
                    "email": email,
                    "parent_account": account_name
                },
                "name"
            )

        # 3. Create Contact if it doesn't exist
        if not contact_name:

            buying_role_map = {
                "Decision Maker": "Decission Maker",
                "Influencer": "Influencer",
                "Evaluator": "Evaluator",
                "Gate Keeper": "Gate Keeper"
            }

            contact = frappe.get_doc({
                "doctype": "Contacts",
                "parent_account": account_name,
                "title": self.get("job_title"),
                "full_name": self.get("lead_name"),
                "email": email,
                "buying_role": buying_role_map.get(
                    self.get("custom_lead_qualification")
                ),
                "mobile_no": self.get("mobile_no"),
                "phone": self.get("phone"),
                "is_primary": 1
            })

            contact.insert(ignore_permissions=True)



def validate(self):
    config = frappe.get_single("Lead Scoring Configuration")

    self.custom_lead_score = (
        LeadScoringConfiguration.calculate_single_lead_score(self)
    )
    self.custom_lead_potential = (
        LeadScoringConfiguration.get_lead_potential(
            self.custom_lead_score,
            config
        )
    )
    
@frappe.whitelist()
def get_lead_dashboard_counts():
    """Status counts + pending follow-ups + lead potential counts."""

    # ---------- Status and Lead Potential counts ----------
    leads = frappe.get_list(
        "Lead",
        fields=["name", "status", "custom_lead_potential"],
        limit_page_length=0,
    )

    statuses = Counter(
        lead.status for lead in leads if lead.status
    )

    potential_counts = Counter(
        lead.custom_lead_potential
        for lead in leads
        if lead.custom_lead_potential
    )

    # ---------- Pending follow-ups ----------
    activities = frappe.get_list(
        "Lead Activity",
        parent_doctype="Lead",
        fields=["parent", "follow_up_date"],
        filters={
            "parenttype": "Lead",
            "parentfield": "custom_activity_table",
            "is_followup": 1,
            "is_follow_completed": 0,
        },
        limit_page_length=0,
    )

    now = now_datetime()
    today_date = getdate(today())

    pending = set()
    overdue = set()
    due_today = set()

    for activity in activities:
        due = (
            get_datetime(activity.follow_up_date)
            if activity.follow_up_date
            else None
        )

        if due and due < now:
            overdue.add(activity.parent)
        else:
            pending.add(activity.parent)

        if due and due.date() == today_date:
            due_today.add(activity.parent)

    # Remove overdue leads from pending
    pending -= overdue

    return {
        "total": sum(statuses.values()),

        "statuses": dict(statuses),

        "lead_potential": {
            "Hot": potential_counts.get("Hot", 0),
            "Warm": potential_counts.get("Warm", 0),
            "Cold": potential_counts.get("Cold", 0),
        },

        "followups": {
            "pending": sorted(pending),
            "overdue": sorted(overdue),
            "today": sorted(due_today),
        },
    }


import frappe


def get_service_vertical_meta():
    """Find the Service Vertical child table and its Link field."""

    table_field = frappe.get_meta("Lead").get_field(
        "custom_service_vertical"
    )

    if not table_field or not table_field.options:
        frappe.throw("Lead Service Vertical child table not found")

    child_doctype = table_field.options
    child_meta = frappe.get_meta(child_doctype)

    vertical_field = next(
        (
            df.fieldname
            for df in child_meta.fields
            if df.fieldname == "service_vertical"
            or (
                df.fieldtype == "Link"
                and df.options == "Service Vertical"
            )
        ),
        None
    )

    if not vertical_field:
        frappe.throw(
            f"Service Vertical field not found in {child_doctype}"
        )

    return child_doctype, vertical_field


@frappe.whitelist()
def get_children(
    doctype=None,
    parent=None,
    company=None,
    service_vertical=None,
    region=None
):
    """
    Lazy-loaded hierarchy:

    Company
        Service Vertical
            Lead
    """

    child_doctype, vertical_field = get_service_vertical_meta()

    lead_table = "`tabLead`"
    child_table = f"`tab{child_doctype}`"

    def make_node(node_type, value, title, expandable):
        return {
            "value": f"{node_type}::{value}",
            "title": title,
            "expandable": expandable
        }

    # Common Lead filters
    conditions = [
        "L.custom_client_company IS NOT NULL",
        "L.custom_client_company != ''"
    ]
    values = []

    if company:
        conditions.append("L.custom_client_company = %s")
        values.append(company)

    if region:
        conditions.append("L.custom_region_name = %s")
        values.append(region)

    where_clause = " AND ".join(conditions)

    # --------------------------------------------------
    # LEVEL 1: CLIENT COMPANY
    # --------------------------------------------------

    if not parent:

        sql = f"""
            SELECT DISTINCT
                L.custom_client_company AS node_value
            FROM {lead_table} L
            WHERE {where_clause}
        """

        if service_vertical:
            sql += f"""
                AND EXISTS (
                    SELECT 1
                    FROM {child_table} SV
                    WHERE SV.parent = L.name
                    AND SV.parenttype = 'Lead'
                    AND SV.parentfield = 'custom_service_vertical'
                    AND SV.`{vertical_field}` = %s
                )
            """
            values.append(service_vertical)

        sql += " ORDER BY node_value LIMIT 200"

        companies = frappe.db.sql(
            sql, values, as_dict=True
        )

        return [
            make_node("COMPANY", row.node_value, row.node_value, 1)
            for row in companies
        ]

    # --------------------------------------------------
    # LEVEL 2: SERVICE VERTICAL
    # --------------------------------------------------

    if parent.startswith("COMPANY::"):

        selected_company = parent.replace("COMPANY::", "", 1)

        sql = f"""
            SELECT DISTINCT
                SV.`{vertical_field}` AS node_value
            FROM {child_table} SV
            INNER JOIN {lead_table} L
                ON L.name = SV.parent
            WHERE
                SV.parenttype = 'Lead'
                AND SV.parentfield = 'custom_service_vertical'
                AND L.custom_client_company = %s
                AND L.custom_region_name = %s
                AND SV.`{vertical_field}` IS NOT NULL
                AND SV.`{vertical_field}` != ''
        """

        params = [selected_company, region or ""]

        if service_vertical:
            sql += f" AND SV.`{vertical_field}` = %s"
            params.append(service_vertical)

        sql += " ORDER BY node_value LIMIT 200"

        verticals = frappe.db.sql(
            sql, params, as_dict=True
        )

        return [
            make_node(
                "VERTICAL",
                f"{selected_company}::{row.node_value}",
                row.node_value,
                1
            )
            for row in verticals
        ]

    # --------------------------------------------------
    # LEVEL 3: LEADS
    # --------------------------------------------------

    if parent.startswith("VERTICAL::"):

        parts = parent.split("::", 2)

        if len(parts) != 3:
            return []

        selected_company = parts[1]
        selected_vertical = parts[2]

        sql = f"""
            SELECT DISTINCT
                L.name,
                L.lead_name
            FROM {lead_table} L
            INNER JOIN {child_table} SV
                ON SV.parent = L.name
            WHERE
                SV.parenttype = 'Lead'
                AND SV.parentfield = 'custom_service_vertical'
                AND L.custom_client_company = %s
                AND SV.`{vertical_field}` = %s
                AND L.custom_region_name = %s
            ORDER BY L.lead_name
            LIMIT 200
        """

        leads = frappe.db.sql(
            sql,
            [
                selected_company,
                selected_vertical,
                region or ""
            ],
            as_dict=True
        )

        return [
            make_node(
                "LEAD",
                row.name,
                f"{row.lead_name or row.name} ({row.name})",
                0
            )
            for row in leads
        ]

    return []
