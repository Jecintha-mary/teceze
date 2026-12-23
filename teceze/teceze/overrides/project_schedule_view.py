import math

import frappe
from frappe.desk.form import assign_to
from frappe.utils import escape_html, getdate
from frappe.utils.html_utils import unescape_html


TASK_FIELDS = [
	"name",
	"subject",
	"project",
	"status",
	"is_group",
	"parent_task",
	"exp_start_date",
	"exp_end_date",
	"progress",
	"is_milestone",
	"depends_on_tasks",
	"_assign",
]


def _get_project(project):
	if not project:
		frappe.throw("Project is required.")
	if not frappe.db.exists("Project", project):
		frappe.throw(f"Project {project} does not exist.")

	project_doc = frappe.get_doc("Project", project)
	frappe.has_permission("Project", "read", doc=project_doc, throw=True)
	return project_doc


def _validate_dates(start, finish, is_milestone):
	if not start:
		frappe.throw("Start date is required.")
	if not is_milestone and not finish:
		frappe.throw("Finish date is required.")
	if is_milestone:
		return
	if getdate(finish) < getdate(start):
		frappe.throw("Finish date must be on or after the start date.")


def _validate_phase(project, phase):
	if not phase:
		return None
	phase_master = frappe.db.get_value(
		"Project Phase",
		{"phase_name": phase},
		["name", "phase_name", "disabled"],
		as_dict=True,
	)
	if phase_master:
		if phase_master.disabled:
			frappe.throw("Selected phase is disabled.")
		phase_name = phase_master.phase_name
	elif frappe.db.exists("Task", phase):
		phase_doc = frappe.get_doc("Task", phase)
		if phase_doc.project != project or not phase_doc.is_group:
			frappe.throw("Selected phase does not belong to this project.")
		return phase
	else:
		frappe.throw("Selected phase does not exist.")

	task_group = frappe.db.get_value(
		"Task",
		{
			"project": project,
			"subject": phase_name,
			"is_group": 1,
		},
		"name",
	)
	if task_group:
		return task_group

	frappe.has_permission("Task", "create", throw=True)
	task_group = frappe.get_doc(
		{
			"doctype": "Task",
			"project": project,
			"subject": phase_name,
			"is_group": 1,
			"status": "Open",
		}
	).insert(ignore_permissions=True)
	return task_group.name


def _phase_rows():
	return frappe.get_all(
		"Project Phase",
		fields=["name", "phase_name", "disabled"],
		order_by="creation asc",
	)


def _validate_dependencies(project, task_name, predecessors):
	predecessors = list(dict.fromkeys(predecessors or []))
	if task_name and task_name in predecessors:
		frappe.throw("A task cannot depend on itself.")

	for predecessor in predecessors:
		if not frappe.db.exists("Task", predecessor):
			frappe.throw(f"Predecessor task {predecessor} does not exist.")
		predecessor_doc = frappe.get_doc("Task", predecessor)
		if predecessor_doc.project != project:
			frappe.throw("Predecessor tasks must belong to the same project.")

	_validate_dependency_cycles(task_name, predecessors)
	return predecessors


def _validate_dependency_cycles(task_name, predecessors):
	if not task_name:
		return

	for predecessor in predecessors:
		visited = set()
		stack = [predecessor]
		while stack:
			current = stack.pop()
			if current == task_name:
				frappe.throw("A dependency cycle was detected.")
			if current in visited:
				continue
			visited.add(current)
			stack.extend(
				row.task
				for row in frappe.get_all(
					"Task Depends On",
					filters={"parent": current},
					fields=["task"],
				)
			)


def _parse_task_assignments(assignments):
	if not assignments or (isinstance(assignments, str) and not assignments.strip()):
		return []
	return frappe.parse_json(assignments) or []


def _get_task_owner(task):
	assigned_users = _parse_task_assignments(task._assign)
	if assigned_users:
		return assigned_users[0]

	previous_assignment = frappe.get_all(
		"ToDo",
		filters={
			"reference_type": "Task",
			"reference_name": task.name,
			"status": ("!=", "Cancelled"),
			"allocated_to": ("is", "set"),
		},
		fields=["allocated_to"],
		order_by="creation desc",
		limit=1,
	)
	return previous_assignment[0].allocated_to if previous_assignment else ""


