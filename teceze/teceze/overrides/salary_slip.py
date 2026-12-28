import frappe
from frappe import _
from frappe.utils import flt
from frappe.utils import flt, getdate, now_datetime
from frappe.utils.background_jobs import enqueue
from hrms.payroll.doctype.salary_slip.salary_slip import SalarySlip, generate_password_for_pdf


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

    def email_salary_slip_to_personal_email(self):
        """Queue this salary slip (PDF) to the employee's Personal Email ID.

        Returns (receiver, Email Queue name). Who may call this is enforced in
        send_salary_slip_to_personal_email()."""
        receiver = frappe.db.get_value("Employee", self.employee, "personal_email")
        if not receiver:
            frappe.throw(_("Personal Email is not set for employee {0}.").format(self.employee_name))

        payroll_settings = frappe.get_single("Teceze Settings")

        subject = f"Salary Slip - from {self.start_date} to {self.end_date}"
        message = _("Please see attachment")

        if payroll_settings.email_template:
            email_template = frappe.get_doc("Email Template", payroll_settings.email_template)
            context = self.as_dict()
            subject = frappe.render_template(email_template.subject or subject, context)
            body = (
                email_template.response_html
                if email_template.use_html and email_template.response_html
                else email_template.response
            )
            message = frappe.render_template(body or message, context)

        password = None
        if payroll_settings.encrypt_salary_slips_in_emails:
            password = generate_password_for_pdf(payroll_settings.password_policy, self.employee)
            if not payroll_settings.email_template:
                message += "<br>" + _(
                    "Note: Your salary slip is password protected, the password to unlock the PDF is of the format {0}."
                ).format(payroll_settings.password_policy)

        email_queue = frappe.sendmail(
            sender=payroll_settings.sender_email or None,
            recipients=[receiver],
            message=message,
            subject=subject,
            attachments=[frappe.attach_print(self.doctype, self.name, file_name=self.name, password=password)],
            reference_doctype=self.doctype,
            reference_name=self.name,
        )

        self.add_comment("Comment", _("Salary Slip emailed to Personal Email {0}").format(receiver))
        return receiver, (email_queue.name if email_queue else None)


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

           

def _log_personal_email_attempt(slip, status, personal_email=None, reason=None, email_queue=None, source="Web"):
    frappe.get_doc(
        {
            "doctype": "Salary Slip Email Log",
            "salary_slip": slip.name,
            "employee": slip.employee,
            "employee_name": slip.employee_name,
            "start_date": slip.start_date,
            "end_date": slip.end_date,
            "status": status,
            "personal_email": personal_email,
            "sent_by": frappe.session.user,
            "sent_on": now_datetime(),
            "ip_address": getattr(frappe.local, "request_ip", None),
            "reason": reason,
            "email_queue": email_queue,
            "source": source,
        }
    ).insert(ignore_permissions=True)


@frappe.whitelist()
def get_personal_email_send_context(salary_slip):
    """Tell the form whether to show the button: only to the slip's own employee."""
    employee = frappe.db.get_value("Salary Slip", salary_slip, "employee")
    if not employee:
        return {"allowed": False}

    employee_user, personal_email = frappe.db.get_value(
        "Employee", employee, ["user_id", "personal_email"]
    ) or (None, None)

    if not employee_user or employee_user != frappe.session.user:
        return {"allowed": False}

    return {"allowed": True, "personal_email": personal_email}


MAX_SLIPS_PER_REQUEST = 24


@frappe.whitelist()
def get_my_personal_email_context():
    """For the Salary Slip list view: the logged-in user's own Employee and Personal Email."""
    employee = frappe.db.get_value(
        "Employee", {"user_id": frappe.session.user}, ["name", "employee_name", "personal_email"], as_dict=True
    )
    return employee or {}


