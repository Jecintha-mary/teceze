async function fill_from_applicant(frm) {
    if (!frm.doc.job_applicant) return;

    const a = await frappe.db.get_value(
        "Job Applicant",
        frm.doc.job_applicant,
        ["resume_attachment", "job_title"]
    );
    const applicant = a.message || {};

    let description = "";
    if (applicant.job_title) {
        const j = await frappe.db.get_value(
            "Job Opening",
            applicant.job_title,
            "description"
        );
        description = frappe.utils.html2text((j.message || {}).description || "");
    }

    await frm.set_value({
        resume_attachment: applicant.resume_attachment || "",
        job_description: description
    });
}

function open_revision_reason_dialog(frm) {
    return new Promise((resolve, reject) => {
        const d = new frappe.ui.Dialog({
            title: __("Request Revision"),
            size: "small",
            static: true,
            fields: [{
                fieldname: "reason",
                fieldtype: "Small Text",
                label: __("Reason for Revision"),
                reqd: 1,
            }],
            primary_action_label: __("Request Revision"),
            primary_action: async function (values) {
                const reason = (values.reason || "").trim();
                if (!reason) {
                    frappe.msgprint(__("Please enter the reason for revision."));
                    return;
                }

                d.disable_primary_action();
                try {
                    await frappe.call({
                        method: "teceze.teceze.doctype.offer_request.offer_request.request_revision",
                        args: { name: frm.doc.name, reason: reason },
                    });
                } catch (e) {
                    d.enable_primary_action();
                    return;
                }

                d.hide();
                await frm.reload_doc();
                frappe.show_alert({ message: __("Revision requested"), indicator: "orange" });
            },
        });

        const close_btn = $(`
            <button type="button" class="btn btn-link btn-modal-close"
                aria-label="Close" title="Close">
                <span style="font-size: 22px;">&times;</span>
            </button>
        `);
        d.$wrapper.find(".modal-header").append(close_btn);
        close_btn.on("click", () => d.hide());

        // Always reject: the server already did the transition
        d.onhide = () => {
            frappe.dom.unfreeze();
            reject();
        };

        frappe.dom.unfreeze();
        d.show();
    });
}

frappe.ui.form.on("Offer Request", {
    refresh(frm) {
        if (
            frm.is_new() &&
            frm.doc.job_applicant &&
            !frm.doc.resume_attachment &&
            !frm.doc.job_description
        ) {
            fill_from_applicant(frm);
        }

        // Red banner with the Lead's reason
        frm.dashboard.clear_headline();
        if (frm.doc.workflow_state === "Revision Required" && frm.doc.reason_for_revision) {
            frm.dashboard.set_headline(
                `<span style="color:#b91c1c;font-weight:600;">
                    ${__("Revision requested")}: ${frappe.utils.escape_html(frm.doc.reason_for_revision)}
                </span>`
            );
        }
    },

    job_applicant(frm) {
        if (!frm.doc.job_applicant) {
            frm.set_value({ resume_attachment: "", job_description: "" });
            return;
        }
        fill_from_applicant(frm);
    },

    before_workflow_action(frm) {
        if (frm.selected_workflow_action === "Request Revision") {
            return open_revision_reason_dialog(frm);
        }
    }
});