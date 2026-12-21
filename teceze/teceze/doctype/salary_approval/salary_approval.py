# Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
# For license information, please see license.txt

import ast

import frappe
from frappe.model.workflow import apply_workflow
from frappe.model.document import Document
from frappe.utils import flt, now_datetime
from hrms.payroll.utils import (
    COMPONENT_EVAL_GLOBALS,
    _safe_eval,
    sanitize_expression,
)


# TEMPORARY: Only this Salary Structure is supported.
TEMPORARY_SALARY_STRUCTURE = "2026 - Salary Structure"


class SalaryApproval(Document):

    def validate(self):
        old_doc = self.get_doc_before_save()

        # Check whether salary calculation inputs have changed.
        inputs_changed = (
            old_doc
            and (
                flt(old_doc.ctc) != flt(self.ctc)
                or flt(old_doc.variable_percent) != flt(self.variable_percent)
                or old_doc.salary_structure != self.salary_structure
            )
        )

        # Recalculate when inputs change or the child table is empty.
        if self.ctc and self.salary_structure:
            if inputs_changed or not self.salary_components:
                self.calculate_salary_components()

        # Calculate summary fields from the child table.
        self.calculate_salary_summary()

    def calculate_salary_components(self):
        """Evaluate the temporary Salary Structure and populate child rows."""

        ctc = flt(self.ctc)
        variable_percent = flt(self.variable_percent)

        if ctc <= 0:
            frappe.throw("Annual CTC must be greater than zero.")

        if not 0 <= variable_percent <= 100:
            frappe.throw(
                "Variable Percentage must be between 0 and 100."
            )

        if not self.salary_structure:
            frappe.throw("Please select a Salary Structure.")

        # Temporary hardcoded Salary Structure restriction.
        if self.salary_structure != TEMPORARY_SALARY_STRUCTURE:
            frappe.throw(
                f"Currently, only '{TEMPORARY_SALARY_STRUCTURE}' "
                "is supported for Salary Approval."
            )

        structure = frappe.get_doc(
            "Salary Structure",
            TEMPORARY_SALARY_STRUCTURE
        )

        if structure.docstatus != 1 or structure.is_active != "Yes":
            frappe.throw(
                "The configured Salary Structure must be active and submitted."
            )

        if not (
            structure.earnings
            or structure.deductions
            or structure.employer_contributions
        ):
            frappe.throw(
                "The configured Salary Structure has no salary components."
            )

        # Calculate fixed and variable CTC.
        yearly_variable = round(ctc * variable_percent / 100)
        fixed_ctc = ctc - yearly_variable
        monthly_fixed_ctc = fixed_ctc / 12
        monthly_variable = yearly_variable / 12

        # Evaluate all Salary Structure components.
        components = self.get_salary_components(
            structure,
            monthly_fixed_ctc,
            monthly_variable,
        )

        # Replace existing component rows after successful calculation.
        self.set("salary_components", [])

        for component in components:
            row = self.append("salary_components", {})

            row.salary_component = component["salary_component"]
            row.abbreviation = component["abbreviation"]
            row.type = component["type"]
            row.monthly_amount = component["monthly_amount"]
            row.yearly_amount = component["yearly_amount"]

        self.yearly_variable = yearly_variable
        self.monthly_ctc = round(ctc / 12)
        self.monthly_variable = round(monthly_variable)

    def get_salary_components(
        self,
        structure,
        monthly_fixed_ctc,
        monthly_variable,
    ):
        """Evaluate earnings, deductions and employer contributions."""

        # Temporary hardcoded formula variables.
        # These values are supplied to the Salary Structure formulas.
        data = {
            "base": flt(monthly_fixed_ctc),
            "custom_variable": flt(monthly_variable),
            "variable": flt(monthly_variable),

            # Temporary values until actual business rules are implemented.
            "custom_fixed_allowance": 0,
            "custom_pt_value": 0,
            "custom_variable_pay": flt(monthly_variable),

            "variable_percent": flt(self.variable_percent),
            "gross_pay": 0,
        }

        result = []

        def evaluate_table(component_type, rows):
            """Evaluate a component table and store abbreviations."""

            components = []

            for row in rows:

                if not row.salary_component:
                    frappe.throw(
                        f"A component is missing in the "
                        f"{component_type} table of Salary Structure "
                        f"'{structure.name}'."
                    )

                amount = self.evaluate_component(row, data)

                # Make the calculated abbreviation available
                # to subsequent component formulas.
                if row.abbr:
                    if row.abbr in data:
                        frappe.throw(
                            f"Duplicate or reserved abbreviation "
                            f"'{row.abbr}' found for component "
                            f"'{row.salary_component}' in Salary Structure "
                            f"'{structure.name}'."
                        )

                    data[row.abbr] = amount

                components.append({
                    "salary_component": row.salary_component,
                    "abbreviation": row.abbr,
                    "type": component_type,
                    "monthly_amount": amount,
                    "yearly_amount": amount * 12,
                })

            return components

        # Step 1: Calculate Earnings.
        earnings = evaluate_table(
            "Earning",
            structure.earnings
        )
        result.extend(earnings)

        # Step 2: Calculate gross pay.
        for row, component in zip(structure.earnings, earnings):

            if (
                not getattr(row, "statistical_component", 0)
                and not getattr(row, "do_not_include_in_total", 0)
            ):
                data["gross_pay"] += flt(
                    component["monthly_amount"]
                )

        # Step 3: Calculate Deductions.
        deductions = evaluate_table(
            "Deduction",
            structure.deductions
        )
        result.extend(deductions)

        # Step 4: Calculate Employer Contributions.
        employer_contributions = evaluate_table(
            "Employer Contribution",
            structure.employer_contributions
        )
        result.extend(employer_contributions)

        return result

    def validate_formula_variables(
        self,
        expression,
        row,
        data,
        expression_type
    ):
        """Check expression syntax and identify undefined variables."""

        try:
            clean_expression = sanitize_expression(expression)

            parsed_expression = ast.parse(
                clean_expression,
                mode="eval"
            )

        except Exception as e:
            frappe.throw(
                f"Invalid {expression_type} for Salary Component "
                f"'{frappe.utils.escape_html(row.salary_component)}'.<br>"
                f"Expression: "
                f"{frappe.utils.escape_html(expression)}<br>"
                f"Reason: {frappe.utils.escape_html(str(e))}"
            )

        available_variables = (
            set(data.keys())
            | set(COMPONENT_EVAL_GLOBALS.keys())
        )

        used_variables = {
            node.id
            for node in ast.walk(parsed_expression)
            if isinstance(node, ast.Name)
        }

        missing_variables = used_variables - available_variables

        if missing_variables:
            missing = ", ".join(sorted(missing_variables))

            frappe.throw(
                "<b>Salary Structure Configuration Error</b><br><br>"
                f"Component: "
                f"{frappe.utils.escape_html(row.salary_component)}<br>"
                f"Expression: "
                f"{frappe.utils.escape_html(expression)}<br>"
                f"Undefined variable(s): "
                f"{frappe.utils.escape_html(missing)}<br><br>"
                "Please check the Salary Structure configuration."
            )

        return clean_expression

    def evaluate_component(self, row, data):
        """Validate and evaluate a single Salary Structure component."""

        condition = row.condition

        # Step 1: Evaluate component condition.
        if condition:

            condition_expression = self.validate_formula_variables(
                condition,
                row,
                data,
                "condition"
            )

            try:
                condition_result = _safe_eval(
                    condition_expression,
                    COMPONENT_EVAL_GLOBALS.copy(),
                    data,
                )

                if not condition_result:
                    return 0

            except Exception as e:
                frappe.throw(
                    f"Unable to evaluate condition for Salary Component "
                    f"'{frappe.utils.escape_html(row.salary_component)}'."
                    f"<br>Condition: "
                    f"{frappe.utils.escape_html(condition)}"
                    f"<br>Reason: "
                    f"{frappe.utils.escape_html(str(e))}"
                )

        # Step 2: Evaluate formula-based component.
        if row.amount_based_on_formula:

            if not row.formula:
                frappe.throw(
                    f"Formula is missing for Salary Component "
                    f"'{frappe.utils.escape_html(row.salary_component)}'."
                )

            formula = self.validate_formula_variables(
                row.formula,
                row,
                data,
                "formula"
            )

            try:
                amount = _safe_eval(
                    formula,
                    COMPONENT_EVAL_GLOBALS.copy(),
                    data,
                )

                return flt(amount)

            except Exception as e:
                frappe.throw(
                    f"Unable to calculate Salary Component "
                    f"'{frappe.utils.escape_html(row.salary_component)}'."
                    f"<br>Formula: "
                    f"{frappe.utils.escape_html(row.formula)}"
                    f"<br>Reason: "
                    f"{frappe.utils.escape_html(str(e))}"
                )

        # Step 3: Use fixed amount when formula is not enabled.
        return flt(row.amount)

    def calculate_salary_summary(self):
        """Calculate summary fields from the editable child table."""

        monthly_earnings = 0
        monthly_deductions = 0

        for row in self.salary_components:

            amount = flt(row.monthly_amount)

            if row.type == "Earning":
                monthly_earnings += amount

            elif row.type == "Deduction":
                monthly_deductions += amount

            # Employer contributions are excluded from employee net pay.
            row.yearly_amount = amount * 12

        self.gross_salary = round(monthly_earnings * 12)
        self.monthly_gross = round(monthly_earnings)

        self.net_pay = round(
            monthly_earnings - monthly_deductions
        )

        if self.ctc:
            self.monthly_ctc = round(flt(self.ctc) / 12)

            self.yearly_variable = round(
                flt(self.ctc) * flt(self.variable_percent) / 100
            )

            self.monthly_variable = round(
                self.yearly_variable / 12
            )

    def sync_job_applicant_status(self):
        """Update Job Applicant workflow after Salary Approval."""

        if not self.applicant:
            frappe.throw("Job Applicant is not linked.")

        applicant = frappe.get_doc("Job Applicant", self.applicant)

        if applicant.workflow_state == "CTC Offer Sent to Applicant":
            return

        if applicant.workflow_state != "Initiate CTC Discussion":
            frappe.throw(
                "Job Applicant must be at Initiate CTC Discussion."
            )

        apply_workflow(applicant, "CTC Discussion Approved")

    def on_update(self):
        old_doc = self.get_doc_before_save()

        if (
            self.workflow_state == "Approved"
            and old_doc
            and old_doc.workflow_state != "Approved"
        ):
            self.sync_job_applicant_status()

            if not self.offer_email_sent:
                self.send_offer_email()
    def after_insert(self):
        if not self.applicant:
            return

        applicant = frappe.get_doc("Job Applicant", self.applicant)

        if applicant.workflow_state == "Supporting Documents Verified":
            apply_workflow(applicant, "Initiate CTC Discussion")

    def send_offer_email(self):
        """Generate the offer PDF and email it to the applicant."""

        if not self.email:
            frappe.throw("Applicant email address is missing.")

        applicant_name = frappe.utils.escape_html(
            self.applicant_name or "Applicant"
        )

        designation = frappe.utils.escape_html(
            self.designation or ""
        )

        city = frappe.utils.escape_html(
            self.city or ""
        )

        ctc = self.get_formatted("ctc")

        # Generate the CTC Offer Letter PDF.
        pdf_content = frappe.get_print(
            "Salary Approval",
            self.name,
            print_format="CTC Offer Letter",
            as_pdf=True
        )

        message = f"""
            <p>Hi <strong>{applicant_name}</strong>,</p>

            <p>Greetings from Teceze!</p>

            <p>
                The below mentioned is your conditional employment offer
                at Teceze for the role of
                <strong>{designation}</strong>
                in <strong>{city}</strong>.
            </p>

            <p>
                Kindly confirm your acceptance to this offer by proposing
                your <strong>Date of Joining</strong> via email and by
                providing the <strong>resignation email</strong> from your
                current organization.
            </p>

            <p>
                Your failure to accept this offer within 3 days may lead
                to a presumption that you are not interested in working
                in the company, and the offer will stand revoked
                automatically at the sole discretion of the company.
            </p>

            <p>
                You will be asked to sign agreements like confidentiality,
                nondisclosure, and employment agreement at the beginning
                of your employment. Please feel free to contact us via
                email or phone if you have any questions.
            </p>

            <p>
                Your <strong>Total CTC / Annual compensation package
                including all benefits will be {ctc}</strong>
                per Annum.
            </p>

            <p>
                Please find attached your CTC Offer Letter for your reference.
            </p>

            <p>
                Regards,<br><br>
                <strong>HR Team</strong><br>
                Teceze Consultancy Pvt. Ltd.
            </p>
        """

        frappe.sendmail(
            recipients=[self.email],
            subject="Employment Offer Letter - Teceze",
            message=message,
            attachments=[{
                "fname": f"{self.name}_Offer_Letter.pdf",
                "fcontent": pdf_content
            }],
            reference_doctype="Salary Approval",
            reference_name=self.name
        )

        self.db_set(
            "offer_email_sent",
            1,
            update_modified=False
        )

        self.db_set(
            "offer_email_sent_on",
            now_datetime(),
            update_modified=False
        )


