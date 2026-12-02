# Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe import _

# Master that stores which employee viewed / agreed to which policy
TRACKING_DOCTYPE = "Employee Policy Tracking"


def execute(filters: dict | None = None):
	filters = frappe._dict(filters or {})

	employees = get_employees(filters)
	policies = get_policies(filters)
	viewed_map = get_viewed_map([e.name for e in employees])

	columns, policy_columns = get_columns(policies)
	data, summary = get_data(filters, employees, policy_columns, viewed_map)

	report_summary = get_report_summary(summary)

	message = None
	chart = None
	skip_total_row = 1

	return columns, data, message, chart, report_summary, skip_total_row


def get_employees(filters):
	employee_filters = {}
	if filters.get("status"):
		employee_filters["status"] = filters.status
	if filters.get("country"):
		employee_filters["custom_country"] = filters.country
	if filters.get("work_location"):
		employee_filters["custom_work_location"] = filters.work_location
	if filters.get("employee"):
		employee_filters["name"] = filters.employee

	return frappe.get_list(
		"Employee",
		filters=employee_filters,
		fields=["name", "employee_name", "custom_work_location", "custom_country"],
		order_by="employee_name asc",
		limit_page_length=0,
	)


def get_policies(filters):
	policy_filters = {}
	if filters.get("policy"):
		policy_filters["name"] = filters.policy

	return frappe.get_list(
		"Policy and agreement",
		filters=policy_filters,
		fields=["name", "title", "country", "location"],
		order_by="title asc",
		limit_page_length=0,
	)


def get_viewed_map(employee_names):
	"""Return {employee: {policy, policy, ...}} for policies that count as viewed.

	A policy counts as viewed only when the tracking record has a
	Viewed Time AND Is Agree is ticked.
	"""
	viewed_map = {}
	if not employee_names:
		return viewed_map

	records = frappe.get_all(
		TRACKING_DOCTYPE,
		filters={
			"employee": ["in", employee_names],
			"is_agree": 1,
			"viewed_time": ["is", "set"],
		},
		fields=["employee", "policy_and_agreement"],
		limit_page_length=0,
	)
	for rec in records:
		viewed_map.setdefault(rec.employee, set()).add(rec.policy_and_agreement)

	return viewed_map


def get_columns(policies):
	columns = [
		# Data (not Link) so only the Employee ID is shown, without the name
		{"fieldname": "employee", "label": _("Employee ID"), "fieldtype": "Data", "width": 150},
		{"fieldname": "employee_name", "label": _("Employee Name"), "fieldtype": "Data", "width": 260},
		{"fieldname": "status", "label": _("Status"), "fieldtype": "Data", "width": 170, "align": "center"},
		{"fieldname": "total_viewed", "label": _("Viewed"), "fieldtype": "Int", "width": 90, "align": "center"},
		{"fieldname": "total_not_viewed", "label": _("Pending"), "fieldtype": "Int", "width": 90, "align": "center"},
	]

	# One column per policy (fieldname policy_1, policy_2, ...)
	policy_columns = []
	for idx, policy in enumerate(policies, start=1):
		fieldname = f"policy_{idx}"
		policy_columns.append({"fieldname": fieldname, "policy": policy})
		columns.append(
			{
				"fieldname": fieldname,
				"label": policy.title or policy.name,
				"fieldtype": "Data",
				"width": 170,
				"align": "center",
			}
		)

	return columns, policy_columns


def get_status(applicable_count, viewed_count, not_viewed_count):
	if applicable_count == 0:
		return "-"
	if not_viewed_count == 0:
		return "Fully Completed"
	if viewed_count == 0:
		return "Not Started"
	return "Partially Completed"


def get_data(filters, employees, policy_columns, viewed_map):
	# Set to True if each employee should only see policies matching
	# their own country and work location (others show "-")
	match_country_location = False

	viewing_status = filters.get("viewing_status") or "All"
	data = []
	summary = frappe._dict(
		employees=0,
		fully_completed=0,
		partially_completed=0,
		not_started=0,
		applicable=0,
		viewed=0,
		pending=0,
	)

	for emp in employees:
		emp_viewed = viewed_map.get(emp.name, set())

		row = {
			"employee": emp.name,
			"employee_name": emp.employee_name,
		}

		applicable_count = viewed_count = not_viewed_count = 0

		for pc in policy_columns:
			policy = pc["policy"]
			fieldname = pc["fieldname"]

			if match_country_location:
				is_applicable = bool(
					emp.custom_country
					and emp.custom_work_location
					and policy.country == emp.custom_country
					and policy.location == emp.custom_work_location
				)
			else:
				is_applicable = True

			if not is_applicable:
				row[fieldname] = "-"
				continue

			applicable_count += 1
			if policy.name in emp_viewed:
				row[fieldname] = "✓"
				viewed_count += 1
			else:
				row[fieldname] = "✗"
				not_viewed_count += 1

		status = get_status(applicable_count, viewed_count, not_viewed_count)

		# Completion status filter
		if viewing_status != "All" and status != viewing_status:
			continue

		row["status"] = status
		row["total_viewed"] = viewed_count
		row["total_not_viewed"] = not_viewed_count

		data.append(row)

		summary.employees += 1
		summary.applicable += applicable_count
		summary.viewed += viewed_count
		summary.pending += not_viewed_count

		if status == "Fully Completed":
			summary.fully_completed += 1
		elif status == "Partially Completed":
			summary.partially_completed += 1
		elif status == "Not Started":
			summary.not_started += 1

	# Total row: "viewed / total" under each policy
	if data:
		total_row = {
			"employee": "Total",
			"employee_name": "",
			"status": "",
			"total_viewed": summary.viewed,
			"total_not_viewed": summary.pending,
		}
		for pc in policy_columns:
			fn = pc["fieldname"]
			viewed = len([r for r in data if r.get(fn) == "✓"])
			applicable = len([r for r in data if r.get(fn) in ("✓", "✗")])
			total_row[fn] = f"{viewed} / {applicable}"
		data.append(total_row)

	return data, summary


def get_report_summary(summary):
	completion_ratio = (
		round(summary.viewed / summary.applicable * 100, 1) if summary.applicable else 0
	)

	return [
		{"label": _("Total Employees"), "value": summary.employees, "datatype": "Int", "indicator": "Blue"},
		{"label": _("Fully Completed"), "value": summary.fully_completed, "datatype": "Int", "indicator": "Green"},
		{"label": _("Partially Completed"), "value": summary.partially_completed, "datatype": "Int", "indicator": "Orange"},
		{"label": _("Not Started"), "value": summary.not_started, "datatype": "Int", "indicator": "Red"},
		{"label": _("Completion Ratio"), "value": completion_ratio, "datatype": "Percent", "indicator": "Purple"},
	]