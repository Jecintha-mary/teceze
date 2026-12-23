import frappe
from teceze.security import check_password_rate_limit, record_password_failure, clear_password_failures  # VAPT 6.7
from frappe.utils.password import check_password, update_password
from frappe import _

@frappe.whitelist()
def get_user_role_details():
    if frappe.session.user == "Guest":
        frappe.throw("Unauthorized", frappe.AuthenticationError)

    roles = frappe.get_roles(frappe.session.user)

    # Engineer has higher priority
    if "Engineer" in roles:
        return {
            "role": "Engineer",
            "is_engineer": True,
            "is_employee": False
        }

    if "Employee" in roles:
        return {
            "role": "Employee",
            "is_engineer": False,
            "is_employee": True
        }

    return {
        "role": None,
        "is_engineer": False,
        "is_employee": False
    }

def _is_exempt_admin():
    return (
        frappe.session.user == "Administrator"
        or "System Manager" in frappe.get_roles()
    )


def enforce_engineer_scope(employee):
    """An engineer may only act on their own Employee record."""

    if _is_exempt_admin():
        return

    if get_user_role_details()["is_engineer"]:

        own = frappe.db.get_value(
            "Employee",
            {"user_id": frappe.session.user},
            "name"
        )

        if employee != own:
            frappe.throw(
                _("You can only access your own record."),
                frappe.PermissionError
            )


def block_engineer():
    """For endpoints that return other people's data."""

    if _is_exempt_admin():
        return

    if get_user_role_details()["is_engineer"]:
        frappe.throw(
            _("This is not available for Engineer users."),
            frappe.PermissionError
        )

@frappe.whitelist()
def get_user_profile():
    try:
        # Check login
        if frappe.session.user == "Guest":
            return {
                "success": False,
                "data": None,
                "statusCode": 401,
                "message": "Unauthorized"
            }
        role_details = get_user_role_details()

        # Get logged-in user
        user = frappe.get_doc("User", frappe.session.user)

        # Get user's first role
        # role = None
        # if user.roles:
        #     role = user.roles[0].role

        return {
            "success": True,
            "data": {
                "id": user.name,
                "name": user.full_name,
                "role": role_details["role"],
                "avatarUrl": user.user_image,
                "activeWorkspace": None,
                "email": user.email,
                "phone": user.phone,
                "department": None,
                "employeeId": None,
                "location": user.location,
                "timezone": user.time_zone,
                "bio": user.bio
            },
            "statusCode": 200,
            "message": "Request processed successfully"
        }

    except Exception as e:
        frappe.log_error(frappe.get_traceback(), "User Profile API")

        return {
            "success": False,
            "data": None,
            "statusCode": 500,
            "message": str(e)
        }


def sync_employee_image(doc, method=None):
    if not doc.user_image:
        image = ""
    else:
        image = doc.user_image

    employees = frappe.get_all(
        "Employee",
        filters={"user_id": doc.name},
        pluck="name"
    )

    for employee in employees:
        frappe.db.set_value(
            "Employee",
            employee,
            "image",
            image,
            update_modified=False
        )

@frappe.whitelist()
def change_password(currentPassword, newPassword):
    try:
        # Check login
        if frappe.session.user == "Guest":
            return {
                "success": False,
                "data": None,
                "statusCode": 401,
                "message": "Unauthorized"
            }

        user = frappe.session.user
        check_password_rate_limit(user)  # VAPT 6.7

        # Verify current password
        try:
            check_password(user, currentPassword)
        except frappe.AuthenticationError:
            record_password_failure(user)
            raise
        clear_password_failures(user)

        # Update password
        update_password(user, newPassword)

        frappe.db.commit()

        return {
            "success": True,
            "data": None,
            "statusCode": 200,
            "message": "Request processed successfully"
        }

    except frappe.TooManyRequestsError:
        return {
            "success": False,
            "data": None,
            "statusCode": 429,
            "message": "Too many failed attempts. Please try again in 15 minutes."
        }

    except frappe.AuthenticationError:
        return {
            "success": False,
            "data": None,
            "statusCode": 400,
            "message": "Current password is incorrect"
        }

    except Exception as e:
        frappe.log_error(frappe.get_traceback(), "Change Password API")

        return {
            "success": False,
            "data": None,
            "statusCode": 500,
            "message": str(e)
        }