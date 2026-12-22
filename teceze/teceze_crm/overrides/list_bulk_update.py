import frappe
from frappe import _
from frappe.utils import cint, escape_html

BULK_FIELDS = {
    "Lead": (
        "lead_owner",
        "custom_lead_stage",
        "custom_lead_potential",
        "custom_region_name",
        "custom_region",
        "source",
        "custom_lead_source_",
        "industry",
        "territory",
        "campaign",
        "custom_lead_type_",
        "custom_lead_qualification",
        "custom_sales_user",
    ),
}

USER_ROLES = ("Sales User", "Sales Manager")
BULK_UPDATE_ROLES = {"marketing Head", "Marketing user"}
MAX_RECORDS = 100


def _user_child_field(df):
    """Find the actual User link in the Table MultiSelect child DocType."""
    meta = frappe.get_meta(df.options)
    links = [
        child.fieldname for child in meta.fields
        if child.fieldtype == "Link" and child.options == "User"
    ]
    if not meta.istable or len(links) != 1:
        frappe.throw(_(
            "{0} must use a child DocType with exactly one Link to User."
        ).format(escape_html(df.label or df.fieldname)))
    return links[0]


def _editable_fields(doctype):
    # if not BULK_UPDATE_ROLES.intersection(frappe.get_roles()):
    #     frappe.throw(_("You are not authorized to perform bulk updates."),
    #                  frappe.PermissionError)

    if doctype not in BULK_FIELDS:
        frappe.throw(_("Bulk update is not configured for this DocType."))

    frappe.has_permission(doctype, "write", throw=True)
    meta = frappe.get_meta(doctype)
    workflow_field = frappe.db.get_value(
        "Workflow",
        {"document_type": doctype, "is_active": 1},
        "workflow_state_field",
    )

    fields = {}
    for name in BULK_FIELDS[doctype]:
        df = meta.get_field(name)
        if not df or name in ("workflow_state", workflow_field):
            continue
        if df.fieldtype not in ("Select", "Link", "Table MultiSelect") or not df.options:
            continue
        if (
            df.read_only or df.hidden or df.get("is_virtual") or df.fetch_from
            or df.set_only_once or df.read_only_depends_on or cint(df.permlevel)
        ):
            continue
        if df.fieldtype == "Table MultiSelect":
            _user_child_field(df)
        fields[name] = df
    return fields


def _select_options(df):
    return [value for value in df.options.splitlines() if value.strip()]


def _sales_users():
    names = sorted(set(frappe.get_all(
        "Has Role",
        filters={
            "parenttype": "User",
            "parentfield": "roles",
            "role": ["in", list(USER_ROLES)],
        },
        pluck="parent",
        limit_page_length=0,
    )))

    users = set()
    for start in range(0, len(names), 500):
        users.update(frappe.get_all(
            "User",
            filters={"name": ["in", names[start:start + 500]], "enabled": 1},
            pluck="name",
            limit_page_length=0,
        ))

    return sorted(users)


@frappe.whitelist()
def get_config(doctype="Lead"):
    fields = _editable_fields(doctype)
    needs_users = any(
        df.fieldtype == "Table MultiSelect"
        or (df.fieldtype == "Link" and df.options == "User")
        for df in fields.values()
    )
    users = _sales_users() if needs_users else []
    result = []

    for name, df in fields.items():
        fieldtype, options = df.fieldtype, df.options

        if fieldtype == "Select":
            options = _select_options(df)
            if not options:
                continue
        elif fieldtype == "Table MultiSelect":
            # The dialog selects IDs; the backend writes the actual child rows.
            fieldtype, options = "MultiSelectList", users
        elif options == "User":
            fieldtype, options = "Select", users
            if not options:
                continue

        result.append({
            "fieldname": name,
            "label": _(df.label or name),
            "fieldtype": fieldtype,
            "options": options,
        })

    return {"fields": result, "max_records": MAX_RECORDS}


def _parse(value):
    return frappe.parse_json(value) if isinstance(value, str) else value


def _validate_updates(fields, updates):
    if not isinstance(updates, dict) or not updates:
        frappe.throw(_("Choose at least one field to update."))
    if set(updates) - set(fields):
        frappe.throw(_("One or more selected fields cannot be updated."))

    allowed_users = None
    cleaned = {}

    for name, value in updates.items():
        df = fields[name]
        label = escape_html(df.label or name)

        if df.fieldtype == "Table MultiSelect":
            if (
                not isinstance(value, list) or not value
                or any(not isinstance(user, str) or not user.strip() for user in value)
            ):
                frappe.throw(_("Select at least one user for {0}.").format(label))

            if allowed_users is None:
                allowed_users = set(_sales_users())

            if not set(value).issubset(allowed_users):
                frappe.throw(_("Select only enabled Sales Users or Sales Managers."))

            cleaned[name] = list(dict.fromkeys(value))
            continue

        if not isinstance(value, str) or not value.strip():
            frappe.throw(_("Choose a value for {0}.").format(label))

        if df.fieldtype == "Select":
            if value not in _select_options(df):
                frappe.throw(_("Invalid option for {0}.").format(label))
        elif df.options == "User":
            if allowed_users is None:
                allowed_users = set(_sales_users())
            if value not in allowed_users:
                frappe.throw(_("Select an enabled Sales User or Sales Manager."))
        else:
            frappe.get_doc(df.options, value).check_permission("read")

        cleaned[name] = value

    return cleaned


def _assigned_users(doc, fieldname, link_field):
    return {row.get(link_field) for row in doc.get(fieldname) or []}


@frappe.whitelist(methods=["POST"])
def update_records(doctype, names, updates):
    fields = _editable_fields(doctype)
    names, updates = _parse(names), _parse(updates)

    if (
        not isinstance(names, list) or not names
        or len(names) > MAX_RECORDS
        or any(not isinstance(name, str) or not name.strip() for name in names)
    ):
        frappe.throw(_("Select between 1 and {0} records.").format(MAX_RECORDS))

    names = sorted(set(names))
    updates = _validate_updates(fields, updates)
    child_links = {
        name: _user_child_field(fields[name])
        for name in updates if fields[name].fieldtype == "Table MultiSelect"
    }
    updated = 0

    for name in names:
        doc = frappe.get_doc(doctype, name, for_update=True)
        doc.check_permission("write")

        changed = False
        expected = {}
        for fieldname, value in updates.items():
            if fieldname in child_links:
                link = child_links[fieldname]
                existing = _assigned_users(doc, fieldname, link)

                # Append only: never remove an existing assignment.
                for user in value:
                    if user not in existing:
                        doc.append(fieldname, {link: user})
                        changed = True
                expected[fieldname] = existing.union(value)
            else:
                if doc.get(fieldname) != value:
                    doc.set(fieldname, value)
                    changed = True
                expected[fieldname] = value

        if not changed:
            continue

        doc.save()

        for fieldname, value in expected.items():
            actual = (
                _assigned_users(doc, fieldname, child_links[fieldname])
                if fieldname in child_links else doc.get(fieldname)
            )
            if actual != value:
                frappe.throw(_(
                    "A validation rule changed a requested value on {0}. "
                    "Review the selected fields."
                ).format(escape_html(name)))

        updated += 1

    return {"updated": updated, "unchanged": len(names) - updated}
