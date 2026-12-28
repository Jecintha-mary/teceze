
import math
import re

import frappe
import requests

from frappe import _
from frappe.utils import flt, escape_html, getdate, nowdate

from erpnext.crm.doctype.opportunity.opportunity import Opportunity
from erpnext import get_company_currency

CLOSED_STATUSES = ("Converted", "Lost", "Closed")
CLOSED_WORKFLOW_STATES = ("Won", "Lost", "Not Feasible")

PRESALES_STATE = "Presales Assessment"
PRESALES_MANAGER_ROLE = "Presales Manager"

FRANKFURTER_API_URL = "https://api.frankfurter.dev/v2/rate"

EXCHANGE_RATE_CACHE_TTL = 86400
EXCHANGE_RATE_FALLBACK_TTL = 259200
EXCHANGE_RATE_MAX_AGE_DAYS = 7
EXCHANGE_RATE_TIMEOUT = (3, 5)

BATCH_SIZE = 200
MAX_DASHBOARD_RECORDS = 10000
MAX_DEPARTMENT_LENGTH = 140

STAGE_MAP = {
    "Draft": "Qualified",
    "Clarification Needed": "Discovery",
    "Presales Assessment": "Solutioning",
    "Preparing Quotation": "Solutioning",
    "Quotation Submitted": "Proposal Submitted",
    "Sent Revision Request": "Proposal Submitted",
    "Revision": "Proposal Submitted",
    "Negotiation": "Evaluation / Negotiation",
    "Waiting for Purchase Order": "Verbal Commit",
    "Won": "Won",
    "Lost": "Lost",
    "Not Feasible": "Lost",
}


def normalize_currency(currency):

    if not isinstance(currency, str):
        frappe.throw(_("Invalid currency."))

    currency = currency.strip().upper()

    if not re.fullmatch(r"[A-Z]{3}", currency):
        frappe.throw(_("Invalid currency code."))

    return currency


def is_valid_exchange_rate(rate):

    try:
        rate = float(rate)
        return math.isfinite(rate) and rate > 0

    except (TypeError, ValueError, OverflowError):
        return False


def is_valid_rate_data(data, from_currency, to_currency):

    if not isinstance(data, dict):
        return False

    if data.get("base") != from_currency:
        return False

    if data.get("quote") != to_currency:
        return False

    if not is_valid_exchange_rate(data.get("rate")):
        return False

    if not data.get("date"):
        return False

    try:
        rate_date = getdate(data["date"])
        current_date = getdate(nowdate())

        age = (current_date - rate_date).days

        return 0 <= age <= EXCHANGE_RATE_MAX_AGE_DAYS

    except (TypeError, ValueError, OverflowError):
        return False


def fetch_frankfurter_rate(from_currency, to_currency):

    from_currency = normalize_currency(from_currency)
    to_currency = normalize_currency(to_currency)

    url = (
        f"{FRANKFURTER_API_URL}/"
        f"{from_currency}/{to_currency}"
    )

    response = requests.get(
        url,
        params={"date": nowdate()},
        timeout=EXCHANGE_RATE_TIMEOUT,
        allow_redirects=False,
        headers={"Accept": "application/json"},
    )

    if response.status_code != 200:
        raise ValueError("Exchange rate provider request failed.")

    data = response.json()

    if not is_valid_rate_data(
        data,
        from_currency,
        to_currency,
    ):
        raise ValueError(
            "Invalid or outdated exchange rate response."
        )

    return {
        "base": from_currency,
        "quote": to_currency,
        "rate": float(data["rate"]),
        "date": data["date"],
    }


def get_currency_exchange_rate(from_currency, to_currency):
    """Return a validated exchange rate using Frankfurter and Redis."""

    from_currency = normalize_currency(from_currency)
    to_currency = normalize_currency(to_currency)

    if from_currency == to_currency:
        return 1.0

    cache = frappe.cache()

    cache_key = (
        f"teceze:frankfurter:rate:"
        f"{from_currency}:{to_currency}"
    )

    fallback_key = f"{cache_key}:fallback"

    cached_data = cache.get_value(cache_key)

    if is_valid_rate_data(
        cached_data,
        from_currency,
        to_currency,
    ):
        return float(cached_data["rate"])

    try:

        rate_data = fetch_frankfurter_rate(
            from_currency,
            to_currency,
        )

    except (requests.RequestException, ValueError):

        fallback_data = cache.get_value(fallback_key)

        if is_valid_rate_data(
            fallback_data,
            from_currency,
            to_currency,
        ):

            frappe.logger("currency_exchange").warning(
                "Using fallback exchange rate for %s/%s",
                from_currency,
                to_currency,
            )

            return float(fallback_data["rate"])

        frappe.throw(
            _(
                "Exchange rate unavailable for {0} to {1}. "
                "Please try again later."
            ).format(
                from_currency,
                to_currency,
            )
        )

    cache.set_value(
        cache_key,
        rate_data,
        expires_in_sec=EXCHANGE_RATE_CACHE_TTL,
    )

    cache.set_value(
        fallback_key,
        rate_data,
        expires_in_sec=EXCHANGE_RATE_FALLBACK_TTL,
    )

    return float(rate_data["rate"])