def _normalize_task(task, phase_name=None):
	start = task.exp_start_date.strftime("%Y-%m-%d") if task.exp_start_date else None
	finish = task.exp_end_date.strftime("%Y-%m-%d") if task.exp_end_date else None
	if task.is_milestone:
		finish = start

	owner = _get_task_owner(task)
	owner_name = frappe.db.get_value("User", owner, "full_name") if owner else ""
	return {
		"id": task.name,
		"phase": phase_name or "Unphased",
		"name": task.subject,
		"start": start,
		"finish": finish,
		"owner": owner,
		"owner_name": owner_name or owner,
		"pct": float(task.progress or 0),
		"pred": [item for item in (task.depends_on_tasks or "").split(",") if item],
		"ms": bool(task.is_milestone),
		"status": task.status or "Open",
	}


@frappe.whitelist()
def get_project_schedule_data(project=None):
	projects = frappe.get_list(
		"Project",
		fields=["name", "project_name", "status", "is_active"],
		order_by="project_name asc",
	)
	if not projects:
		return {"projects": [], "project": None, "phases": [], "tasks": []}

	if project and frappe.db.exists("Project", project):
		selected = project
	else:
		selected = next(
			(
				p.name
				for p in projects
				if p.status == "Open" and p.is_active == "Yes"
			),
			projects[0].name,
		)

	project_doc = _get_project(selected)
	frappe.has_permission("Task", "read", throw=True)

	task_rows = frappe.get_list(
		"Task",
		filters={"project": selected},
		fields=TASK_FIELDS,
		order_by="creation asc",
	)

	task_group_rows = [task for task in task_rows if task.is_group]
	phase_name_by_id = {task.name: task.subject for task in task_group_rows}
	phases = []
	phase_ids = {}
	selectable_phases = []
	disabled_phases = []
	master_task_ids = set()

	for phase in _phase_rows():
		task_group = frappe.db.get_value(
			"Task",
			{
				"project": selected,
				"subject": phase.phase_name,
				"is_group": 1,
			},
			"name",
		)

		if phase.phase_name not in phases:
			phases.append(phase.phase_name)
		if task_group:
			phase_ids[phase.phase_name] = task_group
			master_task_ids.add(task_group)
			phase_name_by_id[task_group] = phase.phase_name
		if phase.disabled:
			disabled_phases.append(phase.phase_name)
		elif phase.phase_name not in selectable_phases:
			selectable_phases.append(phase.phase_name)

	for task_group in task_group_rows:
		if task_group.name in master_task_ids:
			continue
		if not phase_ids.get(task_group.subject):
			phase_ids[task_group.subject] = task_group.name
			phases.append(task_group.subject)
			selectable_phases.append(task_group.subject)

	tasks = []

	for task in task_rows:
		if task.is_group:
			continue
		phase_name = phase_name_by_id.get(task.parent_task, "Unphased")
		if phase_name not in phases:
			phases.append(phase_name)
			phase_ids[phase_name] = None
		tasks.append(_normalize_task(frappe.get_doc("Task", task.name), phase_name))

	if "Unphased" not in phases:
		phases.append("Unphased")
		phase_ids["Unphased"] = None

	return {
		"projects": [
			{
				"id": p.name,
				"name": p.project_name or p.name,
				"status": p.status,
				"is_active": p.is_active,
			}
			for p in projects
		],
		"project": {
			"id": project_doc.name,
			"name": project_doc.project_name or project_doc.name,
		},
		"phases": phases,
		"phase_ids": phase_ids,
		"selectable_phases": selectable_phases,
		"disabled_phases": disabled_phases,
		"tasks": tasks,
	}


@frappe.whitelist()
def create_project_schedule_phase(project, phase_name):
	_get_project(project)
	frappe.has_permission("Project Phase", "create", throw=True)

	phase_name = (phase_name or "").strip()
	if not phase_name:
		frappe.throw("Phase name is required.")

	existing = frappe.db.get_value(
		"Project Phase",
		{"phase_name": phase_name},
		["name", "disabled"],
		as_dict=True,
	)
	if existing:
		if existing.disabled:
			frappe.throw("This phase is disabled.")
		return {
			"id": existing.name,
			"name": phase_name,
			"phase": existing.name,
		}

	phase_doc = frappe.get_doc(
		{
			"doctype": "Project Phase",
			"phase_name": phase_name,
		}
	).insert()
	return {
		"id": phase_doc.name,
		"name": phase_doc.phase_name,
		"phase": phase_doc.name,
	}


