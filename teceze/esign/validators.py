# apps/teceze/teceze/esign/validators.py
import frappe
from frappe.utils import get_datetime, now_datetime


class ESignValidator:
    @staticmethod
    def validate_new_request(job_offer):
        existing_request = frappe.db.exists(
            "E-Sign Request",
            {
                "job_offer": job_offer,
                "status": ["in", ["Pending", "Email Sent", "Viewed"]],
            },
        )
        if existing_request:
            frappe.throw("An active E-Sign Request already exists for this Job Offer.")

    @staticmethod
    def validate_access(esign_request):
        if esign_request.status == "Signed":
            frappe.throw("This document has already been signed.")
        if esign_request.status == "Cancelled":
            frappe.throw("This signing request has been cancelled.")
        if esign_request.expires_on and now_datetime() > get_datetime(esign_request.expires_on):
            if esign_request.status != "Expired":
                esign_request.status = "Expired"
                esign_request.save(ignore_permissions=True)
            frappe.throw("This signing link has expired.")