class CustomOpportunity(Opportunity):

    def validate(self):

        self.set_currency_conversion_rate()
        self.set_opportunity_stage()

        super().validate()

    def after_insert(self):

        super().after_insert()

        self.create_account_from_lead()

    def set_currency_conversion_rate(self):

        if not self.company:
            frappe.throw(_("Company is required."))

        company_currency = get_company_currency(
            self.company
        )

        if not company_currency:
            frappe.throw(
                _("Company currency is not configured.")
            )

        if not self.currency:
            self.currency = company_currency

        self.conversion_rate = get_currency_exchange_rate(
            self.currency,
            company_currency,
        )

    def create_account_from_lead(self):

        if self.opportunity_from != "Lead":
            return

        if not self.party_name:
            return

        lead = frappe.get_doc(
            "Lead",
            self.party_name,
        )

        lead.check_permission("read")

        if not hasattr(lead, "create_account"):
            frappe.throw(
                _("Custom Lead controller is not configured.")
            )

        return lead.create_account()

    def set_opportunity_stage(self):

        stage_name = STAGE_MAP.get(
            self.get("workflow_state")
        )

        if not stage_name:
            return

        stage = frappe.db.get_value(
            "Stages",
            {
                "stage_name": stage_name,
                "parent1": "Opportunity",
            },
            ["name", "completion"],
            as_dict=True,
        )

        if not stage:
            frappe.throw(
                _("Stage not found: {0}").format(
                    stage_name
                )
            )

        probability = flt(stage.completion)

        if not math.isfinite(probability) or not 0 <= probability <= 100:
            frappe.throw(
                _("Invalid completion percentage for stage {0}.").format(
                    stage_name
                )
            )

        self.custom_stages = stage.name
        self.probability = probability


def validate_opportunity_permission(permission_type="read"):

    if not frappe.has_permission(
        "Opportunity",
        ptype=permission_type,
    ):
        frappe.throw(
            _("You do not have the required Opportunity permission."),
            frappe.PermissionError,
        )


def validate_department(department):

    if not isinstance(department, str):
        frappe.throw(
            _("Invalid department."),
            frappe.ValidationError,
        )

    department = department.strip()

    if not department:
        frappe.throw(
            _("Department is required.")
        )

    if len(department) > MAX_DEPARTMENT_LENGTH:
        frappe.throw(
            _("Invalid department length.")
        )

    department_doc = frappe.get_doc(
        "Department",
        department,
    )

    department_doc.check_permission("read")

    return department


def get_department_employee_users(
    department,
    user_ids=None,
    enforce_permissions=True,
):

    if user_ids is not None and not user_ids:
        return []

    filters = {
        "department": department,
        "status": "Active",
        "user_id": ["is", "set"],
    }

    if user_ids is not None:
        filters["user_id"] = ["in", user_ids]

    fetch = (
        frappe.get_list
        if enforce_permissions
        else frappe.get_all
    )

    employees = fetch(
        "Employee",
        filters=filters,
        fields=["user_id"],
        order_by="name asc",
        limit_page_length=5000,
    )

    employee_user_ids = sorted({
        employee.user_id
        for employee in employees
        if employee.user_id
    })

    if not employee_user_ids:
        return []

    return fetch(
        "User",
        filters={
            "name": ["in", employee_user_ids],
            "enabled": 1,
            "user_type": "System User",
        },
        fields=["name", "full_name"],
        order_by="full_name asc, name asc",
        limit_page_length=5000,
    )


@frappe.whitelist()
def get_department_presales_users(department):

    validate_opportunity_permission("read")

    department = validate_department(department)

    return get_department_employee_users(
        department=department,
        enforce_permissions=True,
    )


def get_dashboard_rows():

    validate_opportunity_permission("read")

    start = 0
    processed = 0

    while True:

        rows = frappe.get_list(
            "Opportunity",
            fields=[
                "name",
                "workflow_state",
                "status",
                "opportunity_amount",
                "base_opportunity_amount",
                "conversion_rate",
            ],
            order_by="name asc",
            limit_start=start,
            limit_page_length=BATCH_SIZE,
        )

        if not rows:
            break

        processed += len(rows)

        if processed > MAX_DASHBOARD_RECORDS:
            frappe.throw(
                _("Dashboard record limit exceeded.")
            )

        for row in rows:
            yield row

        if len(rows) < BATCH_SIZE:
            break

        start += BATCH_SIZE