@frappe.whitelist()
def save_project_schedule_task(project, task_name=None, task_data=None):
	if isinstance(task_data, str):
		task_data = frappe.parse_json(task_data)
	task_data = task_data or {}

	_get_project(project)
	name = (task_data.get("name") or "").strip()
	if not name:
		frappe.throw("Task name is required.")

	if task_data.get("is_phase"):
		return create_project_schedule_phase(project, name)

	if not task_data.get("phase"):
		frappe.throw("Phase is required.")
	if not (task_data.get("owner") or "").strip():
		frappe.throw("Assign Resource is required.")

	_validate_dates(
		task_data.get("start"),
		task_data.get("finish"),
		bool(task_data.get("ms")),
	)

	phase = _validate_phase(project, task_data.get("phase"))
	predecessors = _validate_dependencies(
		project,
		task_name,
		task_data.get("pred") or [],
	)

	if task_name:
		if not frappe.db.exists("Task", task_name):
			frappe.throw("Task does not exist.")
		task_doc = frappe.get_doc("Task", task_name)
		frappe.has_permission("Task", "write", doc=task_doc, throw=True)
		if task_doc.project != project:
			frappe.throw("Task does not belong to the selected project.")
	else:
		frappe.has_permission("Task", "create", throw=True)
		task_doc = frappe.get_doc({"doctype": "Task", "project": project, "status": "Open"})

	task_doc.subject = name
	task_doc.exp_start_date = task_data.get("start")
	task_doc.exp_end_date = task_data.get("finish") if not task_data.get("ms") else task_data.get("start")
	task_doc.progress = task_data.get("pct") or 0
	task_doc.is_milestone = 1 if task_data.get("ms") else 0
	task_doc.parent_task = phase
	task_doc.set("depends_on", [])
	for predecessor in predecessors:
		task_doc.append("depends_on", {"task": predecessor})

	task_doc.save()

	owner = task_data["owner"].strip()
	current_owners = _parse_task_assignments(task_doc._assign)
	if current_owners != [owner]:
		assign_to.clear("Task", task_doc.name)
		assign_to.add(
			{
				"doctype": "Task",
				"name": task_doc.name,
				"assign_to": [owner],
				"description": task_doc.subject,
			}
		)
	task_doc.reload()

	phase_name = None
	if phase:
		phase_name = frappe.db.get_value("Task", phase, "subject")
	return _normalize_task(
		task_doc,
		phase_name=phase_name,
	)


@frappe.whitelist()
def delete_project_schedule_task(task_name):
	if not task_name or not frappe.db.exists("Task", task_name):
		frappe.throw("Task does not exist.")

	task_doc = frappe.get_doc("Task", task_name)
	frappe.has_permission("Task", "delete", doc=task_doc, throw=True)
	frappe.delete_doc("Task", task_name)
	return {"deleted": task_name}


def _timesheet_status(task):
	if task.status == "Completed":
		return "Completed"
	if task.status in ("Working", "Pending Review") or task.progress or task.act_start_date:
		return "In Progress"
	return "Not Started"


def _timesheet_task_data(task, project_names, phase_names, latest_notes):
	return {
		"id": task.name,
		"p": task.project,
		"project_name": project_names[task.project],
		"ph": phase_names.get(task.parent_task, "Unphased"),
		"name": task.subject,
		"ps": str(task.exp_start_date)[:10] if task.exp_start_date else None,
		"pf": str(task.exp_end_date)[:10] if task.exp_end_date else None,
		"st": _timesheet_status(task),
		"as": str(task.act_start_date)[:10] if task.act_start_date else None,
		"af": str(task.act_end_date)[:10] if task.act_end_date else None,
		"pct": float(task.progress or 0),
		"ms": bool(task.is_milestone),
		"note": latest_notes.get(task.name, ""),
	}


@frappe.whitelist()
def get_project_schedule_timesheet_data():
	user = frappe.session.user
	assigned_task_names = frappe.get_list(
		"ToDo",
		filters={
			"reference_type": "Task",
			"allocated_to": user,
			"status": ("!=", "Cancelled"),
		},
		fields=["reference_name"],
		pluck="reference_name",
		limit=0,
	)
	if not assigned_task_names:
		return {"user": {"name": user, "full_name": frappe.utils.get_fullname(user)}, "projects": [], "tasks": []}

	tasks = frappe.get_list(
		"Task",
		filters={
			"name": ("in", list(set(assigned_task_names))),
			"is_group": 0,
			"is_template": 0,
			"status": ("!=", "Cancelled"),
		},
		fields=[
			"name",
			"subject",
			"project",
			"parent_task",
			"status",
			"exp_start_date",
			"exp_end_date",
			"act_start_date",
			"act_end_date",
			"progress",
			"is_milestone",
		],
		order_by="exp_end_date asc",
		limit=0,
	)
	project_ids = list({task.project for task in tasks if task.project})
	projects = frappe.get_list(
		"Project",
		filters={"name": ("in", project_ids)},
		fields=["name", "project_name"],
		limit=0,
	) if project_ids else []
	project_names = {project.name: project.project_name or project.name for project in projects}
	tasks = [task for task in tasks if task.project in project_names]

	phase_ids = list({task.parent_task for task in tasks if task.parent_task})
	phases = frappe.get_list(
		"Task",
		filters={"name": ("in", phase_ids), "is_group": 1},
		fields=["name", "subject"],
		limit=0,
	) if phase_ids else []
	phase_names = {phase.name: phase.subject for phase in phases}

	task_names = [task.name for task in tasks]
	comments = frappe.get_all(
		"Comment",
		filters={
			"reference_doctype": "Task",
			"reference_name": ("in", task_names),
			"comment_type": "Comment",
			"owner": user,
		},
		fields=["reference_name", "content"],
		order_by="creation desc",
		limit=0,
	) if task_names else []
	latest_notes = {}
	for comment in comments:
		latest_notes.setdefault(comment.reference_name, unescape_html(comment.content))

	project_ids_with_tasks = {task.project for task in tasks}
	return {
		"user": {"name": user, "full_name": frappe.utils.get_fullname(user)},
		"projects": [
			{"id": project.name, "name": project_names[project.name]}
			for project in projects
			if project.name in project_ids_with_tasks
		],
		"tasks": [
			_timesheet_task_data(task, project_names, phase_names, latest_notes)
			for task in tasks
		],
	}


