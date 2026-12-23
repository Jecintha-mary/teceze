import calendar
import re
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

import frappe
from frappe.utils import add_days, getdate, nowdate

from teceze.teceze.overrides.opportunity import get_currency_exchange_rate

REPORTING_CURRENCY = "USD"
EMPLOYEE_ROLES = ("Sales User", "Sales Manager", "Presales User", "Presales Manager")
LEAD_BATCH_SIZE = 1000


ACTIVITY_TYPES = (
    "Call",
    "Email",
    "Message",
    "Meeting",
    "Visit",
    "Proposal",
    "Lead Generation",
)


# DATE RANGE

def _date_window(period):
    today = getdate(nowdate())

    if period == "daily":
        return today, today
    if period == "weekly":
        return add_days(today, -6), today
    if period == "monthly":
        return today.replace(day=1), today
    if period == "quarterly":
        first_month = ((today.month - 1) // 3) * 3 + 1
        return date(today.year, first_month, 1), today

    frappe.throw("Invalid period")


def _decimal(value):
    try:
        amount = Decimal(str(value))
        if amount.is_finite():
            return amount
    except (InvalidOperation, TypeError, ValueError):
        pass
    frappe.throw("Invalid monetary amount in the sales pipeline.")


def _to_usd(amount, currency, rates):
    """Convert source currency to USD; reuse each rate throughout the request."""
    if amount is None or amount == "":
        return None

    amount = _decimal(amount)
    if not amount:
        return Decimal(0)

    currency = (currency or "").strip().upper()
    if not re.fullmatch(r"[A-Z]{3}", currency):
        frappe.throw("A monetary record is missing a valid currency.")

    if currency not in rates:
        if currency == REPORTING_CURRENCY:
            rates[currency] = Decimal(1)
        else:
            rate = _decimal(get_currency_exchange_rate(currency, REPORTING_CURRENCY))
            if rate <= 0:
                frappe.throw(f"Exchange rate unavailable for {currency} to USD.")
            rates[currency] = rate

    return amount * rates[currency]


def _money(value):
    if value is None:
        return None
    return float(_decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _status_breakdown(records, amount_field, rates):
    """Summarise counts and USD values from all records in the chosen scope."""
    groups = {}
    converted = {}
    total = Decimal(0)

    for row in records:
        status = row.get("status") or "Unspecified"
        group = groups.setdefault(status, {
            "count": 0, "amount": Decimal(0), "missing": 0,
        })
        group["count"] += 1

        amount = _to_usd(row.get(amount_field), row.get("currency"), rates)
        converted[row.name] = amount
        if amount is None:
            group["missing"] += 1
        else:
            group["amount"] += amount
            total += amount

    breakdown = [
        {
            "name": status,
            "value": group["count"],
            "amount_usd": _money(group["amount"])
                if group["missing"] < group["count"] else None,
            "missing_amounts": group["missing"],
        }
        for status, group in sorted(
            groups.items(), key=lambda item: (-item[1]["count"], item[0])
        )
    ]

    return breakdown, total, converted


def _has_field(doctype, fieldname):
    return frappe.get_meta(doctype).has_field(fieldname)


# EMPLOYEE LIST

def _can_view_employee_performance():
    user = frappe.session.user
    return user == "Administrator" or "System Manager" in frappe.get_roles(user)


def _get_employees(user=None):
    """Only active employees linked to enabled users with ANY eligible role."""
    role_filters = {
        "parenttype": "User",
        "parentfield": "roles",
        "role": ["in", list(EMPLOYEE_ROLES)],
    }
    if user:
        role_filters["parent"] = user

    user_ids = sorted(set(frappe.get_all(
        "Has Role", filters=role_filters, pluck="parent", limit_page_length=0
    )))
    if not user_ids:
        return []

    user_ids = frappe.get_all(
        "User", filters={"name": ["in", user_ids], "enabled": 1},
        pluck="name", limit_page_length=0
    )
    if not user_ids:
        return []

    return frappe.get_all(
        "Employee",
        filters={"status": "Active", "user_id": ["in", user_ids]},
        fields=["name", "employee_name", "user_id", "department"],
        order_by="employee_name asc, name asc",
        limit_page_length=0,
    )


def _resolve_employee_scope(employee):
    can_view_all = _can_view_employee_performance()
    employees = _get_employees(None if can_view_all else frappe.session.user)

    if can_view_all and (not employee or employee == "all"):
        return employees, None, can_view_all

    if not can_view_all and employee == "all":
        frappe.throw("Only System Managers can select All Employees.", frappe.PermissionError)

    if not employees:
        frappe.throw(
            "No eligible active Employee linked to an enabled Sales or Presales user.",
            frappe.PermissionError
        )

    if not employee:
        selected = employees[0]
    else:
        selected = next((row for row in employees if row.name == employee), None)
        if not selected:
            frappe.throw(
                "You are not permitted to view this Employee, or the Employee is not eligible.",
                frappe.PermissionError
            )

    return [selected], selected, can_view_all


def _get_leads(user_ids):
    if not user_ids:
        return []

    # Preserve existing Lead attribution by document creator (owner).
    return frappe.get_all(
        "Lead",
        filters={"owner": ["in", user_ids]},
        fields=["name", "owner", "lead_owner", "creation", "status"],
        order_by="creation desc",
        limit_page_length=0,
    )


# LEAD ACTIVITIES

def _get_lead_activities(lead_names):
    activities = []
    for offset in range(0, len(lead_names), LEAD_BATCH_SIZE):
        activities.extend(frappe.get_all(
            "Lead Activity",
            filters={
                "parent": ["in", lead_names[offset:offset + LEAD_BATCH_SIZE]],
                "parenttype": "Lead",
                "parentfield": "custom_activity_table",
            },
            fields=[
                "name", "parent", "activity_type", "activity_date",
                "follow_up_date", "is_followup", "is_follow_completed",
            ],
            order_by="activity_date asc",
            limit_page_length=0,
        ))
    return activities


# OPPORTUNITIES

def _get_opportunities(user_ids, start, end):
    if not user_ids:
        return []

    owner_field = (
        "opportunity_owner" if _has_field("Opportunity", "opportunity_owner") else "owner"
    )
    filters = {
        "creation": ["between", [str(start), str(end)]],
        owner_field: ["in", user_ids],
    }

    fields = ["name", "owner", "creation"]
    for field in (
        "status",
        "opportunity_amount",
        "currency",
        "workflow_state",
        "opportunity_owner",
    ):
        if _has_field("Opportunity", field):
            fields.append(field)

    return frappe.get_all(
        "Opportunity",
        filters=filters,
        fields=list(dict.fromkeys(fields)),
        order_by="creation desc",
        limit_page_length=0,
    )


# QUOTATIONS

def _get_quotations(employee_ids, user_ids, start, end):
    if not employee_ids or not user_ids:
        return []

    filters = {"creation": ["between", [str(start), str(end)]]}
    if _has_field("Quotation", "custom_sales_person"):
        filters["custom_sales_person"] = ["in", employee_ids]
    elif _has_field("Quotation", "sales_person"):
        filters["sales_person"] = ["in", employee_ids]
    else:
        filters["owner"] = ["in", user_ids]

    fields = ["name", "owner", "creation"]
    for field in (
        "status",
        "grand_total",
        "currency",
        "party_name",
        "customer_name",
        "custom_sales_person",
        "sales_person",
    ):
        if _has_field("Quotation", field):
            fields.append(field)

    return frappe.get_all(
        "Quotation",
        filters=filters,
        fields=list(dict.fromkeys(fields)),
        order_by="creation desc",
        limit_page_length=0,
    )


# SALES TARGET ASSIGNMENT

def _normalise_target_type(value):
    value = (value or "").strip().lower()

    mapping = {
        "call": "Call",
        "calls": "Call",
        "email": "Email",
        "emails": "Email",
        "message": "Message",
        "messages": "Message",
        "meeting": "Meeting",
        "meetings": "Meeting",
        "visit": "Visit",
        "visits": "Visit",
        "proposal": "Proposal",
        "proposals": "Proposal",
        "lead generation": "Lead Generation",
        "sales amount": "Sales Amount",
    }

    return mapping.get(value, value.title())


def _target_daily_value(target_value, period_type, day):
    period_type = (period_type or "").strip().lower()
    target_value = float(target_value or 0)

    if period_type == "daily":
        return target_value

    if period_type == "monthly":
        days = calendar.monthrange(day.year, day.month)[1]
        return target_value / days

    if period_type == "quarterly":
        first_month = ((day.month - 1) // 3) * 3 + 1
        quarter_start = date(day.year, first_month, 1)
        last_month = first_month + 2
        quarter_end = date(
            day.year,
            last_month,
            calendar.monthrange(day.year, last_month)[1],
        )
        days = (quarter_end - quarter_start).days + 1
        return target_value / days

    if period_type in ("half-yearly", "half yearly"):
        first_month = 1 if day.month <= 6 else 7
        half_start = date(day.year, first_month, 1)
        last_month = first_month + 5
        half_end = date(
            day.year,
            last_month,
            calendar.monthrange(day.year, last_month)[1],
        )
        days = (half_end - half_start).days + 1
        return target_value / days

    if period_type == "yearly":
        days = 366 if calendar.isleap(day.year) else 365
        return target_value / days

    return 0


def _get_targets(employee_ids, start, end, rates):
    if not employee_ids:
        return {}

    filters = {
        "start_date": ["<=", end],
        "to_date": [">=", start],
        "sales_person": ["in", employee_ids],
    }

    assignments = frappe.get_all(
        "Sales Target Assignment",
        filters=filters,
        fields=[
            "name",
            "sales_person",
            "start_date",
            "to_date",
        ],
        limit_page_length=0,
    )

    if not assignments:
        return {}

    assignment_map = {row.name: row for row in assignments}

    details = frappe.get_all(
        "Sales Target Assignment Detail",
        filters={
            "parent": ["in", list(assignment_map.keys())],
            "parenttype": "Sales Target Assignment",
            "parentfield": "target_details",
        },
        fields=[
            "parent",
            "target_type",
            "period_type",
            "target_value",
            "currency",
        ],
        limit_page_length=0,
    )

    targets = defaultdict(float)

    for detail in details:
        assignment = assignment_map.get(detail.parent)
        if not assignment:
            continue

        active_start = max(getdate(assignment.start_date), start)
        active_end = min(getdate(assignment.to_date), end)

        if active_start > active_end:
            continue

        target_type = _normalise_target_type(detail.target_type)
        target_value = detail.target_value
        if target_type == "Sales Amount":
            # Use the row currency. Blank currency defaults to USD as configured.
            target_value = _to_usd(
                target_value, detail.get("currency") or REPORTING_CURRENCY, rates
            )
        day = active_start
        while day <= active_end:
            targets[(assignment.sales_person, target_type)] += (
                _target_daily_value(
                    target_value,
                    detail.period_type,
                    day,
                )
            )
            day += timedelta(days=1)

    return dict(targets)


# EMPLOYEE DROPDOWN API

@frappe.whitelist()
def get_lead_dashboard_employees():
    user = None if _can_view_employee_performance() else frappe.session.user
    return [
        {
            "name": row.name,
            "employee_name": row.employee_name or row.name,
            "department": row.get("department"),
            "user_id": row.get("user_id"),
        }
        for row in _get_employees(user)
    ]


@frappe.whitelist()
def get_lead_dashboard_data(period="daily", employee=None):
    if period not in ("daily", "weekly", "monthly", "quarterly"):
        frappe.throw("Invalid period")

    start, end = _date_window(period)
    rates = {REPORTING_CURRENCY: Decimal(1)}

    employees, selected_employee, can_view_employee_performance = (
        _resolve_employee_scope(employee)
    )
    employee_ids = [row.name for row in employees]
    user_ids = sorted({row.user_id for row in employees})
    selected_employee_id = selected_employee.name if selected_employee else None

    leads = _get_leads(user_ids)

    lead_names = [row.name for row in leads]

    # 2. Activities: only child rows belonging to those Leads.
    activities = _get_lead_activities(lead_names)

    activity_counts = defaultdict(int)
    daily_counts = defaultdict(int)
    followups_due = 0

    for activity in activities:
        # Follow-ups are counted by their due date.
        if activity.is_followup and activity.follow_up_date:
            due_date = getdate(activity.follow_up_date)
            if (
                start <= due_date <= end
                and not activity.is_follow_completed
            ):
                followups_due += 1

        if not activity.activity_date:
            continue

        activity_date = getdate(activity.activity_date)
        if not (start <= activity_date <= end):
            continue

        activity_type = activity.activity_type or "Other"
        activity_counts[activity_type] += 1
        daily_counts[activity_date.isoformat()] += 1

    # 3. Lead Generation actual: Leads created during the period.
    # 3. Lead Generation actual: Count only leads created
    lead_generation_actual = sum(
        1
        for lead in leads
        if lead.creation
        and start <= getdate(lead.creation) <= end
    )

    # 4. Targets: Sales Target Assignment.sales_person -> Employee.name.
    target_map = _get_targets(
        employee_ids=employee_ids,
        start=start,
        end=end,
        rates=rates,
    )

    combined_targets = defaultdict(float)
    employee_targets = defaultdict(dict)
    for (employee_id, target_type), value in target_map.items():
        combined_targets[target_type] += value
        employee_targets[employee_id][target_type] = value

    activity_summary = []

    for activity_type in ACTIVITY_TYPES:
        if activity_type == "Lead Generation":
            actual = lead_generation_actual
        else:
            actual = activity_counts.get(activity_type, 0)

        target = combined_targets.get(activity_type, 0)

        activity_summary.append({
            "activity_type": activity_type,
            "actual": actual,
            "target": round(target, 2),
            "achievement": (
                round(actual / target * 100, 1)
                if target else 0
            ),
        })

    # 5. Opportunities: selected employee's User ID -> opportunity_owner.
    opportunities = _get_opportunities(
        user_ids=user_ids,
        start=start,
        end=end,
    )

    # 6. Quotations for the selected employee.
    quotations = _get_quotations(
        employee_ids=employee_ids,
        user_ids=user_ids,
        start=start,
        end=end,
    )

    opportunity_status, pipeline_total, _ = _status_breakdown(
        opportunities, "opportunity_amount", rates
    )
    quotation_status, quotation_total, quotation_amounts = _status_breakdown(
        quotations, "grand_total", rates
    )

    # 7. Trend.
    trend_categories = []
    trend_values = []

    if period == "quarterly":
        monthly_totals = defaultdict(int)

        for day_string, count in daily_counts.items():
            monthly_totals[day_string[:7]] += count

        cursor = start.replace(day=1)
        while cursor <= end:
            key = cursor.strftime("%Y-%m")
            trend_categories.append(cursor.strftime("%b"))
            trend_values.append(monthly_totals.get(key, 0))

            cursor = date(
                cursor.year + (cursor.month // 12),
                (cursor.month % 12) + 1,
                1,
            )
    else:
        cursor = start
        while cursor <= end:
            key = cursor.isoformat()
            trend_categories.append(cursor.strftime("%d %b"))
            trend_values.append(daily_counts.get(key, 0))
            cursor += timedelta(days=1)

    team_summary = []

    if can_view_employee_performance:
        # Count user-owned records only once if a User has multiple Employee links.
        user_to_employee = {}
        for row in employees:
            user_to_employee.setdefault(str(row.user_id).strip().lower(), row)

        employee_activity_counts = defaultdict(lambda: defaultdict(int))

        # Match the same Lead.owner attribution used in the headline totals.
        lead_user_by_name = {
            row.name: str(row.owner or "").strip().lower()
            for row in leads
        }

        for activity in activities:
            parent_lead = activity.parent
            owner_user = lead_user_by_name.get(parent_lead)
            employee_row = user_to_employee.get(owner_user)

            if (
                employee_row
                and activity.activity_date
                and start <= getdate(activity.activity_date) <= end
            ):
                employee_activity_counts[employee_row.name][
                    activity.activity_type or "Other"
                ] += 1

        # Add Lead Generation actuals to each employee's team summary.
        for lead in leads:
            owner_user = str(lead.owner or "").strip().lower()
            employee_row = user_to_employee.get(owner_user)

            if (
                employee_row
                and lead.creation
                and start <= getdate(lead.creation) <= end
            ):
                employee_activity_counts[employee_row.name]["Lead Generation"] += 1

        team_summary = []

        for employee_row in employees:
            counts = employee_activity_counts.get(employee_row.name, {})
            actual = sum(counts.values())
            employee_target = employee_targets.get(employee_row.name, {})

            target_total = sum(
                value
                for target_type, value in employee_target.items()
                if target_type != "Sales Amount"
            )

            team_summary.append({
                "employee": employee_row.name,
                "employee_name": employee_row.employee_name,
                "actual": actual,
                "target": round(target_total, 2),
                "achievement": (
                    round(actual / target_total * 100, 1)
                    if target_total else 0
                ),
                "activities": {
                    kind: counts.get(kind, 0)
                    for kind in ACTIVITY_TYPES
                    if kind != "Lead Generation"
                },
            })

    sales_amount_target = combined_targets.get("Sales Amount", 0)

    return {
        "period": period,
        "reporting_currency": REPORTING_CURRENCY,
        "employee_scope_version": 1,
        "employee_count": len(employees),
        "employee": selected_employee_id or "all",
        "employee_name": (
            selected_employee.employee_name
            if selected_employee else "All Employees"
        ),
        "current_employee": selected_employee_id,
        "from_date": str(start),
        "to_date": str(end),

        "kpis": {
            "total_activities": sum(activity_counts.values()),
            "calls": activity_counts.get("Call", 0),
            "emails": activity_counts.get("Email", 0),
            "messages": activity_counts.get("Message", 0),
            "meetings": activity_counts.get("Meeting", 0),
            "visits": activity_counts.get("Visit", 0),
            "proposals": activity_counts.get("Proposal", 0),
            "followups_due": followups_due,
            "opportunities": len(opportunities),
            "quotations": len(quotations),
        },

        "activity_summary": activity_summary,
        "can_view_employee_performance": can_view_employee_performance,
        "team_performance": team_summary if can_view_employee_performance else [],

        "trend": {
            "categories": trend_categories,
            "values": trend_values,
        },

        "pipeline": {
            "opportunities": len(opportunities),
            "quotations": len(quotations),

            "opportunity_status": opportunity_status,
            "quotation_status": quotation_status,
            "status_amounts_currency": REPORTING_CURRENCY,

            "by_currency": {REPORTING_CURRENCY: _money(pipeline_total)},
            "quotation_total_usd": _money(quotation_total),

            "recent_quotations": [
                {
                    "name": row.name,
                    "status": row.get("status"),
                    "party_name": (
                        row.get("party_name")
                        or row.get("customer_name")
                    ),
                    "grand_total": _money(quotation_amounts[row.name]),
                    "currency": REPORTING_CURRENCY,
                    "creation": (
                        str(row.creation)
                        if row.get("creation") else None
                    ),
                }
                for row in quotations[:8]
            ],
        },

        "targets": {
            "sales_amount": _money(sales_amount_target),
            "currency": REPORTING_CURRENCY,
        },
    }
