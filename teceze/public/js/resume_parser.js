(function () {
    "use strict";

    // This file is registered for form AND list, so it can be evaluated twice.
    // The guard makes sure the button / handlers are added only once.
    if (window.__teceze_resume_parser_loaded) return;
    window.__teceze_resume_parser_loaded = true;

    /* ---------------------- CONFIG ---------------------- */

    const RESUME_PARSE_API = "teceze.teceze.overrides.resume_parser.parse_resume";
    const RESUME_CREATE_API = "teceze.teceze.overrides.resume_parser.create_applicant_from_resume";

    const UPLOAD_ROLES = ["Recruiter", "Recruiter Lead"];   // who sees the button
    const ENABLE_FORM_AUTOFILL = true;                      // form attach auto-fill on/off

    // Form auto-fill only: parser key -> Job Applicant fieldname.
    // CHECK the two "custom"/link names in Customize Form -> Job Applicant.
    const RESUME_FIELD_MAP = {
        applicant_name: "applicant_name",
        email_id: "email_id",
        mobile_number: "custom_mobile_number",
        skills: "custom_required_skils",      // <-- CHECK
        link: "resume_attachment",             // <-- CHECK
        country: "country",
        work_experience: "custom_work_experience"
    };

    function can_upload_resume() {
        return UPLOAD_ROLES.some(role => frappe.user.has_role(role));
    }


    /* ======================================================================
       PART A : LIST PAGE  (button + file upload + dialog + save)
       ====================================================================== */

    // Step 1: choose / upload the resume file
    function open_resume_upload(listview) {
        new frappe.ui.FileUploader({
            allow_multiple: false,
            disable_file_browser: true,
            restrictions: {
                allowed_file_types: [".pdf", ".doc", ".docx"]
            },
            on_success(file_doc) {
                parse_resume_and_open_dialog(listview, file_doc.file_url);
            }
        });
    }

    // Step 2: server reads the resume, then the dialog opens with the values
    async function parse_resume_and_open_dialog(listview, file_url) {
        let fields = {};

        try {
            const r = await frappe.call({
                method: RESUME_PARSE_API,
                args: { file_url: file_url },
                freeze: true,
                freeze_message: __("Reading resume...")
            });

            const result = r.message || {};

            if (result.error) {
                // Not fatal: dialog still opens, user types manually
                frappe.show_alert({ message: result.error, indicator: "orange" }, 7);
            }

            fields = result.fields || {};
        } catch (e) {
            console.error("Resume parse error:", e);
            frappe.show_alert({
                message: __("Could not read the resume. Please fill the details manually."),
                indicator: "orange"
            }, 7);
        }

        show_resume_dialog(listview, file_url, fields);
    }

    // Step 3: dialog with pre-filled details, Save creates the record
    // function show_resume_dialog(listview, file_url, f) {
    //     const d = new frappe.ui.Dialog({
    //         title: __("New Job Applicant from Resume"),
    //         size: "large",
    //         fields: [
    //             {
    //                 fieldname: "job_title",
    //                 fieldtype: "Link",
    //                 options: "Job Opening",
    //                 label: __("Job Opening"),
    //                 get_query: () => ({ filters: { status: "In Progress" } }),
    //                 change() {
    //                     const opening = d.get_value("job_title");
    //                     if (!opening) return;

    //                     frappe.db.get_value("Job Opening", opening, "custom_work_type")
    //                         .then(r => {
    //                             const work_type = r.message && r.message.custom_work_type;
    //                             if (work_type) d.set_value("custom_work_type", work_type);
    //                         });
    //                 }
    //             },
    //             {
    //                 fieldname: "custom_work_type",
    //                 fieldtype: "Select",
    //                 label: __("Work Type"),
    //                 options: "\nInternal\nExternal",
    //                 reqd: 1
    //             },
    //             {
    //                 fieldname: "applicant_name",
    //                 fieldtype: "Data",
    //                 label: __("Full Name"),
    //                 reqd: 1,
    //                 default: f.applicant_name || ""
    //             },
    //             {
    //                 fieldname: "email_id",
    //                 fieldtype: "Data",
    //                 options: "Email",
    //                 label: __("Email Address"),
    //                 reqd: 1,
    //                 default: f.email_id || ""
    //             },

    //             { fieldtype: "Column Break" },

    //             {
    //                 fieldname: "country",
    //                 fieldtype: "Link",
    //                 options: "Country",
    //                 label: __("Country"),
    //                 default: f.country || ""
    //             },
    //             {
    //                 fieldname: "custom_mobile_number",
    //                 fieldtype: "Data",
    //                 label: __("Mobile Number"),
    //                 reqd: 1,
    //                 default: f.mobile_number || "",
    //                 description: __("Format: +91-9876543210 (country code, then number)")
    //             },
    //             {
    //                 fieldname: "link",
    //                 fieldtype: "Data",
    //                 label: __("LinkedIn / Portfolio Link"),
    //                 default: f.link || ""
    //             },
    //             { fieldtype: "Section Break", label: __("Resume & Skills") },

    //             {
    //                 fieldname: "resume_attachment",
    //                 fieldtype: "Attach",
    //                 label: __("Resume"),
    //                 reqd: 1,
    //                 default: file_url
    //             },
    //             {
    //                 fieldname: "skills",
    //                 fieldtype: "Small Text",
    //                 label: __("Skill Set"),
    //                 default: f.skills || ""
    //             }
    //         ],
    //         primary_action_label: __("Save"),
    //         primary_action(values) {
    //             d.disable_primary_action();

    //             frappe.call({
    //                 method: RESUME_CREATE_API,
    //                 args: { data: values },
    //                 freeze: true,
    //                 freeze_message: __("Saving applicant..."),
    //                 callback(r) {
    //                     const name = r.message && r.message.name;

    //                     d.hide();
    //                     listview.refresh();

    //                     // Refresh the top cards if job_applicant_list.js exposed the reloader
    //                     if (typeof listview.__reload_dashboard === "function") {
    //                         listview.__reload_dashboard();
    //                     }

    //                     frappe.show_alert({
    //                         message: name
    //                             ? __("Job Applicant created: {0}", [
    //                                 `<a href="/app/job-applicant/${encodeURIComponent(name)}">${frappe.utils.escape_html(name)}</a>`
    //                             ])
    //                             : __("Job Applicant created"),
    //                         indicator: "green"
    //                     }, 7);
    //                 },
    //                 error() {
    //                     // Server validation message is already shown by Frappe
    //                     d.enable_primary_action();
    //                 }
    //             });
    //         }
    //     });

    //     d.show();
    // }

    // Add the button to the list view WITHOUT touching job_applicant_list.js:
    // wrap whatever onload already exists (works whichever file loads first).
    const settings = frappe.listview_settings["Job Applicant"] || {};
    const previous_onload = settings.onload;

    settings.onload = function (listview) {
        if (typeof previous_onload === "function") previous_onload.call(this, listview);

        if (!can_upload_resume() || listview.__resume_btn_added) return;
        listview.__resume_btn_added = true;

        const $btn = listview.page.add_inner_button(
            __("Upload Resume"),
            () => open_resume_upload(listview)
        );

        $btn.css({
            background: "linear-gradient(135deg, #12a091 0%, #22489f 100%)",
            color: "#fff",
            border: "none"
        });
    };

    frappe.listview_settings["Job Applicant"] = settings;


    /* ======================================================================
       PART B : FORM PAGE  (attach a resume on the form -> fill empty fields)
       ====================================================================== */

    async function autofill_from_resume(frm) {
        const file_url = frm.doc.resume_attachment;
        if (!file_url) return;

        // Ignore stale responses if the user attaches twice quickly
        frm._resume_parse_seq = (frm._resume_parse_seq || 0) + 1;
        const seq = frm._resume_parse_seq;

        let result;
        try {
            const r = await frappe.call({
                method: RESUME_PARSE_API,
                args: { file_url: file_url, country: frm.doc.country || null },
                freeze: true,
                freeze_message: __("Reading resume...")
            });
            result = r.message || {};
        } catch (e) {
            console.error("Resume parse error:", e);
            frappe.show_alert({
                message: __("Could not read the resume. Please fill the details manually."),
                indicator: "orange"
            });
            return;
        }

        if (seq !== frm._resume_parse_seq) return;

        if (result.error) {
            frappe.show_alert({ message: result.error, indicator: "orange" }, 7);
            return;
        }

        const fields = result.fields || {};
        const filled = [];

        // Country first: the form's country() handler resets the phone picker,
        // so the phone number must be set AFTER the country.
        const order = ["country", "applicant_name", "email_id", "skills", "link", "work_experience","mobile_number"];

        for (const key of order) {
            const value = fields[key];
            const fieldname = RESUME_FIELD_MAP[key];

            if (!value || !fieldname || !frm.fields_dict[fieldname]) continue;

            // Only fill EMPTY fields: never overwrite what the recruiter typed
            if (frm.doc[fieldname]) continue;

            await frm.set_value(fieldname, value);
            filled.push(frm.fields_dict[fieldname].df.label || fieldname);
        }

        if (filled.length) {
            frappe.show_alert({
                message: __("Auto-filled from resume: {0}. Please review.", [filled.join(", ")]),
                indicator: "green"
            }, 7);
        } else {
            frappe.show_alert({
                message: __("No new details found in the resume."),
                indicator: "blue"
            });
        }
    }

    if (ENABLE_FORM_AUTOFILL) {
        frappe.ui.form.on("Job Applicant", {
            resume_attachment(frm) {
                if (!frm.doc.resume_attachment) return;   // attachment cleared
                autofill_from_resume(frm);
            }
        });
    }

})();