def get_opportunity_value(row):

    base_amount = row.get(
        "base_opportunity_amount"
    )

    if base_amount is not None:
        return flt(base_amount)

    amount = row.get("opportunity_amount")
    conversion_rate = row.get("conversion_rate")

    if amount is None or conversion_rate is None:
        return 0.0

    if not is_valid_exchange_rate(conversion_rate):
        return 0.0

    return flt(amount) * flt(conversion_rate)


def is_open_opportunity(row):

    return (
        row.get("status") not in CLOSED_STATUSES
        and row.get("workflow_state")
        not in CLOSED_WORKFLOW_STATES
    )


@frappe.whitelist()
def get_opportunity_dashboard():

    states = {}

    total = 0
    total_value = 0.0
    pipeline_value = 0.0
    open_count = 0

    for row in get_dashboard_rows():

        state = (
            row.get("workflow_state")
            or row.get("status")
            or "Unknown"
        )

        value = get_opportunity_value(row)

        state_data = states.setdefault(
            state,
            {
                "count": 0,
                "value": 0.0,
            },
        )

        state_data["count"] += 1
        state_data["value"] += value

        total += 1
        total_value += value

        if is_open_opportunity(row):

            pipeline_value += value
            open_count += 1

    return {
        "total": total,
        "total_value": total_value,
        "pipeline_value": pipeline_value,
        "open_count": open_count,
        "states": states,
    }


def has_entered_presales_assessment(doc):

    if doc.get("workflow_state") != PRESALES_STATE:
        return False

    previous_doc = doc.get_doc_before_save()

    if not previous_doc:
        return bool(doc.flags.in_insert)

    return (
        previous_doc.get("workflow_state")
        != PRESALES_STATE
    )


def get_presales_manager_users(department):

    role_users = frappe.get_all(
        "Has Role",
        filters={
            "role": PRESALES_MANAGER_ROLE,
            "parenttype": "User",
            "parentfield": "roles",
        },
        pluck="parent",
    )

    if not role_users:
        return []

    return get_department_employee_users(
        department=department,
        user_ids=list(set(role_users)),
        enforce_permissions=False,
    )


def get_presales_recipients(doc, department):

    users = get_presales_manager_users(
        department
    )

    recipients = set()

    for user in users:

        if user.name in ("Guest", "Administrator"):
            continue

        if not frappe.has_permission(
            "Opportunity",
            ptype="read",
            doc=doc,
            user=user.name,
        ):
            continue

        recipients.add(user.name)

    return sorted(recipients)


def get_presales_notification_message(doc):

    opportunity_name = escape_html(
        doc.name or ""
    )

    owner = doc.get("opportunity_owner")

    owner_name = (
        frappe.db.get_value(
            "User",
            owner,
            "full_name",
        )
        if owner
        else ""
    )

    owner_name = escape_html(
        owner_name or owner or ""
    )

    return f"""
    <div style="
        font-family: Arial, Helvetica, sans-serif;
        background-color: #f5f7fa;
        padding: 30px 15px;
    ">
        <div style="
            max-width: 650px;
            margin: 0 auto;
            background-color: #ffffff;
            border: 1px solid #e2e8f0;
            border-radius: 8px;
            overflow: hidden;
        ">
            <div style="
                background-color: #12344d;
                padding: 20px 25px;
            ">
                <h2 style="
                    margin: 0;
                    color: #ffffff;
                    font-size: 20px;
                ">
                    New Opportunity – Presales Assessment
                </h2>
            </div>

            <div style="
                padding: 25px;
                color: #334155;
                font-size: 14px;
                line-height: 1.6;
            ">
                <p>Dear Presales Team,</p>

                <p>
                    A new opportunity has been submitted
                    by the Sales team and is ready for
                    Presales Assessment.
                </p>

                <div style="
                    background-color: #eef6f8;
                    border-left: 4px solid #168aad;
                    padding: 10px 14px;
                ">
                    <strong>Opportunity Details</strong>
                </div>

                <table style="
                    width: 100%;
                    border-collapse: collapse;
                    font-size: 14px;
                ">
                    <tr>
                        <td style="
                            padding: 10px;
                            background: #f8fafc;
                        ">
                            <strong>Opportunity ID</strong>
                        </td>

                        <td style="padding: 10px;">
                            {opportunity_name}
                        </td>
                    </tr>
                </table>

                <p>
                    Please review the opportunity details
                    and proceed with the necessary
                     assessment.
                </p>

                <p>
                    Regards,<br>
                    <strong>{owner_name}</strong>
                </p>
            </div>

            <div style="
                background: #f8fafc;
                padding: 12px 25px;
                text-align: center;
                font-size: 11px;
                color: #94a3b8;
            ">
                Automated notification from TECEZE Portal.
                Please do not reply to this email.
            </div>
        </div>
    </div>
    """


