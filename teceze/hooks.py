from teceze.api import policy_gate_hooks as _policy_gate

app_name = "teceze"
app_title = "Teceze"
app_publisher = "Teceze Consultancy Pvt. Ltd."
app_description = "Teceze Consultancy Pvt. Ltd."
app_email = "ERP@teceze.com"
app_license = "mit"

# Apps
# ------------------

# required_apps = []

# Each item in the list will be shown as an app in the apps page
# add_to_apps_screen = [
# 	{
# 		"name": "teceze",
# 		"logo": "/assets/teceze/logo.png",
# 		"title": "Teceze",
# 		"route": "/teceze",
# 		"has_permission": "teceze.api.permission.has_app_permission"
# 	}
# ]

# Includes in <head>
# ------------------

# include js, css files in header of desk.html
# app_include_css = "/assets/teceze/css/teceze.css"
# app_include_js ="/assets/teceze/js/teceze.js"
	

# include js, css files in header of web template
# web_include_css = "/assets/teceze/css/teceze.css"


# include custom scss in every website theme (without file extension ".scss")
# website_theme_scss = "teceze/public/scss/website"


# include js, css files in header of web form
#webform_include_js = {"doctype": "public/css/doctype.js"}
# webform_include_css = {"doctype": "public/css/doctype.css"}

# include js in page
# page_js = {"page" : "public/js/file.js"}

# include js in doctype views
# doctype_js = {"doctype" : "public/js/doctype.js"}
# doctype_list_js = {"doctype" : "public/js/doctype_list.js"}
# doctype_tree_js = {"doctype" : "public/js/doctype_tree.js"}
# doctype_calendar_js = {"doctype" : "public/js/doctype_calendar.js"}
# def _policy_gate_asset(path):
#     """URL of a policy gate file with its last-modified time added, so browsers
#     load the new file after every update instead of a cached old copy."""
#     import os

#     try:
#         version = int(os.path.getmtime(os.path.join(os.path.dirname(__file__), "public", path)))
#     except OSError:
#         return f"/assets/teceze/{path}"
#     return f"/assets/teceze/{path}?v={version}"


app_include_css = [
    "/assets/teceze/css/custom.css",
    *_policy_gate.APP_INCLUDE_CSS, # styles for the policies screen
     "/assets/teceze/css/lead_lightning.css"
]

# Script for the policies screen (shows it and stops users from leaving it)
app_include_js = [*_policy_gate.APP_INCLUDE_JS]

override_whitelisted_methods = {
    "erpnext.crm.doctype.lead.lead.make_quotation":
        "teceze.teceze.overrides.leaditems.make_quotation"
}
doctype_js = {
    "Employee" : ["public/js/employee.js"],
	"Attendance Request": ["public/js/attendance_request.js"],
    "Attendance": ["public/js/attendance.js"],
    "Leave Application" : ["public/js/leave_application.js"],
    "Opportunity" : ["public/js/oppurtunity.js"],
	"Project" : ["public/js/project.js"],
	"Quotation" : ["public/js/quotation.js"],
	"Salary Structure Assignment" : ["public/js/salary_structure_assignment.js"],
	"Timesheet" : ["public/js/timesheet.js"],
    "Lead" : ["public/js/lead.js"],
    "Compensatory Leave Request" : ["public/js/compensatory_leave_request.js"],
    "Shift Request" : ["public/js/shift_request.js"],
    "Leave Encashment" : ["public/js/leave_encashment.js"],
    # "Job Requisition" : ["public/js/job_requisition.js"],
    # "Job Opening": ["public/js/job_opening.js"],
    # "Job Applicant": ["public/js/job_applicant.js"],
    # "Ats Score Configuration": ["public/js/ats_score_configuration.js"],
    # "Interview": ["public/js/interview.js"],
    # "Job Offer": ["public/js/job_offer.js"],
    # "Offer Request": ["public/js/offer_request.js"],
    "Employee Separation": ["public/js/employee_separation.js"],

    

}
doctype_list_js = {
	"Attendance Request" : ["public/js/attendance_request_list.js"],
    "Lead" : ["public/js/lead_list.js"],
    "Opportunity":["public/js/opportunity_list.js"],
    # "Job Applicant":["public/js/job_applicant_list.js"],
    # "Job Requisition": ["public/js/job_requisition_list.js"],
    # "Job Opening": ["public/js/job_opening_list.js"],
    "Shift Request":["public/js/shift_request_list.js"],
    "Shift Request":["public/js/shift_request_list.js"],
    #  "Sales Order":["public/js/sales_order.js"],

}

