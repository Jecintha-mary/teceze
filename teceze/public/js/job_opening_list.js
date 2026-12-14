/*
 * Job Opening List - KPI Dashboard
 * Design follows the Job Requisition dashboard
 */

(function () {

    const existing = frappe.listview_settings["Job Opening"] || {};
    const original_onload = existing.onload;

    frappe.listview_settings["Job Opening"] = Object.assign(existing, {

        onload: function (listview) {

            if (typeof original_onload === "function") {
                original_onload(listview);
            }

            const page_main = listview.page.main;

            // Prevent duplicate dashboard
            if (page_main.find(".jo-dashboard").length) {
                return;
            }

            // --------------------------------------------------
            // ICONS
            // --------------------------------------------------

            const ICONS = {
                layers:
                    '<path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',

                clock:
                    '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',

                pause:
                    '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',

                users:
                    '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',

                check:
                    '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',

                briefcase:
                    '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',

                left:
                    '<polyline points="15 18 9 12 15 6"/>',

                right:
                    '<polyline points="9 18 15 12 9 6"/>'
            };

            const svg = name =>
                `<svg viewBox="0 0 24 24">${ICONS[name]}</svg>`;

            // --------------------------------------------------
            // CSS
            // --------------------------------------------------

            if (!document.getElementById("jo-dashboard-styles")) {

                const style = document.createElement("style");

                style.id = "jo-dashboard-styles";

                style.textContent = `

                    .jo-dashboard {
                        margin: 14px 11px 4px;
                    }

                    .jo-header {
                        display: flex;
                        align-items: flex-end;
                        justify-content: space-between;
                        margin-bottom: 12px;
                    }

                    .jo-header h4 {
                        font-size: 17px;
                        font-weight: 700;
                        margin: 0 0 3px;
                        color: var(--heading-color);
                        letter-spacing: -0.01em;
                    }

                    .jo-header p {
                        font-size: 12px;
                        color: var(--text-muted);
                        margin: 0;
                    }

                    .jo-actions {
                        display: flex;
                        align-items: center;
                        gap: 8px;
                    }

                    .jo-nav {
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

                    .jo-nav:hover {
                        color: var(--primary);
                        border-color: var(--primary);
                    }

                    .jo-nav svg {
                        width: 14px;
                        height: 14px;
                        fill: none;
                        stroke: currentColor;
                        stroke-width: 2.4;
                        stroke-linecap: round;
                        stroke-linejoin: round;
                    }

                    /* Default: 6 cards without scrolling */

                    
                    .jo-grid {
                        display: grid;
                        grid-template-columns: repeat(
                            auto-fit,
                            minmax(min(100%, 190px), 1fr)
                        );
                        gap: 12px;
                        padding: 8px 4px 4px;
                        width: 100%;
                        box-sizing: border-box;
                    }

                    /* More than 6 cards */

                    .jo-grid.jo-scroll {
                        display: flex;
                        flex-wrap: nowrap;
                        width: 100%;
                        overflow-x: auto;
                        overflow-y: hidden;
                        scroll-snap-type: x proximity;
                        scroll-behavior: smooth;
                        scrollbar-width: thin;
                    }

                    .jo-grid.jo-scroll::-webkit-scrollbar {
                        height: 6px;
                    }

                    .jo-grid.jo-scroll::-webkit-scrollbar-thumb {
                        background: var(--border-color);
                        border-radius: 999px;
                    }

                    /* Card */

                    .jo-card {
                         --c: #3b82f6;
                    
                         min-width: 0;
                         min-height: 100px;
                    
                         display: grid;

                        grid-template-columns: 42px minmax(0, 1fr);
                        column-gap: 14px;
                        align-items: center;

                        position: relative;
                        overflow: hidden;
                        isolation: isolate;

                        border-radius: 12px;
                        padding: 14px 16px 14px 20px;

                        cursor: pointer;

                        border: 1px solid color-mix(
                            in srgb,
                            var(--c) 24%,
                            var(--border-color)
                        );

                        box-shadow: 0 1px 2px rgba(15, 23, 42, .04);

                        transition:
                            transform .25s cubic-bezier(.2,.8,.2,1),
                            box-shadow .25s ease,
                            border-color .25s ease;

                        animation: jo-rise .45s cubic-bezier(.2,.8,.2,1) both;
                    }

                    .jo-grid.jo-scroll .jo-card {
                        flex: 0 0 250px;
                        scroll-snap-align: start;
                    }

                    .jo-card::before {
                        content: "";
                        position: absolute;
                        inset: 0 auto 0 0;
                        width: 4px;

                        background: linear-gradient(
                            180deg,
                            var(--c),
                            color-mix(in srgb, var(--c) 35%, transparent)
                        );
                    }

                    .jo-card:hover {
                        transform: translateY(-2px);
                        border-color: var(--c);

                        box-shadow: 0 10px 22px -10px
                            color-mix(in srgb, var(--c) 45%, transparent);
                    }

                    .jo-card.active {
                        border-color: var(--c);

                        box-shadow:
                            0 0 0 2px color-mix(
                                in srgb,
                                var(--c) 35%,
                                transparent
                            ),
                            0 10px 22px -10px color-mix(
                                in srgb,
                                var(--c) 50%,
                                transparent
                            );
                    }

                    /* Icon */

                    .jo-icon {
                        grid-column: 1;
                        grid-row: 1 / span 4;
                        align-self: center;

                        width: 42px;
                        height: 42px;

                        border-radius: 12px;

                        display: grid;
                        place-items: center;

                        background: color-mix(
                            in srgb,
                            var(--c) 16%,
                            transparent
                        );

                        color: var(--c);
                    }

                    .jo-icon svg {
                        width: 20px;
                        height: 20px;
                        fill: none;
                        stroke: currentColor;
                        stroke-width: 2;
                        stroke-linecap: round;
                        stroke-linejoin: round;
                    }

                    /* Label */

                    
                    .jo-label {
                        grid-column: 2;
                        grid-row: 1;
                    
                        font-size: clamp(10px, 1vw, 12px);
                        font-weight: 600;
                        text-transform: uppercase;
                        letter-spacing: .04em;
                    
                        color: var(--text-muted);
                    
                        white-space: normal;
                        overflow: visible;
                        text-overflow: unset;
                        overflow-wrap: anywhere;
                        word-break: normal;
                        line-height: 1.4;
                    }
                    

                    /* Count */

                    .jo-count {
                        grid-column: 2;
                        grid-row: 2;

                        justify-self: start;

                        font-size: 24px;
                        line-height: 1.1;
                        font-weight: 800;

                        margin: 4px 0 2px;

                        color: var(--heading-color);

                        font-variant-numeric: tabular-nums;
                        letter-spacing: -0.02em;
                    }

                    /* Progress */

                    .jo-bar {
                        grid-column: 2;
                        grid-row: 3;

                        height: 4px;
                        border-radius: 999px;
                        margin-top: 6px;

                        overflow: hidden;

                        background: color-mix(
                            in srgb,
                            var(--c) 14%,
                            transparent
                        );
                    }

                    .jo-bar > span {
                        display: block;
                        height: 100%;
                        border-radius: 999px;
                        width: 0;

                        background: linear-gradient(
                            90deg,
                            var(--c),
                            color-mix(in srgb, var(--c) 60%, #fff)
                        );

                        transition: width .9s cubic-bezier(.2,.8,.2,1);
                    }

                    /* Footer */

                    .jo-foot {
                        grid-column: 2;
                        grid-row: 4;

                        font-size: 10px;
                        color: var(--text-muted);
                        margin-top: 4px;
                    }

                    @keyframes jo-rise {
                        from {
                            opacity: 0;
                            transform: translateY(10px);
                        }

                        to {
                            opacity: 1;
                            transform: none;
                        }
                    }

                    .jo-loading {
                        opacity: .5;
                        pointer-events: none;
                    }

                    .jo-error {
                        color: var(--text-muted);
                        font-size: 12px;
                        padding: 10px;
                    }

                    /* Tablet */

                    @media (max-width: 767px) {
                        .jo-header {
                            align-items: flex-start;
                        }
                    }

                   /* Mobile */

                    @media (max-width: 767px) {
                        .jo-header {
                            align-items: flex-start;
                        }
                    }

                `;

                document.head.appendChild(style);
            }

            // --------------------------------------------------
            // DASHBOARD HTML
            // --------------------------------------------------

            const dashboard = $(`
                <div class="jo-dashboard">

                    <div class="jo-header">

                        <div>
                            <h4>${__("Job Opening Overview")}</h4>
                            <p>${__("Monitor and track your job opening status")}</p>
                        </div>

                        <div class="jo-actions">

                            <div class="jo-nav jo-prev"
                                title="${__("Previous cards")}">
                                ${svg("left")}
                            </div>

                            <div class="jo-nav jo-next"
                                title="${__("Next cards")}">
                                ${svg("right")}
                            </div>

                        </div>

                    </div>

                    <div class="jo-grid"></div>

                </div>
            `);

            page_main.prepend(dashboard);

            const grid = dashboard.find(".jo-grid");

            // --------------------------------------------------
            // NAVIGATION
            // --------------------------------------------------

            dashboard.on("click", ".jo-prev", function () {
                grid[0].scrollBy({
                    left: -340,
                    behavior: "smooth"
                });
            });

            dashboard.on("click", ".jo-next", function () {
                grid[0].scrollBy({
                    left: 340,
                    behavior: "smooth"
                });
            });

            // --------------------------------------------------
            // HELPERS
            // --------------------------------------------------

            function animate_count(element, value) {
                const duration = 700;
                const start = performance.now();

                function frame(now) {
                    const progress = Math.min(
                        (now - start) / duration,
                        1
                    );

                    element.textContent = Math.round(
                        value * (1 - Math.pow(1 - progress, 3))
                    ).toLocaleString("en-IN");

                    if (progress < 1) {
                        requestAnimationFrame(frame);
                    }
                }

                requestAnimationFrame(frame);
            }

            function card_html(card, index) {
                const showProgress =
                    card.pct !== null && card.pct !== undefined;

                return `
                    <div class="jo-card"
                        data-type="${card.type}"
                        data-key="${frappe.utils.escape_html(card.key)}"
                        style="--c:${card.color}; animation-delay:${index * 45}ms">

                        <div class="jo-icon">
                            ${svg(card.icon)}
                        </div>

                        <div class="jo-label"
                            title="${frappe.utils.escape_html(__(card.label))}">
                            ${frappe.utils.escape_html(__(card.label))}
                        </div>

                        <div class="jo-count"
                            data-to="${card.count}">
                            0
                        </div>

                        ${showProgress ? `
                            <div class="jo-bar">
                                <span data-w="${card.pct}"></span>
                            </div>

                            <div class="jo-foot">
                                ${card.pct}% ${__("of total")}
                            </div>
                        ` : `
                            <div class="jo-foot">
                                ${__("Vacancy information")}
                            </div>
                        `}

                    </div>
                `;
            }

            // --------------------------------------------------
            // RENDER
            // --------------------------------------------------

            function render(data) {

                const total = Number(data.total_openings || 0);
                const inProgress = Number(data.in_progress || 0);
                const onHold = Number(data.on_hold || 0);

                const totalVacancies = Number(data.total_vacancies || 0);
                const Filled = Number(data.filled || 0);
                // const remainingVacancies = Number(data.remaining_vacancies || 0);

                const cards = [

                    {
                        type: "all",
                        key: "ALL",
                        label: "Total Job Openings",
                        count: total,
                        color: "#6366f1",
                        icon: "layers",
                        pct: 100
                    },

                    {
                        type: "status",
                        key: "In Progress",
                        label: "In Progress",
                        count: inProgress,
                        color: "#22c55e",
                        icon: "clock",
                        pct: total
                            ? Math.round((inProgress / total) * 100)
                            : 0
                    },

                    {
                        type: "status",
                        key: "On Hold",
                        label: "On Hold",
                        count: onHold,
                        color: "#f59e0b",
                        icon: "pause",
                        pct: total
                            ? Math.round((onHold / total) * 100)
                            : 0
                    },
                    {
                        type: "status",
                        key: "Filled",
                        label: "Filled",
                        count: Filled,
                        color: "#22c55e",
                        icon: "check",
                        pct: total
                            ? Math.round((Filled / total) * 100)
                            : 0
                    },

                    {
                        type: "info",
                        key: "TOTAL_VACANCIES",
                        label: "Total Vacancies",
                        count: totalVacancies,
                        color: "#8b5cf6",
                        icon: "users",
                        pct: null
                    }
                    // ,

                    // {
                    //     type: "info",
                    //     key: "REMAINING_VACANCIES",
                    //     label: "Remaining Vacancies",
                    //     count: remainingVacancies,
                    //     color: "#A45A36",
                    //     icon: "briefcase",
                    //     pct: totalVacancies
                    //         ? Math.max(
                    //             0,
                    //             Math.round((remainingVacancies / totalVacancies) * 100)
                    //         )
                    //         : 0
                    // }

                ];

                grid.html(cards.map(card_html).join(""));

                // More than 6 cards: enable horizontal scrolling
                const hasMoreThanSix = cards.length > 6;

                grid.toggleClass("jo-scroll", hasMoreThanSix);

                dashboard.find(".jo-prev, .jo-next")
                    .toggle(hasMoreThanSix);

                // Animate counts
                grid.find(".jo-count").each(function () {
                    const value = parseInt(
                        $(this).attr("data-to"),
                        10
                    ) || 0;

                    animate_count(this, value);
                });

                // Animate progress bars
                requestAnimationFrame(() => {
                    grid.find(".jo-bar > span").each(function () {
                        const width = $(this).attr("data-w");

                        $(this).css("width", (width || 0) + "%");
                    });
                });
            }

            // --------------------------------------------------
            // LOAD DATA
            // --------------------------------------------------

            function load_dashboard() {

                dashboard.addClass("jo-loading");

                frappe.call({

                    method: "teceze.teceze.overrides.job_opening.get_job_opening_kpi_data",

                    callback: function (r) {

                        dashboard.removeClass("jo-loading");

                        if (r.exc || !r.message) {
                            grid.html(`
                                <div class="jo-error">
                                    ${__("Unable to load Job Opening dashboard.")}
                                </div>
                            `);
                            return;
                        }

                        render(r.message);
                    },

                    error: function () {

                        dashboard.removeClass("jo-loading");

                        grid.html(`
                            <div class="jo-error">
                                ${__("Failed to load Job Opening counts.")}
                            </div>
                        `);
                    }

                });
            }

            // --------------------------------------------------
            // FILTERING
            // --------------------------------------------------

            function clear_all() {

                grid.find(".jo-card").removeClass("active");

                listview.filter_area.remove("status");

                listview.refresh();
            }

            dashboard.on("click", ".jo-card", function () {

                const card = $(this);

                if (card.attr("data-type") === "info") {
                    return;
                }

                if (card.hasClass("active")) {
                    clear_all();
                    return;
                }

                grid.find(".jo-card").removeClass("active");

                card.addClass("active");

                listview.filter_area.remove("status");

                if (card.attr("data-type") === "status") {

                    listview.filter_area.add([
                        [
                            "Job Opening",
                            "status",
                            "=",
                            card.attr("data-key")
                        ]
                    ]);

                }

                listview.refresh();
            });

            // --------------------------------------------------
            // INITIAL LOAD
            // --------------------------------------------------

            load_dashboard();

        }

    });

})();