from collections import Counter

import frappe
from frappe.utils import get_datetime, getdate, now_datetime, today
from erpnext.crm.doctype.lead.lead import Lead

from teceze.teceze.doctype.lead_scoring_configuration.lead_scoring_configuration import (
    LeadScoringConfiguration,
)


# Constants

LEAD_DOCTYPE = "Lead"
ACTIVITY_DOCTYPE = "Lead Activity"
ACTIVITY_FIELD = "custom_activity_table"
SERVICE_VERTICAL_FIELD = "custom_service_vertical"

BATCH_SIZE = 1000
TREE_LIMIT = 200

BUYING_ROLE_MAP = {
    "Decision Maker": "Decission Maker",
    "Influencer": "Influencer",
    "Evaluator": "Evaluator",
    "Gate Keeper": "Gate Keeper",
}


# Custom Lead Controller

class CustomLead(Lead):

    def after_insert(self):
        super().after_insert()
        # self.create_account()

    def create_account(self):

        company_name = (
            self.get("custom_client_company") or ""
        ).strip()

        if not company_name:
            return

        # Find or create Account

        account_name = frappe.db.get_value(
            "Accounts",
            {"account_name": company_name},
            "name",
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
                "region": self.get("custom_region_name"),
            })

            account.insert(ignore_permissions=True)

            account_name = account.name

        # Find existing Contact

        email = (
            self.get("email_id") or ""
        ).strip().lower()

        contact_name = None

        if email:
            contact_name = frappe.db.get_value(
                "Contacts",
                {
                    "email": email,
                    "parent_account": account_name,
                },
                "name",
            )

        # Create Contact

        if not contact_name:

            contact = frappe.get_doc({
                "doctype": "Contacts",
                "parent_account": account_name,
                "title": self.get("job_title"),
                "full_name": self.get("lead_name"),
                "email": email,
                "buying_role": BUYING_ROLE_MAP.get(
                    self.get("custom_lead_qualification")
                ),
                "mobile_no": self.get("mobile_no"),
                "phone": self.get("phone"),
                "is_primary": 1,
            })

            contact.insert(ignore_permissions=True)


# Lead Scoring Hook

def validate(doc, method=None):

    config = frappe.get_single(
        "Lead Scoring Configuration"
    )

    doc.custom_lead_score = (
        LeadScoringConfiguration.calculate_single_lead_score(doc)
    )

    doc.custom_lead_potential = (
        LeadScoringConfiguration.get_lead_potential(
            doc.custom_lead_score,
            config,
        )
    )


# Permission Utilities

def check_lead_permission():

    if not frappe.has_permission(
        LEAD_DOCTYPE,
        ptype="read",
    ):
        frappe.throw(
            "You do not have permission to read Leads.",
            frappe.PermissionError,
        )


def iter_leads(fields=None, filters=None):

    fields = list(dict.fromkeys(
        ["name"] + (fields or [])
    ))

    last_name = None

    while True:

        query_filters = [
            [field, value[0], value[1]]
            if isinstance(value, (list, tuple))
            else [field, "=", value]
            for field, value in (filters or {}).items()
        ]

        if last_name:
            query_filters.append(
                ["name", ">", last_name]
            )

        rows = frappe.get_list(
            LEAD_DOCTYPE,
            filters=query_filters,
            fields=fields,
            order_by="name asc",
            limit_page_length=BATCH_SIZE,
        )

        if not rows:
            break

        yield from rows

        last_name = rows[-1].name

        if len(rows) < BATCH_SIZE:
            break


def has_custom_lead_permissions():

    hooks = frappe.get_hooks("has_permission") or {}

    return bool(
        hooks.get(LEAD_DOCTYPE) or hooks.get("*")
    )


def get_readable_lead(name):

    try:

        lead = frappe.get_doc(
            LEAD_DOCTYPE,
            name,
        )

        lead.check_permission("read")
        lead.apply_fieldlevel_read_permissions()

        return lead

    except (
        frappe.PermissionError,
        frappe.DoesNotExistError,
    ):
        return None


# Dashboard Summary

def get_dashboard_summary():

    statuses = Counter()
    potentials = Counter()
    total = 0

    if frappe.session.user == "Administrator":

        rows = frappe.db.sql("""
            SELECT
                status,
                custom_lead_potential,
                COUNT(*) AS total
            FROM `tabLead`
            GROUP BY
                status,
                custom_lead_potential
        """, as_dict=True)

        for row in rows:

            total += row.total

            if row.status:
                statuses[row.status] += row.total

            if row.custom_lead_potential:
                potentials[
                    row.custom_lead_potential
                ] += row.total

    else:

        custom_permissions = has_custom_lead_permissions()

        fields = (
            []
            if custom_permissions
            else ["status", "custom_lead_potential"]
        )

        for row in iter_leads(fields=fields):

            if custom_permissions:

                row = get_readable_lead(row.name)

                if row is None:
                    continue

            total += 1

            if row.get("status"):
                statuses[row.get("status")] += 1

            if row.get("custom_lead_potential"):
                potentials[
                    row.get("custom_lead_potential")
                ] += 1

    return total, statuses, potentials


