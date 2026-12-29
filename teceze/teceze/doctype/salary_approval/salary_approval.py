import math

import frappe
from frappe.model.document import Document
from frappe.utils import flt
from frappe.model.workflow import apply_workflow


OFFER_MAIL = """
<p>Hi <b>{{ doc.applicant_name }}</b>,</p>
<p>Greetings from Teceze!</p>
<p>The below mentioned is your conditional employment offer at Teceze for the role of <b>{{ doc.designation }}</b> in <b>Chennai</b>.</p>
<p>Kindly confirm your acceptance to this offer by proposing your <b>Date of Joining</b> via email and by providing the <b>resignation email</b> from your current organization.</p>
<p>Your failure to accept this offer within 3 days may lead to a presumption that you are not interested in working in the company, and the offer will stand revoked automatically at the sole discretion of the company.</p>
<p>You will be asked to sign agreements like confidentiality, nondisclosure, and employment agreement at the beginning of your employment. Please feel free to contact us via email or phone if you have any questions.</p>
<p>Your <b>Total CTC / Annual compensation package including all benefits will be {{ frappe.utils.fmt_money(doc.ctc, precision=2, currency="INR") }}</b> per Annum.</p>
<p>Please find attached your CTC Offer Letter for your reference.</p>
<p>Regards,</p>
<p><b>HR Team</b><br>Teceze Consultancy Services Private Limited</p>
"""

class SalaryApproval(Document):
    def on_update(self):
        self.update_job_applicant()
        self.send_offer_mail()

    def update_job_applicant(self):
        if not self.applicant or not self.has_value_changed("workflow_state"):
            return

        new_state = {
            "Pending Approval": "Initiate CTC Discussion",
            "Approved": "CTC Offer Sent to Applicant",
        }.get(self.workflow_state)

        if not new_state:
            return

        current = frappe.db.get_value(
            "Job Applicant", self.applicant, "workflow_state"
        )

        # Munnadi poana applicant-a thirumba maatha koodadhu
        if current == new_state or current not in (
            "Supporting Documents Verified",
            "Initiate CTC Discussion",
        ):
            return

        frappe.db.set_value(
            "Job Applicant",
            self.applicant,
            {
                "status": new_state,
                "workflow_state": new_state,
            },
        )

        # Activity log-ku
        frappe.get_doc("Job Applicant", self.applicant).add_comment(
            "Workflow", new_state
        )

        frappe.publish_realtime(
            "doc_update",
            {"doctype": "Job Applicant", "name": self.applicant},
            doctype="Job Applicant",
            docname=self.applicant,
            after_commit=True,
        )
    def send_offer_mail(self):
            if not self.has_value_changed("workflow_state") or self.workflow_state != "Approved":
                return

            if not self.email:
                frappe.msgprint("Email ID illa, offer mail pogala")
                return

            frappe.sendmail(
                recipients=[self.email],
                subject="Employment Offer Letter - Teceze",
                message=frappe.render_template(OFFER_MAIL, {"doc": self}),
                attachments=[frappe.attach_print(
                    self.doctype,
                    self.name,
                    print_format="Salary Approval",
                    file_name=f"{self.name}_Offer_Letter",
                )],
                reference_doctype=self.doctype,
                reference_name=self.name,
            )


MEDICAL = 15000
TRAVELLING = 1500
FOOD = 1200


def rnd(value):
    return math.floor(value + 0.5)


@frappe.whitelist()
def calculate_salary(ctc, variable_percent=0, calculation_type="Above 25K"):
    ctc = flt(ctc)
    variable = rnd(ctc * flt(variable_percent) / 100)
    amount = ctc - variable - MEDICAL

    # 12% PF formula: gross rounded up to the next 50
    gross = math.ceil(amount / 1.09 / 50) * 50
    monthly_gross = rnd(gross / 12)
    basic = rnd(monthly_gross * 0.5)
    hra = rnd(basic * 0.5)

    if basic + hra < 25000:
        pf = math.floor((basic + hra) * 0.12)
    else:
        # fixed PF
        pf = 3000
        gross = amount - pf * 12
        monthly_gross = rnd(gross / 12)
        basic = rnd(monthly_gross * 0.5)
        hra = rnd(basic * 0.5)

    fixed = math.ceil(gross / 12) - basic - hra - TRAVELLING - FOOD

    rows = [
        ("Basic", "B", "Earning", basic),
        ("House Rent Allowance", "HRA", "Earning", hra),
        ("Travelling Allowance", "TA", "Earning", TRAVELLING),
        ("Food Allowance", "FA", "Earning", FOOD),
        ("Fixed Allowance", "FXA", "Earning", fixed),
        ("Employee PF", "EPF", "Deduction", pf),
    ]

    return {
        "yearly_variable": variable,
        "gross_salary": gross,
        "monthly_ctc": rnd(ctc / 12),
        "monthly_gross": monthly_gross,
        "monthly_variable": rnd(variable / 12),
        "net_pay": monthly_gross - pf,
        "annual_medical_insurance": MEDICAL,
        "custom_pf_employer_contribution": pf * 12,
        "custom_mon_variable": rnd(variable / 12),
        "custom_year_medical_insurance": rnd(MEDICAL / 12),
        "salary_components": [
            {
                "salary_component": name,
                "abbreviation": abbr,
                "type": kind,
                "monthly_amount": value,
                "yearly_amount": value * 12,
            }
            for name, abbr, kind, value in rows
        ],
    }