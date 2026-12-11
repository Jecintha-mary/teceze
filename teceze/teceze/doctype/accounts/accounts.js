
/* ============================================================
   TECEZE CRM — SALESFORCE INSPIRED ACCOUNT RECORD WORKSPACE
   DocType: Accounts
   API: get_account_dashboard
============================================================ */

frappe.ui.form.on("Accounts", {
    refresh(frm) {
        inject_account_dashboard_styles();

        const hidden_fields = [
            "opportunity",
            "account_name",
            "type",
            "webiste",
            "account_owner",
            "industry",
            "no_of_employee",
            "country",
            "region",
            "column_break_okbi",
            "opportunity_tab",
            "opportunity_list",
            "quotation_tab",
            "contatcts",
            "contacts_tab",
            "contatcs"
        ];

        hidden_fields.forEach(field => {
            if (frm.fields_dict[field]) {
                frm.toggle_display(field, false);
            }
        });

        if (frm.is_new()) return;

        render_account_dashboard(frm);
    }
});


/* ============================================================
   LOAD DASHBOARD DATA
============================================================ */

function render_account_dashboard(frm) {

    const field = frm.fields_dict.custom_account_dashboard;

    if (!field) {
        console.error("custom_account_dashboard HTML field not found");
        return;
    }

    const wrapper = field.$wrapper;

    wrapper.html(`
        <div class="sf-loading">
            <div class="sf-loader"></div>
            <span>Loading account workspace...</span>
        </div>
    `);

    frappe.call({
        method: "teceze.teceze.doctype.accounts.accounts.get_account_dashboard",
        args: {
            account_name: frm.doc.name
        },

        callback(r) {
            if (r.exc || !r.message) {
                wrapper.html(`
                    <div class="sf-empty">
                        <strong>Unable to load account information</strong>
                        <p>Please check the dashboard API.</p>
                    </div>
                `);
                return;
            }

            render_account_ui(frm, r.message);
        },

        error(error) {
            console.error("Account dashboard error:", error);

            wrapper.html(`
                <div class="sf-empty">
                    <strong>Something went wrong</strong>
                    <p>Unable to retrieve account information.</p>
                </div>
            `);
        }
    });
}


/* ============================================================
   MAIN ACCOUNT WORKSPACE
============================================================ */

