/* ============================================================
   Interview form customisation
   Select / Reject / Put On Hold  ->  Feedback dialog opens first
   ============================================================ */

const ACTION_RESULT = {
    "Select": "Selected",
    "Reject": "Rejected",
    "Put On Hold": "On Hold",
};

function is_log_interview(frm) {
    return (frm.doc.custom_interview_detail || "").trim().toLowerCase() ===
        "log an interview";
}

function get_feedback_table_fields() {
    return [
        {
            fieldtype: "Link",
            fieldname: "skill",
            options: "Skill",
            in_list_view: 1,
            label: __("Skill"),
            reqd: 1,
        },
        {
            fieldtype: "Rating",
            fieldname: "rating",
            label: __("Rating"),
            in_list_view: 1,
            reqd: 1,
        },
    ];
}

/* ---------------- Reschedule dialog ---------------- */

function ask_reschedule(frm) {
    return new Promise((resolve, reject) => {
        const d = new frappe.ui.Dialog({
            title: __("Reschedule Interview"),
            fields: [
                { fieldname: "scheduled_on", fieldtype: "Date", label: __("Scheduled On"), reqd: 1 },
                { fieldname: "from_time", fieldtype: "Time", label: __("From Time"), reqd: 1 },
                { fieldname: "to_time", fieldtype: "Time", label: __("To Time"), reqd: 1 },
                {
                    fieldname: "custom_reminder",
                    fieldtype: "Select",
                    label: __("Reminder"),
                    options: [
                        "At time of event", "5 Minutes Before", "10 Minutes Before",
                        "15 Minutes Before", "30 Minutes Before", "1 Hour Before",
                        "2 Hours Before", "1 Day Before",
                    ].join("\n"),
                },
                {
                    fieldname: "custom_reason_for_reschedule",
                    fieldtype: "Text",
                    label: __("Reason for Rescheduling"),
                    reqd: 1,
                },
            ],
            primary_action_label: __("Reschedule"),
            async primary_action(values) {
                const norm = (t) => (t || "").substring(0, 5);
                const unchanged =
                    values.scheduled_on === frm.doc.scheduled_on &&
                    norm(values.from_time) === norm(frm.doc.from_time) &&
                    norm(values.to_time) === norm(frm.doc.to_time);

                if (unchanged) {
                    frappe.msgprint(__("Please change Scheduled On, From Time or To Time."));
                    return;
                }

                d.disable_primary_action();
                try {
                    await frappe.call({
                        method: "teceze.teceze.overrides.interview.reschedule_interview",
                        args: {
                            interview: frm.doc.name,
                            scheduled_on: values.scheduled_on,
                            from_time: values.from_time,
                            to_time: values.to_time,
                            custom_reminder: values.custom_reminder,
                            custom_reason_for_reschedule: values.custom_reason_for_reschedule,
                        },
                    });
                } catch (e) {
                    d.enable_primary_action();
                    return;
                }

                d.hide();
                await frm.reload_doc();
                frappe.show_alert({ message: __("Interview rescheduled"), indicator: "green" });
                reject(); // server already changed the state
            },
        });

        d.onhide = () => reject();
        frappe.dom.unfreeze();
        d.show();
    });
}

/* ---------------- Cancel dialog ---------------- */

function ask_cancel_reason(frm) {
    return new Promise((resolve, reject) => {
        let done = false;

        const d = new frappe.ui.Dialog({
            title: __("Cancel Interview"),
            fields: [
                {
                    fieldname: "custom_reason_for_cancelled",
                    fieldtype: "Text",
                    label: __("Reason for Cancellation"),
                    reqd: 1,
                },
            ],
            primary_action_label: __("Confirm Cancellation"),
            primary_action: async function (values) {
                const reason = (values.custom_reason_for_cancelled || "").trim();

                if (!reason) {
                    frappe.msgprint(__("Please enter the cancellation reason."));
                    return;
                }

                d.disable_primary_action();

                try {
                    await frappe.call({
                        method: "teceze.teceze.overrides.interview.cancel_interview",
                        args: {
                            interview: frm.doc.name,
                            custom_reason_for_cancelled: reason,
                        },
                    });
                } catch (e) {
                    d.enable_primary_action();
                    return;
                }

                done = true;
                d.hide();
                await frm.reload_doc();
                frappe.dom.unfreeze();
                reject(); // server already applied "Cancel Interview"
            },
        });

        d.onhide = () => {
            if (!done) {
                frappe.dom.unfreeze();
                reject();
            }
        };

        frappe.dom.unfreeze();
        d.show();
    });
}

/* ---------------- Feedback dialog (Select / Reject / Put On Hold) ---------------- */