@frappe.whitelist(methods=["POST"])
def update_project_schedule_timesheet_task(
	task_name, status, actual_start=None, actual_finish=None, progress=0, note=None
):
	task = frappe.get_doc("Task", task_name)
	frappe.has_permission("Task", "write", doc=task, throw=True)
	if frappe.session.user not in task.get_assigned_users():
		frappe.throw("You can only update tasks assigned to you.", frappe.PermissionError)
	if task.is_group or task.is_template or task.status == "Cancelled":
		frappe.throw("This task cannot be updated from the timesheet.")
	project = frappe.get_doc("Project", task.project)
	frappe.has_permission("Project", "read", doc=project, throw=True)
	phase_name = None
	if task.parent_task:
		phase = frappe.get_doc("Task", task.parent_task)
		frappe.has_permission("Task", "read", doc=phase, throw=True)
		phase_name = phase.subject

	if status not in ("Not Started", "In Progress", "Completed"):
		frappe.throw("Invalid task status.")

	if status == "Not Started":
		actual_start = None
		actual_finish = None
		progress = 0
	else:
		if not actual_start:
			frappe.throw("Actual start date is required.")
		actual_start = getdate(actual_start)
		if actual_start > getdate():
			frappe.throw("Actual dates cannot be in the future.")

		if status == "Completed":
			if task.is_milestone:
				actual_finish = actual_start
			elif not actual_finish:
				frappe.throw("Actual finish date is required.")
			else:
				actual_finish = getdate(actual_finish)
			if actual_finish > getdate():
				frappe.throw("Actual dates cannot be in the future.")
			if actual_finish < actual_start:
				frappe.throw("Actual finish date must be on or after actual start date.")
			progress = 100
		else:
			actual_finish = None
			if task.is_milestone:
				frappe.throw("Milestone tasks cannot be marked in progress.")
			try:
				progress = float(progress)
			except (TypeError, ValueError):
				frappe.throw("Progress must be a number.")
			if not math.isfinite(progress) or not 0 <= progress <= 95:
				frappe.throw("Progress for an in-progress task must be between 0 and 95.")

	if note is not None and not isinstance(note, str):
		frappe.throw("Remarks must be text.")
	note = (note or "").strip()
	if len(note) > 300:
		frappe.throw("Remarks cannot exceed 300 characters.")

	task.status = {
		"Not Started": "Open",
		"In Progress": "Working",
		"Completed": "Completed",
	}[status]
	task.act_start_date = actual_start
	task.act_end_date = actual_finish
	task.progress = progress
	if status == "Completed":
		task.completed_by = frappe.session.user
		task.completed_on = actual_finish
	else:
		task.completed_by = None
		task.completed_on = None
	task.save()

	if note:
		task.add_comment("Comment", escape_html(note))

	latest_note = note
	if not latest_note:
		comments = frappe.get_all(
			"Comment",
			filters={
				"reference_doctype": "Task",
				"reference_name": task.name,
				"comment_type": "Comment",
				"owner": frappe.session.user,
			},
			fields=["content"],
			order_by="creation desc",
			limit=1,
		)
		if comments:
			latest_note = unescape_html(comments[0].content)

	return _timesheet_task_data(
		task,
		{task.project: project.project_name or task.project},
		{task.parent_task: phase_name} if task.parent_task else {},
		{task.name: latest_note} if latest_note else {},
	)