function render_account_ui(frm, data) {

    const wrapper = frm.fields_dict.custom_account_dashboard.$wrapper;

    const account = data.account || {};
    const summary = data.summary || {};

    const contacts = data.contacts || [];
    const opportunities = data.opportunities || [];
    const quotations = data.quotations || [];
    const activities = data.activities || [];

    const esc = value =>
        frappe.utils.escape_html(String(value ?? "-"));

    const accountName = account.account_name || frm.doc.name;

    const initials = accountName
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(word => word.charAt(0))
        .join("")
        .toUpperCase();

    const website = account.website &&
        account.website !== "-"
        ? account.website
        : "";

    const accountSubtitle = [
        account.industry,
        account.country
    ].filter(value => value && value !== "-").join(" • ");

    const html = `

        <div class="sf-account-workspace">

            <!-- ACCOUNT HEADER -->

            <section class="sf-record-header">

                <div class="sf-record-identity">

                    <div class="sf-account-avatar">
                        ${esc(initials)}
                    </div>

                    <div class="sf-record-title">

                        <div class="sf-object-label">
                            <span class="sf-object-icon">▦</span>
                            ACCOUNT
                        </div>

                        <h1>${esc(accountName)}</h1>

                        <div class="sf-record-subtitle">
                            ${esc(accountSubtitle || "Account record")}
                        </div>

                    </div>

                </div>

                <div class="sf-record-actions">

                    <button class="sf-btn sf-btn-secondary"
                        data-action="new-opportunity">
                        + New Opportunity
                    </button>

                    <button class="sf-btn sf-btn-primary"
                        data-action="new-contact">
                        + New Contact
                    </button>

                </div>

            </section>


            <!-- RECORD HIGHLIGHTS -->

            <section class="sf-highlights">

                <div class="sf-highlight">

                    <span class="sf-highlight-label">ACCOUNT TYPE</span>

                    <strong>${esc(account.type)}</strong>

                </div>

                <div class="sf-highlight">

                    <span class="sf-highlight-label">ACCOUNT OWNER</span>

                    <strong>${esc(account.owner)}</strong>

                </div>

                <div class="sf-highlight">

                    <span class="sf-highlight-label">INDUSTRY</span>

                    <strong>${esc(account.industry)}</strong>

                </div>

                <div class="sf-highlight">

                    <span class="sf-highlight-label">COUNTRY</span>

                    <strong>${esc(account.country)}</strong>

                </div>

                <div class="sf-highlight">

                    <span class="sf-highlight-label">WEBSITE</span>

                    <strong class="sf-website-value">
                        ${website
                            ? `<a href="${esc(website.startsWith("http") ? website : "https://" + website)}"
                                target="_blank" rel="noopener">${esc(website)}</a>`
                            : "-"
                        }
                    </strong>

                </div>

            </section>


            <!-- KPI STRIP -->

            <section class="sf-kpi-grid">

                <div class="sf-kpi-card">

                    <div class="sf-kpi-top">
                        <span class="sf-kpi-label">OPEN PIPELINE</span>
                        <span class="sf-kpi-icon purple">↗</span>
                    </div>

                    <div class="sf-kpi-value">
                        ${money_format(summary.open_pipeline, "INR")}
                    </div>

                    <div class="sf-kpi-caption">
                        Active opportunity value
                    </div>

                </div>

                <div class="sf-kpi-card">

                    <div class="sf-kpi-top">
                        <span class="sf-kpi-label">OPPORTUNITIES</span>
                        <span class="sf-kpi-icon blue">◈</span>
                    </div>

                    <div class="sf-kpi-value">
                        ${Number(summary.opportunities || 0)}
                    </div>

                    <div class="sf-kpi-caption">
                        Total linked opportunities
                    </div>

                </div>

                <div class="sf-kpi-card">

                    <div class="sf-kpi-top">
                        <span class="sf-kpi-label">CONTACTS</span>
                        <span class="sf-kpi-icon green">♙</span>
                    </div>

                    <div class="sf-kpi-value">
                        ${Number(summary.contacts || 0)}
                    </div>

                    <div class="sf-kpi-caption">
                        Associated contacts
                    </div>

                </div>

                <div class="sf-kpi-card">

                    <div class="sf-kpi-top">
                        <span class="sf-kpi-label">QUOTATIONS</span>
                        <span class="sf-kpi-icon orange">▤</span>
                    </div>

                    <div class="sf-kpi-value">
                        ${Number(summary.quotations || 0)}
                    </div>

                    <div class="sf-kpi-caption">
                        Total quotations
                    </div>

                </div>

            </section>


            <!-- WORKSPACE -->

            <section class="sf-workspace">

                <!-- NAVIGATION -->

                <div class="sf-workspace-nav">

                    <div class="sf-tabs">

                        <button class="sf-tab active"
                            data-tab="related">
                            Related
                            <span class="sf-tab-count">
                                ${contacts.length + opportunities.length + quotations.length}
                            </span>
                        </button>

                    

                    </div>

                    <div class="sf-workspace-tools">
                        <span class="sf-record-id">
                            ${esc(frm.doc.name)}
                        </span>
                    </div>

                </div>


                <!-- RELATED TAB -->

                <div class="sf-tab-panel active"
                    data-panel="related">

                    <div class="sf-related-layout">

                        <div class="sf-related-main">

                            <!-- CONTACTS -->

                            <section class="sf-related-section">

                                <div class="sf-related-heading">

                                    <div class="sf-related-heading-left">

                                        <div class="sf-section-icon contact-icon">
                                            ♙
                                        </div>

                                        <div>
                                            <h3>Contacts</h3>
                                            <span>
                                                ${contacts.length} records
                                            </span>
                                        </div>

                                    </div>

                                    <div class="sf-section-actions">

                                        <button class="sf-small-btn"
                                            data-action="new-contact">
                                            + New
                                        </button>

                                    </div>

                                </div>

                                ${render_contacts_table(contacts)}

                            </section>


                            <!-- OPPORTUNITIES -->

                            <section class="sf-related-section">

                                <div class="sf-related-heading">

                                    <div class="sf-related-heading-left">

                                        <div class="sf-section-icon opportunity-icon">
                                            ◈
                                        </div>

                                        <div>
                                            <h3>Opportunities</h3>
                                            <span>
                                                ${opportunities.length} records
                                            </span>
                                        </div>

                                    </div>

                                    <div class="sf-section-actions">

                                        <button class="sf-small-btn"
                                            data-action="new-opportunity">
                                            + New
                                        </button>

                                    </div>

                                </div>

                                ${render_opportunities_table(opportunities)}

                            </section>


                            <!-- QUOTATIONS -->

                            <section class="sf-related-section">

                                <div class="sf-related-heading">

                                    <div class="sf-related-heading-left">

                                        <div class="sf-section-icon quotation-icon">
                                            ▤
                                        </div>

                                        <div>
                                            <h3>Quotations</h3>
                                            <span>
                                                ${quotations.length} records
                                            </span>
                                        </div>

                                    </div>

                                    <div class="sf-section-actions">

                                        <button class="sf-small-btn"
                                            data-action="new-quotation">
                                            + New
                                        </button>

                                    </div>

                                </div>

                                ${render_quotations_table(quotations)}

                            </section>

                        </div>


                       

                </div>


                <!-- DETAILS TAB -->

                <div class="sf-tab-panel"
                    data-panel="details">

                    <div class="sf-details-layout">

                        <section class="sf-detail-section">

                            <div class="sf-detail-heading">
                                Account Information
                            </div>

                            <div class="sf-detail-grid">

                                ${account_detail("Account Name", account.account_name)}
                                ${account_detail("Account Type", account.type)}
                                ${account_detail("Account Owner", account.owner)}
                                ${account_detail("Industry", account.industry)}
                                ${account_detail("Website", account.website)}
                                ${account_detail("Country", account.country)}
                                ${account_detail("Region", account.region)}
                                ${account_detail("Number of Employees", account.employees)}

                            </div>

                        </section>

                    </div>

                </div>


                <!-- ACTIVITY TAB -->

                <div class="sf-tab-panel"
                    data-panel="activity">

                    <div class="sf-activity-layout">

                        <section class="sf-activity-card">

                            <div class="sf-activity-heading">

                                <div>
                                    <h3>Activity Timeline</h3>
                                    <p>History of interactions with this account</p>
                                </div>

                                <button class="sf-btn sf-btn-secondary"
                                    data-action="log-call">
                                    + Log a Call
                                </button>

                            </div>

                            <div class="sf-activity-timeline">

                                ${render_activities(activities)}

                            </div>

                        </section>

                    </div>

                </div>

            </section>

        </div>
    `;

    wrapper.html(html);

    bind_account_dashboard_events(frm);
}


