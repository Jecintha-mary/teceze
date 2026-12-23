# Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe

from teceze.teceze.overrides.project_schedule_view import get_project_schedule_data


def execute(filters=None):
	filters = filters or {}
	project = filters.get("project")
	if not project:
		frappe.throw("Project is required.")

	schedule = get_project_schedule_data(project)
	project_data = schedule.get("project") or {}
	if project_data.get("id") != project:
		frappe.throw("Selected project is not available.")

	owner = filters.get("owner")
	status = filters.get("status") or "All"
	show_milestones = filters.get("show_milestones")

	phase_order = {
		phase: index
		for index, phase in enumerate(schedule.get("phases") or [])
	}
	tasks = schedule.get("tasks") or []
	filtered_tasks = []
	for task in tasks:
		if owner and task.get("owner") != owner:
			continue
		if status != "All" and _status_key(task.get("status")) != status:
			continue
		if not show_milestones and task.get("ms"):
			continue

		row = dict(task)
		row.update(
			{
				"project": project,
				"project_name": project_data.get("name") or project,
				"phase_order": phase_order.get(task.get("phase"), 999),
				"task_order": len(filtered_tasks),
			}
		)
		filtered_tasks.append(row)

	filtered_tasks.sort(
		key=lambda task: (
			task["phase_order"],
			task["start"] or "9999-12-31",
			task["finish"] or "9999-12-31",
			task["task_order"],
		)
	)

	return _columns(), filtered_tasks


def _status_key(status):
	if status == "Completed":
		return "Completed"
	if status == "Overdue":
		return "Overdue"
	if status in ("Working", "Pending Review"):
		return "In Progress"
	return "Not Started"


def _columns():
	return [
		{"label": "Task ID", "fieldname": "id", "fieldtype": "Data", "hidden": 1},
		{"label": "Project", "fieldname": "project", "fieldtype": "Link", "options": "Project", "hidden": 1},
		{"label": "Project Name", "fieldname": "project_name", "fieldtype": "Data", "hidden": 1},
		{"label": "Phase", "fieldname": "phase", "fieldtype": "Data", "hidden": 1},
		{"label": "Phase Order", "fieldname": "phase_order", "fieldtype": "Int", "hidden": 1},
		{"label": "Task Order", "fieldname": "task_order", "fieldtype": "Int", "hidden": 1},
		{"label": "Task", "fieldname": "name", "fieldtype": "Data", "hidden": 1},
		{"label": "Start", "fieldname": "start", "fieldtype": "Date", "hidden": 1},
		{"label": "Finish", "fieldname": "finish", "fieldtype": "Date", "hidden": 1},
		{"label": "Owner", "fieldname": "owner", "fieldtype": "Link", "options": "User", "hidden": 1},
		{"label": "Owner Name", "fieldname": "owner_name", "fieldtype": "Data", "hidden": 1},
		{"label": "Progress", "fieldname": "pct", "fieldtype": "Percent", "hidden": 1},
		{"label": "Predecessors", "fieldname": "pred", "fieldtype": "Data", "hidden": 1},
		{"label": "Milestone", "fieldname": "ms", "fieldtype": "Check", "hidden": 1},
		{"label": "Status", "fieldname": "status", "fieldtype": "Data", "hidden": 1},
	]
