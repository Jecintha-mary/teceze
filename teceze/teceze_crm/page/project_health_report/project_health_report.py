from collections import defaultdict

import frappe
from frappe.utils import flt, getdate, strip_html, today


PROJECT_FIELDS = [
	"name",
	"project_name",
	"notes",
	"customer",
	"priority",
	"status",
	"is_active",
	"percent_complete",
	"expected_start_date",
	"expected_end_date",
	"estimated_costing",
	"total_costing_amount",
	"company",
]

TASK_FIELDS = [
	"name",
	"subject",
	"project",
	"status",
	"progress",
	"exp_start_date",
	"exp_end_date",
	"act_start_date",
	"act_end_date",
	"is_milestone",
	"is_group",
	"is_template",
	"_assign",
	"completed_by",
]


def _date_string(value):
	return str(value)[:10] if value else None


def _task_is_complete(task):
	return task.status == "Completed" or flt(task.progress) >= 100


def _project_health_status(project, tasks, today_date):
	if project.status == "Completed":
		return "Done"
	if project.status == "Cancelled":
		return "Cancelled"

	progress = flt(project.percent_complete)
	active_tasks = [task for task in tasks if task.status != "Cancelled"]
	for task in active_tasks:
		if _task_is_complete(task):
			continue
		if task.status == "Overdue":
			return "Delayed"
		if task.exp_end_date and getdate(task.exp_end_date) < today_date:
			return "Delayed"

	start = getdate(project.expected_start_date) if project.expected_start_date else None
	end = getdate(project.expected_end_date) if project.expected_end_date else None
	if end and end < today_date:
		return "Delayed"

	if start and end and start < today_date <= end and end > start:
		expected_progress = (today_date - start).days / (end - start).days * 100
		if expected_progress - progress >= 20:
			return "At Risk"

	return "On Track"


def _parse_assignments(assignments):
	if not assignments:
		return []
	if isinstance(assignments, str):
		assignments = frappe.parse_json(assignments)
	if not isinstance(assignments, list):
		return []
	return [user for user in assignments if isinstance(user, str) and user]


def _milestone_status(task, milestone_date, today_date):
	if _task_is_complete(task):
		return "done"
	if task.status == "Overdue" or (milestone_date and getdate(milestone_date) < today_date):
		return "delayed"
	if milestone_date and getdate(milestone_date) == today_date:
		return "current"
	return "future"


@frappe.whitelist()
def get_project_health_report_data():
	projects = frappe.get_list(
		"Project",
		fields=PROJECT_FIELDS,
		order_by="modified desc",
		limit_page_length=0,
	)
	if not projects:
		return {"projects": [], "resources": []}

	project_names = [project.name for project in projects]
	tasks = frappe.get_list(
		"Task",
		filters={
			"project": ("in", project_names),
			"is_group": 0,
			"is_template": 0,
		},
		fields=TASK_FIELDS,
		order_by="exp_end_date asc",
		limit_page_length=0,
	)
	tasks_by_project = defaultdict(list)
	for task in tasks:
		tasks_by_project[task.project].append(task)

	task_names = [task.name for task in tasks]
	previous_owners = {}
	if task_names:
		todos = frappe.get_all(
			"ToDo",
			filters={
				"reference_type": "Task",
				"reference_name": ("in", task_names),
				"status": ("!=", "Cancelled"),
				"allocated_to": ("is", "set"),
			},
			fields=["reference_name", "allocated_to"],
			order_by="creation desc",
			limit_page_length=0,
		)
		for todo in todos:
			previous_owners.setdefault(todo.reference_name, todo.allocated_to)

	project_users = frappe.get_all(
		"Project User",
		filters={
			"parent": ("in", project_names),
			"parenttype": "Project",
			"parentfield": "users",
		},
		fields=["parent", "user", "idx"],
		order_by="parent asc, idx asc",
		limit_page_length=0,
	)
	project_members = defaultdict(set)
	for project_user in project_users:
		if project_user.user:
			project_members[project_user.parent].add(project_user.user)

	task_owners = {}
	resource_ids = set()
	for task in tasks:
		assignments = _parse_assignments(task.get("_assign"))
		owner = (
			assignments[0]
			if assignments
			else previous_owners.get(task.name) or task.get("completed_by") or ""
		)
		task_owners[task.name] = owner
		if owner and task.status != "Cancelled":
			resource_ids.add(owner)

	for members in project_members.values():
		resource_ids.update(members)

	users = (
		frappe.get_all(
			"User",
			filters={"name": ("in", list(resource_ids))},
			fields=["name", "full_name"],
			limit_page_length=0,
		)
		if resource_ids
		else []
	)
	user_names = {user.name: user.full_name or user.name for user in users}

	company_names = {project.company for project in projects if project.company}
	companies = (
		frappe.get_all(
			"Company",
			filters={"name": ("in", list(company_names))},
			fields=["name", "default_currency"],
			limit_page_length=0,
		)
		if company_names
		else []
	)
	currencies = {company.name: company.default_currency for company in companies}

	customer_names = {project.customer for project in projects if project.customer}
	customers = (
		frappe.get_all(
			"Customer",
			filters={"name": ("in", list(customer_names))},
			fields=["name", "customer_name"],
			limit_page_length=0,
		)
		if customer_names
		else []
	)
	customer_labels = {
		customer.name: customer.customer_name or customer.name for customer in customers
	}

	today_date = getdate(today())
	project_data = []
	for project in projects:
		project_tasks = tasks_by_project[project.name]
		work_tasks = []
		milestones = []
		for task in project_tasks:
			if task.status == "Cancelled":
				continue

			owner = task_owners[task.name]
			task_data = {
				"id": task.name,
				"name": task.subject,
				"start": _date_string(task.exp_start_date),
				"end": _date_string(task.exp_end_date),
				"progress": flt(task.progress),
				"owner": owner,
				"owner_name": user_names.get(owner, owner),
				"status": task.status,
			}
			if task.is_milestone:
				milestone_date = task.exp_end_date or task.exp_start_date
				milestones.append(
					{
						"name": task.subject,
						"date": _date_string(milestone_date),
						"status": _milestone_status(task, milestone_date, today_date),
					}
				)
			else:
				work_tasks.append(task_data)

		member_ids = project_members[project.name] | {
			task_owners[task.name]
			for task in project_tasks
			if task.status != "Cancelled" and task_owners[task.name]
		}
		member_ids = sorted(member_ids, key=lambda user: user_names.get(user, user).lower())
		milestones.sort(key=lambda milestone: milestone["date"] or "9999-12-31")

		project_data.append(
			{
				"id": project.name,
				"code": project.name,
				"name": project.project_name or project.name,
				"desc": strip_html(project.notes or "").strip(),
				"client": customer_labels.get(project.customer, project.customer or ""),
				"priority": project.priority or "",
				"status": _project_health_status(project, project_tasks, today_date),
				"project_status": project.status or "",
				"is_active": project.is_active or "",
				"progress": flt(project.percent_complete),
				"start": _date_string(project.expected_start_date),
				"end": _date_string(project.expected_end_date),
				"budget": flt(project.estimated_costing),
				"spent": flt(project.total_costing_amount),
				"currency": currencies.get(project.company),
				"lead": "",
				"members": member_ids,
				"milestones": milestones,
				"tasks": work_tasks,
			}
		)

	resources = [
		{
			"id": user_id,
			"name": user_names.get(user_id, user_id),
			"role": "Project member",
		}
		for user_id in sorted(resource_ids, key=lambda user: user_names.get(user, user).lower())
	]
	return {"projects": project_data, "resources": resources}
