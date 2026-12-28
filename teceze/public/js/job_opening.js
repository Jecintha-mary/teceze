
(function () {
    "use strict";
    /* ---------------- Configuration ---------------- */

    const JO_PIPELINE_FIELD = "custom_pipeline_html";
    const JO_ASSOC_FIELD = "custom_associated_applicants_html";
    function can_bulk_upload() {
    return frappe.perm.has_perm("Job Applicant", "create");
    }

    const JO_STATUS_MAP = {
        "in progress": { state: "current", label: "In Progress" },
        "on hold":     { state: "hold", label: "On Hold" },
        "filled":      { state: "done", label: "Filled" },
        "cancelled":   { state: "rejected", label: "Cancelled" },
        "declined":    { state: "rejected", label: "Declined" },
        "in active":   { state: "rejected", label: "In Active" }
    };
    function open_data_import(frm) {
        if (!can_bulk_upload()) {
            frappe.msgprint(
                __("You do not have permission to use Bulk Upload. Please contact your administrator.")
            );
            return;
        }

        sessionStorage.setItem("return_to_job_opening", frm.doc.name);

        frappe.new_doc("Data Import", {
            reference_doctype: "Job Applicant",
            import_type: "Insert New Records"
        });
    }

    /* ---------------- Shared CSS ---------------- */

    frappe.dom.set_style(`
        /* Associated Applicants */

        .ar-container {
            background: #fff;
            border: 1px solid #e5eaf1;
            border-radius: 12px;
            padding: 14px;
        }

        .ar-main-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 12px;
            flex-wrap: wrap;
            padding-bottom: 18px;
            margin-bottom: 14px;
            border-bottom: 1px solid #edf0f5;
        }

        .ar-main-title {
            color: #172554;
            font-size: 14px;
            font-weight: 700;
            margin: 0;
        }

        .ar-main-subtitle {
            color: #64748b;
            font-size: 11px;
            margin-top: 4px;
        }

        .ar-section {
            background: #fff;
            border: 1px solid #e5eaf1;
            border-radius: 9px;
            margin-bottom: 12px;
            overflow: hidden;
            box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
        }

        .ar-section:last-child {
            margin-bottom: 0;
        }

        .ar-section-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 10px;
            flex-wrap: wrap;
            background: #f8faff;
            padding: 9px 12px;
            min-height: 48px;
        }

        .ar-section-heading {
            display: flex;
            align-items: center;
            gap: 9px;
            min-width: 0;
        }

        .ar-section-icon {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 32px;
            height: 32px;
            flex: 0 0 32px;
            border-radius: 8px;
            background: #eaf1ff;
            color: #2563eb;
            font-size: 15px;
            font-weight: 700;
        }

        .ar-section-title {
            color: #172554;
            font-size: 13px;
            font-weight: 700;
            margin: 0;
        }

        .ar-section-count {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-width: 22px;
            height: 22px;
            padding: 0 7px;
            border-radius: 20px;
            background: #e8eefb;
            color: #2563eb;
            font-size: 11px;
            font-weight: 700;
        }

        .ar-actions {
            display: flex;
            align-items: center;
            gap: 12px;
        }

        .ar-create-btn {
            border: 0;
            background: linear-gradient(135deg, #12a091 0%, #22489f 100%);
            color: #fff;
            border-radius: 6px;
            padding: 6px 12px;
            font-size: 11px;
            font-weight: 700;
            cursor: pointer;
            transition: opacity .2s ease;
        }

        .ar-create-btn:hover {
            opacity: .9;
            color: #fff;
        }

        .ar-view-btn {
            border: 0;
            background: transparent;
            color: #2563eb;
            font-size: 11px;
            font-weight: 700;
            cursor: pointer;
            padding: 5px 2px;
        }

        .ar-view-btn:hover {
            text-decoration: underline;
        }

        .ar-table-wrap {
            width: 100%;
            overflow-x: auto;
        }

        .ar-table {
            width: 100%;
            min-width: 650px;
            border-collapse: collapse;
            margin: 0 !important;
            font-size: 12px;
        }

        .ar-table th {
            background: #fff;
            color: #64748b;
            font-size: 11px;
            font-weight: 700;
            padding: 9px 12px;
            border: 1px solid #edf0f5;
            white-space: nowrap;
        }

        .ar-table td {
            color: #334155;
            padding: 9px 12px;
            border: 1px solid #edf0f5;
            white-space: nowrap;
        }

        .ar-table tbody tr:hover {
            background: #f8fbff;
        }

        .ar-record-link {
            color: #172554;
            font-weight: 600;
            text-decoration: none;
        }

        .ar-record-link:hover {
            color: #2563eb;
            text-decoration: underline;
        }

        .ar-status {
            display: inline-block;
            padding: 3px 9px;
            border-radius: 20px;
            font-size: 11px;
            font-weight: 600;
            background: #eff6ff;
            color: #1d4ed8;
        }

        .ar-status.success {
            background: #dcfce7;
            color: #15803d;
        }

        .ar-status.danger {
            background: #fee2e2;
            color: #b91c1c;
        }

        .ar-status.warning {
            background: #fef3c7;
            color: #92400e;
        }

        .ar-empty {
            padding: 20px 14px;
            text-align: center;
            color: #64748b;
            font-size: 12px;
        }

        /* Opening Status History */

        .jo-timeline {
            background: #fff;
            border: 1px solid #e5eaf1;
            border-radius: 12px;
            padding: 16px;
        }

        .jo-timeline-header {
            display: flex;
            align-items: center;
            gap: 9px;
            padding-bottom: 14px;
            margin-bottom: 16px;
            border-bottom: 1px solid #edf0f5;
        }

        .jo-timeline-icon {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 32px;
            height: 32px;
            border-radius: 8px;
            background: #eaf1ff;
            color: #2563eb;
            font-size: 15px;
        }

        .jo-timeline-title {
            color: #172554;
            font-size: 14px;
            font-weight: 700;
            margin: 0;
        }

        .jo-timeline-item {
            position: relative;
            display: flex;
            gap: 13px;
            padding-bottom: 20px;
        }

        .jo-timeline-item:last-child {
            padding-bottom: 0;
        }

        .jo-timeline-track {
            position: relative;
            width: 20px;
            flex: 0 0 20px;
            display: flex;
            justify-content: center;
        }

        .jo-timeline-track:after {
            content: "";
            position: absolute;
            top: 19px;
            bottom: -4px;
            width: 2px;
            background: #e2e8f0;
        }

        .jo-timeline-item:last-child .jo-timeline-track:after {
            display: none;
        }

        .jo-timeline-dot {
            width: 12px;
            height: 12px;
            border-radius: 50%;
            background: #007ba7;
            border: 3px solid #dff3f8;
            margin-top: 3px;
            z-index: 1;
        }

        .jo-timeline-dot.hold {
            background: #d97706;
            border-color: #fef3c7;
        }

        .jo-timeline-dot.done {
            background: #047857;
            border-color: #d1fae5;
        }

        .jo-timeline-dot.rejected {
            background: #dc2626;
            border-color: #fee2e2;
        }

        .jo-timeline-dot.current {
            background: #007ba7;
            border-color: #dff3f8;
        }

        .jo-timeline-content {
            flex: 1;
            min-width: 0;
            padding: 10px 12px;
            border: 1px solid #edf0f5;
            border-radius: 8px;
            background: #fff;
        }

        .jo-timeline-state {
            color: #172554;
            font-size: 13px;
            font-weight: 700;
        }

        .jo-timeline-transition {
            color: #64748b;
            font-size: 11px;
            margin-top: 4px;
        }

        .jo-timeline-meta {
            color: #64748b;
            font-size: 11px;
            margin-top: 7px;
        }

        @media (max-width: 600px) {
            .ar-container {
                padding: 10px;
            }

            .ar-main-header,
            .ar-section-header {
                align-items: flex-start;
            }

            .ar-actions {
                width: 100%;
                justify-content: flex-end;
            }
        }
    `, "job-opening-custom-css");

    /* ---------------- Common Helpers ---------------- */

    function escape_html(value) {
        return frappe.utils.escape_html(
            value === null || value === undefined
                ? ""
                : String(value)
        );
    }

    function display_value(value) {
        return value === null || value === undefined || value === ""
            ? "-"
            : escape_html(value);
    }

    function get_status_class(value) {
        const status = String(value || "").toLowerCase();

        if (/selected|accepted|approved|submitted|signed|joined|completed|filled/.test(status)) {
            return "success";
        }

        if (/rejected|failed|cancelled|declined|inactive/.test(status)) {
            return "danger";
        }

        if (/pending|hold|process|waiting|open|progress/.test(status)) {
            return "warning";
        }

        return "";
    }

    /* ---------------- Opening Status Pipeline ---------------- */

    async function render_job_pipeline(frm) {
        const field = frm.get_field(JO_PIPELINE_FIELD);

        if (!field || !field.$wrapper) return;

        const $wrapper = field.$wrapper;

        if (frm.is_new()) {
            $wrapper.html(`
                <div class="ar-empty">
                    Save the Job Opening to view its status history.
                </div>
            `);
            return;
        }

        frm._jo_pipeline_seq = (frm._jo_pipeline_seq || 0) + 1;
        const sequence = frm._jo_pipeline_seq;

        $wrapper.html(`
            <div class="ar-empty">Loading status history...</div>
        `);

        try {
            const response = await frappe.call({
                method: "teceze.teceze.overrides.job_opening.get_job_opening_activity_log",
                args: {
                    job_opening: frm.doc.name
                }
            });

            if (sequence !== frm._jo_pipeline_seq) return;

            const activities = response.message?.activities || [];

            if (!activities.length) {
                $wrapper.html(`
                    <div class="ar-empty">
                        No status history found.
                    </div>
                `);
                return;
            }

            const html = activities.map(activity => {
                const rawState = activity.new_state || "";
                const normalized = rawState.toLowerCase();

                const config = JO_STATUS_MAP[normalized] || {
                    state: "current",
                    label: rawState
                };

                const stateLabel = config.label || rawState;

                const transition = activity.old_state
                    ? `
                        <div class="jo-timeline-transition">
                            ${display_value(activity.old_state)}
                            &rarr;
                            ${display_value(stateLabel)}
                        </div>
                    `
                    : "";

                const user = activity.user_name ||
                    activity.user ||
                    "System";

                let date = display_value(activity.creation);

                if (activity.creation) {
                    date = escape_html(
                        frappe.datetime.str_to_user(activity.creation)
                    );
                }

                return `
                    <div class="jo-timeline-item">
                        <div class="jo-timeline-track">
                            <span class="jo-timeline-dot ${escape_html(config.state)}"></span>
                        </div>

                        <div class="jo-timeline-content">
                            <div class="jo-timeline-state">
                                ${display_value(stateLabel)}
                            </div>

                            ${transition}

                            <div class="jo-timeline-meta">
                                ${display_value(user)}
                                &nbsp;·&nbsp;
                                ${date}
                            </div>
                        </div>
                    </div>
                `;
            }).join("");

            $wrapper.html(`
                <div class="jo-timeline">
                    <div class="jo-timeline-header">
                        <span class="jo-timeline-icon">↗</span>
                        <h4 class="jo-timeline-title">
                            Opening Status History
                        </h4>
                    </div>

                    ${html}
                </div>
            `);

        } catch (error) {
            console.error("Job Opening pipeline error:", error);

            if (sequence === frm._jo_pipeline_seq) {
                $wrapper.html(`
                    <div class="ar-empty" style="color:#dc2626;">
                        Unable to load Opening Status Pipeline.
                    </div>
                `);
            }
        }
    }

    /* ---------------- Associated Applicants ---------------- */

    async function render_job_opening_records(frm) {
        const field = frm.get_field(JO_ASSOC_FIELD);

        if (!field || !field.$wrapper) {
            console.warn(
                "Associated Applicants HTML field not found:",
                JO_ASSOC_FIELD
            );
            return;
        }

        const $wrapper = field.$wrapper;

        if (frm.is_new()) {
            $wrapper.html(`
                <div class="ar-empty">
                    Save the Job Opening to view associated applicants.
                </div>
            `);
            return;
        }
        

        frm._jar_seq = (frm._jar_seq || 0) + 1;
        const sequence = frm._jar_seq;

        $wrapper.html(`
            <div class="ar-empty">Loading applicants...</div>
        `);

        try {
            const response = await frappe.call({
                method: "teceze.teceze.overrides.job_opening.get_job_opening_details",
                args: {
                    job_opening: frm.doc.name
                }
            });

            if (sequence !== frm._jar_seq) return;

            const applicants = response.message?.applicants || [];
            const show_applicant_actions =
                (frm.doc.status || "").trim().toLowerCase() === "in progress";

            const columns = [
                ["Applicant ID", "name"],
                ["Name", "applicant_name"],
                ["Email", "email_id"],
                ["Work Type", "custom_work_type"],
                ["Status", "status"],
                ["Assigned Recruiter", "custom_assigned_recruiter"],
                ["Applied On", "creation"]
            ];

            const header = columns.map(column =>
                `<th>${escape_html(column[0])}</th>`
            ).join("");

            const body = applicants.map(applicant => {
                const cells = columns.map(column => {
                    const fieldname = column[1];
                    const value = applicant[fieldname];

                    if (fieldname === "name") {
                        return `
                            <td>
                                <a href="#"
                                   class="ar-record-link jar-open-applicant"
                                   data-name="${escape_html(applicant.name)}">
                                    ${display_value(value)}
                                </a>
                            </td>
                        `;
                    }

                    if (fieldname === "status") {
                        return `
                            <td>
                                <span class="ar-status ${get_status_class(value)}">
                                    ${display_value(value)}
                                </span>
                            </td>
                        `;
                    }

                    if (fieldname === "creation" && value) {
                        return `
                            <td>
                                ${escape_html(
                                    frappe.datetime.str_to_user(value)
                                )}
                            </td>
                        `;
                    }

                    return `<td>${display_value(value)}</td>`;
                }).join("");

                return `<tr>${cells}</tr>`;
            }).join("");

            $wrapper.html(`
                <div class="ar-container">
                    <div class="ar-main-header">
                        <div>
                            <h4 class="ar-main-title">
                                Associated Applicants
                            </h4>
                            <div class="ar-main-subtitle">
                                Applicants linked to this Job Opening
                            </div>
                        </div>

                        <div class="ar-actions">
                            ${show_applicant_actions ? `
                            <button type="button"
                                    class="ar-create-btn jar-new-applicant">
                                + Create Applicant
                            </button>
                            <button type="button"
                                class="ar-create-btn jar-bulk-upload">
                                + Bulk Resume Upload
                            </button>
                            `:""}

                            <button type="button"
                                    class="ar-view-btn jar-view-all">
                                View All &rarr;
                            </button>
                        </div>
                    </div>

                    <div class="ar-section">
                        <div class="ar-section-header">
                            <div class="ar-section-heading">
                                <span class="ar-section-icon">👥</span>
                                <h5 class="ar-section-title">
                                    Applicants
                                </h5>
                                <span class="ar-section-count">
                                    ${applicants.length}
                                </span>
                            </div>
                        </div>

                        ${
                            applicants.length
                                ? `
                                    <div class="ar-table-wrap">
                                        <table class="ar-table">
                                            <thead>
                                                <tr>${header}</tr>
                                            </thead>
                                            <tbody>${body}</tbody>
                                        </table>
                                    </div>
                                `
                                : `
                                    <div class="ar-empty">
                                        No applicants found for this Job Opening.
                                    </div>
                                `
                        }
                    </div>
                </div>
            `);

            $wrapper.off("click.jar");
            $wrapper.on("click.jar", ".jar-bulk-upload", function () {
                open_data_import(frm);
            });

            // Open selected Job Applicant
            $wrapper.on(
                "click.jar",
                ".jar-open-applicant",
                function (event) {
                    event.preventDefault();

                    frappe.set_route(
                        "Form",
                        "Job Applicant",
                        $(this).attr("data-name")
                    );
                }
            );

            $wrapper.on(
                "click.jar",
                ".jar-new-applicant",
                function () {
                    open_applicant_dialog(frm);
                }
            );

            // View all applicants linked to current Job Opening
            $wrapper.on(
                "click.jar",
                ".jar-view-all",
                function () {
                    frappe.route_options = {
                        job_title: frm.doc.name
                    };

                    frappe.set_route("List", "Job Applicant");
                }
            );

        } catch (error) {
            console.error("Associated Applicants error:", error);

            if (sequence === frm._jar_seq) {
                $wrapper.html(`
                    <div class="ar-empty" style="color:#dc2626;">
                        Unable to load Associated Applicants.
                    </div>
                `);
            }
        }
    }

    /* ---------------- Posting Title Fix ---------------- */

    function remove_standard_designation_handler() {
        if (typeof frappe.ui.form.off === "function") {
            frappe.ui.form.off("Job Opening", "designation");

            console.log(
                "Job Opening Designation handlers cleared."
            );
        } else {
            console.warn(
                "Frappe form off handler is unavailable."
            );
        }
    }

    /* ---------------- Compatibility Wrappers ---------------- */

    async function fill_applicants_table(frm) {
        if (!frm || frm.is_new()) return [];

        await render_job_opening_records(frm);

        return [];
    }

    function set_status_formatter() {
        return;
    }

    window.fill_job_opening_applicants_table =
        fill_applicants_table;

    window.set_job_opening_status_formatter =
        set_status_formatter;


/* ---------------- Create Applicant using Quick Entry ---------------- */

function open_applicant_dialog(frm) {
    if (frm.is_new()) {
        frappe.msgprint(__("Please save the Job Opening first."));
        return;
    }

    const job = frm.doc;
    const work_type = job.custom_work_type || "";

    const applicant_defaults = {
        job_title: job.name,
        country: job.custom_country || "",
        custom_work_type: work_type,
        custom_project: job.custom_project || "",
        custom_client: job.custom_client || "",
        custom_end_client: job.custom_end_clients || ""
    };

    if (work_type === "Internal") {
        applicant_defaults.custom_department = job.department || "";
        applicant_defaults.custom_department_external = "";
    } else if (work_type === "External") {
        applicant_defaults.custom_department_external =
            job.custom_department_external || "";
        applicant_defaults.custom_department = "";
    }

    frappe.new_doc("Job Applicant", applicant_defaults);
}

    /* ---------------- Country-based Currency Filter ---------------- */

    async function load_country_currency(frm) {
        frm._country_currency = "";

        if (!frm.doc.custom_country) return;

        const response = await frappe.db.get_value(
            "Country",
            frm.doc.custom_country,
            "custom_currency"
        );

        frm._country_currency =
            response.message?.custom_currency || "";
    }

    /* ---------------- Job Opening Events ---------------- */

    frappe.ui.form.on("Job Opening", {

        async onload(frm) {
            await load_country_currency(frm);

            if (!frm.doc.currency && frm._country_currency) {
                await frm.set_value(
                    "currency",
                    frm._country_currency
                );
            }
        },

        setup(frm) {
            remove_standard_designation_handler();

            frm.set_query("custom_client", () => ({
                filters: {
                    disabled: 0
                }
            }));

            frm.set_query("custom_project", () => ({
                filters: {
                    project_type: "External",
                    custom_client: frm.doc.custom_client || "",
                    status: [
                        "not in",
                        ["Completed", "Cancelled"]
                    ]
                }
            }));

            frm.set_query("custom_city", () => ({
                filters: {
                    country: frm.doc.custom_country || ""
                }
            }));

            frm.set_query("currency", () => ({
                filters: {
                    name: frm._country_currency || ["=", ""]
                }
            }));
            frm.set_query("custom_assigned_recruiter", function () {
                return {
                    query: "teceze.teceze.overrides.job_opening.get_recruitment_users"
                };
            });
            frm.set_query("custom_hiring_manager", function () {
                return {
                    filters: {
                        enabled: 1
                    }
                };
            });
            // Filter Employment Type based on Work Type
            frm.set_query("employment_type", function () {
                return {
                    filters: {
                        custom_work_type: frm.doc.custom_work_type || ""
                    }
                };
            });
        },
        async custom_work_type(frm) {
            await frm.set_value("employment_type", "");
        },

        custom_client(frm) {
            frm.set_value("custom_project", "");
        },

        async custom_country(frm) {
            await frm.set_value("custom_city", "");
            await frm.set_value("currency", "");

            await load_country_currency(frm);

            if (frm._country_currency) {
                await frm.set_value(
                    "currency",
                    frm._country_currency
                );
            }
        },

        async refresh(frm) {
            await Promise.all([
                render_job_pipeline(frm),
                render_job_opening_records(frm)
            ]);
        },
        before_workflow_action(frm) {
            if (frm.selected_workflow_action !== "Mark as Filled") return;
            console.log("WF action:", JSON.stringify(frm.selected_workflow_action));

            const required = cint(frm.doc.custom_number_of_positions);
            console.log("required:", required);

            return frappe.call({
                method: "frappe.client.get_count",
                args: {
                    doctype: "Job Applicant",
                    filters: { job_title: frm.doc.name }
                }
            }).then(r => {
                const filled = cint(r.message);

                // Positions completed -> dialog vendam, direct-aa allow
                if (filled >= required) return;

                // Not completed -> dialog open
                frappe.dom.unfreeze();

                return new Promise((resolve, reject) => {
                    let done = false;

                    const d = new frappe.ui.Dialog({
                        title: __("Reason for Marking as Filled"),
                        static: true,
                        fields: [
                            {
                                fieldtype: "HTML",
                                fieldname: "info",
                                options: `<p class="text-muted">${__(
                                    "Only {0} of {1} positions are completed. Please enter the reason.",
                                    [filled, required]
                                )}</p>`
                            },
                            {
                                fieldname: "reason",
                                fieldtype: "Small Text",
                                label: __("Reason"),
                                reqd: 1,
                                default: frm.doc.custom_reason || ""
                            }
                        ],
                        primary_action_label: __("Submit"),
                        primary_action: async (values) => {
                            const reason = (values.reason || "").trim();

                            if (!reason) {
                                frappe.msgprint(__("Please enter the reason."));
                                return;
                            }

                            d.disable_primary_action();

                            try {
                                // Direct-aa DB-la save pannu (workflow reload-ku munnadi)
                                await frappe.db.set_value(
                                    "Job Opening",
                                    frm.doc.name,
                                    "custom_reason",
                                    reason
                                );

                                // Form-layum update pannu
                                frm.doc.custom_reason = reason;
                                frm.refresh_field("custom_reason");
                            } catch (e) {
                                console.error("Reason save error:", e);
                                d.enable_primary_action();
                                return;
                            }

                            done = true;
                            d.hide();
                            resolve();   // ippo workflow continue aagum
                        }
                    });

                    d.onhide = () => {
                        if (!done) {
                            frappe.dom.unfreeze();
                            reject();    // close pannina action stop
                        }
                    };

                    d.show();
                });
            });
        },
    });

})();

