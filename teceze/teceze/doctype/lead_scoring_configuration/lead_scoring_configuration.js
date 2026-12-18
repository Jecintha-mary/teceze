
async function set_lead_field_options(frm) {

    await frappe.model.with_doctype("Lead");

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

    // Skip normal Lead fields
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
        "Notes",
        "Hierarchy Number",
        "Note","Added By","Added On"
    ];

    // Skip specific child table fields
    const skip_child_labels = {
        "Activity table": [
            "Subject",
            "Description","Activity Date",
           "Call Duration (Minutes)","Call Outcome","Call Notes","Message Channel","Message Content","Email Subject",
           "Call Notes","Meeting Date Time","Meeting Notes","Visit Notes"
        ]
    };

    // Check whether a child field should be excluded
    function is_excluded_child_field(table_label, field_label) {

        const excluded_fields =
            skip_child_labels[table_label.trim()] || [];

        return excluded_fields.some(
            label =>
                label.trim().toLowerCase() ===
                field_label.trim().toLowerCase()
        );
    }

    const lead_fields = frappe.get_meta("Lead").fields;

    const options = [""];
    const field_map = Object.create(null);

    // Track excluded child field paths
    const excluded_field_paths = new Set();

    for (const df of lead_fields) {

        if (!df.fieldname || !df.label) {
            continue;
        }

        // 1. Handle child table fields
        if (df.fieldtype === "Table") {

            if (!df.options) {
                continue;
            }

            await frappe.model.with_doctype(df.options);

            const child_meta = frappe.get_meta(df.options);

            if (!child_meta) {
                continue;
            }

            for (const child_df of child_meta.fields) {

                if (!child_df.fieldname || !child_df.label) {
                    continue;
                }

                const fieldname =
                    `${df.fieldname}.${child_df.fieldname}`;

                // Skip specific child table fields
                if (
                    is_excluded_child_field(
                        df.label,
                        child_df.label
                    )
                ) {
                    excluded_field_paths.add(fieldname);
                    continue;
                }

                // Skip unsupported fieldtypes
                if (
                    skip_fieldtypes.includes(child_df.fieldtype) ||
                    child_df.fieldtype === "Table MultiSelect"
                ) {
                    continue;
                }

                // Display label
                const label =
                    `${df.label} → ${child_df.label}`;

                options.push(label);

                field_map[label] = fieldname;
            }

            continue;
        }

        // 2. Handle normal Lead fields
        if (skip_fieldtypes.includes(df.fieldtype)) {
            continue;
        }

        if (skip_labels.includes(df.label.trim())) {
            continue;
        }

        options.push(df.label);

        field_map[df.label] = df.fieldname;
    }

    // 3. Preserve existing configured fields
    for (const row of (frm.doc.scoring_rule || [])) {

        if (!row.lead_field || !row.field_name) {
            continue;
        }

        // Prevent excluded child fields from being added back
        if (excluded_field_paths.has(row.field_name)) {
            continue;
        }

        if (!field_map[row.lead_field]) {

            options.push(row.lead_field);

            field_map[row.lead_field] = row.field_name;
        }
    }

    // 4. Store field mapping
    frm.lead_scoring_field_map = field_map;

    const dropdown_options =
        [...new Set(options)].join("\n");

    // 5. Update child DocType field options
    const child_df = frappe.meta.get_docfield(
        "Lead Scoring Rule",
        "lead_field"
    );

    if (child_df) {
        child_df.options = dropdown_options;
    }

    // 6. Update child table grid
    const grid = frm.fields_dict.scoring_rule?.grid;

    if (grid) {

        grid.update_docfield_property(
            "lead_field",
            "options",
            dropdown_options
        );

        frm.refresh_field("scoring_rule");
    }
}


// Parent DocType events
frappe.ui.form.on("Lead Scoring Configuration", {

    async refresh(frm) {

        await set_lead_field_options(frm);
    }
});


// Child DocType events
frappe.ui.form.on("Lead Scoring Rule", {

    async lead_field(frm, cdt, cdn) {

        const row = locals[cdt][cdn];

        if (!frm.lead_scoring_field_map) {

            await set_lead_field_options(frm);
        }

        const fieldname =
            frm.lead_scoring_field_map[row.lead_field] || "";

        await frappe.model.set_value(
            cdt,
            cdn,
            "field_name",
            fieldname
        );
    },

    async form_render(frm) {

        if (!frm.lead_scoring_field_map) {

            await set_lead_field_options(frm);
        }
    }
});
