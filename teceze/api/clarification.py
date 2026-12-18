
import frappe
from frappe import _
from frappe.utils import add_to_date, get_datetime, now_datetime, cint


# Configuration

CHILD_DOCTYPE = "Clarification Log"

WAITING = "Waiting"
ANSWERED = "Answered"
SLA_BREACH = "SLA Breach"

MAX_MESSAGE_LENGTH = 10000

CLARIFICATION_CONFIG = {
    "Opportunity": {
        "table_field": "custom_clarifications",
        "raiser_roles": ("Clarification Raiser",),
        "responder_roles": ("Responder",),
        "workflow_states": ("Clarification Needed",),
        "sla_hours": 2,
    },
}
# CLARIFICATION_CONFIG = {
#     "Opportunity": {
#         "table_field": "custom_clarifications",
#         "raiser_roles": ("Clarification Raiser",),
#         "responder_roles": ("Responder",),
#         "workflow_states": ("Clarification Needed",),
#         "sla_hours": 2,
#     },
#     "Quotation": {
#         "table_field": "custom_clarifications",
#         "raiser_roles": ("Presales User",),
#         "responder_roles": ("Sales User",),
#         "workflow_states": ("Clarification Needed",),
#         "sla_hours": 4,
#     },
#     "Contract": {
#         "table_field": "custom_clarifications",
#         "raiser_roles": ("Legal User",),
#         "responder_roles": ("Sales Manager",),
#         "workflow_states": ("Clarification Needed",),
#         "sla_hours": 24,
#     },
#     "Sales Order": {
#         "table_field": "custom_clarifications",
#         "raiser_roles": ("Sales User",),
#         "responder_roles": ("Accounts User",),
#         "workflow_states": ("Clarification Needed",),
#         "sla_hours": 8,
#     },
# }
PROTECTED_FIELDS = (
    "message",
    "is_clarification",
    "parent_clarification",
    "status",
    "owner",
    "creation",
)


# Common Helpers

def get_config(doctype):
    if not isinstance(doctype, str):
        frappe.throw(_("Invalid document type."))

    config = CLARIFICATION_CONFIG.get(doctype)

    if not config:
        frappe.throw(
            _("Clarifications are not enabled for this document type."),
            frappe.PermissionError,
        )

    return config


def require_roles(roles):
    user_roles = set(frappe.get_roles(frappe.session.user))

    if not user_roles.intersection(roles):
        frappe.throw(
            _("You do not have permission to perform this action."),
            frappe.PermissionError,
        )


def validate_message(message):
    if not isinstance(message, str):
        frappe.throw(_("Invalid message."))

    message = message.strip()

    if not message:
        frappe.throw(_("Message is required."))

    if len(message) > MAX_MESSAGE_LENGTH:
        frappe.throw(
            _("Message cannot exceed {0} characters.").format(
                MAX_MESSAGE_LENGTH
            )
        )

    return message


def validate_workflow(doc, config):
    allowed_states = config.get("workflow_states") or ()

    if allowed_states and doc.get("workflow_state") not in allowed_states:
        frappe.throw(
            _("Clarifications are not allowed in the current workflow state.")
        )


def get_document(
    opportunity=None,
    doctype="Opportunity",
    name=None,
    write=False,
):
    config = get_config(doctype)
    name = name or opportunity

    if not isinstance(name, str) or not name.strip():
        frappe.throw(_("Document name is required."))

    doc = frappe.get_doc(doctype, name)
    doc.check_permission("write" if write else "read")

    field = doc.meta.get_field(config["table_field"])

    if not field or field.options != CHILD_DOCTYPE:
        frappe.throw(_("Invalid clarification table configuration."))

    if field.permlevel:
        frappe.throw(_("Unsupported clarification field permission level."))

    if write:
        if doc.docstatus != 0:
            frappe.throw(_("This document cannot be modified."))

        validate_workflow(doc, config)

    return doc, config


def get_rows(doc, config):
    return doc.get(config["table_field"]) or []


def get_clarification(doc, config, clarification_name):
    for row in get_rows(doc, config):
        if row.name == clarification_name and cint(row.is_clarification):
            return row

    frappe.throw(_("Clarification not found."))


def has_response(doc, config, clarification_name):
    return any(
        not cint(row.is_clarification)
        and row.parent_clarification == clarification_name
        for row in get_rows(doc, config)
    )


def validate_unanswered(doc, config, row):
    if row.status == ANSWERED or has_response(doc, config, row.name):
        frappe.throw(_("This clarification has already been answered."))


def save_update(doc):
    doc.flags.clarification_api_update = True

    try:
        doc.save()
    finally:
        doc.flags.clarification_api_update = False


# Direct Modification Protection

def validate_clarifications(doc, method=None):
    config = CLARIFICATION_CONFIG.get(doc.doctype)

    if not config or doc.flags.get("clarification_api_update"):
        return

    old_doc = doc.get_doc_before_save()
    new_rows = get_rows(doc, config)

    if not old_doc:
        if new_rows:
            frappe.throw(
                _("Use the clarification interface to create clarifications.")
            )
        return

    old_rows = get_rows(old_doc, config)

    def snapshot(rows):
        return {
            row.name: tuple(
                row.get(field) for field in PROTECTED_FIELDS
            )
            for row in rows
        }

    if snapshot(old_rows) != snapshot(new_rows):
        frappe.throw(
            _("Use the clarification interface to modify clarifications.")
        )


def validate_opportunity_clarifications(doc, method=None):
    validate_clarifications(doc, method)


# Role Capabilities

