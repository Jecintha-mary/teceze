
import frappe
from frappe import _
from frappe.utils import cint


CONTACT_DOCTYPE = "Contacts"
ACCOUNT_DOCTYPE = "Accounts"

PAGE_SIZE_MAX = 60
QUERY_BATCH_SIZE = 5000


# =========================================================
# COMMON HELPERS
# =========================================================

def check_contact_permission():
    if not frappe.has_permission(CONTACT_DOCTYPE, "read"):
        frappe.throw(
            _("You do not have permission to access Contacts."),
            frappe.PermissionError
        )


def get_contact_meta():
    return frappe.get_meta(CONTACT_DOCTYPE)


def get_available_fields():
    meta = get_contact_meta()

    standard_fields = [
        "name",
        "owner",
        "modified"
    ]

    optional_fields = [
        "full_name",
        "email",
        "mobile_no",
        "phone",
        "parent_account",
        "buying_role",
        "is_primary",
        "title",
        "gender"
    ]

    fields = list(standard_fields)

    for field in optional_fields:
        if meta.has_field(field):
            fields.append(field)

    return fields

def get_all_records(
    fields,
    filters=None,
    or_filters=None,
    order_by=None
):
    records = []
    start = 0

    order_by = order_by or "modified desc"

    while True:
        batch = frappe.get_list(
            CONTACT_DOCTYPE,
            filters=filters or [],
            or_filters=or_filters or [],
            fields=fields,
            order_by=order_by,
            start=start,
            page_length=QUERY_BATCH_SIZE
        )

        records.extend(batch)

        if len(batch) < QUERY_BATCH_SIZE:
            break

        start += QUERY_BATCH_SIZE

    return records


@frappe.whitelist()
def save_contact(contact_name=None, values=None):
    """Create or update a Contact from the custom CRM page."""

    values = frappe.parse_json(values) or {}

    allowed_fields = {
        "full_name",
        "parent_account",
        "title",
        "email",
        "mobile_no",
        "phone",
        "buying_role",
        "is_primary",
        "gender"
    }

    if contact_name:
        doc = frappe.get_doc(CONTACT_DOCTYPE, contact_name)
        doc.check_permission("write")
    else:
        if not frappe.has_permission(CONTACT_DOCTYPE, "create"):
            frappe.throw(
                _("You do not have permission to create Contacts."),
                frappe.PermissionError
            )

        doc = frappe.new_doc(CONTACT_DOCTYPE)

    meta = frappe.get_meta(CONTACT_DOCTYPE)

    for field, value in values.items():
        if field in allowed_fields and meta.has_field(field):
            doc.set(field, value)

    if contact_name:
        doc.save()
    else:
        doc.insert()

    return {
        "success": True,
        "name": doc.name,
        "message": _("Contact saved successfully.")
    }

@frappe.whitelist()
def delete_contacts(names):
    """Securely delete multiple Contacts."""

    names = frappe.parse_json(names) or []

    if not isinstance(names, list) or not names:
        frappe.throw(_("Please select at least one contact."))

    names = list(dict.fromkeys(names))

    if len(names) > 100:
        frappe.throw(_("You can delete a maximum of 100 contacts at a time."))

    if not frappe.has_permission(CONTACT_DOCTYPE, "delete"):
        frappe.throw(
            _("You do not have permission to delete Contacts."),
            frappe.PermissionError
        )

    deleted = []

    for name in names:
        doc = frappe.get_doc(CONTACT_DOCTYPE, name)
        doc.check_permission("delete")
        doc.delete()
        deleted.append(name)

    frappe.db.commit()

    return {
        "success": True,
        "deleted_count": len(deleted),
        "deleted_names": deleted
    }

# =========================================================
# BUILD FILTERS
# =========================================================

def build_contact_filters(
    search=None,
    account=None,
    buying_role=None,
    is_primary=None
):

    meta = get_contact_meta()

    filters = []
    or_filters = []

    if account and meta.has_field("parent_account"):
        filters.append([
            "parent_account", "=", account
        ])

    if buying_role and meta.has_field("buying_role"):
        filters.append([
            "buying_role", "=", buying_role
        ])

    if is_primary in ("0", "1", 0, 1):

        if meta.has_field("is_primary"):
            filters.append([
                "is_primary", "=", cint(is_primary)
            ])

    if search:

        search = str(search).strip()[:140]

        if search:

            search_value = f"%{search}%"

            searchable_fields = [
                "full_name",
                "email",
                "mobile_no",
                "parent_account"
            ]

            for field in searchable_fields:

                if meta.has_field(field):
                    or_filters.append([
                        field, "like", search_value
                    ])

    return filters, or_filters


