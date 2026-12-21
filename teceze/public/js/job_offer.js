async function fetch_salary_structure(frm) {
    const applicant = frm.doc.job_applicant;
    if (!applicant) return;

    const list = await frappe.db.get_list("Salary Approval", {
        filters: { applicant: applicant, status: "Approved" },
        fields: ["name"],
        order_by: "modified desc",
        limit: 1
    });

    if (!list.length) {
        frappe.msgprint("No approved Salary Approval found.");
        return;
    }

    const approval = await frappe.db.get_doc("Salary Approval", list[0].name);
    if (applicant !== frm.doc.job_applicant) return;

    const rows = approval.salary_components || [];

    frm.clear_table("custom_salary_structure");
    rows.forEach(row => {
        frm.add_child("custom_salary_structure", {
            salary_component: row.salary_component,
            abbreviation: row.abbreviation,
            type: row.type,
            monthly_amount: row.monthly_amount,
            yearly_amount: row.yearly_amount
        });
    });
    frm.refresh_field("custom_salary_structure");

    const get = (name, type) => flt((rows.find(r =>
        r.salary_component === name && (!type || r.type === type)
    ) || {}).monthly_amount);

    const gross = rows
        .filter(r => r.type === "Earning" && r.salary_component !== "Variable")
        .reduce((sum, r) => sum + flt(r.monthly_amount), 0);

    const variable = get("Variable", "Earning");
    const pf = get("Provident Fund", "Deduction");
    const deduction = pf + get("Professional Tax") + get("Income Tax");
    const employer_pf = get("Provident Fund", "Employer Contribution");
    const medical = get("Medical Insurance", "Employer Contribution");

    // field name -> monthly value
    const set_pair = async (annum, month, value) => {
        await frm.set_value(annum, value * 12);
        await frm.set_value(month, value);
    };

    await set_pair("custom_gross_per_annum", "custom_gross_per_month", gross);
    await set_pair("custom_variable_per_annum", "custom_variable_per_month", variable);
    await set_pair("custom_pf_per_annum", "custom_pf_per_month", employer_pf);
    await set_pair("custom_medical_insurance_per_annum", "custom_medical_insurance_per_month", medical);

    await set_pair("custom_basic_per_annum", "custom_basic_per_month", get("Basic"));
    await set_pair("custom_hra_per_annum", "custom_hra_per_month", get("House Rent Allowance"));
    await set_pair("custom_lta_per_annum", "custom_lta_per_month", get("Travelling Allowance"));
    await set_pair("custom_food_allowance_per_annum", "custom_food_allowance_per_month", get("Food Allowance"));
    await set_pair("custom_spl_allowance_per_annum", "custom_spl_allowance_per_month", get("Fixed Allowance"));
    await set_pair("custom_gross_salary_per_annum", "custom_gross_salary_per_month", gross);

    await set_pair("custom_pf_employee_per_annum", "custom_pf_employee_per_month", pf);
    await set_pair("custom_total_deduction_per_annum", "custom_total_deduction_per_month", deduction);
    await set_pair("custom_net_pay_per_annum", "custom_net_pay_per_month", gross - deduction);

    await frm.set_value("custom_annual_ctc", approval.ctc);
    await frm.set_value("custom_annual_ctc_month", approval.monthly_ctc);
}

frappe.ui.form.on("Job Offer", {
    refresh(frm) {
        if (!frm.is_new()) return;

        if (!frm.doc.offer_date) {
            frm.set_value("offer_date", frappe.datetime.get_today());
        }

        const filled = (frm.doc.custom_salary_structure || [])
            .some(row => row.salary_component);

        if (!filled) fetch_salary_structure(frm);
    },

    job_applicant(frm) {
        if (frm.is_new()) fetch_salary_structure(frm);
    }
});