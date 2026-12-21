import frappe
from hrms.payroll.doctype.salary_slip.salary_slip import SalarySlip
from frappe.utils import flt
from frappe.utils import flt, getdate
from frappe.utils.background_jobs import enqueue
import frappe


def get_salary_slip_permission_query_conditions(user=None):

    user = user or frappe.session.user
    roles = set(frappe.get_roles(user))

    # HR and Admin can view all Salary Slips
    if user == "Administrator" or roles.intersection({
        "System Manager",
        "HR Manager"
    }):
        return ""

    employee = frappe.db.get_value(
        "Employee",
        {"user_id": user},
        "name"
    )

    if not employee:
        return "1=0"

    # Employees can view only their own submitted Salary Slips
    return f"""
        `tabSalary Slip`.employee = {frappe.db.escape(employee)}
        AND `tabSalary Slip`.docstatus = 1
    """
class CustomSalarySlip(SalarySlip):

    def validate(self):
        super().validate()
        self.validate_tax_values()
        # self.update_manual_income_tax()

    def validate_tax_values(self):
        assignment = frappe.get_all(
        "Salary Structure Assignment",
        filters={
            "employee": self.employee,
            "docstatus": 1
        },
        fields=[
            "ctc",
            "income_tax_slab",
            "custom_ctc_value",
            "custom_year_variable"
        ],
        order_by="from_date desc",
        limit_page_length=1
        )

        assignment = assignment[0] if assignment else None

        if assignment:
            self.ctc = flt(assignment["custom_ctc_value"])

        taxable_earnings = 0

        for row in self.earnings:
            component = frappe.db.get_value(
                "Salary Component",
                row.salary_component,
                ["exempted_from_income_tax"],
                as_dict=True
            )

            if component and not component.exempted_from_income_tax:
                taxable_earnings += flt(row.amount)

        self.total_earnings = taxable_earnings

        if assignment and assignment.get("income_tax_slab"):
            slab = frappe.db.get_value(
                "Income Tax Slab",
                assignment["income_tax_slab"],
                "standard_tax_exemption_amount"
            )

            self.standard_tax_exemption_amount = flt(slab)

        tax = frappe.db.get_value(
            "Additional Salary",
            {
                "employee": self.employee,
                "salary_component": "Income Tax",
                "payroll_date": ["between", [self.start_date, self.end_date]],
                "docstatus": 1
            },
            ["amount"],
            as_dict=True
        )

        self.current_month_income_tax = flt(tax.amount) if tax else 0

        previous_tax = frappe.db.sql("""
            SELECT COALESCE(SUM(amount),0)
            FROM `tabAdditional Salary`
            WHERE employee=%s
            AND salary_component='Income Tax'
            AND payroll_date < %s
            AND docstatus=1
        """, (
            self.employee,
            self.start_date
        ))[0][0]

        self.income_tax_deducted_till_date = flt(previous_tax)

        future_tax = frappe.db.sql("""
            SELECT COALESCE(SUM(amount),0)
            FROM `tabAdditional Salary`
            WHERE employee=%s
            AND salary_component='Income Tax'
            AND payroll_date > %s
            AND docstatus=1
        """, (
            self.employee,
            self.end_date
        ))[0][0]

        self.future_income_tax = flt(future_tax)


        self.total_income_tax = (
            self.income_tax_deducted_till_date
            + self.current_month_income_tax
            + self.future_income_tax
        )
       
        annual_taxable_earnings = self.total_earnings * 12
        annual_non_taxable = self.non_taxable_earnings * 12
        ctc = assignment.get("ctc")
        tax = frappe.db.get_value(
        "Additional Salary",
        {
            "employee": self.employee,
            "salary_component": "Income Tax",
            "payroll_date": ["between", [self.start_date, self.end_date]],
            "docstatus": 1
        },
        [
            "amount",
            "custom_previous_tax",
            "custom_future_tax",
            "custom_income_from_other_sources",
            "custom_variable",
            "custom_standard_deduction",
            # "custom_pre_tax_deduction"
        ],
        as_dict=True
        )
        custom_variable = flt(getattr(tax, "custom_variable", 0) or 0)
        self.annual_taxable_amount = (
            ctc
            - self.standard_tax_exemption_amount
            - flt(assignment["custom_year_variable"])
            + custom_variable
        )
    
    def email_salary_slip(self):
        # 1. Check Teceze Settings
        teceze_settings = frappe.get_single("Teceze Settings")

        if not teceze_settings.email_salary_slip_to_employee:
            return

        # 2. Send only for Salary Slips linked to Payroll Entry
        if not self.payroll_entry:
            return

        # 3. Get Employee Email
        receiver = frappe.db.get_value(
            "Employee",
            self.employee,
            "prefered_email",
            cache=True
        )

        if not receiver:
            frappe.msgprint(
                frappe._(
                    "{0}: Employee email not found, hence email not sent"
                ).format(self.employee_name)
            )
            return

        # 4. Get Email Template from Teceze Settings
        subject = f"Salary Slip - from {self.start_date} to {self.end_date}"
        message = frappe._("Please see attachment")

        if teceze_settings.email_template:
            email_template = frappe.get_doc(
                "Email Template",
                teceze_settings.email_template
            )

            context = self.as_dict()

            subject = frappe.render_template(
                email_template.subject or "",
                context
            )

            body = (
                email_template.response_html
                if email_template.use_html and email_template.response_html
                else email_template.response
            )

            message = frappe.render_template(body or "", context)

        # 5. Prepare Email
        posting_date = getdate(self.posting_date)

        email_args = {
            "sender": teceze_settings.sender_email or None,
            "recipients": [receiver],
            "message": message,
            "subject": subject,
            "attachments": [
                frappe.attach_print(
                    self.doctype,
                    self.name,
                    file_name=self.name
                )
            ],
            "reference_doctype": self.doctype,
            "reference_name": self.name,
            "send_after": (
                posting_date if posting_date > getdate() else None
            ),
        }

        # 6. Send Email
        if not frappe.flags.in_test:
            enqueue(
                method=frappe.sendmail,
                queue="short",
                timeout=300,
                is_async=True,
                **email_args
            )
        else:
            frappe.sendmail(**email_args)


    def update_manual_income_tax(self):



        # --------------------------------------------------------
        # Current Month Income Tax from Additional Salary
        # --------------------------------------------------------
        # tax = frappe.db.sql("""
        #     SELECT amount
        #     FROM `tabAdditional Salary`
        #     WHERE
        #         employee=%s
        #         AND salary_component='Income Tax'
        #         AND payroll_date BETWEEN %s AND %s
        #         AND docstatus=1
        #     ORDER BY payroll_date DESC
        #     LIMIT 1
        # """, (
        #     self.employee,
        #     self.start_date,
        #     self.end_date
        # ), as_dict=True)
        tax = frappe.db.get_value(
        "Additional Salary",
        {
            "employee": self.employee,
            "salary_component": "Income Tax",
            "payroll_date": ["between", [self.start_date, self.end_date]],
            "docstatus": 1
        },
        [
            "amount",
            "custom_previous_tax",
            "custom_future_tax",
            "custom_income_from_other_sources",
            "custom_variable",
            "custom_standard_deduction",
            # "custom_pre_tax_deduction"
        ],
        as_dict=True
        )
        if tax:
            self.current_month_income_tax = flt(tax.amount)
            self.income_tax_deducted_till_date = flt(tax.custom_previous_tax)
            self.future_income_tax = flt(tax.custom_future_tax)
            self.income_from_other_sources = flt(tax.custom_income_from_other_sources)
            # self.tax_exemption_declaration = flt(tax.custom_tax_exemption)
            self.standard_tax_exemption_amount = flt(tax.custom_standard_deduction)
            # self.deductions_before_tax_calculation = flt(tax.custom_pre_tax_deduction)

            # self.total_income_tax = (
            #     self.income_tax_deducted_till_date
            #     + self.current_month_income_tax
            #     # + self.future_income_tax
            # )

        # current_tax = flt(tax[0].amount) if tax else 0

        # self.current_month_income_tax = current_tax

        # # --------------------------------------------------------
        # # Income Tax Deducted Till Date
        # # --------------------------------------------------------

        # previous_tax = frappe.db.sql("""
        #     SELECT SUM(sd.amount)
        #     FROM `tabSalary Detail` sd
        #     INNER JOIN `tabSalary Slip` ss
        #         ON ss.name = sd.parent
        #     WHERE
        #         ss.employee=%s
        #         AND ss.docstatus=1
        #         AND ss.end_date < %s
        #         AND sd.salary_component='Income Tax'
        # """, (
        #     self.employee,
        #     self.start_date
        # ))

        # previous_tax = flt(previous_tax[0][0]) if previous_tax and previous_tax[0][0] else 0

        # self.income_tax_deducted_till_date = previous_tax

        # # --------------------------------------------------------
        # # Salary Structure Assignment
        # # --------------------------------------------------------

        # assignment = frappe.db.get_value(
        #     "Salary Structure Assignment",
        #     {
        #         "employee": self.employee,
        #         "docstatus": 1
        #     },
        #     [
        #         "ctc",
        #         "annual_gross_earning",
        #         "income_tax_slab"
        #     ],
        #     as_dict=True
        # )

        # annual_gross = 0

        # if assignment:
        #     self.ctc = flt(assignment.ctc)
        #     annual_gross = flt(assignment.annual_gross_earning)

        #     if assignment.income_tax_slab:

        #         standard = frappe.db.get_value(
        #             "Income Tax Slab",
        #             assignment.income_tax_slab,
        #             "standard_tax_exemption_amount"
        #         ) or 0

        #         self.standard_tax_exemption_amount = flt(standard)

        # # --------------------------------------------------------
        # # Total Earnings
        # # --------------------------------------------------------

        # self.total_earnings = annual_gross

        # # --------------------------------------------------------
        # # Annual Taxable Amount
        # # --------------------------------------------------------

        # self.annual_taxable_amount = max(
        #     0,
        #     annual_gross
        #     - flt(self.standard_tax_exemption_amount)
        #     - flt(self.non_taxable_earnings)
        #     - flt(self.tax_exemption_declaration)
        #     - flt(self.deductions_before_tax_calculation)
        # )

        # # --------------------------------------------------------
        # # Total Income Tax
        # # --------------------------------------------------------
        # #
        # # Since tax is maintained manually,
        # # use Current + Previous as Total till date.
        # #
        # # If you maintain annual expected tax,
        # # replace this with that value.
        # #
        # # --------------------------------------------------------

        # self.total_income_tax = previous_tax + current_tax

        # # --------------------------------------------------------
        # # Future Income Tax
        # # --------------------------------------------------------

        # # remaining_months = max(0, 12 - self.end_date.month)
        # end_date = getdate(self.end_date)
        # remaining_months = max(0, 12 - end_date.month)

        # self.future_income_tax = current_tax * remaining_months