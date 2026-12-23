frappe.pages["sale-pipeline"].on_page_load = function (wrapper) {
    const page = frappe.ui.make_app_page({
        parent: wrapper,
        title: "Sales Pipeline",
        single_column: true
    });

    // INLINE CSS


    const inline_css = `
        .lead-dashboard-root {
            background: #f4f7fb;
            padding: 20px;
            min-height: calc(100vh - 100px);
        }

        .lead-dashboard-root .ld-shell {
            max-width: 1600px;
            margin: 0 auto;
            color: #1d2b40;
        }

        .lead-dashboard-root .ld-topbar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 16px;
            flex-wrap: wrap;
            margin-bottom: 22px;
        }

        .lead-dashboard-root .ld-filters {
            display: flex;
            align-items: center;
            gap: 10px;
            flex-wrap: wrap;
        }

        .lead-dashboard-root .ld-filters select {
            min-width: 220px;
            max-width: 280px;
            border: 1px solid #e1e8f0;
            border-radius: 8px;
            padding: 9px 12px;
            background: #fff;
            color: #34445b;
            font-size: 12px;
            height: 38px;
        }

        .lead-dashboard-root .ld-periods {
            display: flex;
            align-items: center;
            background: #e9eef5;
            padding: 4px;
            border-radius: 10px;
            gap: 3px;
        }

        .lead-dashboard-root .ld-periods button {
            border: 0;
            background: transparent;
            color: #64748b;
            padding: 9px 17px;
            border-radius: 8px;
            font-size: 12px;
            font-weight: 650;
            cursor: pointer;
        }

        .lead-dashboard-root .ld-periods button.active {
            background: #211b59;
            color: #fff;
            box-shadow: 0 2px 6px rgba(25,35,70,.15);
        }

        .lead-dashboard-root .ld-heading {
            display: flex;
            justify-content: space-between;
            align-items: end;
            gap: 12px;
            margin-bottom: 20px;
        }

        .lead-dashboard-root .ld-heading h2 {
            font-size: 26px;
            font-weight: 750;
            letter-spacing: -.6px;
            margin: 0 0 5px;
            color: #17243a;
        }

        .lead-dashboard-root .ld-heading p {
            color: #718096;
            font-size: 13px;
            margin: 0;
        }

        .lead-dashboard-root .ld-date-range {
            color: #8a97a9;
            font-size: 11px;
        }

        .lead-dashboard-root .ld-kpis {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 14px;
            margin-bottom: 16px;
        }

        .lead-dashboard-root .ld-kpi {
            position: relative;
            background: #fff;
            border: 1px solid #e7edf4;
            border-radius: 14px;
            min-height: 116px;
            padding: 18px;
            box-shadow: 0 3px 12px rgba(28,45,75,.035);
        }

        .lead-dashboard-root .ld-kpi-label {
            color: #718096;
            font-size: 11px;
            font-weight: 650;
            letter-spacing: .35px;
            text-transform: uppercase;
        }

        .lead-dashboard-root .ld-kpi-value {
            color: #17243a;
            font-size: 28px;
            font-weight: 760;
            letter-spacing: -.7px;
            line-height: 1.2;
            margin-top: 12px;
        }

        .lead-dashboard-root .ld-kpi-metrics {
            display: flex;
            align-items: flex-end;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: 10px 18px;
            margin-top: 12px;
        }

        .lead-dashboard-root .ld-kpi-metrics .ld-kpi-value {
            margin-top: 0;
        }

        .lead-dashboard-root .ld-kpi-amount {
            min-width: 0;
            flex: 0 1 auto;
            text-align: right;
            margin-left: auto;
        }

        .lead-dashboard-root .ld-kpi-amount-label {
            color: #718096;
            font-size: 11px;
            margin-bottom: 4px;
        }

        .lead-dashboard-root .ld-kpi-amount-value {
            color: #078f83;
            font-size: clamp(16px, 1.6vw, 24px);
            font-weight: 750;
            font-variant-numeric: tabular-nums;
            line-height: 1.2;
            overflow-wrap: anywhere;
        }

        .lead-dashboard-root .ld-panel {
            background: #fff;
            border: 1px solid #e7edf4;
            border-radius: 14px;
            padding: 18px;
            margin-bottom: 16px;
            box-shadow: 0 3px 12px rgba(28,45,75,.025);
            min-width: 0;
        }

        .lead-dashboard-root .ld-panel-heading {
            display: flex;
            align-items: start;
            justify-content: space-between;
            margin-bottom: 12px;
        }

        .lead-dashboard-root .ld-panel-heading h3 {
            font-size: 15px;
            font-weight: 700;
            color: #203047;
            margin: 0 0 5px;
        }

        .lead-dashboard-root .ld-panel-heading p {
            font-size: 11px;
            color: #8794a7;
            margin: 0;
        }

        .lead-dashboard-root .ld-chart {
            width: 100%;
            height: 270px;
        }

        .lead-dashboard-root .ld-grid-two {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 14px;
        }

        .lead-dashboard-root .ld-table-panel {
            padding: 18px 0 0;
            overflow: hidden;
        }

        .lead-dashboard-root .ld-table-panel .ld-panel-heading {
            padding: 0 18px;
        }

        .lead-dashboard-root .ld-table-wrap {
            overflow-x: auto;
        }

        .lead-dashboard-root .ld-table {
            width: 100%;
            border-collapse: collapse;
            min-width: 640px;
        }

        .lead-dashboard-root .ld-table th {
            background: #f7f9fc;
            color: #6d7b90;
            font-size: 10px;
            font-weight: 700;
            text-align: left;
            padding: 13px 16px;
            white-space: nowrap;
        }

        .lead-dashboard-root .ld-table td {
            color: #34445b;
            font-size: 12px;
            font-weight: 500;
            padding: 14px 16px;
            border-top: 1px solid #edf1f5;
            white-space: nowrap;
        }

        .lead-dashboard-root .ld-table tbody tr:hover {
            background: #fbfcfe;
        }

        .lead-dashboard-root .ld-table a {
            color: #078f9a;
            font-weight: 650;
        }

        .lead-dashboard-root .ld-status-table {
            min-width: 0;
            font-variant-numeric: tabular-nums;
        }

        .lead-dashboard-root .ld-status-table th,
        .lead-dashboard-root .ld-status-table td {
            padding: 11px 8px;
        }

        .lead-dashboard-root .ld-status-table td:nth-child(n+2),
        .lead-dashboard-root .ld-status-table th:nth-child(n+2) {
            text-align: right;
        }

        .lead-dashboard-root .ld-status-table td:first-child {
            white-space: normal;
            overflow-wrap: anywhere;
        }

        .lead-dashboard-root .ld-status-table td:last-child {
            font-weight: 700;
            color: #17243a;
        }

        .lead-dashboard-root .ld-status-dot {
            display: inline-block;
            width: 9px;
            height: 9px;
            border-radius: 50%;
            margin-right: 7px;
            vertical-align: 1px;
        }

        .lead-dashboard-root .ld-status-total td {
            background: #f7f9fc;
            font-weight: 700;
        }

        .lead-dashboard-root .ld-status-note {
            display: block;
            font-size: 10px;
            font-weight: 400;
            color: #8794a7;
            margin-top: 3px;
        }

        .lead-dashboard-root .ld-status-amount {
            white-space: nowrap;
        }

        .lead-dashboard-root .ld-status-breakdown {
            overflow-x: auto;
        }

        .lead-dashboard-root .ld-pill {
            display: inline-block;
            background: #e8f8f2;
            color: #07966b;
            padding: 5px 9px;
            border-radius: 6px;
            font-size: 10px;
            font-weight: 700;
        }

        .lead-dashboard-root .ld-empty {
            text-align: center;
            color: #8a97a9;
            padding: 38px 12px;
            font-size: 12px;
        }

        .lead-dashboard-root .ld-error {
            background: #fff1f1;
            color: #b42318;
            border: 1px solid #ffd6d6;
            border-radius: 10px;
            padding: 14px;
            margin-top: 12px;
            font-size: 12px;
        }

        .lead-dashboard-root .hidden {
            display: none !important;
        }

        @media (max-width: 1100px) {
            .lead-dashboard-root .ld-kpis {
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }
        }

        @media (max-width: 760px) {
            .lead-dashboard-root {
                padding: 12px;
            }

            .lead-dashboard-root .ld-heading {
                align-items: start;
                flex-direction: column;
            }

            .lead-dashboard-root .ld-grid-two {
                grid-template-columns: 1fr;
            }

            .lead-dashboard-root .ld-kpis {
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 9px;
            }

            .lead-dashboard-root .ld-kpi {
                padding: 13px;
                min-height: 105px;
            }

            .lead-dashboard-root .ld-kpi-value {
                font-size: 23px;
            }

            .lead-dashboard-root .ld-chart {
                height: 230px;
            }

            .lead-dashboard-root .ld-periods button {
                padding: 8px 10px;
            }
        }
    `;

    $("#sale-pipeline-inline-style").remove();

    $("<style>", {
        id: "sale-pipeline-inline-style",
        text: inline_css
    }).appendTo("head");

    // LOAD ECHARTS


    frappe.require(
        "https://cdn.jsdelivr.net/npm/echarts@5/dist/echarts.min.js"
    ).then(() => {
        init_sale_pipeline(wrapper, page);
    }).catch(error => {
        console.error("Sales Pipeline loading error:", error);
        frappe.msgprint("Unable to load Apache ECharts.");
    });
};