# Follow-up Activities

def get_followup_activities():

    if frappe.session.user == "Administrator":

        yield from frappe.db.sql("""
            SELECT
                A.parent,
                A.follow_up_date
            FROM `tabLead Activity` A
            INNER JOIN `tabLead` L
                ON L.name = A.parent
            WHERE A.parenttype = %s
                AND A.parentfield = %s
                AND A.is_followup = 1
                AND A.is_follow_completed = 0
        """, (
            LEAD_DOCTYPE,
            ACTIVITY_FIELD,
        ), as_dict=True)

        return

    # Find Leads containing incomplete follow-ups.

    candidates = frappe.get_all(
        ACTIVITY_DOCTYPE,
        filters={
            "parenttype": LEAD_DOCTYPE,
            "parentfield": ACTIVITY_FIELD,
            "is_followup": 1,
            "is_follow_completed": 0,
        },
        fields=["parent"],
        group_by="parent",
        limit_page_length=0,
    )

    names = [
        row.parent
        for row in candidates
        if row.parent
    ]

    # Check parent permissions before accessing activities.

    for start in range(0, len(names), BATCH_SIZE):

        permitted = frappe.get_list(
            LEAD_DOCTYPE,
            filters={
                "name": [
                    "in",
                    names[start:start + BATCH_SIZE],
                ],
            },
            fields=["name"],
            limit_page_length=BATCH_SIZE,
        )

        for row in permitted:

            lead = get_readable_lead(row.name)

            if lead is None:
                continue

            for activity in lead.get(ACTIVITY_FIELD) or []:

                if not activity.get("is_followup"):
                    continue

                if activity.get("is_follow_completed"):
                    continue

                yield frappe._dict({
                    "parent": lead.name,
                    "follow_up_date": activity.get(
                        "follow_up_date"
                    ),
                })


# Lead Dashboard API

@frappe.whitelist()
def get_lead_dashboard_counts():

    check_lead_permission()

    total, statuses, potentials = get_dashboard_summary()

    current_datetime = now_datetime()
    current_date = getdate(today())

    pending = set()
    overdue = set()
    due_today = set()

    for activity in get_followup_activities():

        due = (
            get_datetime(activity.follow_up_date)
            if activity.follow_up_date
            else None
        )

        if due and due < current_datetime:
            overdue.add(activity.parent)
        else:
            pending.add(activity.parent)

        if due and due.date() == current_date:
            due_today.add(activity.parent)

    pending -= overdue

    return {
        "total": total,
        "statuses": dict(statuses),
        "lead_potential": {
            "Hot": potentials.get("Hot", 0),
            "Warm": potentials.get("Warm", 0),
            "Cold": potentials.get("Cold", 0),
        },
        "followups": {
            "pending": sorted(pending),
            "overdue": sorted(overdue),
            "today": sorted(due_today),
        },
    }


# Service Vertical Metadata

def get_service_vertical_meta():

    table_field = frappe.get_meta(
        LEAD_DOCTYPE
    ).get_field(SERVICE_VERTICAL_FIELD)

    if not table_field or not table_field.options:
        frappe.throw(
            "Lead Service Vertical child table not found."
        )

    child_doctype = table_field.options

    child_meta = frappe.get_meta(child_doctype)

    if not child_meta.istable:
        frappe.throw(
            "Invalid Service Vertical child table."
        )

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
        None,
    )

    if not vertical_field:
        frappe.throw(
            f"Service Vertical field not found in {child_doctype}"
        )

    return child_doctype, vertical_field


# Tree Node Utility

def make_tree_node(node_type, value, title, expandable):

    return {
        "value": f"{node_type}::{value}",
        "title": title,
        "expandable": int(bool(expandable)),
    }


# Administrator Tree Queries