@frappe.whitelist(methods=["GET", "POST"])
def get_capabilities(
    opportunity=None,
    doctype="Opportunity",
    name=None,
):
    doc, config = get_document(opportunity, doctype, name)

    roles = set(frappe.get_roles(frappe.session.user))
    allowed_states = config.get("workflow_states") or ()

    active = (
        doc.docstatus == 0
        and (
            not allowed_states
            or doc.get("workflow_state") in allowed_states
        )
        and frappe.has_permission(
            doc.doctype, ptype="write", doc=doc
        )
    )

    return {
        "can_raise": bool(
            active and roles.intersection(config["raiser_roles"])
        ),
        "can_respond": bool(
            active and roles.intersection(config["responder_roles"])
        ),
        "sla_hours": config["sla_hours"],
    }


# Get Clarification Threads

@frappe.whitelist(methods=["GET", "POST"])
def get_threads(
    opportunity=None,
    doctype="Opportunity",
    name=None,
):
    doc, config = get_document(opportunity, doctype, name)
    rows = get_rows(doc, config)

    responses = {
        row.parent_clarification: row
        for row in rows
        if not cint(row.is_clarification)
        and row.parent_clarification
    }

    def serialize(row):
        return {
            "name": row.name,
            "message": row.message,
            "owner": row.owner,
            "creation": row.creation,
        }

    threads = []

    for row in rows:
        if not cint(row.is_clarification):
            continue

        response = responses.get(row.name)

        threads.append({
            **serialize(row),
            "status": row.status or WAITING,
            "response": serialize(response) if response else None,
        })

    return threads


# Raise Clarification

@frappe.whitelist(methods=["POST"])
def create_clarification(
    opportunity=None,
    message=None,
    doctype="Opportunity",
    name=None,
):
    config = get_config(doctype)
    require_roles(config["raiser_roles"])

    message = validate_message(message)

    doc, config = get_document(
        opportunity, doctype, name, write=True
    )

    row = doc.append(config["table_field"], {
        "message": message,
        "is_clarification": 1,
        "status": WAITING,
    })

    save_update(doc)

    return {
        "name": row.name,
        "status": WAITING,
    }


# Edit Clarification

@frappe.whitelist(methods=["POST"])
def update_clarification(
    opportunity=None,
    clarification_name=None,
    message=None,
    doctype="Opportunity",
    name=None,
):
    config = get_config(doctype)
    require_roles(config["raiser_roles"])

    message = validate_message(message)

    doc, config = get_document(
        opportunity, doctype, name, write=True
    )

    row = get_clarification(doc, config, clarification_name)

    if row.owner != frappe.session.user:
        frappe.throw(
            _("You can edit only your own clarifications."),
            frappe.PermissionError,
        )

    validate_unanswered(doc, config, row)

    row.message = message

    save_update(doc)

    return {
        "name": row.name,
        "status": row.status,
    }


# Submit Response

@frappe.whitelist(methods=["POST"])
def submit_response(
    opportunity=None,
    clarification_name=None,
    message=None,
    doctype="Opportunity",
    name=None,
):
    config = get_config(doctype)
    require_roles(config["responder_roles"])

    message = validate_message(message)

    doc, config = get_document(
        opportunity, doctype, name, write=True
    )

    clarification = get_clarification(
        doc, config, clarification_name
    )

    if clarification.owner == frappe.session.user:
        frappe.throw(
            _("You cannot respond to your own clarification."),
            frappe.PermissionError,
        )

    validate_unanswered(doc, config, clarification)

    response = doc.append(config["table_field"], {
        "message": message,
        "is_clarification": 0,
        "parent_clarification": clarification.name,
    })

    clarification.status = ANSWERED

    save_update(doc)

    return {
        "name": response.name,
        "status": ANSWERED,
    }


# SLA Scheduler

def update_sla_statuses():
    for doctype, config in CLARIFICATION_CONFIG.items():
        cutoff = add_to_date(
            now_datetime(),
            hours=-config["sla_hours"],
        )

        overdue = frappe.get_all(
            CHILD_DOCTYPE,
            filters={
                "parenttype": doctype,
                "parentfield": config["table_field"],
                "is_clarification": 1,
                "status": WAITING,
                "creation": ["<", cutoff],
            },
            fields=["name", "parent"],
            order_by="creation asc",
            limit_page_length=500,
        )

        for row in overdue:
            try:
                mark_sla_breach(row, doctype, config, cutoff)

            except Exception:
                frappe.log_error(
                    title="Clarification SLA Update Failed",
                    message=frappe.get_traceback(),
                )


def mark_sla_breach(row, doctype, config, cutoff):
    clarification = frappe.db.get_value(
        CHILD_DOCTYPE,
        {
            "name": row.name,
            "parent": row.parent,
            "parenttype": doctype,
            "parentfield": config["table_field"],
        },
        ["status", "creation"],
        as_dict=True,
    )

    if not clarification:
        return

    if clarification.status != WAITING:
        return

    if get_datetime(clarification.creation) >= get_datetime(cutoff):
        return

    if frappe.db.exists(CHILD_DOCTYPE, {
        "parent": row.parent,
        "parenttype": doctype,
        "parentfield": config["table_field"],
        "parent_clarification": row.name,
        "is_clarification": 0,
    }):
        return

    frappe.db.sql(
        """
        UPDATE `tabClarification Log`
        SET status = %(breach)s
        WHERE name = %(name)s
          AND parent = %(parent)s
          AND parenttype = %(doctype)s
          AND parentfield = %(parentfield)s
          AND is_clarification = 1
          AND status = %(waiting)s
        """,
        {
            "name": row.name,
            "parent": row.parent,
            "doctype": doctype,
            "parentfield": config["table_field"],
            "waiting": WAITING,
            "breach": SLA_BREACH,
        },
    )
