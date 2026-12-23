import re
from datetime import timedelta

import frappe
from frappe import _
from frappe.utils import flt, format_datetime, get_datetime, now_datetime

SETTINGS_DOCTYPE = "Teceze Settings"
POLICY_DOCTYPE = "Policy and agreement"
TRACKING_DOCTYPE = "Employee Policy Tracking"  # one record per employee and policy
TRACKING_EMPLOYEE = "employee"  # Link to Employee
TRACKING_POLICY = "policy_and_agreement"  # Link to Policy and agreement
VIEWED_TIME = "viewed_time"  # Datetime: first time the document was opened
AGREED_FLAG = "is_agree"  # Check
AGREED_TIME = "agree_time"  # Datetime
POLICY_GENDER = "gender"  # on Policy and agreement: who the policy is for
# Policy Gender values that mean "every employee" (compared in lower case).
ALL_GENDERS = {"", "all", "everyone", "both", "any"}
GATE_PAGE = "company-policies"  # Desk page /desk/company-policies
DEFAULT_GRACE_HOURS = 48  # used when threshold_allowed_hours is empty or 0

EMPLOYEE_FIELDS = [
	"name",
	"gender",
	"custom_first_login_time",
	"custom_is_time_over",
	"custom_work_location",
	"custom_country",
]


EXEMPT_USERS = {"Administrator", "Guest"}
EXEMPT_ROLES = {"Administrator", "System Manager"}
EMPLOYEE_ROLE = "Employee"

ALLOWED_METHODS_WHEN_LOCKED = {
	"login",
	"logout",
	"frappe.auth.get_logged_user",
	"frappe.realtime.get_user_info",
	"frappe.realtime.can_subscribe_doc",
	"frappe.realtime.can_subscribe_doctype",
	"frappe.realtime.has_permission",
	"frappe.flow.api.guest.can_stream",
	"frappe.deferred_insert.deferred_insert",
	"frappe.model.utils.user_settings.save",
	"frappe.translate.load_all_translations",
	"frappe.utils.change_log.show_update_popup",
	"frappe.utils.change_log.update_last_known_versions",
	"frappe.desk.notifications.get_notification_info",
	"frappe.desk.doctype.notification_log.notification_log.get_notification_logs",
}

LOCK_CACHE_SECONDS = 60
METHOD_PATH = re.compile(r"^/api/(?:v\d+/)?method/([^/?#]+)")
LINK_PATTERN = re.compile(r"^(https?://|/)", re.IGNORECASE)


# ---------------------------------------------------------------------------
# Whitelisted API used by the policy screen
# ---------------------------------------------------------------------------


@frappe.whitelist()
def get_status():
	status, emp = _evaluate(frappe.session.user)
	if emp and status["locked"] and not emp.custom_is_time_over:
		# Same as the mobile app: record that the allowed hours are over.
		frappe.db.set_value("Employee", emp.name, "custom_is_time_over", 1, update_modified=False)
	return status


@frappe.whitelist()
def mark_opened(key):
	"""Record that the employee opened a policy document."""
	user = frappe.session.user
	status, emp = _evaluate(user)
	if not emp:
		return status
	if key not in {p["key"] for p in status["policies"]}:
		frappe.throw(_("This policy is no longer available. Reload the page."))

	# Serialize per employee, so two quick clicks can't add the same row twice.
	frappe.db.get_value("Employee", emp.name, "name", for_update=True)
	_add_opened(emp.name, [key])
	return _evaluate(user)[0]


@frappe.whitelist()
def defer():
	user = frappe.session.user
	status, emp = _evaluate(user)
	if not status["show_gate"]:
		return status

	if status["locked"]:
		frappe.throw(
			_("The time to agree is over. Open every document and agree to continue."),
			title=_("Company Policies"),
		)

	if not emp.custom_first_login_time:
		# Only the first "Later" starts the allowed hours.
		frappe.db.set_value(
			"Employee", emp.name, "custom_first_login_time", now_datetime(), update_modified=False
		)
	return _evaluate(user)[0]


@frappe.whitelist()
def agree():
	user = frappe.session.user
	status, emp = _evaluate(user)
	if not emp or not status["show_gate"]:
		return status

	missing = [p["title"] for p in status["policies"] if not p["opened"]]
	if missing:
		frappe.throw(_("Open every document before agreeing. Not opened yet: {0}").format(", ".join(missing)))

	# Serialize per employee, then record the agreement on every document
	# shown on the screen.
	frappe.db.get_value("Employee", emp.name, "name", for_update=True)
	_mark_agreed(emp.name, [p["key"] for p in status["policies"]])

	_finish_round(emp, user)
	return _evaluate(user)[0]


# ---------------------------------------------------------------------------
# before_request hook: server-side lock after the deadline
# ---------------------------------------------------------------------------


