# apps/teceze/teceze/esign/service.py
import frappe
from frappe.utils import add_days, get_url, now_datetime
from frappe.utils.file_manager import save_file

from teceze.esign.email import EmailService
from teceze.esign.pdf import PDFService
from teceze.esign.token import TokenService
from teceze.esign.validators import ESignValidator

# (document_type, print format)  -> ovvonnukkum thani E-Sign Request
DOCUMENTS = [
    ("Offer Letter", "Teceze Offer Letter - new"),
    ("NDA", "Teceze NDA - New"),
    ("Terms of Employment", "Teceze Terms Of Employment - new"),
]


class ESignService:
    def create_request(self, job_offer):
        job_offer_doc = frappe.get_doc("Job Offer", job_offer)
        ESignValidator.validate_new_request(job_offer_doc.name)

        requests = []
        for document_type, print_format in DOCUMENTS:
            token = TokenService.generate()
            encrypted_token = TokenService.encrypt(token)
            signing_url = f"{get_url()}/e-sign-document/new?key={encrypted_token}"

            req = frappe.new_doc("E-Sign Request")
            req.job_offer = job_offer_doc.name
            req.job_applicant = job_offer_doc.job_applicant
            req.applicant_name = job_offer_doc.applicant_name
            req.applicant_email = job_offer_doc.applicant_email
            req.document_type = document_type
            req.token = token
            req.signing_url = signing_url
            req.status = "Pending"
            req.requested_on = now_datetime()
            req.expires_on = add_days(now_datetime(), 7)
            req.insert(ignore_permissions=True)

            pdf = PDFService.generate_pdf(
                doctype="Job Offer",
                docname=job_offer_doc.name,
                print_format=print_format,
            )
            file_doc = save_file(
                fname=f"{job_offer_doc.name}_{document_type.replace(' ', '_')}.pdf",
                content=pdf,
                dt="E-Sign Request",
                dn=req.name,
                is_private=1,
            )
            req.original_document = file_doc.file_url
            req.save(ignore_permissions=True)
            requests.append(req)

        EmailService.send_requests(requests)
        return requests[0]  # pazhaya code .name use panna break aagaadhu (first request)