// SALES PIPELINE


function init_sale_pipeline(wrapper, page) {

    const root = $(wrapper).find(".layout-main-section");

    root.empty().addClass("lead-dashboard-root");

    const state = {
        period: "daily",
        employee: null,
        requestId: 0,
        data: null,
        charts: []
    };

    // HTML


    root.html(`
        <div class="ld-shell">

            <div class="ld-topbar">

                <div class="ld-filters">

                    <select id="ld-employee-filter" class="form-control" disabled>
                        <option value="">Loading employees...</option>
                    </select>

                    <div class="ld-periods">
                        <button class="active" data-period="daily">Daily</button>
                        <button data-period="weekly">Weekly</button>
                        <button data-period="monthly">Monthly</button>
                        <button data-period="quarterly">Quarterly</button>
                    </div>

                </div>

            </div>


            <div class="ld-heading">

                <div>
                    <h2 id="ld-title">Sales Pipeline</h2>
                    <p id="ld-subtitle">
                        Opportunities and quotations for the selected employee.
                    </p>
                </div>

                <span class="ld-date-range" id="ld-range"></span>

            </div>


            <div class="ld-kpis" id="ld-pipeline-kpis"></div>


            <div class="ld-grid-two">

                <div class="ld-panel">

                    <div class="ld-panel-heading">
                        <div>
                            <h3>Opportunity Status</h3>
                            <p>Record count and total opportunity value (USD)</p>
                        </div>
                    </div>

                    <div id="ld-opportunity-chart" class="ld-chart"></div>
                    <div id="ld-opportunity-breakdown" class="ld-status-breakdown"></div>

                </div>


                <div class="ld-panel">

                    <div class="ld-panel-heading">
                        <div>
                            <h3>Quotation Status</h3>
                            <p>Record count and total quotation value (USD)</p>
                        </div>
                    </div>

                    <div id="ld-quotation-chart" class="ld-chart"></div>
                    <div id="ld-quotation-breakdown" class="ld-status-breakdown"></div>

                </div>

            </div>


            <div class="ld-panel ld-table-panel">

                <div class="ld-panel-heading">
                    <div>
                        <h3>Recent Quotations</h3>
                        <p>Quotations created during the selected period</p>
                    </div>
                </div>

                <div class="ld-table-wrap" id="ld-quotation-table"></div>

            </div>


            <div class="ld-error hidden" id="ld-error"></div>

        </div>
    `);

    // HELPERS


    const esc = value =>
        frappe.utils.escape_html(String(value ?? ""));


    const number = value =>
        Number(value || 0).toLocaleString(undefined, {
            maximumFractionDigits: 1
        });


    const usdFormatter = new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

    const money = value => value == null || !Number.isFinite(Number(value))
        ? "—"
        : usdFormatter.format(Number(value));

    // CHART HELPERS


    function disposeCharts() {

        state.charts.forEach(instance => {

            if (instance && !instance.isDisposed()) {
                instance.dispose();
            }

        });

        state.charts = [];
    }


    function chart(id, option) {

        const element = root.find(`[id="${id}"]`)[0];

        if (!element || !window.echarts) return;

        const instance = echarts.init(element);

        instance.setOption(option, true);

        state.charts.push(instance);
    }

    // TABLE HELPER


    function table(headers, rows) {

        if (!rows.length) {
            return `
                <div class="ld-empty">
                    No records found for this selection and period.
                </div>
            `;
        }

        return `
            <table class="ld-table">

                <thead>
                    <tr>
                        ${headers.map(h => `<th>${h}</th>`).join("")}
                    </tr>
                </thead>

                <tbody>
                    ${rows.map(row => `
                        <tr>
                            ${row.map(cell => `<td>${cell}</td>`).join("")}
                        </tr>
                    `).join("")}
                </tbody>

            </table>
        `;
    }

    // SALES PIPELINE RENDERING


    const statusColors = {
        won: "#169b75",
        converted: "#8b5cf6",
        quotation: "#5378d8",
        open: "#0d9488",
        lost: "#dc6673",
        closed: "#64748b",
        expired: "#d39339",
        cancelled: "#dc6673",
        draft: "#94a3b8",
        submitted: "#5378d8",
        ordered: "#169b75",
        replied: "#0d9488"
    };

    const statusPalette = [
        "#5378d8", "#169b75", "#d39339", "#8b5cf6",
        "#0d9488", "#dc6673", "#64748b", "#d66a9f"
    ];

    function renderStatus(kind, rows, totalAmount) {
        const chartId = `ld-${kind}-chart`;
        const breakdown = root.find(`#ld-${kind}-breakdown`);

        const statuses = (rows || []).map((row, index) => {
            const key = String(row.name).toLowerCase();
            return {
                ...row,
                color: Object.prototype.hasOwnProperty.call(statusColors, key)
                    ? statusColors[key]
                    : statusPalette[index % statusPalette.length]
            };
        });

        if (!statuses.length) {
            root.find(`#${chartId}`).hide();
            breakdown.html('<div class="ld-empty">No records for this selection and period.</div>');
            return;
        }

        root.find(`#${chartId}`).show();

        const totalCount = statuses.reduce((sum, row) => sum + Number(row.value || 0), 0);
        const missing = statuses.reduce((sum, row) => sum + Number(row.missing_amounts || 0), 0);
        const displayTotal = missing === totalCount ? null : totalAmount;

        const amountCell = (amount, missingCount) => `
            <span class="ld-status-amount">${money(amount)}</span>
            ${missingCount
                ? `<span class="ld-status-note">${number(missingCount)} without amount</span>`
                : ""}
        `;

        breakdown.html(`
            <table class="ld-table ld-status-table">
                <thead>
                    <tr>
                        <th>Status</th>
                        <th>Count</th>
                        <th>Value (USD)</th>
                    </tr>
                </thead>
                <tbody>
                    ${statuses.map(row => `
                        <tr>
                            <td>
                                <span class="ld-status-dot" style="background:${row.color}"></span>
                                ${esc(row.name)}
                            </td>
                            <td>${number(row.value)}</td>
                            <td>${amountCell(row.amount_usd, row.missing_amounts)}</td>
                        </tr>
                    `).join("")}
                </tbody>
                <tfoot>
                    <tr class="ld-status-total">
                        <td>${missing ? "Known total" : "Total"}</td>
                        <td>${number(totalCount)}</td>
                        <td>${amountCell(displayTotal, missing)}</td>
                    </tr>
                </tfoot>
            </table>
        `);

        chart(chartId, {
            tooltip: {
                trigger: "item",
                formatter: item => {
                    const row = item.data;
                    return `<strong>${esc(row.name)}</strong><br>
                        Count: ${number(row.value)}<br>
                        Value (USD): ${money(row.amount_usd)}
                        ${row.missing_amounts
                            ? `<br>${number(row.missing_amounts)} without amount`
                            : ""}`;
                }
            },
            title: {
                text: number(totalCount),
                subtext: "Records",
                left: "center",
                top: "center",
                textStyle: {color: "#17243a", fontSize: 28, fontWeight: 700},
                subtextStyle: {color: "#718096", fontSize: 11},
                itemGap: 4
            },
            series: [{
                type: "pie",
                radius: ["49%", "75%"],
                center: ["50%", "50%"],
                itemStyle: {
                    borderColor: "#fff",
                    borderWidth: 3,
                    borderRadius: 6
                },
                label: {show: false},
                data: statuses.map(row => ({
                    name: row.name,
                    value: row.value,
                    amount_usd: row.amount_usd,
                    missing_amounts: row.missing_amounts,
                    itemStyle: {color: row.color}
                }))
            }]
        });
    }

    function renderPipeline(data) {

        const pipeline = data.pipeline || {};

        const opportunityCount = Number(pipeline.opportunities || 0);
        const missingOpportunityAmounts = (pipeline.opportunity_status || [])
            .reduce((sum, row) => sum + Number(row.missing_amounts || 0), 0);
        const pipelineValue = opportunityCount
            && missingOpportunityAmounts === opportunityCount
            ? null : pipeline.by_currency?.USD;

        // Display the pipeline value beside the opportunity count.
        root.find("#ld-pipeline-kpis").html(`
            <div class="ld-kpi">
                <div class="ld-kpi-label">Opportunities</div>
                <div class="ld-kpi-metrics">
                    <div class="ld-kpi-value">${number(opportunityCount)}</div>
                    <div class="ld-kpi-amount">
                        <div class="ld-kpi-amount-label">
                            ${missingOpportunityAmounts ? "Known value (USD)" : "Total value (USD)"}
                        </div>
                        <div class="ld-kpi-amount-value">${money(pipelineValue)}</div>
                    </div>
                </div>
                ${missingOpportunityAmounts
                    ? `<span class="ld-status-note">${number(missingOpportunityAmounts)} opportunities without amount</span>`
                    : ""}
            </div>

            ${[
                ["Quotations", pipeline.quotations || 0],
                ["Open Follow-ups", data.kpis?.followups_due || 0]
            ].map(([label, value]) => `
                <div class="ld-kpi">
                    <div class="ld-kpi-label">${esc(label)}</div>
                    <div class="ld-kpi-value">${number(value)}</div>
                </div>
            `).join("")}
        `);


        renderStatus(
            "opportunity", pipeline.opportunity_status,
            pipeline.by_currency?.USD
        );

        renderStatus(
            "quotation", pipeline.quotation_status,
            pipeline.quotation_total_usd
        );


        // RECENT QUOTATIONS

        root.find("#ld-quotation-table").html(

            table(
                [
                    "Quotation",
                    "Customer",
                    "Amount (USD)",
                    "Created",
                    "Status"
                ],

                (pipeline.recent_quotations || []).map(row => [

                    `<a href="/app/quotation/${encodeURIComponent(row.name)}">
                        ${esc(row.name)}
                    </a>`,

                    esc(row.party_name || "—"),

                    row.grand_total != null
                        ? money(row.grand_total)
                        : "—",

                    esc(row.creation || "—"),

                    `<span class="ld-pill">
                        ${esc(row.status || "—")}
                    </span>`

                ])
            )

        );



    }

    // MAIN RENDER


    function render(data) {
        if (data.employee_scope_version !== 1) {
            throw new Error("Deploy the updated all-employee backend before loading this dashboard.");
        }


        if (data.reporting_currency !== "USD") {
            throw new Error("The dashboard requires the USD-converting backend.");
        }

        if (data.pipeline?.status_amounts_currency !== "USD") {
            throw new Error("Deploy the updated backend with USD status values.");
        }

        state.data = data;
        const scope = data.employee === "all"
            ? `all ${number(data.employee_count)} eligible employees`
            : (data.employee_name || "the selected employee");
        root.find("#ld-subtitle").text(`Opportunities and quotations for ${scope}.`);

        root.find("#ld-range").text(
            `${data.from_date} – ${data.to_date}`
        );

        renderPipeline(data);

        root.find("#ld-error").addClass("hidden").text("");

        setTimeout(() => {

            state.charts.forEach(instance => {

                if (instance && !instance.isDisposed()) {
                    instance.resize();
                }

            });

        }, 100);

    }

    // LOAD SALES PIPELINE DATA


    function load() {

        if (!state.employee) return Promise.resolve();
        const requestId = ++state.requestId;

        root.find("#ld-error")
            .addClass("hidden")
            .text("");

        disposeCharts();

        return frappe.call({

            method: "teceze.teceze.page.lead_dashboard.lead_dashboard.get_lead_dashboard_data",

            args: {
                period: state.period,
                employee: state.employee
            },

            freeze: true,
            freeze_message: __("Loading dashboard...")

        }).then(response => {
            if (requestId !== state.requestId) return;

            if (response.message) {

                render(response.message);

            } else {

                root.find("#ld-error")
                    .removeClass("hidden")
                    .text("The dashboard API returned no data.");

            }

        }).catch(error => {
            if (requestId !== state.requestId) return;

            root.find("#ld-error")
                .removeClass("hidden")
                .text(
                    error instanceof Error
                        ? error.message
                        : error instanceof Error ? error.message : "Unable to load dashboard data. Check the server error log."
                );

            console.error(
                "Sales Pipeline API error:",
                error
            );

        });

    }

    // LOAD EMPLOYEES


    function loadEmployees() {

        return frappe.call({

            method: "teceze.teceze.page.lead_dashboard.lead_dashboard.get_lead_dashboard_employees"

        }).then(response => {
            const canViewAll = frappe.session.user === "Administrator"
                || frappe.user.has_role("System Manager");

            // The server already filters by eligible roles, active Employee and enabled User.
            const employees = (response.message || []).filter(employee =>
                employee.name && employee.user_id
                && (canViewAll || employee.user_id === frappe.session.user)
            );

            const selector = root.find("#ld-employee-filter");
            if (!canViewAll && !employees.length) {
                selector.html('<option value="">No eligible employee</option>');
                throw new Error("Your user needs an active Employee and a Sales or Presales role.");
            }

            const options = canViewAll
                ? ['<option value="all">All Employees</option>'] : [];

            options.push(...employees.map(employee => `
                <option value="${esc(employee.name)}">
                    ${esc(employee.employee_name || employee.name)}
                    ${employee.department ? ` — ${esc(employee.department)}` : ""}
                </option>
            `));

            state.employee = canViewAll ? "all" : employees[0].name;
            selector.html(options.join("")).val(state.employee).prop("disabled", false);
            if (!canViewAll) selector.hide();

        }).catch(error => {

            console.error(
                "Unable to load employee selector:",
                error
            );

            root.find("#ld-error")
                .removeClass("hidden")
                .text(error.message || "Unable to load employees for the selector.");

            throw error;

        });

    }

    // FILTER EVENTS


    root.on("change", "#ld-employee-filter", function () {

        const employee = $(this).val();
        if (!employee) return;

        state.employee = employee;
        load();

    });


    root.on("click", ".ld-periods button", function () {

        state.period = $(this).data("period");

        root.find(".ld-periods button").removeClass("active");

        $(this).addClass("active");

        load();

    });

    // INITIALIZE


    loadEmployees()
        .then(load)
        .catch(() => {});

}
