    async function load_country_currency(frm) {
        frm._country_currency = "";
    
        if (!frm.doc.custom_country) return;
    
        const response = await frappe.db.get_value(
            "Country",
            frm.doc.custom_country,
            "custom_currency"
        );
    
        frm._country_currency = response.message?.custom_currency || "";
    }

async function load_country_salary_ranges(frm, clear_value = false) {
    if (clear_value) {
        await frm.set_value("custom_budget_range", "");
    }

    if (!frm.doc.custom_country) {
        frm.set_df_property("custom_budget_range", "options", "");
        frm.refresh_field("custom_budget_range");
        return;
    }

    const response = await frappe.call({
        method: "teceze.teceze.overrides.job_requisition.get_country_salary_ranges",
        args: {
            country: frm.doc.custom_country
        }
    });

    const ranges = response.message || [];
    const options = ranges.map(row => row.value);

    frm.set_df_property(
        "custom_budget_range",
        "options",
        ["", ...options].join("\n")
    );

    if (
        frm.doc.custom_budget_range &&
        !options.includes(frm.doc.custom_budget_range)
    ) {
        await frm.set_value("custom_budget_range", "");
    }

    frm.refresh_field("custom_budget_range");
}

frappe.ui.form.on("Job Requisition", {

    setup(frm) {
        // Filter City based on selected Country
        frm.set_query("custom_city", function () {
            return {
                filters: {
                    country: frm.doc.custom_country || ""
                }
            };
        });
        frm.set_query("custom_currency", function () {
             return {
                 filters: {
                     name: frm._country_currency || ["=", ""]
                 }
             };
         });
         // Filter Project based on selected Client
        frm.set_query("custom_project", function () {
            return {
                filters: {
                    project_type: "External",
                    custom_client: frm.doc.custom_client || "",
                    status: ["not in", ["Completed", "Cancelled"]]
                }
            };
        });
        // Filter Employment Type based on selected Work Type
        frm.set_query("custom_job_type", function () {
            return {
                filters: {
                    custom_work_type: frm.doc.custom_work_type || ""
                }
            };
        });
    },

    // Set logged-in user in Requested By
    async onload(frm) {
        await load_country_currency(frm);
    
        if (frm.is_new() && !frm.doc.custom_request_owner) {
            frm.set_value("custom_request_owner", frappe.session.user);
        }
    },

    // Control Job Owner visibility and attachment restrictions
    refresh(frm) {
        load_country_salary_ranges(frm);

        // Restrict attachment file types
        const resume_field = frm.fields_dict.custom_attach;

        if (resume_field) {
            resume_field.df.options = {
                restrictions: {
                    allowed_file_types: [".pdf", ".doc", ".docx"]
                }
            };
        }

        // Control Job Owner visibility
        let show_owner = !frm.is_new() && !!frm.doc.custom_job_owner;

        frm.toggle_display(
            "custom_job_owner",
            show_owner
        );

        // Keep Job Owner read-only
        frm.set_df_property(
            "custom_job_owner",
            "read_only",
            1
        );
    },
    
    async custom_country(frm) {
    // Clear City, Currency and Budget Range when Country changes
    await frm.set_value("custom_city", "");
    await frm.set_value("custom_currency", "");
    await frm.set_value("custom_budget_range", "");

    await load_country_currency(frm);

    if (frm._country_currency) {
        await frm.set_value("custom_currency", frm._country_currency);
    }

    await load_country_salary_ranges(frm);
    },
    // Clear Project when Client changes
    custom_client(frm) {
        frm.set_value("custom_project", "");
    },
    custom_work_type(frm) {
    frm.set_value("custom_job_type", "");
    },

    // Override standard HRMS duplicate check
    handle_duplicate_check(frm) {
        if (!frm.is_new() || frm.duplicate_confirmed) return;

        frappe.validated = false;

        frm.call("check_duplicate_job_requisition").then((r) => {

            if (!r.message) {
                frm.duplicate_confirmed = true;
                frm.save();
                return;
            }

            const designation = frappe.utils.escape_html(
                frm.doc.designation || "N/A"
            );

            const requested_by = frappe.utils.escape_html(
                frm.doc.custom_request_owner || "N/A"
            );

            frappe.confirm(
                __(
                    "A Job Requisition already exists for {0} requested by {1} for the same department.<br> Do you want to continue?",
                    [
                        designation.bold(),
                        requested_by.bold()
                    ]
                ),
                () => {
                    frm.duplicate_confirmed = true;
                    frm.save();
                }
            );
        });
    }

});
