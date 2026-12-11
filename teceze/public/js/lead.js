/* ============================================================
   LEAD  +  PREMIUM LEAD ACTIVITY  (dynamic version)
   ------------------------------------------------------------
   PARENT DOCTYPE : Lead            HTML FIELD : custom_report
   CHILD DOCTYPE  : Lead Activity   (found automatically from the
                                     Table field that points to it)

   WHAT IS DYNAMIC NOW (nothing hard-coded about activity types)
   1. Activity types   -> options of the "activity_type" field in the
                          Lead Activity DocType (filters, dropdown, icons).
   2. Subject list     -> options of the "subject" field.
   3. Type specific    -> every other field of Lead Activity is a
      fields              "support field". It is shown in the dialog only
                          when its Depends On condition is true.
   4. Timeline cards   -> show the filled support fields as small chips.

   ADD A NEW TYPE IN FUTURE
   - Add it to "activity_type" options in Lead Activity.
   - Add its support fields with Depends On:
         eval:doc.activity_type == 'Webinar'
   - Reload the page. Nothing in this file has to change.

   DONE BUTTON only sets is_follow_completed = 1
   (no is_followup change, no save, no submit). The form becomes
   "Not Saved" so the user saves when ready.

   SIDEBAR SAFE: every CSS rule is scoped under .premium-lead-activity
============================================================ */