doc_events = {
	"Employee": {
        "autoname": ["teceze.teceze.overrides.employee.autoname"],
		"validate": ["teceze.teceze.overrides.employee.validate"],
        "onload": ["teceze.teceze.overrides.employee.onload"],
		"on_update": "teceze.teceze.overrides.employee.on_update",
        "after_insert": ["teceze.teceze.overrides.employee.after_insert"],
    },
    "Leave Ledger Entry": {
        "after_insert": ["teceze.teceze.overrides.leave_ledger_entry.after_insert"],
    },
	# "Sales Order": {
    # "on_submit": ["teceze.procurement.doctype.procurement_request.procurement_request.update_sales_order"]
	# },
	
	"Attendance Request": {
        "validate": ["teceze.api.attendance_regularization.validate_regularization_limit"],
        "on_submit": ["teceze.api.attendance_regularization.update_attendance_working_hours"]
    },

	# "Job Offer":{
	# 	"validate":"teceze.teceze.overrides.job_offer.validate",
	# 	"on_submit": "teceze.teceze.overrides.job_offer.send_offer_email",
    #     "on_change": "teceze.teceze.overrides.job_offer.sync_job_applicant_status"

	# },
	"Salary Structure Assignment": {
        "validate": ["teceze.teceze.overrides.salary_assignment.validate"]
    },
	"Leave Application": {
        "validate": ["teceze.teceze.overrides.leave_application.validate"]
    },
    "Shift Request": {
    	"before_submit": "teceze.teceze.overrides.shift_request.before_submit",
        "validate": "teceze.teceze.overrides.shift_request.validate",
        "on_submit": "teceze.teceze.overrides.shift_request.recalculate_shift_request_attendance",
       
	},
    "Opportunity": {
        "validate": "teceze.api.clarification.validate_opportunity_clarifications",
        "on_update": "teceze.teceze.overrides.opportunity.send_presales_assessment_notification"

    },
    "Holiday List Assignment": {
        "validate": "teceze.teceze.overrides.holiday_list_assignment.validate"
    },
    "Leave Encashment":{
        "validate": "teceze.teceze.overrides.leave_encashment.validate"
    },
    "File": {
		"before_insert": "teceze.teceze.overrides.file_validation.validate_uploaded_file",
	},
    # "Job Opening": {
    #     "on_update": "teceze.teceze.overrides.job_requisition.update_job_requisition_owner"
    # },
    # "Job Requisition": {
    #     "on_update": "teceze.teceze.overrides.job_requisition.create_job_opening"
    # },
    # "Job Applicant": {
    #     "validate": "teceze.teceze.overrides.job_applicant.validate_job_applicant",
    #      "on_update": "teceze.support_documents.service.on_job_applicant_update",
    #     "after_insert": "teceze.teceze.overrides.job_applicant.auto_associate_job_applicant"
    # },
    # "Ats Score Configuration": {
    # "validate": "teceze.teceze.overrides.screening_configuration.validate_screening_criteria"
    # },
    # "Support Documents": {
    # "validate": "teceze.support_documents.service.validate_support_documents",
    # "on_update": "teceze.support_documents.service.on_support_documents_update"
    # },
    # "Interview":{
    #     "on_update": [
    #         "teceze.teceze.overrides.interview.update_job_applicant_status",
    #         "teceze.teceze.overrides.interview.update_teams_for_interview",
    #     ],
    #     "validate": "teceze.teceze.overrides.interview.validate_interview",
    #     "after_insert": "teceze.teceze.overrides.interview.create_teams_for_interview",
    #     # "on_update": "teceze.teceze.overrides.interview.update_teams_for_interview",
    #     # "on_trash": "teceze.teceze.overrides.interview.cancel_teams_on_delete",
    # },
    #  "Offer Request": {
    #     "on_update": "teceze.teceze.overrides.offer_request.sync_job_applicant_status"
    # },
    # "E-Sign Request": {
    #     "on_change": "teceze.esign.esign.sync_job_offer_status"
    # },
    "Employee Separation": {
        "validate": [
            "teceze.teceze.overrides.employee_separation.fetch_reporting_manager_email",
            "teceze.teceze.overrides.employee_separation.calculate_last_working_date",
            "teceze.teceze.overrides.employee_separation.validate_own_resignation",
            "teceze.teceze.overrides.employee_separation.validate_duplicate_resignation",
            "teceze.teceze.overrides.employee_separation.track_resignation_submission",
            "teceze.teceze.overrides.employee_separation.validate_reporting_manager_exists",
            "teceze.teceze.overrides.employee_separation.prevent_self_approval",
            "teceze.teceze.overrides.employee_separation.validate_reporting_manager_fields",
            "teceze.teceze.overrides.employee_separation.validate_hr_fields",
            "teceze.teceze.overrides.employee_separation.validate_exit_interview_submission",
            "teceze.teceze.overrides.employee_separation.validate_final_closure_fields",
            "teceze.teceze.overrides.employee_separation.validate_field_access",
            "teceze.teceze.overrides.employee_separation.validate_department_clearances_completed",
            "teceze.teceze.overrides.employee_separation.set_team_emails",
            "teceze.teceze.overrides.employee_separation.track_state_history",
        ],
        "on_update": [
            "teceze.teceze.overrides.employee_separation.create_department_clearances",
        ],
        "on_trash": "teceze.teceze.overrides.employee_separation.delete_separation_clearances",
    },
    "IT Clearance": {
        "validate": [
            "teceze.teceze.overrides.employee_separation.set_team_emails",
        ],
         "on_update": ["teceze.teceze.overrides.employee_separation.track_clearance_completion"
        ],
        "after_insert":["teceze.teceze.overrides.employee_separation.link_clearance_to_separation"],
    },
    "Finance Clearance": {
        "validate": ["teceze.teceze.overrides.employee_separation.set_team_emails",
                     "teceze.teceze.overrides.employee_separation.prevent_completed_clearance_edit",
        ],
        "on_update": ["teceze.teceze.overrides.employee_separation.track_clearance_completion"
        ],
        "after_insert": ["teceze.teceze.overrides.employee_separation.link_clearance_to_separation"],
    },

    "Lead": {
            "validate": ["teceze.teceze.overrides.lead.validate"],
        },
}
override_doctype_class = {
    "Shift Request": "teceze.teceze.overrides.shift_request.CustomShiftRequest",
    "Leave Encashment": "teceze.teceze.overrides.leave_encashment.CustomLeaveEncashment",
        "Opportunity": "teceze.teceze.overrides.opportunity.CustomOpportunity",
        # "Job Opening": "teceze.teceze.overrides.job_opening.CustomJobOpening",
        "Lead": "teceze.teceze.overrides.lead.CustomLead",



}


