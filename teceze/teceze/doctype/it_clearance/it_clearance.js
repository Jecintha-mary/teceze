
// Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
// For license information, please see license.txt


frappe.ui.form.on("IT Clearance", {

    // =====================================================
    // 1. REFRESH - LOCK COMPLETED IT CLEARANCE
    // =====================================================

    refresh(frm) {

        if (frm.doc.workflow_state === "Completed") {

            frm.disable_form();
            frm.page.clear_primary_action();

        }
    },


    // =====================================================
    // 2. VALIDATE IT CLEARANCE CHECKBOXES
    // =====================================================

    validate(frm) {

        // Allow HR to create the IT Clearance document
        if (frm.is_new()) {
            return;
        }

        // Validate only when workflow state is Pending IT Clearance
        if (frm.doc.workflow_state !== "Pending IT Clearance") {
            return;
        }

        const required_fields = {
            laptop__desktop_returned: "Laptop / Desktop Returned",
            id__access_card_returned: "ID / Access Card Returned",
            software__system_access_revoked: "Software / System Access Revoked",
            mobile__sim_returned: "Mobile / SIM Returned"
        };

        const missing = [];

        Object.entries(required_fields).forEach(([fieldname, label]) => {

            if (!frm.doc[fieldname]) {
                missing.push(label);
            }

        });

        // Show error if any checkbox is unchecked
        if (missing.length) {

            frappe.throw(
                __("Please complete the following IT clearance checkboxes: {0}", [
                    missing.join(", ")
                ])
            );

        }
    }

});
