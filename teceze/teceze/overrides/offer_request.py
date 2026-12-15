# import frappe
# from frappe import _
# from frappe.model.workflow import apply_workflow


# APPLICANT_STATUS = "Offer Request Sent to HR"


# def sync_job_applicant_status(doc, method=None):
#     if not doc.job_applicant:
#         return

#     if doc.workflow_state == "Offer Request" and doc.status != "Offer Request":
#         doc.db_set("status", "Offer Request", update_modified=False)

#     current = frappe.db.get_value("Job Applicant", doc.job_applicant, "workflow_state")
#     if current == APPLICANT_STATUS:
#         return
    
#     frappe.db.set_value(
#         "Job Applicant",
#         doc.job_applicant,
#         {
#             "status": APPLICANT_STATUS,
#             "workflow_state": APPLICANT_STATUS,
#         },
#     )
#     frappe.get_doc("Job Applicant", doc.job_applicant).add_comment(
#         "Workflow", APPLICANT_STATUS
#     )

#     frappe.publish_realtime(
#         "doc_update",
#         {"doctype": "Job Applicant", "name": doc.job_applicant},
#         doctype="Job Applicant",
#         docname=doc.job_applicant,
#     )

# @frappe.whitelist()
# def create_offer_request(applicant, data):
#     data = frappe.parse_json(data)
#     applicant_doc = frappe.get_doc("Job Applicant", applicant)

#     if not frappe.has_permission("Job Applicant", "write", doc=applicant_doc):
#         frappe.throw(_("Not permitted to update this Job Applicant."))

#     if frappe.db.exists("Offer Request", {"job_applicant": applicant}):
#         frappe.throw(_("An Offer Request already exists for this applicant."))

#     offer = frappe.get_doc({
#         "doctype": "Offer Request",
#         **data,
#         "job_applicant": applicant,
#     })
#     offer.insert()

#     # Draft -> Offer Request. on_update hook applicant ah maathum.
#     apply_workflow(offer, "Send Request")

#     return offer.name