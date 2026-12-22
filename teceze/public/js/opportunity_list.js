// apps/teceze/teceze/public/js/opportunity_list.js

(function () {
    "use strict";

    // Configuration

    const API =
        "teceze.teceze.overrides.opportunity.get_opportunity_dashboard";

    // Fixed column order for all users
    const COLUMN_ORDER = [
        "name", // ID (first column)
        "custom_created" ,
        "status",
         "opportunity_owner",
        "custom_requirement_title",
         "custom_region",
         "custom_service_vertical",
         "probability",
        "opportunity_amount",
        "custom_usd_value",
        "custom_stages",
      
    ];

    const CLOSED = ["Converted", "Lost", "Closed"];

    const STATE_COLORS = {
        "Draft": "#64748b",
        "Preparing Quotation": "#3b82f6",
        "Presales Assessment": "#8b5cf6"
    };

    const PALETTE = [
        "#0ea5e9", "#f59e0b", "#10b981",
        "#ec4899", "#14b8a6", "#f97316",
        "#6366f1", "#84cc16"
    ];

    const ICONS = {
        layers: '<path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
        wallet: '<path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v12a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/>',
        target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
        left: '<polyline points="15 18 9 12 15 6"/>',
        right: '<polyline points="9 18 15 12 9 6"/>'
    };

    const svg = name =>
        `<svg viewBox="0 0 24 24">${ICONS[name] || ICONS.target}</svg>`;

    const esc = value =>
        frappe.utils.escape_html(String(value ?? ""));

    // Helpers

    function currency_symbol() {
        const currency =
            frappe.boot?.sysdefaults?.currency || "INR";

        if (typeof get_currency_symbol === "function") {
            return get_currency_symbol(currency) || currency;
        }

        return currency === "INR" ? "₹" : currency + " ";
    }

    function compact(value) {
        const number = Number(value) || 0;
        const absolute = Math.abs(number);

        const format = (v, suffix) =>
            v.toFixed(2).replace(/\.?0+$/, "") + suffix;

        if (absolute >= 1e7) {
            return format(number / 1e7, " Cr");
        }

        if (absolute >= 1e5) {
            return format(number / 1e5, " L");
        }

        if (absolute >= 1e3) {
            return format(number / 1e3, " K");
        }

        return String(Math.round(number));
    }

    const money = value =>
        currency_symbol() + compact(value);

    function color_for(state, index) {
        return STATE_COLORS[state] ||
            PALETTE[index % PALETTE.length];
    }

    // Reorder existing native columns without changing field permissions.
    function apply_column_order(listview, field_order) {
        const columns = listview?.columns;

        if (!Array.isArray(columns) || !columns.length ||
            !listview.$result?.length ||
            typeof listview.render_header !== "function") {
            return false;
        }

        const rank = new Map(field_order.map((field, index) => [field, index]));
        const fieldname = column =>
            column?.type === "Status" || column?.df?.fieldname === "status_field"
                ? "status"
                : column?.df?.fieldname;

        // Make ID the native subject so it keeps the checkbox and document link.
        let source = columns;
        const subject = columns.find(column => column.type === "Subject");
        const id = columns.find(column =>
            column.type === "Field" && column.df?.fieldname === "name"
        );

        if (field_order[0] === "name" && subject?.df?.fieldname &&
            subject.df.fieldname !== "name" && id) {
            source = [
                { ...id, type: "Subject" },
                ...columns.filter(column => column !== id).map(column =>
                    column === subject ? { ...column, type: "Field" } : column
                )
            ];
        }

        // Keep the subject and unconfigured native columns in place.
        const movable = column =>
            column?.type !== "Subject" && rank.has(fieldname(column));

        const ordered = source.filter(movable).sort(
            (a, b) => rank.get(fieldname(a)) - rank.get(fieldname(b))
        );

        let index = 0;
        const next = source.map(column =>
            movable(column) ? ordered[index++] : column
        );

        if (next.every((column, i) => column === columns[i])) return false;

        listview.columns = next;

        try {
            listview.render_header(true);
            return true;
        } catch (error) {
            listview.columns = columns;
            try {
                listview.render_header(true);
            } catch (_) {
                // The native list will render its original columns.
            }
            console.warn("Could not apply Opportunity column order:", error);
            return false;
        }
    }

    // Dashboard Styles

    function inject_css() {
        if (document.getElementById("op-dashboard-styles")) return;

        const style = document.createElement("style");

        style.id = "op-dashboard-styles";

        style.textContent = `
            .op-dashboard {
                margin: 14px 11px 22px;
                min-width: 0;
                max-width: 100%;
            }

            .op-header {
                display: flex;
                align-items: flex-end;
                justify-content: space-between;
                flex-wrap: wrap;
                gap: 10px;
                margin-bottom: 12px;
            }

            .op-dashboard.is-collapsed .op-header {
                margin-bottom: 0;
            }

            .op-dashboard.is-collapsed .op-grid,
            .op-dashboard.is-collapsed .op-error,
            .op-dashboard.is-collapsed .op-prev,
            .op-dashboard.is-collapsed .op-next {
                display: none;
            }

            .op-toggle {
                display: flex;
                align-items: center;
                gap: 12px;
                flex: 1;
                text-align: left;
                background: transparent;
                border: 0;
                padding: 0;
                color: inherit;
                cursor: pointer;
            }

            .op-toggle > svg {
                width: 16px;
                height: 16px;
                fill: none;
                stroke: currentColor;
                stroke-width: 2;
                flex-shrink: 0;
                transform: rotate(90deg);
            }

            .op-toggle[aria-expanded="true"] > svg {
                transform: rotate(-90deg);
            }

            .op-title {
                display: block;
                font-size: 17px;
                font-weight: 700;
                margin: 0 0 3px;
                color: var(--heading-color);
                letter-spacing: -0.01em;
            }

            .op-subtitle {
                display: block;
                font-size: 12px;
                color: var(--text-muted);
                margin: 0;
            }

            .op-actions {
                display: flex;
                align-items: center;
                gap: 8px;
            }

            .op-clear {
                font-size: 12px;
                font-weight: 600;
                color: var(--primary);
                cursor: pointer;
                display: none;
                margin-right: 4px;
            }

            .op-clear:hover {
                text-decoration: underline;
            }

            .op-nav {
                width: 28px;
                height: 28px;
                border-radius: 9px;
                cursor: pointer;
                display: grid;
                place-items: center;
                background: var(--card-bg);
                color: var(--text-muted);
                border: 1px solid var(--border-color);
                transition: all .2s ease;
            }

            .op-nav:hover {
                color: var(--primary);
                border-color: var(--primary);
            }

            .op-nav svg {
                width: 14px;
                height: 14px;
                fill: none;
                stroke: currentColor;
                stroke-width: 2.4;
                stroke-linecap: round;
                stroke-linejoin: round;
            }

            .op-grid {
                display: flex;
                flex-wrap: nowrap;
                gap: 12px;
                max-width: 100%;
                overflow-x: auto;
                overflow-y: hidden;
                padding: 8px 4px 16px;
                scroll-snap-type: x proximity;
                scroll-behavior: smooth;
                scrollbar-width: thin;
                overscroll-behavior-x: contain;
            }

            .op-grid::-webkit-scrollbar {
                height: 6px;
            }

            .op-grid::-webkit-scrollbar-thumb {
                background: var(--border-color);
                border-radius: 999px;
            }

            .op-card {
                --c: #3b82f6;
                flex: 0 0 270px;
                min-height: 88px;
                display: flex;
                align-items: center;
                gap: 14px;
                position: relative;
                overflow: hidden;
                isolation: isolate;
                border-radius: 12px;
                padding: 14px 16px 14px 20px;
                cursor: pointer;
                scroll-snap-align: start;
                border: 1px solid color-mix(
                    in srgb,
                    var(--c) 24%,
                    var(--border-color)
                );
                box-shadow: 0 1px 2px rgba(15,23,42,.04);
                transition: transform .25s,
                    box-shadow .25s,
                    border-color .25s;
                animation: op-rise .45s ease both;
            }

            .op-card::before {
                content: "";
                position: absolute;
                inset: 0 auto 0 0;
                width: 4px;
            }

            .op-card::after {
                content: "";
                position: absolute;
                z-index: -1;
                width: 120px;
                height: 120px;
                right: -40px;
                top: -50px;
                transition: transform .35s, opacity .35s;
                opacity: .8;
            }

            .op-card:hover {
                transform: translateY(-2px);
                border-color: var(--c);
                box-shadow: 0 10px 22px -10px
                    color-mix(in srgb, var(--c) 45%, transparent);
            }

            .op-card:hover::after {
                transform: scale(1.3);
                opacity: 1;
            }

            .op-card.active {
                border-color: var(--c);
                box-shadow: 0 0 0 2px
                    color-mix(in srgb, var(--c) 35%, transparent);
            }

            .op-icon {
                flex: 0 0 42px;
                width: 42px;
                height: 42px;
                border-radius: 12px;
                display: grid;
                place-items: center;
                background: color-mix(
                    in srgb, var(--c) 16%, transparent
                );
                color: var(--c);
            }

            .op-icon svg {
                width: 20px;
                height: 20px;
                fill: none;
                stroke: currentColor;
                stroke-width: 2;
                stroke-linecap: round;
                stroke-linejoin: round;
            }

            .op-body {
                flex: 1 1 auto;
                min-width: 0;
            }

            .op-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
            }

            .op-label {
                font-size: 10.5px;
                font-weight: 600;
                text-transform: uppercase;
                letter-spacing: .06em;
                color: var(--text-muted);
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            .op-tag {
                flex: none;
                font-size: 8px;
                font-weight: 700;
                letter-spacing: .08em;
                text-transform: uppercase;
                padding: 2px 6px;
                border-radius: 999px;
                color: var(--c);
                background: color-mix(
                    in srgb, var(--c) 14%, transparent
                );
            }

            .op-main {
                display: flex;
                align-items: baseline;
                flex-wrap: wrap;
                gap: 6px 10px;
                margin: 4px 0 2px;
            }

            .op-big {
                font-size: 24px;
                line-height: 1.1;
                font-weight: 800;
                color: var(--heading-color);
                font-variant-numeric: tabular-nums;
                letter-spacing: -0.02em;
                white-space: nowrap;
            }

            .op-value {
                font-size: 12px;
                font-weight: 700;
                color: var(--c);
                white-space: nowrap;
            }

            .op-bar {
                height: 4px;
                border-radius: 999px;
                margin-top: 6px;
                overflow: hidden;
                background: color-mix(
                    in srgb, var(--c) 14%, transparent
                );
            }

            .op-bar > span {
                display: block;
                height: 100%;
                border-radius: 999px;
                width: 0;
                transition: width .9s ease;
            }

            .op-foot {
                font-size: 10px;
                color: var(--text-muted);
                margin-top: 4px;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            .op-loading {
                opacity: .5;
                pointer-events: none;
            }

            .op-error {
                color: var(--text-muted);
                font-size: 12px;
                margin-top: 4px;
            }

            @keyframes op-rise {
                from {
                    opacity: 0;
                    transform: translateY(10px);
                }

                to {
                    opacity: 1;
                    transform: none;
                }
            }

            /* Mobile */

            @media (max-width: 767px) {
                .op-dashboard {
                    margin: 10px 4px 16px;
                }

                .op-header {
                    align-items: flex-start;
                }

                .op-dashboard.is-collapsed .op-header {
                margin-bottom: 0;
            }

            .op-dashboard.is-collapsed .op-grid,
            .op-dashboard.is-collapsed .op-error,
            .op-dashboard.is-collapsed .op-prev,
            .op-dashboard.is-collapsed .op-next {
                display: none;
            }

            .op-toggle {
                display: flex;
                align-items: center;
                gap: 12px;
                flex: 1;
                text-align: left;
                background: transparent;
                border: 0;
                padding: 0;
                color: inherit;
                cursor: pointer;
            }

            .op-toggle > svg {
                width: 16px;
                height: 16px;
                fill: none;
                stroke: currentColor;
                stroke-width: 2;
                flex-shrink: 0;
                transform: rotate(90deg);
            }

            .op-toggle[aria-expanded="true"] > svg {
                transform: rotate(-90deg);
            }

            .op-title {
                display: block;
                    font-size: 15px;
                }

                .op-subtitle {
                display: block;
                    font-size: 11px;
                }

                .op-grid {
                    gap: 8px;
                }

                .op-card {
                    flex: 0 0 250px;
                    max-width: calc(100% - 8px);
                    padding: 12px;
                    gap: 10px;
                }

                .op-icon {
                    flex: 0 0 36px;
                    width: 36px;
                    height: 36px;
                }

                .op-big {
                    font-size: 21px;
                }

                .op-nav {
                    width: 40px;
                    height: 40px;
                }
            }

            @media (prefers-reduced-motion: reduce) {
                .op-card,
                .op-bar > span,
                .op-nav {
                    animation: none;
                    transition: none;
                }

                .op-grid {
                    scroll-behavior: auto;
                }
            }
        `;

        document.head.appendChild(style);
    }

    // Dashboard Initialization

    function init(listview) {

        // Common CRM Design
        $(listview.page.wrapper).closest(".page-container").addClass("lead-lightning");

        const page_main = listview.page.main;

        if (page_main.find(".op-dashboard").length) return;

        inject_css();

        const dashboard = $(`
            <div class="op-dashboard is-collapsed">
                <div class="op-header">
                    <button type="button" class="op-toggle"
                        aria-expanded="false" aria-controls="op-dashboard-content">
                        <span>
                            <span class="op-title">${__("Opportunity Overview")}</span>
                            <span class="op-subtitle">${__("Pipeline value and status-wise breakdown")}</span>
                        </span>
                        ${svg("right")}
                    </button>

                    <div class="op-actions">
                        <a class="op-clear">
                            ${__("Clear filter")}
                        </a>

                        <button type="button"
                            class="op-nav op-prev"
                            aria-label="${__("Previous")}">
                            ${svg("left")}
                        </button>

                        <button type="button"
                            class="op-nav op-next"
                            aria-label="${__("Next")}">
                            ${svg("right")}
                        </button>
                    </div>
                </div>

                <div id="op-dashboard-content" hidden>
                    <div class="op-grid"></div>
                    <div class="op-error" role="status"></div>
                </div>
            </div>
        `);

        page_main.prepend(dashboard);

        const grid = dashboard.find(".op-grid");

        dashboard.on("click", ".op-prev", () => {
            grid[0].scrollBy({
                left: -340,
                behavior: "smooth"
            });
        });

        dashboard.on("click", ".op-next", () => {
            grid[0].scrollBy({
                left: 340,
                behavior: "smooth"
            });
        });

        // Dashboard Cards

        function card_html(card, index) {
            return `
                <div class="op-card"
                    data-type="${esc(card.type)}"
                    data-key="${esc(card.key)}"
                    style="--c:${card.color};
                           animation-delay:${index * 45}ms">

                    <div class="op-icon">
                        ${svg(card.icon)}
                    </div>

                    <div class="op-body">
                        <div class="op-row">
                            <span class="op-label">
                                ${esc(__(card.label))}
                            </span>

                            ${card.tag ? `
                                <span class="op-tag">
                                    ${esc(__(card.tag))}
                                </span>
                            ` : ""}
                        </div>

                        <div class="op-main">
                            <span class="op-big">
                                ${esc(card.big)}
                            </span>

                            ${card.value ? `
                                <span class="op-value">
                                    ${esc(card.value)}
                                </span>
                            ` : ""}
                        </div>

                        ${card.pct !== undefined ? `
                            <div class="op-bar">
                                <span data-w="${card.pct}"></span>
                            </div>
                        ` : ""}

                        <div class="op-foot">
                            ${esc(card.foot || "")}
                        </div>
                    </div>
                </div>
            `;
        }

        function render(data) {
            const total = Number(data.total) || 0;
            const states = data.states || {};
            const cards = [];

            cards.push({
                type: "pipeline",
                key: "PIPELINE",
                label: "Pipeline Value",
                tag: "Open",
                color: "#10b981",
                icon: "wallet",
                big: money(data.pipeline_value),
                foot: `${Number(data.open_count || 0).toLocaleString()} ${__("open opportunities")}`
            });

            if (total > 0) {
                cards.push({
                    type: "all",
                    key: "ALL",
                    label: "Total Opportunities",
                    color: "#6366f1",
                    icon: "layers",
                    big: total.toLocaleString(),
                    foot: `${__("Total value")} ${money(data.total_value)}`
                });
            }

            Object.keys(states)
                .filter(state => states[state].count > 0)
                .sort((a, b) =>
                    states[b].count - states[a].count
                )
                .forEach((state, index) => {
                    const item = states[state];
                    const count = Number(item.count) || 0;
                    const percent = total
                        ? (count / total) * 100
                        : 0;

                    cards.push({
                        type: "state",
                        key: state,
                        label: state,
                        color: color_for(state, index),
                        icon: "target",
                        big: count.toLocaleString(),
                        value: money(item.value),
                        pct: Math.min(100, Math.max(percent, 3)),
                        foot: `${
                            percent > 0 && percent < 1
                                ? "<1"
                                : Math.round(percent)
                        }% ${__("of total")}`
                    });
                });

            const active = grid.find(".op-card.active");
            const activeType = active.attr("data-type");
            const activeKey = active.attr("data-key");

            grid.html(cards.map(card_html).join(""));

            if (activeType !== undefined) {
                grid.find(".op-card").filter(function () {
                    return $(this).attr("data-type") === activeType &&
                        $(this).attr("data-key") === activeKey;
                }).addClass("active");
            }

            requestAnimationFrame(() => {
                grid.find(".op-bar > span").each(function () {
                    $(this).css(
                        "width",
                        $(this).attr("data-w") + "%"
                    );
                });
            });
        }

        // Load Dashboard

        let loading = false;
        let loaded = false;

        async function load_dashboard() {
            if (loading) return;

            loading = true;

            grid.addClass("op-loading");
            dashboard.find(".op-error").empty();

            try {
                const data = await frappe.xcall(API);

                render(data || {});
                loaded = true;
            } catch (error) {
                console.error(
                    "Opportunity dashboard failed:",
                    error
                );

                dashboard.find(".op-error").text(
                    __("Failed to load dashboard.")
                );
            } finally {
                loading = false;
                grid.removeClass("op-loading");
            }
        }

        function set_expanded(expanded) {
            dashboard.toggleClass("is-collapsed", !expanded);
            dashboard.find(".op-toggle").attr("aria-expanded", String(expanded));
            dashboard.find("#op-dashboard-content").prop("hidden", !expanded);
        }

        dashboard.on("click", ".op-toggle", function () {
            const expanded = $(this).attr("aria-expanded") !== "true";
            set_expanded(expanded);

            if (expanded && !loaded) {
                load_dashboard();
            }
        });

        // Dashboard Filters

        function reset_filters() {
            listview.filter_area.remove("workflow_state");
            listview.filter_area.remove("status");
        }

        function clear_all() {
            grid.find(".op-card").removeClass("active");

            dashboard.find(".op-clear").hide();

            reset_filters();

            listview.refresh();
        }

        dashboard.on("click", ".op-clear", clear_all);

        dashboard.on("click", ".op-card", function () {
            const card = $(this);
            const type = card.attr("data-type");
            const key = card.attr("data-key");

            if (card.hasClass("active")) {
                return clear_all();
            }

            grid.find(".op-card").removeClass("active");

            card.addClass("active");

            dashboard.find(".op-clear").show();

            reset_filters();

            if (type === "state") {
                listview.filter_area.add([
                    ["Opportunity", "workflow_state", "=", key]
                ]);
            } else if (type === "pipeline") {
                listview.filter_area.add([
                    ["Opportunity", "status", "not in", CLOSED.join(",")]
                ]);
            } else {
                listview.refresh();
            }
        });

        listview.page.add_inner_button(
            __("Refresh Dashboard"),
            () => {
                set_expanded(true);
                load_dashboard();
            }
        );
    }

    // List View Settings

    const base = frappe.listview_settings["Opportunity"] || {};

    if (!base.__teceze_patched) {
        const base_onload = base.onload;
        const base_before_render = base.before_render;

        frappe.listview_settings["Opportunity"] = Object.assign(base, {
            __teceze_patched: true,

            onload(listview) {
                if (base_onload) {
                    base_onload.call(this, listview);
                }

                apply_column_order(listview, COLUMN_ORDER);
                init(listview);
            },

            before_render(...args) {
                const result = base_before_render?.apply(this, args);
                const listview = args[0]?.doctype === "Opportunity"
                    ? args[0]
                    : window.cur_list;

                if (listview?.doctype === "Opportunity") {
                    apply_column_order(listview, COLUMN_ORDER);
                }

                return result;
            }
        });
    }

    // Fallback Initialization

    let tries = 0;

    const timer = setInterval(() => {
        tries++;

        if (
            window.cur_list &&
            cur_list.doctype === "Opportunity" &&
            cur_list.page?.main
        ) {
            const listview = window.cur_list;
            const reordered = apply_column_order(listview, COLUMN_ORDER);
            init(listview);

            clearInterval(timer);

            // If this script arrived after the first render, refresh rows once.
            if (reordered) listview.refresh();
        } else if (tries > 40) {
            clearInterval(timer);
        }
    }, 250);

})();