extend_doctype_class = {
    "Salary Slip": [
        "teceze.teceze.overrides.salary_slip.CustomSalarySlip"
    ],
    "Attendance Request": [
        "teceze.teceze.overrides.attendance_regularization.CustomAttendanceRequest"
    ]
	
}
doctype_tree_js = {
    "Lead": "public/js/lead_tree.js"
}
# Svg Icons
# ------------------
# include app icons in desk
# app_include_icons = "teceze/public/icons.svg"

# Home Pages
# ----------

# application home page (will override Website Settings)
# home_page = "login"

# website user home page (by Role)
# role_home_page = {
# 	"Role": "home_page"
# }

# Generators
# ----------

# automatically create page for each record of this doctype
# website_generators = ["Web Page"]

# automatically load and sync documents of this doctype from downstream apps
# importable_doctypes = [doctype_1]

# Jinja
# ----------

# add methods and filters to jinja environment
# jinja = {
# 	"methods": "teceze.utils.jinja_methods",
# 	"filters": "teceze.utils.jinja_filters"
# }

# Installation
# ------------

# before_install = "teceze.install.before_install"
# after_install = "teceze.install.after_install"

# Uninstallation
# ------------

# before_uninstall = "teceze.uninstall.before_uninstall"
# after_uninstall = "teceze.uninstall.after_uninstall"

# Integration Setup
# ------------------
# To set up dependencies/integrations with other apps
# Name of the app being installed is passed as an argument

# before_app_install = "teceze.utils.before_app_install"
# after_app_install = "teceze.utils.after_app_install"

