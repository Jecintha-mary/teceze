
(function () {
    "use strict";
const AAL_FIELD = "custom_status_mapping";

const AAL_PALETTE = {
    "open":                      "#4E4780",
    "associated":                "#365A7E",
    "interview scheduled":       "#7C5330",
    "interview selected":        "#3A6445",
    "interview rejected":        "#B91C1C",
    "shortlist":                 "#6E4673",
    "offer request sent to hr":  "#2F6360",
    "sent for support doc":      "#695A24",
    "offer sent to candidate":   "#2F5F70",
    "bgv processed":             "#3A6445",
    "bgv procressed":            "#3A6445",
    "bgv on hold":               "#7F4A39",
    "bgv failed":                "#B91C1C",
    "offer accepted":            "#3A6445",
    "offer rejected":            "#B91C1C",
    "joined":                    "#15803d",
    "no show":                   "#B91C1C",
    "rejected":                  "#B91C1C"
};

function aal_color(state) {
    const s = String(state || "").trim().toLowerCase();
    if (AAL_PALETTE[s]) return AAL_PALETTE[s];
    if (/^l\d+ interview scheduled$/.test(s)) return AAL_PALETTE["interview scheduled"];
    if (/^l\d+ interview selected$/.test(s)) return AAL_PALETTE["interview selected"];

    return "#475469";
}
function aal_is_negative(state) {
    return /rejected|failed|no show/i.test(state || "");
}
function aal_initials(name) {
    const parts = (name || "U").trim().split(/\s+/);
    return parts.length === 1
        ? parts[0].slice(0, 2).toUpperCase()
        : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function aal_format_ts(ts) {
    if (!ts) return "";
    const m = String(ts).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2}:\d{2})/);
    return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}` : frappe.utils.escape_html(ts);
}
async function aal_get_activities(frm) {
    const r = await frappe.call({
        method: "teceze.teceze.overrides.job_applicant.get_applicant_activity_log",
        args: { applicant: frm.doc.name }
    });
    return (r.message && r.message.activities) || [];
}
async function render_applicant_activity_log(frm) {
    const field = frm.fields_dict[AAL_FIELD];
    const wrapper = field && field.$wrapper;
    if (!wrapper) return;

    if (frm.is_new()) {
        wrapper.html(`
            <div style="padding:18px;color:#64748b;font-size:13px;background:#fff;border:1px solid #e5e7eb;border-radius:8px;">
                Save the applicant to view status history.
            </div>
        `);
        return;
    }

    frm._aal_seq = (frm._aal_seq || 0) + 1;
    const seq = frm._aal_seq;

    let activities = [];
    try {
        activities = await aal_get_activities(frm);
    } catch (e) {
        console.error("Applicant activity log error:", e);
        wrapper.html(`<div class="text-danger">Unable to load activity log.</div>`);
        return;
    }

    if (seq !== frm._aal_seq) return;   // ignore stale response

    const esc = frappe.utils.escape_html;

    const rowsHtml = activities.map((item, idx) => {
        const oldState = item.old_state || "";
        const newState = item.new_state || "";
        const color = aal_color(newState);
        const userName = item.user_name || frappe.user.full_name(item.user) || item.user || "User";
        const isFirst = idx === 0;
        const isLast = idx === activities.length - 1;

        const negative = aal_is_negative(newState);

        // Last row = current status, others = completed
        const badge = negative
            ? { text: "Rejected", color: "#dc2626", icon: "✕" }
            : isLast
                ? { text: "Current", color: "#007ba7", icon: "●" }
                : { text: "Completed", color: "#15803d", icon: "✓" };

        const titleHtml = oldState
            ? `<span style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;line-height:1.4;">
                    <span style="color:#64748b;font-size:13.5px;font-weight:500;">${esc(oldState)}</span>
                    <span style="color:#94a3b8;font-size:13px;font-weight:500;">→</span>
                    <span style="color:${color};font-size:14px;font-weight:700;">${esc(newState)}</span>
               </span>`
            : `<span style="color:${color};font-size:14px;font-weight:700;line-height:1.4;">${esc(newState)}</span>`;

        return `
            <div style="display:grid;grid-template-columns:28px 1fr;gap:12px;position:relative;">
                <div style="display:flex;flex-direction:column;align-items:center;position:relative;">
                    ${!isFirst
                        ? `<div style="width:1.5px;height:14px;background:#e2e8f0;"></div>`
                        : `<div style="height:14px;"></div>`}
                    <span style="width:10px;height:10px;border-radius:50%;border:2px solid ${color};background:#fff;flex-shrink:0;z-index:1;"></span>
                    ${!isLast
                        ? `<div style="width:1.5px;flex:1;background:#e2e8f0;min-height:48px;"></div>`
                        : ``}
                </div>

                <div style="padding:10px 4px 16px 0;${!isLast ? "border-bottom:1px solid #f1f5f9;" : "padding-bottom:6px;"}">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px;">
                        <div>${titleHtml}</div>
                        <div style="font-size:12.5px;color:#64748b;white-space:nowrap;font-variant-numeric:tabular-nums;">
                            ${aal_format_ts(item.creation)}
                        </div>
                    </div>

                    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
                        <div style="display:flex;align-items:center;gap:10px;">
                            <span style="width:26px;height:26px;border-radius:50%;background:#f8fafc;border:1px solid #cbd5e1;color:#475569;font-size:11px;font-weight:600;display:inline-flex;align-items:center;justify-content:center;">
                                ${esc(aal_initials(userName))}
                            </span>
                            <span style="font-size:13px;color:#334155;font-weight:500;">${esc(userName)}</span>
                        </div>

                        <span style="font-size:12.5px;color:${badge.color};font-weight:600;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;">
                            <span>${badge.icon}</span>
                            <span>${badge.text}</span>
                        </span>
                    </div>
                </div>
            </div>
        `;
    }).join("");

    wrapper.html(`
        <div style="background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:12px 18px;">
            ${rowsHtml}
        </div>
    `);
}
    const JOB_FIELD = "job_title";
    const PIPELINE_TAB_LABEL = "Details";
    const RELATED_INTERVIEWS_FIELD = "custom_related_interviews";

    const PA_STATUS_MAP = {
        "open": { node: "open", state: "process" },
        "associated": { node: "associated", state: "process" },

        "interview scheduled": { node: "interview", state: "process" },
        "interview selected": { node: "interview", state: "done" },
        "interview rejected": { node: "interview", state: "rejected" },

        "shortlist": { node: "shortlist", state: "process" },

        "offer request sent to hr": { node: "offer_request", state: "process" },
        "sent for support doc": { node: "support_doc", state: "process" },
        "offer sent to candidate": { node: "offer_sent", state: "process" },

        "bgv procressed": { node: "bgv", state: "done" },
        "bgv processed": { node: "bgv", state: "done" },
        "bgv on hold": { node: "bgv", state: "process", label: "BGV On Hold" },
        "bgv failed": { node: "bgv", state: "rejected", label: "BGV Failed" },

        "offer accepted": { node: "offer_accepted", state: "done" },
        "offer rejected": { node: "offer_rejected", state: "rejected" },

        "joined": { node: "joined", state: "done" },
        "no show": { node: "joined", state: "rejected", label: "No Show" }
    };

    for (let n = 1; n <= 5; n++) {
        PA_STATUS_MAP[`l${n} interview scheduled`] = {
            node: "interview",
            state: "process",
            level: n
        };

        PA_STATUS_MAP[`l${n} interview selected`] = {
            node: "interview",
            state: "done",
            level: n
        };
    }

    const pa_norm = s => String(s || "").trim().toLowerCase();


    const fmt = d => d ? moment(d).format("DD MMM YYYY") : "";

    /* ---------------- Send Offer Request button ---------------- */

    // function setup_offer_request_button(frm) {
    //     if (frm.doc.__islocal) return;

    //     frm.remove_custom_button(__("Send Offer Request"));

    //     if (
    //         pa_norm(frm.doc.status) !== "shortlist" ||
    //         pa_norm(frm.doc.custom_work_type) !== "external"
    //     ) return;

    //     frm.add_custom_button(__("Send Offer Request"), () => {
    //         frappe.new_doc("Offer Request", {
    //             job_applicant: frm.doc.name
    //         });
    //     }).addClass("btn-primary");
    // }


    /* ---------------- Related Interviews HTML ---------------- */

    async function render_related_interviews(frm) {
        const field = frm.get_field(RELATED_INTERVIEWS_FIELD);

        if (!field) {
            console.warn("HTML field not found: " + RELATED_INTERVIEWS_FIELD);
            return;
        }

        const $wrapper = field.$wrapper;

        if (frm.is_new()) {
            $wrapper.html(`
                <div class="text-muted text-center">
                    Save the Job Applicant to view related interviews.
                </div>
            `);
            return;
        }

        frm._related_interviews_seq =
            (frm._related_interviews_seq || 0) + 1;

        const request_seq = frm._related_interviews_seq;

        // Do not replace an already displayed table with a loading message.
        if (!$wrapper.find(".related-interviews-content").length) {
            $wrapper.html(`
                <div class="related-interviews-content text-muted text-center">
                    Loading related interviews...
                </div>
            `);
        }

        try {
            const interviews = await frappe.db.get_list("Interview", {
                filters: {
                    job_applicant: frm.doc.name
                },
                fields: [
                    "name",
                    "interview_type",
                    "scheduled_on",
                    "status"
                ],
                order_by: "creation desc",
                limit: 100
            });

            if (
                request_seq !== frm._related_interviews_seq ||
                !$(frm.wrapper).length
            ) return;

            if (!interviews.length) {
                $wrapper.html(`
                    <div class="related-interviews-content text-muted text-center">
                        No related interviews found.
                    </div>
                `);
                return;
            }

            const esc = frappe.utils.escape_html;

            const rows = interviews.map(interview => {
                const interview_name = esc(interview.name || "");
                const interview_url =
                    "/app/interview/" + encodeURIComponent(interview.name);

                const scheduled_date = interview.scheduled_on
                    ? esc(frappe.datetime.str_to_user(interview.scheduled_on))
                    : "-";

                return `
                    <tr>
                        <td>
                            <a href="${interview_url}">
                                ${interview_name}
                            </a>
                        </td>
                        <td>${esc(interview.interview_type || "-")}</td>
                        <td>${scheduled_date}</td>
                        <td>${esc(interview.status || "-")}</td>
                    </tr>
                `;
            }).join("");

            $wrapper.html(`
                <div class="related-interviews-content table-responsive">
                    <table class="table table-bordered table-hover">
                        <thead>
                            <tr>
                                <th>Interview ID</th>
                                <th>Interview Type</th>
                                <th>Scheduled On</th>
                                <th>Status</th>
                            </tr>
                        </thead>
                        <tbody>${rows}</tbody>
                    </table>
                </div>
            `);

        } catch (error) {
            if (request_seq !== frm._related_interviews_seq) return;

            console.error("Related Interviews loading error:", error);

            $wrapper.html(`
                <div class="text-danger">
                    Unable to load related interviews.
                </div>
            `);
        }
    }

    const ic = inner => `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

    const DOC_PATH =
        '<path d="M14 3v4a1 1 0 0 0 1 1h4"/>' +
        '<path d="M17 21h-10a2 2 0 0 1-2-2v-14a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z"/>';

    const ICON = {
        doc: ic(DOC_PATH + '<path d="M9 15l2 2l4-4"/>'),

        file: ic(DOC_PATH + '<path d="M9 17h6"/><path d="M9 13h6"/>'),

        link: ic(
            '<path d="M9 15l6-6"/>' +
            '<path d="M11 6l.463-.536a5 5 0 0 1 7.071 7.072l-.534.464"/>' +
            '<path d="M13 18l-.397.534a5.068 5.068 0 0 1-7.127 0a4.972 4.972 0 0 1 0-7.071l.524-.463"/>'
        ),

        star: ic(
            '<path d="M12 17.75l-6.172 3.245l1.179-6.873l-5-4.867l6.9-1l3.086-6.253l3.086 6.253l6.9 1l-5 4.867l1.179 6.873z"/>'
        ),

        clip: ic(
            '<path d="M9 5h-2a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-12a2 2 0 0 0-2-2h-2"/>' +
            '<path d="M9 3m0 2a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2z"/>' +
            '<path d="M9 14l2 2l4-4"/>'
        ),

        mail: ic(
            '<path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-14a2 2 0 0 1-2-2v-10z"/>' +
            '<path d="M3 7l9 6l9-6"/>'
        ),

        send: ic(
            '<path d="M10 14l11-11"/>' +
            '<path d="M21 3l-6.5 18a.55.55 0 0 1-1 0l-3.5-7l-7-3.5a.55.55 0 0 1 0-1l18-6.5"/>'
        ),

        shield: ic(
            '<path d="M12 3a12 12 0 0 0 8.5 3a12 12 0 0 1-8.5 15a12 12 0 0 1-8.5-15a12 12 0 0 0 8.5-3"/>' +
            '<path d="M9 12l2 2l4-4"/>'
        ),

        search: ic(
            '<path d="M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 0 0-14 0"/>' +
            '<path d="M21 21l-6-6"/>'
        ),

        user: ic(
            '<path d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0"/>' +
            '<path d="M6 21v-2a4 4 0 0 1 4-4h4"/>' +
            '<path d="M15 19l2 2l4-4"/>'
        ),

        x: ic('<path d="M18 6l-12 12"/><path d="M6 6l12 12"/>')
    };

    const TICK = `
        <span class="pa-tick">
            <svg width="9" height="9" viewBox="0 0 24 24"
                fill="none" stroke="#fff" stroke-width="4"
                stroke-linecap="round" stroke-linejoin="round">
                <path d="M5 12.5l4.5 4.5L19 7.5"/>
            </svg>
        </span>`;

    const CAPTION = {
        d: "Completed",
        w: "Current",
        r: "Rejected",
        n: "Upcoming"
    };


    /* ---------------- Styles ---------------- */

    frappe.dom.set_style(`
        .pa-block {
            flex: 1;
            min-width: 0;
            margin-left: 0;
            user-select: none;
            text-transform: none;
            letter-spacing: normal;
        }

        .pa-navigation {
            display: flex;
            align-items: center;
            gap: 4px;
            width: 100%;
        }

        .pa-scroll {
            flex: 1;
            min-width: 0;
            overflow-x: auto;
            overflow-y: hidden;
            padding: 4px 0 2px;
            scrollbar-width: none;
            -ms-overflow-style: none;
            scroll-behavior: smooth;
        }

        .pa-scroll::-webkit-scrollbar {
            display: none;
        }

        .pa-arrow {
            width: 36px;
            height: 36px;
            min-width: 36px;
            border: none;
            border-radius: 8px;
            background: #f3f4f6;
            color: #374151;
            font-size: 25px;
            line-height: 1;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: background .2s;
        }

        .pa-arrow:hover {
            background: #e5e7eb;
        }

        .pa-track {
            display: flex;
        }

        .pa-step {
            position: relative;
            flex: 1 1 0;
            max-width: 120px;
            text-align: center;
            cursor: pointer;
            min-width: 0;
            padding: 0 3px;
        }

        .pa-step + .pa-step::before {
            content: "";
            position: absolute;
            top: 19px;
            left: -50%;
            width: 100%;
            height: 2px;
            background: #d1d5db;
        }

        .pa-step.link::before {
            background: #047857;
        }

        .pa-c {
            position: relative;
            z-index: 1;
            width: 38px;
            height: 38px;
            margin: 0 auto 6px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: transform .15s;
            background: #fff;
            border: 1.5px solid #d1d5db;
            color: #9ca3af;
        }

        .pa-step:hover .pa-c {
            transform: scale(1.07);
        }

        .pa-step.d .pa-c {
            background: #047857;
            border-color: #047857;
            color: #fff;
        }

        .pa-step.d .pa-k {
            color: #047857;
        }

        .pa-step.w .pa-c {
            background: #fff;
            border: 2px solid #007ba7;
            color: #87ceeb;
            box-shadow: 0 0 0 4px #007ba71a;
        }

        .pa-step.w .pa-n,
        .pa-step.w .pa-k {
            color: #007ba7;
        }

        .pa-step.r .pa-c {
            background: #fff;
            border: 2px solid #dc2626;
            color: #dc2626;
        }

        .pa-step.r .pa-n,
        .pa-step.r .pa-k {
            color: #dc2626;
        }

        .pa-step.n .pa-c {
            background: #f9fafb;
            border-color: #e5e7eb;
            color: #c0c5cd;
        }

        .pa-step.n .pa-n {
            color: #9ca3af;
        }

        .pa-step.n .pa-k {
            color: #c0c5cd;
        }

        .pa-tick {
            position: absolute;
            right: -3px;
            bottom: -3px;
            width: 15px;
            height: 15px;
            border-radius: 50%;
            background: #10b981;
            border: 2px solid #fff;
            display: flex;
            align-items: center;
            justify-content: center;
        }

        .pa-n {
            font-size: 12px;
            font-weight: 600;
            color: #111827;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .pa-k {
            font-size: 9.5px;
            font-weight: 600;
            letter-spacing: .06em;
            text-transform: uppercase;
            margin-top: 1px;
            color: #6b7280;
        }

        .pa-pipeline-final {
            margin-bottom: 8px;
            min-height: 90px;
        }

        .pa-pipeline-loading {
            min-height: 90px;
            display: flex;
            align-items: center;
            justify-content: center;
            color: #9ca3af;
            font-size: 12px;
        }
    `, "pa-pipeline-css");


    /* ---------------- Pipeline container ---------------- */

    // function get_pipeline_tab(frm) {
    //     const tabs = (frm.layout && frm.layout.tabs) || [];

    //     return tabs.find(
    //         t => t.label === PIPELINE_TAB_LABEL
    //     ) || tabs[0];
    // }
    function restrict_letters_only(frm, fieldname) {
        const field = frm.get_field(fieldname);
        if (!field || !field.$input) return;

        const $input = field.$input;

        // Rendu thadavai bind aagaama irukka
        $input.off("keypress.letters_only input.letters_only paste.letters_only");

        // 1. Key press: letter / space / . ' - mattum allow
        $input.on("keypress.letters_only", function (e) {
            if (e.ctrlKey || e.metaKey || e.which < 32) return;

            const ch = String.fromCharCode(e.which);

            if (!/^[\p{L}\s.'\-]$/u.test(ch)) {
                e.preventDefault();
            }
        });

        // 2. Paste / drag / mobile keyboard: invalid chars remove pannu
        $input.on("input.letters_only paste.letters_only", function () {
            const el = this;
            const cleaned = el.value.replace(/[^\p{L}\s.'\-]/gu, "");

            if (cleaned !== el.value) {
                const pos = el.selectionStart - (el.value.length - cleaned.length);
                el.value = cleaned;
                el.setSelectionRange(pos, pos);
            }
        });
    }


    /* ---------------- Job Opening Field Mapping ---------------- */
    
    
async function fetch_job_opening_details(frm) {
    if (!frm.doc.job_title) return;

    const response = await frappe.db.get_value(
        "Job Opening",
        frm.doc.job_title,
        [
            "custom_work_type",
            "department",
            "custom_department_external",
            "custom_project",
            "custom_client",
            "custom_end_clients"
        ]
    );

    const job = response.message;

    if (!job) return;

    const work_type = job.custom_work_type;

    await frm.set_value("custom_work_type", work_type);

    if (work_type === "Internal") {
        await frm.set_value("custom_department", job.department || "");
        await frm.set_value("custom_department_external", "");
    } else if (work_type === "External") {
        await frm.set_value(
            "custom_department_external",
            job.custom_department_external || ""
        );
        await frm.set_value("custom_department", "");
    }

    await frm.set_value("custom_project", job.custom_project || "");
    await frm.set_value("custom_client", job.custom_client || "");
    await frm.set_value("custom_end_client", job.custom_end_clients || "");
}


/* ---------------- Associated Recruitment Records ---------------- */

const ASSOCIATED_FIELD = "custom_associated_details_html";

frappe.dom.set_style(`
    .ar-container {
        background: #fff;
        border: 1px solid #e5eaf1;
        border-radius: 12px;
        padding: 14px;
    }

    .ar-main-header {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 4px 4px 18px;
        border-bottom: 1px solid #edf0f5;
        margin-bottom: 14px;
    }

    .ar-main-icon, .ar-section-icon {
        width: 38px;
        height: 38px;
        min-width: 38px;
        border-radius: 12px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 18px;
    }

    .ar-main-icon {
        background: #eaf2ff;
        color: #2563eb;
    }

    .ar-main-title {
        font-size: 15px;
        font-weight: 700;
        color: #172554;
        margin: 0 0 3px;
    }

    .ar-main-subtitle {
        font-size: 12px;
        color: #64748b;
        margin: 0;
    }

    .ar-section {
        border: 1px solid #e5eaf1;
        border-radius: 9px;
        overflow: hidden;
        margin-bottom: 12px;
        background: #fff;
        box-shadow: 0 1px 2px rgba(15, 23, 42, .03);
    }

    .ar-section:last-child {
        margin-bottom: 0;
    }

    .ar-section-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 9px 12px;
        background: #f8faff;
        min-height: 48px;
    }

    .ar-section-heading {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
    }

    .ar-section-icon {
        width: 34px;
        height: 34px;
        min-width: 34px;
        font-size: 16px;
        border-radius: 50%;
    }

    .ar-section-title {
        font-size: 13px;
        font-weight: 700;
        color: #172554;
        margin: 0;
    }

    .ar-count {
        color: #64748b;
        font-weight: 600;
        margin-left: 3px;
    }

    .ar-view-all {
        border: 0;
        background: transparent;
        color: #2563eb;
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
        padding: 5px 2px;
        cursor: pointer;
    }

    .ar-view-all:hover {
        color: #1d4ed8;
        text-decoration: underline;
    }
        .ar-create-btn {
        border: 1px solid #2563eb;
        background: #2563eb;
        color: #fff;
        border-radius: 5px;
        padding: 5px 10px;
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
        cursor: pointer;
    }

    .ar-create-btn:hover {
        background: #1d4ed8;
        border-color: #1d4ed8;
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

    .ar-table thead th {
        background: #f8faff;
        color: #334155;
        font-weight: 600;
        padding: 9px 12px;
        border: 1px solid #edf0f5;
        white-space: nowrap;
    }

    .ar-table tbody td {
        color: #334155;
        padding: 9px 12px;
        border: 1px solid #edf0f5;
        vertical-align: middle;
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
        display: inline-flex;
        align-items: center;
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
        min-height: 58px;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        color: #64748b;
        font-size: 12px;
        padding: 12px;
        background: #fff;
    }

    .ar-empty-icon {
        color: #94a3b8;
        font-size: 17px;
    }

    .ar-loading {
        text-align: center;
        padding: 35px 15px;
        color: #64748b;
        font-size: 13px;
    }
`);

async function render_associated_records(frm) {
    const field = frm.get_field(ASSOCIATED_FIELD);

    if (!field || !field.$wrapper) {
        console.warn("Associated Details HTML field not found:", ASSOCIATED_FIELD);
        return;
    }

    const $wrapper = field.$wrapper;

    if (frm.is_new()) {
        $wrapper.html(`<div class="ar-empty">Save the Job Applicant to view associated records.</div>`);
        return;
    }

    frm._associated_records_seq = (frm._associated_records_seq || 0) + 1;
    const request_seq = frm._associated_records_seq;

    $wrapper.html(`<div class="ar-loading">Loading associated recruitment records...</div>`);

    try {
        const is_internal = (frm.doc.custom_work_type || "").trim() === "Internal";

        // Both requests run together, so it loads faster
        const [response, salary_approvals] = await Promise.all([
            frappe.call({
                method: "teceze.teceze.overrides.associated_records.get_recruitment_details",
                args: { job_applicant: frm.doc.name }
            }),
            is_internal
                ? frappe.db.get_list("Salary Approval", {
                    filters: { applicant: frm.doc.name },
                    fields: ["*"],
                    order_by: "creation desc",
                    limit: 20
                }).catch(e => {
                    console.error("Salary Approval load error:", e);
                    return [];
                })
                : Promise.resolve([])
        ]);

        if (request_seq !== frm._associated_records_seq) return;

        const data = response.message || {};
        data.salary_approvals = salary_approvals;

        const esc = frappe.utils.escape_html;
        const transitions = (data.workflow || {}).transitions || [];

        const has_workflow_action = pattern =>
            transitions.some(t => pattern.test(String(t.action || "")));

        const can_create_interview = has_workflow_action(/schedule|interview/i);
        const can_create_support_documents = has_workflow_action(/document|support/i);
        const can_create_offer_request = has_workflow_action(/offer.*request|request.*offer/i);
        const can_create_salary_approval = has_workflow_action(/ctc/i);

        const sections = [
            {
                title: "Interviews",
                doctype: "Interview",
                key: "interviews",
                action: "create_interview",
                icon: "👥",
                color: "#e9e5ff",
                iconColor: "#6554c0",
                columns: [
                    ["Interview ID", "name"],
                    ["Interview Mode", "custom_interview_detail"],
                    ["Scheduled On", "scheduled_on"],
                    ["From Time", "from_time"],
                    ["To Time", "to_time"],
                    ["Designation", "designation"],
                    ["Status", "status"],
                    ["Rating", "average_rating"]
                ]
            },
            {
                title: "Support Documents",
                doctype: "Support Documents",
                key: "support_documents",
                action: "create_support_documents",
                icon: "📄",
                color: "#e5f0ff",
                iconColor: "#2563eb",
                columns: [
                    ["Document ID", "name"],
                    ["Candidate Name", "candidate_name"],
                    ["Status", "status"],
                    ["Link Sent On", "link_sent_on"],
                    ["Submitted On", "submitted_on"]
                ]
            },
            // Internal: CTC Discussion. Others: Offer Requests.
            is_internal
                ? {
                    title: "CTC Discussion",
                    doctype: "Salary Approval",
                    key: "salary_approvals",
                    action: "create_salary_approval",
                    icon: "₹",
                    color: "#dcfce7",
                    iconColor: "#059669",
                    columns: [
                        ["Approval ID", "name"],
                        ["Annual CTC", "ctc"],
                        ["Variable %", "variable_percent"],
                        ["Status", "workflow_state"],
                        ["Created On", "creation"]
                    ]
                }
                : {
                    title: "Offer Requests",
                    doctype: "Offer Request",
                    key: "offer_requests",
                    action: "create_offer_request",
                    icon: "➤",
                    color: "#dcfce7",
                    iconColor: "#059669",
                    columns: [
                        ["Request ID", "name"],
                        ["Role", "role"],
                        ["Site Address", "site_address"],
                        ["Salary", "salary"],
                        ["Contract Duration", "contract_duration"],
                        ["Status", "status"],
                        ["Workflow State", "workflow_state"]
                    ]
                },
            {
                title: "Job Offers",
                doctype: "Job Offer",
                key: "job_offers",
                action: "create_job_offer",
                icon: "💼",
                color: "#ffedd5",
                iconColor: "#ea580c",
                columns: [
                    ["Offer ID", "name"],
                    ["Applicant Name", "applicant_name"],
                    ["Job Title", "custom_job_title"],
                    ["Offer Date", "offer_date"],
                    ["Joining Date", "custom_joining_date"],
                    ["Annual CTC", "custom_annual_ctc"],
                    ["Status", "status"],
                    ["Workflow State", "workflow_state"]
                ]
            },
            {
                title: "E-Sign Details",
                doctype: "E-Sign Request",
                key: "esign_requests",
                action: "create_esign",
                icon: "✎",
                color: "#ede9fe",
                iconColor: "#7c3aed",
                columns: [
                    ["Request ID", "name"],
                    ["Job Offer", "job_offer"],
                    ["Document Type", "document_type"],
                    ["Status", "status"],
                    ["Requested On", "requested_on"],
                    ["Viewed On", "viewed_on"],
                    ["Signed On", "signed_on"],
                    ["Expires On", "expires_on"]
                ]
            }
        ];

        function format_value(value) {
            if (value === null || value === undefined || value === "") return "-";
            return esc(String(value));
        }

        function get_status_class(value) {
            const status = String(value || "").toLowerCase();
            if (/selected|accepted|approved|submitted|signed|joined|completed/.test(status)) return "success";
            if (/rejected|failed|cancelled|declined/.test(status)) return "danger";
            if (/pending|hold|process|waiting/.test(status)) return "warning";
            return "";
        }

        function render_cell(record, section, column) {
            const fieldname = column[1];
            const value = record[fieldname];

            if (fieldname === "name") {
                return `
                    <td>
                        <a href="#" class="ar-record-link associated-record-link"
                           data-doctype="${esc(section.doctype)}"
                           data-name="${esc(record.name || "")}">
                            ${format_value(value)}
                        </a>
                    </td>`;
            }

            if (fieldname === "status" || fieldname === "workflow_state") {
                return `<td>${value
                    ? `<span class="ar-status ${get_status_class(value)}">${format_value(value)}</span>`
                    : "-"}</td>`;
            }

            return `<td>${format_value(value)}</td>`;
        }

        function can_create(action, records) {
            if (action === "create_interview") return can_create_interview;
            if (action === "create_support_documents") return can_create_support_documents;
            if (action === "create_offer_request") return can_create_offer_request;
            if (action === "create_salary_approval") return can_create_salary_approval && !records.length;
            if (action === "create_job_offer") return frm.doc.status === "Accepted";
            if (action === "create_esign") return (data.job_offers || []).length > 0;
            return false;
        }

        function render_section(section) {
            const records = data[section.key] || [];

            const headers = section.columns
                .map(column => `<th>${esc(column[0])}</th>`)
                .join("");

            const rows = records.map(record =>
                `<tr>${section.columns.map(column => render_cell(record, section, column)).join("")}</tr>`
            ).join("");

            const create_button = can_create(section.action, records)
                ? `
                    <button type="button" class="ar-create-btn associated-create"
                            data-action="${esc(section.action)}"
                            title="Create" aria-label="Create"
                            style="background:linear-gradient(135deg,#12a091 0%,#22489f 100%);color:#fff;border:none;">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                    </button>`
                : "";

            return `
                <div class="ar-section">
                    <div class="ar-section-header">
                        <div class="ar-section-heading">
                            <div class="ar-section-icon"
                                 style="background:${section.color};color:${section.iconColor};">
                                ${section.icon}
                            </div>
                            <h4 class="ar-section-title">
                                ${esc(section.title)}
                                ${records.length ? `<span class="ar-count">(${records.length})</span>` : ""}
                            </h4>
                        </div>
                        <div style="display:flex;align-items:center;gap:12px;">
                            ${create_button}
                            <button type="button" class="ar-view-all associated-view-all"
                                    data-doctype="${esc(section.doctype)}"
                                    title="View all" aria-label="View all">
                                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
                            </button>
                        </div>
                    </div>
                    ${records.length
                        ? `<div class="ar-table-wrap">
                               <table class="ar-table">
                                   <thead><tr>${headers}</tr></thead>
                                   <tbody>${rows}</tbody>
                               </table>
                           </div>`
                        : `<div class="ar-empty">No ${esc(section.title.toLowerCase())} found</div>`}
                </div>`;
        }

        $wrapper.html(`
            <div class="ar-container">
                <div class="ar-main-header">
                    <div class="ar-main-icon">▣</div>
                    <div>
                        <h4 class="ar-main-title">Associated Records</h4>
                        <p class="ar-main-subtitle">
                            All interviews, documents and offers related to this candidate
                        </p>
                    </div>
                </div>
                ${sections.map(render_section).join("")}
            </div>
        `);

        // Remove old handlers so a click never fires twice
        $wrapper.off(".associated_records");

        $wrapper.on("click.associated_records", ".associated-create", async function () {
            const action = $(this).attr("data-action");
            const $button = $(this);

            if ($button.prop("disabled")) return;

            if (action === "create_interview") {
                open_interview_dialog(frm, "Create Interview", false).catch(() => {});
                return;
            }

            if (action === "create_salary_approval") {
                try {
                    await window.open_salary_approval_dialog(frm);
                    frappe.dom.unfreeze();
                    await frm.reload_doc();
                } catch (e) {
                    console.log(e.message);
                }
                return;
            }

            if (action === "create_offer_request") {
                open_offer_request_dialog(frm, false);
                return;
            }

            if (action === "create_job_offer") {
                if (frm.doc.status !== "Accepted") {
                    frappe.msgprint(__("Job Offer can only be created when the applicant status is Accepted."));
                    return;
                }

                const job_offers = data.job_offers || [];

                if (job_offers.length) {
                    frappe.set_route("Form", "Job Offer", job_offers[0].name);
                    return;
                }

                frappe.route_options = {
                    job_applicant: frm.doc.name,
                    applicant_name: frm.doc.applicant_name,
                    designation: frm.doc.job_opening || frm.doc.designation,
                };
                frappe.new_doc("Job Offer");
                return;
            }

            if (action === "create_esign") {
                const job_offers = data.job_offers || [];
                const esign_requests = data.esign_requests || [];

                if (!job_offers.length) {
                    frappe.msgprint(__("Please create a Job Offer before creating E-Sign requests."));
                    return;
                }

                if (esign_requests.length) {
                    frappe.set_route("Form", "E-Sign Request", esign_requests[0].name);
                    return;
                }

                $button.prop("disabled", true);

                try {
                    const res = await frappe.call({
                        method: "teceze.teceze.overrides.associated_records.create_esign_requests",
                        args: { job_offer: job_offers[0].name }
                    });
                    const result = res.message || {};

                    await frm.reload_doc();

                    frappe.show_alert({
                        message: __("E-Sign requests created successfully"),
                        indicator: "green"
                    });

                    if (result.name) {
                        frappe.set_route("Form", "E-Sign Request", result.name);
                    }
                } catch (error) {
                    console.error("E-Sign creation error:", error);
                } finally {
                    $button.prop("disabled", false);
                }
                return;
            }

            if (action === "create_support_documents") {
                $button.prop("disabled", true);

                try {
                    const res = await frappe.call({
                        method: "teceze.teceze.overrides.associated_records.create_support_documents_request",
                        args: { job_applicant: frm.doc.name }
                    });
                    const result = res.message || {};

                    await frm.reload_doc();

                    frappe.show_alert({
                        message: __("Support Documents request created: {0}", [result.name]),
                        indicator: "green"
                    });
                } catch (error) {
                    console.error("Support Documents creation error:", error);
                } finally {
                    $button.prop("disabled", false);
                }
            }
        });

        $wrapper.on("click.associated_records", ".associated-record-link", function (e) {
            e.preventDefault();

            const doctype = $(this).attr("data-doctype");
            const name = $(this).attr("data-name");

            if (doctype && name) frappe.set_route("Form", doctype, name);
        });

        $wrapper.on("click.associated_records", ".associated-view-all", function () {
            const doctype = $(this).attr("data-doctype");
            if (!doctype) return;

            // Salary Approval links the candidate through "applicant"
            frappe.route_options = doctype === "Salary Approval"
                ? { applicant: frm.doc.name }
                : { job_applicant: frm.doc.name };

            frappe.set_route("List", doctype);
        });

    } catch (error) {
        if (request_seq !== frm._associated_records_seq) return;

        console.error("Associated Records loading error:", error);

        $wrapper.html(`
            <div class="ar-empty" style="color:#dc2626;">
                Unable to load associated recruitment records.
                Please check the console for details.
            </div>
        `);
    }
}

/* ---------------- Resume Screening Dialog ---------------- */

async function open_resume_screening_dialog(frm) {
    if (!frm.doc.job_title) {
        frappe.msgprint(__("Please select a Job Opening first."));
        return;
    }

    let response;

    try {
        response = await frappe.call({
            method: "teceze.teceze.overrides.job_applicant_ats_utils.get_configured_screening_score",
            args: {
                job_applicant: frm.doc.name
            }
        });
    } catch (error) {
        console.error("Screening score error:", error);
        frappe.msgprint(__("Unable to calculate the screening score."));
        return;
    }

    const result = response.message || {};
    const esc = frappe.utils.escape_html;

    const rows = (result.breakdown || []).map(row => `
        <tr>
            <td>${esc(row.job_opening_label || "")}</td>
            <td>${esc(row.job_applicant_label || "")}</td>
            <td>${esc(row.comparison_method || "")}</td>
            <td>${row.match_percentage}%</td>
        </tr>
    `).join("");

    const d = new frappe.ui.Dialog({
        title: __("Resume Screening"),
        size: "extra-large",
        fields: [
            {
                fieldtype: "HTML",
                fieldname: "screening_summary"
            },
            {
                fieldtype: "Small Text",
                fieldname: "custom_screening_remarks",
                label: __("Screening Remarks"),
                reqd: 1,
                default: frm.doc.custom_screening_remarks || ""
            }
        ],
        primary_action_label: __("Select"),
        primary_action: () => submit_screening("Select"),

       secondary_action_label: __("Reject"),
       secondary_action: () => submit_screening("Reject")
    });

    d.fields_dict.screening_summary.$wrapper.html(`
        <div style="padding:12px 0;">
            <h4>Screening Score: ${result.score || 0}%</h4>
            <p>Total Weight: ${result.total_weight || 0}%</p>

            <div class="table-responsive">
                <table class="table table-bordered">
                    <thead>
                        <tr>
                            <th>Job Opening Field</th>
                            <th>Applicant Field</th>
                            <th>Comparison</th>
                            <th>Match %</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows || `
                            <tr>
                                <td colspan="4">No screening criteria found.</td>
                            </tr>
                        `}
                    </tbody>
                </table>
            </div>
        </div>
    `);



async function submit_screening(action) {
    const values = d.get_values() || {};
    const remarks = (values.custom_screening_remarks || "").trim();

    if (!remarks) {
        frappe.msgprint(__("Please enter screening remarks."));
        return;
    }

    d.disable_primary_action();

    const reject_button = d.get_secondary_btn();
    if (reject_button) {
        reject_button.prop("disabled", true);
    }

    try {
        await frappe.call({
            method: "teceze.teceze.overrides.job_applicant_ats_utils.save_resume_screening",
            args: {
                job_applicant: frm.doc.name,
                action: action,
                remarks: remarks
            },
            freeze: true,
            freeze_message: __("Saving screening results...")
        });

        d.hide();
        await frm.reload_doc();

        frappe.show_alert({
            message: __("Resume screening completed successfully."),
            indicator: "green"
        });

    } catch (error) {
        console.error("Resume screening save error:", error);

        frappe.msgprint({
            title: __("Screening Failed"),
            message: __("Unable to save screening results. Please check the server error."),
            indicator: "red"
        });

        d.enable_primary_action();

        if (reject_button) {
            reject_button.prop("disabled", false);
        }
    }
}

    d.show();
}


/* ---------------- Mobile Number Validation ---------------- */

async function load_mobile_country_rules(frm) {
    frm._mobile_country_rules = null;

    if (!frm.doc.country) return;

    try {
        const response = await frappe.db.get_value(
            "Country",
            frm.doc.country,
            ["custom_phone_code", "custom_max_length"]
        );

        const country = response.message || {};

        frm._mobile_country_rules = {
            code: String(country.custom_phone_code || "").replace(/\D/g, ""),
            max_length: cint(country.custom_max_length || 0)
        };
    } catch (error) {
        console.error("Mobile country rules error:", error);
    }
}

function is_valid_mobile_input(value, frm) {
    value = String(value || "");

    // Only digits and standard phone formatting characters.
    if (!/^\+?[\d\s().-]*$/.test(value)) {
        return false;
    }

    const digits = value.replace(/\D/g, "");

    // Maximum international number length.
    if (digits.length > 15) {
        return false;
    }

    const rules = frm._mobile_country_rules;

    if (rules?.max_length) {
        const has_country_code =
            rules.code && digits.startsWith(rules.code);

        // Exclude the calling code when calculating local length.
        const local_digits = has_country_code
            ? digits.slice(rules.code.length)
            : digits;

        if (local_digits.length > rules.max_length) {
            return false;
        }
    }

    return true;
}

function restrict_mobile_number_input(frm) {
    const field = frm.fields_dict.custom_mobile_number;

    if (!field || !field.$input) return;

    const $input = field.$input;

    $input.off(".mobile_validation");

    // Block invalid typing before it enters the field.
    $input.on("beforeinput.mobile_validation", function (e) {
        const original = e.originalEvent;

        if (!original || !original.data) return;

        if (!original.inputType.startsWith("insert")) return;

        const start = this.selectionStart ?? this.value.length;
        const end = this.selectionEnd ?? this.value.length;

        const new_value =
            this.value.substring(0, start) +
            original.data +
            this.value.substring(end);

        if (!is_valid_mobile_input(new_value, frm)) {
            e.preventDefault();
        }
    });

    // Reject invalid pasted values.
    $input.on("paste.mobile_validation", function (e) {
        const clipboard = e.originalEvent.clipboardData;
        const pasted = clipboard?.getData("text") || "";

        const start = this.selectionStart ?? this.value.length;
        const end = this.selectionEnd ?? this.value.length;

        const new_value =
            this.value.substring(0, start) +
            pasted +
            this.value.substring(end);

        if (!is_valid_mobile_input(new_value, frm)) {
            e.preventDefault();

            frappe.show_alert({
                message: __("Please enter a valid mobile number."),
                indicator: "red"
            });
        }
    });
}
async function autofill_from_resume(frm) {
    const file_url = frm.doc.resume_attachment;
    if (!file_url) return;

    const base = "teceze.teceze.overrides.resume_parser.";
    const field_map = {
        country: "country",
        applicant_name: "applicant_name",
        email_id: "email_id",
        skills: "custom_required_skils",
        link: "resume_link",
        work_experience: "custom_work_experience",
        mobile_number: "custom_mobile_number"
    };

    const r = await frappe.call({
        method: base + "parse_resume",
        args: { file_url: file_url, country: frm.doc.country || null },
        freeze: true,
        freeze_message: __("Reading resume...")
    });
    const result = r.message || {};

    if (result.error) {
        frappe.show_alert({ message: result.error, indicator: "orange" }, 7);
        return;
    }

    const data = result.fields || {};

    // Basic fields first, skills last
    const order = ["applicant_name", "email_id", "country",
                   "mobile_number", "work_experience", "link"];

    for (const key of order) {
        const fieldname = field_map[key];
        const value = data[key];
        if (!value || !frm.fields_dict[fieldname]) continue;

        const current = String(frm.doc[fieldname] || "").trim();
        const only_code = key === "mobile_number" && /^\+\d{1,4}-?$/.test(current);

        if (!current || only_code) await frm.set_value(fieldname, value);
    }

    const skill_field = field_map.skills;
    if (data.skills && !(frm.doc[skill_field] || []).length) {
        const res = await frappe.call({
            method: base + "get_skill_rows",
            args: { skills: data.skills }
        });
        (res.message || []).forEach(name =>
            frm.add_child(skill_field, { required_skills: name }));
        frm.refresh_field(skill_field);
    }
}

    /* ---------------- Form events ---------------- */

frappe.ui.form.on("Job Applicant", {
    resume_attachment(frm) {
        autofill_from_resume(frm).then(() => fill_work_experience(frm));
        show_ats_score(frm);
    },

    create_custom_buttons(frm) {


    // Preserve Shortlist and Reject buttons.
    if (!frm.doc.__islocal && frm.doc.status === "Open") {
        frm.add_custom_button(__("Shortlist"), () => {
            frm.set_value("status", "Shortlisted");
            frm.save();
        });

        frm.add_custom_button(__("Reject"), () => {
            frm.set_value("status", "Rejected");
            frm.save();
        });
    }

    // Preserve Job Offer buttons.
    if (!frm.doc.__islocal && frm.doc.status === "Accepted") {
        if (frm.doc.__onload && frm.doc.__onload.job_offer) {
            $('[data-doctype="Employee Onboarding"]').find("button").show();
            $('[data-doctype="Job Offer"]').find("button").hide();

            frm.add_custom_button(__("View Job Offer"), () => {
                frappe.set_route("Form", "Job Offer", frm.doc.__onload.job_offer);
            });
        } else {
            $('[data-doctype="Employee Onboarding"]').find("button").hide();
            $('[data-doctype="Job Offer"]').find("button").show();

            frm.add_custom_button(__("Create Job Offer"), () => {
                frappe.route_options = {
                    job_applicant: frm.doc.name,
                    applicant_name: frm.doc.applicant_name,
                    designation: frm.doc.job_opening || frm.doc.designation,
                };
                frappe.new_doc("Job Offer");
            });
        }
    }
},
    



before_workflow_action(frm) {
    const action = frm.selected_workflow_action;

    frm._last_workflow_action = action;

    console.log("Workflow action:", action); 
    if (action === "Initiate CTC Discussion") {
        frappe.dom.unfreeze();

        frappe.db.get_value("Salary Approval", { applicant: frm.doc.name }, "name")
            .then(r => {
                if (r.message && r.message.name) {
                    frappe.set_route("Form", "Salary Approval", r.message.name);
                    return;
                }

                frappe.model.with_doctype("Salary Approval", () => {
                    const doc = frappe.model.get_new_doc("Salary Approval");
                    doc.applicant = frm.doc.name;   
                    frappe.set_route("Form", "Salary Approval", doc.name);
                });
            });

        // Prevent status change 
        return Promise.reject();
    }
    
    if (
        action === "Resume Screening" &&
        frm.doc.workflow_state === "Associated"
    ) {
        frappe.dom.unfreeze();

        open_resume_screening_dialog(frm).catch(error => {
            console.error("Resume Screening dialog error:", error);
        });

        // Prevent the normal workflow transition.
        return Promise.reject();
    }

    

    if (action === "Send For Approval") {
        if ((frm.doc.custom_work_type || "").trim() === "Internal") {
            return;                      
        }
        return open_offer_request_dialog(frm);  
    }
    if (action === "Request Offer Letter to HR") {
        return open_offer_request_review(frm);
    }

    const INTERVIEW_ACTIONS = [
        "Schedule L1",
        "Schedule L2",
        "Schedule L3",
        "Schedule L4",
        "Schedule L5",
    ];

    if (INTERVIEW_ACTIONS.includes(action)) {
        return open_interview_dialog(frm, action);
    }

    const TARGETS = {
        "Offer Send to Applicant": "Job Offer",
    };

    const doctype = TARGETS[action];

    if (!doctype) return;

    const defaults = {
        job_applicant: frm.doc.name
    };

    if (doctype === "Job Offer") {
        defaults.designation = frm.doc.designation;
    }

    frappe.dom.unfreeze();
    frappe.new_doc(doctype, defaults);

    return Promise.reject();
},



after_workflow_action(frm) {
    frm._last_workflow_action = null;
},

    get_interview_for_dashboard(frm) {
        if (frm.is_new()) return;

        // Run the standard HRMS function for saved applicants
        if (typeof frm._original_get_interview_for_dashboard === "function") {
            return frm._original_get_interview_for_dashboard(frm);
        }
    },
 async country(frm) {

    // Clear City when Country changes
    if (
        frm._previous_country !== undefined &&
        frm._previous_country !== frm.doc.country
    ) {
        await frm.set_value("custom_city", "");
    }

    frm._previous_country = frm.doc.country || "";

    // Clear currency if Country is empty
    if (!frm.doc.country) {
        await frm.set_value("currency", "");
        frm._mobile_country_rules = null;
        return;
    }

    // Auto-fill Currency based on Country
    const response = await frappe.db.get_value(
        "Country",
        frm.doc.country,
        "custom_currency"
    );

    const currency = response.message?.custom_currency || "";
    if ((frm.doc.currency || "") !== currency) {
        await frm.set_value("currency", currency);
    }
    // Existing mobile number country handling
    await load_mobile_country_rules(frm);

    const phone_field = frm.fields_dict.custom_mobile_number;

    if (!phone_field || !phone_field.country_code_picker) {
        console.warn("Phone country picker is not initialized.");
        return;
    }

    const country_name = frm.doc.country;

    if (!phone_field.country_codes?.[country_name]) {
        console.warn("Country not found in Phone picker:", country_name);
        return;
    }

    phone_field.country_code_picker.on_change(country_name, false);
},
    job_title(frm) {
        show_ats_score(frm);
        // Invalidate any pending Job Opening request
        frm._job_opening_request =
            (frm._job_opening_request || 0) + 1;
    
        if (!frm.doc.job_title) {
            const fields = [
                "custom_work_type",
                "custom_department_external",
                "custom_project",
                "custom_client",
                "custom_end_client"
            ];
    
            fields.forEach(field => frm.set_value(field, ""));
            return;
        }
    
        fetch_job_opening_details(frm);
    },
    
        async refresh(frm) {
            frm.set_query("job_title", function () {
                return {
                    filters: {
                        status: "In Progress",
                    },
                };
            });
            // Filter City based on the selected Country
           frm.set_query("custom_city", function () {
               return {
                   filters: {
                       country: frm.doc.country || ""
                   }
               };
           });
            restrict_letters_only(frm, "custom_city");
            restrict_letters_only(frm, "custom_state");
            restrict_letters_only(frm, "applicant_name");
            
            restrict_mobile_number_input(frm);
            
            if (frm._previous_country === undefined) {
                frm._previous_country = frm.doc.country || "";
            }
            
            if (frm.doc.country) {
                await frm.trigger("country");
            } else {
                frm._mobile_country_rules = null;
            }
            
            const resume_field = frm.fields_dict.resume_attachment;
            if (resume_field) {
                resume_field.df.options = {
                    restrictions: {
                        allowed_file_types: [".pdf", ".doc", ".docx"]
                    }
                };
            }
            if (frm.is_new()) return;

            // setup_offer_request_button(frm);

            if (!frm.is_dirty()) {
                frappe.db.get_value(
                    "Job Applicant",
                    frm.doc.name,
                    "status"
                ).then(r => {
                    const latest = r.message && r.message.status;

                    if (
                        latest &&
                        latest !== frm.doc.status &&
                        !frm.is_dirty()
                    ) {
                        frm.reload_doc();
                    }
                }).catch(error => {
                    console.error("Applicant status check error:", error);
                });
            }

            // Create the pipeline container immediately.
            // Existing pipeline content is not removed while data loads.
            // ensure_pipeline_container(frm);

            // // Coalesce repeated Frappe refresh events.
            // clearTimeout(frm._pa_refresh_timer);

            // frm._pa_refresh_timer = setTimeout(() => {
            //     load_applicant_progress(frm);
            // }, 80);

            render_related_interviews(frm);
            render_applicant_activity_log(frm);
            render_associated_records(frm);
            render_ats_breakdown(frm);         

            // Observe Frappe dashboard creation and move Interview Summary once.
            setup_interview_summary_observer(frm);
        }
    });

    /* ---------------- Move standard Interview Summary ---------------- */

    function move_interview_summary_to_details(frm) {
        const tabs = (frm.layout && frm.layout.tabs) || [];

        const detailsTab = tabs.find(
            tab => tab.label === PIPELINE_TAB_LABEL
        );

        if (!detailsTab || !detailsTab.wrapper) return false;

        const $details = $(detailsTab.wrapper);
        const $pipeline = $details.find(".pa-pipeline-final").first();

        const $sections = $(frm.wrapper)
            .find(".form-dashboard-section");

        let moved = false;

        $sections.each(function () {
            const $section = $(this);

            const heading = $section
                .find(".section-head, .dashboard-section-head")
                .first()
                .text()
                .trim();

            if (heading !== "Interview Summary") return;

            if (
                $section.parent().is($details) &&
                (!$pipeline.length || $section.prev().is($pipeline))
            ) {
                moved = true;
                return false;
            }

            if ($pipeline.length) {
                $section.insertAfter($pipeline);
            } else {
                $details.prepend($section);
            }

            moved = true;
            return false;
        });

        return moved;
    }


    /* ---------------- Interview Summary observer ---------------- */

    function setup_interview_summary_observer(frm) {
        // Do not create multiple observers for the same form.
        if (frm._pa_summary_observer) return;

        if (move_interview_summary_to_details(frm)) return;

        if (!window.MutationObserver) return;

        frm._pa_summary_observer = new MutationObserver(() => {
            if (move_interview_summary_to_details(frm)) {
                frm._pa_summary_observer.disconnect();
                frm._pa_summary_observer = null;
            }
        });

        frm._pa_summary_observer.observe(frm.wrapper, {
            childList: true,
            subtree: true
        });
    }

})();
async function get_job_description(frm) {
    if (!frm.doc.job_title) return "";

    try {
        const r = await frappe.db.get_value(
            "Job Opening",
            frm.doc.job_title,
            "description"
        );

        const html = (r.message && r.message.description) || "";
        if (!html) return "";

        // HTML -> plain text (line breaks preserve aagum)
        const tmp = document.createElement("div");
        tmp.innerHTML = html
            .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
            .replace(/<br\s*\/?>/gi, "\n");

        return (tmp.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
    } catch (e) {
        console.error("Job Opening description fetch error:", e);
        return "";
    }
}

async function open_offer_request_dialog(frm, workflow_mode = true) {
    const is_revision = frm.doc.workflow_state === "Offer Request Revision";

    const [job_description, offer] = await Promise.all([
        get_job_description(frm),
        is_revision
            ? frappe.db.get_list("Offer Request", {
                filters: { job_applicant: frm.doc.name, workflow_state: "Revision Required" },
                fields: [
                    "name", "role", "nature_of_contract", "contract_duration",
                    "start_date", "willing_to_go_onsite", "site_address", "visa",
                    "currency", "salary", "payment_terms", "taxation",
                    "emergency_contact", "bank_details", "support_document",
                    "resume_attachment", "id_proof", "job_description",
                    "reason_for_revision"
                ],
                order_by: "modified desc",
                limit: 1
            }).then(r => r[0] || null)
            : Promise.resolve(null)
    ]);

    if (is_revision && !offer) {
        frappe.dom.unfreeze();
        frappe.msgprint(__("No Offer Request in 'Revision Required' state was found for this applicant."));
        return workflow_mode ? Promise.reject() : undefined;
    }

    const v = (field, fallback = "") => (is_revision ? offer[field] : fallback) || fallback;

    const esc = frappe.utils.escape_html;

    return new Promise((resolve, reject) => {
        let done = false;

        const fields = [];

        if (is_revision) {
            fields.push({ fieldtype: "HTML", fieldname: "reason_box" });
        }

        fields.push(
            {
                fieldname: "job_applicant",
                fieldtype: "Link",
                options: "Job Applicant",
                label: __("Job Applicant"),
                default: frm.doc.name,
                read_only: 1,
                reqd: 1,
            },
            {
                fieldname: "role",
                fieldtype: "Data",
                label: __("Roles/Designation"),
                default: v("role", frm.doc.designation || ""),
                reqd: 1,
            },
            {
                fieldname: "nature_of_contract",
                fieldtype: "Select",
                label: __("Nature Of Contract"),
                options: "\nLong Term\nShort Term",
                default: v("nature_of_contract"),
                reqd: 1,
            },
            {
                fieldname: "contract_duration",
                fieldtype: "Data",
                label: __("Contract Duration"),
                default: v("contract_duration"),
                reqd: 1,
            },

            { fieldtype: "Column Break" },

            {
                fieldname: "start_date",
                fieldtype: "Date",
                label: __("Start Date"),
                default: v("start_date"),
                reqd: 1,
            },
            {
                fieldname: "willing_to_go_onsite",
                fieldtype: "Select",
                label: __("Willing to go Onsite"),
                options: "\nYes\nNo",
                default: v("willing_to_go_onsite"),
                reqd: 1,
            },
            {
                fieldname: "site_address",
                fieldtype: "Data",
                label: __("Site Address"),
                default: v("site_address"),
                reqd: 1,
            },
            {
                fieldname: "visa",
                fieldtype: "Data",
                label: __("Visa & Validity"),
                default: v("visa"),
                reqd: 1,
            },

            { fieldtype: "Section Break", label: __("Compensation") },

            {
                fieldname: "currency",
                fieldtype: "Link",
                options: "Currency",
                label: __("Currency"),
                default: v("currency"),
                reqd: 1,
            },
            {
                fieldname: "salary",
                fieldtype: "Data",
                label: __("Salary"),
                default: v("salary"),
                reqd: 1,
            },
            { fieldtype: "Column Break" },
            {
                fieldname: "payment_terms",
                fieldtype: "Data",
                label: __("Payment Terms"),
                default: v("payment_terms"),
                reqd: 1,
            },
            {
                fieldname: "taxation",
                fieldtype: "Data",
                label: __("Taxation"),
                default: v("taxation"),
                reqd: 1,
            },

            { fieldtype: "Section Break", label: __("Other Details") },

            {
                fieldname: "emergency_contact",
                fieldtype: "Data",
                label: __("Emergency Contact"),
                default: v("emergency_contact"),
                reqd: 1,
            },
            {
                fieldname: "bank_details",
                fieldtype: "Data",
                label: __("Bank Details"),
                default: v("bank_details"),
                reqd: 1,
            },
            {
                fieldname: "support_document",
                fieldtype: "Link",
                options: "Support Documents",
                label: __("Collected Document"),
                default: v("support_document", frm.doc.custom_collected_document || ""),
            },
            { fieldtype: "Column Break" },
            {
                fieldname: "resume_attachment",
                fieldtype: "Attach",
                label: __("Resume Attachment"),
                default: v("resume_attachment", frm.doc.resume_attachment || ""),
            },
            {
                fieldname: "id_proof",
                fieldtype: "Attach",
                label: __("Id Proof"),
                default: v("id_proof"),
            },

            { fieldtype: "Section Break" },
            {
                fieldname: "job_description",
                fieldtype: "Small Text",
                label: __("Job Description"),
                default: v("job_description", job_description),
            }
        );

        const d = new frappe.ui.Dialog({
            title: is_revision ? __("Revise Offer Request") : __("Offer Request"),
            size: "extra-large",
            static: true,
            fields: fields,
            primary_action_label: is_revision ? __("Resubmit for Approval") : __("Submit"),
            primary_action: async function (values) {
                d.disable_primary_action();

                try {
                    if (is_revision) {
                        await frappe.call({
                            method: "teceze.teceze.doctype.offer_request.offer_request.resubmit_offer_request",
                            args: { name: offer.name, data: values },
                        });
                    } else {
                        await frappe.call({
                            method: "teceze.teceze.doctype.offer_request.offer_request.create_offer_request",
                            args: { applicant: frm.doc.name, data: values },
                        });
                    }
                } catch (e) {
                    d.enable_primary_action();
                    return;
                }

                done = true;
                d.hide();

                try {
                    await frm.reload_doc();
                } catch (e) {
                    console.error(e);
                }

                frappe.show_alert({
                    message: is_revision
                        ? __("Offer Request resubmitted for approval")
                        : __("Offer Request created successfully"),
                    indicator: "green"
                });

                frappe.dom.unfreeze();

                if (workflow_mode) {
                    reject();
                } else {
                    resolve();
                }
            },
        });

        if (is_revision) {
            d.fields_dict.reason_box.$wrapper.html(`
                <div style="background:#fef2f2;border:1px solid #fecaca;border-left:4px solid #dc2626;
                            border-radius:6px;padding:10px 14px;margin-bottom:6px;">
                    <div style="font-weight:700;color:#b91c1c;font-size:13px;margin-bottom:4px;">
                        ${__("Reason for Revision")}
                    </div>
                    <div style="color:#7f1d1d;font-size:13px;white-space:pre-wrap;">${esc(offer.reason_for_revision || "-")}</div>
                </div>
            `);
        }

        const close_btn = $(`
            <button type="button" class="btn btn-link btn-modal-close"
                aria-label="Close" title="Close">
                <span style="font-size: 22px;">&times;</span>
            </button>
        `);
        d.$wrapper.find(".modal-header").append(close_btn);
        close_btn.on("click", () => d.hide());

        d.onhide = () => {
            if (!done) {
                frappe.dom.unfreeze();

                if (workflow_mode) {
                    reject();
                } else {
                    resolve();
                }
            }
        };

        frappe.dom.unfreeze();
        d.show();
        d.$wrapper.find(".modal-dialog").css({
            "height": "calc(100vh - 40px)",
            "max-height": "calc(100vh - 40px)",
            "margin-top": "20px",
            "margin-bottom": "20px"
        });
        d.$wrapper.find(".modal-content").css({
            "height": "100%",
            "max-height": "100%",
            "display": "flex",
            "flex-direction": "column",
            "overflow": "hidden"
        });
        d.$wrapper.find(".modal-body").css({
            "flex": "1 1 auto",
            "min-height": "0",
            "overflow-y": "auto",
            "overflow-x": "hidden"
        });
        d.$wrapper.find(".modal-header, .modal-footer").css({
            "flex-shrink": "0"
        });
    });
}
function open_interview_dialog(frm, action, workflow_mode = true) {
    return new Promise((resolve, reject) => {
        let done = false;

        const d = new frappe.ui.Dialog({
            title: __(action),
            size: "large",
            static: true,
            fields: [
                {
                    fieldname: "job_applicant",
                    fieldtype: "Link",
                    options: "Job Applicant",
                    label: __("Job Applicant"),
                    default: frm.doc.name,
                    read_only: 1,
                },
                {
                    fieldname: "interview_type",
                    fieldtype: "Link",
                    options: "Interview Type",
                    label: __("Interview Name"),
                    reqd: 1,
                },
                {
                    fieldname: "custom_interview_detail",
                    fieldtype: "Select",
                    label: __("Interview Type"),
                    reqd: 1,
                    options: "\nIn Person Interview\nVideo Interview\nLog an Interview",
                },
                {
                    fieldname: "custom_resume",
                    fieldtype: "Attach",
                    label: __("Resume"),
                    default: frm.doc.resume_attachment || "",
                },

                { fieldtype: "Column Break" },
                {
                    fieldname: "scheduled_on",
                    fieldtype: "Date",
                    label: __("Scheduled On"),
                    reqd: 1,
                    default: frappe.datetime.get_today(),
                },
                {
                    fieldname: "from_time",
                    fieldtype: "Time",
                    label: __("From Time"),
                    reqd: 1,
                },
                {
                    fieldname: "to_time",
                    fieldtype: "Time",
                    label: __("To Time"),
                    reqd: 1,
                },
                {
                    fieldname: "custom_reminder",
                    fieldtype: "Select",
                    label: __("Reminder"),
                    options: "\nAt time of event\n5 Minutes Before\n10 Minutes Before\n15 Minutes Before\n30 Minutes Before\n1 Hour Before\n2 Hours Before\n1 Day Before",
                },
                { fieldtype: "Section Break", label: __("Interviewers") },
                {
                    fieldname: "interviewers",
                    fieldtype: "Table",
                    label: __("Interviewers"),
                    cannot_add_rows: false,
                    in_place_edit: true,
                    reqd: 1,
                    fields: [
                        {
                            fieldname: "interviewer",
                            fieldtype: "Link",
                            options: "User",
                            label: __("Interviewer"),
                            in_list_view: 1,
                            reqd: 1,
                        },
                    ],
                    data: [],
                },
            ],
            primary_action_label: __("Submit"),
            primary_action: async function (values) {
                const interviewers = (values.interviewers || [])
                    .map(r => r.interviewer)
                    .filter(Boolean);

                if (!interviewers.length) {
                    frappe.msgprint(__("Please add at least one interviewer."));
                    return;
                }

                d.disable_primary_action();

                try {
                    await frappe.call({
                        method: "teceze.teceze.overrides.interview.create_interview",
                        args: {
                            applicant: frm.doc.name,
                            action: action || "Create Interview",
                            data: {
                                interview_type: values.interview_type,
                                custom_interview_detail: values.custom_interview_detail,
                                scheduled_on: values.scheduled_on,
                                from_time: values.from_time,
                                to_time: values.to_time,
                                interviewers: interviewers,
                            },
                        },
                    });
                } catch (e) {
                    d.enable_primary_action();
                    return;
                }

                                done = true;
                d.hide();

                try {
                    await frm.reload_doc();
                } catch (e) {
                    console.error(e);
                }

                frappe.show_alert({
                    message: __("Interview created successfully"),
                    indicator: "green"
                });

                frappe.dom.unfreeze();

                if (workflow_mode) {
                    reject();
                } else {
                    resolve();
                }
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
            if (!done) {
                frappe.dom.unfreeze();
                reject();
            }
        };

        frappe.dom.unfreeze();
        d.show();
    });
}
async function open_offer_request_review(frm) {
    const [offer] = await frappe.db.get_list("Offer Request", {
        filters: { job_applicant: frm.doc.name },
        fields: [
            "name", "role", "nature_of_contract", "contract_duration",
            "start_date", "willing_to_go_onsite", "site_address", "visa",
            "currency", "salary", "payment_terms", "taxation",
            "emergency_contact", "support_document"
        ],
        order_by: "creation desc",
        limit: 1
    });
    if (!offer) return;

    const esc = frappe.utils.escape_html;
    const rows = [
        ["Role / Designation", offer.role],
        ["Nature of Contract", offer.nature_of_contract],
        ["Contract Duration", offer.contract_duration],
        ["Start Date", offer.start_date ? frappe.datetime.str_to_user(offer.start_date) : ""],
        ["Willing to go Onsite", offer.willing_to_go_onsite],
        ["Site Address", offer.site_address],
        ["Visa & Validity", offer.visa],
        ["Currency", offer.currency],
        ["Salary", offer.salary],
        ["Payment Terms", offer.payment_terms],
        ["Taxation", offer.taxation],
        ["Emergency Contact", offer.emergency_contact],
        ["Collected Document", offer.support_document]
    ].map(([label, value]) => `
        <tr>
            <td style="width:35%;font-weight:600;color:#475569;">${esc(label)}</td>
            <td>${esc(String(value || "-"))}</td>
        </tr>
    `).join("");

    return new Promise((resolve, reject) => {
        let done = false;

        const d = new frappe.ui.Dialog({
            title: __("Review Offer Request"),
            size: "large",
            static: true,
            fields: [{ fieldtype: "HTML", fieldname: "summary" }],
            primary_action_label: __("Request Offer Letter to HR"),
            primary_action: () => {
                done = true;
                d.hide();
                resolve();        
            },
            secondary_action_label: __("View Full Record"),
            secondary_action: () => frappe.set_route("Form", "Offer Request", offer.name)
        });
        

        d.fields_dict.summary.$wrapper.html(`
            <table class="table table-bordered" style="font-size:13px;margin:0;">
                <tbody>${rows}</tbody>
            </table>
        `);
        const close_btn = $(`
            <button type="button" class="btn btn-link btn-modal-close"
                aria-label="Close" title="Close">
                <span style="font-size: 22px;">&times;</span>
            </button>
        `);
        d.$wrapper.find(".modal-header").append(close_btn);
        close_btn.on("click", () => d.hide());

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
window.open_salary_approval_dialog = function (frm) {
    const STRUCTURE = "2026 - Salary Structure";
    const BASE = "teceze.teceze.doctype.salary_approval.salary_approval.";
    const esc = frappe.utils.escape_html;

    return new Promise((resolve, reject) => {
        let completed = false;

        const dialog = new frappe.ui.Dialog({
            title: __("Create Salary Approval"),
            size: "large",
            fields: [
                { fieldname: "ctc", fieldtype: "Currency", label: __("Annual CTC"), reqd: 1 },
                { fieldname: "variable_percent", fieldtype: "Percent", label: __("Variable Percentage"), default: 0, reqd: 1 },
                { fieldname: "preview_button", fieldtype: "Button", label: __("Preview Salary"), click: () => preview() },
                { fieldname: "salary_preview", fieldtype: "HTML" }
            ],
            primary_action_label: __("Save Salary Approval"),
            primary_action: async function (values) {
                if (flt(values.ctc) <= 0) {
                    frappe.msgprint(__("Enter a valid Annual CTC."));
                    return;
                }

                dialog.disable_primary_action();

                try {
                    const response = await frappe.call({
                        method: BASE + "create_salary_approval",
                        args: {
                            applicant: frm.doc.name,
                            ctc: values.ctc,
                            variable_percent: values.variable_percent
                        },
                        freeze: true,
                        freeze_message: __("Saving Salary Approval...")
                    });

                    if (!response.message) {
                        frappe.throw(__("Salary Approval was not created."));
                    }

                    completed = true;
                    dialog.hide();

                    frappe.show_alert({
                        message: __("Salary Approval {0} created successfully.", [response.message]),
                        indicator: "green"
                    });

                    frappe.dom.freeze();
                    resolve();
                } catch (error) {
                    console.error("Salary Approval creation error:", error);
                    dialog.enable_primary_action();
                }
            }
        });

        async function preview() {
            const values = dialog.get_values();
            if (!values) return;

            if (flt(values.ctc) <= 0) {
                frappe.msgprint(__("Enter a valid Annual CTC."));
                return;
            }

            try {
                const response = await frappe.call({
                    method: BASE + "calculate_salary",
                    args: {
                        ctc: values.ctc,
                        variable_percent: values.variable_percent,
                        salary_structure: STRUCTURE
                    },
                    freeze: true,
                    freeze_message: __("Calculating...")
                });

                const result = response.message;
                if (!result) {
                    frappe.msgprint(__("Salary calculation failed."));
                    return;
                }

                const summary = [
                    ["Monthly CTC", result.monthly_ctc],
                    ["Monthly Gross", result.monthly_gross],
                    ["Monthly Net Pay", result.net_pay],
                    ["Yearly Variable", result.yearly_variable],
                    ["Yearly Gross Salary", result.gross_salary]
                ].map(([label, amount]) => `
                    <div class="col-md-4">
                        <b>${label}</b>
                        <div>${format_currency(amount)}</div>
                    </div>
                `).join("");

                const rows = (result.salary_components || []).map(row => `
                    <tr>
                        <td>${esc(row.salary_component || "")}</td>
                        <td>${esc(row.type || "")}</td>
                        <td class="text-right">${format_currency(row.monthly_amount)}</td>
                        <td class="text-right">${format_currency(row.yearly_amount)}</td>
                    </tr>
                `).join("");

                dialog.fields_dict.salary_preview.$wrapper.html(`
                    <div class="row">${summary}</div>
                    <table class="table table-bordered">
                        <thead>
                            <tr>
                                <th>Salary Component</th>
                                <th>Type</th>
                                <th class="text-right">Monthly</th>
                                <th class="text-right">Yearly</th>
                            </tr>
                        </thead>
                        <tbody>${rows}</tbody>
                    </table>
                `);
            } catch (error) {
                console.error("Salary preview error:", error);
            }
        }

        dialog.onhide = function () {
            if (!completed) {
                reject(new Error("Salary Approval dialog cancelled."));
            }
        };

        frappe.dom.unfreeze();
        dialog.show();
    });
};

(function () {
    "use strict";
const AAL_FIELD = "custom_status_mapping";

const AAL_PALETTE = {
    "open":                      "#4E4780",
    "associated":                "#365A7E",
    "interview scheduled":       "#7C5330",
    "interview selected":        "#3A6445",
    "interview rejected":        "#B91C1C",
    "shortlist":                 "#6E4673",
    "offer request sent to hr":  "#2F6360",
    "sent for support doc":      "#695A24",
    "offer sent to candidate":   "#2F5F70",
    "bgv processed":             "#3A6445",
    "bgv procressed":            "#3A6445",
    "bgv on hold":               "#7F4A39",
    "bgv failed":                "#B91C1C",
    "offer accepted":            "#3A6445",
    "offer rejected":            "#B91C1C",
    "joined":                    "#15803d",
    "no show":                   "#B91C1C",
    "rejected":                  "#B91C1C"
};

function aal_color(state) {
    const s = String(state || "").trim().toLowerCase();
    if (AAL_PALETTE[s]) return AAL_PALETTE[s];
    if (/^l\d+ interview scheduled$/.test(s)) return AAL_PALETTE["interview scheduled"];
    if (/^l\d+ interview selected$/.test(s)) return AAL_PALETTE["interview selected"];

    return "#475469";
}
function aal_is_negative(state) {
    return /rejected|failed|no show/i.test(state || "");
}
function aal_initials(name) {
    const parts = (name || "U").trim().split(/\s+/);
    return parts.length === 1
        ? parts[0].slice(0, 2).toUpperCase()
        : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function aal_format_ts(ts) {
    if (!ts) return "";
    const m = String(ts).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2}:\d{2})/);
    return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}` : frappe.utils.escape_html(ts);
}
async function aal_get_activities(frm) {
    const r = await frappe.call({
        method: "teceze.teceze.overrides.job_applicant.get_applicant_activity_log",
        args: { applicant: frm.doc.name }
    });
    return (r.message && r.message.activities) || [];
}
async function render_applicant_activity_log(frm) {
    const field = frm.fields_dict[AAL_FIELD];
    const wrapper = field && field.$wrapper;
    if (!wrapper) return;

    if (frm.is_new()) {
        wrapper.html(`
            <div style="padding:18px;color:#64748b;font-size:13px;background:#fff;border:1px solid #e5e7eb;border-radius:8px;">
                Save the applicant to view status history.
            </div>
        `);
        return;
    }

    frm._aal_seq = (frm._aal_seq || 0) + 1;
    const seq = frm._aal_seq;

    let activities = [];
    try {
        activities = await aal_get_activities(frm);
    } catch (e) {
        console.error("Applicant activity log error:", e);
        wrapper.html(`<div class="text-danger">Unable to load activity log.</div>`);
        return;
    }

    if (seq !== frm._aal_seq) return;   // ignore stale response

    const esc = frappe.utils.escape_html;

    const rowsHtml = activities.map((item, idx) => {
        const oldState = item.old_state || "";
        const newState = item.new_state || "";
        const color = aal_color(newState);
        const userName = item.user_name || frappe.user.full_name(item.user) || item.user || "User";
        const isFirst = idx === 0;
        const isLast = idx === activities.length - 1;

        const negative = aal_is_negative(newState);

        // Last row = current status, others = completed
        const badge = negative
            ? { text: "Rejected", color: "#dc2626", icon: "✕" }
            : isLast
                ? { text: "Current", color: "#007ba7", icon: "●" }
                : { text: "Completed", color: "#15803d", icon: "✓" };

        const titleHtml = oldState
            ? `<span style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;line-height:1.4;">
                    <span style="color:#64748b;font-size:13.5px;font-weight:500;">${esc(oldState)}</span>
                    <span style="color:#94a3b8;font-size:13px;font-weight:500;">→</span>
                    <span style="color:${color};font-size:14px;font-weight:700;">${esc(newState)}</span>
               </span>`
            : `<span style="color:${color};font-size:14px;font-weight:700;line-height:1.4;">${esc(newState)}</span>`;

        return `
            <div style="display:grid;grid-template-columns:28px 1fr;gap:12px;position:relative;">
                <div style="display:flex;flex-direction:column;align-items:center;position:relative;">
                    ${!isFirst
                        ? `<div style="width:1.5px;height:14px;background:#e2e8f0;"></div>`
                        : `<div style="height:14px;"></div>`}
                    <span style="width:10px;height:10px;border-radius:50%;border:2px solid ${color};background:#fff;flex-shrink:0;z-index:1;"></span>
                    ${!isLast
                        ? `<div style="width:1.5px;flex:1;background:#e2e8f0;min-height:48px;"></div>`
                        : ``}
                </div>

                <div style="padding:10px 4px 16px 0;${!isLast ? "border-bottom:1px solid #f1f5f9;" : "padding-bottom:6px;"}">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px;">
                        <div>${titleHtml}</div>
                        <div style="font-size:12.5px;color:#64748b;white-space:nowrap;font-variant-numeric:tabular-nums;">
                            ${aal_format_ts(item.creation)}
                        </div>
                    </div>

                    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
                        <div style="display:flex;align-items:center;gap:10px;">
                            <span style="width:26px;height:26px;border-radius:50%;background:#f8fafc;border:1px solid #cbd5e1;color:#475569;font-size:11px;font-weight:600;display:inline-flex;align-items:center;justify-content:center;">
                                ${esc(aal_initials(userName))}
                            </span>
                            <span style="font-size:13px;color:#334155;font-weight:500;">${esc(userName)}</span>
                        </div>

                        <span style="font-size:12.5px;color:${badge.color};font-weight:600;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;">
                            <span>${badge.icon}</span>
                            <span>${badge.text}</span>
                        </span>
                    </div>
                </div>
            </div>
        `;
    }).join("");

    wrapper.html(`
        <div style="background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:12px 18px;">
            ${rowsHtml}
        </div>
    `);
}
    const JOB_FIELD = "job_title";
    const PIPELINE_TAB_LABEL = "Details";
    const RELATED_INTERVIEWS_FIELD = "custom_related_interviews";

    const PA_STATUS_MAP = {
        "open": { node: "open", state: "process" },
        "associated": { node: "associated", state: "process" },

        "interview scheduled": { node: "interview", state: "process" },
        "interview selected": { node: "interview", state: "done" },
        "interview rejected": { node: "interview", state: "rejected" },

        "shortlist": { node: "shortlist", state: "process" },

        "offer request sent to hr": { node: "offer_request", state: "process" },
        "sent for support doc": { node: "support_doc", state: "process" },
        "offer sent to candidate": { node: "offer_sent", state: "process" },

        "bgv procressed": { node: "bgv", state: "done" },
        "bgv processed": { node: "bgv", state: "done" },
        "bgv on hold": { node: "bgv", state: "process", label: "BGV On Hold" },
        "bgv failed": { node: "bgv", state: "rejected", label: "BGV Failed" },

        "offer accepted": { node: "offer_accepted", state: "done" },
        "offer rejected": { node: "offer_rejected", state: "rejected" },

        "joined": { node: "joined", state: "done" },
        "no show": { node: "joined", state: "rejected", label: "No Show" }
    };

    for (let n = 1; n <= 5; n++) {
        PA_STATUS_MAP[`l${n} interview scheduled`] = {
            node: "interview",
            state: "process",
            level: n
        };

        PA_STATUS_MAP[`l${n} interview selected`] = {
            node: "interview",
            state: "done",
            level: n
        };
    }

    const pa_norm = s => String(s || "").trim().toLowerCase();


    const fmt = d => d ? moment(d).format("DD MMM YYYY") : "";

    /* ---------------- Send Offer Request button ---------------- */

    // function setup_offer_request_button(frm) {
    //     if (frm.doc.__islocal) return;

    //     frm.remove_custom_button(__("Send Offer Request"));

    //     if (
    //         pa_norm(frm.doc.status) !== "shortlist" ||
    //         pa_norm(frm.doc.custom_work_type) !== "external"
    //     ) return;

    //     frm.add_custom_button(__("Send Offer Request"), () => {
    //         frappe.new_doc("Offer Request", {
    //             job_applicant: frm.doc.name
    //         });
    //     }).addClass("btn-primary");
    // }


    /* ---------------- Related Interviews HTML ---------------- */

    async function render_related_interviews(frm) {
        const field = frm.get_field(RELATED_INTERVIEWS_FIELD);

        if (!field) {
            console.warn("HTML field not found: " + RELATED_INTERVIEWS_FIELD);
            return;
        }

        const $wrapper = field.$wrapper;

        if (frm.is_new()) {
            $wrapper.html(`
                <div class="text-muted text-center">
                    Save the Job Applicant to view related interviews.
                </div>
            `);
            return;
        }

        frm._related_interviews_seq =
            (frm._related_interviews_seq || 0) + 1;

        const request_seq = frm._related_interviews_seq;

        // Do not replace an already displayed table with a loading message.
        if (!$wrapper.find(".related-interviews-content").length) {
            $wrapper.html(`
                <div class="related-interviews-content text-muted text-center">
                    Loading related interviews...
                </div>
            `);
        }

        try {
            const interviews = await frappe.db.get_list("Interview", {
                filters: {
                    job_applicant: frm.doc.name
                },
                fields: [
                    "name",
                    "interview_type",
                    "scheduled_on",
                    "status"
                ],
                order_by: "creation desc",
                limit: 100
            });

            if (
                request_seq !== frm._related_interviews_seq ||
                !$(frm.wrapper).length
            ) return;

            if (!interviews.length) {
                $wrapper.html(`
                    <div class="related-interviews-content text-muted text-center">
                        No related interviews found.
                    </div>
                `);
                return;
            }

            const esc = frappe.utils.escape_html;

            const rows = interviews.map(interview => {
                const interview_name = esc(interview.name || "");
                const interview_url =
                    "/app/interview/" + encodeURIComponent(interview.name);

                const scheduled_date = interview.scheduled_on
                    ? esc(frappe.datetime.str_to_user(interview.scheduled_on))
                    : "-";

                return `
                    <tr>
                        <td>
                            <a href="${interview_url}">
                                ${interview_name}
                            </a>
                        </td>
                        <td>${esc(interview.interview_type || "-")}</td>
                        <td>${scheduled_date}</td>
                        <td>${esc(interview.status || "-")}</td>
                    </tr>
                `;
            }).join("");

            $wrapper.html(`
                <div class="related-interviews-content table-responsive">
                    <table class="table table-bordered table-hover">
                        <thead>
                            <tr>
                                <th>Interview ID</th>
                                <th>Interview Type</th>
                                <th>Scheduled On</th>
                                <th>Status</th>
                            </tr>
                        </thead>
                        <tbody>${rows}</tbody>
                    </table>
                </div>
            `);

        } catch (error) {
            if (request_seq !== frm._related_interviews_seq) return;

            console.error("Related Interviews loading error:", error);

            $wrapper.html(`
                <div class="text-danger">
                    Unable to load related interviews.
                </div>
            `);
        }
    }

    const ic = inner => `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

    const DOC_PATH =
        '<path d="M14 3v4a1 1 0 0 0 1 1h4"/>' +
        '<path d="M17 21h-10a2 2 0 0 1-2-2v-14a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z"/>';

    const ICON = {
        doc: ic(DOC_PATH + '<path d="M9 15l2 2l4-4"/>'),

        file: ic(DOC_PATH + '<path d="M9 17h6"/><path d="M9 13h6"/>'),

        link: ic(
            '<path d="M9 15l6-6"/>' +
            '<path d="M11 6l.463-.536a5 5 0 0 1 7.071 7.072l-.534.464"/>' +
            '<path d="M13 18l-.397.534a5.068 5.068 0 0 1-7.127 0a4.972 4.972 0 0 1 0-7.071l.524-.463"/>'
        ),

        star: ic(
            '<path d="M12 17.75l-6.172 3.245l1.179-6.873l-5-4.867l6.9-1l3.086-6.253l3.086 6.253l6.9 1l-5 4.867l1.179 6.873z"/>'
        ),

        clip: ic(
            '<path d="M9 5h-2a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-12a2 2 0 0 0-2-2h-2"/>' +
            '<path d="M9 3m0 2a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2z"/>' +
            '<path d="M9 14l2 2l4-4"/>'
        ),

        mail: ic(
            '<path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-14a2 2 0 0 1-2-2v-10z"/>' +
            '<path d="M3 7l9 6l9-6"/>'
        ),

        send: ic(
            '<path d="M10 14l11-11"/>' +
            '<path d="M21 3l-6.5 18a.55.55 0 0 1-1 0l-3.5-7l-7-3.5a.55.55 0 0 1 0-1l18-6.5"/>'
        ),

        shield: ic(
            '<path d="M12 3a12 12 0 0 0 8.5 3a12 12 0 0 1-8.5 15a12 12 0 0 1-8.5-15a12 12 0 0 0 8.5-3"/>' +
            '<path d="M9 12l2 2l4-4"/>'
        ),

        search: ic(
            '<path d="M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 0 0-14 0"/>' +
            '<path d="M21 21l-6-6"/>'
        ),

        user: ic(
            '<path d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0"/>' +
            '<path d="M6 21v-2a4 4 0 0 1 4-4h4"/>' +
            '<path d="M15 19l2 2l4-4"/>'
        ),

        x: ic('<path d="M18 6l-12 12"/><path d="M6 6l12 12"/>')
    };

    const TICK = `
        <span class="pa-tick">
            <svg width="9" height="9" viewBox="0 0 24 24"
                fill="none" stroke="#fff" stroke-width="4"
                stroke-linecap="round" stroke-linejoin="round">
                <path d="M5 12.5l4.5 4.5L19 7.5"/>
            </svg>
        </span>`;

    const CAPTION = {
        d: "Completed",
        w: "Current",
        r: "Rejected",
        n: "Upcoming"
    };


    /* ---------------- Styles ---------------- */

    frappe.dom.set_style(`
        .pa-block {
            flex: 1;
            min-width: 0;
            margin-left: 0;
            user-select: none;
            text-transform: none;
            letter-spacing: normal;
        }

        .pa-navigation {
            display: flex;
            align-items: center;
            gap: 4px;
            width: 100%;
        }

        .pa-scroll {
            flex: 1;
            min-width: 0;
            overflow-x: auto;
            overflow-y: hidden;
            padding: 4px 0 2px;
            scrollbar-width: none;
            -ms-overflow-style: none;
            scroll-behavior: smooth;
        }

        .pa-scroll::-webkit-scrollbar {
            display: none;
        }

        .pa-arrow {
            width: 36px;
            height: 36px;
            min-width: 36px;
            border: none;
            border-radius: 8px;
            background: #f3f4f6;
            color: #374151;
            font-size: 25px;
            line-height: 1;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: background .2s;
        }

        .pa-arrow:hover {
            background: #e5e7eb;
        }

        .pa-track {
            display: flex;
        }

        .pa-step {
            position: relative;
            flex: 1 1 0;
            max-width: 120px;
            text-align: center;
            cursor: pointer;
            min-width: 0;
            padding: 0 3px;
        }

        .pa-step + .pa-step::before {
            content: "";
            position: absolute;
            top: 19px;
            left: -50%;
            width: 100%;
            height: 2px;
            background: #d1d5db;
        }

        .pa-step.link::before {
            background: #047857;
        }

        .pa-c {
            position: relative;
            z-index: 1;
            width: 38px;
            height: 38px;
            margin: 0 auto 6px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: transform .15s;
            background: #fff;
            border: 1.5px solid #d1d5db;
            color: #9ca3af;
        }

        .pa-step:hover .pa-c {
            transform: scale(1.07);
        }

        .pa-step.d .pa-c {
            background: #047857;
            border-color: #047857;
            color: #fff;
        }

        .pa-step.d .pa-k {
            color: #047857;
        }

        .pa-step.w .pa-c {
            background: #fff;
            border: 2px solid #007ba7;
            color: #87ceeb;
            box-shadow: 0 0 0 4px #007ba71a;
        }

        .pa-step.w .pa-n,
        .pa-step.w .pa-k {
            color: #007ba7;
        }

        .pa-step.r .pa-c {
            background: #fff;
            border: 2px solid #dc2626;
            color: #dc2626;
        }

        .pa-step.r .pa-n,
        .pa-step.r .pa-k {
            color: #dc2626;
        }

        .pa-step.n .pa-c {
            background: #f9fafb;
            border-color: #e5e7eb;
            color: #c0c5cd;
        }

        .pa-step.n .pa-n {
            color: #9ca3af;
        }

        .pa-step.n .pa-k {
            color: #c0c5cd;
        }

        .pa-tick {
            position: absolute;
            right: -3px;
            bottom: -3px;
            width: 15px;
            height: 15px;
            border-radius: 50%;
            background: #10b981;
            border: 2px solid #fff;
            display: flex;
            align-items: center;
            justify-content: center;
        }

        .pa-n {
            font-size: 12px;
            font-weight: 600;
            color: #111827;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .pa-k {
            font-size: 9.5px;
            font-weight: 600;
            letter-spacing: .06em;
            text-transform: uppercase;
            margin-top: 1px;
            color: #6b7280;
        }

        .pa-pipeline-final {
            margin-bottom: 8px;
            min-height: 90px;
        }

        .pa-pipeline-loading {
            min-height: 90px;
            display: flex;
            align-items: center;
            justify-content: center;
            color: #9ca3af;
            font-size: 12px;
        }
    `, "pa-pipeline-css");


    /* ---------------- Pipeline container ---------------- */

    // function get_pipeline_tab(frm) {
    //     const tabs = (frm.layout && frm.layout.tabs) || [];

    //     return tabs.find(
    //         t => t.label === PIPELINE_TAB_LABEL
    //     ) || tabs[0];
    // }
    function restrict_letters_only(frm, fieldname) {
        const field = frm.get_field(fieldname);
        if (!field || !field.$input) return;

        const $input = field.$input;

        // Rendu thadavai bind aagaama irukka
        $input.off("keypress.letters_only input.letters_only paste.letters_only");

        // 1. Key press: letter / space / . ' - mattum allow
        $input.on("keypress.letters_only", function (e) {
            if (e.ctrlKey || e.metaKey || e.which < 32) return;

            const ch = String.fromCharCode(e.which);

            if (!/^[\p{L}\s.'\-]$/u.test(ch)) {
                e.preventDefault();
            }
        });

        // 2. Paste / drag / mobile keyboard: invalid chars remove pannu
        $input.on("input.letters_only paste.letters_only", function () {
            const el = this;
            const cleaned = el.value.replace(/[^\p{L}\s.'\-]/gu, "");

            if (cleaned !== el.value) {
                const pos = el.selectionStart - (el.value.length - cleaned.length);
                el.value = cleaned;
                el.setSelectionRange(pos, pos);
            }
        });
    }


    /* ---------------- Job Opening Field Mapping ---------------- */
    
    
async function fetch_job_opening_details(frm) {
    if (!frm.doc.job_title) return;

    const response = await frappe.db.get_value(
        "Job Opening",
        frm.doc.job_title,
        [
            "custom_work_type",
            "department",
            "custom_department_external",
            "custom_project",
            "custom_client",
            "custom_end_clients"
        ]
    );

    const job = response.message;

    if (!job) return;

    const work_type = job.custom_work_type;

    await frm.set_value("custom_work_type", work_type);

    if (work_type === "Internal") {
        await frm.set_value("custom_department", job.department || "");
        await frm.set_value("custom_department_external", "");
    } else if (work_type === "External") {
        await frm.set_value(
            "custom_department_external",
            job.custom_department_external || ""
        );
        await frm.set_value("custom_department", "");
    }

    await frm.set_value("custom_project", job.custom_project || "");
    await frm.set_value("custom_client", job.custom_client || "");
    await frm.set_value("custom_end_client", job.custom_end_clients || "");
}


/* ---------------- Associated Recruitment Records ---------------- */

const ASSOCIATED_FIELD = "custom_associated_details_html";

frappe.dom.set_style(`
    .ar-container {
        background: #fff;
        border: 1px solid #e5eaf1;
        border-radius: 12px;
        padding: 14px;
    }

    .ar-main-header {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 4px 4px 18px;
        border-bottom: 1px solid #edf0f5;
        margin-bottom: 14px;
    }

    .ar-main-icon, .ar-section-icon {
        width: 38px;
        height: 38px;
        min-width: 38px;
        border-radius: 12px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 18px;
    }

    .ar-main-icon {
        background: #eaf2ff;
        color: #2563eb;
    }

    .ar-main-title {
        font-size: 15px;
        font-weight: 700;
        color: #172554;
        margin: 0 0 3px;
    }

    .ar-main-subtitle {
        font-size: 12px;
        color: #64748b;
        margin: 0;
    }

    .ar-section {
        border: 1px solid #e5eaf1;
        border-radius: 9px;
        overflow: hidden;
        margin-bottom: 12px;
        background: #fff;
        box-shadow: 0 1px 2px rgba(15, 23, 42, .03);
    }

    .ar-section:last-child {
        margin-bottom: 0;
    }

    .ar-section-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 9px 12px;
        background: #f8faff;
        min-height: 48px;
    }

    .ar-section-heading {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
    }

    .ar-section-icon {
        width: 34px;
        height: 34px;
        min-width: 34px;
        font-size: 16px;
        border-radius: 50%;
    }

    .ar-section-title {
        font-size: 13px;
        font-weight: 700;
        color: #172554;
        margin: 0;
    }

    .ar-count {
        color: #64748b;
        font-weight: 600;
        margin-left: 3px;
    }

    .ar-view-all {
        border: 0;
        background: transparent;
        color: #2563eb;
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
        padding: 5px 2px;
        cursor: pointer;
    }

    .ar-view-all:hover {
        color: #1d4ed8;
        text-decoration: underline;
    }
        .ar-create-btn {
        border: 1px solid #2563eb;
        background: #2563eb;
        color: #fff;
        border-radius: 5px;
        padding: 5px 10px;
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
        cursor: pointer;
    }

    .ar-create-btn:hover {
        background: #1d4ed8;
        border-color: #1d4ed8;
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

    .ar-table thead th {
        background: #f8faff;
        color: #334155;
        font-weight: 600;
        padding: 9px 12px;
        border: 1px solid #edf0f5;
        white-space: nowrap;
    }

    .ar-table tbody td {
        color: #334155;
        padding: 9px 12px;
        border: 1px solid #edf0f5;
        vertical-align: middle;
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
        display: inline-flex;
        align-items: center;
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
        min-height: 58px;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        color: #64748b;
        font-size: 12px;
        padding: 12px;
        background: #fff;
    }

    .ar-empty-icon {
        color: #94a3b8;
        font-size: 17px;
    }

    .ar-loading {
        text-align: center;
        padding: 35px 15px;
        color: #64748b;
        font-size: 13px;
    }
`);

async function render_associated_records(frm) {
    const field = frm.get_field(ASSOCIATED_FIELD);

    if (!field || !field.$wrapper) {
        console.warn("Associated Details HTML field not found:", ASSOCIATED_FIELD);
        return;
    }

    const $wrapper = field.$wrapper;

    if (frm.is_new()) {
        $wrapper.html(`<div class="ar-empty">Save the Job Applicant to view associated records.</div>`);
        return;
    }

    frm._associated_records_seq = (frm._associated_records_seq || 0) + 1;
    const request_seq = frm._associated_records_seq;

    $wrapper.html(`<div class="ar-loading">Loading associated recruitment records...</div>`);

    try {
        const is_internal = (frm.doc.custom_work_type || "").trim() === "Internal";

        // Both requests run together, so it loads faster
        const [response, salary_approvals] = await Promise.all([
            frappe.call({
                method: "teceze.teceze.overrides.associated_records.get_recruitment_details",
                args: { job_applicant: frm.doc.name }
            }),
            is_internal
                ? frappe.db.get_list("Salary Approval", {
                    filters: { applicant: frm.doc.name },
                    fields: ["*"],
                    order_by: "creation desc",
                    limit: 20
                }).catch(e => {
                    console.error("Salary Approval load error:", e);
                    return [];
                })
                : Promise.resolve([])
        ]);

        if (request_seq !== frm._associated_records_seq) return;

        const data = response.message || {};
        data.salary_approvals = salary_approvals;

        const esc = frappe.utils.escape_html;
        const transitions = (data.workflow || {}).transitions || [];

        const has_workflow_action = pattern =>
            transitions.some(t => pattern.test(String(t.action || "")));

        const can_create_interview = has_workflow_action(/schedule|interview/i);
        const can_create_support_documents = has_workflow_action(/document|support/i);
        const can_create_offer_request = has_workflow_action(/offer.*request|request.*offer/i);
        const can_create_salary_approval = has_workflow_action(/ctc/i);

        const sections = [
            {
                title: "Interviews",
                doctype: "Interview",
                key: "interviews",
                action: "create_interview",
                icon: "👥",
                color: "#e9e5ff",
                iconColor: "#6554c0",
                columns: [
                    ["Interview ID", "name"],
                    ["Interview Mode", "custom_interview_detail"],
                    ["Scheduled On", "scheduled_on"],
                    ["From Time", "from_time"],
                    ["To Time", "to_time"],
                    ["Designation", "designation"],
                    ["Status", "status"],
                    ["Rating", "average_rating"]
                ]
            },
            {
                title: "Support Documents",
                doctype: "Support Documents",
                key: "support_documents",
                action: "create_support_documents",
                icon: "📄",
                color: "#e5f0ff",
                iconColor: "#2563eb",
                columns: [
                    ["Document ID", "name"],
                    ["Candidate Name", "candidate_name"],
                    ["Status", "status"],
                    ["Link Sent On", "link_sent_on"],
                    ["Submitted On", "submitted_on"]
                ]
            },
            // Internal: CTC Discussion. Others: Offer Requests.
            is_internal
                ? {
                    title: "CTC Discussion",
                    doctype: "Salary Approval",
                    key: "salary_approvals",
                    action: "create_salary_approval",
                    icon: "₹",
                    color: "#dcfce7",
                    iconColor: "#059669",
                    columns: [
                        ["Approval ID", "name"],
                        ["Annual CTC", "ctc"],
                        ["Variable %", "variable_percent"],
                        ["Status", "workflow_state"],
                        ["Created On", "creation"]
                    ]
                }
                : {
                    title: "Offer Requests",
                    doctype: "Offer Request",
                    key: "offer_requests",
                    action: "create_offer_request",
                    icon: "➤",
                    color: "#dcfce7",
                    iconColor: "#059669",
                    columns: [
                        ["Request ID", "name"],
                        ["Role", "role"],
                        ["Site Address", "site_address"],
                        ["Salary", "salary"],
                        ["Contract Duration", "contract_duration"],
                        ["Status", "status"],
                        ["Workflow State", "workflow_state"]
                    ]
                },
            {
                title: "Job Offers",
                doctype: "Job Offer",
                key: "job_offers",
                action: "create_job_offer",
                icon: "💼",
                color: "#ffedd5",
                iconColor: "#ea580c",
                columns: [
                    ["Offer ID", "name"],
                    ["Applicant Name", "applicant_name"],
                    ["Job Title", "custom_job_title"],
                    ["Offer Date", "offer_date"],
                    ["Joining Date", "custom_joining_date"],
                    ["Annual CTC", "custom_annual_ctc"],
                    ["Status", "status"],
                    ["Workflow State", "workflow_state"]
                ]
            },
            {
                title: "E-Sign Details",
                doctype: "E-Sign Request",
                key: "esign_requests",
                action: "create_esign",
                icon: "✎",
                color: "#ede9fe",
                iconColor: "#7c3aed",
                columns: [
                    ["Request ID", "name"],
                    ["Job Offer", "job_offer"],
                    ["Document Type", "document_type"],
                    ["Status", "status"],
                    ["Requested On", "requested_on"],
                    ["Viewed On", "viewed_on"],
                    ["Signed On", "signed_on"],
                    ["Expires On", "expires_on"]
                ]
            }
        ];

        function format_value(value) {
            if (value === null || value === undefined || value === "") return "-";
            return esc(String(value));
        }

        function get_status_class(value) {
            const status = String(value || "").toLowerCase();
            if (/selected|accepted|approved|submitted|signed|joined|completed/.test(status)) return "success";
            if (/rejected|failed|cancelled|declined/.test(status)) return "danger";
            if (/pending|hold|process|waiting/.test(status)) return "warning";
            return "";
        }

        function render_cell(record, section, column) {
            const fieldname = column[1];
            const value = record[fieldname];

            if (fieldname === "name") {
                return `
                    <td>
                        <a href="#" class="ar-record-link associated-record-link"
                           data-doctype="${esc(section.doctype)}"
                           data-name="${esc(record.name || "")}">
                            ${format_value(value)}
                        </a>
                    </td>`;
            }

            if (fieldname === "status" || fieldname === "workflow_state") {
                return `<td>${value
                    ? `<span class="ar-status ${get_status_class(value)}">${format_value(value)}</span>`
                    : "-"}</td>`;
            }

            return `<td>${format_value(value)}</td>`;
        }

        function can_create(action, records) {
            if (action === "create_interview") return can_create_interview;
            if (action === "create_support_documents") return can_create_support_documents;
            if (action === "create_offer_request") return can_create_offer_request;
            if (action === "create_salary_approval") return can_create_salary_approval && !records.length;
            if (action === "create_job_offer") return frm.doc.status === "Accepted";
            if (action === "create_esign") return (data.job_offers || []).length > 0;
            return false;
        }

        function render_section(section) {
            const records = data[section.key] || [];

            const headers = section.columns
                .map(column => `<th>${esc(column[0])}</th>`)
                .join("");

            const rows = records.map(record =>
                `<tr>${section.columns.map(column => render_cell(record, section, column)).join("")}</tr>`
            ).join("");

            const create_button = can_create(section.action, records)
                ? `
                    <button type="button" class="ar-create-btn associated-create"
                            data-action="${esc(section.action)}"
                            title="Create" aria-label="Create"
                            style="background:linear-gradient(135deg,#12a091 0%,#22489f 100%);color:#fff;border:none;">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                    </button>`
                : "";

            return `
                <div class="ar-section">
                    <div class="ar-section-header">
                        <div class="ar-section-heading">
                            <div class="ar-section-icon"
                                 style="background:${section.color};color:${section.iconColor};">
                                ${section.icon}
                            </div>
                            <h4 class="ar-section-title">
                                ${esc(section.title)}
                                ${records.length ? `<span class="ar-count">(${records.length})</span>` : ""}
                            </h4>
                        </div>
                        <div style="display:flex;align-items:center;gap:12px;">
                            ${create_button}
                            <button type="button" class="ar-view-all associated-view-all"
                                    data-doctype="${esc(section.doctype)}"
                                    title="View all" aria-label="View all">
                                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
                            </button>
                        </div>
                    </div>
                    ${records.length
                        ? `<div class="ar-table-wrap">
                               <table class="ar-table">
                                   <thead><tr>${headers}</tr></thead>
                                   <tbody>${rows}</tbody>
                               </table>
                           </div>`
                        : `<div class="ar-empty">No ${esc(section.title.toLowerCase())} found</div>`}
                </div>`;
        }

        $wrapper.html(`
            <div class="ar-container">
                <div class="ar-main-header">
                    <div class="ar-main-icon">▣</div>
                    <div>
                        <h4 class="ar-main-title">Associated Records</h4>
                        <p class="ar-main-subtitle">
                            All interviews, documents and offers related to this candidate
                        </p>
                    </div>
                </div>
                ${sections.map(render_section).join("")}
            </div>
        `);

        // Remove old handlers so a click never fires twice
        $wrapper.off(".associated_records");

        $wrapper.on("click.associated_records", ".associated-create", async function () {
            const action = $(this).attr("data-action");
            const $button = $(this);

            if ($button.prop("disabled")) return;

            if (action === "create_interview") {
                open_interview_dialog(frm, "Create Interview", false).catch(() => {});
                return;
            }

            if (action === "create_salary_approval") {
                try {
                    await window.open_salary_approval_dialog(frm);
                    frappe.dom.unfreeze();
                    await frm.reload_doc();
                } catch (e) {
                    console.log(e.message);
                }
                return;
            }

            if (action === "create_offer_request") {
                open_offer_request_dialog(frm, false);
                return;
            }

            if (action === "create_job_offer") {
                if (frm.doc.status !== "Accepted") {
                    frappe.msgprint(__("Job Offer can only be created when the applicant status is Accepted."));
                    return;
                }

                const job_offers = data.job_offers || [];

                if (job_offers.length) {
                    frappe.set_route("Form", "Job Offer", job_offers[0].name);
                    return;
                }

                frappe.route_options = {
                    job_applicant: frm.doc.name,
                    applicant_name: frm.doc.applicant_name,
                    designation: frm.doc.job_opening || frm.doc.designation,
                };
                frappe.new_doc("Job Offer");
                return;
            }

            if (action === "create_esign") {
                const job_offers = data.job_offers || [];
                const esign_requests = data.esign_requests || [];

                if (!job_offers.length) {
                    frappe.msgprint(__("Please create a Job Offer before creating E-Sign requests."));
                    return;
                }

                if (esign_requests.length) {
                    frappe.set_route("Form", "E-Sign Request", esign_requests[0].name);
                    return;
                }

                $button.prop("disabled", true);

                try {
                    const res = await frappe.call({
                        method: "teceze.teceze.overrides.associated_records.create_esign_requests",
                        args: { job_offer: job_offers[0].name }
                    });
                    const result = res.message || {};

                    await frm.reload_doc();

                    frappe.show_alert({
                        message: __("E-Sign requests created successfully"),
                        indicator: "green"
                    });

                    if (result.name) {
                        frappe.set_route("Form", "E-Sign Request", result.name);
                    }
                } catch (error) {
                    console.error("E-Sign creation error:", error);
                } finally {
                    $button.prop("disabled", false);
                }
                return;
            }

            if (action === "create_support_documents") {
                $button.prop("disabled", true);

                try {
                    const res = await frappe.call({
                        method: "teceze.teceze.overrides.associated_records.create_support_documents_request",
                        args: { job_applicant: frm.doc.name }
                    });
                    const result = res.message || {};

                    await frm.reload_doc();

                    frappe.show_alert({
                        message: __("Support Documents request created: {0}", [result.name]),
                        indicator: "green"
                    });
                } catch (error) {
                    console.error("Support Documents creation error:", error);
                } finally {
                    $button.prop("disabled", false);
                }
            }
        });

        $wrapper.on("click.associated_records", ".associated-record-link", function (e) {
            e.preventDefault();

            const doctype = $(this).attr("data-doctype");
            const name = $(this).attr("data-name");

            if (doctype && name) frappe.set_route("Form", doctype, name);
        });

        $wrapper.on("click.associated_records", ".associated-view-all", function () {
            const doctype = $(this).attr("data-doctype");
            if (!doctype) return;

            // Salary Approval links the candidate through "applicant"
            frappe.route_options = doctype === "Salary Approval"
                ? { applicant: frm.doc.name }
                : { job_applicant: frm.doc.name };

            frappe.set_route("List", doctype);
        });

    } catch (error) {
        if (request_seq !== frm._associated_records_seq) return;

        console.error("Associated Records loading error:", error);

        $wrapper.html(`
            <div class="ar-empty" style="color:#dc2626;">
                Unable to load associated recruitment records.
                Please check the console for details.
            </div>
        `);
    }
}

/* ---------------- Resume Screening Dialog ---------------- */

async function open_resume_screening_dialog(frm) {
    if (!frm.doc.job_title) {
        frappe.msgprint(__("Please select a Job Opening first."));
        return;
    }

    let response;

    try {
        response = await frappe.call({
            method: "teceze.teceze.overrides.job_applicant_ats_utils.get_configured_screening_score",
            args: {
                job_applicant: frm.doc.name
            }
        });
    } catch (error) {
        console.error("Screening score error:", error);
        frappe.msgprint(__("Unable to calculate the screening score."));
        return;
    }

    const result = response.message || {};
    const esc = frappe.utils.escape_html;

    const rows = (result.breakdown || []).map(row => `
        <tr>
            <td>${esc(row.job_opening_label || "")}</td>
            <td>${esc(row.job_applicant_label || "")}</td>
            <td>${esc(row.comparison_method || "")}</td>
            <td>${row.match_percentage}%</td>
        </tr>
    `).join("");

    const d = new frappe.ui.Dialog({
        title: __("Resume Screening"),
        size: "extra-large",
        fields: [
            {
                fieldtype: "HTML",
                fieldname: "screening_summary"
            },
            {
                fieldtype: "Small Text",
                fieldname: "custom_screening_remarks",
                label: __("Screening Remarks"),
                reqd: 1,
                default: frm.doc.custom_screening_remarks || ""
            }
        ],
        primary_action_label: __("Select"),
        primary_action: () => submit_screening("Select"),

       secondary_action_label: __("Reject"),
       secondary_action: () => submit_screening("Reject")
    });

    d.fields_dict.screening_summary.$wrapper.html(`
        <div style="padding:12px 0;">
            <h4>Screening Score: ${result.score || 0}%</h4>
            <p>Total Weight: ${result.total_weight || 0}%</p>

            <div class="table-responsive">
                <table class="table table-bordered">
                    <thead>
                        <tr>
                            <th>Job Opening Field</th>
                            <th>Applicant Field</th>
                            <th>Comparison</th>
                            <th>Match %</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows || `
                            <tr>
                                <td colspan="4">No screening criteria found.</td>
                            </tr>
                        `}
                    </tbody>
                </table>
            </div>
        </div>
    `);



async function submit_screening(action) {
    const values = d.get_values() || {};
    const remarks = (values.custom_screening_remarks || "").trim();

    if (!remarks) {
        frappe.msgprint(__("Please enter screening remarks."));
        return;
    }

    d.disable_primary_action();

    const reject_button = d.get_secondary_btn();
    if (reject_button) {
        reject_button.prop("disabled", true);
    }

    try {
        await frappe.call({
            method: "teceze.teceze.overrides.job_applicant_ats_utils.save_resume_screening",
            args: {
                job_applicant: frm.doc.name,
                action: action,
                remarks: remarks
            },
            freeze: true,
            freeze_message: __("Saving screening results...")
        });

        d.hide();
        await frm.reload_doc();

        frappe.show_alert({
            message: __("Resume screening completed successfully."),
            indicator: "green"
        });

    } catch (error) {
        console.error("Resume screening save error:", error);

        frappe.msgprint({
            title: __("Screening Failed"),
            message: __("Unable to save screening results. Please check the server error."),
            indicator: "red"
        });

        d.enable_primary_action();

        if (reject_button) {
            reject_button.prop("disabled", false);
        }
    }
}

    d.show();
}


/* ---------------- Mobile Number Validation ---------------- */

async function load_mobile_country_rules(frm) {
    frm._mobile_country_rules = null;

    if (!frm.doc.country) return;

    try {
        const response = await frappe.db.get_value(
            "Country",
            frm.doc.country,
            ["custom_phone_code", "custom_max_length"]
        );

        const country = response.message || {};

        frm._mobile_country_rules = {
            code: String(country.custom_phone_code || "").replace(/\D/g, ""),
            max_length: cint(country.custom_max_length || 0)
        };
    } catch (error) {
        console.error("Mobile country rules error:", error);
    }
}

function is_valid_mobile_input(value, frm) {
    value = String(value || "");

    // Only digits and standard phone formatting characters.
    if (!/^\+?[\d\s().-]*$/.test(value)) {
        return false;
    }

    const digits = value.replace(/\D/g, "");

    // Maximum international number length.
    if (digits.length > 15) {
        return false;
    }

    const rules = frm._mobile_country_rules;

    if (rules?.max_length) {
        const has_country_code =
            rules.code && digits.startsWith(rules.code);

        // Exclude the calling code when calculating local length.
        const local_digits = has_country_code
            ? digits.slice(rules.code.length)
            : digits;

        if (local_digits.length > rules.max_length) {
            return false;
        }
    }

    return true;
}

function restrict_mobile_number_input(frm) {
    const field = frm.fields_dict.custom_mobile_number;

    if (!field || !field.$input) return;

    const $input = field.$input;

    $input.off(".mobile_validation");

    // Block invalid typing before it enters the field.
    $input.on("beforeinput.mobile_validation", function (e) {
        const original = e.originalEvent;

        if (!original || !original.data) return;

        if (!original.inputType.startsWith("insert")) return;

        const start = this.selectionStart ?? this.value.length;
        const end = this.selectionEnd ?? this.value.length;

        const new_value =
            this.value.substring(0, start) +
            original.data +
            this.value.substring(end);

        if (!is_valid_mobile_input(new_value, frm)) {
            e.preventDefault();
        }
    });

    // Reject invalid pasted values.
    $input.on("paste.mobile_validation", function (e) {
        const clipboard = e.originalEvent.clipboardData;
        const pasted = clipboard?.getData("text") || "";

        const start = this.selectionStart ?? this.value.length;
        const end = this.selectionEnd ?? this.value.length;

        const new_value =
            this.value.substring(0, start) +
            pasted +
            this.value.substring(end);

        if (!is_valid_mobile_input(new_value, frm)) {
            e.preventDefault();

            frappe.show_alert({
                message: __("Please enter a valid mobile number."),
                indicator: "red"
            });
        }
    });
}
async function autofill_from_resume(frm) {
    const file_url = frm.doc.resume_attachment;
    if (!file_url) return;

    const base = "teceze.teceze.overrides.resume_parser.";
    const field_map = {
        country: "country",
        applicant_name: "applicant_name",
        email_id: "email_id",
        skills: "custom_required_skils",
        link: "resume_link",
        work_experience: "custom_work_experience",
        mobile_number: "custom_mobile_number"
    };

    const r = await frappe.call({
        method: base + "parse_resume",
        args: { file_url: file_url, country: frm.doc.country || null },
        freeze: true,
        freeze_message: __("Reading resume...")
    });
    const result = r.message || {};

    if (result.error) {
        frappe.show_alert({ message: result.error, indicator: "orange" }, 7);
        return;
    }

    const data = result.fields || {};

    // Basic fields first, skills last
    const order = ["applicant_name", "email_id", "country",
                   "mobile_number", "work_experience", "link"];

    for (const key of order) {
        const fieldname = field_map[key];
        const value = data[key];
        if (!value || !frm.fields_dict[fieldname]) continue;

        const current = String(frm.doc[fieldname] || "").trim();
        const only_code = key === "mobile_number" && /^\+\d{1,4}-?$/.test(current);

        if (!current || only_code) await frm.set_value(fieldname, value);
    }

    const skill_field = field_map.skills;
    if (data.skills && !(frm.doc[skill_field] || []).length) {
        const res = await frappe.call({
            method: base + "get_skill_rows",
            args: { skills: data.skills }
        });
        (res.message || []).forEach(name =>
            frm.add_child(skill_field, { required_skills: name }));
        frm.refresh_field(skill_field);
    }
}

    /* ---------------- Form events ---------------- */

frappe.ui.form.on("Job Applicant", {
    resume_attachment(frm) {
        autofill_from_resume(frm);
    },

    create_custom_buttons(frm) {


    // Preserve Shortlist and Reject buttons.
    if (!frm.doc.__islocal && frm.doc.status === "Open") {
        frm.add_custom_button(__("Shortlist"), () => {
            frm.set_value("status", "Shortlisted");
            frm.save();
        });

        frm.add_custom_button(__("Reject"), () => {
            frm.set_value("status", "Rejected");
            frm.save();
        });
    }

    // Preserve Job Offer buttons.
    if (!frm.doc.__islocal && frm.doc.status === "Accepted") {
        if (frm.doc.__onload && frm.doc.__onload.job_offer) {
            $('[data-doctype="Employee Onboarding"]').find("button").show();
            $('[data-doctype="Job Offer"]').find("button").hide();

            frm.add_custom_button(__("View Job Offer"), () => {
                frappe.set_route("Form", "Job Offer", frm.doc.__onload.job_offer);
            });
        } else {
            $('[data-doctype="Employee Onboarding"]').find("button").hide();
            $('[data-doctype="Job Offer"]').find("button").show();

            frm.add_custom_button(__("Create Job Offer"), () => {
                frappe.route_options = {
                    job_applicant: frm.doc.name,
                    applicant_name: frm.doc.applicant_name,
                    designation: frm.doc.job_opening || frm.doc.designation,
                };
                frappe.new_doc("Job Offer");
            });
        }
    }
},
    



before_workflow_action(frm) {
    const action = frm.selected_workflow_action;

    frm._last_workflow_action = action;

    console.log("Workflow action:", action); 
    if (action === "Initiate CTC Discussion") {
        frappe.dom.unfreeze();

        frappe.db.get_value("Salary Approval", { applicant: frm.doc.name }, "name")
            .then(r => {
                if (r.message && r.message.name) {
                    frappe.set_route("Form", "Salary Approval", r.message.name);
                    return;
                }

                frappe.model.with_doctype("Salary Approval", () => {
                    const doc = frappe.model.get_new_doc("Salary Approval");
                    doc.applicant = frm.doc.name;   
                    frappe.set_route("Form", "Salary Approval", doc.name);
                });
            });

        // Prevent status change 
        return Promise.reject();
    }
    
    if (
        action === "Resume Screening" &&
        frm.doc.workflow_state === "Associated"
    ) {
        frappe.dom.unfreeze();

        open_resume_screening_dialog(frm).catch(error => {
            console.error("Resume Screening dialog error:", error);
        });

        // Prevent the normal workflow transition.
        return Promise.reject();
    }

    

    if (action === "Send For Approval") {
        if ((frm.doc.custom_work_type || "").trim() === "Internal") {
            return;                      
        }
        return open_offer_request_dialog(frm);  
    }
    if (action === "Request Offer Letter to HR") {
        return open_offer_request_review(frm);
    }

    const INTERVIEW_ACTIONS = [
        "Schedule L1",
        "Schedule L2",
        "Schedule L3",
        "Schedule L4",
        "Schedule L5",
    ];

    if (INTERVIEW_ACTIONS.includes(action)) {
        return open_interview_dialog(frm, action);
    }

    const TARGETS = {
        "Offer Send to Applicant": "Job Offer",
    };

    const doctype = TARGETS[action];

    if (!doctype) return;

    const defaults = {
        job_applicant: frm.doc.name
    };

    if (doctype === "Job Offer") {
        defaults.designation = frm.doc.designation;
    }

    frappe.dom.unfreeze();
    frappe.new_doc(doctype, defaults);

    return Promise.reject();
},



after_workflow_action(frm) {
    frm._last_workflow_action = null;
},

    get_interview_for_dashboard(frm) {
        if (frm.is_new()) return;

        // Run the standard HRMS function for saved applicants
        if (typeof frm._original_get_interview_for_dashboard === "function") {
            return frm._original_get_interview_for_dashboard(frm);
        }
    },
 async country(frm) {

    // Clear City when Country changes
    if (
        frm._previous_country !== undefined &&
        frm._previous_country !== frm.doc.country
    ) {
        await frm.set_value("custom_city", "");
    }

    frm._previous_country = frm.doc.country || "";

    // Clear currency if Country is empty
    if (!frm.doc.country) {
        await frm.set_value("currency", "");
        frm._mobile_country_rules = null;
        return;
    }

    // Auto-fill Currency based on Country
    const response = await frappe.db.get_value(
        "Country",
        frm.doc.country,
        "custom_currency"
    );

    const currency = response.message?.custom_currency || "";
    if ((frm.doc.currency || "") !== currency) {
        await frm.set_value("currency", currency);
    }
    // Existing mobile number country handling
    await load_mobile_country_rules(frm);

    const phone_field = frm.fields_dict.custom_mobile_number;

    if (!phone_field || !phone_field.country_code_picker) {
        console.warn("Phone country picker is not initialized.");
        return;
    }

    const country_name = frm.doc.country;

    if (!phone_field.country_codes?.[country_name]) {
        console.warn("Country not found in Phone picker:", country_name);
        return;
    }

    phone_field.country_code_picker.on_change(country_name, false);
},
    job_title(frm) {
        // Invalidate any pending Job Opening request
        frm._job_opening_request =
            (frm._job_opening_request || 0) + 1;
    
        if (!frm.doc.job_title) {
            const fields = [
                "custom_work_type",
                "custom_department_external",
                "custom_project",
                "custom_client",
                "custom_end_client"
            ];
    
            fields.forEach(field => frm.set_value(field, ""));
            return;
        }
    
        fetch_job_opening_details(frm);
    },
    
        async refresh(frm) {
            frm.set_query("job_title", function () {
                return {
                    filters: {
                        status: "In Progress",
                    },
                };
            });
            // Filter City based on the selected Country
           frm.set_query("custom_city", function () {
               return {
                   filters: {
                       country: frm.doc.country || ""
                   }
               };
           });
            restrict_letters_only(frm, "custom_city");
            restrict_letters_only(frm, "custom_state");
            restrict_letters_only(frm, "applicant_name");
            
            restrict_mobile_number_input(frm);
            
            if (frm._previous_country === undefined) {
                frm._previous_country = frm.doc.country || "";
            }
            
            if (frm.doc.country) {
                await frm.trigger("country");
            } else {
                frm._mobile_country_rules = null;
            }
            
            const resume_field = frm.fields_dict.resume_attachment;
            if (resume_field) {
                resume_field.df.options = {
                    restrictions: {
                        allowed_file_types: [".pdf", ".doc", ".docx"]
                    }
                };
            }
            if (frm.is_new()) return;

            // setup_offer_request_button(frm);

            if (!frm.is_dirty()) {
                frappe.db.get_value(
                    "Job Applicant",
                    frm.doc.name,
                    "status"
                ).then(r => {
                    const latest = r.message && r.message.status;

                    if (
                        latest &&
                        latest !== frm.doc.status &&
                        !frm.is_dirty()
                    ) {
                        frm.reload_doc();
                    }
                }).catch(error => {
                    console.error("Applicant status check error:", error);
                });
            }

            // Create the pipeline container immediately.
            // Existing pipeline content is not removed while data loads.
            // ensure_pipeline_container(frm);

            // // Coalesce repeated Frappe refresh events.
            // clearTimeout(frm._pa_refresh_timer);

            // frm._pa_refresh_timer = setTimeout(() => {
            //     load_applicant_progress(frm);
            // }, 80);

            render_related_interviews(frm);
            render_applicant_activity_log(frm);
            render_associated_records(frm);           

            // Observe Frappe dashboard creation and move Interview Summary once.
            setup_interview_summary_observer(frm);
        }
    });

    /* ---------------- Move standard Interview Summary ---------------- */

    function move_interview_summary_to_details(frm) {
        const tabs = (frm.layout && frm.layout.tabs) || [];

        const detailsTab = tabs.find(
            tab => tab.label === PIPELINE_TAB_LABEL
        );

        if (!detailsTab || !detailsTab.wrapper) return false;

        const $details = $(detailsTab.wrapper);
        const $pipeline = $details.find(".pa-pipeline-final").first();

        const $sections = $(frm.wrapper)
            .find(".form-dashboard-section");

        let moved = false;

        $sections.each(function () {
            const $section = $(this);

            const heading = $section
                .find(".section-head, .dashboard-section-head")
                .first()
                .text()
                .trim();

            if (heading !== "Interview Summary") return;

            if (
                $section.parent().is($details) &&
                (!$pipeline.length || $section.prev().is($pipeline))
            ) {
                moved = true;
                return false;
            }

            if ($pipeline.length) {
                $section.insertAfter($pipeline);
            } else {
                $details.prepend($section);
            }

            moved = true;
            return false;
        });

        return moved;
    }


    /* ---------------- Interview Summary observer ---------------- */

    function setup_interview_summary_observer(frm) {
        // Do not create multiple observers for the same form.
        if (frm._pa_summary_observer) return;

        if (move_interview_summary_to_details(frm)) return;

        if (!window.MutationObserver) return;

        frm._pa_summary_observer = new MutationObserver(() => {
            if (move_interview_summary_to_details(frm)) {
                frm._pa_summary_observer.disconnect();
                frm._pa_summary_observer = null;
            }
        });

        frm._pa_summary_observer.observe(frm.wrapper, {
            childList: true,
            subtree: true
        });
    }

})();
async function get_job_description(frm) {
    if (!frm.doc.job_title) return "";

    try {
        const r = await frappe.db.get_value(
            "Job Opening",
            frm.doc.job_title,
            "description"
        );

        const html = (r.message && r.message.description) || "";
        if (!html) return "";

        // HTML -> plain text (line breaks preserve aagum)
        const tmp = document.createElement("div");
        tmp.innerHTML = html
            .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
            .replace(/<br\s*\/?>/gi, "\n");

        return (tmp.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
    } catch (e) {
        console.error("Job Opening description fetch error:", e);
        return "";
    }
}

async function open_offer_request_dialog(frm, workflow_mode = true) {
    const is_revision = frm.doc.workflow_state === "Offer Request Revision";

    const [job_description, offer] = await Promise.all([
        get_job_description(frm),
        is_revision
            ? frappe.db.get_list("Offer Request", {
                filters: { job_applicant: frm.doc.name, workflow_state: "Revision Required" },
                fields: [
                    "name", "role", "nature_of_contract", "contract_duration",
                    "start_date", "willing_to_go_onsite", "site_address", "visa",
                    "currency", "salary", "payment_terms", "taxation",
                    "emergency_contact", "bank_details", "support_document",
                    "resume_attachment", "id_proof", "job_description",
                    "reason_for_revision"
                ],
                order_by: "modified desc",
                limit: 1
            }).then(r => r[0] || null)
            : Promise.resolve(null)
    ]);

    if (is_revision && !offer) {
        frappe.dom.unfreeze();
        frappe.msgprint(__("No Offer Request in 'Revision Required' state was found for this applicant."));
        return workflow_mode ? Promise.reject() : undefined;
    }

    const v = (field, fallback = "") => (is_revision ? offer[field] : fallback) || fallback;

    const esc = frappe.utils.escape_html;

    return new Promise((resolve, reject) => {
        let done = false;

        const fields = [];

        if (is_revision) {
            fields.push({ fieldtype: "HTML", fieldname: "reason_box" });
        }

        fields.push(
            {
                fieldname: "job_applicant",
                fieldtype: "Link",
                options: "Job Applicant",
                label: __("Job Applicant"),
                default: frm.doc.name,
                read_only: 1,
                reqd: 1,
            },
            {
                fieldname: "role",
                fieldtype: "Data",
                label: __("Roles/Designation"),
                default: v("role", frm.doc.designation || ""),
                reqd: 1,
            },
            {
                fieldname: "nature_of_contract",
                fieldtype: "Select",
                label: __("Nature Of Contract"),
                options: "\nLong Term\nShort Term",
                default: v("nature_of_contract"),
                reqd: 1,
            },
            {
                fieldname: "contract_duration",
                fieldtype: "Data",
                label: __("Contract Duration"),
                default: v("contract_duration"),
                reqd: 1,
            },

            { fieldtype: "Column Break" },

            {
                fieldname: "start_date",
                fieldtype: "Date",
                label: __("Start Date"),
                default: v("start_date"),
                reqd: 1,
            },
            {
                fieldname: "willing_to_go_onsite",
                fieldtype: "Select",
                label: __("Willing to go Onsite"),
                options: "\nYes\nNo",
                default: v("willing_to_go_onsite"),
                reqd: 1,
            },
            {
                fieldname: "site_address",
                fieldtype: "Data",
                label: __("Site Address"),
                default: v("site_address"),
                reqd: 1,
            },
            {
                fieldname: "visa",
                fieldtype: "Data",
                label: __("Visa & Validity"),
                default: v("visa"),
                reqd: 1,
            },

            { fieldtype: "Section Break", label: __("Compensation") },

            {
                fieldname: "currency",
                fieldtype: "Link",
                options: "Currency",
                label: __("Currency"),
                default: v("currency"),
                reqd: 1,
            },
            {
                fieldname: "salary",
                fieldtype: "Data",
                label: __("Salary"),
                default: v("salary"),
                reqd: 1,
            },
            { fieldtype: "Column Break" },
            {
                fieldname: "payment_terms",
                fieldtype: "Data",
                label: __("Payment Terms"),
                default: v("payment_terms"),
                reqd: 1,
            },
            {
                fieldname: "taxation",
                fieldtype: "Data",
                label: __("Taxation"),
                default: v("taxation"),
                reqd: 1,
            },

            { fieldtype: "Section Break", label: __("Other Details") },

            {
                fieldname: "emergency_contact",
                fieldtype: "Data",
                label: __("Emergency Contact"),
                default: v("emergency_contact"),
                reqd: 1,
            },
            {
                fieldname: "bank_details",
                fieldtype: "Data",
                label: __("Bank Details"),
                default: v("bank_details"),
                reqd: 1,
            },
            {
                fieldname: "support_document",
                fieldtype: "Link",
                options: "Support Documents",
                label: __("Collected Document"),
                default: v("support_document", frm.doc.custom_collected_document || ""),
            },
            { fieldtype: "Column Break" },
            {
                fieldname: "resume_attachment",
                fieldtype: "Attach",
                label: __("Resume Attachment"),
                default: v("resume_attachment", frm.doc.resume_attachment || ""),
            },
            {
                fieldname: "id_proof",
                fieldtype: "Attach",
                label: __("Id Proof"),
                default: v("id_proof"),
            },

            { fieldtype: "Section Break" },
            {
                fieldname: "job_description",
                fieldtype: "Small Text",
                label: __("Job Description"),
                default: v("job_description", job_description),
            }
        );

        const d = new frappe.ui.Dialog({
            title: is_revision ? __("Revise Offer Request") : __("Offer Request"),
            size: "extra-large",
            static: true,
            fields: fields,
            primary_action_label: is_revision ? __("Resubmit for Approval") : __("Submit"),
            primary_action: async function (values) {
                d.disable_primary_action();

                try {
                    if (is_revision) {
                        await frappe.call({
                            method: "teceze.teceze.doctype.offer_request.offer_request.resubmit_offer_request",
                            args: { name: offer.name, data: values },
                        });
                    } else {
                        await frappe.call({
                            method: "teceze.teceze.doctype.offer_request.offer_request.create_offer_request",
                            args: { applicant: frm.doc.name, data: values },
                        });
                    }
                } catch (e) {
                    d.enable_primary_action();
                    return;
                }

                done = true;
                d.hide();

                try {
                    await frm.reload_doc();
                } catch (e) {
                    console.error(e);
                }

                frappe.show_alert({
                    message: is_revision
                        ? __("Offer Request resubmitted for approval")
                        : __("Offer Request created successfully"),
                    indicator: "green"
                });

                frappe.dom.unfreeze();

                if (workflow_mode) {
                    reject();
                } else {
                    resolve();
                }
            },
        });

        if (is_revision) {
            d.fields_dict.reason_box.$wrapper.html(`
                <div style="background:#fef2f2;border:1px solid #fecaca;border-left:4px solid #dc2626;
                            border-radius:6px;padding:10px 14px;margin-bottom:6px;">
                    <div style="font-weight:700;color:#b91c1c;font-size:13px;margin-bottom:4px;">
                        ${__("Reason for Revision")}
                    </div>
                    <div style="color:#7f1d1d;font-size:13px;white-space:pre-wrap;">${esc(offer.reason_for_revision || "-")}</div>
                </div>
            `);
        }

        const close_btn = $(`
            <button type="button" class="btn btn-link btn-modal-close"
                aria-label="Close" title="Close">
                <span style="font-size: 22px;">&times;</span>
            </button>
        `);
        d.$wrapper.find(".modal-header").append(close_btn);
        close_btn.on("click", () => d.hide());

        d.onhide = () => {
            if (!done) {
                frappe.dom.unfreeze();

                if (workflow_mode) {
                    reject();
                } else {
                    resolve();
                }
            }
        };

        frappe.dom.unfreeze();
        d.show();
        d.$wrapper.find(".modal-dialog").css({
            "height": "calc(100vh - 40px)",
            "max-height": "calc(100vh - 40px)",
            "margin-top": "20px",
            "margin-bottom": "20px"
        });
        d.$wrapper.find(".modal-content").css({
            "height": "100%",
            "max-height": "100%",
            "display": "flex",
            "flex-direction": "column",
            "overflow": "hidden"
        });
        d.$wrapper.find(".modal-body").css({
            "flex": "1 1 auto",
            "min-height": "0",
            "overflow-y": "auto",
            "overflow-x": "hidden"
        });
        d.$wrapper.find(".modal-header, .modal-footer").css({
            "flex-shrink": "0"
        });
    });
}
function open_interview_dialog(frm, action, workflow_mode = true) {
    return new Promise((resolve, reject) => {
        let done = false;

        const d = new frappe.ui.Dialog({
            title: __(action),
            size: "large",
            static: true,
            fields: [
                {
                    fieldname: "job_applicant",
                    fieldtype: "Link",
                    options: "Job Applicant",
                    label: __("Job Applicant"),
                    default: frm.doc.name,
                    read_only: 1,
                },
                {
                    fieldname: "interview_type",
                    fieldtype: "Link",
                    options: "Interview Type",
                    label: __("Interview Name"),
                    reqd: 1,
                },
                {
                    fieldname: "custom_interview_detail",
                    fieldtype: "Select",
                    label: __("Interview Type"),
                    reqd: 1,
                    options: "\nIn Person Interview\nVideo Interview\nLog an Interview",
                },
                {
                    fieldname: "custom_resume",
                    fieldtype: "Attach",
                    label: __("Resume"),
                    default: frm.doc.resume_attachment || "",
                },

                { fieldtype: "Column Break" },
                {
                    fieldname: "scheduled_on",
                    fieldtype: "Date",
                    label: __("Scheduled On"),
                    reqd: 1,
                    default: frappe.datetime.get_today(),
                },
                {
                    fieldname: "from_time",
                    fieldtype: "Time",
                    label: __("From Time"),
                    reqd: 1,
                },
                {
                    fieldname: "to_time",
                    fieldtype: "Time",
                    label: __("To Time"),
                    reqd: 1,
                },
                {
                    fieldname: "custom_reminder",
                    fieldtype: "Select",
                    label: __("Reminder"),
                    options: "\nAt time of event\n5 Minutes Before\n10 Minutes Before\n15 Minutes Before\n30 Minutes Before\n1 Hour Before\n2 Hours Before\n1 Day Before",
                },
                { fieldtype: "Section Break", label: __("Interviewers") },
                {
                    fieldname: "interviewers",
                    fieldtype: "Table",
                    label: __("Interviewers"),
                    cannot_add_rows: false,
                    in_place_edit: true,
                    reqd: 1,
                    fields: [
                        {
                            fieldname: "interviewer",
                            fieldtype: "Link",
                            options: "User",
                            label: __("Interviewer"),
                            in_list_view: 1,
                            reqd: 1,
                        },
                    ],
                    data: [],
                },
            ],
            primary_action_label: __("Submit"),
            primary_action: async function (values) {
                const interviewers = (values.interviewers || [])
                    .map(r => r.interviewer)
                    .filter(Boolean);

                if (!interviewers.length) {
                    frappe.msgprint(__("Please add at least one interviewer."));
                    return;
                }

                d.disable_primary_action();

                try {
                    await frappe.call({
                        method: "teceze.teceze.overrides.interview.create_interview",
                        args: {
                            applicant: frm.doc.name,
                            action: action || "Create Interview",
                            data: {
                                interview_type: values.interview_type,
                                custom_interview_detail: values.custom_interview_detail,
                                scheduled_on: values.scheduled_on,
                                from_time: values.from_time,
                                to_time: values.to_time,
                                interviewers: interviewers,
                            },
                        },
                    });
                } catch (e) {
                    d.enable_primary_action();
                    return;
                }

                                done = true;
                d.hide();

                try {
                    await frm.reload_doc();
                } catch (e) {
                    console.error(e);
                }

                frappe.show_alert({
                    message: __("Interview created successfully"),
                    indicator: "green"
                });

                frappe.dom.unfreeze();

                if (workflow_mode) {
                    reject();
                } else {
                    resolve();
                }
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
            if (!done) {
                frappe.dom.unfreeze();
                reject();
            }
        };

        frappe.dom.unfreeze();
        d.show();
    });
}
async function open_offer_request_review(frm) {
    const [offer] = await frappe.db.get_list("Offer Request", {
        filters: { job_applicant: frm.doc.name },
        fields: [
            "name", "role", "nature_of_contract", "contract_duration",
            "start_date", "willing_to_go_onsite", "site_address", "visa",
            "currency", "salary", "payment_terms", "taxation",
            "emergency_contact", "support_document"
        ],
        order_by: "creation desc",
        limit: 1
    });
    if (!offer) return;

    const esc = frappe.utils.escape_html;
    const rows = [
        ["Role / Designation", offer.role],
        ["Nature of Contract", offer.nature_of_contract],
        ["Contract Duration", offer.contract_duration],
        ["Start Date", offer.start_date ? frappe.datetime.str_to_user(offer.start_date) : ""],
        ["Willing to go Onsite", offer.willing_to_go_onsite],
        ["Site Address", offer.site_address],
        ["Visa & Validity", offer.visa],
        ["Currency", offer.currency],
        ["Salary", offer.salary],
        ["Payment Terms", offer.payment_terms],
        ["Taxation", offer.taxation],
        ["Emergency Contact", offer.emergency_contact],
        ["Collected Document", offer.support_document]
    ].map(([label, value]) => `
        <tr>
            <td style="width:35%;font-weight:600;color:#475569;">${esc(label)}</td>
            <td>${esc(String(value || "-"))}</td>
        </tr>
    `).join("");

    return new Promise((resolve, reject) => {
        let done = false;

        const d = new frappe.ui.Dialog({
            title: __("Review Offer Request"),
            size: "large",
            static: true,
            fields: [{ fieldtype: "HTML", fieldname: "summary" }],
            primary_action_label: __("Request Offer Letter to HR"),
            primary_action: () => {
                done = true;
                d.hide();
                resolve();        
            },
            secondary_action_label: __("View Full Record"),
            secondary_action: () => frappe.set_route("Form", "Offer Request", offer.name)
        });
        

        d.fields_dict.summary.$wrapper.html(`
            <table class="table table-bordered" style="font-size:13px;margin:0;">
                <tbody>${rows}</tbody>
            </table>
        `);
        const close_btn = $(`
            <button type="button" class="btn btn-link btn-modal-close"
                aria-label="Close" title="Close">
                <span style="font-size: 22px;">&times;</span>
            </button>
        `);
        d.$wrapper.find(".modal-header").append(close_btn);
        close_btn.on("click", () => d.hide());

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
window.open_salary_approval_dialog = function (frm) {
    const STRUCTURE = "2026 - Salary Structure";
    const BASE = "teceze.teceze.doctype.salary_approval.salary_approval.";
    const esc = frappe.utils.escape_html;

    return new Promise((resolve, reject) => {
        let completed = false;

        const dialog = new frappe.ui.Dialog({
            title: __("Create Salary Approval"),
            size: "large",
            fields: [
                { fieldname: "ctc", fieldtype: "Currency", label: __("Annual CTC"), reqd: 1 },
                { fieldname: "variable_percent", fieldtype: "Percent", label: __("Variable Percentage"), default: 0, reqd: 1 },
                { fieldname: "preview_button", fieldtype: "Button", label: __("Preview Salary"), click: () => preview() },
                { fieldname: "salary_preview", fieldtype: "HTML" }
            ],
            primary_action_label: __("Save Salary Approval"),
            primary_action: async function (values) {
                if (flt(values.ctc) <= 0) {
                    frappe.msgprint(__("Enter a valid Annual CTC."));
                    return;
                }

                dialog.disable_primary_action();

                try {
                    const response = await frappe.call({
                        method: BASE + "create_salary_approval",
                        args: {
                            applicant: frm.doc.name,
                            ctc: values.ctc,
                            variable_percent: values.variable_percent
                        },
                        freeze: true,
                        freeze_message: __("Saving Salary Approval...")
                    });

                    if (!response.message) {
                        frappe.throw(__("Salary Approval was not created."));
                    }

                    completed = true;
                    dialog.hide();

                    frappe.show_alert({
                        message: __("Salary Approval {0} created successfully.", [response.message]),
                        indicator: "green"
                    });

                    frappe.dom.freeze();
                    resolve();
                } catch (error) {
                    console.error("Salary Approval creation error:", error);
                    dialog.enable_primary_action();
                }
            }
        });

        async function preview() {
            const values = dialog.get_values();
            if (!values) return;

            if (flt(values.ctc) <= 0) {
                frappe.msgprint(__("Enter a valid Annual CTC."));
                return;
            }

            try {
                const response = await frappe.call({
                    method: BASE + "calculate_salary",
                    args: {
                        ctc: values.ctc,
                        variable_percent: values.variable_percent,
                        salary_structure: STRUCTURE
                    },
                    freeze: true,
                    freeze_message: __("Calculating...")
                });

                const result = response.message;
                if (!result) {
                    frappe.msgprint(__("Salary calculation failed."));
                    return;
                }

                const summary = [
                    ["Monthly CTC", result.monthly_ctc],
                    ["Monthly Gross", result.monthly_gross],
                    ["Monthly Net Pay", result.net_pay],
                    ["Yearly Variable", result.yearly_variable],
                    ["Yearly Gross Salary", result.gross_salary]
                ].map(([label, amount]) => `
                    <div class="col-md-4">
                        <b>${label}</b>
                        <div>${format_currency(amount)}</div>
                    </div>
                `).join("");

                const rows = (result.salary_components || []).map(row => `
                    <tr>
                        <td>${esc(row.salary_component || "")}</td>
                        <td>${esc(row.type || "")}</td>
                        <td class="text-right">${format_currency(row.monthly_amount)}</td>
                        <td class="text-right">${format_currency(row.yearly_amount)}</td>
                    </tr>
                `).join("");

                dialog.fields_dict.salary_preview.$wrapper.html(`
                    <div class="row">${summary}</div>
                    <table class="table table-bordered">
                        <thead>
                            <tr>
                                <th>Salary Component</th>
                                <th>Type</th>
                                <th class="text-right">Monthly</th>
                                <th class="text-right">Yearly</th>
                            </tr>
                        </thead>
                        <tbody>${rows}</tbody>
                    </table>
                `);
            } catch (error) {
                console.error("Salary preview error:", error);
            }
        }

        dialog.onhide = function () {
            if (!completed) {
                reject(new Error("Salary Approval dialog cancelled."));
            }
        };

        frappe.dom.unfreeze();
        dialog.show();
    });
};
async function show_ats_score(frm) {
    if (!frm.doc.job_title || !frm.doc.resume_attachment) {
        await frm.set_value("custom_ats_score", 0);
        return;
    }

    const r = await frappe.call({
        method: "teceze.teceze.overrides.job_applicant_ats_utils.preview_ats_score",
        args: {
            job_title: frm.doc.job_title,
            resume_attachment: frm.doc.resume_attachment,
            cover_letter: frm.doc.cover_letter || ""
        }
    });

    await frm.set_value("custom_ats_score", r.message || 0);
}
frappe.dom.set_style(`
    .ats-hover { position: relative; cursor: pointer; }
    .ats-hover .control-label::after { content: " ▾"; }
    .ats-hover .ats-breakdown {
        display: none;
        position: absolute;
        top: 100%;
        left: 0;
        right: 0;
        z-index: 100;
        padding: 10px 12px;
        background: var(--card-bg, #fff);
        border: 1px solid var(--border-color);
        border-radius: 8px;
        box-shadow: 0 8px 20px rgba(0, 0, 0, .12);
    }
    .ats-hover:hover .ats-breakdown { display: block; }
`, "ats-hover-css");

async function render_ats_breakdown(frm) {
    const score = frm.get_field("custom_ats_score");
    if (!score) return;

    // Clear the previous dropdown
    const clear = () => {
        score.$wrapper.removeClass("ats-hover");
        score.$wrapper.parent().find(".ats-breakdown").remove();
    };
    clear();
    if (frm.is_new()) return;

    const name = frm.doc.name;
    const r = await frappe.call({
        method: "teceze.teceze.overrides.job_applicant_ats_utils.get_ats_breakdown",
        args: { job_applicant: name }
    });
    if (frm.doc.name !== name) return;

    const data = r.message || {};
    const titles = {
        skills: "Required Skills",
        experience: "Work Experience",
        description: "Job Description"
    };

    const rows = Object.keys(titles).filter(key => data[key]).map(key => {
        const part = data[key];
        const found = (part.matched || []).length;
        const detail = key === "experience"
            ? `Needs ${frappe.utils.escape_html(part.required)} · Found ${part.resume_years} yrs`
            : `${found} of ${found + (part.missing || []).length} matched`;

        return `<div style="margin-top:6px">
            <div class="flex justify-between">
                <span>${titles[key]}</span>
                <span><b>${part.points}</b> / ${part.weight}</span>
            </div>
            <div class="text-muted">${detail}</div>
        </div>`;
    }).join("");

    if (!rows) return;

    clear();
    score.$wrapper.addClass("ats-hover").append(`
        <div class="ats-breakdown small">
            <div class="text-muted">Score breakdown</div>
            ${rows}
        </div>`);
}
async function fill_work_experience(frm) {
    const df = frm.get_field("custom_work_experience")?.df;
    if (!df || !frm.doc.resume_attachment || frm.doc.custom_work_experience) return;

    const r = await frappe.call({
        method: "teceze.teceze.overrides.job_applicant_ats_utils.get_resume_experience",
        args: { resume_attachment: frm.doc.resume_attachment }
    });
    const years = r.message || 0;
    if (!years) return;

    let best = null, best_min = -1;
    (df.options || "").split("\n").forEach(option => {
        const nums = (option.match(/\d+(\.\d+)?/g) || []).map(Number);
        if (!nums.length) return;
        const max = option.includes("+") ? Infinity : nums[nums.length - 1];
        if (years >= nums[0] && years <= max && nums[0] > best_min) {
            best = option;
            best_min = nums[0];
        }
    });

    if (best) await frm.set_value("custom_work_experience", best);
}