# -------------------------------------------------------------------
# WHITELISTED API: Calculate salary for client-side preview.
# This function is outside the SalaryApproval class.
# -------------------------------------------------------------------

@frappe.whitelist()
def calculate_salary(ctc, variable_percent, salary_structure):
    """Calculate salary components for the client-side preview."""

    ctc = flt(ctc)
    variable_percent = flt(variable_percent)

    if ctc <= 0:
        frappe.throw("Annual CTC must be greater than zero.")

    if not 0 <= variable_percent <= 100:
        frappe.throw(
            "Variable Percentage must be between 0 and 100."
        )

    if not salary_structure:
        frappe.throw("Please select a Salary Structure.")

    # Temporary hardcoded Salary Structure restriction.
    if salary_structure != TEMPORARY_SALARY_STRUCTURE:
        frappe.throw(
            f"Currently, only '{TEMPORARY_SALARY_STRUCTURE}' "
            "is supported for Salary Approval."
        )

    # Check whether the user can read the configured Salary Structure.
    frappe.has_permission(
        "Salary Structure",
        "read",
        TEMPORARY_SALARY_STRUCTURE,
        throw=True
    )

    doc = frappe.new_doc("Salary Approval")

    doc.ctc = ctc
    doc.variable_percent = variable_percent
    doc.salary_structure = TEMPORARY_SALARY_STRUCTURE

    doc.calculate_salary_components()
    doc.calculate_salary_summary()

    return {
        "yearly_variable": doc.yearly_variable,
        "gross_salary": doc.gross_salary,
        "monthly_ctc": doc.monthly_ctc,
        "monthly_gross": doc.monthly_gross,
        "monthly_variable": doc.monthly_variable,
        "net_pay": doc.net_pay,
        "salary_components": [
            {
                "salary_component": row.salary_component,
                "abbreviation": row.abbreviation,
                "type": row.type,
                "monthly_amount": row.monthly_amount,
                "yearly_amount": row.yearly_amount,
            }
            for row in doc.salary_components
        ],
    }