# Integration Cleanup
# -------------------
# To clean up dependencies/integrations with other apps
# Name of the app being uninstalled is passed as an argument

# before_app_uninstall = "teceze.utils.before_app_uninstall"
# after_app_uninstall = "teceze.utils.after_app_uninstall"

# Build
# ------------------
# To hook into the build process

# after_build = "teceze.build.after_build"

# Desk Notifications
# ------------------
# See frappe.core.notifications.get_notification_config

# notification_config = "teceze.notifications.get_notification_config"

# Permissions
# -----------
# Permissions evaluated in scripted ways

# permission_query_conditions = {
# 	"Event": "frappe.desk.doctype.event.event.get_permission_query_conditions",
# }
#

permission_query_conditions = {
    "Opportunity": "teceze.teceze.overrides.sales_permissions.opportunity_query_conditions",
    "Quotation": "teceze.teceze.overrides.sales_permissions.quotation_query_conditions",
    "Lead": "teceze.teceze.overrides.sales_permissions.lead_query_conditions",
    "Ticket": "teceze.dispatch_model.doctype.ticket.ticket.get_ticket_permission_query",
    "FSO Engineer Alignment": "teceze.dispatch_model.doctype.fso_engineer_alignment.fso_engineer_alignment.get_engineer_permission_query",
    "Activity And Sign-Off": "teceze.dispatch_model.doctype.activity_and_sign_off.activity_and_sign_off.get_sign_off_permission_query",
    "Dispatch Payment Request": "teceze.dispatch_model.doctype.dispatch_payment_request.dispatch_payment_request.get_payment_permission_query",
     "User": "teceze.teceze.overrides.user.get_user_permission_query_conditions",
    "Employee Separation":"teceze.teceze.overrides.employee_separation.get_permission_query_conditions",
    "IT Clearance": "teceze.teceze.doctype.it_clearance.it_clearance.get_it_clearance_permission_query",
    "Finance Clearance": "teceze.teceze.doctype.finance_clearance.finance_clearance.get_finance_clearance_permission_query",
    }   


# has_permission = {
# 	"Event": "frappe.desk.doctype.event.event.has_permission",
# }
has_permission = {
    # "User": "teceze.teceze.overrides.permission.user_has_permission",
     "Lead": "teceze.teceze.overrides.sales_permissions.lead_has_permission",
     "Employee Separation": "teceze.teceze.overrides.employee_separation.has_employee_separation_permission",
     
     }

# Document Events
# ---------------
# Hook on document methods and events

# doc_events = {
# 	"*": {
# 		"on_update": "method",
# 		"on_cancel": "method",
# 		"on_trash": "method"
# 	}
# }

# Scheduled Tasks
# ---------------

# scheduler_events = {
# 	"all": [
# 		"teceze.tasks.all"
# 	],
# 	"daily": [
# 		"teceze.tasks.daily"
# 	],
# 	"hourly": [
# 		"teceze.tasks.hourly"
# 	],
# 	"weekly": [
# 		"teceze.tasks.weekly"
# 	],
# 	"monthly": [
# 		"teceze.tasks.monthly"
# 	],
# }

scheduler_events = {
	# "cron": {
       
    # },
     "cron": {
		"10 * * * *": [
			"teceze.teceze.overrides.permission.attendance_for_permission",
            # "teceze.teceze.overrides.employee.allocate_eligible_leaves",
            "teceze.teceze.overrides.attendance.mark_absent_for_rh"
            
		],
           "0 1 * * *": [
            "teceze.teceze.overrides.attendance.update_last_sync_of_checkin"
        ],
           "10 0 * * *": [
               
            "teceze.teceze.overrides.reminder.birthday_reminder.send_birthday_wishes",
			"teceze.teceze.overrides.reminder.work_anniversary_reminder.send_work_anniversary_wishes",
             "teceze.teceze.overrides.employee.allocate_eligible_leaves",
   
			],
       
    },
	"hourly": [
        "teceze.api.employee_attendance.auto_checkout_open_sessions",
       "teceze.teceze.overrides.sales_permissions.Sent_Mail_notification"
    ],
    "daily": [
        "teceze.teceze.overrides.employee.credit_privilege_leave",
        # "teceze.teceze.overrides.employee.expire_comp_off_leave"
    ]
}
# Testing
# -------

