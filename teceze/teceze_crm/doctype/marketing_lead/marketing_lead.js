// Marketing Lead activity integration v5
console.info("Marketing Lead activity v5 loaded");

frappe.ui.form.on("Marketing Lead", {
    async refresh(frm) {
        frm.wrapper.classList.add("lead-lightning");

        const doc = frm.doc;
        const table = frm.fields_dict.custom_activity_table;
        const report = frm.fields_dict.custom_report;

        if (!table?.df?.options || !report?.$wrapper) {
            console.error("Marketing Lead activity fields are missing.");
            return;
        }

        if (
            Number(report.df.hidden) ||
            report.get_status?.() === "None"
        ) {
            return;
        }

        try {
            await frappe.require("/assets/teceze/js/activity.js");

            if (frm.doc !== doc) return;

            await window.teceze.activity.render(frm, {
                child_doctype: table.df.options,
                table_field: "custom_activity_table",
                html_field: "custom_report",
                status_field: "custom_lead_stage",
                status_label: "Lead Stage",
                owner_field: "lead_owner",
                owner_label: "Lead Owner"
            });

        } catch (error) {
            console.error("Marketing Lead activity failed:", error);

            frappe.show_alert({
                message: __("Activity could not load."),
                indicator: "red"
            });
        }
    }
});