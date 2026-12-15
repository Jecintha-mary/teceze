
# import frappe


# ALLOWED_DOCTYPES = {
#     "Job Opening",
#     "Job Applicant",
# }


# EXCLUDED_FIELD_TYPES = {
#     "Section Break",
#     "Column Break",
#     "Tab Break",
#     "HTML",
#     "Button",
#     "Attach",
#     "Attach Image",
#     "Table",
#     "Fold",
#     "Heading",
#     "Image",
#     "Password",
#     "Read Only",
# }


# EXCLUDED_FIELDS = {
#     "Job Opening": {
#         "workflow_state",
#         "status",
#         "posted_on",
#         "custom_target_date",
#         "custom_number_of_positions",
#         "custom_assigned_recruiter",
#         "custom_job_owner",
#         "custom_hiring_manager",
#         "custom_priority_",
#         "staffing_plan",
#         "planned_vacancies",
#         "job_requisition",
#         "vacancies",
#         "publish",
#         "route",
#         "publish_applications_received",
#         "job_application_route",
#         "custom_pipeline_html",
#         "custom_associated_applicants_html",
#     },

#     "Job Applicant": {
#         "workflow_state",
#         "status",
#         "phone_number",
#         "email_id",
#         "custom_client",
#         "custom_end_client",
#         "custom_project",
#         "custom_assigned_recruiters",
#         "applicant_rating",
#         "resume_attachment",
#         "resume_preview_html",
#         "open_resume_button",
#         "notes",
#         "custom_ats_score",
#         "custom_address",
#         "custom_payment_type",
#         "custom_bgv_status",
#         "custom_reason_for_bgv_hold",
#         "custom_supporting_docs_collected",
#         "custom_signed_offercontract_received",
#         "custom_hr_induction",
#         "custom_microsoft_account_access",
#         "custom_pottu_account_creation",
#         "source",
#         "source_name",
#         "employee_referral",
#         "custom_screening_score",
#         "custom_screening_remarks",
#         "custom_screening_criteria_results",
#         "custom_screening_result",
#         "custom_screened_by",
#         "custom_screened_on",
#         "custom_connection",
#         "custom_status_mapping",
#         "custom_associated_details_html",
#         "custom_associated_records",
#     },
# }


# @frappe.whitelist()
# def get_screening_fields(doctype):
#     if doctype not in ALLOWED_DOCTYPES:
#         frappe.throw("Invalid DocType for Resume Screening.")

#     meta = frappe.get_meta(doctype)
#     excluded_fields = EXCLUDED_FIELDS.get(doctype, set())

#     fields = []

#     for df in meta.fields:
#         if not df.fieldname or not df.label:
#             continue

#         if df.fieldname in excluded_fields:
#             continue

#         if df.fieldtype in EXCLUDED_FIELD_TYPES:
#             continue

#         if df.hidden:
#             continue

#         fields.append({
#             "fieldname": df.fieldname,
#             "label": df.label,
#             "fieldtype": df.fieldtype,
#             "options": df.options or "",
#         })

#     return fields


# @frappe.whitelist()
# def validate_screening_criteria(doc, method=None):
#     criteria = doc.get("screening_criteria") or []

#     enabled_criteria = [
#         row for row in criteria
#         if row.enabled
#     ]

#     if not enabled_criteria:
#         return

#     total = sum(
#         frappe.utils.flt(row.score_percentage)
#         for row in enabled_criteria
#     )

#     if round(total, 2) != 100:
#         frappe.throw(
#             f"Enabled screening criteria must total 100%. "
#             f"Current total: {total:.2f}%"
#         )
