
frappe.pages["sale-pipeline"].on_page_load = function (wrapper) {
    const page = frappe.ui.make_app_page({
        parent: wrapper,
        title: "Sales Pipeline",
        single_column: true
    });

    // --------------------------------------------------
    // INLINE CSS
    // --------------------------------------------------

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

    // --------------------------------------------------
    // LOAD ECHARTS
    // --------------------------------------------------

    frappe.require(
        "https://cdn.jsdelivr.net/npm/echarts@5/dist/echarts.min.js"
    ).then(() => {
        init_lead_dashboard(wrapper, page);
    }).catch(error => {
        console.error("Sales Pipeline loading error:", error);
        frappe.msgprint("Unable to load Apache ECharts.");
    });
};


// ======================================================
// SALES PIPELINE
// ======================================================

function init_lead_dashboard(wrapper, page) {

    const root = $(wrapper).find(".layout-main-section");

    root.empty().addClass("lead-dashboard-root");

    const state = {
        period: "daily",
        employee: "all",
        data: null,
        charts: []
    };

    // --------------------------------------------------
    // HTML
    // --------------------------------------------------

    root.html(`
        <div class="ld-shell">

            <div class="ld-topbar">

                <div class="ld-filters">

                    <select id="ld-employee-filter" class="form-control">
                        <option value="all">All Employees</option>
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
                            <p>Opportunities by current status</p>
                        </div>
                    </div>

                    <div id="ld-opportunity-chart" class="ld-chart"></div>

                </div>


                <div class="ld-panel">

                    <div class="ld-panel-heading">
                        <div>
                            <h3>Quotation Status</h3>
                            <p>Quotations by current status</p>
                        </div>
                    </div>

                    <div id="ld-quotation-chart" class="ld-chart"></div>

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


            <div class="ld-panel ld-table-panel">

                <div class="ld-panel-heading">
                    <div>
                        <h3>Pipeline by Currency</h3>
                        <p>Opportunity values are kept separate by currency</p>
                    </div>
                </div>

                <div class="ld-table-wrap" id="ld-currency-table"></div>

            </div>


            <div class="ld-error hidden" id="ld-error"></div>

        </div>
    `);


    // --------------------------------------------------
    // HELPERS
    // --------------------------------------------------

    const esc = value =>
        frappe.utils.escape_html(String(value ?? ""));


    const number = value =>
        Number(value || 0).toLocaleString(undefined, {
            maximumFractionDigits: 1
        });


    const money = (value, currency) => {

        const amount = Number(value || 0);

        try {
            return new Intl.NumberFormat(undefined, {
                style: "currency",
                currency: currency || "INR",
                maximumFractionDigits: 0
            }).format(amount);

        } catch (e) {
            return `${currency || ""} ${number(amount)}`;
        }
    };


    // --------------------------------------------------
    // CHART HELPERS
    // --------------------------------------------------

    function disposeCharts() {

        state.charts.forEach(instance => {

            if (instance && !instance.isDisposed()) {
                instance.dispose();
            }

        });

        state.charts = [];
    }


    function chart(id, option) {

        const element = document.getElementById(id);

        if (!element || !window.echarts) return;

        const instance = echarts.init(element);

        instance.setOption(option, true);

        state.charts.push(instance);
    }


    // --------------------------------------------------
    // TABLE HELPER
    // --------------------------------------------------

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


    // --------------------------------------------------
    // SALES PIPELINE RENDERING
    // --------------------------------------------------

    function renderPipeline(data) {

        const pipeline = data.pipeline || {};

        // KPI CARDS

        $("#ld-pipeline-kpis").html(

            [
                ["Opportunities", pipeline.opportunities || 0],
                ["Quotations", pipeline.quotations || 0],
                ["Open Follow-ups", data.kpis?.followups_due || 0]

            ].map(([label, value]) => `
                <div class="ld-kpi">

                    <div class="ld-kpi-label">
                        ${esc(label)}
                    </div>

                    <div class="ld-kpi-value">
                        ${number(value)}
                    </div>

                </div>
            `).join("")

        );


        // PIE CHART CONFIGURATION

        const pieOption = rows => ({

            tooltip: {
                trigger: "item"
            },

            legend: {
                orient: "vertical",
                right: 10,
                top: "middle",

                textStyle: {
                    color: "#536277",
                    fontSize: 11
                },

                itemGap: 12
            },

            series: [
                {
                    type: "pie",
                    radius: ["48%", "72%"],
                    center: ["35%", "50%"],

                    itemStyle: {
                        borderColor: "#fff",
                        borderWidth: 3,
                        borderRadius: 6
                    },

                    label: {
                        show: false
                    },

                    data: (rows || []).map(row => ({
                        name: row.name,
                        value: row.value
                    }))
                }
            ]

        });


        // OPPORTUNITY STATUS

        chart(
            "ld-opportunity-chart",
            pieOption(pipeline.opportunity_status)
        );


        // QUOTATION STATUS

        chart(
            "ld-quotation-chart",
            pieOption(pipeline.quotation_status)
        );


        // RECENT QUOTATIONS

        $("#ld-quotation-table").html(

            table(
                [
                    "Quotation",
                    "Customer",
                    "Amount",
                    "Created",
                    "Status"
                ],

                (pipeline.recent_quotations || []).map(row => [

                    `<a href="/app/quotation/${encodeURIComponent(row.name)}">
                        ${esc(row.name)}
                    </a>`,

                    esc(row.party_name || "—"),

                    row.grand_total != null
                        ? money(row.grand_total, row.currency)
                        : "—",

                    esc(row.creation || "—"),

                    `<span class="ld-pill">
                        ${esc(row.status || "—")}
                    </span>`

                ])
            )

        );


        // PIPELINE BY CURRENCY

        $("#ld-currency-table").html(

            table(
                [
                    "Currency",
                    "Opportunity Pipeline"
                ],

                Object.entries(
                    pipeline.by_currency || {}
                ).map(([currency, amount]) => [

                    esc(currency),
                    money(amount, currency)

                ])
            )

        );

    }


    // --------------------------------------------------
    // MAIN RENDER
    // --------------------------------------------------

    function render(data) {

        state.data = data;

        $("#ld-range").text(
            `${data.from_date} – ${data.to_date}`
        );

        renderPipeline(data);

        $("#ld-error").addClass("hidden").text("");

        setTimeout(() => {

            state.charts.forEach(instance => {

                if (instance && !instance.isDisposed()) {
                    instance.resize();
                }

            });

        }, 100);

    }


    // --------------------------------------------------
    // LOAD SALES PIPELINE DATA
    // --------------------------------------------------

    function load() {

        $("#ld-error")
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

            if (response.message) {

                render(response.message);

            } else {

                $("#ld-error")
                    .removeClass("hidden")
                    .text("The dashboard API returned no data.");

            }

        }).catch(error => {

            $("#ld-error")
                .removeClass("hidden")
                .text(
                    "Unable to load dashboard data. Check the server error log."
                );

            console.error(
                "Sales Pipeline API error:",
                error
            );

        });

    }


    // --------------------------------------------------
    // LOAD EMPLOYEES
    // --------------------------------------------------

    function loadEmployees() {

        return frappe.call({

            method: "teceze.teceze.page.lead_dashboard.lead_dashboard.get_lead_dashboard_employees"

        }).then(response => {

            let employees = response.message || [];

            const isPrivileged = [
                "System Manager",
                "Administrator",
                "Sales Manager"
            ].some(role => frappe.user.has_role(role));


            if (!isPrivileged) {

                employees = employees.filter(
                    employee => employee.user_id === frappe.session.user
                );

                $("#ld-employee-filter").hide();

            }


            const options = [

                '<option value="all">All Employees</option>'

            ].concat(

                employees.map(employee => `
                    <option value="${esc(employee.name)}">
                        ${esc(employee.employee_name)}
                        ${employee.department
                            ? ` — ${esc(employee.department)}`
                            : ""}
                    </option>
                `)

            );


            $("#ld-employee-filter").html(
                options.join("")
            );

            $("#ld-employee-filter").val("all");

            state.employee = "all";

        }).catch(error => {

            console.error(
                "Unable to load employee selector:",
                error
            );

            $("#ld-error")
                .removeClass("hidden")
                .text("Unable to load employees for the selector.");

            throw error;

        });

    }


    // --------------------------------------------------
    // FILTER EVENTS
    // --------------------------------------------------

    root.on("change", "#ld-employee-filter", function () {

        state.employee = $(this).val() || "all";

        load();

    });


    root.on("click", ".ld-periods button", function () {

        state.period = $(this).data("period");

        $(".ld-periods button").removeClass("active");

        $(this).addClass("active");

        load();

    });


    // --------------------------------------------------
    // INITIALIZE
    // --------------------------------------------------

    loadEmployees()
        .then(load)
        .catch(() => {});

}