def enforce_policy_lock():
	"""Refuse API calls from users whose time to agree is over.

	Only browser sessions are affected. Token-authenticated calls (such as the
	mobile apps) are still "Guest" at this point of the request and pass through.
	"""
	if not _switched_on():
		return

	request = getattr(frappe.local, "request", None)
	if request is None:
		return

	path = request.path or "/"
	method = _requested_method(path)
	if not (method or path.startswith("/api/") or path.startswith("/printview")):
		return

	session = getattr(frappe.local, "session", None)
	user = session.user if session else "Guest"
	if user in EXEMPT_USERS:
		return

	if method and _is_allowed_while_locked(method):
		return

	if not _is_locked(user):
		return


def _requested_method(path):
	match = METHOD_PATH.match(path)
	if match:
		return match.group(1)
	if path == "/":
		return frappe.form_dict.get("cmd")
	return None


def _is_allowed_while_locked(method):
	if method.startswith(f"{__name__}."):
		return True
	if method == "frappe.desk.desk_page.getpage":
		return frappe.form_dict.get("name") == GATE_PAGE
	return method in ALLOWED_METHODS_WHEN_LOCKED


def _is_locked(user):
	cache = _cache()
	key = _lock_cache_key(user)
	cached = cache.get_value(key, expires=True)
	if cached is not None:
		return bool(cached)

	try:
		locked = bool(_evaluate(user)[0]["locked"])
	except Exception:
		# Never lock everyone out because of a misconfiguration.
		frappe.log_error(title="Company Policies: lock check failed")
		locked = False

	cache.set_value(key, 1 if locked else 0, expires_in_sec=LOCK_CACHE_SECONDS)
	return locked


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _evaluate(user):
	"""Return (status for the browser, employee row or None). Reads only."""
	off = {"show_gate": False, "locked": False, "can_defer": False, "policies": []}
	if _is_exempt(user):
		return off, None
	#users without the Employee role never see the gate.
	if not _has_employee_role():
		return off, None

	settings = frappe.get_cached_doc(SETTINGS_DOCTYPE)
	if not settings.get("is_show_policy"):
		return off, None

	emp = frappe.db.get_value("Employee", {"user_id": user}, EMPLOYEE_FIELDS, as_dict=True)
	if not emp:
		return off, None

	policies = _location_policies(emp)
	if not policies:
		# Everything for this location is agreed (or there's nothing to agree to).
		return off, emp

	unopened = [p for p in policies if not p["opened"]]

	grace_hours = _grace_hours(settings)
	now = now_datetime()
	first_login = get_datetime(emp.custom_first_login_time) if emp.custom_first_login_time else None
	deadline = first_login + timedelta(hours=grace_hours) if first_login else None
	time_over = bool(emp.custom_is_time_over) or bool(deadline and now >= deadline)

	status = {
		"show_gate": True,
		"locked": time_over,
		"can_defer": not time_over,
		"deadline": str(deadline) if deadline else None,
		"deadline_label": format_datetime(deadline, "d MMM yyyy, h:mm a") if deadline else None,
		"seconds_left": int((deadline - now).total_seconds()) if deadline and not time_over else None,
		"grace_hours": grace_hours,
		"total": len(policies),
		"opened_count": len(policies) - len(unopened),
		"policies": policies,
	}
	return status, emp


def _location_policies(emp):
	"""Active policies for the employee's work location and gender that they
	haven't agreed to yet, each marked opened or not."""
	if not emp.custom_work_location:
		return []

	fields = ["name", "title", "policy_attachments", "location"]
	filter_by_gender = _has_field(POLICY_DOCTYPE, POLICY_GENDER)
	if filter_by_gender:
		fields.append(f"{POLICY_GENDER} as policy_gender")

	# NEW: Country on the policy. Empty means every country.
	fields.append("country as policy_country")

	active = frappe.get_all(
		POLICY_DOCTYPE,
		filters={"is_active": 1},
		fields=fields,
		order_by="creation asc",
	)
	if not active:
		return []

	keys = _location_keys({emp.custom_work_location} | {p.location for p in active})
	employee_keys = keys.get(emp.custom_work_location, set())
	rows = _rows(emp.name)
	opened = {r[TRACKING_POLICY] for r in rows}
	agreed = {r[TRACKING_POLICY] for r in rows if _is_agreed(r)}

	policies = []
	for policy in active:
		if policy.name in agreed:
			continue
		# CHANGED: empty Location on the policy = applies to all locations.
		if policy.location and not (employee_keys & keys.get(policy.location, set())):
			continue
		# NEW: empty Country on the policy = applies to all countries.
		if not _country_matches(policy.policy_country, emp.custom_country):
			continue
		if filter_by_gender and not _gender_matches(policy.policy_gender, emp.gender):
			continue
		link = (policy.policy_attachments or "").strip()
		if not LINK_PATTERN.match(link):
			continue
		policies.append(
			{
				"key": policy.name,
				"title": policy.title or policy.name,
				"icon": "file",
				"url": link,
				"opened": policy.name in opened,
			}
		)
	return policies