function ask_feedback(frm, result) {
    return new Promise((resolve, reject) => {
        let done = false;

        const fail = (err) => {
            console.error("Interview feedback flow failed:", err);
            frappe.dom.unfreeze();

            if (err !== "dialog closed without submit") {
                frappe.msgprint({
                    title: __("Feedback Error"),
                    message: __("Unable to open the feedback dialog. Check the browser console for details."),
                    indicator: "red",
                });
            }
            reject();
        };

        (async () => {
            // Skill list is optional: dialog must open even if this fails
            let skills = [];
            try {
                const r = await frappe.call({
                    method: "hrms.hr.doctype.interview.interview.get_expected_skill_set",
                    args: { interview_type: frm.doc.interview_type },
                });
                skills = r.message || [];
            } catch (e) {
                console.warn("Skill set load failed, opening empty table:", e);
            }

            const d = new frappe.ui.Dialog({
                title: __("Submit Feedback") + " - " + __(result),
                size: "large",
                static: true,
                fields: [
                    {
                        fieldname: "skill_set",
                        fieldtype: "Table",
                        label: __("Skill Assessment"),
                        cannot_add_rows: false,
                        in_editable_grid: true,
                        reqd: 0,
                        fields: get_feedback_table_fields(),
                        data: skills,
                    },
                    {
                        fieldname: "result_display",
                        fieldtype: "Data",
                        label: __("Result"),
                        default: result,
                        read_only: 1,
                    },
                    {
                        fieldname: "feedback",
                        fieldtype: "Small Text",
                        label: __("Feedback"),
                        reqd: 1,
                    },
                ],
                primary_action_label: __("Submit"),
                primary_action: async function (values) {
                    values.result = result;
                    d.disable_primary_action();

                    try {
                        await frappe.call({
                            method: "hrms.hr.doctype.interview.interview.create_interview_feedback",
                            args: {
                                data: values,
                                interview_name: frm.doc.name,
                                interviewer: frappe.session.user,
                                job_applicant: frm.doc.job_applicant,
                            },
                        });
                    } catch (e) {
                        d.enable_primary_action(); // server error popup already shown
                        return;
                    }

                    done = true;
                    d.hide();

                    try {
                        await frm.reload_doc();
                    } catch (e) {
                        console.error(e);
                    }

                    resolve(); // workflow action (status change) continues now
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

            d.onhide = () => {
                if (!done) fail("dialog closed without submit");
            };

            frappe.dom.unfreeze();
            d.show();

            d.$wrapper.find(".modal-dialog").css({
                "height": "calc(100vh - 40px)",
                "max-height": "calc(100vh - 40px)",
                "margin-top": "20px",
                "margin-bottom": "20px",
            });
            d.$wrapper.find(".modal-content").css({
                "height": "100%",
                "max-height": "100%",
                "display": "flex",
                "flex-direction": "column",
                "overflow": "hidden",
            });
            d.$wrapper.find(".modal-body").css({
                "flex": "1 1 auto",
                "min-height": "0",
                "overflow-y": "auto",
                "overflow-x": "hidden",
            });
            d.$wrapper.find(".modal-header, .modal-footer").css({
                "flex-shrink": "0",
            });
        })().catch(fail);
    });
}

/* ---------------- Form events ---------------- */

frappe.ui.form.on("Interview", {
    setup(frm) {
        // Replace only the HRMS button handler; keep all other HRMS handlers
        frappe.ui.form.off("Interview", "add_custom_buttons");

        frappe.ui.form.on("Interview", {
            add_custom_buttons(frm) {
                if (frm.doc.docstatus === 2 || frm.doc.__islocal) return;

                if (frm.doc.status === "Pending") {
                    frm.add_custom_button(
                        __("Reschedule Interview"),
                        function () {
                            frm.events.show_reschedule_dialog(frm);
                        },
                        __("Actions")
                    );
                }
            },
        });
    },
    
    async job_applicant(frm) {
        if (!frm.doc.job_applicant) return;
    
        const selected_applicant = frm.doc.job_applicant;
    
        const mapping = {
            designation: "designation",
            custom_department: "custom_department",
            resume_link: "resume_link",
            custom_resume: "resume_attachment",
            custom_cover_letter: "cover_letter",
            custom_work_type: "custom_work_type",
            custom_project: "custom_project",
            custom_client: "custom_client",
            custom_end_client: "custom_end_client"
        };
    
        try {
            const r = await frappe.db.get_value(
                "Job Applicant",
                selected_applicant,
                Object.values(mapping)
            );
    
            if (frm.doc.job_applicant !== selected_applicant) return;
            if (!r.message) return;
    
            for (const [target, source] of Object.entries(mapping)) {
                if (frm.fields_dict[target]) {
                    await frm.set_value(
                        target,
                        r.message[source] || ""
                    );
                }
            }
    
        } catch (error) {
            console.error("Applicant mapping failed:", error);
            frappe.msgprint(
                __("Unable to fetch Job Applicant details.")
            );
        }
    },


    refresh(frm) {
        frm.set_query("interviewer", "interview_details", () => ({
            query: "teceze.teceze.overrides.interview.get_interviewers"
        }));
        const date_field = frm.fields_dict.scheduled_on;
        if (!date_field || !date_field.datepicker) return;

        const today = new Date(frappe.datetime.get_today() + "T00:00:00");

        if (is_log_interview(frm)) {
            date_field.datepicker.update({ minDate: null, maxDate: today });
        } else {
            date_field.datepicker.update({ minDate: today, maxDate: null });
        }
    },

    validate(frm) {
        if (!is_log_interview(frm)) return;

        if (
            frm.doc.scheduled_on &&
            frappe.datetime.str_to_obj(frm.doc.scheduled_on) >
                frappe.datetime.str_to_obj(frappe.datetime.get_today())
        ) {
            frappe.msgprint(__("Interview Date cannot be a future date."));
            frappe.validated = false;
            return;
        }

        if (frm.doc.from_time && frm.doc.to_time) {
            if (frm.doc.from_time >= frm.doc.to_time) {
                frappe.msgprint(__("To Time must be later than From Time."));
                frappe.validated = false;
            }
        }
    },

    before_workflow_action(frm) {
        const action = frm.selected_workflow_action;   // <- this line was missing before
        console.log("Workflow action:", action);

        if (action === "Reschedule Interview") {
            return ask_reschedule(frm);
        }
        if (action === "Cancel Interview") {
            return ask_cancel_reason(frm);
        }

        const result = ACTION_RESULT[action];
        if (!result) return;   // not a feedback action, continue normally

        return ask_feedback(frm, result);   // Select / Reject / Put On Hold -> popup
    },
});