/* ============================================================
   CONTACT RELATED LIST TABLE
============================================================ */

function render_contacts_table(contacts) {

    if (!contacts.length) {
        return account_empty_state("No contacts associated with this account.");
    }

    const esc = frappe.utils.escape_html;

    return `

        <div class="sf-table-wrapper">

            <table class="sf-table">

                <thead>
                    <tr>
                        <th>CONTACT NAME</th>
                        <th>TITLE</th>
                        <th>BUYING ROLE</th>
                        <th>EMAIL</th>
                        <th>PHONE</th>
                    </tr>
                </thead>

                <tbody>

                    ${contacts.map(row => `

                        <tr>

                            <td>
                                <a href="#"
                                    class="sf-record-link"
                                    data-doctype="Contacts"
                                    data-name="${esc(row.name)}">

                                    <span class="sf-table-avatar">
                                        ${esc(get_initials(row.full_name || row.name))}
                                    </span>

                                    <span class="sf-link-text">
                                        ${esc(row.full_name || row.name)}
                                    </span>

                                </a>
                            </td>

                            <td>${esc(row.title)}</td>

                            <td>
                                ${row.buying_role
                                    ? `<span class="sf-role-badge">${esc(row.buying_role)}</span>`
                                    : "-"
                                }
                            </td>

                            <td>${esc(row.email)}</td>

                            <td>${esc(row.mobile_no || row.phone)}</td>

                        </tr>

                    `).join("")}

                </tbody>

            </table>

        </div>
    `;
}


/* ============================================================
   OPPORTUNITY RELATED LIST TABLE
============================================================ */

function render_opportunities_table(opportunities) {

    if (!opportunities.length) {
        return account_empty_state("No opportunities associated with this account.");
    }

    const esc = frappe.utils.escape_html;

    return `

        <div class="sf-table-wrapper">

            <table class="sf-table">

                <thead>
                    <tr>
                        <th>OPPORTUNITY NAME</th>
                        <th>AMOUNT</th>
                        <th>STATUS</th>
                        <th>EXPECTED CLOSING</th>
                        <th>OWNER</th>
                    </tr>
                </thead>

                <tbody>

                    ${opportunities.map(row => `

                        <tr>

                            <td>
                                <a href="#"
                                    class="sf-record-link"
                                    data-doctype="Opportunity"
                                    data-name="${esc(row.name)}">

                                    ${esc(row.title || row.name)}

                                </a>

                                <div class="sf-table-subtext">
                                    ${esc(row.name)}
                                </div>
                            </td>

                            <td class="sf-amount-cell">
                                ${esc(money_format(row.opportunity_amount, row.currency))}
                            </td>

                            <td>
                                ${render_status_badge(row.status)}
                            </td>

                            <td>
                                ${esc(row.expected_closing)}
                            </td>

                            <td>
                                ${esc(row.opportunity_owner)}
                            </td>

                        </tr>

                    `).join("")}

                </tbody>

            </table>

        </div>
    `;
}


/* ============================================================
   QUOTATION RELATED LIST TABLE
============================================================ */

function render_quotations_table(quotations) {

    if (!quotations.length) {
        return account_empty_state("No quotations associated with this account.");
    }

    const esc = frappe.utils.escape_html;

    return `

        <div class="sf-table-wrapper">

            <table class="sf-table">

                <thead>
                    <tr>
                        <th>QUOTATION</th>
                        <th>OPPORTUNITY</th>
                        <th>DATE</th>
                        <th>AMOUNT</th>
                        <th>STATUS</th>
                    </tr>
                </thead>

                <tbody>

                    ${quotations.map(row => `

                        <tr>

                            <td>
                                <a href="#"
                                    class="sf-record-link"
                                    data-doctype="Quotation"
                                    data-name="${esc(row.name)}">
                                    ${esc(row.name)}
                                </a>
                            </td>

                            <td>
                                ${row.opportunity
                                    ? `<a href="#"
                                        class="sf-record-link"
                                        data-doctype="Opportunity"
                                        data-name="${esc(row.opportunity)}">
                                        ${esc(row.opportunity)}
                                    </a>`
                                    : "-"
                                }
                            </td>

                            <td>${esc(row.transaction_date)}</td>

                            <td class="sf-amount-cell">
                                ${esc(money_format(row.grand_total, row.currency))}
                            </td>

                            <td>
                                ${render_status_badge(row.status)}
                            </td>

                        </tr>

                    `).join("")}

                </tbody>

            </table>

        </div>
    `;
}


/* ============================================================
   STATUS BADGES
============================================================ */

