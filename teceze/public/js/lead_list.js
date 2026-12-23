// Lead List View

(() => {
    const API = "teceze.teceze.overrides.lead.get_lead_dashboard_counts";
    const BULK_UPDATE_API = "teceze.teceze_crm.overrides.list_bulk_update";

    const STATUS = {
        "Lead":           ["blue", "#3b82f6", "user"],
        "Open":           ["blue", "#0ea5e9", "chat"],
        "Replied":        ["cyan", "#06b6d4", "chat"],
        "Interested":     ["green", "#10b981", "star"],
        "Opportunity":    ["purple", "#8b5cf6", "target"],
        "Quotation":      ["orange", "#f59e0b", "file"],
        "Converted":      ["green", "#22c55e", "check"],
        "Lost Quotation": ["red", "#ef4444", "xcircle"],
        "Do Not Contact": ["red", "#64748b", "ban"]
    };

    const POTENTIAL = [
        ["Hot", "#ef4444", "alert", "High Priority"],
        ["Warm", "#f59e0b", "target", "Medium Priority"],
        ["Cold", "#3b82f6", "user", "Low Priority"]
    ];

    const FOLLOWUPS = [
        ["overdue", "Overdue Follow-ups", "#ef4444", "alert"],
        ["today", "Due Today", "#f59e0b", "calendar"],
        ["pending", "Pending Follow-ups", "#0ea5e9", "clock"]
    ];

    const ICONS = {
        layers: '<path d="M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>',
        user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
        chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
        star: '<polygon points="12 2 15 8 22 9 17 14 18 21 12 18 6 21 7 14 2 9 9 8"/>',
        target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
        file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6"/>',
        check: '<circle cx="12" cy="12" r="10"/><path d="m7 12 3 3 7-7"/>',
        xcircle: '<circle cx="12" cy="12" r="10"/><path d="m9 9 6 6m0-6-6 6"/>',
        ban: '<circle cx="12" cy="12" r="10"/><path d="m5 5 14 14"/>',
        clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
        alert: '<path d="M10 4 2 18a2 2 0 0 0 2 3h16a2 2 0 0 0 2-3L14 4a2 2 0 0 0-4 0zM12 9v4m0 4h.01"/>',
        calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
        left: '<path d="m15 18-6-6 6-6"/>',
        right: '<path d="m9 18 6-6-6-6"/>'
    };

    const esc = value => frappe.utils.escape_html(String(value ?? ""));
    const num = value => Math.max(0, Number(value) || 0);

    const svg = (name, size = 20) => `
        <svg width="${size}" height="${size}" viewBox="0 0 24 24"
             fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round">
            ${ICONS[name] || ICONS.user}
        </svg>`;


    const stage_colors = new Map(POTENTIAL.map(([key, color]) => [key.toLowerCase(), color]));
    const stage_field = ["lead_stage", "lead_Stage", "custom_lead_stage"].find(name => {
        const field = frappe.meta.get_docfield("Lead", name);
        if (!field) return false;
        if (field.fieldtype !== "Select" || !field.options) return true;
        return field.options.split("\n").some(value => stage_colors.has(value.trim().toLowerCase()));
    }) || "custom_lead_potential";

    function highlight_leads(listview) {
        const colors = new Map(listview.data.map(doc => [
            doc.name, stage_colors.get(String(doc[stage_field] ?? "").trim().toLowerCase())
        ]));

        listview.$result.find(".list-row").each(function () {
            const name = this.querySelector(".list-row-checkbox[data-name], .list-subject [data-name], [data-name]")?.dataset.name;
            const color = colors.get(name);
            this.classList.toggle("ld-stage-row", Boolean(color));
            if (color) this.style.setProperty("--ld-stage-color", color);
            else this.style.removeProperty("--ld-stage-color");
        });
    }

    // List Settings

    frappe.listview_settings["Lead"] = {
        add_fields: [
            "title", "status", "custom_region_name",
            "custom_client_company", "lead_owner", stage_field
        ],

        refresh: highlight_leads,
        has_indicator_for_draft: true,

        get_indicator(doc) {
            const status = doc.status;

            return [
                __(status || "Unknown"),
                STATUS[status]?.[0] || "gray",
                status ? `status,=,${status}` : "status,is,not set"
            ];
        },

        onload(listview) {
            $(listview.page.wrapper)
                .closest(".page-container").addClass("lead-lightning");

            add_styles();
            init_dashboard(listview);
        }
    };


    // Dashboard CSS

    function add_styles() {
        if (document.getElementById("ld-dashboard-styles")) return;

        $("<style>", {
            id: "ld-dashboard-styles",
            text: `
                .list-row.ld-stage-row {
                    --ld-tint: 15%;
                    background-color:color-mix(in srgb, var(--ld-stage-color) var(--ld-tint), var(--card-bg, white)) !important;
                    box-shadow:inset 4px 0 var(--ld-stage-color);
                }

                .list-row.ld-stage-row:hover { --ld-tint: 23%; }
                .list-row.ld-stage-row:has(.list-row-checkbox:checked) { --ld-tint: 28%; }

                .ld-dashboard { margin:14px 11px 22px; min-width:0; }

                .ld-dashboard .ld-header {
                    display:flex; align-items:flex-end;
                    justify-content:space-between; gap:12px;
                    margin-bottom:12px; flex-wrap:wrap;
                }

                .ld-dashboard h4 {
                    font-size:17px; font-weight:700;
                    margin:0 0 3px; color:var(--heading-color);
                }

                .ld-dashboard p {
                    font-size:12px; color:var(--text-muted); margin:0;
                }

                .ld-actions { display:flex; align-items:center; gap:8px; }

                .ld-clear {
                    font-size:12px; font-weight:600;
                    color:var(--primary); cursor:pointer; display:none;
                }

                .ld-nav {
                    width:28px; height:28px; padding:0; border-radius:9px;
                    display:grid; place-items:center; cursor:pointer;
                    background:var(--card-bg); color:var(--text-muted);
                    border:1px solid var(--border-color);
                }

                .ld-nav:hover { color:var(--primary); }

                .ld-dashboard .ld-nav svg {
                    width:14px; height:14px; fill:none; stroke:currentColor;
                }

                .ld-grid {
                    display:flex; gap:12px; overflow-x:auto; overflow-y:hidden;
                    padding:8px 4px 16px; min-width:0; max-width:100%;
                    scroll-snap-type:x proximity; scroll-behavior:smooth;
                    scrollbar-width:thin; -webkit-overflow-scrolling:touch;
                }

                .ld-card {
                    --c:#3b82f6;
                    flex:0 0 270px; min-height:88px; min-width:0;
                    display:grid; grid-template-columns:42px minmax(0,1fr);
                    column-gap:14px; align-items:center;
                    position:relative; overflow:hidden; box-sizing:border-box;
                    padding:14px 16px 14px 20px; border-radius:12px;
                    background:var(--card-bg,var(--fg-color,#fff));
                    border:1px solid color-mix(in srgb,var(--c) 24%,var(--border-color));
                    box-shadow:0 1px 2px rgba(15,23,42,.04);
                    cursor:pointer; scroll-snap-align:start;
                    transition:transform .25s,box-shadow .25s,border-color .25s;
                    animation:ld-rise .45s ease both;
                }

                .ld-card::before {
                    content:""; position:absolute; inset:0 auto 0 0;
                    width:4px; background:var(--c);
                }

                .ld-card:hover {
                    transform:translateY(-2px); border-color:var(--c);
                    box-shadow:0 10px 22px -10px color-mix(in srgb,var(--c) 45%,transparent);
                }

                .ld-card.active {
                    border-color:var(--c);
                    box-shadow:0 0 0 2px color-mix(in srgb,var(--c) 35%,transparent);
                }

                .ld-top { display:contents; }

                .ld-icon {
                    grid-column:1; grid-row:1/span 4;
                    width:42px; height:42px; border-radius:12px;
                    display:grid; place-items:center; color:var(--c);
                    background:color-mix(in srgb,var(--c) 16%,transparent);
                }

                .ld-dashboard .ld-icon svg {
                    width:20px; height:20px; max-width:20px;
                    max-height:20px; fill:none; stroke:currentColor;
                }

                .ld-label {
                    grid-column:2; grid-row:1;
                    font-size:10.5px; font-weight:600;
                    text-transform:uppercase; letter-spacing:.06em;
                    color:var(--text-muted); white-space:nowrap;
                    overflow:hidden; text-overflow:ellipsis;
                }

                .ld-count {
                    grid-column:2; grid-row:2; justify-self:start;
                    font-size:24px; font-weight:800; line-height:1.1;
                    margin:4px 0 2px; color:var(--heading-color);
                    font-variant-numeric:tabular-nums;
                }

                .ld-tag {
                    grid-column:2; grid-row:2; justify-self:end;
                    font-size:8px; font-weight:700; text-transform:uppercase;
                    padding:2px 6px; border-radius:999px; color:var(--c);
                    background:color-mix(in srgb,var(--c) 14%,transparent);
                }

                .ld-bar {
                    grid-column:2; grid-row:3; height:4px;
                    border-radius:999px; margin-top:6px; overflow:hidden;
                    background:color-mix(in srgb,var(--c) 14%,transparent);
                }

                .ld-bar span {
                    display:block; height:100%; width:0;
                    border-radius:999px; background:var(--c);
                    transition:width .9s ease;
                }

                .ld-foot {
                    grid-column:2; grid-row:4; font-size:10px;
                    color:var(--text-muted); margin-top:4px;
                    white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
                }

                .ld-urgent .ld-icon { animation:ld-pulse 1.8s infinite; }
                .ld-loading .ld-grid { opacity:.5; pointer-events:none; }
                .ld-error { font-size:12px; color:var(--text-muted); }
                .ld-error:empty { display:none; }

                @keyframes ld-rise {
                    from { opacity:0; transform:translateY(10px); }
                    to { opacity:1; transform:none; }
                }

                @keyframes ld-pulse {
                    0% { box-shadow:0 0 0 0 color-mix(in srgb,var(--c) 45%,transparent); }
                    100% { box-shadow:0 0 0 9px transparent; }
                }

                @media(max-width:768px) {
                    .ld-dashboard { margin:10px 6px 16px; }
                    .ld-card { flex-basis:240px; padding:12px 14px; column-gap:10px; }
                    .ld-count { font-size:22px; }
                }

                @media(prefers-reduced-motion:reduce) {
                    .ld-card,.ld-icon { animation:none!important; transition:none; }
                    .ld-grid { scroll-behavior:auto; }
                }
            `
        }).appendTo("head");
    }


    // Dashboard Cards

    function get_cards(data) {
        const total = num(data.total);
        const statuses = data.statuses || {};
        const potential = data.lead_potential || {};
        const followups = data.followups || {};

        const cards = [{
            type: "all", key: "ALL", label: "Total Leads",
            count: total, color: "#6366f1", icon: "layers",
            pct: total ? 100 : 0
        }];

        POTENTIAL.forEach(([key, color, icon, tag]) => {
            cards.push({
                type: "potential", key, label: `${key} Leads`,
                count: num(potential[key]), color, icon, tag
            });
        });

        FOLLOWUPS.forEach(([key, label, color, icon]) => {
            const count = (followups[key] || []).length;
            if (!count) return;

            cards.push({
                type: "followup", key, label, count, color, icon,
                urgent: key === "overdue", tag: "Follow-up"
            });
        });

        [...new Set([...Object.keys(STATUS), ...Object.keys(statuses)])]
            .forEach(key => {
                const count = num(statuses[key]);
                if (!count) return;

                const [, color, icon] = STATUS[key] || ["gray", "#64748b", "user"];

                cards.push({
                    type: "status", key, label: key, count, color, icon,
                    pct: total ? Math.round(count / total * 100) : 0
                });
            });

        return cards;
    }


    // Card Template

    function card_html(c, i) {
        return `
            <div class="ld-card ${c.urgent ? "ld-urgent" : ""}"
                 data-type="${esc(c.type)}" data-key="${esc(c.key)}"
                 style="--c:${c.color};animation-delay:${i * 45}ms">

                <div class="ld-top">
                    <div class="ld-icon">${svg(c.icon)}</div>
                    ${c.tag ? `<span class="ld-tag">${esc(__(c.tag))}</span>` : ""}
                </div>

                <div class="ld-count" data-to="${c.count}">0</div>
                <div class="ld-label">${esc(__(c.label))}</div>

                ${c.pct !== undefined
                    ? `<div class="ld-bar"><span data-w="${c.pct}"></span></div>
                       <div class="ld-foot">${c.pct}% ${__("of total")}</div>`
                    : `<div class="ld-foot">${__("Needs your attention")}</div>`}
            </div>`;
    }


    // Count Animation

    function animate_count(el, target) {
        if (window.matchMedia("(prefers-reduced-motion:reduce)").matches) {
            el.textContent = target.toLocaleString();
            return;
        }

        const start = performance.now();

        function frame(now) {
            if (!el.isConnected) return;

            const p = Math.min((now - start) / 700, 1);
            el.textContent = Math.round(
                target * (1 - Math.pow(1 - p, 3))
            ).toLocaleString();

            if (p < 1) requestAnimationFrame(frame);
        }

        requestAnimationFrame(frame);
    }


    // Dashboard

    function init_dashboard(listview) {
        const main = $(listview.page.main);
        if (main.find(".ld-dashboard").length) return;

        const dashboard = $(`
            <div class="ld-dashboard">
                
                <div class="ld-grid"></div>
                <div class="ld-error"></div>
            </div>
        `).prependTo(main);

        const grid = dashboard.find(".ld-grid");
        const error = dashboard.find(".ld-error");

        let followups = {}, active = null, loading = false;

        function highlight() {
            grid.find(".ld-card").removeClass("active").filter(function () {
                return active && $(this).attr("data-type") === active.type
                    && $(this).attr("data-key") === active.key;
            }).addClass("active");

            dashboard.find(".ld-clear").toggle(!!active);
        }

        // Load Dashboard

        function load_dashboard() {
            if (loading) return;

            loading = true;
            dashboard.addClass("ld-loading");
            error.empty();

            const finish = () => {
                loading = false;
                dashboard.removeClass("ld-loading");
            };

            frappe.call({
                method: API,

                callback(r) {
                    try {
                        if (!r.message) {
                            error.text(__("Unable to load Lead dashboard."));
                            return;
                        }

                        followups = r.message.followups || {};
                        grid.html(get_cards(r.message).map(card_html).join(""));

                        grid.find(".ld-count").each(function () {
                            animate_count(this, num($(this).attr("data-to")));
                        });

                        requestAnimationFrame(() => {
                            grid.find(".ld-bar span").each(function () {
                                $(this).css("width", $(this).attr("data-w") + "%");
                            });
                        });

                        highlight();
                    } finally {
                        finish();
                    }
                },

                error() {
                    finish();
                    error.text(__("Failed to load Lead dashboard counts."));
                },

                always: finish
            });
        }

        // Dashboard Filters

        function reset_filters() {
            ["status", "name", "custom_lead_potential"].forEach(field => {
                listview.filter_area.remove(field);
            });
        }

        function clear_all() {
            active = null;
            reset_filters();
            highlight();
            listview.refresh();
        }

        dashboard.on("click", ".ld-clear", clear_all);

        dashboard.on("click", ".ld-card", function () {
            const card = $(this);
            const type = card.attr("data-type");
            const key = card.attr("data-key");

            if (card.hasClass("active")) return clear_all();

            active = { type, key };
            reset_filters();
            highlight();

            if (type === "status") {
                listview.filter_area.add([["Lead", "status", "=", key]]);
            } else if (type === "potential") {
                listview.filter_area.add([["Lead", "custom_lead_potential", "=", key]]);
            } else if (type === "followup") {
                const names = followups[key] || [];
                if (!names.length) return clear_all();

                listview.filter_area.add([["Lead", "name", "in", names.join(",")]]);
            } else {
                listview.refresh();
            }
        });

        // Navigation and Refresh

        dashboard.on("click", ".ld-prev, .ld-next", function () {
            grid[0].scrollBy({
                left: $(this).hasClass("ld-prev") ? -340 : 340,
                behavior: "smooth"
            });
        });

        listview.page.add_inner_button(__("Refresh Dashboard"), load_dashboard);
        init_bulk_update(listview, load_dashboard);
        load_dashboard();
    }


    function init_bulk_update(listview, refresh_dashboard) {
        // const allowed_roles = ["marketing Head", "Marketing user"];
        // if (!allowed_roles.some(role => frappe.user_roles.includes(role))) return;

        let opening = false;

        const update_btn = listview.page.add_inner_button(__("Update"), async () => {
            if (opening) return;

            const names = [...new Set(listview.get_checked_items(true))];
            if (!names.length) {
                frappe.msgprint(__("Select at least one Lead."));
                return;
            }

            opening = true;
            try {
                const config = await frappe.xcall(BULK_UPDATE_API + ".get_config", {
                    doctype: "Lead"
                });

                if (names.length > config.max_records) {
                    frappe.msgprint(__("Select up to {0} Leads at a time.", [
                        config.max_records
                    ]));
                    return;
                }

                if (!config.fields.length) {
                    frappe.msgprint(__("No editable dropdown fields are available."));
                    return;
                }

                show_bulk_update_dialog(listview, names, config.fields, refresh_dashboard);
            } finally {
                opening = false;
            }
        });

        update_btn.css({
            background: "#059669",
            color: "#ffffff",
            border: "none",
            fontWeight: "600"
        });
    }

    function show_bulk_update_dialog(listview, names, definitions, refresh_dashboard) {
        const fields = [{
            fieldtype: "HTML",
            fieldname: "update_help",
            options: `<p class="text-muted">${esc(__("Select the fields you want to change, then choose their new values."))}</p>`
        }, { fieldtype: "Section Break" }];
        let dialog;
        let submitting = false;

        for (const [index, df] of definitions.entries()) {
            if (definitions.length > 3 && index === Math.ceil(definitions.length / 2)) {
                fields.push({ fieldtype: "Column Break" });
            }

            const check = "apply_" + df.fieldname;
            const value = "value_" + df.fieldname;

            const is_multi = df.fieldtype === "MultiSelectList";
            const value_field = {
                fieldname: value,
                fieldtype: df.fieldtype,
                label: is_multi ? __("Add {0}", [df.label]) : __("New {0}", [df.label]),
                hidden: 1
            };

            if (is_multi) {
                value_field.description = __("Selected users will be added. Existing users will remain.");
                value_field.get_data = txt => {
                    const query = String(txt || "").toLowerCase();
                    return df.options
                        .filter(user => user.toLowerCase().includes(query))
                        .map(user => ({ value: user, description: "" }));
                };
            } else {
                value_field.options = df.fieldtype === "Select"
                    ? ["", ...df.options] : df.options;
            }

            fields.push({
                fieldname: check,
                fieldtype: "Check",
                label: df.label,
                default: 0,
                onchange() {
                    if (!dialog) return;
                    const selected = Boolean(Number(dialog.get_value(check)));
                    const control = dialog.fields_dict[value];
                    control.df.hidden = !selected;
                    control.df.reqd = selected;
                    control.refresh();
                }
            }, value_field);
        }

        dialog = new frappe.ui.Dialog({
            title: __("Update {0} Selected Leads", [names.length]),
            size: "large",
            fields,
            primary_action_label: __("Update {0} Leads", [names.length]),
            primary_action(values) {
                if (submitting) return;

                const updates = {};
                for (const df of definitions) {
                    if (!Number(values["apply_" + df.fieldname])) continue;
                    const value = values["value_" + df.fieldname];

                    if (df.fieldtype === "MultiSelectList") {
                        if (!Array.isArray(value) || !value.length) {
                            frappe.msgprint(__("Select at least one user for {0}.", [df.label]));
                            return;
                        }
                        updates[df.fieldname] = [...new Set(value)];
                    } else {
                        if (typeof value !== "string" || !value.trim()) {
                            frappe.msgprint(__("Choose a value for {0}.", [df.label]));
                            return;
                        }
                        updates[df.fieldname] = value;
                    }
                }

                if (!Object.keys(updates).length) {
                    frappe.msgprint(__("Choose at least one field."));
                    return;
                }

                submitting = true;
                dialog.get_primary_btn().prop("disabled", true);

                const reset = () => {
                    submitting = false;
                    dialog.get_primary_btn().prop("disabled", false);
                };

                frappe.confirm(
                    __("Apply the checked fields to {0} selected Leads?", [
                        names.length
                    ]),
                    async () => {
                        try {
                            const result = await frappe.xcall(BULK_UPDATE_API + ".update_records", {
                                doctype: "Lead",
                                names,
                                updates
                            });

                            dialog.hide();
                            frappe.show_alert({
                                message: __("{0} Leads updated, {1} unchanged.", [
                                    result.updated,
                                    result.unchanged
                                ]),
                                indicator: "green"
                            });
                            listview.clear_checked_items?.();
                            listview.refresh();
                            refresh_dashboard();
                        } finally {
                            reset();
                        }
                    },
                    reset
                );
            }
        });

        dialog.show();
    }
})();
