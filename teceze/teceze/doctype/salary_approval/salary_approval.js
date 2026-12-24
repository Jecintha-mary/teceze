const SALARY_STRUCTURE = "2026 - Salary Structure";

frappe.ui.form.on("Salary Approval", {
    refresh(frm) {
        frm.set_df_property("variable_percent", "precision", "9"); 
        frm.set_df_property("salary_structure", "read_only", 1);
        if (frm.is_new() && !frm.doc.salary_structure) {
            frm.set_value("salary_structure", SALARY_STRUCTURE);
        }
    },
    ctc: calculate_salary,
    variable_percent: calculate_salary,
    custom_salary_calculation_type: calculate_salary
});

frappe.ui.form.on("Salary Approval Component", {
    monthly_amount(frm, cdt, cdn) {
        const row = locals[cdt][cdn];
        row.yearly_amount = flt(row.monthly_amount) * 12;
        frm.refresh_field("salary_components");
        update_summary(frm);
    },
    yearly_amount(frm, cdt, cdn) {
        const row = locals[cdt][cdn];
        row.monthly_amount = flt(row.yearly_amount) / 12;
        frm.refresh_field("salary_components");
        update_summary(frm);
    },
    type: update_summary,
    salary_components_remove: update_summary
});

function calculate_salary(frm) {
    const request_id = (frm._request_id || 0) + 1;
    frm._request_id = request_id;

    if (!flt(frm.doc.ctc)) {
        frm.clear_table("salary_components");
        frm.refresh_field("salary_components");
        frm.set_value({
            yearly_variable: 0, gross_salary: 0, monthly_ctc: 0,
            monthly_gross: 0, monthly_variable: 0, net_pay: 0,annual_medical_insurance: 0, custom_pf_employer_contribution: 0, custom_mon_variable: 0, custom_year_medical_insurance: 0
        });
        return;
    }

    frappe.call({
        method: "teceze.teceze.doctype.salary_approval.salary_approval.calculate_salary",
        args: {
            ctc: frm.doc.ctc,
            variable_percent: frm.doc.variable_percent || 0,
            calculation_type: frm.doc.custom_salary_calculation_type
        },
        callback(r) {
            if (request_id !== frm._request_id || !r.message) return;
            const { salary_components, ...summary } = r.message;

            frm.clear_table("salary_components");
            salary_components.forEach(row => frm.add_child("salary_components", row));
            frm.refresh_field("salary_components");
            frm.set_value(summary);
        }
    });
}

function update_summary(frm) {
    let earnings = 0, deductions = 0;
    (frm.doc.salary_components || []).forEach(row => {
        if (row.type === "Earning") earnings += flt(row.monthly_amount);
        if (row.type === "Deduction") deductions += flt(row.monthly_amount);
    });
    frm.set_value({
        monthly_gross: Math.round(earnings),
        gross_salary: Math.round(earnings * 12),
        net_pay: Math.round(earnings - deductions)
    });
}