function render_status_badge(status) {

    const esc = frappe.utils.escape_html;
    const value = String(status || "Unknown").trim();

    let type = "neutral";

    const lower = value.toLowerCase();

    if (["open", "in progress", "draft"].includes(lower)) {
        type = "blue";
    } else if (["won", "completed", "ordered"].includes(lower)) {
        type = "green";
    } else if (["lost", "cancelled", "rejected"].includes(lower)) {
        type = "red";
    } else if (["overdue", "on hold"].includes(lower)) {
        type = "orange";
    }

    return `
        <span class="sf-status-badge ${type}">
            ${esc(value)}
        </span>
    `;
}


/* ============================================================
   ACCOUNT DETAILS
============================================================ */

function account_detail(label, value) {

    const esc = frappe.utils.escape_html;

    return `

        <div class="sf-detail-item">

            <div class="sf-detail-label">
                ${esc(label)}
            </div>

            <div class="sf-detail-value">
                ${esc(value)}
            </div>

        </div>

    `;
}


function sidebar_info(label, value) {

    const esc = frappe.utils.escape_html;

    return `

        <div class="sf-sidebar-info">

            <span>${esc(label)}</span>

            <strong>${esc(value)}</strong>

        </div>

    `;
}


/* ============================================================
   ACTIVITY TIMELINE
============================================================ */

function render_activities(activities) {

    if (!activities.length) {
        return account_empty_state("No activity recorded for this account yet.");
    }

    const esc = frappe.utils.escape_html;

    return activities.map(row => `

        <div class="sf-activity-item">

            <div class="sf-timeline-marker">
                <span>•</span>
            </div>

            <div class="sf-activity-body">

                <div class="sf-activity-topline">

                    <strong>${esc(row.title || "Activity")}</strong>

                    <span>${esc(row.date)}</span>

                </div>

                <div class="sf-activity-meta">

                    ${esc(row.type)}
                    ${row.owner ? " • " + esc(row.owner) : ""}

                </div>

                ${row.description
                    ? `<div class="sf-activity-description">
                        ${esc(row.description)}
                       </div>`
                    : ""
                }

            </div>

        </div>

    `).join("");
}


/* ============================================================
   HELPERS
============================================================ */

function get_initials(value) {

    return String(value || "A")
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(word => word.charAt(0))
        .join("")
        .toUpperCase();
}


function money_format(value, currency) {

    const amount = Number(value || 0).toLocaleString(
        "en-IN",
        { maximumFractionDigits: 2 }
    );

    return `${currency || "INR"} ${amount}`;
}


function account_empty_state(message) {

    return `
        <div class="sf-empty">
            <div class="sf-empty-icon">▤</div>
            <strong>${frappe.utils.escape_html(message)}</strong>
        </div>
    `;
}


/* ============================================================
   EVENTS
============================================================ */

function bind_account_dashboard_events(frm) {

    const wrapper = frm.fields_dict.custom_account_dashboard.$wrapper;

    wrapper.off(".accountCRM");

    // Workspace navigation
    wrapper.on(
        "click.accountCRM",
        ".sf-tab",
        function () {

            const selected = $(this).data("tab");

            wrapper.find(".sf-tab").removeClass("active");
            $(this).addClass("active");

            wrapper.find(".sf-tab-panel").removeClass("active");

            wrapper.find(
                `[data-panel="${selected}"]`
            ).addClass("active");
        }
    );


    // Open existing records
    wrapper.on(
        "click.accountCRM",
        ".sf-record-link",
        function (e) {

            e.preventDefault();

            const doctype = $(this).data("doctype");
            const name = $(this).data("name");

            if (doctype && name) {
                frappe.set_route("Form", doctype, name);
            }
        }
    );


    // Header and related-list actions
    wrapper.on(
        "click.accountCRM",
        "[data-action]",
        function () {

            const action = $(this).data("action");

            switch (action) {

                case "new-contact":

                    frappe.new_doc("Contacts", {
                        parent_account: frm.doc.name
                    });

                    break;


                case "new-opportunity":

                    frappe.new_doc("Opportunity", {
                        opportunity_from: "Lead"
                    });

                    break;


                case "new-quotation":

                    frappe.new_doc("Quotation", {
                        quotation_to: "Customer"
                    });

                    frappe.show_alert({
                        message: "Select the related Opportunity",
                        indicator: "blue"
                    });

                    break;


                case "log-call":

                    frappe.new_doc("Communication", {
                        communication_type: "Communication",
                        communication_medium: "Phone",
                        reference_doctype: "Accounts",
                        reference_name: frm.doc.name
                    });

                    break;
            }
        }
    );
}