def _send_one_to_personal_email(salary_slip, source="Web"):
    """Validate, send and log one slip. Never raises; returns
    {"salary_slip", "status": Queued|Blocked|Failed, "message", "exc"}.

    Only the employee the slip belongs to (Employee.user_id) may send it, and only
    to their own Personal Email. Every attempt, allowed or not, is logged in
    Salary Slip Email Log and committed."""
    result = {"salary_slip": salary_slip, "status": None, "message": None, "exc": frappe.ValidationError}

    if not frappe.db.exists("Salary Slip", salary_slip):
        result.update(status="Blocked", message=_("Salary Slip {0} not found.").format(salary_slip))
        return result

    slip = frappe.get_doc("Salary Slip", salary_slip)
    employee_user, personal_email = frappe.db.get_value(
        "Employee", slip.employee, ["user_id", "personal_email"]
    ) or (None, None)

    reason = None
    if not employee_user or employee_user != frappe.session.user:
        reason = _("Only the employee this Salary Slip belongs to can send it to their Personal Email.")
        result["exc"] = frappe.PermissionError
    elif not frappe.has_permission("Salary Slip", "read", slip):
        reason = _("You do not have permission to read this Salary Slip.")
        result["exc"] = frappe.PermissionError
    elif slip.docstatus != 1:
        reason = _("Only submitted Salary Slips can be emailed.")
    elif not personal_email:
        reason = _("Personal Email is not set on your Employee record. Please contact HR to update it.")

    if reason:
        _log_personal_email_attempt(slip, "Blocked", personal_email, reason, source=source)
        frappe.db.commit()  # keep the log even if the request fails afterwards
        result.update(status="Blocked", message=reason)
        return result

    try:
        receiver, email_queue = slip.email_salary_slip_to_personal_email()
        _log_personal_email_attempt(slip, "Queued", receiver, email_queue=email_queue, source=source)
        frappe.db.commit()
        result.update(status="Queued", message=receiver)
    except Exception:
        frappe.db.rollback()
        frappe.log_error(title=f"Salary Slip personal email failed: {slip.name}")
        _log_personal_email_attempt(slip, "Failed", personal_email, frappe.get_traceback()[-1000:], source=source)
        frappe.db.commit()
        result.update(status="Failed", message=_("Could not send the Salary Slip. Please contact HR."))

    return result


@frappe.whitelist()
def send_salary_slip_to_personal_email(salary_slip):
    """Called from the Salary Slip form button (one slip)."""
    result = _send_one_to_personal_email(salary_slip)
    if result["status"] != "Queued":
        frappe.throw(result["message"], result["exc"], title=_("Not Allowed"))
    return result["message"]


@frappe.whitelist()
def send_salary_slips_to_personal_email(names):
    """Called from the Salary Slip list view: the logged-in employee sends one or more of
    their OWN salary slips to their Personal Email. Slips of other employees are blocked
    and logged."""
    return send_own_salary_slips(names, source="Web")


def parse_salary_slip_names(names):
    """Normalise salary slip IDs from web or mobile: a JSON list, a list, or one ID.
    Returns a de-duplicated list (order kept)."""
    if not names:
        return []
    if isinstance(names, str):
        names = frappe.parse_json(names) if names.strip().startswith("[") else [names]
    return [n for n in dict.fromkeys(names) if n]


def send_own_salary_slips(names, source="Web"):
    """Shared by the web list view and the mobile API
    (proeze.api.mobile_app.salary_slip_mail). Raises frappe.ValidationError when no
    slips, or more than MAX_SLIPS_PER_REQUEST, are given."""
    names = parse_salary_slip_names(names)
    if not names:
        frappe.throw(_("Please select the Salary Slips to email."))
    if len(names) > MAX_SLIPS_PER_REQUEST:
        frappe.throw(
            _("You can send at most {0} Salary Slips at a time.").format(MAX_SLIPS_PER_REQUEST)
        )

    results = [_send_one_to_personal_email(name, source=source) for name in names]
    for r in results:
        r.pop("exc", None)
    return results


def sync_salary_slip_email_log_status():
    """Scheduled: copy the final Email Queue status onto queued Salary Slip Email Logs."""
    logs = frappe.get_all(
        "Salary Slip Email Log",
        filters={"status": "Queued", "email_queue": ["is", "set"]},
        fields=["name", "email_queue"],
        limit=500,
    )
    for log in logs:
        queue = frappe.db.get_value("Email Queue", log.email_queue, ["status", "error"], as_dict=True)
        if not queue:
            continue
        if queue.status == "Sent":
            frappe.db.set_value("Salary Slip Email Log", log.name, "status", "Sent")
        elif queue.status in ("Error", "Expired", "Cancelled"):
            frappe.db.set_value(
                "Salary Slip Email Log",
                log.name,
                {"status": "Failed", "reason": (queue.error or queue.status)[-1000:]},
            )
    frappe.db.commit()


@frappe.whitelist()
def block_hrms_email_salary_slips(names=None, **kwargs):
    """Replaces hrms...enqueue_email_salary_slips (list view "Email Salary Slips").

    Salary slips may only be shared by the employee themselves, to their Personal Email,
    so this bulk option is refused and every requested slip is logged as Blocked."""
    names = frappe.parse_json(names) if isinstance(names, str) else (names or [])
    reason = _(
        "Bulk emailing of Salary Slips is disabled. Employees can send their own Salary Slip "
        "to their Personal Email from the Salary Slip form."
    )

    for name in names:
        if frappe.db.exists("Salary Slip", name):
            slip = frappe.get_doc("Salary Slip", name)
            personal_email = frappe.db.get_value("Employee", slip.employee, "personal_email")
            _log_personal_email_attempt(
                slip, "Blocked", personal_email, _("HRMS 'Email Salary Slips' option used. ") + reason
            )

    frappe.db.commit()  # keep the logs even though the request fails below
    frappe.throw(reason, frappe.PermissionError, title=_("Not Allowed"))
