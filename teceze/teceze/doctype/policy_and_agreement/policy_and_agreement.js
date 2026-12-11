
frappe.ui.form.on("Policy and agreement", {
    refresh(frm) {
        const attach_field = frm.fields_dict.policy_attachments;

        if (!attach_field) return;

        // Restrict file types BEFORE upload
        attach_field.on_attach_click = function () {
            attach_field.set_upload_options();

            attach_field.upload_options.restrictions.allowed_file_types = [
                ".pdf",
                "application/pdf"
            ];

            attach_field.file_uploader = new frappe.ui.FileUploader(
                attach_field.upload_options
            );
        };
    },

    validate(frm) {
        const file_url = frm.doc.policy_attachments;

        if (file_url && !file_url.toLowerCase().endsWith(".pdf")) {
            frappe.msgprint({
                title: __("Invalid File Format"),
                message: __("Only PDF files are allowed in Policy Attachments."),
                indicator: "red"
            });

            frappe.validated = false;
        }
    }
});
