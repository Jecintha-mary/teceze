
frappe.ui.form.on("Employee Separation", {
    refresh(frm) {
        show_notice_period(frm);
        render_employee_activity_log(frm);
    }
});


// =====================================================
// 1. SHOW NOTICE PERIOD FROM TECEZE SETTINGS
// =====================================================

function show_notice_period(frm) {

    // Do not change notice period after resignation submission
    if (frm.doc.custom_resignation_submitted) return;

    if (
        !frm.is_new() &&
        frm.doc.custom_workflow_state &&
        frm.doc.custom_workflow_state !== "Draft"
    ) {
        return;
    }

    frm.set_df_property("custom_notice_period", "hidden", 0);

    frappe.call({
        method: "teceze.teceze.overrides.employee_separation.get_default_notice_period",

        callback(r) {
            if (
                r.message &&
                !frm.doc.custom_resignation_submitted &&
                (
                    frm.is_new() ||
                    frm.doc.custom_workflow_state === "Draft"
                )
            ) {
                if (frm.doc.custom_notice_period !== r.message) {
                    frm.set_value("custom_notice_period", r.message);
                }
            }
        }
    });
}


// =====================================================
// 2. EMPLOYEE ACTIVITY LOG
// =====================================================

function render_employee_activity_log(frm) {

    const wrapper = frm.fields_dict.custom_activity_log?.$wrapper;

    if (!wrapper) return;

    let history = [];

    try {
        history = JSON.parse(
            frm.doc.custom_activity_history || "[]"
        );

        if (!Array.isArray(history)) {
            history = [];
        }

    } catch (e) {
        history = [];
    }

    // Escape HTML to prevent unsafe content
    const escapeHTML = (value) =>
        frappe.utils.escape_html(String(value ?? ""));


    // =================================================
    // NO ACTIVITY AVAILABLE
    // =================================================

    if (!history.length) {

        wrapper.html(`
            <div style="
                padding:25px;
                text-align:center;
                color:#64748b;
                border:1px solid #dce6ef;
                border-radius:10px;
                background:#ffffff;
            ">
                No activity recorded yet.
            </div>
        `);

        return;
    }


    // Latest activity appears first
    const entries = [...history].reverse();


    // =================================================
    // WORKFLOW STATUS LABELS
    // Used for older activity entries without titles
    // =================================================

    const activity_labels = {
        "Draft": "Sent Back to Employee",
        "Pending Manager Approval": "Resubmitted",
        "Pending HR Review": "Manager Approved",
        "Pending Exit Process": "HR Approved - Exit Process Initiated",
        "Exit Interview Submitted": "Exit Interview Submitted",
        "Pending Final Closure": "Pending Final Closure",
        "Completed": "Final Exit Completed",
        "Rejected": "Rejected",
        "Cancelled": "Resignation Cancelled"
    };


    // =================================================
    // ACTIVITY LOG CONTAINER
    // =================================================

    let html = `
        <div style="
            max-width:1000px;
            margin:15px auto;
            padding:20px 25px;
            border:1px solid #dce6ef;
            border-radius:12px;
            background:#ffffff;
        ">

            <h4 style="
                margin:0 0 22px;
                color:#234b70;
                font-weight:600;
            ">
                Activity Log
            </h4>

            <div style="
                border-left:2px solid #dce6ef;
                margin-left:12px;
            ">
    `;


    // =================================================
    // LOOP THROUGH ACTIVITY HISTORY
    // =================================================

    entries.forEach((entry) => {

        const user = escapeHTML(
            entry.user_name || entry.user || "Unknown User"
        );

        let date = "Date unavailable";

        if (entry.creation) {
            try {
                date = escapeHTML(
                    frappe.datetime.str_to_user(entry.creation)
                );
            } catch (e) {
                date = escapeHTML(entry.creation);
            }
        }

        let action = "";
        let activity_color = "#234b70";
        let activity_status = "Recorded";
        let status_color = "#64748b";


        // =================================================
        // 1. EMPLOYEE RESIGNATION SUBMITTED
        // =================================================

        if (entry.event === "Raised") {

            action = `
                <strong style="color:#234b70;">
                    Resignation Raised
                </strong>
            `;

            activity_color = "#3979ad";
            activity_status = "Submitted";
            status_color = "#3979ad";
        }


        // =================================================
        // 2. IT / FINANCE CLEARANCE COMPLETED
        // =================================================

        else if (entry.event === "Milestone") {

            activity_color = "#166534";

            action = `
                <strong style="color:#166534;">
                    ${escapeHTML(
                        entry.title || "Clearance Completed"
                    )}
                </strong>

                ${
                    entry.clearance_id
                        ? `
                            <span style="
                                color:#64748b;
                                font-size:12px;
                                margin-left:8px;
                            ">
                                ${escapeHTML(entry.clearance_id)}
                            </span>
                        `
                        : ""
                }
            `;

            activity_status = "✓ Completed";
            status_color = "#166534";
        }


        // =================================================
        // 3. NORMAL WORKFLOW STATE TRANSITIONS
        // =================================================

        else {

            const old_state = escapeHTML(
                entry.old_state || "Raised"
            );

            const new_state = escapeHTML(
                entry.new_state || "Unknown"
            );

            action = `
                <span style="color:#64748b;">
                    ${old_state}
                </span>

                <span style="
                    padding:0 8px;
                    color:#64748b;
                ">
                    →
                </span>

                <strong style="color:#234b70;">
                    ${new_state}
                </strong>
            `;


            // Prefer descriptive title saved by Python.
            // Fall back to state-based labels for older entries.
            activity_status =
                entry.title ||
                activity_labels[entry.new_state] ||
                "Workflow Updated";


            // Status colors
            if (entry.new_state === "Completed") {

                activity_color = "#166534";
                status_color = "#166534";

            } else if (entry.new_state === "Rejected") {

                activity_color = "#dc2626";
                status_color = "#dc2626";

            } else if (entry.new_state === "Cancelled") {

                activity_color = "#64748b";
                status_color = "#64748b";

            } else if (entry.new_state === "Draft") {

                activity_color = "#d97706";
                status_color = "#d97706";

            } else {

                activity_color = "#3979ad";
                status_color = "#3979ad";
            }
        }


        // =================================================
        // 4. TIMELINE ENTRY
        // =================================================

        html += `
            <div style="
                position:relative;
                padding:0 0 22px 25px;
                margin-left:0;
                border-bottom:1px solid #edf1f5;
            ">

                <span style="
                    position:absolute;
                    left:-8px;
                    top:5px;
                    width:12px;
                    height:12px;
                    background:#ffffff;
                    border:2px solid ${activity_color};
                    border-radius:50%;
                ">
                </span>

                <div style="
                    display:flex;
                    justify-content:space-between;
                    align-items:center;
                    flex-wrap:wrap;
                    gap:8px;
                ">

                    <div style="
                        font-size:14px;
                        color:#334155;
                    ">
                        ${action}
                    </div>

                    <span style="
                        color:#64748b;
                        font-size:12px;
                    ">
                        ${date}
                    </span>

                </div>

                <div style="
                    display:flex;
                    justify-content:space-between;
                    align-items:center;
                    flex-wrap:wrap;
                    gap:8px;
                    margin-top:12px;
                ">

                    <span style="
                        color:#334155;
                        font-size:13px;
                    ">
                        ${user}
                    </span>

                    <span style="
                        color:${status_color};
                        font-size:12px;
                        font-weight:600;
                    ">
                        ${escapeHTML(activity_status)}
                    </span>

                </div>

            </div>
        `;
    });


    // =================================================
    // CLOSE ACTIVITY LOG CONTAINER
    // =================================================

    html += `
            </div>
        </div>
    `;

    wrapper.html(html);
}
