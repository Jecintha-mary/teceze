// TEMPORARY: Only this Salary Structure is supported.
const TEMPORARY_SALARY_STRUCTURE = "2026 - Salary Structure";


frappe.ui.form.on("Salary Approval", {

    refresh(frm) {

        // Keep the Salary Structure fixed temporarily.
        frm.set_df_property("salary_structure", "read_only", 1);

        if (!frm.doc.salary_structure) {
            frm.set_value(
                "salary_structure",
                TEMPORARY_SALARY_STRUCTURE
            );
        } else if (
            frm.doc.salary_structure !== TEMPORARY_SALARY_STRUCTURE
        ) {
            frm.set_value(
                "salary_structure",
                TEMPORARY_SALARY_STRUCTURE
            );
        }

        frm.refresh_field("salary_components");
    },

    ctc(frm) {
        calculate_salary(frm);
    },

    variable_percent(frm) {
        calculate_salary(frm);
    },

    salary_structure(frm) {

        if (
            frm.doc.salary_structure
            && frm.doc.salary_structure !== TEMPORARY_SALARY_STRUCTURE
        ) {
            frappe.msgprint(
                __(
                    "Currently, only {0} is supported.",
                    [TEMPORARY_SALARY_STRUCTURE]
                )
            );

            frm.set_value(
                "salary_structure",
                TEMPORARY_SALARY_STRUCTURE
            );

            return;
        }

        calculate_salary(frm);
    }

});


frappe.ui.form.on("Salary Approval Component", {

    monthly_amount(frm, cdt, cdn) {

        if (frm._updating_salary_component) return;

        const row = locals[cdt][cdn];

        frm._updating_salary_component = true;

        frappe.model.set_value(
            cdt,
            cdn,
            "yearly_amount",
            flt(row.monthly_amount) * 12
        ).finally(() => {

            frm._updating_salary_component = false;

            calculate_salary_summary(frm);

        });

    },

    yearly_amount(frm, cdt, cdn) {

        if (frm._updating_salary_component) return;

        const row = locals[cdt][cdn];

        frm._updating_salary_component = true;

        frappe.model.set_value(
            cdt,
            cdn,
            "monthly_amount",
            flt(row.yearly_amount) / 12
        ).finally(() => {

            frm._updating_salary_component = false;

            calculate_salary_summary(frm);

        });

    }

});


function calculate_salary(frm) {

    const ctc = flt(frm.doc.ctc || 0);
    const variable_percent = flt(frm.doc.variable_percent || 0);

    // Always use the temporary configured Salary Structure.
    const salary_structure = TEMPORARY_SALARY_STRUCTURE;

    // Ensure the selected structure matches the configuration.
    if (frm.doc.salary_structure !== salary_structure) {
        frm.set_value("salary_structure", salary_structure);
    }

    // Clear components when required inputs are missing.
    if (!ctc) {

        frm._salary_request_id =
            (frm._salary_request_id || 0) + 1;

        frm.clear_table("salary_components");

        frm.set_value({
            yearly_variable: 0,
            gross_salary: 0,
            monthly_ctc: 0,
            monthly_gross: 0,
            monthly_variable: 0,
            net_pay: 0
        });

        frm.refresh_field("salary_components");

        return;
    }

    // Assign a unique ID to each request.
    // This prevents an older response from overwriting newer calculations.
    frm._salary_request_id =
        (frm._salary_request_id || 0) + 1;

    const request_id = frm._salary_request_id;

    frappe.call({

        method: "teceze.teceze.doctype.salary_approval.salary_approval.calculate_salary",

        args: {
            ctc: ctc,
            variable_percent: variable_percent,
            salary_structure: salary_structure
        },

        callback(r) {

            // Ignore outdated responses.
            if (request_id !== frm._salary_request_id) return;

            if (!r.message) {

                frappe.msgprint(
                    __(
                        "Unable to calculate salary. Please check the Salary Structure."
                    )
                );

                return;
            }

            const values = r.message;

            // Update summary fields.
            frm.set_value({
                yearly_variable: values.yearly_variable,
                gross_salary: values.gross_salary,
                monthly_ctc: values.monthly_ctc,
                monthly_gross: values.monthly_gross,
                monthly_variable: values.monthly_variable,
                net_pay: values.net_pay
            });

            // Replace existing component rows.
            frm.clear_table("salary_components");

            (values.salary_components || []).forEach(row => {

                const child = frm.add_child("salary_components");

                child.salary_component = row.salary_component;
                child.abbreviation = row.abbreviation;
                child.type = row.type;
                child.monthly_amount = row.monthly_amount;
                child.yearly_amount = row.yearly_amount;

            });

            frm.refresh_field("salary_components");

        },

        error() {

            if (request_id !== frm._salary_request_id) return;

            frappe.msgprint(
                __(
                    "Unable to calculate salary. Please check the Salary Structure."
                )
            );

        }

    });

}


function calculate_salary_summary(frm) {

    let monthly_earnings = 0;
    let monthly_deductions = 0;

    (frm.doc.salary_components || []).forEach(row => {

        const amount = flt(row.monthly_amount);

        if (row.type === "Earning") {

            monthly_earnings += amount;

        } else if (row.type === "Deduction") {

            monthly_deductions += amount;

        }

        // Employer Contributions are excluded from employee Net Pay.

    });

    frm.set_value({

        gross_salary: Math.round(monthly_earnings * 12),

        monthly_gross: Math.round(monthly_earnings),

        net_pay: Math.round(
            monthly_earnings - monthly_deductions
        )

    });

}