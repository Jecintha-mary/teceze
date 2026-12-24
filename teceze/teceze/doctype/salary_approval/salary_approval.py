import math

import frappe
from frappe.model.document import Document
from frappe.utils import flt


class SalaryApproval(Document):
    pass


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