# =========================================================
# 1. GET CONTACTS
# =========================================================

@frappe.whitelist()
def get_contacts(
    start=0,
    page_length=12,
    search=None,
    account=None,
    buying_role=None,
    is_primary=None,
    sort_by="modified",
    sort_order="desc"
):

    check_contact_permission()

    start = max(cint(start), 0)

    page_length = min(
        max(cint(page_length), 1),
        PAGE_SIZE_MAX
    )

    filters, or_filters = build_contact_filters(
        search=search,
        account=account,
        buying_role=buying_role,
        is_primary=is_primary
    )

    meta = get_contact_meta()

    allowed_sort_fields = {
        "modified",
        "full_name",
        "parent_account",
        "email"
    }

    if sort_by not in allowed_sort_fields:
        sort_by = "modified"

    if sort_by != "modified" and not meta.has_field(sort_by):
        sort_by = "modified"

    if sort_order not in ("asc", "desc"):
        sort_order = "desc"

    
    order_by = f"{sort_by} {sort_order}"


    # Fetch matching names using the same filters.
    matching_records = get_all_records(
        fields=["name"],
        filters=filters,
        or_filters=or_filters,
        order_by=order_by
    )

    total_count = len(matching_records)

    # Fetch only the requested page.
    contacts = frappe.get_list(
        CONTACT_DOCTYPE,
        filters=filters,
        or_filters=or_filters,
        fields=get_available_fields(),
        order_by=order_by,
        start=start,
        page_length=page_length
    )

    has_more = (
        start + len(contacts)
    ) < total_count

    return {
        "data": contacts,
        "total_count": total_count,
        "has_more": has_more,
        "start": start,
        "page_length": page_length
    }


# =========================================================
# 2. GET FILTER OPTIONS
# =========================================================

@frappe.whitelist()
def get_filter_options():

    check_contact_permission()

    meta = get_contact_meta()

    accounts = []

    if (
        frappe.db.exists("DocType", ACCOUNT_DOCTYPE)
        and frappe.has_permission(ACCOUNT_DOCTYPE, "read")
    ):

        account_rows = frappe.get_list(
            ACCOUNT_DOCTYPE,
            fields=["name"],
            order_by="name asc",
            page_length=5000
        )

        accounts = [
            row.name for row in account_rows
        ]

    buying_roles = []

    if meta.has_field("buying_role"):

        field = meta.get_field("buying_role")

        if field.fieldtype == "Select" and field.options:

            buying_roles = [
                option.strip()
                for option in field.options.splitlines()
                if option.strip()
            ]

        else:

            rows = get_all_records(
                fields=["buying_role"],
                order_by="modified desc"
            )

            buying_roles = sorted({
                row.buying_role
                for row in rows
                if row.buying_role
            })

    return {
        "accounts": accounts,
        "buying_roles": buying_roles
    }


# =========================================================
# 3. DASHBOARD STATISTICS
# =========================================================

@frappe.whitelist()
def get_dashboard_stats():

    check_contact_permission()

    meta = get_contact_meta()

    fields = ["name"]

    if meta.has_field("parent_account"):
        fields.append("parent_account")

    if meta.has_field("is_primary"):
        fields.append("is_primary")

    # Permission-aware retrieval.
    contacts = get_all_records(
        fields=fields
    )

    total_contacts = len(contacts)

    primary_contacts = 0
    unique_accounts = set()

    for contact in contacts:

        if (
            meta.has_field("is_primary")
            and cint(contact.get("is_primary"))
        ):
            primary_contacts += 1

        account = contact.get("parent_account")

        if account:
            unique_accounts.add(account)

    return {
        "total_contacts": total_contacts,
        "primary_contacts": primary_contacts,
        "account_count": len(unique_accounts)
    }


# =========================================================
# 4. GET CONTACT DETAILS
# =========================================================

@frappe.whitelist()
def get_contact_details(contact_name):

    check_contact_permission()

    if not contact_name:
        frappe.throw(_("Contact name is required."))

    if not frappe.db.exists(
        CONTACT_DOCTYPE,
        contact_name
    ):
        frappe.throw(_("Contact does not exist."))

    doc = frappe.get_doc(
        CONTACT_DOCTYPE,
        contact_name
    )

    # Enforce individual document permission.
    doc.check_permission("read")

    fields = get_available_fields()

    return {
        field: doc.get(field)
        for field in fields
    }
