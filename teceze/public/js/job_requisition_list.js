
 // Job Requisition List - KPI Dashboard
 // Design follows the Job Applicant dashboard

(function () {

    const existing = frappe.listview_settings["Job Requisition"] || {};
    const original_onload = existing.onload;
    const original_refresh = existing.refresh;

    frappe.listview_settings["Job Requisition"] = Object.assign(existing, {

        onload: function (listview) {

            if (typeof original_onload === "function") {
                original_onload(listview);
            }

            const page_main = listview.page.main;
            

            // Prevent duplicate dashboard
            if (page_main.find(".jr-dashboard").length) {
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

                check:
                    '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',

                xcircle:
                    '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>',

                users:
                    '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',

                briefcase:
                    '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',

                bullhorn:
                    '<path d="m3 11 18-5v12L3 13v-2z"/><path d="M11.6 16.8a3 3 0 0 1-5.6-1.4"/><path d="M21 12h-3"/>',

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

            if (!document.getElementById("jr-dashboard-styles")) {

                const style = document.createElement("style");

                style.id = "jr-dashboard-styles";

                style.textContent = `

                    .jr-dashboard {
                        margin: 14px 11px 4px;
                    }

                    .jr-header {
                        display: flex;
                        align-items: flex-end;
                        justify-content: space-between;
                        margin-bottom: 12px;
                    }

                    .jr-header h4 {
                        font-size: 17px;
                        font-weight: 700;
                        margin: 0 0 3px;
                        color: var(--heading-color);
                        letter-spacing: -0.01em;
                    }

                    .jr-header p {
                        font-size: 12px;
                        color: var(--text-muted);
                        margin: 0;
                    }

                    .jr-actions {
                        display: flex;
                        align-items: center;
                        gap: 8px;
                    }

                    .jr-nav {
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

                    .jr-nav:hover {
                        color: var(--primary);
                        border-color: var(--primary);
                    }

                    .jr-nav svg {
                        width: 14px;
                        height: 14px;
                        fill: none;
                        stroke: currentColor;
                        stroke-width: 2.4;
                        stroke-linecap: round;
                        stroke-linejoin: round;
                    }

                    /* Default: 6 cards without scrolling */

                    .jr-grid {
                        display: grid;
                        grid-template-columns: repeat(6, minmax(0, 1fr));
                        gap: 12px;
                        padding: 8px 4px 4px;
                    }

                    /* More than 6 cards */

                    .jr-grid.jr-scroll {
                        display: flex;
                        flex-wrap: nowrap;
                        width: 100%;
                        overflow-x: auto;
                        overflow-y: hidden;
                        scroll-snap-type: x proximity;
                        scroll-behavior: smooth;
                        scrollbar-width: thin;
                    }

                    .jr-grid.jr-scroll::-webkit-scrollbar {
                        height: 6px;
                    }

                    .jr-grid.jr-scroll::-webkit-scrollbar-thumb {
                        background: var(--border-color);
                        border-radius: 999px;
                    }

                    /* Card */

                    .jr-card {
                        --c: #3b82f6;

                        min-width: 0;
                        min-height: 88px;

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

                        animation: jr-rise .45s cubic-bezier(.2,.8,.2,1) both;
                    }

                    .jr-grid.jr-scroll .jr-card {
                        flex: 0 0 250px;
                        scroll-snap-align: start;
                    }

                    .jr-card::before {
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

                    .jr-card:hover {
                        transform: translateY(-2px);
                        border-color: var(--c);

                        box-shadow: 0 10px 22px -10px
                            color-mix(in srgb, var(--c) 45%, transparent);
                    }

                    .jr-card.active {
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

                    .jr-icon {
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

                    .jr-icon svg {
                        width: 20px;
                        height: 20px;
                        fill: none;
                        stroke: currentColor;
                        stroke-width: 2;
                        stroke-linecap: round;
                        stroke-linejoin: round;
                    }

                    /* Label */

                    .jr-label {
                        grid-column: 2;
                        grid-row: 1;

                        font-size: 10.5px;
                        font-weight: 600;
                        text-transform: uppercase;
                        letter-spacing: .06em;

                        color: var(--text-muted);

                        white-space: nowrap;
                        overflow: hidden;
                        text-overflow: ellipsis;
                    }

                    /* Count */

                    .jr-count {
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

                    .jr-bar {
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

                    .jr-bar > span {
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

                    .jr-foot {
                        grid-column: 2;
                        grid-row: 4;

                        font-size: 10px;
                        color: var(--text-muted);
                        margin-top: 4px;
                    }

                    @keyframes jr-rise {
                        from {
                            opacity: 0;
                            transform: translateY(10px);
                        }

                        to {
                            opacity: 1;
                            transform: none;
                        }
                    }

                    .jr-loading {
                        opacity: .5;
                        pointer-events: none;
                    }

                    .jr-error {
                        color: var(--text-muted);
                        font-size: 12px;
                        padding: 10px;
                    }

                    /* Tablet */

                    @media (max-width: 1100px) {
                        .jr-grid:not(.jr-scroll) {
                            grid-template-columns: repeat(3, minmax(0, 1fr));
                        }
                    }

                    /* Mobile */

                    @media (max-width: 767px) {
                        .jr-grid:not(.jr-scroll) {
                            grid-template-columns: repeat(2, minmax(0, 1fr));
                            gap: 10px;
                        }

                        .jr-card {
                            padding: 12px 10px 12px 15px;
                            column-gap: 10px;
                        }

                        .jr-header {
                            align-items: flex-start;
                        }
                    }
                    
                    /* =====================================
                       RESPONSIVE KPI CARD FIX
                    ===================================== */
                    
                    
                    .jr-grid {
                    display: grid !important;
                    grid-template-columns: repeat(
                    auto-fit,
                    minmax(min(100%, 185px), 1fr)
                    ) !important;
                    gap: 12px;
                    width: 100%;
                    align-items: stretch;
                    box-sizing: border-box;
                    overflow: visible;
                    }
                    
                    .jr-grid.jr-scroll {
                    display: grid !important;
                    grid-template-columns: repeat(
                    auto-fit,
                    minmax(min(100%, 185px), 1fr)
                    ) !important;
                    overflow: visible;
                    flex-wrap: unset;
                    scroll-snap-type: none;
                    }
                    
                    .jr-card,
                    .jr-grid.jr-scroll .jr-card {
                    width: 100%;
                    min-width: 0;
                    min-height: 116px;
                    height: 100%;
                    flex: unset;
                    box-sizing: border-box;
                    
                    grid-template-columns: 38px minmax(0, 1fr);
                    column-gap: 10px;
                    
                    padding: 14px;
                    overflow: visible;
                    }
                    
                    .jr-icon {
                    width: 38px;
                    height: 38px;
                    }
                    
                    .jr-label {
                    min-width: 0;
                    white-space: normal;
                    overflow: visible;
                    text-overflow: unset;
                    overflow-wrap: anywhere;
                    line-height: 1.35;
                    font-size: clamp(9px, 0.8vw, 10.5px);
                    }
                    
                    .jr-count {
                    min-width: 0;
                    font-size: clamp(19px, 1.8vw, 24px);
                    line-height: 1.25;
                    overflow-wrap: anywhere;
                    }
                    
                    .jr-foot {
                    min-width: 0;
                    white-space: normal;
                    overflow-wrap: anywhere;
                    line-height: 1.4;
                    }
                    
                    .jr-bar {
                    width: 100%;
                    min-width: 0;
                    }
                    
                    @media (max-width: 767px) {
                    .jr-grid,
                    .jr-grid.jr-scroll {
                    grid-template-columns: repeat(
                    auto-fit,
                    minmax(min(100%, 165px), 1fr)
                    ) !important;
                    gap: 10px;
                    }
                    
                    .jr-card,
                    .jr-grid.jr-scroll .jr-card {
                    min-height: 110px;
                    padding: 12px;
                    column-gap: 8px;
                    }
                    }
                    
                    @media (max-width: 380px) {
                    .jr-grid,
                    .jr-grid.jr-scroll {
                    grid-template-columns: 1fr !important;
                    }
                    }
                    
                    .jr-card {
                        border: 1px solid color-mix(
                            in srgb,
                            var(--c) 16%,
                            var(--border-color)
                        );
                    
                        border-radius: 12px;
                    
                        overflow: hidden;
                    
                        box-shadow: 0 1px 3px rgba(15, 23, 42, 0.035);
                    }
                    
                    /* Soft colored left edge */
                    
                    .jr-card::before {
                        content: "";
                        position: absolute;
                        inset: 0 auto 0 0;
                        width: 3px;
                    
                        border-radius: 12px 0 0 12px;
                    
                        background: color-mix(
                            in srgb,
                            var(--c) 65%,
                            transparent
                        );
                    }
                    
                    /* Soft hover effect */
                    
                    .jr-card:hover {
                        transform: translateY(-2px);
                    
                        border-color: color-mix(
                            in srgb,
                            var(--c) 40%,
                            var(--border-color)
                        );
                    
                        box-shadow: 0 5px 14px rgba(15, 23, 42, 0.07);
                    }
                    
                    /* Active card */
                    
                    .jr-card.active {
                        border-color: color-mix(
                            in srgb,
                            var(--c) 55%,
                            var(--border-color)
                        );
                    
                        box-shadow: 0 0 0 1px color-mix(
                            in srgb,
                            var(--c) 18%,
                            transparent
                        );
                    }

                    
                `;

                document.head.appendChild(style);
            }

            // --------------------------------------------------
            // DASHBOARD HTML
            // --------------------------------------------------

            const dashboard = $(`
                <div class="jr-dashboard">

                    <div class="jr-header">

                        <div>
                            <h4>${__("Job Requisition Overview")}</h4>
                            <p>${__("Monitor and track your requisition status")}</p>
                        </div>

                        <div class="jr-actions">

                            <div class="jr-nav jr-prev"
                                title="${__("Previous cards")}">
                                ${svg("left")}
                            </div>

                            <div class="jr-nav jr-next"
                                title="${__("Next cards")}">
                                ${svg("right")}
                            </div>

                        </div>

                    </div>

                    <div class="jr-grid"></div>

                </div>
            `);

            page_main.prepend(dashboard);

            const grid = dashboard.find(".jr-grid");

            // --------------------------------------------------
            // NAVIGATION
            // --------------------------------------------------

            dashboard.on("click", ".jr-prev", function () {
                grid[0].scrollBy({
                    left: -340,
                    behavior: "smooth"
                });
            });

            dashboard.on("click", ".jr-next", function () {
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
                const showProgress = card.pct !== null && card.pct !== undefined;
            
                return `
                    <div class="jr-card"
                        data-type="${card.type}"
                        data-key="${frappe.utils.escape_html(card.key)}"
                        style="--c:${card.color}; animation-delay:${index * 45}ms">
            
                        <div class="jr-icon">
                            ${svg(card.icon)}
                        </div>
            
                        <div class="jr-label">
                            ${frappe.utils.escape_html(__(card.label))}
                        </div>
            
                        <div class="jr-count"
                            data-to="${card.count}">
                            0
                        </div>
            
                        ${showProgress ? `
                            <div class="jr-bar">
                                <span data-w="${card.pct}"></span>
                            </div>
            
                            <div class="jr-foot">
                                ${card.pct}% ${__("of total")}
                            </div>
                        ` : `
                            <div class="jr-foot">
                                ${__("Total requested vacancies")}
                            </div>
                        `}
            
                    </div>
                `;
            }
            // --------------------------------------------------
            // RENDER
            // --------------------------------------------------

            function render(data) {

                const statuses = data.statuses || {};

                const total = Number(data.total || 0);
                const pending = Number(statuses["Pending Approval"] || 0);
                const approved = Number(statuses["Approved"] || 0);
                const rejected = Number(statuses["Rejected"] || 0);

                const totalPositions = Number(data.total_positions || 0);
                // const openingsCreated = Number(data.openings_created || 0);

                const cards = [

                    {
                        type: "all",
                        key: "ALL",
                        label: "Total Requisitions",
                        count: total,
                        color: "#6366f1",
                        icon: "layers",
                        pct: 100
                    },

                    {
                        type: "status",
                        key: "Pending Approval",
                        label: "Pending Approval",
                        count: pending,
                        color: "#f59e0b",
                        icon: "clock",
                        pct: total
                            ? Math.round((pending / total) * 100)
                            : 0
                    },

                    {
                        type: "status",
                        key: "Approved",
                        label: "Approved",
                        count: approved,
                        color: "#22c55e",
                        icon: "check",
                        pct: total
                            ? Math.round((approved / total) * 100)
                            : 0
                    },

                    {
                        type: "status",
                        key: "Rejected",
                        label: "Rejected",
                        count: rejected,
                        color: "#ef4444",
                        icon: "xcircle",
                        pct: total
                            ? Math.round((rejected / total) * 100)
                            : 0
                    },

                    {
                        type: "info",
                        key: "TOTAL_POSITIONS",
                        label: "Total Positions",
                        count: totalPositions,
                        color: "#8b5cf6",
                        icon: "users",
                        pct: null
                    }
                    // ,

                    // {
                    //     type: "info",
                    //     key: "OPENINGS_CREATED",
                    //     label: "Openings Created",
                    //     count: openingsCreated,
                    //     color: "#0ea5e9",
                    //     icon: "briefcase",
                    //     pct: total
                    //         ? Math.min(
                    //             100,
                    //             Math.round((openingsCreated / total) * 100)
                    //         )
                    //         : 0
                    // }

                ];

                grid.html(cards.map(card_html).join(""));

                // More than 6 cards: enable horizontal scrolling
                const hasMoreThanSix = cards.length > 6;

                grid.toggleClass("jr-scroll", hasMoreThanSix);

                dashboard.find(".jr-prev, .jr-next")
                    .toggle(hasMoreThanSix);

                // Animate counts
                grid.find(".jr-count").each(function () {
                    const value = parseInt(
                        $(this).attr("data-to"),
                        10
                    ) || 0;

                    animate_count(this, value);
                });

                // Animate progress bars
                requestAnimationFrame(() => {
                    grid.find(".jr-bar > span").each(function () {
                        const width = $(this).attr("data-w");

                        $(this).css("width", (width || 0) + "%");
                    });
                });
            }

            // --------------------------------------------------
            // LOAD DATA
            // --------------------------------------------------

            function load_dashboard() {

                dashboard.addClass("jr-loading");

                frappe.call({

                    method: "teceze.teceze.overrides.job_requisition.get_job_requisition_kpi_data",

                    callback: function (r) {

                        dashboard.removeClass("jr-loading");

                        if (r.exc || !r.message) {
                            grid.html(`
                                <div class="jr-error">
                                    ${__("Unable to load requisition dashboard.")}
                                </div>
                            `);
                            return;
                        }

                        render(r.message);
                    },

                    error: function () {

                        dashboard.removeClass("jr-loading");

                        grid.html(`
                            <div class="jr-error">
                                ${__("Failed to load dashboard counts.")}
                            </div>
                        `);
                    }

                });
            }

            // --------------------------------------------------
            // FILTERING
            // --------------------------------------------------

            function clear_all() {

                grid.find(".jr-card").removeClass("active");

                listview.filter_area.remove("workflow_state");

                listview.refresh();
            }

            dashboard.on("click", ".jr-card", function () {

                const card = $(this);

                if (card.attr("data-type") === "info") {
                    return;
                }

                if (card.hasClass("active")) {
                    clear_all();
                    return;
                }

                grid.find(".jr-card").removeClass("active");

                card.addClass("active");

                listview.filter_area.remove("workflow_state");

                if (card.attr("data-type") === "status") {

                    listview.filter_area.add([
                        [
                            "Job Requisition",
                            "workflow_state",
                            "=",
                            card.attr("data-key")
                        ]
                    ]);

                }

                listview.refresh();
            });
            
            listview._jr_load_dashboard = load_dashboard;

            load_dashboard();

        },

        // Refresh KPI cards when standard List View Refresh is clicked
        refresh: function (listview) {

            if (typeof original_refresh === "function") {
                original_refresh(listview);
            }

            if (typeof listview._jr_load_dashboard === "function") {
                listview._jr_load_dashboard();
            }

        }

    });

})();