def send_presales_assessment_notification(
    doc,
    method=None,
):

    if doc.doctype != "Opportunity":
        return

    if not has_entered_presales_assessment(doc):
        return

    if doc.flags.get("presales_notification_queued"):
        return

    service_vertical = doc.get(
        "custom_service_vertical"
    )

    if not service_vertical:
        return

    department = frappe.db.get_value(
        "Service Vertical",
        service_vertical,
        "department",
    )

    if not department:
        return

    recipients = get_presales_recipients(
        doc,
        department,
    )

    if not recipients:
        return

    subject = (
        f"New Opportunity – Presales Assessment – {doc.name}"
    )

    message = get_presales_notification_message(doc)

    frappe.sendmail(
        recipients=recipients,
        subject=subject,
        message=message,
        reference_doctype=doc.doctype,
        reference_name=doc.name,
        delayed=True,
    )

    doc.flags.presales_notification_queued = True
@frappe.whitelist()
def get_opportunity_exchange_rate(
    currency, company, target_currency=None
):
    validate_opportunity_permission("read")

    company_doc = frappe.get_doc("Company", company)
    company_doc.check_permission("read")

    if target_currency not in (None, "", "USD"):
        frappe.throw(_("Unsupported target currency."))

    return get_currency_exchange_rate(
        currency,
        target_currency or company_doc.default_currency
    )
# Company Currency

def get_company_currency(company):
    return frappe.get_cached_value(
        "Company",
        company,
        "default_currency"
    )
def set_currency_conversion_rate(self):

    if not self.company:
        frappe.throw(_("Company is required."))

    company_currency = get_company_currency(self.company)

    if not company_currency:
        frappe.throw(_("Company currency is not configured."))

    if not self.currency:
        self.currency = company_currency

    rate = get_currency_exchange_rate(
        self.currency,
        company_currency,
    )

    self.conversion_rate = rate
    self.custom_exchange_rates = rate



    from frappe.model.mapper import get_mapped_doc
from erpnext.setup.utils import (
    get_exchange_rate as get_erpnext_exchange_rate
)


def get_quotation_exchange_rate(quotation):

    currency = quotation.currency

    company_currency = frappe.get_cached_value(
        "Company",
        quotation.company,
        "default_currency"
    )

    if not currency or not company_currency:
        frappe.throw(_("Currency or Company Currency is missing."))

    if currency == company_currency:
        return 1.0

    transaction_date = getdate(
        quotation.transaction_date or nowdate()
    )

    previous_mute = frappe.flags.get("mute_messages")

    try:
        frappe.flags.mute_messages = True

        rate = get_erpnext_exchange_rate(
            currency,
            company_currency,
            transaction_date,
            args="for_selling"
        )
    finally:
        frappe.flags.mute_messages = previous_mute

    if not is_valid_exchange_rate(rate):

        # Our existing Frankfurter helper provides current rates.
        if transaction_date != getdate(nowdate()):
            frappe.throw(_(
                "Exchange rate unavailable for the quotation date. "
                "Please configure a dated Currency Exchange record."
            ))

        rate = get_currency_exchange_rate(
            currency,
            company_currency
        )

    if not is_valid_exchange_rate(rate):
        frappe.throw(_(
            "Exchange rate unavailable for {0} to {1}."
        ).format(currency, company_currency))

    return float(rate)
from frappe.model.mapper import get_mapped_doc

@frappe.whitelist()
def make_quotation_with_exchange_rate(
    source_name,
    target_doc=None
    
):

    def set_missing_values(source, target):
        from erpnext.controllers.accounts_controller import (
            get_default_taxes_and_charges
        )

        quotation = frappe.get_doc(target)

        quotation.conversion_rate = get_quotation_exchange_rate(quotation)

        taxes = get_default_taxes_and_charges(
            "Sales Taxes and Charges Template",
            company=quotation.company
        )

        if taxes.get("taxes"):
            quotation.update(taxes)

        quotation.run_method("set_missing_values")

        for item in quotation.items:
            if not item.item_name and item.custom_descriptions:
                item.item_name = item.custom_descriptions

        quotation.run_method("calculate_taxes_and_totals")

        if not source.get("items", []):
            quotation.opportunity = source.name

    return get_mapped_doc(
        "Opportunity",
        source_name,
        {
            "Opportunity": {
                "doctype": "Quotation",
                "field_map": {
                    "opportunity_from": "quotation_to",
                    "name": "enq_no"
                }
            },
            "Opportunity Item": {
                "doctype": "Quotation Item",
                "field_map": {
                    "parent": "prevdoc_docname",
                    "parenttype": "prevdoc_doctype",
                    "uom": "stock_uom"
                },
                "add_if_empty": True
            }
        },
        target_doc,
        set_missing_values
    )