(function () {
    "use strict";

    /* ========================================================
       CONFIG
    ======================================================== */

    const CHILD_DOCTYPE = "Lead Activity";
    const HTML_FIELD = "custom_report";

    // Fields the dialog / timeline handle themselves
    const BASE_FIELDS = ["activity_type", "subject", "description", "activity_date", "follow_up_date"];
    // Internal flags, never shown as support fields
    const FLAG_FIELDS = ["is_follow_completed", "is_followup"];
    // Field types that cannot be asked in a dialog
    const SKIP_FIELDTYPES = [
        "Section Break", "Column Break", "Tab Break", "HTML", "Button", "Table",
        "Table MultiSelect", "Image", "Heading", "Fold", "Geolocation", "Signature",
    ];

    const esc = v => frappe.utils.escape_html(String(v ?? ""));
    const is_blank = v => v === null || v === undefined || v === "";


    /* ========================================================
       LEAD FORM EVENTS
    ======================================================== */

    frappe.ui.form.on("Lead", {

        refresh(frm) {
            frm.wrapper.classList.add("lead-lightning");
            // set_lead_header_indicator(frm);


            render_score_cards(frm);
            render_lead_activity_report(frm);

            if (window.erpnext && erpnext.LeadController) {
                frm.cscript.make_opportunity = function () {
                    frappe.model.open_mapped_doc({
                        method: "erpnext.crm.doctype.lead.lead.make_opportunity",
                        frm: frm
                    });
                };
            }

            hide_unwanted_create_options(frm);
        },
       custom_lead_stage(frm) {
        // set_lead_header_indicator(frm);
    }, 
        after_save(frm) {
            render_lead_activity_report(frm);
        },

        country(frm) {
            if (!frm.doc.country) return;

            frappe.db.get_value("Country", frm.doc.country, "custom_phone_code").then((r) => {
                let code = r.message && r.message.custom_phone_code;
                if (!code) return;

                code = String(code).trim();
                if (!code.startsWith("+")) code = "+" + code;

                const number = (frm.doc.mobile_no || "").replace(/^\+\d+\s*/, "");
                frm.set_value("mobile_no", code + " " + number);
            });
        }
    });

function set_lead_header_indicator(frm) {
    const stage = frm.doc.custom_lead_stage;

    if (!stage) return;

    const stage_colors = {
        "New": "gray",
        "Prospect": "blue",
        "Assigned": "orange",
        "Contacted": "cyan",
        "MQL - Marketing Qualified": "purple",
        "SAL - Sales Acceptance": "blue",
        "SQL - Sales Qualified": "green",
        "Converted": "green",
        "Disqualified": "red",
        "Archived": "gray"
    };

    const color = stage_colors[stage] || "gray";

    frm.page.set_indicator(stage, color);
}

    function hide_unwanted_create_options(frm) {
        // Wait until ERPNext finishes creating its buttons
        setTimeout(() => {
            frm.page.remove_inner_button("Customer", "Create");
            frm.page.remove_inner_button("Prospect", "Create");
            frm.remove_custom_button("Add to Prospect", "Action");
        }, 100);
    }


    /* ========================================================
       SCORE CARDS  (unchanged)
    ======================================================== */

    function render_score_cards(frm) {

        const field = frm.fields_dict.custom_lead;
        if (!field) return;

        const scores = [
            { label: "FIT SCORE", value: 72, max: 100,
              icon: "target", color: "#087C58",
              bg: "#E2F4EC", track: "#E7EFEA" },

            { label: "INTENT SCORE", value: 65, max: 100,
              icon: "activity", color: "#3567C8",
              bg: "#E7EEFC", track: "#E8EDF5" },

            { label: "TOTAL LEAD SCORE", value: 137, max: 200,
              icon: "trophy", color: "#B8A0FF",
              bg: "#414A69", track: "#424B65",
              dark: true }
        ];

        const html = `
        <style>
            .premium-scores {
                display:grid;
                grid-template-columns:repeat(3,minmax(0,1fr));
                gap:12px;
                margin:8px 0;
            }
            .premium-card {
                height:88px;
                box-sizing:border-box;
                padding:10px 15px;
                border:1px solid #E1E7EE;
                border-radius:10px;
                background:#fff;
                box-shadow:0 2px 7px rgba(20,35,55,.035);
                transition:transform .25s,box-shadow .25s;
                overflow:hidden;
            }
            .premium-card:hover {
                transform:translateY(-3px);
                box-shadow:0 7px 20px rgba(20,35,55,.10);
            }
            .premium-card.dark {
                background:#222A43;
                border-color:#39435E;
            }
            .premium-head {
                display:flex;
                align-items:center;
                justify-content:space-between;
            }
            .premium-label {
                font-size:10px;
                font-weight:750;
                letter-spacing:.65px;
                color:#64748B;
            }
            .dark .premium-label {color:#D3D9EC;}
            .premium-icon {
                width:25px;
                height:25px;
                display:flex;
                align-items:center;
                justify-content:center;
                border-radius:7px;
                background:var(--icon-bg);
                color:var(--accent);
                font-size:15px;
            }
            .premium-value {
                display:flex;
                align-items:baseline;
                gap:4px;
                margin-top:3px;
                font-size:26px;
                font-weight:750;
                letter-spacing:-1px;
                line-height:1.1;
                color:#183C32;
            }
            .premium-value small {
                font-size:11px;
                font-weight:500;
                color:#89959F;
                letter-spacing:0;
            }
            .dark .premium-value {color:#fff;}
            .dark .premium-value small {color:#AAB4CE;}
            .premium-track {
                height:4px;
                border-radius:10px;
                margin-top:7px;
                background:var(--track);
                overflow:hidden;
            }
            .premium-fill {
                height:100%;
                width:0;
                border-radius:10px;
                background:var(--accent);
                transition:width 1.2s cubic-bezier(.2,.8,.2,1);
            }
            @media(max-width:650px) {
                .premium-scores {grid-template-columns:1fr;}
            }
        </style>

        <div class="premium-scores">
            ${scores.map(s => `
                <div class="premium-card ${s.dark ? 'dark' : ''}"
                     style="--accent:${s.color};
                            --icon-bg:${s.bg};
                            --track:${s.track};">
                    <div class="premium-head">
                        <span class="premium-label">${s.label}</span>
                        <span class="premium-icon">
                            ${s.icon === "target" ? "◎" :
                              s.icon === "activity" ? "⌁" : "★"}
                        </span>
                    </div>
                    <div class="premium-value">
                        <span class="premium-count"
                              data-value="${s.value}">0</span>
                        <small>/ ${s.max}</small>
                    </div>
                    <div class="premium-track">
                        <div class="premium-fill"
                             data-width="${s.value / s.max * 100}"></div>
                    </div>
                </div>
            `).join("")}
        </div>`;

        const wrapper = field.$wrapper;
        wrapper.html(html);

        const root = wrapper[0];

        root.querySelectorAll(".premium-count").forEach(el => {
            const target = Number(el.dataset.value);
            const start = performance.now();
            const duration = 1100;

            function count(now) {
                const p = Math.min((now - start) / duration, 1);
                el.textContent = Math.round(target * (1 - Math.pow(1 - p, 4)));
                if (p < 1) requestAnimationFrame(count);
            }
            requestAnimationFrame(count);
        });

        requestAnimationFrame(() => {
            root.querySelectorAll(".premium-fill").forEach(el => {
                el.style.width = el.dataset.width + "%";
            });
        });
    }


    /* ========================================================
       SMALL HELPERS
    ======================================================== */

    // "2026-12-08 18:03:35" -> Date (also safe on Safari)
    function parse_dt(value) {
        if (!value) return null;
        const d = new Date(String(value).replace(" ", "T"));
        return isNaN(d.getTime()) ? null : d;
    }

    // Same minute or later = not in the past (avoids false alarms from seconds)
    function is_past_minute(value) {
        return !!value && String(value).slice(0, 16) < frappe.datetime.now_datetime().slice(0, 16);
    }

    function split_options(text) {
        return String(text || "")
            .split("\n")
            .map(v => v.trim())
            .filter(Boolean);
    }

    function get_state(frm) {
        if (!frm.__pla_state) frm.__pla_state = { filter: "All", search: "" };
        return frm.__pla_state;
    }

    // Finds the Table field that points to Lead Activity
    function get_activity_config(frm) {
        const field = (frm.meta.fields || []).find(f =>
            f.fieldtype === "Table" && f.options === CHILD_DOCTYPE
        );
        return field ? { table: field.fieldname, doctype: field.options } : null;
    }

    /* Activity types come from the "activity_type" options.
       Types found in old rows but removed from the options are kept at
       the end so no existing data is ever hidden. */
    function get_activity_types(cfg, rows) {
        const df = frappe.meta.get_docfield(cfg.doctype, "activity_type");
        const types = split_options(df && df.options);

        (rows || []).forEach(row => {
            if (row.activity_type && !types.includes(row.activity_type)) types.push(row.activity_type);
        });
        return types;
    }

    // Support fields = every field that is not base / flag / layout / hidden
    function get_support_fields(cfg) {
        const meta = frappe.get_meta(cfg.doctype);
        return ((meta && meta.fields) || []).filter(df =>
            !BASE_FIELDS.includes(df.fieldname) &&
            !FLAG_FIELDS.includes(df.fieldname) &&
            !SKIP_FIELDTYPES.includes(df.fieldtype) &&
            !df.hidden &&
            !df.read_only
        );
    }

    /* Evaluates a Depends On value.
       Understands:  eval:doc.x == 'A'   |   doc.x == 'A'   |   fieldname
       (Your current fields have no "eval:" prefix, so both forms are handled.) */
    function eval_condition(expression, doc, when_empty = true) {
        if (expression === undefined || expression === null || expression === "") return when_empty;
        if (typeof expression === "boolean") return expression;

        let code = String(expression).trim();
        if (!code) return when_empty;

        if (code.startsWith("eval:")) {
            code = code.slice(5);
        } else if (!/[=<>!&|()'"]|\bdoc\./.test(code)) {
            const value = (doc || {})[code];
            return Array.isArray(value) ? value.length > 0 : !!value;
        }

        try {
            return !!new Function("doc", `return (${code});`)(doc || {});
        } catch (error) {
            console.warn("Lead Activity: invalid condition", expression, error);
            return when_empty;
        }
    }


    /* ========================================================
       COLORS + ICONS  (known types look the same as before,
       any NEW type gets a stable color automatically)
    ======================================================== */

    const KNOWN_COLORS = {
        Call: ["#FDEBDD", "#A5531D"],
        Message: ["#ECE8FA", "#4C3A9A"],
        Email: ["#DDF4F0", "#0F766E"],
        Meeting: ["#E2EEFC", "#1F5FA8"],
        Visit: ["#E6F4DF", "#3D7A22"],
        Proposal: ["#F6E6EF", "#9A2F69"],
    };

    const EXTRA_COLORS = [
        ["#FFF3CF", "#8A6A00"], ["#E3E8F0", "#41546B"], ["#FDE4E4", "#A12B2B"],
        ["#E0F2FE", "#075985"], ["#EDE9FE", "#5B21B6"], ["#ECFCCB", "#4D7C0F"],
    ];

    function type_colors(type) {
        if (KNOWN_COLORS[type]) return KNOWN_COLORS[type];

        let hash = 0;
        for (const ch of String(type)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
        return EXTRA_COLORS[hash % EXTRA_COLORS.length];
    }

    const TYPE_ICONS = {
        Call: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
        Message: '<path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.2-4.6A8 8 0 1 1 21 12z"/>',
        Email: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 8l9 6 9-6"/>',
        Meeting: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
        Visit: '<path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
        Proposal: '<path d="M7 3h8l4 4v14H7z"/><path d="M15 3v4h4M10 12h6M10 16h6"/>',
    };
    // Any type without its own icon gets this pulse line
    const DEFAULT_TYPE_ICON = '<path d="M3 12h4l3-8 4 16 3-8h4"/>';

    const UI_ICONS = {
        Check: '<path d="M5 12l5 5 9-10"/>',
        Plus: '<path d="M12 5v14M5 12h14"/>',
        Alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
        Search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4-4"/>',
        Bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
        Clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    };

    function svg(path, size) {
        return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
    }

    const ui_icon = (name, size = 16) => svg(UI_ICONS[name] || UI_ICONS.Check, size);
    const type_icon = (type, size = 19) => svg(TYPE_ICONS[type] || DEFAULT_TYPE_ICON, size);


    /* ========================================================
       SUPPORT FIELD CHIPS (shown on timeline + follow-up cards)
    ======================================================== */

    function format_chip_value(df, value) {
        switch (df.fieldtype) {
            case "Check":
                return "";
            case "Date":
            case "Datetime":
                return esc(frappe.datetime.str_to_user(value));
            case "Attach":
            case "Attach Image": {
                const url = String(value);
                return /^(\/|https?:\/\/)/.test(url)
                    ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(__("View file"))}</a>`
                    : esc(url);
            }
            default:
                return esc(value);
        }
    }

    function support_chips(row, cfg) {
        const chips = get_support_fields(cfg)
            .filter(df => {
                const value = row[df.fieldname];
                if (is_blank(value)) return false;
                if (df.fieldtype === "Check" && !Number(value)) return false;
                return eval_condition(df.depends_on, row);
            })
            .map(df => `
                <span class="pla-chip">
                    <b>${esc(__(df.label || df.fieldname))}</b>
                    ${format_chip_value(df, row[df.fieldname])}
                </span>`)
            .join("");

        return chips ? `<div class="pla-chips">${chips}</div>` : "";
    }


    /* ========================================================
       MAIN REPORT
    ======================================================== */

    function render_lead_activity_report(frm) {

        const html_field = frm.fields_dict[HTML_FIELD];
        if (!html_field) return;

        const cfg = get_activity_config(frm);

        if (!cfg) {
            html_field.$wrapper.html(`
                <div style="padding:40px;text-align:center;color:#888;">
                    ${esc(CHILD_DOCTYPE)} table not found.
                </div>
            `);
            return;
        }

        // Make sure the child DocType meta (options, depends_on) is loaded
        frappe.model.with_doctype(cfg.doctype, () => draw_report(frm, cfg));
    }

    function draw_report(frm, cfg) {

        const wrapper = frm.fields_dict[HTML_FIELD].$wrapper;
        const activities = frm.doc[cfg.table] || [];
        const types = get_activity_types(cfg, activities);
        const state = get_state(frm);

        if (state.filter !== "All" && !types.includes(state.filter)) state.filter = "All";

        const by_date_desc = key => (a, b) => (parse_dt(b[key]) || 0) - (parse_dt(a[key]) || 0);
        const by_date_asc = key => (a, b) => (parse_dt(a[key]) || 0) - (parse_dt(b[key]) || 0);

        /* NORMAL ACTIVITIES */
        const normal_activities = activities
            .filter(row => Number(row.is_followup) !== 1)
            .sort(by_date_desc("activity_date"));

        /* ACTIVE FOLLOW-UPS */
        const active_followups = activities
            .filter(row => Number(row.is_followup) === 1 && Number(row.is_follow_completed) !== 1)
            .sort(by_date_asc("follow_up_date"));

        /* COMPLETED FOLLOW-UPS */
        const completed_followups = activities
            .filter(row => Number(row.is_followup) === 1 && Number(row.is_follow_completed) === 1)
            .sort(by_date_desc("follow_up_date"));

        const now = new Date();

        const overdue_followups = active_followups.filter(row => {
            const d = parse_dt(row.follow_up_date);
            return d && d < now;
        });

        const upcoming_followups = active_followups.filter(row => {
            const d = parse_dt(row.follow_up_date);
            return d && d >= now;
        });

        /* LAST ACTIVITY */
        const last_activity = normal_activities[0];
        const last_activity_type = last_activity?.activity_type || "No activity";
        const last_activity_time = last_activity?.activity_date
            ? format_relative_time(last_activity.activity_date)
            : "";

        /* FOLLOW-UP COMPLETION (real value, was a fixed 70%) */
        const total_followups = active_followups.length + completed_followups.length;
        const completion = total_followups
            ? Math.round(completed_followups.length / total_followups * 100)
            : 0;

        /* LEAD DETAILS */
        const lead_status = frm.doc.status || "New";
        const lead_owner = frm.doc.lead_owner || frm.doc.owner || "Administrator";

        const filter_buttons = ["All", ...types].map(type => `
            <button type="button"
                    class="activity-filter ${state.filter === type ? "active" : ""}"
                    data-type="${esc(type)}">${esc(__(type))}</button>
        `).join("");

        wrapper.html(`

<style>
/* ============================================================
   PREMIUM LEAD ACTIVITY : SCOPED STYLES
   Everything lives under .premium-lead-activity
============================================================ */

.premium-lead-activity {
    --pla-ink: #0B1F2A;
    --pla-mute: #5C6F7A;
    --pla-soft: #8593A0;
    --pla-line: #E8E4DA;
    --pla-line-soft: #F0EDE4;
    --pla-surface: #FFFFFF;
    --pla-tint: #FBFAF6;
    --pla-teal: #0F766E;
    --pla-grad: linear-gradient(135deg, #14B8A6 0%, #0F766E 45%, #2A3D8F 100%);
    --pla-shadow: 0 1px 2px rgba(11,31,42,.04), 0 12px 32px rgba(11,31,42,.06);

    width: 100%;
    box-sizing: border-box;
    padding: 8px 2px 32px;
    font-family: Inter, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
    color: var(--pla-ink);
    letter-spacing: -0.01em;
}
.premium-lead-activity *,
.premium-lead-activity *::before,
.premium-lead-activity *::after { box-sizing: border-box; }

.premium-lead-activity button { font-family: inherit; }

/* ---------- HEADER ---------- */
.premium-lead-activity .activity-header {
    display: flex; align-items: center; justify-content: space-between;
    margin-bottom: 22px;
}
.premium-lead-activity .activity-title {
    display: flex; align-items: center; gap: 12px;
    font-family: Fraunces, Georgia, "Times New Roman", serif;
    font-size: 30px; font-weight: 600; letter-spacing: -0.02em; color: var(--pla-ink);
}
.premium-lead-activity .activity-count {
    display: inline-flex; align-items: center; justify-content: center;
    min-width: 28px; height: 28px; padding: 0 9px;
    border: 1px solid var(--pla-line); border-radius: 999px;
    background: var(--pla-surface); color: var(--pla-ink);
    font-family: Inter, sans-serif; font-size: 12px; font-weight: 700;
}

/* ---------- BUTTONS ---------- */
.premium-lead-activity .lead-log-activity-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    height: 44px; padding: 0 22px; border: 0; border-radius: 12px;
    background: var(--pla-grad); color: #fff;
    font-size: 13px; font-weight: 650; cursor: pointer; white-space: nowrap;
    box-shadow: 0 10px 24px rgba(15,118,110,.30);
    transition: transform .18s ease, box-shadow .18s ease, filter .18s ease;
}
.premium-lead-activity .lead-log-activity-btn:hover {
    transform: translateY(-1px); filter: brightness(.92);
    box-shadow: 0 14px 30px rgba(15,118,110,.38);
}
.premium-lead-activity .lead-log-activity-btn:active { transform: translateY(0); }

/* ---------- OVERDUE ALERT ---------- */
.premium-lead-activity .activity-alert {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    min-height: 54px; margin-bottom: 18px; padding: 0 18px;
    border: 1px solid #F1D5C7; border-radius: 14px;
    background: linear-gradient(100deg, #FFF7F2 0%, #FFFBF8 100%);
}
.premium-lead-activity .activity-alert-left {
    display: flex; align-items: center; gap: 10px;
    color: #9A4F36; font-size: 13px; font-weight: 550;
}
.premium-lead-activity .activity-alert-left strong { color: #7A3622; font-weight: 750; }
.premium-lead-activity .activity-alert-action {
    height: 34px; padding: 0 14px; border: 1px solid #E9C4B5; border-radius: 9px;
    background: #fff; color: #8A4631; font-size: 12px; font-weight: 650; cursor: pointer;
    transition: background .18s ease, border-color .18s ease;
}
.premium-lead-activity .activity-alert-action:hover { background: #FFF1EA; border-color: #D9A894; }

/* ---------- SUMMARY ---------- */
.premium-lead-activity .activity-summary {
    display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));
    margin-bottom: 20px; overflow: hidden;
    border: 1px solid var(--pla-line); border-radius: 18px;
    background: var(--pla-surface); box-shadow: var(--pla-shadow);
}
.premium-lead-activity .summary-card {
    position: relative; min-height: 100px; padding: 20px 22px 18px 24px;
    border-right: 1px solid var(--pla-line-soft); background: var(--pla-surface);
}
.premium-lead-activity .summary-card:nth-child(4) { border-right: 0; }
.premium-lead-activity .summary-card::before {
    content: ""; position: absolute; left: 0; top: 16px; bottom: 16px; width: 3px;
    border-radius: 0 3px 3px 0;
}
.premium-lead-activity .summary-card:nth-child(1)::before { background: linear-gradient(180deg, #7C6CF2, #4FA9FF); }
.premium-lead-activity .summary-card:nth-child(2)::before { background: linear-gradient(180deg, #14B8A6, #5CDB9E); }
.premium-lead-activity .summary-card:nth-child(3)::before { background: linear-gradient(180deg, #FF9B72, #FFCA74); }
.premium-lead-activity .summary-card:nth-child(4)::before { background: linear-gradient(180deg, #4FA9FF, #806DF0); }

.premium-lead-activity .summary-label {
    margin-bottom: 12px; color: var(--pla-mute);
    font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .12em;
}
.premium-lead-activity .summary-value {
    color: var(--pla-ink); font-size: 15px; font-weight: 650;
    letter-spacing: -0.015em; word-break: break-word;
}
.premium-lead-activity .summary-sub { margin-top: 4px; color: var(--pla-soft); font-size: 12px; }

.premium-lead-activity .summary-pill {
    display: inline-flex; align-items: center; gap: 7px; height: 28px; padding: 0 12px;
    border: 1px solid #DDD8F7; border-radius: 999px;
    background: #ECE8FA; color: #4C3A9A; font-size: 12px; font-weight: 700;
}
.premium-lead-activity .summary-pill::before {
    content: ""; width: 6px; height: 6px; border-radius: 50%; background: #6D5BD0;
}

/* completeness */
.premium-lead-activity .activity-completeness {
    grid-column: 1 / -1; padding: 14px 24px 18px;
    border-top: 1px solid var(--pla-line-soft); background: var(--pla-tint);
}
.premium-lead-activity .completeness-top {
    display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px;
}
.premium-lead-activity .completeness-label {
    color: var(--pla-mute); font-size: 11px; font-weight: 700;
    text-transform: uppercase; letter-spacing: .12em;
}
.premium-lead-activity .completeness-value { color: var(--pla-mute); font-size: 12px; font-weight: 600; }
.premium-lead-activity .completeness-bar {
    height: 6px; overflow: hidden; border-radius: 999px; background: #E8E4DA;
}
.premium-lead-activity .completeness-progress {
    height: 100%; border-radius: 999px;
    background: linear-gradient(90deg, #6D5BD0 0%, #4E9CFF 52%, #14B8A6 100%);
    transition: width .5s ease;
}

/* ---------- MAIN GRID ---------- */
.premium-lead-activity .activity-main {
    display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 20px;
    height: 640px; min-height: 520px; align-items: stretch;
}
.premium-lead-activity .activity-left,
.premium-lead-activity .activity-right {
    min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden;
    border: 1px solid var(--pla-line); border-radius: 18px;
    background: var(--pla-surface); box-shadow: var(--pla-shadow);
}

/* ---------- TOOLBAR (static) ---------- */
.premium-lead-activity .activity-left-header {
    flex: 0 0 auto; display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
    padding: 14px 16px; border-bottom: 1px solid var(--pla-line-soft);
    background: var(--pla-surface); position: relative; z-index: 20;
}
.premium-lead-activity .activity-filter {
    height: 34px; padding: 0 14px; border: 0; border-radius: 999px;
    background: transparent; color: #4A5D68; font-size: 12px; font-weight: 600; cursor: pointer;
    transition: background .18s ease, color .18s ease;
}
.premium-lead-activity .activity-filter:hover { background: #F1EEE5; color: var(--pla-ink); }
.premium-lead-activity .activity-filter.active {
    background: var(--pla-ink); color: #fff; box-shadow: 0 6px 14px rgba(11,31,42,.22);
}
.premium-lead-activity .activity-search {
    margin-left: auto; width: 200px; height: 38px; padding: 0 14px;
    border: 1px solid var(--pla-line); border-radius: 11px; outline: none;
    background: var(--pla-tint); color: var(--pla-ink); font-family: inherit; font-size: 12px;
    transition: border-color .18s ease, box-shadow .18s ease, background .18s ease;
}
.premium-lead-activity .activity-search::placeholder { color: #8E9AA4; }
.premium-lead-activity .activity-search:focus {
    border-color: #14B8A6; background: #fff; box-shadow: 0 0 0 3px rgba(20,184,166,.14);
}

/* ---------- SCROLL AREAS ---------- */
.premium-lead-activity #lead-activity-list,
.premium-lead-activity #lead-followups-list {
    flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden;
    overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: #D6D1C3 transparent;
}
.premium-lead-activity #lead-activity-list { padding: 0 22px 26px; }
.premium-lead-activity #lead-followups-list { padding: 0 0 22px; }
.premium-lead-activity #lead-activity-list::-webkit-scrollbar,
.premium-lead-activity #lead-followups-list::-webkit-scrollbar { width: 6px; }
.premium-lead-activity #lead-activity-list::-webkit-scrollbar-thumb,
.premium-lead-activity #lead-followups-list::-webkit-scrollbar-thumb {
    background: #D6D1C3; border-radius: 999px;
}

/* ---------- TIMELINE ---------- */
.premium-lead-activity .activity-date-label {
    display: flex; align-items: center; height: 46px; border-bottom: 1px solid var(--pla-line-soft);
    color: var(--pla-mute); font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .12em;
}
.premium-lead-activity .lead-activity-item { position: relative; display: flex; gap: 16px; padding: 18px 0 6px; }
.premium-lead-activity .lead-activity-item:not(:last-child)::after {
    content: ""; position: absolute; left: 20px; top: 62px; bottom: -12px; width: 2px; background: var(--pla-line-soft);
}
/* icon colors come from --ic-bg / --ic-fg set per row (works for any new type) */
.premium-lead-activity .lead-activity-icon {
    position: relative; z-index: 2; display: flex; align-items: center; justify-content: center;
    width: 42px; height: 42px; min-width: 42px; border-radius: 13px;
    background: var(--ic-bg, #DDF4F0); color: var(--ic-fg, var(--pla-teal));
}

.premium-lead-activity .lead-activity-content {
    flex: 1; min-width: 0; margin-bottom: 14px; padding: 14px 18px;
    border: 1px solid var(--pla-line-soft); border-radius: 14px; background: var(--pla-tint);
}
.premium-lead-activity .lead-activity-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.premium-lead-activity .lead-activity-type { color: var(--pla-ink); font-size: 14px; font-weight: 700; }
.premium-lead-activity .lead-activity-time { color: var(--pla-mute); font-size: 12px; font-weight: 500; }
.premium-lead-activity .lead-activity-subject {
    margin-top: 6px; font-family: Fraunces, Georgia, serif; font-size: 18px; font-weight: 600;
    letter-spacing: -0.01em; color: var(--pla-ink);
}
.premium-lead-activity .lead-activity-description {
    max-width: 720px; margin-top: 6px; color: var(--pla-mute);
    font-size: 13px; line-height: 1.6; white-space: pre-wrap;
}

/* ---------- SUPPORT FIELD CHIPS ---------- */
.premium-lead-activity .pla-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.premium-lead-activity .pla-chip {
    display: inline-flex; align-items: baseline; gap: 6px; max-width: 100%;
    padding: 4px 9px; border: 1px solid var(--pla-line); border-radius: 8px;
    background: var(--pla-surface); color: var(--pla-mute);
    font-size: 11.5px; line-height: 1.4; overflow-wrap: anywhere;
}
.premium-lead-activity .pla-chip b { color: var(--pla-ink); font-weight: 650; }
.premium-lead-activity .pla-chip a { color: var(--pla-teal); font-weight: 650; text-decoration: none; }
.premium-lead-activity .pla-chip a:hover { text-decoration: underline; }

/* ---------- FOLLOW-UP PANEL ---------- */
.premium-lead-activity .followup-header {
    flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between;
    height: 66px; min-height: 66px; padding: 0 18px;
    border-bottom: 1px solid var(--pla-line-soft); background: var(--pla-surface);
    position: relative; z-index: 20;
}
.premium-lead-activity .followup-title { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 700; }
.premium-lead-activity .followup-title > span:first-child {
    display: inline-flex; align-items: center; justify-content: center;
    width: 32px; height: 32px; border-radius: 10px; background: #DDF4F0; color: var(--pla-teal);
}
.premium-lead-activity .followup-count {
    display: inline-flex; align-items: center; justify-content: center;
    min-width: 22px; height: 22px; padding: 0 7px; border-radius: 999px;
    background: #F1EEE5; color: var(--pla-mute); font-size: 11px; font-weight: 700;
}
.premium-lead-activity .followup-add {
    width: 38px; height: 38px; display: flex; align-items: center; justify-content: center;
    padding: 0; border: 0; border-radius: 11px; background: var(--pla-ink); color: #fff; cursor: pointer;
    box-shadow: 0 8px 18px rgba(11,31,42,.25);
    transition: transform .18s ease, background .18s ease;
}
.premium-lead-activity .followup-add:hover { transform: translateY(-1px); background: var(--pla-teal); }

.premium-lead-activity .followup-section-title {
    display: flex; align-items: center; justify-content: space-between; padding: 18px 18px 10px;
    color: var(--pla-mute); font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: .12em;
}
.premium-lead-activity .followup-section-title span {
    display: inline-flex; align-items: center; justify-content: center;
    min-width: 22px; height: 22px; padding: 0 6px; border-radius: 999px;
    background: #F1EEE5; color: var(--pla-mute); font-size: 11px;
}

.premium-lead-activity .followup-card {
    position: relative; margin: 0 14px 12px; padding: 16px 16px 14px;
    border: 1px solid var(--pla-line); border-left: 4px solid #E1A84B; border-radius: 14px;
    background: var(--pla-surface); box-shadow: 0 2px 8px rgba(11,31,42,.04);
    transition: transform .18s ease, box-shadow .18s ease;
}
.premium-lead-activity .followup-card:hover { transform: translateY(-1px); box-shadow: 0 10px 24px rgba(11,31,42,.09); }
.premium-lead-activity .followup-card.completed { border-left-color: #2FA57A; background: #F7FCFA; }

.premium-lead-activity .followup-card-header { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.premium-lead-activity .followup-type {
    display: inline-flex; align-items: center; height: 24px; padding: 0 10px;
    border-radius: 7px; background: var(--ic-bg, #F1EEE5); color: var(--ic-fg, #4A5D68);
    font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .08em;
}
.premium-lead-activity .followup-subject { margin-top: 12px; font-size: 14px; font-weight: 700; line-height: 1.4; color: var(--pla-ink); }
.premium-lead-activity .followup-description { margin-top: 5px; color: var(--pla-mute); font-size: 12px; line-height: 1.6; }
.premium-lead-activity .followup-date {
    display: flex; align-items: center; gap: 6px; margin-top: 12px;
    color: var(--pla-mute); font-size: 12px; font-weight: 600;
}
.premium-lead-activity .followup-overdue {
    display: inline-flex; align-items: center; margin-top: 10px; padding: 4px 10px;
    border: 1px solid #F1D5C7; border-radius: 7px; background: #FFF4EE;
    color: #9A4F36; font-size: 11px; font-weight: 750;
}

/* Done button */
.premium-lead-activity .followup-done-btn {
    appearance: none; -webkit-appearance: none;
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    height: 32px; min-width: 76px; padding: 0 12px;
    border: 1px solid #BDE2D0; border-radius: 9px;
    background: #EAF8F1; color: #1C7A52;
    font-family: inherit; font-size: 12px; font-weight: 700; cursor: pointer;
    transition: transform .18s ease, background .18s ease, color .18s ease, border-color .18s ease;
}
.premium-lead-activity .followup-done-btn:hover {
    transform: translateY(-1px); background: #1C7A52; border-color: #1C7A52; color: #fff;
}
.premium-lead-activity .followup-done-btn:active { transform: translateY(0); }

.premium-lead-activity .completed-badge {
    display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 11px;
    border: 1px solid #BFE4D0; border-radius: 9px; background: #E7F8EF;
    color: #1C7A52; font-size: 12px; font-weight: 700; white-space: nowrap;
}

/* ---------- EMPTY STATES ---------- */
.premium-lead-activity .empty-activity,
.premium-lead-activity .empty-followups { text-align: center; }
.premium-lead-activity .empty-activity { padding: 80px 20px; }
.premium-lead-activity .empty-followups { padding: 64px 18px; }
.premium-lead-activity .empty-icon,
.premium-lead-activity .empty-followup-icon {
    margin: 0 auto 16px; display: flex; align-items: center; justify-content: center;
    width: 56px; height: 56px; border-radius: 18px; background: #DDF4F0; color: var(--pla-teal);
}
.premium-lead-activity .empty-title,
.premium-lead-activity .empty-followup-title { color: var(--pla-ink); font-size: 14px; font-weight: 700; }
.premium-lead-activity .empty-text,
.premium-lead-activity .empty-followup-text {
    max-width: 280px; margin: 6px auto 0; color: var(--pla-mute); font-size: 12px; line-height: 1.6;
}

/* ---------- FOCUS ---------- */
.premium-lead-activity .activity-filter:focus-visible,
.premium-lead-activity .lead-log-activity-btn:focus-visible,
.premium-lead-activity .activity-alert-action:focus-visible,
.premium-lead-activity .followup-add:focus-visible,
.premium-lead-activity .followup-done-btn:focus-visible {
    outline: none; box-shadow: 0 0 0 3px rgba(20,184,166,.28);
}

/* ---------- RESPONSIVE ---------- */
@media (max-width: 1150px) {
    .premium-lead-activity .activity-main { grid-template-columns: minmax(0, 1fr) 300px; }
    .premium-lead-activity .activity-search { width: 160px; }
}
@media (max-width: 950px) {
    .premium-lead-activity .activity-main { grid-template-columns: 1fr; height: auto; min-height: 0; }
    .premium-lead-activity .activity-left { height: 560px; }
    .premium-lead-activity .activity-right { height: 480px; }
}
@media (max-width: 700px) {
    .premium-lead-activity .activity-summary { grid-template-columns: 1fr 1fr; }
    .premium-lead-activity .summary-card:nth-child(2) { border-right: 0; }
    .premium-lead-activity .summary-card:nth-child(1),
    .premium-lead-activity .summary-card:nth-child(2) { border-bottom: 1px solid var(--pla-line-soft); }
    .premium-lead-activity .activity-search { width: 100%; margin-left: 0; order: 10; }
    .premium-lead-activity .activity-title { font-size: 24px; }
}
@media (max-width: 480px) {
    .premium-lead-activity .activity-header { flex-direction: column; align-items: stretch; gap: 14px; }
    .premium-lead-activity .lead-log-activity-btn { width: 100%; }
    .premium-lead-activity .activity-summary { grid-template-columns: 1fr; }
    .premium-lead-activity .summary-card { border-right: 0 !important; border-bottom: 1px solid var(--pla-line-soft); }
    .premium-lead-activity .activity-left { height: 500px; }
    .premium-lead-activity .activity-right { height: 450px; }
}
@media (prefers-reduced-motion: reduce) {
    .premium-lead-activity * { transition: none !important; }
}
</style>

        <div class="premium-lead-activity">

            <!-- HEADER -->
            <div class="activity-header">
                <div class="activity-title">
                    Activity
                    <span class="activity-count">${activities.length}</span>
                </div>

                <button type="button" id="lead-log-activity" class="lead-log-activity-btn">
                    ${ui_icon("Plus", 16)}
                    Log activity
                </button>
            </div>

            <!-- OVERDUE ALERT -->
            ${
                overdue_followups.length
                    ? `
                        <div class="activity-alert">
                            <div class="activity-alert-left">
                                ${ui_icon("Alert", 18)}
                                <span>
                                    <strong>${overdue_followups.length}</strong>
                                    ${overdue_followups.length === 1
                                        ? " follow-up is overdue."
                                        : " follow-ups are overdue."}
                                </span>
                            </div>
                            <button type="button" class="activity-alert-action">
                                Review follow-ups
                            </button>
                        </div>
                    `
                    : ""
            }

            <!-- SUMMARY -->
            <div class="activity-summary">

                <div class="summary-card">
                    <div class="summary-label">Qualification</div>
                    <span class="summary-pill">${esc(lead_status)}</span>
                </div>

                <div class="summary-card">
                    <div class="summary-label">Lead Owner</div>
                    <div class="summary-value">${esc(lead_owner)}</div>
                </div>

                <div class="summary-card">
                    <div class="summary-label">Last Activity</div>
                    <div class="summary-value">${esc(last_activity_type)}</div>
                    ${last_activity_time ? `<div class="summary-sub">${esc(last_activity_time)}</div>` : ""}
                </div>

                <div class="summary-card">
                    <div class="summary-label">Next Follow-up</div>
                    <div class="summary-value">
                        ${
                            upcoming_followups.length
                                ? esc(frappe.datetime.str_to_user(upcoming_followups[0].follow_up_date))
                                : "None"
                        }
                    </div>
                </div>

                <div class="activity-completeness">
                    <div class="completeness-top">
                        <span class="completeness-label">Follow-up Completion</span>
                        <span class="completeness-value">
                            ${total_followups
                                ? `${completed_followups.length} of ${total_followups} done`
                                : "No follow-ups yet"}
                        </span>
                    </div>
                    <div class="completeness-bar">
                        <div class="completeness-progress" style="width:${completion}%"></div>
                    </div>
                </div>
            </div>

            <!-- MAIN -->
            <div class="activity-main">

                <!-- LEFT -->
                <div class="activity-left">

                    <div class="activity-left-header">
                        ${filter_buttons}

                        <input
                            type="text"
                            id="lead-activity-search"
                            class="activity-search"
                            placeholder="Search activity..."
                            aria-label="Search activity"
                            value="${esc(state.search)}"
                        >
                    </div>

                    <div id="lead-activity-list"></div>
                </div>

                <!-- RIGHT -->
                <div class="activity-right">

                    <div class="followup-header">
                        <div class="followup-title">
                            <span>${ui_icon("Bell", 17)}</span>
                            Follow-ups
                            <span class="followup-count">${total_followups}</span>
                        </div>

                        <button type="button" id="add-followup" class="followup-add" aria-label="Add follow-up">
                            ${ui_icon("Plus", 18)}
                        </button>
                    </div>

                    <div id="lead-followups-list">
                        ${render_followup_cards(active_followups, completed_followups, cfg)}
                    </div>
                </div>
            </div>
        </div>

    `);

        /* ----------------------------------------------------
           EVENTS  (delegated + namespaced: a re-render can
           never double the handlers)
        ---------------------------------------------------- */
        wrapper
            .off(".pla")

            /* LOG ACTIVITY */
            .on("click.pla", "#lead-log-activity", () => {
                open_lead_activity_form(frm, cfg, false);
            })

            /* ADD FOLLOW-UP */
            .on("click.pla", "#add-followup", () => {
                open_lead_activity_form(frm, cfg, true);
            })

            /* FILTER */
            .on("click.pla", ".activity-filter", function () {
                wrapper.find(".activity-filter").removeClass("active");
                $(this).addClass("active");

                state.filter = $(this).attr("data-type");
                render_lead_activity_list(frm, cfg);
            })

            /* SEARCH */
            .on("input.pla", "#lead-activity-search", function () {
                state.search = $(this).val();
                render_lead_activity_list(frm, cfg);
            })

            /* REVIEW FOLLOW-UPS */
            .on("click.pla", ".activity-alert-action", () => {
                const panel = wrapper.find(".activity-right");
                panel.css("box-shadow", "0 0 0 3px rgba(20,184,166,.28)");
                setTimeout(() => panel.css("box-shadow", ""), 700);
            })

            /* DONE: only is_follow_completed = 1, no save, no submit */
            .on("click.pla", ".followup-done-btn", function () {
                const row_name = $(this).attr("data-row-name");
                const row = (frm.doc[cfg.table] || []).find(r => r.name === row_name);
                if (!row) return;

                // set_value marks the form "Not Saved" and refreshes the grid row
                Promise.resolve(
                    frappe.model.set_value(row.doctype, row.name, "is_follow_completed", 1)
                ).then(() => {
                    render_lead_activity_report(frm);

                    frappe.show_alert({
                        message: __("Follow-up completed. Save the lead to keep it."),
                        indicator: "green"
                    });
                });
            });

        /* INITIAL ACTIVITY LIST */
        render_lead_activity_list(frm, cfg);
    }


    /* ========================================================
       FOLLOW-UP CARDS
    ======================================================== */

    function render_followup_cards(active_followups, completed_followups, cfg) {

        let html = "";

        const card_header = (row, right_side) => {
            const [bg, fg] = type_colors(row.activity_type);
            return `
                <div class="followup-card-header">
                    <div class="followup-type" style="--ic-bg:${bg};--ic-fg:${fg};">
                        ${esc(row.activity_type || "Follow-up")}
                    </div>
                    ${right_side}
                </div>`;
        };

        const card_body = row => {
            const followup_date = row.follow_up_date
                ? frappe.datetime.str_to_user(row.follow_up_date)
                : "-";

            return `
                ${row.subject ? `<div class="followup-subject">${esc(row.subject)}</div>` : ""}
                ${row.description ? `<div class="followup-description">${esc(row.description)}</div>` : ""}
                ${support_chips(row, cfg)}
                <div class="followup-date">
                    ${ui_icon("Clock", 14)} ${esc(followup_date)}
                </div>`;
        };

        /* ACTIVE FOLLOW-UPS */
        if (active_followups.length) {

            html += `
                <div class="followup-section-title">
                    Active Follow-ups
                    <span>${active_followups.length}</span>
                </div>
            `;

            active_followups.forEach(row => {

                const due = parse_dt(row.follow_up_date);
                const is_overdue = due && due < new Date();

                html += `
                    <div class="followup-card" data-row-name="${esc(row.name)}">
                        ${card_header(row, `
                            <button type="button" class="followup-done-btn" data-row-name="${esc(row.name)}">
                                ${ui_icon("Check", 14)} Done
                            </button>`)}
                        ${card_body(row)}
                        ${is_overdue ? `<div class="followup-overdue">Overdue</div>` : ""}
                    </div>
                `;
            });
        }

        /* COMPLETED FOLLOW-UPS */
        if (completed_followups.length) {

            html += `
                <div class="followup-section-title completed-title">
                    Completed
                    <span>${completed_followups.length}</span>
                </div>
            `;

            completed_followups.forEach(row => {

                html += `
                    <div class="followup-card completed" data-row-name="${esc(row.name)}">
                        ${card_header(row, `
                            <span class="completed-badge">
                                ${ui_icon("Check", 14)} Completed
                            </span>`)}
                        ${card_body(row)}
                    </div>
                `;
            });
        }

        /* NO FOLLOW-UPS */
        if (!active_followups.length && !completed_followups.length) {

            html = `
                <div class="empty-followups">
                    <div class="empty-followup-icon">${ui_icon("Check", 24)}</div>
                    <div class="empty-followup-title">No follow-ups</div>
                    <div class="empty-followup-text">Add a follow-up using the + button.</div>
                </div>
            `;
        }

        return html;
    }


    /* ========================================================
       ACTIVITY LIST
    ======================================================== */

    function render_lead_activity_list(frm, cfg) {

        const wrapper = frm.fields_dict[HTML_FIELD].$wrapper;
        const state = get_state(frm);
        const activities = frm.doc[cfg.table] || [];

        /* ONLY NORMAL ACTIVITIES (is_followup = 1 rows are not shown here) */
        let rows = activities.filter(row => Number(row.is_followup) !== 1);

        /* FILTER */
        if (state.filter && state.filter !== "All") {
            rows = rows.filter(row => row.activity_type === state.filter);
        }

        /* SEARCH (type, subject, description and every support field value) */
        if (state.search) {

            const keyword = String(state.search).toLowerCase();
            const support = get_support_fields(cfg).map(df => df.fieldname);

            rows = rows.filter(row =>
                [row.activity_type, row.subject, row.description, ...support.map(f => row[f])]
                    .some(v => String(v ?? "").toLowerCase().includes(keyword))
            );
        }

        /* SORT */
        rows.sort((a, b) => (parse_dt(b.activity_date) || 0) - (parse_dt(a.activity_date) || 0));

        const container = wrapper.find("#lead-activity-list");

        /* EMPTY */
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

        /* BUILD HTML */
        let html = "";
        let current_day = "";

        rows.forEach(row => {

            const day = format_lead_activity_day(row.activity_date);

            if (day !== current_day) {

                current_day = day;

                html += `
                    <div class="activity-date-group">
                        <div class="activity-date-label">${esc(day)}</div>
                    </div>
                `;
            }

            html += build_lead_activity_row(row, cfg);
        });

        container.html(html);
    }


    /* ========================================================
       BUILD ACTIVITY ROW
    ======================================================== */

    function build_lead_activity_row(row, cfg) {

        const [bg, fg] = type_colors(row.activity_type);
        const time = row.activity_date ? frappe.datetime.str_to_user(row.activity_date) : "";

        return `
            <div class="lead-activity-item">

                <div class="lead-activity-icon" style="--ic-bg:${bg};--ic-fg:${fg};">
                    ${type_icon(row.activity_type, 19)}
                </div>

                <div class="lead-activity-content">

                    <div class="lead-activity-top">
                        <span class="lead-activity-type">${esc(row.activity_type)}</span>
                        <span class="lead-activity-time">${esc(time)}</span>
                    </div>

                    ${row.subject ? `<div class="lead-activity-subject">${esc(row.subject)}</div>` : ""}

                    ${row.description ? `<div class="lead-activity-description">${esc(row.description)}</div>` : ""}

                    ${support_chips(row, cfg)}

                </div>
            </div>
        `;
    }


    /* ========================================================
       CREATE ACTIVITY / FOLLOW-UP  (dynamic dialog)
    ======================================================== */

    function open_lead_activity_form(frm, cfg, is_follow_up) {
        frappe.model.with_doctype(cfg.doctype, () => build_activity_dialog(frm, cfg, is_follow_up));
    }

    function build_activity_dialog(frm, cfg, is_follow_up) {

        const types = get_activity_types(cfg, []);
        const subject_df = frappe.meta.get_docfield(cfg.doctype, "subject") || {};
        const subject_options = split_options(subject_df.options);
        // A follow-up is only a reminder: no type specific support fields
        const support_fields = is_follow_up ? [] : get_support_fields(cfg);
        const state = get_state(frm);

        if (!types.length) {
            frappe.msgprint({
                title: __("No Activity Types"),
                message: __("Add options to the Activity Type field of {0} first.", [cfg.doctype]),
                indicator: "orange",
            });
            return;
        }

        let dialog = null;
        const shown = {};   // fieldname -> currently visible (avoids needless refresh)

        /* Show / hide support fields from their Depends On condition */
        const sync_fields = () => {
            if (!dialog) return;

            const doc = Object.assign({}, dialog.get_values(true) || {});

            support_fields.forEach(df => {
                const visible = eval_condition(df.depends_on, doc);
                const required = visible && (
                    !!df.reqd || eval_condition(df.mandatory_depends_on, doc, false)
                );
                const key = `${visible}|${required}`;

                if (shown[df.fieldname] === key) return;
                shown[df.fieldname] = key;

                dialog.set_df_property(df.fieldname, "hidden", visible ? 0 : 1);
                dialog.set_df_property(df.fieldname, "reqd", required ? 1 : 0);
            });
        };

        const fields = [

            {
                label: __("Activity Type"),
                fieldname: "activity_type",
                fieldtype: "Select",
                options: ["", ...types].join("\n"),
                default: types.includes(state.filter) ? state.filter : "",
                reqd: 1,
                onchange: sync_fields
            },

            subject_options.length
                ? {
                    label: __("Subject"),
                    fieldname: "subject",
                    fieldtype: "Select",
                    options: subject_options.join("\n")
                }
                : {
                    label: __("Subject"),
                    fieldname: "subject",
                    fieldtype: "Data"
                },

            {
                label: __("Description"),
                fieldname: "description",
                fieldtype: "Data"
            },

            /* TYPE SPECIFIC SUPPORT FIELDS (hidden until their condition is true) */
            ...support_fields.map(df => ({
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

            { fieldtype: "Section Break" },

            {
                label: __("Activity Date"),
                fieldname: "activity_date",
                fieldtype: "Datetime",
                default: frappe.datetime.now_datetime()
            },

            { fieldtype: "Column Break" },

            {
                label: __("Follow Up Date"),
                fieldname: "follow_up_date",
                fieldtype: "Datetime",
                hidden: is_follow_up ? 0 : 1,
                reqd: is_follow_up ? 1 : 0,
                default: is_follow_up ? frappe.datetime.now_datetime() : "",
                onchange: function () {
                    const value = this.get_value();

                    if (is_follow_up && value && is_past_minute(value)) {
                        frappe.msgprint(__("Follow-up date cannot be in the past."));
                        this.set_value(frappe.datetime.now_datetime());
                    }
                }
            }
        ];

        dialog = new frappe.ui.Dialog({

            title: is_follow_up ? __("Create Follow-up") : __("Log Activity"),

            fields: fields,

            primary_action_label: is_follow_up ? __("Create Follow-up") : __("Log Activity"),

            primary_action(values) {

                /* FOLLOW-UP DATE */
                if (is_follow_up) {
                    if (!values.follow_up_date) {
                        frappe.msgprint(__("Please select a Follow Up Date."));
                        return;
                    }
                    if (is_past_minute(values.follow_up_date)) {
                        frappe.msgprint(__("Follow-up date cannot be in the past."));
                        return;
                    }
                }

                /* CREATE CHILD ROW */
                const row = frm.add_child(cfg.table);

                row.activity_type = values.activity_type;
                row.subject = values.subject;
                row.description = values.description;
                row.activity_date = values.activity_date;
                row.follow_up_date = is_follow_up ? values.follow_up_date : null;

                /* Only support fields that were visible for this type are saved,
                   so values typed for another type never leak into the row */
                support_fields.forEach(df => {
                    if (!eval_condition(df.depends_on, values)) return;

                    const value = values[df.fieldname];
                    if (!is_blank(value)) row[df.fieldname] = value;
                });

                /* FOLLOW-UP FLAG (only creation identifies the row) */
                row.is_followup = is_follow_up ? 1 : 0;

                /* is_follow_completed is NOT touched (DocType default = 0) */

                frm.refresh_field(cfg.table);

                /* MARK FORM DIRTY (no save, no submit) */
                frm.dirty();

                dialog.hide();

                render_lead_activity_report(frm);
            }
        });

        dialog.show();
        sync_fields();
    }


    /* ========================================================
       RELATIVE TIME
    ======================================================== */

    function format_relative_time(date_value) {

        const date = parse_dt(date_value);
        if (!date) return "";

        const diff = Math.floor((Date.now() - date.getTime()) / 1000);

        if (diff < 60) return "Just now";

        if (diff < 3600) {
            const minutes = Math.floor(diff / 60);
            return minutes + (minutes === 1 ? " minute ago" : " minutes ago");
        }

        if (diff < 86400) {
            const hours = Math.floor(diff / 3600);
            return hours + (hours === 1 ? " hour ago" : " hours ago");
        }

        if (diff < 604800) {
            const days = Math.floor(diff / 86400);
            return days + (days === 1 ? " day ago" : " days ago");
        }

        return frappe.datetime.str_to_user(date_value);
    }


    /* ========================================================
       ACTIVITY DAY
    ======================================================== */

    function format_lead_activity_day(date_value) {

        const date = parse_dt(date_value);
        if (!date) return "No Date";

        const now = new Date();

        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());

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

})();