def _location_keys(names):
	"""Map each Location to the values it's matched by: its record name and its
	location name, so two Location records that are both "Chennai" match."""
	names = {n for n in names if n}
	keys = {n: {n.strip().lower()} for n in names}
	try:
		rows = frappe.get_all("Location", filters={"name": ["in", list(names)]}, fields=["name", "location_name"])
	except Exception:
		rows = []
	for row in rows:
		if row.location_name and row.name in keys:
			keys[row.name].add(row.location_name.strip().lower())
	return keys


def _gender_matches(policy_gender, employee_gender):
	"""Is a policy with this Gender meant for an employee of this gender.

	Empty or "All" means everyone. Several genders can be listed, separated by
	commas or new lines (e.g. "Male, Female")."""
	wanted = {g.strip().lower() for g in re.split(r"[,\n]", policy_gender or "")}
	wanted.discard("")
	if not wanted or wanted & ALL_GENDERS:
		return True
	return (employee_gender or "").strip().lower() in wanted


# NEW
def _country_matches(policy_country, employee_country):
	"""Is a policy with this Country meant for an employee of this country.

	Empty means every country."""
	wanted = (policy_country or "").strip().lower()
	if not wanted:
		return True
	return (employee_country or "").strip().lower() == wanted


def _has_field(doctype, fieldname):
	"""Does the doctype have this field (standard or custom). Lets the code run
	before the new fields are added, instead of failing."""
	try:
		return frappe.get_meta(doctype).has_field(fieldname)
	except Exception:
		return False


def _rows(employee):
	"""The employee's Employee Policy Tracking records."""
	return frappe.get_all(
		TRACKING_DOCTYPE,
		filters={TRACKING_EMPLOYEE: employee},
		fields=["name", TRACKING_POLICY, AGREED_FLAG, AGREED_TIME],
		order_by="creation asc",
	)


def _is_agreed(row):
	# Agreed only when both fields are filled in.
	return bool(row.get(AGREED_FLAG)) and bool(row.get(AGREED_TIME))


def _mark_agreed(employee, policy_names):
	"""Set Is Agree and Agree Time on the tracking records of the given documents."""
	names = set(policy_names)
	now = now_datetime()
	for row in _rows(employee):
		if row[TRACKING_POLICY] in names and not _is_agreed(row):
			frappe.db.set_value(TRACKING_DOCTYPE, row.name, {AGREED_FLAG: 1, AGREED_TIME: now})


def _finish_round(emp, user):
	"""The employee agreed: clear the Later window so the next policy HR adds
	starts fresh, and lift the lock straight away."""
	if emp.custom_first_login_time or emp.custom_is_time_over:
		frappe.db.set_value(
			"Employee",
			emp.name,
			{"custom_first_login_time": None, "custom_is_time_over": 0},
			update_modified=False,
		)
	_cache().delete_value(_lock_cache_key(user))


def _add_opened(employee, policy_names):
	"""Create an Employee Policy Tracking record for each document opened for the
	first time. A document that already has a record is left as it is, so its
	Viewed Time stays the time of the first view."""
	already = {r[TRACKING_POLICY] for r in _rows(employee)}
	now = now_datetime()
	for name in policy_names:
		if name in already:
			continue
		frappe.get_doc(
			{
				"doctype": TRACKING_DOCTYPE,
				TRACKING_EMPLOYEE: employee,
				TRACKING_POLICY: name,
				VIEWED_TIME: now,
				AGREED_FLAG: 0,
				AGREED_TIME: None,
			}
		).insert(ignore_permissions=True)
		already.add(name)


def _grace_hours(settings):
	hours = flt(settings.get("threshold_allowed_hours"))
	return hours if hours > 0 else DEFAULT_GRACE_HOURS


def _switched_on():
	"""Is Show Policy ticked in Teceze Settings. Read from Frappe's cache, so it's
	cheap enough to check on every request. If the settings can't be read, the
	gate stays off rather than lock anyone out."""
	try:
		return bool(frappe.get_cached_doc(SETTINGS_DOCTYPE).get("is_show_policy"))
	except Exception:
		return False


def _is_exempt(user):
	if user in EXEMPT_USERS:
		return True
	if frappe.get_cached_value("User", user, "user_type") != "System User":
		return True
	return bool(EXEMPT_ROLES and EXEMPT_ROLES.intersection(frappe.get_roles(user)))

def _has_employee_role():
	"""Does the logged-in user have the Employee role."""
	user = frappe.session.user
	return EMPLOYEE_ROLE in frappe.get_roles(user)


def _lock_cache_key(user):
	return f"teceze:policy_lock:{user}"


def _cache():
	cache = frappe.cache
	return cache if hasattr(cache, "get_value") else cache()