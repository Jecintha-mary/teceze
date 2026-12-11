
function set_lead_field_options(frm) {
    frappe.model.with_doctype("Lead", () => {

        const skip_fieldtypes = [
            "Section Break",
            "Column Break",
            "Tab Break",
            "HTML",
            "Button",
            "Fold",
            "Heading",
            "Image",
            "Table",
            
            "Attach",
            "Attach Image",
            "Signature",
            "Read Only"
        ];

        const skip_labels = [
            "Series",
            "Salutation",
            "First Name",
            "Middle Name",
            "Last Name",
            "Full Name",
            "Lead Potential",
            "Lead Score",
            "Lead Type",
            "From Customer",
            "Request Type",
            "Linkedin URL",
            "Email",
            "Mobile No",
            "Phone",
            "Secondary Contact Number",
            "WhatsApp",
            "Phone Ext.",
            "Zip Code",
            "Location",
            "Website",
            "Market Segment",
            "Territory",
            "Fax",
            "Medium",
            "Company",
            "Campaign",
            "Content",
            "Qualified By",
            "Qualified on",
            "Print Language",
            "Image",
            "Title",
            "Disabled",
            "Unsubscribed",
            "Blog Subscriber",
            "Note",
            "Remarks",
            "Activity table",
            "Notes",
            "Hierarchy Number"
        ];

        const lead_fields = frappe.get_meta("Lead").fields.filter(df => {

            if (skip_fieldtypes.includes(df.fieldtype)) {
                return false;
            }

            if (skip_labels.includes((df.label || "").trim())) {
                return false;
            }

            if (!df.fieldname || !df.label) {
                return false;
            }

            return true;
        });

        // Display labels in dropdown
        const options = [""]
            .concat(lead_fields.map(df => df.label))
            .join("\n");

        const child_df = frappe.meta.get_docfield(
            "Lead Scoring Rule",
            "lead_field"
        );

        if (child_df) {
            child_df.options = options;
        }

        const grid = frm.fields_dict.scoring_rule?.grid;

        if (grid) {
            grid.update_docfield_property(
                "lead_field",
                "options",
                options
            );

            frm.refresh_field("scoring_rule");
        }
    });
}


frappe.ui.form.on("Lead Scoring Configuration", {

    onload(frm) {
        set_lead_field_options(frm);
    },

    refresh(frm) {
        set_lead_field_options(frm);
    }
});


frappe.ui.form.on("Lead Scoring Rule", {

    lead_field(frm, cdt, cdn) {

        const row = locals[cdt][cdn];

        frappe.model.with_doctype("Lead", () => {

            const lead_fields = frappe.get_meta("Lead").fields;

            const selected_field = lead_fields.find(df =>
                (df.label || "").trim() === (row.lead_field || "").trim()
            );

            if (selected_field) {

                frappe.model.set_value(
                    cdt,
                    cdn,
                    "field_name",
                    selected_field.fieldname
                );

            } else {

                frappe.model.set_value(
                    cdt,
                    cdn,
                    "field_name",
                    ""
                );
            }
        });
    },

    form_render(frm) {
        set_lead_field_options(frm);
    }
});
