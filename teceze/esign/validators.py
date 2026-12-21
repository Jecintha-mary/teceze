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