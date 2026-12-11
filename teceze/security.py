"""Security fixes for the Pottu.ai VAPT report (High / Medium findings).

6.1  Workspace Sidebar global config editable by employees
6.2  BOLA on private S3 attachments (generate_file)
6.3  IDOR on custom employee APIs           -> resolve_employee()
6.5  Deleted files still retrievable from S3
6.6  Excessive User data in profile web form response
6.7  No rate limit on password update
"""

from urllib.parse import parse_qs, urlparse

import frappe
from frappe import _
from frappe.utils import cint

ADMIN_ROLES = {"System Manager", "Workspace Manager"}
S3_METHOD = "frappe_s3_attachment.controller.generate_file"


def _is_admin(user=None):
	user = user or frappe.session.user
	return user == "Administrator" or bool(ADMIN_ROLES & set(frappe.get_roles(user)))


# ---------------------------------------------------------------------------
# 6.1  Workspace Sidebar: only admins may change shared (global) sidebars.
#      Personal sidebars (for_user = current user) stay editable by their owner.
# ---------------------------------------------------------------------------
WRITE_PTYPES = {"write", "create", "delete", "submit", "cancel", "amend"}


def workspace_sidebar_permission(doc, ptype=None, user=None, debug=False):
	# Frappe v16: returning a falsy value DENIES, so always return True/False.
	if ptype not in WRITE_PTYPES:
		return True
	user = user or frappe.session.user
	if _is_admin(user):
		return True
	for_user = doc.get("for_user") if hasattr(doc, "get") else None
	return bool(for_user) and for_user == user


def guard_workspace_sidebar(doc, method=None):
	user = frappe.session.user
	if _is_admin(user):
		return
	before = doc.get_doc_before_save() if not doc.is_new() else None
	owns_now = doc.for_user == user
	owned_before = before is None or before.for_user == user
	if not (owns_now and owned_before):
		frappe.throw(
			_("Only Workspace Managers can change the shared workspace sidebar."),
			frappe.PermissionError,
		)


# ---------------------------------------------------------------------------
# 6.2 / 6.5  S3 private file access with object-level authorization
# ---------------------------------------------------------------------------
SAFE_INLINE = {
	"png": "image/png",
	"jpg": "image/jpeg",
	"jpeg": "image/jpeg",
	"webp": "image/webp",
	"pdf": "application/pdf",
}


def _s3_key_from_url(file_url):
	if not file_url or S3_METHOD not in file_url:
		return None
	return (parse_qs(urlparse(file_url).query).get("key") or [None])[0]


def _files_for_key(key):
	names = frappe.get_all("File", filters={"content_hash": key}, pluck="name")
	if names:
		return names
	return [
		f.name
		for f in frappe.get_all(
			"File", filters={"file_url": ["like", f"%{key}%"]}, fields=["name", "file_url"]
		)
		if _s3_key_from_url(f.file_url) == key
	]


@frappe.whitelist()
def generate_file(key=None, file_name=None):
	if frappe.session.user == "Guest":
		raise frappe.PermissionError(_("Login required"))
	if not key:
		frappe.throw(_("Missing file key"))

	# No File record (e.g. deleted from the app) -> refuse. Fixes 6.5 retrieval.
	names = _files_for_key(key)
	if not names:
		raise frappe.DoesNotExistError(_("File not found"))

	file_doc = None
	for name in names:
		d = frappe.get_doc("File", name)
		if not d.is_private or d.has_permission("read"):
			file_doc = d
			break
	if not file_doc:
		raise frappe.PermissionError(_("You are not allowed to access this file"))

	# Serve with a fixed Content-Type; never render HTML/JS inline (helps 6.4).
	ext = (file_doc.file_name or "").rsplit(".", 1)[-1].lower()
	ctype = SAFE_INLINE.get(ext, "application/octet-stream")
	disp = "inline" if ext in SAFE_INLINE else "attachment"
	safe_name = (file_doc.file_name or "file").replace('"', "").replace("\n", "")

	from frappe_s3_attachment.controller import S3Operations

	s3 = S3Operations()
	expiry = cint(s3.s3_settings_doc.signed_url_expiry_time) or 120
	url = s3.S3_CLIENT.generate_presigned_url(
		"get_object",
		Params={
			"Bucket": s3.BUCKET,
			"Key": key,
			"ResponseContentType": ctype,
			"ResponseContentDisposition": f'{disp}; filename="{safe_name}"',
		},
		ExpiresIn=min(expiry, 300),
	)
	frappe.local.response["type"] = "redirect"
	frappe.local.response["location"] = url


def delete_s3_object(doc, method=None):
	"""On File delete, remove the S3 object too (unless another File still uses it)."""
	url = doc.file_url or ""
	is_s3 = S3_METHOD in url or ".cloudfront.net/" in url or ".amazonaws.com/" in url
	# frappe_s3_attachment stores the S3 key in content_hash for both private and public files
	key = (doc.content_hash or _s3_key_from_url(url)) if is_s3 else None
	if not key:
		return
	if frappe.db.exists("File", {"name": ("!=", doc.name), "content_hash": key}):
		return
	try:
		from frappe_s3_attachment.controller import S3Operations

		S3Operations().delete_from_s3(key)  # honours "Delete From Cloud" setting
	except Exception:
		# Don't block the delete; generate_file already refuses keys with no File record.
		frappe.log_error(frappe.get_traceback(), f"S3 delete failed for {key}")