function inject_account_dashboard_styles() {

    $("#sf-account-workspace-css").remove();

    const css = `

    /* =========================================
       PREMIUM CRM COLOR SYSTEM
    ========================================= */

    .sf-account-workspace {
        --sf-brand: #635bdb;
        --sf-brand-hover: #5146c5;
        --sf-brand-light: #f0efff;

        --sf-purple: #7952d9;
        --sf-blue: #2684fc;
        --sf-green: #0e9f78;
        --sf-orange: #e99a36;
        --sf-red: #e05260;

        --sf-bg: #f5f6fc;
        --sf-card: #ffffff;
        --sf-text: #374151;
        --sf-heading: #18233a;
        --sf-muted: #8490a4;
        --sf-border: #e7eaf2;
        --sf-hover: #f5f7fc;

        width: 100%;
        padding: 12px 2px 30px;
        color: var(--sf-text);
        font-size: 13px;
    }

    .sf-account-workspace * {
        box-sizing: border-box;
    }

    /* =========================================
       ACCOUNT HEADER
    ========================================= */

    .sf-record-header {
        position: relative;
        overflow: hidden;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 20px;
        padding: 27px 29px;
        background: linear-gradient(
            115deg,
            #ffffff 0%,
            #f7f6ff 65%,
            #f0f3ff 100%
        );
        border: 1px solid #e4e5f7;
        border-radius: 12px 12px 0 0;
    }

    .sf-record-header::after {
        content: "";
        position: absolute;
        width: 220px;
        height: 220px;
        right: -75px;
        top: -125px;
        border-radius: 50%;
        background: rgba(112, 97, 235, .07);
        pointer-events: none;
    }

    .sf-account-avatar {
        width: 68px;
        height: 68px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        color: #fff;
        background: linear-gradient(135deg, #8976f5, #5144c7);
        border-radius: 16px;
        font-size: 25px;
        font-weight: 800;
        box-shadow: 0 8px 22px rgba(99, 91, 219, .28);
    }

    .sf-object-label {
        color: #7568d9;
        font-size: 10px;
        font-weight: 800;
        letter-spacing: 1.4px;
        margin-bottom: 7px;
    }

    .sf-record-title h1 {
        color: #18233a;
        font-size: 27px;
        font-weight: 800;
        letter-spacing: -.7px;
        margin: 0 0 7px;
    }

    .sf-record-subtitle {
        color: #77839a;
        font-size: 12px;
        font-weight: 500;
    }

    /* =========================================
       BUTTONS
    ========================================= */

    .sf-btn {
        min-height: 38px;
        padding: 8px 16px;
        border: 1px solid #e2e5ef;
        border-radius: 8px;
        background: #fff;
        color: #48536a;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        transition: all .2s ease;
    }

    .sf-btn:hover {
        border-color: #8c80ed;
        color: #635bdb;
        transform: translateY(-1px);
        box-shadow: 0 4px 12px rgba(99, 91, 219, .09);
    }

    .sf-btn-primary {
        color: #fff;
        border-color: transparent;
        background: linear-gradient(135deg, #7568e8, #5548c8);
        box-shadow: 0 5px 13px rgba(99, 91, 219, .22);
    }

    .sf-btn-primary:hover {
        color: #fff;
        border-color: transparent;
        background: linear-gradient(135deg, #6255d6, #4337ad);
    }

    /* =========================================
       HIGHLIGHTS
    ========================================= */

    .sf-highlights {
        display: grid;
        grid-template-columns: repeat(5, minmax(0, 1fr));
        background: #fff;
        border: 1px solid #e5e7f1;
        border-top: none;
        border-radius: 0 0 12px 12px;
        margin-bottom: 19px;
        overflow: hidden;
    }

    .sf-highlight {
        padding: 18px 19px;
        border-right: 1px solid #edf0f5;
        transition: background .2s;
    }

    .sf-highlight:hover {
        background: #f8f7ff;
    }

    .sf-highlight:last-child {
        border-right: none;
    }

    .sf-highlight-label {
        display: block;
        color: #8a94a8;
        font-size: 10px;
        font-weight: 800;
        letter-spacing: .8px;
        margin-bottom: 9px;
    }

    .sf-highlight strong {
        color: #26334c;
        font-size: 13px;
        font-weight: 750;
    }

    .sf-highlight a {
        color: #635bdb;
        text-decoration: none;
    }

    /* =========================================
       KPI CARDS
    ========================================= */

    .sf-kpi-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 14px;
        margin-bottom: 21px;
    }

    .sf-kpi-card {
        position: relative;
        overflow: hidden;
        padding: 19px 20px;
        min-width: 0;
        border: 1px solid #e7e9f2;
        border-radius: 11px;
        background: #fff;
        box-shadow: 0 3px 12px rgba(31, 41, 75, .035);
        transition: all .22s ease;
    }

    .sf-kpi-card::before {
        content: "";
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        height: 3px;
        background: var(--kpi-color, #635bdb);
    }

    .sf-kpi-card:nth-child(1) {
        --kpi-color: #7952d9;
        --kpi-soft: #f1edff;
    }

    .sf-kpi-card:nth-child(2) {
        --kpi-color: #2684fc;
        --kpi-soft: #eaf4ff;
    }

    .sf-kpi-card:nth-child(3) {
        --kpi-color: #0e9f78;
        --kpi-soft: #e8f8f2;
    }

    .sf-kpi-card:nth-child(4) {
        --kpi-color: #e99a36;
        --kpi-soft: #fff5e7;
    }

    .sf-kpi-card:hover {
        transform: translateY(-3px);
        border-color: var(--kpi-color);
        box-shadow: 0 9px 22px rgba(31, 41, 75, .08);
    }

    .sf-kpi-label {
        color: #8993a7;
        font-size: 10px;
        font-weight: 800;
        letter-spacing: .8px;
    }

    .sf-kpi-icon {
        width: 34px;
        height: 34px;
        display: flex;
        justify-content: center;
        align-items: center;
        border-radius: 10px;
        font-size: 17px;
    }

    .sf-kpi-card:nth-child(1) .sf-kpi-icon {
        background: #f1edff;
        color: #7952d9;
    }

    .sf-kpi-card:nth-child(2) .sf-kpi-icon {
        background: #eaf4ff;
        color: #2684fc;
    }

    .sf-kpi-card:nth-child(3) .sf-kpi-icon {
        background: #e8f8f2;
        color: #0e9f78;
    }

    .sf-kpi-card:nth-child(4) .sf-kpi-icon {
        background: #fff5e7;
        color: #e99a36;
    }

    .sf-kpi-value {
        color: #202c45;
        font-size: 23px;
        font-weight: 800;
        letter-spacing: -.4px;
        margin-top: 4px;
    }

    .sf-kpi-caption {
        color: #929bad;
        font-size: 11px;
        margin-top: 7px;
    }

    /* =========================================
       WORKSPACE NAVIGATION
    ========================================= */

    .sf-workspace {
        background: #fff;
        border: 1px solid #e5e8f1;
        border-radius: 11px;
        overflow: hidden;
        box-shadow: 0 4px 15px rgba(31, 41, 75, .035);
    }

    .sf-workspace-nav {
        background: #fff;
        border-bottom: 1px solid #e8eaf1;
        padding: 0 21px;
    }

    .sf-tabs {
        display: flex;
        align-items: center;
        gap: 29px;
        height: 54px;
    }

    .sf-tab {
        height: 54px;
        position: relative;
        padding: 0 3px;
        color: #8290a5;
        background: transparent;
        border: none;
        border-bottom: 3px solid transparent;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        transition: all .2s;
    }

    .sf-tab:hover {
        color: #635bdb;
    }

    .sf-tab.active {
        color: #635bdb;
        border-bottom-color: #635bdb;
    }

    .sf-tab-count {
        display: inline-block;
        margin-left: 5px;
        padding: 2px 6px;
        border-radius: 10px;
        color: #635bdb;
        background: #f0efff;
        font-size: 10px;
    }

    .sf-tab-panel {
        display: none;
        padding: 19px;
        background: #f7f8fc;
    }

    .sf-tab-panel.active {
        display: block;
    }

    /* =========================================
       RELATED SECTION
    ========================================= */

    .sf-related-layout {
        display: grid;
        gap: 17px;
        align-items: start;
    }

    .sf-related-main,
    .sf-related-sidebar {
        display: flex;
        flex-direction: column;
        gap: 17px;
        min-width: 0;
    }

    .sf-related-section,
    .sf-sidebar-card,
    .sf-detail-section,
    .sf-activity-card {
        background: #fff;
        border: 1px solid #e5e8f1;
        border-radius: 10px;
        overflow: hidden;
        box-shadow: 0 2px 8px rgba(31, 41, 75, .025);
    }

    .sf-related-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 15px 18px;
        min-height: 66px;
        border-bottom: 1px solid #edf0f5;
    }

    .sf-related-heading h3 {
        color: #26334c;
        font-size: 13px;
        font-weight: 800;
        margin: 0 0 4px;
    }

    .sf-related-heading span {
        color: #909bad;
        font-size: 10px;
    }

    /* SECTION ICONS */

    .sf-section-icon {
        width: 37px;
        height: 37px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 10px;
        font-size: 18px;
    }

    .contact-icon {
        background: #e7f8f0;
        color: #0e9f78;
    }

    .opportunity-icon {
        background: #eeeaff;
        color: #7952d9;
    }

    .quotation-icon {
        background: #fff2df;
        color: #df8d24;
    }

    .sf-small-btn {
        padding: 7px 13px;
        background: #f4f2ff;
        color: #635bdb;
        border: 1px solid #e7e3ff;
        border-radius: 7px;
        font-size: 11px;
        font-weight: 750;
        cursor: pointer;
        transition: all .2s;
    }

    .sf-small-btn:hover {
        background: #635bdb;
        border-color: #635bdb;
        color: #fff;
    }

    /* =========================================
       RELATED TABLES
    ========================================= */

    .sf-table {
        width: 100%;
        min-width: 620px;
        border-collapse: collapse;
    }

    .sf-table th {
        padding: 13px 14px;
        background: #f8f9fd;
        color: #8792a6;
        border-bottom: 1px solid #edf0f5;
        text-align: left;
        font-size: 9px;
        font-weight: 800;
        letter-spacing: .65px;
        white-space: nowrap;
    }

    .sf-table td {
        padding: 14px;
        color: #59657a;
        border-bottom: 1px solid #eff1f6;
        font-size: 11px;
        vertical-align: middle;
        white-space: nowrap;
    }

    .sf-table tbody tr {
        transition: background .15s;
    }

    .sf-table tbody tr:hover {
        background: #f8f7ff;
    }

    .sf-table tbody tr:last-child td {
        border-bottom: none;
    }

    .sf-record-link {
        color: #635bdb;
        font-size: 11px;
        font-weight: 750;
        text-decoration: none;
    }

    .sf-record-link:hover {
        color: #4337ad;
        text-decoration: underline;
    }

    .sf-table-avatar {
        width: 28px;
        height: 28px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: linear-gradient(135deg, #e6e4ff, #d7eaff);
        color: #6255ce;
        border-radius: 50%;
        font-size: 9px;
        font-weight: 800;
    }

    .sf-table-subtext {
        color: #9aa3b3;
        font-size: 9px;
        margin-top: 5px;
    }

    .sf-amount-cell {
        color: #26334c !important;
        font-weight: 800;
    }

    /* =========================================
       STATUS BADGES
    ========================================= */

    .sf-status-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 5px 9px;
        border-radius: 6px;
        font-size: 10px;
        font-weight: 750;
    }

    .sf-status-badge::before {
        content: "";
        width: 6px;
        height: 6px;
        background: currentColor;
        border-radius: 50%;
    }

    .sf-status-badge.blue {
        color: #2677db;
        background: #eaf3ff;
    }

    .sf-status-badge.green {
        color: #0c966a;
        background: #e5f7ef;
    }

    .sf-status-badge.red {
        color: #d84658;
        background: #ffebee;
    }

    .sf-status-badge.orange {
        color: #c27a1b;
        background: #fff2df;
    }

    .sf-status-badge.neutral {
        color: #747e91;
        background: #f0f2f6;
    }

    .sf-role-badge {
        display: inline-block;
        padding: 5px 8px;
        border-radius: 6px;
        color: #635bdb;
        background: #f0efff;
        font-size: 10px;
        font-weight: 650;
    }

    /* =========================================
       SIDEBAR
    ========================================= */

    .sf-sidebar-heading {
        padding: 15px 17px;
        color: #26334c;
        font-size: 12px;
        font-weight: 800;
        background: linear-gradient(90deg, #f6f4ff, #fff);
        border-bottom: 1px solid #ecebfa;
    }

    .sf-sidebar-content {
        padding: 8px 17px;
    }

    .sf-sidebar-info {
        padding: 11px 0;
        border-bottom: 1px solid #eff1f6;
    }

    .sf-sidebar-info:last-child {
        border-bottom: none;
    }

    .sf-sidebar-info span {
        display: block;
        color: #929caf;
        font-size: 10px;
        margin-bottom: 5px;
    }

    .sf-sidebar-info strong {
        display: block;
        color: #303c53;
        font-size: 11px;
        font-weight: 750;
        overflow-wrap: anywhere;
    }

    .sf-summary-row {
        display: flex;
        justify-content: space-between;
        padding: 12px 0;
        border-bottom: 1px solid #eff1f6;
        color: #7f8ba0;
        font-size: 11px;
    }

    .sf-summary-row:last-child {
        border-bottom: none;
    }

    .sf-summary-row strong {
        color: #635bdb;
        font-weight: 800;
    }

    /* =========================================
       DETAILS
    ========================================= */

    .sf-detail-heading {
        padding: 17px 20px;
        border-bottom: 1px solid #edf0f5;
        color: #26334c;
        font-size: 14px;
        font-weight: 800;
        background: #fafaff;
    }

    .sf-detail-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .sf-detail-item {
        padding: 18px 21px;
        border-bottom: 1px solid #edf0f5;
    }

    .sf-detail-label {
        color: #909bad;
        font-size: 10px;
        margin-bottom: 8px;
    }

    .sf-detail-value {
        color: #29364e;
        font-size: 12px;
        font-weight: 700;
    }

    /* =========================================
       ACTIVITY
    ========================================= */

    .sf-activity-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 19px 21px;
        border-bottom: 1px solid #edf0f5;
    }

    .sf-activity-heading h3 {
        color: #26334c;
        font-size: 14px;
        font-weight: 800;
        margin: 0 0 5px;
    }

    .sf-activity-heading p {
        color: #929caf;
        font-size: 11px;
        margin: 0;
    }

    .sf-activity-timeline {
        padding: 8px 21px;
    }

    .sf-activity-item {
        display: flex;
        gap: 14px;
        padding: 18px 0;
        border-bottom: 1px solid #edf0f5;
    }

    .sf-activity-item:last-child {
        border-bottom: none;
    }

    .sf-timeline-marker {
        width: 30px;
        height: 30px;
        min-width: 30px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #f0efff;
        color: #635bdb;
        border-radius: 10px;
        font-size: 19px;
    }

    .sf-activity-topline strong {
        color: #29364e;
        font-size: 12px;
    }

    .sf-activity-topline span {
        color: #99a2b2;
        font-size: 10px;
    }

    .sf-activity-meta {
        color: #8a95a8;
        font-size: 10px;
        margin-top: 6px;
    }

    .sf-activity-description {
        color: #59657a;
        font-size: 11px;
        line-height: 1.7;
        margin-top: 9px;
    }

    /* =========================================
       EMPTY STATE
    ========================================= */

    .sf-empty {
        padding: 32px 18px;
        text-align: center;
        color: #929caf;
        font-size: 11px;
    }

    .sf-empty-icon {
        color: #a39ae9;
        font-size: 25px;
        margin-bottom: 9px;
    }

    /* =========================================
       DARK THEME
    ========================================= */

    body[data-theme="dark"] .sf-account-workspace {
        --sf-bg: #171d2a;
        --sf-card: #222b3b;
        --sf-text: #dce4f2;
        --sf-heading: #f3f5fc;
        --sf-muted: #a2aec2;
        --sf-border: #364256;
        --sf-hover: #2b3548;
        --sf-brand-light: #343253;
    }

    body[data-theme="dark"] .sf-record-header {
        background: linear-gradient(115deg, #252b43, #242e49);
        border-color: #3a4562;
    }

    body[data-theme="dark"] .sf-record-title h1,
    body[data-theme="dark"] .sf-highlight strong,
    body[data-theme="dark"] .sf-kpi-value,
    body[data-theme="dark"] .sf-related-heading h3,
    body[data-theme="dark"] .sf-sidebar-heading,
    body[data-theme="dark"] .sf-detail-heading,
    body[data-theme="dark"] .sf-activity-heading h3,
    body[data-theme="dark"] .sf-activity-topline strong,
    body[data-theme="dark"] .sf-sidebar-info strong,
    body[data-theme="dark"] .sf-detail-value,
    body[data-theme="dark"] .sf-amount-cell {
        color: #f0f3fc !important;
    }

    body[data-theme="dark"] .sf-highlights,
    body[data-theme="dark"] .sf-kpi-card,
    body[data-theme="dark"] .sf-workspace,
    body[data-theme="dark"] .sf-related-section,
    body[data-theme="dark"] .sf-sidebar-card,
    body[data-theme="dark"] .sf-detail-section,
    body[data-theme="dark"] .sf-activity-card {
        background: #222b3b;
        border-color: #364256;
    }

    body[data-theme="dark"] .sf-highlight,
    body[data-theme="dark"] .sf-related-heading,
    body[data-theme="dark"] .sf-table td,
    body[data-theme="dark"] .sf-detail-item,
    body[data-theme="dark"] .sf-sidebar-info,
    body[data-theme="dark"] .sf-summary-row,
    body[data-theme="dark"] .sf-activity-item {
        border-color: #364256;
    }

    body[data-theme="dark"] .sf-tab-panel,
    body[data-theme="dark"] .sf-table th {
        background: #171d2a;
    }

    body[data-theme="dark"] .sf-table tbody tr:hover {
        background: #2b3548;
    }

    body[data-theme="dark"] .sf-table td,
    body[data-theme="dark"] .sf-detail-value,
    body[data-theme="dark"] .sf-activity-description {
        color: #dce4f2;
    }

    body[data-theme="dark"] .sf-sidebar-heading,
    body[data-theme="dark"] .sf-detail-heading {
        background: #293249;
    }

    body[data-theme="dark"] .sf-btn-secondary,
    body[data-theme="dark"] .sf-small-btn {
        background: #29344a;
        border-color: #45516a;
        color: #c7c5ff;
    }

    body[data-theme="dark"] .sf-kpi-icon {
        background: #343653 !important;
    }

    body[data-theme="dark"] .sf-status-badge {
        background: #344055;
    }

    body[data-theme="dark"] .sf-status-badge.green {
        color: #69d6a7;
    }

    body[data-theme="dark"] .sf-status-badge.blue {
        color: #80baff;
    }

    body[data-theme="dark"] .sf-status-badge.red {
        color: #ff929d;
    }

    body[data-theme="dark"] .sf-status-badge.orange {
        color: #ffca7d;
    }

    /* =========================================
       RESPONSIVE
    ========================================= */

    @media(max-width: 1150px) {

        .sf-related-layout {
            grid-template-columns: minmax(0, 1fr) 230px;
        }

        .sf-highlights {
            grid-template-columns: repeat(3, 1fr);
        }

        .sf-highlight:nth-child(3) {
            border-right: none;
        }

        .sf-highlight:nth-child(n+4) {
            border-top: 1px solid #edf0f5;
        }
    }

    @media(max-width: 850px) {

        .sf-record-header {
            flex-direction: column;
            align-items: flex-start;
        }

        .sf-related-layout {
            grid-template-columns: 1fr;
        }

        .sf-related-sidebar {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
        }

        .sf-kpi-grid {
            grid-template-columns: repeat(2, 1fr);
        }
    }

    @media(max-width: 600px) {

        .sf-record-actions {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            width: 100%;
        }

        .sf-record-actions .sf-btn-primary {
            grid-column: 1 / -1;
        }

        .sf-highlights {
            grid-template-columns: repeat(2, 1fr);
        }

        .sf-highlight:nth-child(odd) {
            border-right: 1px solid #edf0f5;
        }

        .sf-highlight:nth-child(even) {
            border-right: none;
        }

        .sf-kpi-grid {
            gap: 9px;
        }

        .sf-kpi-card {
            padding: 14px;
        }

        .sf-kpi-value {
            font-size: 18px;
        }

        .sf-related-sidebar {
            grid-template-columns: 1fr;
        }

        .sf-detail-grid {
            grid-template-columns: 1fr;
        }

        .sf-activity-heading {
            align-items: flex-start;
            flex-direction: column;
            gap: 12px;
        }
    }

    `;

    $("<style>")
        .attr("id", "sf-account-workspace-css")
        .text(css)
        .appendTo("head");
}