# before_tests = "teceze.install.before_tests"

# Extend DocType Class
# ------------------------------
#
# Specify custom mixins to extend the standard doctype controller.
# extend_doctype_class = {
# 	"Task": "teceze.custom.task.CustomTaskMixin"
# }

# Overriding Methods
# ------------------------------
#
# override_whitelisted_methods = {
# 	"frappe.desk.doctype.event.event.get_events": "teceze.event.get_events"
# }
override_whitelisted_methods = {
    "hrms.api.roster.get_events":
        "teceze.teceze.overrides.roaster.get_events"
}
#
# each overriding function accepts a `data` argument;
# generated from the base implementation of the doctype dashboard,
# along with any modifications made in other Frappe apps
# override_doctype_dashboards = {
# 	"Task": "teceze.task.get_dashboard_data"
# }

# exempt linked doctypes from being automatically cancelled
#
# auto_cancel_exempted_doctypes = ["Auto Repeat"]

# Ignore links to specified DocTypes when deleting documents
# -----------------------------------------------------------

# ignore_links_on_delete = ["Communication", "ToDo"]

# Request Events
# ----------------
before_request = [
    "teceze.teceze.overrides.file_validation.validate_upload_request",
     *_policy_gate.BEFORE_REQUEST,  # blocks the app if a user hasn't agreed after the allowed time
]
# before_request = ["teceze.utils.before_request"]
# after_request = ["teceze.utils.after_request"]
# Validate attachments before Frappe processes them (see file_validation.py)
# Job Events
# ----------
# before_job = ["teceze.utils.before_job"]
# after_job = ["teceze.utils.after_job"]

# User Data Protection
# --------------------

# user_data_fields = [
# 	{
# 		"doctype": "{doctype_1}",
# 		"filter_by": "{filter_by}",
# 		"redact_fields": ["{field_1}", "{field_2}"],
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_2}",
# 		"filter_by": "{filter_by}",
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_3}",
# 		"strict": False,
# 	},
# 	{
# 		"doctype": "{doctype_4}"
# 	}
# ]

# Authentication and authorization
# --------------------------------

# auth_hooks = [
# 	"teceze.auth.validate"
# ]

# Automatically update python controller files with type annotations for this app.
# export_python_type_annotations = True

# default_log_clearing_doctypes = {
# 	"Logging DocType Name": 30  # days to retain logs
# }

# Translation
# ------------
# List of apps whose translatable strings should be excluded from this app's translations.
# ignore_translatable_strings_from = []

fixtures = [
	# {
	# "doctype": "Notification",
	# "filters": [{"is_standard":0}]
	# },
	# {
	# "doctype": "Dashboard",
	# "filters": [{"is_standard":0}]
	# },
	# {
	# "doctype": "Dashboard Chart",
	# "filters": [{"is_standard":0}]
	# # },
   	"Custom Field",
   	"Property Setter",
	"Workflow",
   	"Workflow Action Master",
   	"Workflow State",
   	"Role",
   	"Workspace",
	"Print Format",
   	"Custom DocPerm",
   	# "Report",
	# "Number Card",
	# "Web Form",
    # "Web Page",
	"Desktop Icon",
	"Workspace Sidebar",
]




# ---------------------------------------------------------------------------
# VAPT fixes (Pottu.ai report, High/Medium) -- see teceze/security.py
# ---------------------------------------------------------------------------
override_whitelisted_methods.update({
    "frappe_s3_attachment.controller.generate_file": "teceze.security.generate_file",          # 6.2 / 6.5
    "frappe.core.doctype.user.user.update_password": "teceze.security.update_password",        # 6.7
    "frappe.website.doctype.web_form.web_form.accept": "teceze.security.web_form_accept",      # 6.6
})
has_permission["Workspace Sidebar"] = "teceze.security.workspace_sidebar_permission"           # 6.1
doc_events.setdefault("Workspace Sidebar", {}).update({
    "validate": "teceze.security.guard_workspace_sidebar",                                      # 6.1
})
doc_events.setdefault("File", {})["on_trash"] = "teceze.security.delete_s3_object"              # 6.5
doc_events.setdefault("User", {}).update({
    "on_update": [
        "teceze.security.cleanup_old_user_image",
        "teceze.api.user_profile.sync_employee_image"
    ]
})   