def cleanup_old_user_image(doc, method=None):
	"""When a profile picture is removed/replaced, delete the old File record."""
	before = doc.get_doc_before_save()
	if not before or not before.user_image or before.user_image == doc.user_image:
		return
	for name in frappe.get_all(
		"File",
		pluck="name",
		filters={
			"file_url": before.user_image,
			"attached_to_doctype": "User",
			"attached_to_name": doc.name,
		},
	):
		frappe.delete_doc("File", name, ignore_permissions=True)


# ---------------------------------------------------------------------------
# 6.3  IDOR helper for teceze.api.* employee methods
# ---------------------------------------------------------------------------
def get_own_employee():
	return frappe.db.get_value("Employee", {"user_id": frappe.session.user}, "name")


def resolve_employee(requested=None, self_only=False, allow_all_for_admin=False):
	"""Return the employee the caller is allowed to act on.

	- No employee given -> the caller's own Employee.
	- Own employee      -> allowed.
	- Other employee    -> allowed only if the caller has read permission on that
	                       Employee (same rule as the standard REST API), and never
	                       when self_only=True.
	- allow_all_for_admin: a System Manager with no Employee and no request gets None
	                       (meaning "all"), preserving the existing admin behaviour.
	"""
	own = get_own_employee()
	if not requested:
		if own:
			return own
		if allow_all_for_admin and _is_admin():
			return None
		frappe.throw(_("Employee is not mapped to this user."), frappe.PermissionError)

	if requested == own:
		return own
	if self_only and frappe.session.user != "Administrator":
		raise frappe.PermissionError(_("You can only perform this action for yourself."))
	if not frappe.db.exists("Employee", requested) or not frappe.has_permission(
		"Employee", "read", doc=requested
	):
		raise frappe.PermissionError(_("You are not allowed to access this employee."))
	return requested


# ---------------------------------------------------------------------------
# 6.6  Profile web form returns only safe fields
# ---------------------------------------------------------------------------
SAFE_USER_FIELDS = (
	"name", "email", "first_name", "middle_name", "last_name", "full_name",
	"user_image", "phone", "mobile_no", "language", "time_zone",
)


@frappe.whitelist(allow_guest=True)
def web_form_accept(web_form, data, docname=None, for_payment=False):
	# Chain to the payments app override when installed (it also overrides accept),
	# otherwise to core. Both keep their own permission checks and rate limits.
	if "payments" in frappe.get_installed_apps():
		from payments.overrides.payment_webform import accept

		doc = accept(web_form, data, docname=docname, for_payment=for_payment)
	else:
		from frappe.website.doctype.web_form.web_form import accept

		doc = accept(web_form, data)
	if getattr(doc, "doctype", None) == "User":  # may also be a payment URL string
		out = {f: doc.get(f) for f in SAFE_USER_FIELDS}
		out["doctype"] = "User"
		return out
	return doc


# ---------------------------------------------------------------------------
# 6.7  Rate limiting for password changes
# ---------------------------------------------------------------------------
MAX_USER_FAILS = 5
MAX_IP_FAILS = 20
WINDOW = 15 * 60


def _pwd_keys(ident):
	return (f"pwd_fail:user:{ident}", f"pwd_fail:ip:{getattr(frappe.local, 'request_ip', None)}")


def check_password_rate_limit(ident):
	user_key, ip_key = _pwd_keys(ident)
	if cint(frappe.cache.get_value(user_key)) >= MAX_USER_FAILS or cint(
		frappe.cache.get_value(ip_key)
	) >= MAX_IP_FAILS:
		frappe.local.response.http_status_code = 429
		frappe.throw(
			_("Too many failed attempts. Please try again in 15 minutes."),
			frappe.TooManyRequestsError,
		)


def record_password_failure(ident):
	for k in _pwd_keys(ident):
		frappe.cache.set_value(k, cint(frappe.cache.get_value(k)) + 1, expires_in_sec=WINDOW)


def clear_password_failures(ident):
	frappe.cache.delete_value(_pwd_keys(ident)[0])


@frappe.whitelist(allow_guest=True, methods=["POST"])
def update_password(new_password, logout_all_sessions=0, key=None, old_password=None):
	from frappe.core.doctype.user.user import update_password as core_update_password

	ident = frappe.session.user if frappe.session.user != "Guest" else f"key:{(key or '')[:64]}"
	check_password_rate_limit(ident)
	try:
		result = core_update_password(
			new_password=new_password,
			logout_all_sessions=logout_all_sessions,
			key=key,
			old_password=old_password,
		)
	except frappe.AuthenticationError:
		record_password_failure(ident)
		raise
	if frappe.local.response.get("http_status_code") == 410:  # bad / expired reset key
		record_password_failure(ident)
	else:
		clear_password_failures(ident)
	return result
