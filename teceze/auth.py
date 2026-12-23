import frappe
from frappe import _


def block_employee_password_login(login_manager):
	"""on_login hook: employees must sign in with Office 365, not a password.

	Runs after the password has been verified. Only password logins carry
	``usr`` in the request; Office 365 (OAuth), email-link and impersonation
	logins do not, so they pass through. Administrator and System Managers
	are exempt so admins cannot lock themselves out.
	"""
	if not frappe.form_dict.get("usr"):
		return

	user = login_manager.user
	if not user or user == "Administrator":
		return

	if not frappe.db.exists("Employee", {"user_id": user, "status": "Active"}):
		return

	if "System Manager" in frappe.get_roles(user):
		return

	frappe.throw(
		_("Employees must sign in with Office 365."),
		frappe.AuthenticationError,
	)