def get_admin_tree(
    node_type,
    company,
    service_vertical,
    region,
):

    child_doctype, vertical_field = (
        get_service_vertical_meta()
    )

    child_table = f"`tab{child_doctype}`"
    vertical_column = f"SV.`{vertical_field}`"

    conditions = [
        "L.custom_client_company IS NOT NULL",
        "L.custom_client_company != ''",
    ]

    values = []

    if company:

        conditions.append(
            "L.custom_client_company = %s"
        )

        values.append(company)

    if region:

        conditions.append(
            "L.custom_region_name = %s"
        )

        values.append(region)

    join = ""

    if node_type != "ROOT" or service_vertical:

        join = f"""
            INNER JOIN {child_table} SV
                ON SV.parent = L.name
                AND SV.parenttype = 'Lead'
                AND SV.parentfield = 'custom_service_vertical'
        """

    if service_vertical:

        conditions.append(
            f"{vertical_column} = %s"
        )

        values.append(service_vertical)

    if node_type == "COMPANY":

        conditions.extend([
            f"{vertical_column} IS NOT NULL",
            f"{vertical_column} != ''",
        ])

    where_clause = " AND ".join(conditions)

    # Company Nodes

    if node_type == "ROOT":

        rows = frappe.db.sql(f"""
            SELECT DISTINCT
                L.custom_client_company AS node_value
            FROM `tabLead` L
            {join}
            WHERE {where_clause}
            ORDER BY node_value
            LIMIT {TREE_LIMIT}
        """, values, as_dict=True)

        return [
            make_tree_node(
                "COMPANY",
                row.node_value,
                row.node_value,
                1,
            )
            for row in rows
        ]

    # Service Vertical Nodes

    if node_type == "COMPANY":

        rows = frappe.db.sql(f"""
            SELECT DISTINCT
                {vertical_column} AS node_value
            FROM `tabLead` L
            {join}
            WHERE {where_clause}
            ORDER BY node_value
            LIMIT {TREE_LIMIT}
        """, values, as_dict=True)

        return [
            make_tree_node(
                "VERTICAL",
                f"{company}::{row.node_value}",
                row.node_value,
                1,
            )
            for row in rows
        ]

    # Lead Nodes

    if node_type == "VERTICAL":

        rows = frappe.db.sql(f"""
            SELECT DISTINCT
                L.name,
                L.lead_name
            FROM `tabLead` L
            {join}
            WHERE {where_clause}
            ORDER BY L.lead_name, L.name
            LIMIT {TREE_LIMIT}
        """, values, as_dict=True)

        return [
            make_tree_node(
                "LEAD",
                row.name,
                f"{row.lead_name or row.name} ({row.name})",
                0,
            )
            for row in rows
        ]

    return []


# Permission-Aware Tree Queries

def get_user_tree(
    node_type,
    company,
    service_vertical,
    region,
):

    _, vertical_field = get_service_vertical_meta()

    filters = {
        "custom_client_company": ["!=", ""],
    }

    if company:
        filters["custom_client_company"] = company

    if region:
        filters["custom_region_name"] = region

    companies = set()
    verticals = set()
    lead_nodes = []

    for row in iter_leads(filters=filters):

        lead = get_readable_lead(row.name)

        if lead is None:
            continue

        client_company = lead.get(
            "custom_client_company"
        )

        if not client_company:
            continue

        lead_verticals = {
            activity.get(vertical_field)
            for activity in lead.get(
                SERVICE_VERTICAL_FIELD
            ) or []
            if activity.get(vertical_field)
        }

        if (
            service_vertical
            and service_vertical not in lead_verticals
        ):
            continue

        if node_type == "ROOT":

            companies.add(client_company)

        elif node_type == "COMPANY":

            if service_vertical:
                verticals.add(service_vertical)
            else:
                verticals.update(lead_verticals)

        elif node_type == "VERTICAL":

            lead_nodes.append(
                make_tree_node(
                    "LEAD",
                    lead.name,
                    f"{lead.get('lead_name') or lead.name} ({lead.name})",
                    0,
                )
            )

    if node_type == "ROOT":

        return [
            make_tree_node(
                "COMPANY",
                value,
                value,
                1,
            )
            for value in sorted(
                companies,
                key=str.casefold,
            )[:TREE_LIMIT]
        ]

    if node_type == "COMPANY":

        return [
            make_tree_node(
                "VERTICAL",
                f"{company}::{value}",
                value,
                1,
            )
            for value in sorted(
                verticals,
                key=str.casefold,
            )[:TREE_LIMIT]
        ]

    if node_type == "VERTICAL":

        return sorted(
            lead_nodes,
            key=lambda node: node["title"].casefold(),
        )[:TREE_LIMIT]

    return []


# Lead Tree API

@frappe.whitelist()
def get_children(
    doctype=None,
    parent=None,
    company=None,
    service_vertical=None,
    region=None,
):

    check_lead_permission()

    if doctype and doctype != LEAD_DOCTYPE:
        frappe.throw("Invalid DocType.")

    node_type = "ROOT"

    if parent:

        if parent.startswith("COMPANY::"):

            node_type = "COMPANY"

            selected_company = parent.split("::", 1)[1]

            if not selected_company:
                return []

            if company and company != selected_company:
                return []

            company = selected_company

        elif parent.startswith("VERTICAL::"):

            parts = parent.split("::", 2)

            if len(parts) != 3:
                return []

            node_type = "VERTICAL"

            selected_company = parts[1]
            selected_vertical = parts[2]

            if not selected_company or not selected_vertical:
                return []

            if company and company != selected_company:
                return []

            if (
                service_vertical
                and service_vertical != selected_vertical
            ):
                return []

            company = selected_company
            service_vertical = selected_vertical

        else:
            return []

    if frappe.session.user == "Administrator":

        return get_admin_tree(
            node_type,
            company,
            service_vertical,
            region,
        )

    return get_user_tree(
        node_type,
        company,
        service_vertical,
        region,
    )