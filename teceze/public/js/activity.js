(() => {
    "use strict";

    window.teceze = window.teceze || {};

    // Shared configuration
    const BASE_FIELDS = [
        "activity_type", "subject", "description", "activity_date",
        "follow_up_date", "is_followup", "is_follow_completed"
    ];

    const SKIP_FIELDS = [
        "Section Break", "Column Break", "Tab Break", "HTML", "Button",
        "Table", "Table MultiSelect", "Image", "Heading", "Fold",
        "Geolocation", "Signature"
    ];

    const states = new WeakMap();

    const esc = value => frappe.utils.escape_html(String(value ?? ""));
    const blank = value => value === null || value === undefined || value === "";

    const options_of = value => String(value || "")
        .split("\n").map(v => v.trim()).filter(Boolean);

    const format_date = value => value
        ? frappe.datetime.str_to_user(value) : "";

    function parse_date(value) {
        const date = value && new Date(String(value).replace(" ", "T"));
        return date && !isNaN(date.getTime()) ? date : null;
    }

    function past_date(value) {
        return !!value &&
            String(value).slice(0, 16) <
            frappe.datetime.now_datetime().slice(0, 16);
    }

    function get_state(frm, cfg) {
        if (!states.has(frm.doc)) {
            states.set(frm.doc, new Map());
        }

        const widgets = states.get(frm.doc);

        if (!widgets.has(cfg.html_field)) {
            widgets.set(cfg.html_field, {
                filter: "All",
                search: ""
            });
        }

        return widgets.get(cfg.html_field);
    }

    function get_config(frm, options) {
        const table = (frm.meta.fields || []).find(df =>
            df.fieldtype === "Table" &&
            df.options === options.child_doctype &&
            (!options.table_field || df.fieldname === options.table_field)
        );

        if (!table) return null;

        return {
            ...options,
            table: table.fieldname,
            doctype: table.options,
            fields: Object.fromEntries(
                BASE_FIELDS.map(key => [key, options.fields?.[key] || key])
            )
        };
    }

    // Normalize rows for display without modifying original data
    function get_rows(frm, cfg) {
        return (frm.doc[cfg.table] || []).map(row => ({
            name: row.name,
            source: row,
            ...Object.fromEntries(
                BASE_FIELDS.map(key => [key, row[cfg.fields[key]]])
            )
        }));
    }

    function get_types(cfg, rows = []) {
        const df = frappe.meta.get_docfield(
            cfg.doctype, cfg.fields.activity_type
        );

        return [...new Set([
            ...options_of(df?.options),
            ...rows.map(row => row.activity_type).filter(Boolean)
        ])];
    }

    function get_support_fields(cfg) {
        const base = new Set(Object.values(cfg.fields));

        return (frappe.get_meta(cfg.doctype)?.fields || []).filter(df =>
            !base.has(df.fieldname) &&
            !SKIP_FIELDS.includes(df.fieldtype) &&
            !df.hidden &&
            !df.read_only
        );
    }

    // Evaluate trusted DocType metadata conditions
    function condition(expression, doc, empty = true) {
        if (blank(expression)) return empty;
        if (typeof expression === "boolean") return expression;

        let code = String(expression).trim();

        if (!code) return empty;

        if (code.startsWith("eval:")) {
            code = code.slice(5);
        } else if (!/[=<>!&|()'"]|\bdoc\./.test(code)) {
            const value = doc[code];
            return Array.isArray(value) ? value.length > 0 : !!value;
        }

        try {
            return !!new Function("doc", `return (${code});`)(doc);
        } catch (error) {
            console.warn("Activity: invalid metadata condition", error);
            return false;
        }
    }

    // Activity colors and icons
    const KNOWN_COLORS = {
        Call: ["#FDEBDD", "#A5531D"],
        Message: ["#ECE8FA", "#4C3A9A"],
        Email: ["#DDF4F0", "#0F766E"],
        Meeting: ["#E2EEFC", "#1F5FA8"],
        Visit: ["#E6F4DF", "#3D7A22"],
        Proposal: ["#F6E6EF", "#9A2F69"]
    };

    const EXTRA_COLORS = [
        ["#FFF3CF", "#8A6A00"],
        ["#E3E8F0", "#41546B"],
        ["#FDE4E4", "#A12B2B"],
        ["#E0F2FE", "#075985"],
        ["#EDE9FE", "#5B21B6"],
        ["#ECFCCB", "#4D7C0F"]
    ];

    function type_colors(type) {
        if (Object.hasOwn(KNOWN_COLORS, type)) {
            return KNOWN_COLORS[type];
        }

        let hash = 0;

        for (const ch of String(type)) {
            hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
        }

        return EXTRA_COLORS[hash % EXTRA_COLORS.length];
    }

    const TYPE_ICONS = {
        Call: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
        Message: '<path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.2-4.6A8 8 0 1 1 21 12z"/>',
        Email: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 8l9 6 9-6"/>',
        Meeting: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
        Visit: '<path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
        Proposal: '<path d="M7 3h8l4 4v14H7z"/><path d="M15 3v4h4M10 12h6M10 16h6"/>'
    };

    const DEFAULT_TYPE_ICON = '<path d="M3 12h4l3-8 4 16 3-8h4"/>';

    const UI_ICONS = {
        Check: '<path d="M5 12l5 5 9-10"/>',
        Plus: '<path d="M12 5v14M5 12h14"/>',
        Alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
        Search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4-4"/>',
        Bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
        Clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
    };

    function svg(path, size) {
        return `<svg width="${size}" height="${size}"
            viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="1.8" stroke-linecap="round"
            stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
    }

    const ui_icon = (name, size = 16) =>
        svg(UI_ICONS[name] || UI_ICONS.Check, size);

    const type_icon = (type, size = 19) =>
        svg(Object.hasOwn(TYPE_ICONS, type)
            ? TYPE_ICONS[type] : DEFAULT_TYPE_ICON, size);

    // Dynamic support fields
    function chip_value(df, value) {
        if (df.fieldtype === "Check") return "";

        if (["Date", "Datetime"].includes(df.fieldtype)) {
            return esc(format_date(value));
        }

        if (["Attach", "Attach Image"].includes(df.fieldtype)) {
            const url = String(value);

            if (/^(\/(?![\/\\])|https?:\/\/)/i.test(url)) {
                return `<a href="${esc(url)}" target="_blank"
                    rel="noopener">${esc(__("View file"))}</a>`;
            }
        }

        return esc(value);
    }

    function chips(row, cfg) {
        const html = cfg.support_fields.filter(df => {
            const value = row.source[df.fieldname];

            return !blank(value) &&
                (df.fieldtype !== "Check" || Number(value)) &&
                condition(df.depends_on, row.source);

        }).map(df => `
            <span class="pla-chip">
                <b>${esc(__(df.label || df.fieldname))}</b>
                ${chip_value(df, row.source[df.fieldname])}
            </span>
        `).join("");

        return html ? `<div class="pla-chips">${html}</div>` : "";
    }

    // Date formatting
    function relative_time(value) {
        const date = parse_date(value);

        if (!date) return "";

        const diff = Math.floor((Date.now() - date.getTime()) / 1000);

        if (diff < 60) return "Just now";

        for (const [seconds, unit, limit] of [
            [60, "minute", 3600],
            [3600, "hour", 86400],
            [86400, "day", 604800]
        ]) {
            if (diff < limit) {
                const count = Math.floor(diff / seconds);

                return `${count} ${unit}${count === 1 ? "" : "s"} ago`;
            }
        }

        return format_date(value);
    }

    function activity_day(value) {
        const date = parse_date(value);

        if (!date) return "No Date";

        const now = new Date();

        const today = new Date(
            now.getFullYear(), now.getMonth(), now.getDate()
        );

        const target = new Date(
            date.getFullYear(), date.getMonth(), date.getDate()
        );

        const diff = Math.round((today - target) / 86400000);

        if (diff === 0) return "Today";
        if (diff === 1) return "Yesterday";
        if (diff === -1) return "Tomorrow";

        return date.toLocaleDateString(undefined, {
            day: "2-digit",
            month: "short",
            year: "numeric"
        });
    }

    const desc = key => (a, b) =>
        (parse_date(b[key]) || 0) - (parse_date(a[key]) || 0);

    const asc = key => (a, b) =>
        (parse_date(a[key]) || 0) - (parse_date(b[key]) || 0);

    // Main activity report
    function render(frm, options) {
        const field = frm.fields_dict[options.html_field];

        if (!field) return;

        const cfg = get_config(frm, options);

        if (!cfg) {
            field.$wrapper.html(`
                <div style="padding:40px;text-align:center;color:#888;">
                    ${esc(options.child_doctype)} table not found.
                </div>
            `);
            return;
        }

        const doc = frm.doc;

        return frappe.model.with_doctype(cfg.doctype, () => {
            if (frm.doc !== doc) return;

            const missing = Object.values(cfg.fields).filter(name =>
                !frappe.meta.get_docfield(cfg.doctype, name)
            );

            if (missing.length) {
                field.$wrapper.html(`
                    <div style="padding:20px;color:#888;">
                        Missing activity fields: ${esc(missing.join(", "))}
                    </div>
                `);
                return;
            }

            cfg.support_fields = get_support_fields(cfg);

            draw_report(frm, cfg);
        });
    }

    function draw_report(frm, cfg) {
        const wrapper = frm.fields_dict[cfg.html_field].$wrapper;

        const rows = get_rows(frm, cfg);
        const state = get_state(frm, cfg);
        const types = get_types(cfg, rows);

        if (state.filter !== "All" && !types.includes(state.filter)) {
            state.filter = "All";
        }

        const activities = rows
            .filter(row => Number(row.is_followup) !== 1)
            .sort(desc("activity_date"));

        const active = rows
            .filter(row =>
                Number(row.is_followup) === 1 &&
                Number(row.is_follow_completed) !== 1
            )
            .sort(asc("follow_up_date"));

        const completed = rows
            .filter(row =>
                Number(row.is_followup) === 1 &&
                Number(row.is_follow_completed) === 1
            )
            .sort(desc("follow_up_date"));

        const now = new Date();

        const overdue = active.filter(row =>
            parse_date(row.follow_up_date) &&
            parse_date(row.follow_up_date) < now
        );

        const upcoming = active.filter(row =>
            parse_date(row.follow_up_date) &&
            parse_date(row.follow_up_date) >= now
        );

        const total = active.length + completed.length;

        const progress = total
            ? Math.round(completed.length / total * 100)
            : 0;

        const last = activities[0];

        const status = frm.doc[cfg.status_field || "status"] || "New";

        const owner = frm.doc[cfg.owner_field || "owner"] ||
            frm.doc.owner || "";

        const filters = ["All", ...types].map(type => `
            <button type="button"
                class="activity-filter ${state.filter === type ? "active" : ""}"
                data-type="${esc(type)}">
                ${esc(__(type))}
            </button>
        `).join("");

        wrapper.html(`
            ${STYLE}

            <div class="premium-lead-activity">

                <div class="activity-header">
                    <div class="activity-title">
                        Activity
                        <span class="activity-count">${rows.length}</span>
                    </div>

                    <button type="button"
                        class="lead-log-activity lead-log-activity-btn">
                        ${ui_icon("Plus")} Log activity
                    </button>
                </div>

                ${overdue.length ? `
                    <div class="activity-alert">
                        <div class="activity-alert-left">
                            ${ui_icon("Alert", 18)}
                            <span>
                                <strong>${overdue.length}</strong>
                                ${overdue.length === 1
                                    ? "follow-up is overdue."
                                    : "follow-ups are overdue."}
                            </span>
                        </div>

                        <button type="button" class="activity-alert-action">
                            Review follow-ups
                        </button>
                    </div>
                ` : ""}

                <div class="activity-summary">
                    <div class="summary-card">
                        <div class="summary-label">
                            ${esc(cfg.status_label || "Status")}
                        </div>
                        <span class="summary-pill">${esc(status)}</span>
                    </div>

                    <div class="summary-card">
                        <div class="summary-label">
                            ${esc(cfg.owner_label || "Owner")}
                        </div>
                        <div class="summary-value">${esc(owner)}</div>
                    </div>

                    <div class="summary-card">
                        <div class="summary-label">Last Activity</div>

                        <div class="summary-value">
                            ${esc(last?.activity_type || "No activity")}
                        </div>

                        ${last?.activity_date ? `
                            <div class="summary-sub">
                                ${esc(relative_time(last.activity_date))}
                            </div>
                        ` : ""}
                    </div>

                    <div class="summary-card">
                        <div class="summary-label">Next Follow-up</div>

                        <div class="summary-value">
                            ${upcoming.length
                                ? esc(format_date(upcoming[0].follow_up_date))
                                : "None"}
                        </div>
                    </div>

                    <div class="activity-completeness">
                        <div class="completeness-top">
                            <span class="completeness-label">
                                Follow-up Completion
                            </span>

                            <span class="completeness-value">
                                ${total
                                    ? `${completed.length} of ${total} done`
                                    : "No follow-ups yet"}
                            </span>
                        </div>

                        <div class="completeness-bar">
                            <div class="completeness-progress"
                                style="width:${progress}%">
                            </div>
                        </div>
                    </div>
                </div>

                <div class="activity-main">
                    <div class="activity-left">
                        <div class="activity-left-header">
                            ${filters}

                            <input type="text"
                                class="lead-activity-search activity-search"
                                placeholder="Search activity..."
                                aria-label="Search activity"
                                value="${esc(state.search)}">
                        </div>

                        <div class="lead-activity-list"></div>
                    </div>

                    <div class="activity-right">
                        <div class="followup-header">
                            <div class="followup-title">
                                <span>${ui_icon("Bell", 17)}</span>
                                Follow-ups
                                <span class="followup-count">${total}</span>
                            </div>

                            <button type="button"
                                class="add-followup followup-add"
                                aria-label="Add follow-up">
                                ${ui_icon("Plus", 18)}
                            </button>
                        </div>

                        <div class="lead-followups-list">
                            ${followup_cards(active, completed, cfg)}
                        </div>
                    </div>
                </div>
            </div>
        `);

        // Delegated events
        wrapper.off(".pla")

            .on("click.pla", ".lead-log-activity", () => {
                open_dialog(frm, cfg, false);
            })

            .on("click.pla", ".add-followup", () => {
                open_dialog(frm, cfg, true);
            })

            .on("click.pla", ".activity-filter", function () {
                wrapper.find(".activity-filter").removeClass("active");

                $(this).addClass("active");

                state.filter = $(this).attr("data-type");

                render_list(frm, cfg);
            })

            .on("input.pla", ".lead-activity-search", function () {
                state.search = $(this).val();

                render_list(frm, cfg);
            })

            .on("click.pla", ".activity-alert-action", () => {
                const panel = wrapper.find(".activity-right");

                panel.css("box-shadow", "0 0 0 3px rgba(20,184,166,.28)");

                setTimeout(() => panel.css("box-shadow", ""), 700);
            })

            .on("click.pla", ".followup-done-btn", async function () {
                const doc = frm.doc;

                const row = (doc[cfg.table] || []).find(row =>
                    row.name === $(this).attr("data-row-name")
                );

                if (!row || Number(row[cfg.fields.is_follow_completed]) === 1) {
                    return;
                }

                await frappe.model.set_value(
                    row.doctype,
                    row.name,
                    cfg.fields.is_follow_completed,
                    1
                );

                if (frm.doc !== doc) return;

                frm.dirty();

                draw_report(frm, cfg);

                frappe.show_alert({
                    message: __("Follow-up completed. Save the document to keep it."),
                    indicator: "green"
                });
            });

        render_list(frm, cfg);
    }

    // Follow-up cards
    function followup_cards(active, completed, cfg) {
        function card(row, done) {
            const [bg, fg] = type_colors(row.activity_type);

            const due = parse_date(row.follow_up_date);

            return `
                <div class="followup-card ${done ? "completed" : ""}"
                    data-row-name="${esc(row.name)}">

                    <div class="followup-card-header">
                        <div class="followup-type"
                            style="--ic-bg:${bg};--ic-fg:${fg};">
                            ${esc(row.activity_type || "Follow-up")}
                        </div>

                        ${done ? `
                            <span class="completed-badge">
                                ${ui_icon("Check", 14)} Completed
                            </span>
                        ` : `
                            <button type="button"
                                class="followup-done-btn"
                                data-row-name="${esc(row.name)}">
                                ${ui_icon("Check", 14)} Done
                            </button>
                        `}
                    </div>

                    ${row.subject ? `
                        <div class="followup-subject">${esc(row.subject)}</div>
                    ` : ""}

                    ${row.description ? `
                        <div class="followup-description">
                            ${esc(row.description)}
                        </div>
                    ` : ""}

                    ${chips(row, cfg)}

                    <div class="followup-date">
                        ${ui_icon("Clock", 14)}
                        ${esc(format_date(row.follow_up_date) || "-")}
                    </div>

                    ${!done && due && due < new Date()
                        ? '<div class="followup-overdue">Overdue</div>'
                        : ""}
                </div>
            `;
        }

        if (!active.length && !completed.length) {
            return `
                <div class="empty-followups">
                    <div class="empty-followup-icon">
                        ${ui_icon("Check", 24)}
                    </div>

                    <div class="empty-followup-title">No follow-ups</div>

                    <div class="empty-followup-text">
                        Add a follow-up using the + button.
                    </div>
                </div>
            `;
        }

        return (active.length ? `
            <div class="followup-section-title">
                Active Follow-ups
                <span>${active.length}</span>
            </div>

            ${active.map(row => card(row, false)).join("")}
        ` : "") + (completed.length ? `
            <div class="followup-section-title completed-title">
                Completed
                <span>${completed.length}</span>
            </div>

            ${completed.map(row => card(row, true)).join("")}
        ` : "");
    }

    // Activity timeline and search
    function render_list(frm, cfg) {
        const state = get_state(frm, cfg);

        const container = frm.fields_dict[cfg.html_field]
            .$wrapper.find(".lead-activity-list");

        let rows = get_rows(frm, cfg)
            .filter(row => Number(row.is_followup) !== 1);

        if (state.filter !== "All") {
            rows = rows.filter(row => row.activity_type === state.filter);
        }

        if (state.search) {
            const keyword = String(state.search).toLowerCase();

            rows = rows.filter(row =>
                [
                    row.activity_type,
                    row.subject,
                    row.description,
                    ...cfg.support_fields.map(df => row.source[df.fieldname])
                ].some(value =>
                    String(value ?? "").toLowerCase().includes(keyword)
                )
            );
        }

        rows.sort(desc("activity_date"));

        if (!rows.length) {
            container.html(`
                <div class="empty-activity">
                    <div class="empty-icon">${ui_icon("Search", 24)}</div>
                    <div class="empty-title">No activities found</div>
                    <div class="empty-text">
                        Log an activity to get started.
                    </div>
                </div>
            `);

            return;
        }

        let current_day = "";

        container.html(rows.map(row => {
            const day = activity_day(row.activity_date);

            const heading = day !== current_day ? `
                <div class="activity-date-group">
                    <div class="activity-date-label">${esc(day)}</div>
                </div>
            ` : "";

            current_day = day;

            const [bg, fg] = type_colors(row.activity_type);

            return `
                ${heading}

                <div class="lead-activity-item">
                    <div class="lead-activity-icon"
                        style="--ic-bg:${bg};--ic-fg:${fg};">
                        ${type_icon(row.activity_type, 19)}
                    </div>

                    <div class="lead-activity-content">
                        <div class="lead-activity-top">
                            <span class="lead-activity-type">
                                ${esc(row.activity_type)}
                            </span>

                            <span class="lead-activity-time">
                                ${esc(format_date(row.activity_date))}
                            </span>
                        </div>

                        ${row.subject ? `
                            <div class="lead-activity-subject">
                                ${esc(row.subject)}
                            </div>
                        ` : ""}

                        ${row.description ? `
                            <div class="lead-activity-description">
                                ${esc(row.description)}
                            </div>
                        ` : ""}

                        ${chips(row, cfg)}
                    </div>
                </div>
            `;
        }).join(""));
    }

    // Activity and follow-up dialog
    function open_dialog(frm, cfg, followup) {
        const doc = frm.doc;
        const f = cfg.fields;
        const types = get_types(cfg);

        const subjects = options_of(
            frappe.meta.get_docfield(cfg.doctype, f.subject)?.options
        );

        const support = followup ? [] : cfg.support_fields;

        const state = get_state(frm, cfg);

        if (!types.length) {
            frappe.msgprint(
                __("Add options to the Activity Type field of {0} first.", [
                    cfg.doctype
                ])
            );
            return;
        }

        let dialog;

        const shown = {};

        const sync_fields = () => {
            if (!dialog) return;

            const values = dialog.get_values(true) || {};

            support.forEach(df => {
                const visible = condition(df.depends_on, values);

                const required = visible && (
                    !!df.reqd ||
                    condition(df.mandatory_depends_on, values, false)
                );

                const key = `${visible}|${required}`;

                if (shown[df.fieldname] === key) return;

                shown[df.fieldname] = key;

                dialog.set_df_property(
                    df.fieldname, "hidden", visible ? 0 : 1
                );

                dialog.set_df_property(
                    df.fieldname, "reqd", required ? 1 : 0
                );
            });
        };

        const title = followup
            ? __("Create Follow-up")
            : __("Log Activity");

        dialog = new frappe.ui.Dialog({
            title,
            primary_action_label: title,

            fields: [
                {
                    label: __("Activity Type"),
                    fieldname: f.activity_type,
                    fieldtype: "Select",
                    options: ["", ...types].join("\n"),
                    default: types.includes(state.filter) ? state.filter : "",
                    reqd: 1,
                    onchange: sync_fields
                },
                {
                    label: __("Subject"),
                    fieldname: f.subject,
                    fieldtype: subjects.length ? "Select" : "Data",
                    options: subjects.join("\n"),
                    onchange: sync_fields
                },
                {
                    label: __("Description"),
                    fieldname: f.description,
                    fieldtype: "Data",
                    onchange: sync_fields
                },

                ...support.map(df => ({
                    label: __(df.label || df.fieldname),
                    fieldname: df.fieldname,
                    fieldtype: df.fieldtype,
                    options: df.options,
                    default: df.default,
                    description: df.description,
                    precision: df.precision,
                    hidden: 1,
                    reqd: 0,
                    onchange: sync_fields
                })),

                {
                    fieldtype: "Section Break"
                },
                {
                    label: __("Activity Date"),
                    fieldname: f.activity_date,
                    fieldtype: "Datetime",
                    default: frappe.datetime.now_datetime(),
                    onchange: sync_fields
                },
                {
                    fieldtype: "Column Break"
                },
                {
                    label: __("Follow Up Date"),
                    fieldname: f.follow_up_date,
                    fieldtype: "Datetime",
                    hidden: followup ? 0 : 1,
                    reqd: followup ? 1 : 0,
                    default: followup ? frappe.datetime.now_datetime() : "",

                    onchange() {
                        if (followup && past_date(this.get_value())) {
                            frappe.msgprint(
                                __("Follow-up date cannot be in the past.")
                            );

                            this.set_value(frappe.datetime.now_datetime());
                        }
                    }
                }
            ],

            primary_action(values) {

                if (frm.doc !== doc) {
                    dialog.hide();
                    return;
                }

                if (followup && !values[f.follow_up_date]) {
                    frappe.msgprint(__("Please select a Follow Up Date."));
                    return;
                }

                if (followup && past_date(values[f.follow_up_date])) {
                    frappe.msgprint(__("Follow-up date cannot be in the past."));
                    return;
                }

                const row = frm.add_child(cfg.table);

                for (const key of [
                    "activity_type", "subject", "description", "activity_date"
                ]) {
                    row[f[key]] = values[f[key]];
                }

                row[f.follow_up_date] = followup
                    ? values[f.follow_up_date]
                    : null;

                support.forEach(df => {
                    if (
                        condition(df.depends_on, values) &&
                        !blank(values[df.fieldname])
                    ) {
                        row[df.fieldname] = values[df.fieldname];
                    }
                });

                row[f.is_followup] = followup ? 1 : 0;

                frm.refresh_field(cfg.table);

                frm.dirty();

                dialog.hide();

                draw_report(frm, cfg);
            }
        });

        dialog.show();

        sync_fields();
    }

    // Scoped activity CSS
    const STYLE = `
    <style>

        .premium-lead-activity {
            --pla-ink:#0B1F2A;
            --pla-mute:#5C6F7A;
            --pla-soft:#8593A0;
            --pla-line:#E8E4DA;
            --pla-line-soft:#F0EDE4;
            --pla-surface:#FFFFFF;
            --pla-tint:#FBFAF6;
            --pla-teal:#0F766E;
            --pla-grad:linear-gradient(135deg,#14B8A6 0%,#0F766E 45%,#2A3D8F 100%);
            --pla-shadow:0 1px 2px rgba(11,31,42,.04),0 12px 32px rgba(11,31,42,.06);
            width:100%; box-sizing:border-box; padding:8px 2px 32px;
            font-family:Inter,-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",sans-serif;
            color:var(--pla-ink); letter-spacing:-.01em;
        }

        .premium-lead-activity *,
        .premium-lead-activity *::before,
        .premium-lead-activity *::after {box-sizing:border-box;}

        .premium-lead-activity button {font-family:inherit;}

        /* Header */
        .premium-lead-activity .activity-header {
            display:flex; align-items:center; justify-content:space-between;
            margin-bottom:22px;
        }
        .premium-lead-activity .activity-title {
            display:flex; align-items:center; gap:12px;
            font-family:Fraunces,Georgia,"Times New Roman",serif;
            font-size:30px; font-weight:600; letter-spacing:-.02em;
            color:var(--pla-ink);
        }
        .premium-lead-activity .activity-count {
            display:inline-flex; align-items:center; justify-content:center;
            min-width:28px; height:28px; padding:0 9px;
            border:1px solid var(--pla-line); border-radius:999px;
            background:var(--pla-surface); color:var(--pla-ink);
            font-family:Inter,sans-serif; font-size:12px; font-weight:700;
        }
        .premium-lead-activity .lead-log-activity-btn {
            display:inline-flex; align-items:center; justify-content:center;
            gap:8px; height:44px; padding:0 22px; border:0;
            border-radius:12px; background:var(--pla-grad); color:#fff;
            font-size:13px; font-weight:650; cursor:pointer; white-space:nowrap;
            box-shadow:0 10px 24px rgba(15,118,110,.30);
            transition:transform .18s ease,box-shadow .18s ease,filter .18s ease;
        }
        .premium-lead-activity .lead-log-activity-btn:hover {
            transform:translateY(-1px); filter:brightness(.92);
            box-shadow:0 14px 30px rgba(15,118,110,.38);
        }
        .premium-lead-activity .lead-log-activity-btn:active {
            transform:translateY(0);
        }

        /* Overdue alert */
        .premium-lead-activity .activity-alert {
            display:flex; align-items:center; justify-content:space-between;
            gap:12px; min-height:54px; margin-bottom:18px; padding:0 18px;
            border:1px solid #F1D5C7; border-radius:14px;
            background:linear-gradient(100deg,#FFF7F2 0%,#FFFBF8 100%);
        }
        .premium-lead-activity .activity-alert-left {
            display:flex; align-items:center; gap:10px;
            color:#9A4F36; font-size:13px; font-weight:550;
        }
        .premium-lead-activity .activity-alert-left strong {
            color:#7A3622; font-weight:750;
        }
        .premium-lead-activity .activity-alert-action {
            height:34px; padding:0 14px; border:1px solid #E9C4B5;
            border-radius:9px; background:#fff; color:#8A4631;
            font-size:12px; font-weight:650; cursor:pointer;
            transition:background .18s ease,border-color .18s ease;
        }
        .premium-lead-activity .activity-alert-action:hover {
            background:#FFF1EA; border-color:#D9A894;
        }

        /* Summary cards */
        .premium-lead-activity .activity-summary {
            display:grid; grid-template-columns:repeat(4,minmax(0,1fr));
            margin-bottom:20px; overflow:hidden;
            border:1px solid var(--pla-line); border-radius:18px;
            background:var(--pla-surface); box-shadow:var(--pla-shadow);
        }
        .premium-lead-activity .summary-card {
            position:relative; min-height:100px; padding:20px 22px 18px 24px;
            border-right:1px solid var(--pla-line-soft);
            background:var(--pla-surface);
        }
        .premium-lead-activity .summary-card:nth-child(4) {border-right:0;}
        .premium-lead-activity .summary-card::before {
            content:""; position:absolute; left:0; top:16px; bottom:16px;
            width:3px; border-radius:0 3px 3px 0;
        }
        .premium-lead-activity .summary-card:nth-child(1)::before {
            background:linear-gradient(180deg,#7C6CF2,#4FA9FF);
        }
        .premium-lead-activity .summary-card:nth-child(2)::before {
            background:linear-gradient(180deg,#14B8A6,#5CDB9E);
        }
        .premium-lead-activity .summary-card:nth-child(3)::before {
            background:linear-gradient(180deg,#FF9B72,#FFCA74);
        }
        .premium-lead-activity .summary-card:nth-child(4)::before {
            background:linear-gradient(180deg,#4FA9FF,#806DF0);
        }
        .premium-lead-activity .summary-label {
            margin-bottom:12px; color:var(--pla-mute); font-size:11px;
            font-weight:700; text-transform:uppercase; letter-spacing:.12em;
        }
        .premium-lead-activity .summary-value {
            color:var(--pla-ink); font-size:15px; font-weight:650;
            letter-spacing:-.015em; word-break:break-word;
        }
        .premium-lead-activity .summary-sub {
            margin-top:4px; color:var(--pla-soft); font-size:12px;
        }
        .premium-lead-activity .summary-pill {
            display:inline-flex; align-items:center; gap:7px;
            min-height:28px; max-width:100%; padding:0 12px;
            border:1px solid #DDD8F7; border-radius:999px;
            background:#ECE8FA; color:#4C3A9A;
            font-size:12px; font-weight:700; overflow-wrap:anywhere;
        }
        .premium-lead-activity .summary-pill::before {
            content:""; width:6px; height:6px; border-radius:50%;
            background:#6D5BD0;
        }

        /* Follow-up progress */
        .premium-lead-activity .activity-completeness {
            grid-column:1 / -1; padding:14px 24px 18px;
            border-top:1px solid var(--pla-line-soft);
            background:var(--pla-tint);
        }
        .premium-lead-activity .completeness-top {
            display:flex; align-items:center; justify-content:space-between;
            margin-bottom:10px;
        }
        .premium-lead-activity .completeness-label {
            color:var(--pla-mute); font-size:11px; font-weight:700;
            text-transform:uppercase; letter-spacing:.12em;
        }
        .premium-lead-activity .completeness-value {
            color:var(--pla-mute); font-size:12px; font-weight:600;
        }
        .premium-lead-activity .completeness-bar {
            height:6px; overflow:hidden; border-radius:999px; background:#E8E4DA;
        }
        .premium-lead-activity .completeness-progress {
            height:100%; border-radius:999px;
            background:linear-gradient(90deg,#6D5BD0 0%,#4E9CFF 52%,#14B8A6 100%);
            transition:width .5s ease;
        }

        /* Main layout */
        .premium-lead-activity .activity-main {
            display:grid; grid-template-columns:minmax(0,1fr) 340px;
            gap:20px; height:640px; min-height:520px; align-items:stretch;
        }
        .premium-lead-activity .activity-left,
        .premium-lead-activity .activity-right {
            min-width:0; min-height:0; display:flex; flex-direction:column;
            overflow:hidden; border:1px solid var(--pla-line);
            border-radius:18px; background:var(--pla-surface);
            box-shadow:var(--pla-shadow);
        }
        .premium-lead-activity .activity-left-header {
            flex:0 0 auto; display:flex; align-items:center; gap:6px;
            flex-wrap:wrap; padding:14px 16px;
            border-bottom:1px solid var(--pla-line-soft);
            background:var(--pla-surface); position:relative; z-index:20;
        }
        .premium-lead-activity .activity-filter {
            height:34px; padding:0 14px; border:0; border-radius:999px;
            background:transparent; color:#4A5D68;
            font-size:12px; font-weight:600; cursor:pointer;
            transition:background .18s ease,color .18s ease;
        }
        .premium-lead-activity .activity-filter:hover {
            background:#F1EEE5; color:var(--pla-ink);
        }
        .premium-lead-activity .activity-filter.active {
            background:var(--pla-ink); color:#fff;
            box-shadow:0 6px 14px rgba(11,31,42,.22);
        }
        .premium-lead-activity .activity-search {
            margin-left:auto; width:200px; height:38px; padding:0 14px;
            border:1px solid var(--pla-line); border-radius:11px;
            outline:none; background:var(--pla-tint); color:var(--pla-ink);
            font-family:inherit; font-size:12px;
            transition:border-color .18s ease,box-shadow .18s ease,background .18s ease;
        }
        .premium-lead-activity .activity-search::placeholder {color:#8E9AA4;}
        .premium-lead-activity .activity-search:focus {
            border-color:#14B8A6; background:#fff;
            box-shadow:0 0 0 3px rgba(20,184,166,.14);
        }

        /* Scrollable areas */
        .premium-lead-activity .lead-activity-list,
        .premium-lead-activity .lead-followups-list {
            flex:1 1 auto; min-height:0; overflow-y:auto; overflow-x:hidden;
            overscroll-behavior:contain; scrollbar-width:thin;
            scrollbar-color:#D6D1C3 transparent;
        }
        .premium-lead-activity .lead-activity-list {padding:0 22px 26px;}
        .premium-lead-activity .lead-followups-list {padding:0 0 22px;}
        .premium-lead-activity .lead-activity-list::-webkit-scrollbar,
        .premium-lead-activity .lead-followups-list::-webkit-scrollbar {width:6px;}
        .premium-lead-activity .lead-activity-list::-webkit-scrollbar-thumb,
        .premium-lead-activity .lead-followups-list::-webkit-scrollbar-thumb {
            background:#D6D1C3; border-radius:999px;
        }

        /* Timeline */
        .premium-lead-activity .activity-date-label {
            display:flex; align-items:center; height:46px;
            border-bottom:1px solid var(--pla-line-soft);
            color:var(--pla-mute); font-size:11px; font-weight:700;
            text-transform:uppercase; letter-spacing:.12em;
        }
        .premium-lead-activity .lead-activity-item {
            position:relative; display:flex; gap:16px; padding:18px 0 6px;
        }
        .premium-lead-activity .lead-activity-item:not(:last-child)::after {
            content:""; position:absolute; left:20px; top:62px; bottom:-12px;
            width:2px; background:var(--pla-line-soft);
        }
        .premium-lead-activity .lead-activity-icon {
            position:relative; z-index:2; display:flex; align-items:center;
            justify-content:center; width:42px; height:42px; min-width:42px;
            border-radius:13px; background:var(--ic-bg,#DDF4F0);
            color:var(--ic-fg,var(--pla-teal));
        }
        .premium-lead-activity .lead-activity-content {
            flex:1; min-width:0; margin-bottom:14px; padding:14px 18px;
            border:1px solid var(--pla-line-soft); border-radius:14px;
            background:var(--pla-tint); overflow-wrap:anywhere;
        }
        .premium-lead-activity .lead-activity-top {
            display:flex; align-items:baseline; justify-content:space-between; gap:8px;
        }
        .premium-lead-activity .lead-activity-type {
            color:var(--pla-ink); font-size:14px; font-weight:700;
        }
        .premium-lead-activity .lead-activity-time {
            color:var(--pla-mute); font-size:12px; font-weight:500;
        }
        .premium-lead-activity .lead-activity-subject {
            margin-top:6px; font-family:Fraunces,Georgia,serif;
            font-size:18px; font-weight:600; letter-spacing:-.01em;
            color:var(--pla-ink);
        }
        .premium-lead-activity .lead-activity-description {
            max-width:720px; margin-top:6px; color:var(--pla-mute);
            font-size:13px; line-height:1.6; white-space:pre-wrap;
        }

        /* Support chips */
        .premium-lead-activity .pla-chips {
            display:flex; flex-wrap:wrap; gap:6px; margin-top:10px;
        }
        .premium-lead-activity .pla-chip {
            display:inline-flex; align-items:baseline; gap:6px; max-width:100%;
            padding:4px 9px; border:1px solid var(--pla-line);
            border-radius:8px; background:var(--pla-surface);
            color:var(--pla-mute); font-size:11.5px; line-height:1.4;
            overflow-wrap:anywhere;
        }
        .premium-lead-activity .pla-chip b {
            color:var(--pla-ink); font-weight:650;
        }
        .premium-lead-activity .pla-chip a {
            color:var(--pla-teal); font-weight:650; text-decoration:none;
        }
        .premium-lead-activity .pla-chip a:hover {text-decoration:underline;}

        /* Follow-up panel */
        .premium-lead-activity .followup-header {
            flex:0 0 auto; display:flex; align-items:center;
            justify-content:space-between; height:66px; min-height:66px;
            padding:0 18px; border-bottom:1px solid var(--pla-line-soft);
            background:var(--pla-surface); position:relative; z-index:20;
        }
        .premium-lead-activity .followup-title {
            display:flex; align-items:center; gap:10px;
            font-size:16px; font-weight:700;
        }
        .premium-lead-activity .followup-title > span:first-child {
            display:inline-flex; align-items:center; justify-content:center;
            width:32px; height:32px; border-radius:10px;
            background:#DDF4F0; color:var(--pla-teal);
        }
        .premium-lead-activity .followup-count {
            display:inline-flex; align-items:center; justify-content:center;
            min-width:22px; height:22px; padding:0 7px; border-radius:999px;
            background:#F1EEE5; color:var(--pla-mute);
            font-size:11px; font-weight:700;
        }
        .premium-lead-activity .followup-add {
            width:38px; height:38px; display:flex; align-items:center;
            justify-content:center; padding:0; border:0; border-radius:11px;
            background:var(--pla-ink); color:#fff; cursor:pointer;
            box-shadow:0 8px 18px rgba(11,31,42,.25);
            transition:transform .18s ease,background .18s ease;
        }
        .premium-lead-activity .followup-add:hover {
            transform:translateY(-1px); background:var(--pla-teal);
        }
        .premium-lead-activity .followup-section-title {
            display:flex; align-items:center; justify-content:space-between;
            padding:18px 18px 10px; color:var(--pla-mute);
            font-size:11px; font-weight:800;
            text-transform:uppercase; letter-spacing:.12em;
        }
        .premium-lead-activity .followup-section-title span {
            display:inline-flex; align-items:center; justify-content:center;
            min-width:22px; height:22px; padding:0 6px; border-radius:999px;
            background:#F1EEE5; color:var(--pla-mute); font-size:11px;
        }
        .premium-lead-activity .followup-card {
            position:relative; margin:0 14px 12px; padding:16px 16px 14px;
            border:1px solid var(--pla-line); border-left:4px solid #E1A84B;
            border-radius:14px; background:var(--pla-surface);
            box-shadow:0 2px 8px rgba(11,31,42,.04);
            transition:transform .18s ease,box-shadow .18s ease;
            overflow-wrap:anywhere;
        }
        .premium-lead-activity .followup-card:hover {
            transform:translateY(-1px); box-shadow:0 10px 24px rgba(11,31,42,.09);
        }
        .premium-lead-activity .followup-card.completed {
            border-left-color:#2FA57A; background:#F7FCFA;
        }
        .premium-lead-activity .followup-card-header {
            display:flex; align-items:center; justify-content:space-between; gap:10px;
        }
        .premium-lead-activity .followup-type {
            display:inline-flex; align-items:center; height:24px; padding:0 10px;
            border-radius:7px; background:var(--ic-bg,#F1EEE5);
            color:var(--ic-fg,#4A5D68); font-size:10px; font-weight:800;
            text-transform:uppercase; letter-spacing:.08em;
        }
        .premium-lead-activity .followup-subject {
            margin-top:12px; font-size:14px; font-weight:700;
            line-height:1.4; color:var(--pla-ink);
        }
        .premium-lead-activity .followup-description {
            margin-top:5px; color:var(--pla-mute); font-size:12px; line-height:1.6;
        }
        .premium-lead-activity .followup-date {
            display:flex; align-items:center; gap:6px; margin-top:12px;
            color:var(--pla-mute); font-size:12px; font-weight:600;
        }
        .premium-lead-activity .followup-overdue {
            display:inline-flex; align-items:center; margin-top:10px;
            padding:4px 10px; border:1px solid #F1D5C7; border-radius:7px;
            background:#FFF4EE; color:#9A4F36; font-size:11px; font-weight:750;
        }
        .premium-lead-activity .followup-done-btn {
            appearance:none; -webkit-appearance:none; display:inline-flex;
            align-items:center; justify-content:center; gap:6px;
            height:32px; min-width:76px; padding:0 12px;
            border:1px solid #BDE2D0; border-radius:9px;
            background:#EAF8F1; color:#1C7A52; font-family:inherit;
            font-size:12px; font-weight:700; cursor:pointer;
            transition:transform .18s ease,background .18s ease,color .18s ease,border-color .18s ease;
        }
        .premium-lead-activity .followup-done-btn:hover {
            transform:translateY(-1px); background:#1C7A52;
            border-color:#1C7A52; color:#fff;
        }
        .premium-lead-activity .followup-done-btn:active {transform:translateY(0);}
        .premium-lead-activity .completed-badge {
            display:inline-flex; align-items:center; gap:6px;
            height:30px; padding:0 11px; border:1px solid #BFE4D0;
            border-radius:9px; background:#E7F8EF; color:#1C7A52;
            font-size:12px; font-weight:700; white-space:nowrap;
        }

        /* Empty states */
        .premium-lead-activity .empty-activity,
        .premium-lead-activity .empty-followups {text-align:center;}
        .premium-lead-activity .empty-activity {padding:80px 20px;}
        .premium-lead-activity .empty-followups {padding:64px 18px;}
        .premium-lead-activity .empty-icon,
        .premium-lead-activity .empty-followup-icon {
            margin:0 auto 16px; display:flex; align-items:center;
            justify-content:center; width:56px; height:56px;
            border-radius:18px; background:#DDF4F0; color:var(--pla-teal);
        }
        .premium-lead-activity .empty-title,
        .premium-lead-activity .empty-followup-title {
            color:var(--pla-ink); font-size:14px; font-weight:700;
        }
        .premium-lead-activity .empty-text,
        .premium-lead-activity .empty-followup-text {
            max-width:280px; margin:6px auto 0; color:var(--pla-mute);
            font-size:12px; line-height:1.6;
        }

        .premium-lead-activity .activity-filter:focus-visible,
        .premium-lead-activity .lead-log-activity-btn:focus-visible,
        .premium-lead-activity .activity-alert-action:focus-visible,
        .premium-lead-activity .followup-add:focus-visible,
        .premium-lead-activity .followup-done-btn:focus-visible {
            outline:none; box-shadow:0 0 0 3px rgba(20,184,166,.28);
        }

        /* Responsive layout */
        @media (max-width:1150px) {
            .premium-lead-activity .activity-main {
                grid-template-columns:minmax(0,1fr) 300px;
            }
            .premium-lead-activity .activity-search {width:160px;}
        }

        @media (max-width:950px) {
            .premium-lead-activity .activity-main {
                grid-template-columns:1fr; height:auto; min-height:0;
            }
            .premium-lead-activity .activity-left {height:560px;}
            .premium-lead-activity .activity-right {height:480px;}
        }

        @media (max-width:700px) {
            .premium-lead-activity .activity-summary {
                grid-template-columns:1fr 1fr;
            }
            .premium-lead-activity .summary-card:nth-child(2) {border-right:0;}
            .premium-lead-activity .summary-card:nth-child(1),
            .premium-lead-activity .summary-card:nth-child(2) {
                border-bottom:1px solid var(--pla-line-soft);
            }
            .premium-lead-activity .activity-search {
                width:100%; margin-left:0; order:10;
            }
            .premium-lead-activity .activity-title {font-size:24px;}
        }

        @media (max-width:480px) {
            .premium-lead-activity .activity-header {
                flex-direction:column; align-items:stretch; gap:14px;
            }
            .premium-lead-activity .lead-log-activity-btn {width:100%;}
            .premium-lead-activity .activity-summary {grid-template-columns:1fr;}
            .premium-lead-activity .summary-card {
                border-right:0 !important;
                border-bottom:1px solid var(--pla-line-soft);
            }
            .premium-lead-activity .activity-left {height:500px;}
            .premium-lead-activity .activity-right {height:450px;}
        }

        @media (prefers-reduced-motion:reduce) {
            .premium-lead-activity * {transition:none !important;}
        }

    </style>`;

    window.teceze.activity = { render };

})();