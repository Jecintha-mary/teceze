// Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
// For license information, please see license.txt

// frappe.ui.form.on("Finance Clearance", {
// 	refresh(frm) {

// 	},
// });

frappe.ui.form.on("Finance Clearance", {
    refresh(frm) {
        if (frm.doc.workflow_state === "Completed") {
            frm.disable_form();
            frm.page.clear_primary_action();
        }
    }
});
