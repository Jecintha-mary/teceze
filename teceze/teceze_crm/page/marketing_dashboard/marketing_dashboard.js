// teceze/teceze_crm/page/marketing_dashboard/marketing_dashboard.js
(() => {
    "use strict";

    const PAGE = "marketing-dashboard";
    const API = "teceze.teceze_crm.page.marketing_dashboard.marketing_dashboard.get_dashboard";
    const COLORS = ["#0d9488", "#6675df", "#d69a35", "#d66e9d", "#318db7", "#8190a8"];
    const FUNNEL_COLORS = {
        leads: COLORS[0], mql: COLORS[1], sal: COLORS[2],
        sql: COLORS[4], converted: "#16a34a"
    };
    const STAGE_COLORS = {
        early: COLORS[5], mql_only: COLORS[1], sal_only: COLORS[2],
        sql_only: COLORS[4], converted: FUNNEL_COLORS.converted,
        disqualified: COLORS[3], archived: "#64748b", other: "#a8a29e"
    };
    const esc = value => frappe.utils.escape_html(String(value ?? ""));
    const num = value => value == null ? "—" : Number(value).toLocaleString();
    const pct = value => value == null ? "—" : Number(value).toLocaleString(undefined, {
        maximumFractionDigits: 1
    }) + "%";
    const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
    const money = value => value == null ? "—" : usd.format(Number(value));
    const compactUsd = new Intl.NumberFormat("en-US", {
        style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2
    });
    const cardMoney = value => value != null && Math.abs(Number(value)) >= 100000
        ? compactUsd.format(Number(value)) : money(value);
    const ratio = (value, total) => total ? 100 * value / total : null;
    const channelName = name => name || __("Unspecified");
    const campaignName = name => name || __("No campaign");
    const shortDate = new Intl.DateTimeFormat("en-GB", {
        day: "numeric", month: "short", timeZone: "UTC"
    });
    const dateLabel = value => shortDate.format(new Date(value + "T00:00:00Z"));

    frappe.pages[PAGE].on_page_load = wrapper => {
        const page = frappe.ui.make_app_page({
            parent: wrapper, title: __("Marketing Dashboard"), single_column: true
        });
        wrapper.__tc_dashboard_cleanup?.();
        wrapper.__tc_dashboard_cleanup = mount(page);
    };

    function mount(page) {
        const root = $('<div class="tc-md"></div>').appendTo($(page.main).empty());
        const charts = new Map();
        const state = { data: null, busy: false, sort: "leads", page: 0 };
        const pageSize = 10;

        root.html(`${STYLE}
            <header class="md-toolbar">
                <div class="md-toolbar-top">
                    <div class="md-period">
                        <span class="md-period-title">Reporting period</span>
                        <span class="md-period-value"></span>
                        <span class="md-message" role="status" aria-live="polite"></span>
                    </div>
                    <div class="md-theme" role="group" aria-label="Dashboard theme">
                        <button type="button" data-theme-mode="auto">Auto</button>
                        <button type="button" data-theme-mode="light">Light</button>
                        <button type="button" data-theme-mode="dark">Dark</button>
                    </div>
                </div>
                <form class="md-filters">
                    <label>From<input class="md-from" type="date" required></label>
                    <label>To<input class="md-to" type="date" required></label>
                    <div class="md-filter-actions">
                        <button class="md-button md-primary" type="submit">Apply</button>
                        <button class="md-button md-secondary md-quarter" type="button">This quarter</button>
                    </div>
                </form>
            </header>
            <div class="md-content" hidden>
                <section class="md-kpis" aria-label="Key metrics"></section>
                <div class="md-grid md-top">
                    ${panel("Lead-to-conversion funnel", "Current stage or later · counts overlap", "funnel")}
                    ${panel("Current lead distribution", "Each lead counted once", "distribution")}
                </div>
                ${panel("Weekly lead acquisition", "Up to 8 weeks · leads and current MQL+", "weekly")}
                <div class="md-grid md-middle">
                    ${panel("Channel performance", "Leads and MQL+ by lead source", "channels")}
                    ${panel("Channel mix", "Distribution of acquired leads", "mix")}
                </div>
                <div class="md-grid md-bottom">
                    <section class="md-panel md-finance" hidden>
                        <div class="md-heading">
                            <h5>Campaign spend by channel</h5>
                            <small>Campaign spend · USD</small>
                        </div>
                        <div class="md-body md-spend"></div>
                        <p class="md-finance-note"></p>
                    </section>
                    ${panel("Campaign MQL conversion", "Top 8 campaigns by MQL rate", "rates")}
                </div>
                <section class="md-panel md-campaign-panel">
                    <div class="md-heading md-table-heading">
                        <div><h5>Campaign performance</h5><small>Campaign channel where available; lead source otherwise</small></div>
                        <div class="md-sort" role="group" aria-label="Sort campaigns">
                            <button type="button" data-sort="leads">Leads</button>
                            <button type="button" data-sort="mql_rate">MQL rate</button>
                            <button type="button" data-sort="converted">Converted</button>
                            <button type="button" class="md-financial-sort" data-sort="spend">Spend</button>
                            <button type="button" class="md-financial-sort" data-sort="cpl">Lowest CPL</button>
                        </div>
                    </div>
                    <div class="md-table-wrap"><table>
                        <thead><tr>
                            <th>Campaign</th><th>Channel</th><th>Leads</th><th>MQL+</th>
                            <th>MQL rate</th><th>SAL+</th><th>SQL+</th><th>Converted</th>
                            <th>Spend (USD)</th><th>CPL (USD)</th><th>Pipeline</th><th>ROI</th>
                        </tr></thead>
                        <tbody></tbody><tfoot></tfoot>
                    </table></div>
                    <div class="md-pagination">
                        <span role="status" aria-live="polite"></span>
                        <button type="button" class="md-button md-secondary md-prev">Previous</button>
                        <button type="button" class="md-button md-secondary md-next">Next</button>
                    </div>
                </section>
                <p class="md-finance-status md-note"></p>
                
            </div>`);

        function panel(title, subtitle, key) {
            return `<section class="md-panel">
                <div class="md-heading"><h5>${title}</h5><small>${subtitle}</small></div>
                <div class="md-body md-${key}"></div>
            </section>`;
        }

        const themeKey = "teceze.marketing-dashboard.theme";
        const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
        const modes = ["auto", "light", "dark"];
        let themeMode = "auto";
        try {
            const saved = localStorage.getItem(themeKey);
            if (modes.includes(saved)) themeMode = saved;
        } catch (_) { /* Storage may be disabled. */ }

        function sync_theme() {
            const deskTheme = [document.documentElement, document.body]
                .map(node => node?.getAttribute("data-theme"))
                .find(value => value === "light" || value === "dark");
            const theme = themeMode !== "auto" ? themeMode
                : deskTheme || (systemTheme.matches ? "dark" : "light");
            root.attr("data-md-theme", theme);
            root.find(".md-theme button").each((_, button) => {
                const active = button.dataset.themeMode === themeMode;
                $(button).toggleClass("active", active).attr("aria-pressed", String(active));
            });
        }

        const themeObserver = new MutationObserver(sync_theme);
        [document.documentElement, document.body].filter(Boolean).forEach(node =>
            themeObserver.observe(node, { attributes: true, attributeFilter: ["data-theme"] }));
        systemTheme.addEventListener("change", sync_theme);
        root.on("click", ".md-theme button", event => {
            const selected = event.currentTarget.dataset.themeMode;
            if (!modes.includes(selected)) return;
            themeMode = selected;
            try { localStorage.setItem(themeKey, selected); } catch (_) { /* Optional persistence. */ }
            sync_theme();
        });
        sync_theme();

        function set_quarter() {
            const today = frappe.datetime.get_today();
            const month = String(Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, "0");
            root.find(".md-from").val(today.slice(0, 4) + "-" + month + "-01");
            root.find(".md-to").val(today);
            root.find("input[type=date]").attr("max", today);
        }

        function render_stats(total, finance) {
            const cards = [
                ["Total leads", num(total.leads), "Acquired in selected period", "＋"],
                ["MQL conversion rate", pct(total.mql_rate), num(total.mql) + " at MQL or beyond", "◎"],
                ["Converted leads", num(total.converted), pct(ratio(total.converted, total.leads)) + " of all leads", "✓"]
            ];
            if (finance) {
                cards.splice(1, 0,
                    ["Marketing spend", cardMoney(finance.spend),
                        num(finance.campaign_count - finance.missing_spend) + " campaigns with recorded spend",
                        "$", money(finance.spend)],
                    ["Blended cost per lead", cardMoney(finance.cpl),
                        num(finance.covered_leads) + " visible linked leads", "÷", money(finance.cpl)]
                );
            } else {
                cards.splice(2, 0, ["SAL or beyond", num(total.sal),
                    pct(ratio(total.sal, total.leads)) + " of all leads", "↗"]);
            }
            root.find(".md-kpis").toggleClass("md-with-finance", Boolean(finance))
                .html(cards.map(([label, value, note, icon, exact], i) =>
                `<article class="md-kpi" style="--accent:${COLORS[i]}">
                    <div class="md-kpi-label"><span>${esc(label)}</span>
                        <span class="md-icon" aria-hidden="true">${esc(icon)}</span></div>
                    <strong title="${esc(exact || value)}">${esc(value)}</strong>
                    <div class="md-kpi-footer">
                        ${exact && exact !== value ? `<span class="md-exact">${esc(exact)}</span>` : ""}
                        <small>${esc(note)}</small>
                    </div>
                </article>`).join(""));
        }

        function render_bars(key, rows, maximum, percent = false) {
            root.find(".md-" + key).html(rows.length ? rows.map((row, i) => {
                const width = maximum ? Math.min(100, Math.max(0, row.value / maximum * 100)) : 0;
                const color = row.color || COLORS[i % COLORS.length];
                return `<div class="md-bar-row">
                    <div class="md-bar-label">
                        <span><i style="background:${color}"></i>${esc(row.label)}</span>
                        <strong>${esc(percent ? pct(row.value) : num(row.value))}</strong>
                    </div>
                    <div class="md-track"><div style="width:${width}%;background:${color}"></div></div>
                    ${row.note ? `<small>${esc(row.note)}</small>` : ""}
                </div>`;
            }).join("") : '<div class="md-empty">No data for this period.</div>');
        }

        function render_donut(key, rows) {
            const total = rows.reduce((sum, row) => sum + Number(row.leads), 0);
            const host = root.find(".md-" + key);
            if (!total) {
                host.html('<div class="md-empty">No leads for this period.</div>');
                return;
            }
            let offset = 0;
            const segments = rows.filter(row => Number(row.leads) > 0).map(row => {
                const start = offset;
                offset += 100 * Number(row.leads) / total;
                return `${row.color} ${start}% ${Math.min(100, offset)}%`;
            });
            host.html(`<div class="md-mix-layout">
                <div class="md-donut" style="--segments:conic-gradient(${segments.join(",")})"
                    role="img" aria-label="${esc(num(total))} total acquired leads">
                    <div class="md-donut-center"><strong>${num(total)}</strong><small>Total leads</small></div>
                </div>
                <div class="md-mix-legend">${rows.map(row =>
                    `<div class="md-mix-row"><i style="background:${row.color}"></i>
                        <span>${esc(row.name)}</span><strong>${num(row.leads)}</strong>
                        <small>${pct(ratio(row.leads, total))}</small></div>`).join("")}</div>
            </div>`);
        }

        function render_mix(channels) {
            let rows = channels.filter(row => Number(row.leads) > 0)
                .sort((a, b) => b.leads - a.leads);
            if (rows.length > COLORS.length) {
                const other = rows.slice(COLORS.length - 1).reduce((sum, row) => sum + Number(row.leads), 0);
                rows = [...rows.slice(0, COLORS.length - 1), { name: "Other", leads: other }];
            }
            render_donut("mix", rows.map((row, i) => ({
                name: channelName(row.name), leads: row.leads, color: COLORS[i]
            })));
        }

        function render_distribution(rows) {
            // Keep core groups visible at zero; show exceptional groups only when present.
            const optional = ["disqualified", "archived", "other"];
            render_donut("distribution", rows.filter(row => !optional.includes(row.key) || row.leads > 0)
                .map(row => ({ ...row, color: STAGE_COLORS[row.key] || STAGE_COLORS.other })));
        }

        // Use Desk's built-in charts, with an accessible data fallback.
        function chart(key, type, labels, datasets, colors) {
            const host = root.find(".md-" + key);
            let entry = charts.get(key);
            if (!entry) {
                host.html('<div class="md-chart"></div><div class="md-chart-fallback" hidden></div>');
                entry = { target: host.find(".md-chart")[0], chart: null, failed: false };
                charts.set(key, entry);
            }
            const fallback = host.find(".md-chart-fallback");
            const hasData = datasets.some(set => set.values.some(value => Number(value) > 0));

            if (!labels.length || !hasData) {
                $(entry.target).hide();
                fallback.prop("hidden", false).html(labels.length
                    ? '<div class="md-empty">All chart values are zero.</div>'
                    : '<div class="md-empty">No data for this period.</div>');
                return;
            }

            // Escape labels because chart libraries may use HTML for tooltips.
            const data = { labels: labels.map(esc), datasets };
            try {
                if (entry.failed || typeof frappe.Chart !== "function") throw new Error("Charts unavailable");
                $(entry.target).show();
                fallback.prop("hidden", true);
                if (entry.chart) {
                    entry.chart.update(data);
                } else {
                    entry.chart = new frappe.Chart(entry.target, {
                        data, type, colors, height: 236, animate: 0,
                        lineOptions: { regionFill: 1, hideDots: 0 },
                        barOptions: { spaceRatio: 0.45 }
                    });
                }
            } catch (error) {
                entry.failed = true;
                $(entry.target).hide();
                fallback.prop("hidden", false).html(`<div class="md-values">${labels.map((label, i) =>
                    `<div><strong>${esc(label)}</strong><span>${datasets.map(set =>
                        esc(set.name) + ": " + esc(num(set.values[i]))).join(" · ")}</span></div>`).join("")}</div>`);
                console.warn("Marketing chart fallback:", key, error);
            }
        }

        function render_table() {
            const { campaigns, totals, finance } = state.data;
            if (!finance && ["spend", "cpl"].includes(state.sort)) state.sort = "leads";
            root.find(".md-financial-sort").prop("hidden", !finance);
            const rows = [...campaigns].sort((a, b) => {
                const left = a[state.sort], right = b[state.sort];
                if (left == null && right != null) return 1;
                if (right == null && left != null) return -1;
                const difference = state.sort === "cpl" ? left - right : right - left;
                return difference || campaignName(a.name).localeCompare(campaignName(b.name));
            });
            const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
            state.page = Math.max(0, Math.min(state.page, pageCount - 1));
            const start = state.page * pageSize;
            const cells = row => `<td>${num(row.leads)}</td><td>${num(row.mql)}</td>
                <td class="md-rate-cell"><span>${pct(row.mql_rate)}</span><div class="md-rate-track" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, Number(row.mql_rate) || 0))}%"></i></div></td><td>${num(row.sal)}</td><td>${num(row.sql)}</td><td>${num(row.converted)}</td>
                <td>${esc(money(row.spend))}</td><td>${esc(money(row.cpl))}</td><td>—</td><td>—</td>`;
            root.find("tbody").html(rows.length ? rows.slice(start, start + pageSize).map(row =>
                `<tr><td class="md-campaign">${esc(campaignName(row.name))}</td>
                    <td><span class="md-channel-pill">${esc(row.campaign_channel || row.channels.map(channelName).join(", ") || __("Unspecified"))}</span></td>${cells(row)}</tr>`).join("")
                : '<tr><td colspan="12" class="md-empty">No campaigns for this period.</td></tr>');
            root.find("tfoot").html(`<tr><th colspan="2">Period totals</th>${cells({
                ...totals, spend: finance?.spend, cpl: finance?.cpl
            })}</tr>`);
            root.find(".md-sort button").each((_, button) => {
                $(button).toggleClass("active", button.dataset.sort === state.sort)
                    .attr("aria-pressed", button.dataset.sort === state.sort);
            });
            root.find(".md-pagination span").text(rows.length ?
                `Showing ${start + 1}–${Math.min(start + pageSize, rows.length)} of ${rows.length} rows · Page ${state.page + 1} of ${pageCount}` : "0 campaigns");
            root.find(".md-prev").prop("disabled", state.page === 0);
            root.find(".md-next").prop("disabled", start + pageSize >= rows.length);
        }

        function render_finance(finance) {
            root.find(".md-finance").prop("hidden", !finance);
            root.find(".md-bottom").toggleClass("md-single", !finance);
            if (!finance) return;

            const labels = finance.channels.map(row => channelName(row.name));
            chart("spend", "bar", labels, [
                { name: "Spend (USD)", values: finance.channels.map(row => row.spend) }
            ], [COLORS[0]]);

            const note = "Spend includes campaigns with zero leads; CPL is undefined when the denominator is zero. "
                + "The date filter is based on Campaign date, not payment or expense posting date.";
            root.find(".md-finance-note").text(note + (finance.missing_spend
                ? " " + num(finance.missing_spend) + " campaign(s) have missing or invalid spend; totals cover known amounts only."
                : ""));
        }

        function render(data) {
            const { totals, weekly, channels, campaigns, finance } = data;
            render_stats(totals, finance);
            render_finance(finance);
            render_bars("funnel", data.funnel.map(row => ({
                label: row.label, value: row.value, color: FUNNEL_COLORS[row.key],
                note: row.key !== "leads" && row.rate_from_previous != null
                    ? pct(row.rate_from_previous) + " of preceding group" : ""
            })), totals.leads);
            render_distribution(data.stage_distribution);

            chart("weekly", "line", weekly.map(row => dateLabel(row.from_date)),
                [{ name: "Leads", values: weekly.map(row => row.leads) },
                 { name: "MQL+", values: weekly.map(row => row.mql) }], COLORS.slice(0, 2));
            // Group by the actual Lead source values.
            const labels = channels.map(row => channelName(row.name));
            chart("channels", "bar", labels, [
                { name: "Leads", values: channels.map(row => row.leads) },
                { name: "MQL+", values: channels.map(row => row.mql) }
            ], COLORS.slice(0, 2));
            render_mix(channels);
            const top = campaigns.filter(row => row.name && row.mql_rate != null)
                .sort((a, b) => b.mql_rate - a.mql_rate || b.leads - a.leads).slice(0, 8);
            render_bars("rates", top.map(row => ({
                label: campaignName(row.name), value: row.mql_rate,
                note: num(row.mql) + " of " + num(row.leads) + " leads"
            })), 100, true);
            root.find(".md-finance-status").text(
                "MQL+, SAL+ and SQL+ include all later qualification stages. "
                + "Pipeline and ROI are unavailable until Opportunity attribution is configured."
            );
            render_table();
        }

        async function load() {
            if (state.busy) return;
            const from_date = root.find(".md-from").val();
            const to_date = root.find(".md-to").val();
            if (!from_date || !to_date || from_date > to_date || to_date > frappe.datetime.get_today()) {
                root.find(".md-message").text("Choose a valid date range ending by today.").attr("data-status", "error");
                return;
            }

            state.busy = true;
            root.find(".md-filters input, .md-filters button").prop("disabled", true);
            root.find(".md-message").text("Loading dashboard…").attr("data-status", "loading");
            root.find(".md-content").attr("aria-busy", "true");
            try {
                const response = await frappe.call({ method: API, type: "POST", args: { from_date, to_date } });
                if (!response.message) throw new Error("Dashboard data unavailable");
                if (!Array.isArray(response.message.funnel) || !Array.isArray(response.message.stage_distribution)) {
                    root.find(".md-content").prop("hidden", true);
                    root.find(".md-message").text("Update the dashboard Python backend first.").attr("data-status", "error");
                    return;
                }
                state.data = response.message;
                state.page = 0;
                root.find(".md-content").prop("hidden", false);
                render(state.data);
                root.find(".md-period-value").text(dateLabel(from_date) + (from_date.slice(0, 4) !== to_date.slice(0, 4) ? " " + from_date.slice(0, 4) : "")
                    + " – " + dateLabel(to_date)
                    + " " + to_date.slice(0, 4));
                root.find(".md-message").text("Updated at " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })).attr("data-status", "success");
            } catch (error) {
                root.find(".md-content").prop("hidden", true);
                root.find(".md-message").text("Could not load the dashboard. Retry.").attr("data-status", "error");
                console.error("Marketing dashboard:", error);
            } finally {
                state.busy = false;
                root.find(".md-content").attr("aria-busy", "false");
                root.find(".md-filters input, .md-filters button").prop("disabled", false);
            }
        }

        root.on("submit", ".md-filters", event => { event.preventDefault(); load(); });
        root.on("click", ".md-quarter", () => { set_quarter(); load(); });
        root.on("click", ".md-sort button", event => {
            if (!state.data) return;
            state.sort = event.currentTarget.dataset.sort;
            state.page = 0;
            render_table();
        });
        root.on("click", ".md-prev, .md-next", event => {
            if (!state.data) return;
            state.page += $(event.currentTarget).hasClass("md-next") ? 1 : -1;
            render_table();
        });
        page.set_primary_action(__("Refresh"), load);
        set_quarter();
        load();
        return () => {
            themeObserver.disconnect();
            systemTheme.removeEventListener("change", sync_theme);
        };
    }

    const STYLE = `<style>
        .tc-md {
            --md-bg:#f2f5f9; --md-card:#fff; --md-text:#172438; --md-muted:#617087;
            --md-border:#dfe6ee; --md-soft:#f3f6fa; --md-track:#e8edf3;
            --md-grid:#e3e9f0; --md-brand:#087b77; --md-on-brand:#fff;
            --md-tooltip:#1b2b40; --md-tooltip-text:#fff;
            --md-shadow:0 2px 7px rgba(25,42,66,.04),0 12px 28px -22px rgba(25,42,66,.24);
            --md-focus:#0d9488;
            color:var(--md-text); background:var(--md-bg); border-radius:16px;
            padding:22px; margin:8px 0 24px; box-sizing:border-box; container-type:inline-size;
            color-scheme:light; font-variant-numeric:tabular-nums;
        }
        .tc-md[data-md-theme=dark] {
            --md-bg:#0c1422; --md-card:#131e2e; --md-text:#ecf2fb; --md-muted:#a1afc3;
            --md-border:#2a394e; --md-soft:#1b293b; --md-track:#243346;
            --md-grid:#2a394b; --md-brand:#36c9bd; --md-on-brand:#062c2b;
            --md-tooltip:#e8f0f9; --md-tooltip-text:#152337;
            --md-shadow:0 4px 12px rgba(0,0,0,.12),0 16px 34px -24px rgba(0,0,0,.35);
            --md-focus:#56d4c9; color-scheme:dark;
        }
        .tc-md *, .tc-md *::before, .tc-md *::after {box-sizing:border-box}
        .tc-md [hidden] {display:none!important}
        .tc-md button,.tc-md input {font:inherit}
        .tc-md button:focus-visible,.tc-md input:focus-visible {outline:2px solid var(--md-focus);outline-offset:2px}
        .tc-md button {cursor:pointer}
        .tc-md button:disabled,.tc-md input:disabled {opacity:.5;cursor:not-allowed}
        .tc-md .md-toolbar {
            display:grid; gap:14px; margin-bottom:18px; padding:16px 18px;
            background:var(--md-card); border:1px solid var(--md-border); border-radius:14px; box-shadow:var(--md-shadow);
        }
        .tc-md .md-toolbar-top,.tc-md .md-filter-actions {display:flex;align-items:center;gap:12px;flex-wrap:wrap}
        .tc-md .md-toolbar-top {justify-content:space-between}
        .tc-md .md-period {display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;min-width:0}
        .tc-md .md-period-title {font-size:12px;color:var(--md-muted);font-weight:500}
        .tc-md .md-period-value {font-size:16px;font-weight:650;color:var(--md-text)}
        .tc-md .md-message {font-size:11px;color:var(--md-muted);display:inline-flex;align-items:center;gap:6px}
        .tc-md .md-message:not(:empty)::before {content:"";width:7px;height:7px;border-radius:50%;background:var(--md-muted);flex:none}
        .tc-md .md-message[data-status=success]::before {background:#10b981}
        .tc-md .md-message[data-status=loading]::before {background:#d69a35}
        .tc-md .md-message[data-status=error]::before {background:#df6272}
        .tc-md .md-theme,.tc-md .md-sort {display:inline-flex;gap:3px;padding:3px;background:var(--md-soft);border:1px solid var(--md-border);border-radius:9px;flex-wrap:wrap}
        .tc-md .md-theme button,.tc-md .md-sort button {
            border:1px solid transparent;border-radius:6px;background:transparent;
            color:var(--md-muted);padding:6px 10px;font-size:11px;font-weight:600;white-space:nowrap;
        }
        .tc-md .md-theme button.active,.tc-md .md-sort button.active {
            background:var(--md-card);border-color:var(--md-border);color:var(--md-text);box-shadow:0 1px 3px rgba(0,0,0,.06)
        }
        .tc-md .md-filters {display:flex;align-items:end;gap:10px;flex-wrap:wrap;margin:0}
        .tc-md .md-filters label {display:grid;gap:5px;margin:0;font-size:11px;font-weight:600;color:var(--md-muted)}
        .tc-md .md-filters input {
            height:36px;padding:5px 10px;border:1px solid var(--md-border);border-radius:8px;
            background:var(--md-card);color:var(--md-text);min-width:140px;max-width:100%;
        }
        .tc-md .md-button {height:36px;padding:0 14px;border-radius:8px;border:1px solid transparent;font-size:12px;font-weight:600;white-space:nowrap}
        .tc-md .md-primary {background:var(--md-brand);color:var(--md-on-brand)}
        .tc-md .md-secondary {background:var(--md-card);color:var(--md-text);border-color:var(--md-border)}
        .tc-md .md-button:hover:not(:disabled) {filter:brightness(.96)}
        .tc-md .md-content {display:grid;gap:16px}
        .tc-md .md-content[aria-busy=true] {opacity:.62;pointer-events:none}
        .tc-md .md-kpis {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
        .tc-md .md-kpis.md-with-finance {grid-template-columns:repeat(5,minmax(0,1fr))}
        .tc-md .md-kpi,.tc-md .md-panel {
            min-width:0;background:var(--md-card);border:1px solid var(--md-border);border-radius:14px;
            box-shadow:var(--md-shadow);
        }
        .tc-md .md-kpi {display:flex;flex-direction:column;gap:9px;padding:16px 18px;min-height:144px;position:relative;overflow:hidden}
        .tc-md .md-kpi-label {display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
        .tc-md .md-kpi-label>span:first-child {color:var(--md-muted);font-size:12px;font-weight:600;line-height:1.3}
        .tc-md .md-icon {
            display:grid;place-items:center;width:32px;height:32px;flex:none;border-radius:9px;
            color:var(--accent);background:var(--md-soft);background:color-mix(in srgb,var(--accent) 13%,var(--md-card));
            font-size:20px;font-weight:650;
        }
        .tc-md .md-kpi>strong {color:var(--md-text);font-size:clamp(23px,2.2cqi,33px);font-weight:680;line-height:1.15;letter-spacing:-.8px;overflow-wrap:anywhere}
        .tc-md .md-kpi-footer {display:grid;gap:3px;margin-top:auto}
        .tc-md .md-exact {font-size:11px;font-weight:600;color:var(--md-text)}
        .tc-md small {color:var(--md-muted);font-size:11px;line-height:1.5}
        .tc-md .md-grid {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
        .tc-md .md-top {grid-template-columns:repeat(2,minmax(0,1fr))}
        .tc-md .md-middle {grid-template-columns:minmax(0,1.4fr) minmax(0,1fr)}
        .tc-md .md-bottom.md-single {grid-template-columns:minmax(0,1fr)}
        .tc-md .md-panel {padding:19px;min-width:0}
        .tc-md .md-heading {margin-bottom:16px}
        .tc-md .md-heading h5 {color:var(--md-text);font-size:15px;font-weight:670;letter-spacing:-.2px;margin:0 0 4px;line-height:1.35}
        .tc-md .md-heading small {display:block}
        .tc-md .md-body,.tc-md .md-chart {min-width:0;width:100%;position:relative}
        .tc-md .md-chart {overflow:hidden}
        .tc-md .md-chart svg text {fill:var(--md-muted)!important;font-family:inherit!important;font-size:11px!important}
        .tc-md .md-chart .chart-container .axis line,
        .tc-md .md-chart .chart-container .axis path,
        .tc-md .md-chart .chart-container .line-horizontal,
        .tc-md .md-chart .chart-container .line-vertical,
        .tc-md .md-chart .chart-container .guide-line {stroke:var(--md-grid)!important}
        .tc-md .md-chart .chart-container .stats,.tc-md .md-chart .chart-container .legend {color:var(--md-muted)!important}
        .tc-md .md-chart .graph-svg-tip {background:var(--md-tooltip)!important;color:var(--md-tooltip-text)!important;border:0;border-radius:8px;box-shadow:var(--md-shadow)}
        .tc-md .md-chart .graph-svg-tip * {color:var(--md-tooltip-text)!important}
        .tc-md .md-chart .graph-svg-tip::after {border-top-color:var(--md-tooltip)!important}
        .tc-md .md-funnel {display:grid;gap:13px;padding:1px 0}
        .tc-md .md-bar-row {margin:0 0 13px;min-width:0}
        .tc-md .md-funnel .md-bar-row,.tc-md .md-bar-row:last-child {margin-bottom:0}
        .tc-md .md-bar-label {display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:7px;font-size:12px;line-height:1.35}
        .tc-md .md-bar-label span {display:flex;align-items:center;gap:7px;min-width:0;overflow-wrap:anywhere;color:var(--md-text);font-weight:500}
        .tc-md .md-bar-label i,.tc-md .md-mix-row i {display:block;width:8px;height:8px;flex:none;border-radius:50%}
        .tc-md .md-bar-label strong {font-weight:650;flex:none}
        .tc-md .md-track {height:9px;background:var(--md-track);border-radius:10px;overflow:hidden}
        .tc-md .md-track div {height:100%;border-radius:10px}
        .tc-md .md-bar-row small {display:block;margin-top:5px}
        .tc-md .md-mix-layout {display:grid;grid-template-columns:minmax(130px,.85fr) minmax(0,1fr);align-items:center;gap:18px;min-height:215px}
        .tc-md .md-donut {aspect-ratio:1;max-width:188px;width:100%;margin:auto;border-radius:50%;background:var(--segments);display:grid;place-items:center}
        .tc-md .md-donut-center {display:flex;flex-direction:column;align-items:center;justify-content:center;width:72%;height:72%;border-radius:50%;background:var(--md-card)}
        .tc-md .md-donut-center strong {font-size:26px;letter-spacing:-.5px;line-height:1.2}
        .tc-md .md-donut-center small {color:var(--md-muted)}
        .tc-md .md-mix-legend {display:grid;gap:11px;min-width:0}
        .tc-md .md-mix-row {display:grid;grid-template-columns:8px minmax(0,1fr) auto auto;align-items:center;gap:7px;font-size:11px}
        .tc-md .md-mix-row span {overflow-wrap:anywhere;color:var(--md-text)}
        .tc-md .md-mix-row strong {font-weight:600}
        .tc-md .md-empty {display:grid;place-items:center;min-height:120px;text-align:center;color:var(--md-muted);font-size:12px;padding:20px 10px}
        .tc-md .md-values>div {display:grid;gap:5px;border-bottom:1px solid var(--md-border);padding:9px 0;font-size:12px}
        .tc-md .md-finance-note,.tc-md .md-note {margin:0;color:var(--md-muted);font-size:11px;line-height:1.6}
        .tc-md .md-finance-note {margin-top:8px}
        .tc-md .md-campaign-panel {padding:0;overflow:hidden}
        .tc-md .md-table-heading {padding:19px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0}
        .tc-md .md-table-wrap {overflow-x:auto;border-top:1px solid var(--md-border);border-bottom:1px solid var(--md-border)}
        .tc-md table {width:100%;border-collapse:separate;border-spacing:0;font-size:12px;min-width:975px;color:var(--md-text);margin:0}
        .tc-md th,.tc-md td {padding:12px;border-bottom:1px solid var(--md-border);text-align:left;background:var(--md-card);vertical-align:middle}
        .tc-md thead th,.tc-md tfoot th,.tc-md tfoot td {background:var(--md-soft)}
        .tc-md thead th {font-size:10px;font-weight:650;white-space:nowrap;color:var(--md-muted);letter-spacing:.2px}
        .tc-md tbody tr:hover td {background:var(--md-soft)}
        .tc-md td.md-campaign {font-weight:600;min-width:150px;max-width:220px;overflow-wrap:anywhere}
        .tc-md td:nth-child(2) {max-width:180px;overflow-wrap:anywhere}
        .tc-md .md-channel-pill {display:inline-block;background:var(--md-soft);color:var(--md-muted);padding:4px 8px;border-radius:6px;font-size:10px;font-weight:600;line-height:1.4;overflow-wrap:anywhere}
        .tc-md td:nth-child(n+3),.tc-md th:nth-child(n+3) {text-align:right;white-space:nowrap}
        .tc-md .md-rate-cell {min-width:72px}
        .tc-md .md-rate-track {height:4px;background:var(--md-track);border-radius:5px;overflow:hidden;margin:4px 0 0 auto;width:48px}
        .tc-md .md-rate-track i {display:block;height:100%;background:#0d9488;border-radius:5px}
        .tc-md tfoot td,.tc-md tfoot th {font-weight:650;border-bottom:0}
        .tc-md tfoot td {text-align:right}
        .tc-md .md-pagination {display:flex;align-items:center;gap:8px;padding:13px 19px;flex-wrap:wrap}
        .tc-md .md-pagination span {margin-right:auto;color:var(--md-muted);font-size:11px}
        .tc-md .md-pagination .md-button {height:32px}
        @container (max-width:1300px) {
            .tc-md .md-kpis.md-with-finance {grid-template-columns:repeat(3,minmax(0,1fr))}
        }
        @container (max-width:1100px) {
            .tc-md .md-kpis,.tc-md .md-kpis.md-with-finance {grid-template-columns:repeat(2,minmax(0,1fr))}
            .tc-md .md-kpi>strong {font-size:29px}
        }
        @container (max-width:810px) {
            .tc-md .md-grid {grid-template-columns:minmax(0,1fr)}
        }
        @container (max-width:410px) {
            .tc-md .md-kpis,.tc-md .md-kpis.md-with-finance,.tc-md .md-mix-layout {grid-template-columns:minmax(0,1fr)}
            .tc-md .md-filters label {flex:1 1 120px;min-width:0}
            .tc-md .md-filters input {width:100%;min-width:0}
            .tc-md .md-filter-actions {width:100%;gap:6px}
            .tc-md .md-filter-actions button {flex:1}
        }
        @media(max-width:1100px) {
            .tc-md {padding:15px}
            .tc-md .md-kpis,.tc-md .md-kpis.md-with-finance {grid-template-columns:repeat(2,minmax(0,1fr))}
        }
        @media(max-width:760px) {
            .tc-md {padding:10px;margin:0 0 14px;border-radius:10px}
            .tc-md .md-grid {grid-template-columns:minmax(0,1fr)}
            .tc-md .md-toolbar,.tc-md .md-panel,.tc-md .md-kpi {padding:14px}
            .tc-md .md-campaign-panel {padding:0}
            .tc-md .md-kpi>strong {font-size:24px}
        }
        @media(max-width:410px) {
            .tc-md .md-kpis,.tc-md .md-kpis.md-with-finance,.tc-md .md-mix-layout {grid-template-columns:minmax(0,1fr)}
        }
    </style>`;
})();