# -------------------------------------------------------------------
# WHITELISTED API: Create Salary Approval from the HR dialog.
# This function is outside the SalaryApproval class.
# -------------------------------------------------------------------

@frappe.whitelist()
def create_salary_approval(applicant, ctc, variable_percent):
    """Create a Salary Approval record using the dialog inputs."""

    if not applicant:
        frappe.throw("Job Applicant is required.")

    if not frappe.db.exists("Job Applicant", applicant):
        frappe.throw("Invalid Job Applicant.")

    # Check whether the user can create Salary Approval.
    frappe.has_permission(
        "Salary Approval",
        "create",
        throw=True
    )

    # Prevent duplicate Salary Approval records for the same applicant.
    if frappe.db.exists("Salary Approval", {"applicant": applicant}):
        frappe.throw(
            "Salary Approval already exists for this applicant."
        )

    ctc = flt(ctc)
    variable_percent = flt(variable_percent)

    if ctc <= 0:
        frappe.throw("Annual CTC must be greater than zero.")

    if not 0 <= variable_percent <= 100:
        frappe.throw(
            "Variable Percentage must be between 0 and 100."
        )

    salary_approval = frappe.get_doc({
        "doctype": "Salary Approval",
        "applicant": applicant,
        "ctc": ctc,
        "variable_percent": variable_percent,
        "salary_structure": TEMPORARY_SALARY_STRUCTURE,
        "written_by_applicant": 1
    })

    salary_approval.insert()

    return salary_approval.name
