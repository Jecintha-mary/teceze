
frappe.pages["contacts-crm"].on_page_load = function (wrapper) {
    new ContactsCRM(wrapper);
};

class ContactsCRM {
    constructor(wrapper) {
        this.page = frappe.ui.make_app_page({
            parent: wrapper,
            title: __("Contacts"),
            single_column: true
        });

        this.limit = 12;
        this.page_no = 1;
        this.contacts = [];
        this.total = 0;
        this.has_more = false;
        this.view = "grid";
        this.loading = false;
        this.request_id = 0;
        this.search_timer = null;
        this.current_contact = null;

        this.filters = {
            search: "",
            account: "",
            buying_role: "",
            is_primary: ""
        };

        this.sort_by = "modified";
        this.sort_order = "desc";

        this.inject_css();
        this.make();
        this.bind_events();
        this.load_filter_options();
        this.load_stats();
        this.load_contacts();
    }

    // =====================================================
    // PREMIUM DESIGN
    // =====================================================

    
inject_css() {
    $("#contacts-crm-premium-css").remove();

    const css = `

    /* =====================================================
       TECEZE CRM — ENTERPRISE DESIGN SYSTEM
       Salesforce-inspired Light & Dark Themes
    ===================================================== */

    .crm-workspace {
        --crm-primary: #0176d3;
        --crm-primary-dark: #014486;
        --crm-primary-soft: #eaf4ff;
        --crm-secondary: #9050e9;

        --crm-success: #2e844a;
        --crm-warning: #e4a11b;
        --crm-danger: #ea5455;
        --crm-cyan: #0d9dda;
        --crm-pink: #e653a0;

        --crm-bg: #f3f6fb;
        --crm-surface: #ffffff;
        --crm-surface-alt: #f8fafd;
        --crm-border: #e5eaf2;

        --crm-text: #182b45;
        --crm-muted: #64748b;
        --crm-subtle: #94a3b8;

        --crm-shadow:
            0 2px 8px rgba(20, 45, 85, .045);

        --crm-shadow-hover:
            0 12px 28px rgba(20, 45, 85, .11);

        color: var(--crm-text);
        background: var(--crm-bg);
        padding: 18px;
        border-radius: 13px;
        min-height: calc(100vh - 145px);
        transition: background .2s ease, color .2s ease;
    }

    /* DARK THEME */

    :is(
        body[data-theme="dark"],
        html[data-theme="dark"],
        body.dark,
        html.dark
    ) .crm-workspace {
        --crm-primary: #58a6ff;
        --crm-primary-dark: #80baff;
        --crm-primary-soft: #183654;
        --crm-secondary: #b18aff;

        --crm-success: #50d890;
        --crm-warning: #f5bd4f;
        --crm-danger: #ff777e;
        --crm-cyan: #45c5ee;
        --crm-pink: #f28ac3;

        --crm-bg: #111827;
        --crm-surface: #1c2636;
        --crm-surface-alt: #222f42;
        --crm-border: #344258;

        --crm-text: #edf3fb;
        --crm-muted: #b1bfd0;
        --crm-subtle: #8293aa;

        --crm-shadow:
            0 3px 12px rgba(0,0,0,.18);

        --crm-shadow-hover:
            0 12px 28px rgba(0,0,0,.30);
    }

    .crm-workspace,
    .crm-workspace * {
        box-sizing: border-box;
    }

    /* HEADER */

    .crm-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 15px;
        margin-bottom: 25px;
    }

    .crm-header h2 {
        color: var(--crm-text);
        font-size: 25px;
        font-weight: 750;
        letter-spacing: -.8px;
        margin: 0 0 6px;
    }

    .crm-header p {
        color: var(--crm-muted);
        font-size: 12px;
        margin: 0;
    }

    .crm-header-actions {
        display: flex;
        gap: 9px;
    }

    .crm-header-actions button {
        height: 39px;
        border-radius: 8px;
        font-size: 12px;
        font-weight: 600;
    }

    .crm-create {
        background: linear-gradient(
            110deg,
            #0176d3,
            #155eef
        ) !important;
        color: white !important;
        border: 0 !important;
        box-shadow: 0 4px 12px rgba(1,118,211,.22);
        padding: 0 18px !important;
    }

    .crm-create:hover {
        background: #014486 !important;
        transform: translateY(-1px);
    }

    /* DASHBOARD METRICS */

    .crm-stats {
        display: grid;
        grid-template-columns: repeat(4,minmax(0,1fr));
        gap: 15px;
        margin-bottom: 24px;
    }

    .crm-stat {
        position: relative;
        overflow: hidden;
        background: var(--crm-surface);
        border: 1px solid var(--crm-border);
        border-radius: 12px;
        padding: 17px 18px;
        box-shadow: var(--crm-shadow);
        transition: .2s ease;
    }

    .crm-stat:hover {
        transform: translateY(-3px);
        box-shadow: var(--crm-shadow-hover);
    }

    .crm-stat::before {
        content: "";
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        width: 4px;
        background: var(--crm-primary);
    }

    .crm-stat:nth-child(2)::before {
        background: var(--crm-success);
    }

    .crm-stat:nth-child(3)::before {
        background: var(--crm-secondary);
    }

    .crm-stat:nth-child(4)::before {
        background: var(--crm-warning);
    }

    .crm-stat-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        color: var(--crm-muted);
        font-size: 11px;
        font-weight: 650;
        margin-bottom: 13px;
    }

    .crm-stat-icon {
        width: 36px;
        height: 36px;
        display: flex;
        justify-content: center;
        align-items: center;
        border-radius: 10px;
        font-size: 17px;
        background: var(--crm-primary-soft);
        color: var(--crm-primary);
    }

    .crm-stat:nth-child(2) .crm-stat-icon {
        background: rgba(46,132,74,.12);
        color: var(--crm-success);
    }

    .crm-stat:nth-child(3) .crm-stat-icon {
        background: rgba(144,80,233,.12);
        color: var(--crm-secondary);
    }

    .crm-stat:nth-child(4) .crm-stat-icon {
        background: rgba(228,161,27,.13);
        color: var(--crm-warning);
    }

    .crm-stat-number {
        font-size: 29px;
        line-height: 1.2;
        font-weight: 750;
        letter-spacing: -1px;
        color: var(--crm-text);
    }

    .crm-stat-description {
        color: var(--crm-subtle);
        font-size: 10px;
        margin-top: 7px;
    }

    /* TOOLBAR */

    .crm-toolbar {
        display: flex;
        align-items: center;
        gap: 9px;
        flex-wrap: wrap;
        background: var(--crm-surface);
        border: 1px solid var(--crm-border);
        padding: 12px;
        border-radius: 11px;
        box-shadow: var(--crm-shadow);
    }

    .crm-search-box {
        position: relative;
        flex: 1;
        min-width: 230px;
    }

    .crm-search-box span {
        position: absolute;
        left: 13px;
        top: 10px;
        z-index: 2;
        color: var(--crm-muted);
        font-size: 16px;
    }

    .crm-search,
    .crm-filter {
        height: 40px !important;
        background: var(--crm-surface-alt) !important;
        border: 1px solid var(--crm-border) !important;
        color: var(--crm-text) !important;
        border-radius: 7px !important;
        font-size: 11px !important;
        box-shadow: none !important;
    }

    .crm-search {
        padding-left: 38px !important;
    }

    .crm-search:focus,
    .crm-filter:focus {
        border-color: var(--crm-primary) !important;
        box-shadow: 0 0 0 3px rgba(1,118,211,.12) !important;
    }

    .crm-filter {
        min-width: 125px;
        max-width: 180px;
    }

    .crm-view {
        display: flex;
        align-items: center;
        gap: 3px;
        height: 40px;
        padding: 3px;
        background: var(--crm-surface-alt);
        border: 1px solid var(--crm-border);
        border-radius: 7px;
    }

    .crm-view button {
        height: 32px;
        width: 34px;
        border: 0;
        border-radius: 5px;
        background: transparent;
        color: var(--crm-muted);
        cursor: pointer;
    }

    .crm-view button.active {
        background: var(--crm-primary);
        color: white;
        box-shadow: 0 2px 6px rgba(1,118,211,.2);
    }

    /* RESULTS */

    .crm-results-heading {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin: 20px 2px 15px;
    }

    .crm-results-text {
        color: var(--crm-muted);
        font-size: 12px;
    }

    .crm-results-text strong {
        color: var(--crm-text);
        font-weight: 750;
    }

    .crm-clear {
        color: var(--crm-primary);
        border: 0;
        background: transparent;
        font-size: 11px;
        cursor: pointer;
    }

    /* CONTACT GRID */

    .crm-card-grid {
        display: grid;
        grid-template-columns: repeat(4,minmax(0,1fr));
        gap: 16px;
    }

    .crm-card {
        position: relative;
        display: flex;
        flex-direction: column;
        min-width: 0;
        min-height: 325px;
        padding: 18px;
        background: var(--crm-surface);
        border: 1px solid var(--crm-border);
        border-radius: 13px;
        box-shadow: var(--crm-shadow);
        cursor: pointer;
        transition: transform .2s ease, box-shadow .2s ease,
                    border-color .2s ease;
    }

    .crm-card::before {
        content: "";
        position: absolute;
        top: 0;
        left: 18px;
        right: 18px;
        height: 3px;
        border-radius: 0 0 4px 4px;
        background: linear-gradient(
            90deg,
            var(--crm-primary),
            var(--crm-secondary)
        );
        opacity: 0;
        transition: opacity .2s ease;
    }

    .crm-card:hover {
        transform: translateY(-4px);
        border-color: var(--crm-primary);
        box-shadow: var(--crm-shadow-hover);
    }

    .crm-card:hover::before {
        opacity: 1;
    }

    .crm-card-top {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 16px;
    }

    .crm-avatar {
        width: 56px;
        height: 56px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 15px;
        color: white;
        font-size: 17px;
        font-weight: 750;
        box-shadow: 0 5px 12px rgba(0,0,0,.12);
    }

    .crm-primary {
        padding: 5px 10px;
        background: rgba(46,132,74,.12);
        color: var(--crm-success);
        border: 1px solid rgba(46,132,74,.17);
        border-radius: 20px;
        font-size: 9px;
        font-weight: 750;
    }

    .crm-card-identity {
        min-height: 105px;
        text-align: left;
    }

    .crm-card-identity h4 {
        color: var(--crm-text);
        font-size: 15px;
        font-weight: 750;
        margin: 2px 0 6px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .crm-designation {
        color: var(--crm-muted);
        font-size: 11px;
        margin-bottom: 9px;
    }

    .crm-account {
        color: var(--crm-primary);
        font-size: 11px;
        font-weight: 600;
        margin-bottom: 9px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .crm-role {
        display: inline-flex;
        align-items: center;
        padding: 5px 10px;
        border-radius: 6px;
        border: 1px solid rgba(1,118,211,.2);
        background: var(--crm-primary-soft);
        color: var(--crm-primary);
        font-size: 10px;
        font-weight: 650;
    }

    .crm-contact-details {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 15px 0;
        margin-top: 8px;
        border-top: 1px solid var(--crm-border);
        border-bottom: 1px solid var(--crm-border);
        min-height: 75px;
    }

    .crm-contact-row {
        display: flex;
        align-items: center;
        gap: 9px;
        color: var(--crm-muted);
        font-size: 11px;
        min-width: 0;
    }

    .crm-contact-row a {
        color: var(--crm-muted);
        text-decoration: none;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .crm-contact-row a:hover {
        color: var(--crm-primary);
    }

    .crm-card-footer {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 5px;
        margin-top: auto;
        padding-top: 13px;
    }

    .crm-modified {
        color: var(--crm-subtle);
        font-size: 9px;
    }

    .crm-details-btn {
        color: var(--crm-primary);
        background: transparent;
        border: 0;
        font-size: 10px;
        font-weight: 750;
        cursor: pointer;
    }

    .crm-details-btn:hover {
        color: var(--crm-primary-dark);
    }

    /* TABLE */

    .crm-table-wrap {
        background: var(--crm-surface);
        border: 1px solid var(--crm-border);
        border-radius: 11px;
        overflow-x: auto;
        box-shadow: var(--crm-shadow);
    }

    .crm-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 11px;
    }

    .crm-table th {
        padding: 15px 13px;
        background: var(--crm-surface-alt);
        color: var(--crm-muted);
        text-align: left;
        font-weight: 750;
        border-bottom: 1px solid var(--crm-border);
        white-space: nowrap;
    }

    .crm-table td {
        padding: 14px 13px;
        color: var(--crm-text);
        border-bottom: 1px solid var(--crm-border);
    }

    .crm-table tr:hover td {
        background: var(--crm-primary-soft);
    }

    .crm-table-name {
        color: var(--crm-primary);
        font-weight: 700;
        cursor: pointer;
    }

    .crm-mini-avatar {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        border-radius: 9px;
        color: white;
        font-size: 10px;
        font-weight: 700;
        margin-right: 8px;
        vertical-align: middle;
    }

    /* PAGINATION */

    .crm-pagination {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
        padding: 17px 3px;
        margin-top: 16px;
        border-top: 1px solid var(--crm-border);
    }

    .crm-page-info {
        color: var(--crm-muted);
        font-size: 11px;
    }

    .crm-page-actions {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .crm-page-actions button,
    .crm-page-size {
        height: 35px;
        min-width: 35px;
        border: 1px solid var(--crm-border);
        background: var(--crm-surface);
        color: var(--crm-text);
        border-radius: 7px;
    }

    .crm-page-size {
        padding: 0 8px;
        font-size: 11px;
    }

    .crm-page-actions button:disabled {
        opacity: .35;
        cursor: not-allowed;
    }

    /* EMPTY AND LOADING */

    .crm-empty {
        padding: 65px 20px;
        background: var(--crm-surface);
        border: 1px dashed var(--crm-border);
        border-radius: 12px;
        text-align: center;
    }

    .crm-empty h4 {
        color: var(--crm-text);
        font-size: 16px;
        font-weight: 750;
    }

    .crm-empty p,
    .crm-loading {
        color: var(--crm-muted);
        font-size: 12px;
    }

    .crm-loading {
        padding: 65px 20px;
        text-align: center;
    }

    /* DRAWER */

    .crm-backdrop {
        position: fixed;
        inset: 0;
        z-index: 1050;
        background: rgba(5,15,35,.48);
        opacity: 0;
        visibility: hidden;
        transition: .2s;
    }

    .crm-backdrop.open {
        opacity: 1;
        visibility: visible;
    }

    .crm-drawer {
        position: fixed;
        top: 0;
        right: 0;
        width: min(500px,95vw);
        height: 100vh;
        z-index: 1051;
        display: flex;
        flex-direction: column;
        background: var(--crm-surface);
        color: var(--crm-text);
        box-shadow: -12px 0 40px rgba(0,0,0,.16);
        transform: translateX(100%);
        transition: transform .25s ease;
    }

    .crm-drawer.open {
        transform: translateX(0);
    }

    .crm-drawer-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 18px 22px;
        border-bottom: 1px solid var(--crm-border);
    }

    .crm-drawer-header strong {
        color: var(--crm-text);
        font-size: 14px;
    }

    .crm-drawer-close {
        width: 32px;
        height: 32px;
        border: 0;
        border-radius: 7px;
        background: var(--crm-surface-alt);
        color: var(--crm-text);
        font-size: 18px;
    }

    .crm-drawer-body {
        flex: 1;
        overflow-y: auto;
        padding: 22px;
    }

    .crm-profile {
        display: flex;
        align-items: center;
        gap: 16px;
        padding-bottom: 21px;
        border-bottom: 1px solid var(--crm-border);
    }

    .crm-profile-avatar {
        width: 65px;
        height: 65px;
        flex: 0 0 65px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 15px;
        color: white;
        font-size: 20px;
        font-weight: 750;
    }

    .crm-profile h3 {
        color: var(--crm-text);
        font-size: 19px;
        font-weight: 750;
        margin: 0 0 7px;
    }

    .crm-profile p {
        color: var(--crm-muted);
        font-size: 11px;
    }

    .crm-drawer-actions {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
        margin: 18px 0;
    }

    .crm-drawer-actions a,
    .crm-drawer-actions button {
        padding: 9px 13px;
        background: var(--crm-surface-alt);
        color: var(--crm-text);
        border: 1px solid var(--crm-border);
        border-radius: 7px;
        font-size: 11px;
        text-decoration: none;
    }

    .crm-drawer-actions .crm-edit {
        background: var(--crm-primary);
        color: white;
        border-color: var(--crm-primary);
    }

    .crm-section {
        padding: 20px 0;
        border-bottom: 1px solid var(--crm-border);
    }

    .crm-section h5 {
        color: var(--crm-muted);
        font-size: 10px;
        font-weight: 750;
        letter-spacing: .7px;
        text-transform: uppercase;
        margin: 0 0 17px;
    }

    .crm-detail-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 20px 14px;
    }

    .crm-detail-field label {
        display: block;
        color: var(--crm-subtle);
        font-size: 10px;
        margin-bottom: 6px;
    }

    .crm-detail-field div {
        color: var(--crm-text);
        font-size: 12px;
        overflow-wrap: anywhere;
    }

    /* FORM CONTROLS */

    .crm-workspace select,
    .crm-workspace input {
        color-scheme: light;
    }

    :is(
        body[data-theme="dark"],
        html[data-theme="dark"],
        body.dark,
        html.dark
    ) .crm-workspace select,
    :is(
        body[data-theme="dark"],
        html[data-theme="dark"],
        body.dark,
        html.dark
    ) .crm-workspace input {
        color-scheme: dark;
    }

    /* RESPONSIVE */

    @media(max-width:1250px) {
        .crm-card-grid {
            grid-template-columns: repeat(3,minmax(0,1fr));
        }
    }

    @media(max-width:950px) {
        .crm-card-grid {
            grid-template-columns: repeat(2,minmax(0,1fr));
        }

        .crm-stats {
            grid-template-columns: repeat(2,minmax(0,1fr));
        }
    }

    @media(max-width:600px) {
        .crm-workspace {
            padding: 10px;
        }

        .crm-card-grid,
        .crm-stats {
            grid-template-columns: 1fr;
        }

        .crm-header {
            align-items: flex-start;
            flex-direction: column;
        }

        .crm-search-box {
            flex-basis: 100%;
        }

        .crm-filter {
            flex: 1;
            max-width: none;
        }

        .crm-detail-grid {
            grid-template-columns: 1fr;
        }
    }
    `;

    $("<style>", {
        id: "contacts-crm-premium-css",
        text: css
    }).appendTo("head");
}


    // =====================================================
    // PAGE STRUCTURE
    // =====================================================

    make() {
        this.page.set_title(__("Contacts"));

        this.$container = $(`
            <div class="crm-workspace">

                <div class="crm-header">
                    <div>
                        <h2>${__("Contacts")}</h2>
                        <p>${__("Manage your business relationships and key contacts.")}</p>
                    </div>

                    <div class="crm-header-actions">
                        <button class="btn btn-default crm-refresh">
                            ↻ ${__("Refresh")}
                        </button>
                       
                    </div>
                </div>

                <div class="crm-stats">

                    <div class="crm-stat">
                        <div class="crm-stat-heading">
                            ${__("Total Contacts")}
                            <span class="crm-stat-icon">♙</span>
                        </div>
                        <div class="crm-stat-number" data-stat="total">—</div>
                        <div class="crm-stat-description">${__("Accessible contacts")}</div>
                    </div>

                    <div class="crm-stat">
                        <div class="crm-stat-heading">
                            ${__("Primary Contacts")}
                            <span class="crm-stat-icon">★</span>
                        </div>
                        <div class="crm-stat-number" data-stat="primary">—</div>
                        <div class="crm-stat-description">${__("Primary relationships")}</div>
                    </div>

                    <div class="crm-stat">
                        <div class="crm-stat-heading">
                            ${__("Accounts")}
                            <span class="crm-stat-icon">▦</span>
                        </div>
                        <div class="crm-stat-number" data-stat="accounts">—</div>
                        <div class="crm-stat-description">${__("Associated accounts")}</div>
                    </div>

                    <div class="crm-stat">
                        <div class="crm-stat-heading">
                            ${__("Filtered Contacts")}
                            <span class="crm-stat-icon">⌕</span>
                        </div>
                        <div class="crm-stat-number" data-stat="filtered">—</div>
                        <div class="crm-stat-description">${__("Current search results")}</div>
                    </div>

                </div>

                <div class="crm-toolbar">

                    <div class="crm-search-box">
                        <span>⌕</span>
                        <input class="form-control crm-search"
                            placeholder="${__("Search name, email, mobile or account...")}">
                    </div>

                    <select class="form-control crm-filter crm-account">
                        <option value="">${__("All Accounts")}</option>
                    </select>

                    <select class="form-control crm-filter crm-role">
                        <option value="">${__("All Buying Roles")}</option>
                    </select>

                    <select class="form-control crm-filter crm-primary-filter">
                        <option value="">${__("All Contacts")}</option>
                        <option value="1">${__("Primary Only")}</option>
                        <option value="0">${__("Non-primary")}</option>
                    </select>

                    <select class="form-control crm-filter crm-sort">
                        <option value="modified|desc">${__("Recently Modified")}</option>
                        <option value="modified|asc">${__("Oldest Modified")}</option>
                        <option value="full_name|asc">${__("Name A-Z")}</option>
                        <option value="full_name|desc">${__("Name Z-A")}</option>
                        <option value="parent_account|asc">${__("Account A-Z")}</option>
                    </select>

                    <div class="crm-view">
                        <button class="crm-grid-btn active" title="${__("Grid")}">▦</button>
                        <button class="crm-table-btn" title="${__("Table")}">☷</button>
                    </div>

                </div>

                <div class="crm-results-heading">
                    <div class="crm-results-text"></div>
                    <button class="crm-clear">${__("Clear filters")} ×</button>
                </div>

                <div class="crm-content">
                    <div class="crm-loading">${__("Loading contacts...")}</div>
                </div>

                <div class="crm-pagination">
                    <div class="crm-page-info"></div>
                    <div class="crm-page-actions">
                        <select class="crm-page-size">
                            <option value="12">12 / ${__("page")}</option>
                            <option value="24">24 / ${__("page")}</option>
                            <option value="36">36 / ${__("page")}</option>
                            <option value="60">60 / ${__("page")}</option>
                        </select>
                        <button class="crm-prev">←</button>
                        <span class="crm-page-number"></span>
                        <button class="crm-next">→</button>
                    </div>
                </div>

                <div class="crm-backdrop"></div>

                <aside class="crm-drawer">
                    <div class="crm-drawer-header">
                        <strong>${__("Contact Overview")}</strong>
                        <button class="crm-drawer-close">×</button>
                    </div>
                    <div class="crm-drawer-body">
                        <div class="crm-loading">${__("Select a contact")}</div>
                    </div>
                </aside>

            </div>
        `);

        this.page.main.empty().append(this.$container);
        this.$content = this.$container.find(".crm-content");
    }

    // =====================================================
    // EVENTS
    // =====================================================

    bind_events() {
        const $root = this.$container;

        $root.on("click", ".crm-create", () => this.new_contact());

        $root.on("click", ".crm-refresh", () => {
            this.load_stats();
            this.load_contacts(true);
        });

        $root.on("input", ".crm-search", () => {
            clearTimeout(this.search_timer);

            this.search_timer = setTimeout(() => {
                this.filters.search = $root.find(".crm-search").val().trim();
                this.load_contacts(true);
            }, 350);
        });

        $root.on("change", ".crm-account", () => {
            this.filters.account = $root.find(".crm-account").val();
            this.load_contacts(true);
        });

        $root.on("change", ".crm-role", () => {
            this.filters.buying_role = $root.find(".crm-role").val();
            this.load_contacts(true);
        });

        $root.on("change", ".crm-primary-filter", () => {
            this.filters.is_primary = $root.find(".crm-primary-filter").val();
            this.load_contacts(true);
        });

        $root.on("change", ".crm-sort", () => {
            const parts = $root.find(".crm-sort").val().split("|");
            this.sort_by = parts[0];
            this.sort_order = parts[1];
            this.load_contacts(true);
        });

        $root.on("click", ".crm-grid-btn", () => {
            this.view = "grid";
            this.update_view();
            this.render_contacts();
        });

        $root.on("click", ".crm-table-btn", () => {
            this.view = "table";
            this.update_view();
            this.render_contacts();
        });

        $root.on("click", ".crm-clear", () => this.clear_filters());

        $root.on("change", ".crm-page-size", () => {
            this.limit = Number($root.find(".crm-page-size").val());
            this.load_contacts(true);
        });

        $root.on("click", ".crm-prev", () => {
            if (this.page_no > 1) {
                this.page_no--;
                this.load_contacts();
            }
        });

        $root.on("click", ".crm-next", () => {
            if (this.has_more) {
                this.page_no++;
                this.load_contacts();
            }
        });

        $root.on("click", ".crm-card", (e) => {
            if ($(e.target).closest("input,button,a").length) return;
            this.open_drawer($(e.currentTarget).attr("data-name"));
        });

        $root.on("click", ".crm-open-contact", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.open_drawer($(e.currentTarget).attr("data-name"));
        });

        $root.on("change", ".crm-card-select", (e) => {
            const name = $(e.currentTarget).val();
            if (e.currentTarget.checked) this.selected.add(name);
            else this.selected.delete(name);
        });

        $root.on("click", ".crm-drawer-close,.crm-backdrop", () => {
            this.close_drawer();
        });

        $root.on("click", ".crm-edit", () => {
            const name = this.current_contact;
            if (!name) return;
            this.close_drawer();
            frappe.set_route("Form", "Contacts", name);
        });

        $(document).on("keydown.contacts_crm", (e) => {
            if (e.key === "Escape") this.close_drawer();
        });
    }

    // =====================================================
    // FILTER OPTIONS
    // =====================================================

    load_filter_options() {
        frappe.call({
            method: "teceze.teceze_crm.page.contacts_crm.contacts_crm.get_filter_options",

            callback: (r) => {
                const data = r.message || {};

                (data.accounts || []).forEach(value => {
                    this.$container.find(".crm-account").append(
                        $("<option>").val(value).text(value)
                    );
                });

                (data.buying_roles || []).forEach(value => {
                    this.$container.find(".crm-role").append(
                        $("<option>").val(value).text(value)
                    );
                });
            },

            error: (r) => {
                console.error("Contact filter API failed:", r);
            }
        });
    }

    // =====================================================
    // STATISTICS
    // =====================================================

    load_stats() {
        frappe.call({
            method: "teceze.teceze_crm.page.contacts_crm.contacts_crm.get_dashboard_stats",

            callback: (r) => {
                const data = r.message || {};

                this.set_stat("total", data.total_contacts);
                this.set_stat("primary", data.primary_contacts);
                this.set_stat("accounts", data.account_count);
            },

            error: (r) => {
                console.error("Contact dashboard API failed:", r);
                this.$container.find('[data-stat]').text("—");
            }
        });
    }

    set_stat(key, value) {
        this.$container.find(`[data-stat="${key}"]`).text(
            Number(value || 0).toLocaleString()
        );
    }

    // =====================================================
    // CONTACT LIST API
    // =====================================================

    load_contacts(reset = false) {
        if (this.loading) return;

        if (reset) this.page_no = 1;

        this.loading = true;

        const id = ++this.request_id;
        const start = (this.page_no - 1) * this.limit;

        this.$container.find(".crm-prev,.crm-next").prop("disabled", true);

        if (reset) {
            this.$content.html(
                `<div class="crm-loading">${__("Loading contacts...")}</div>`
            );
        }

        frappe.call({
            method: "teceze.teceze_crm.page.contacts_crm.contacts_crm.get_contacts",

            args: {
                start: start,
                page_length: this.limit,
                search: this.filters.search,
                account: this.filters.account,
                buying_role: this.filters.buying_role,
                is_primary: this.filters.is_primary,
                sort_by: this.sort_by,
                sort_order: this.sort_order
            },

            callback: (r) => {
                if (id !== this.request_id) return;

                const data = r.message || {};

                this.contacts = data.data || [];
                this.total = Number(data.total_count || 0);
                this.has_more = !!data.has_more;
                this.start = start;

                this.set_stat("filtered", this.total);
                this.render_contacts();
            },

            error: (r) => {
                if (id !== this.request_id) return;

                console.error("Contacts API failed:", r);

                this.$content.html(`
                    <div class="crm-empty">
                        <h4>${__("Unable to load contacts")}</h4>
                        <p>${__("Check the server error log and your permissions.")}</p>
                    </div>
                `);
            },

            always: () => {
                if (id !== this.request_id) return;

                this.loading = false;
                this.update_pagination();
            }
        });
    }

    // =====================================================
    // RENDER CONTACTS
    // =====================================================

    render_contacts() {
        const count = this.contacts.length;
        const first = count ? this.start + 1 : 0;
        const last = this.start + count;

        this.$container.find(".crm-results-text").html(
            `<strong>${this.total.toLocaleString()}</strong> ${__("contacts")} · ${__("Showing")} ${first}-${last}`
        );

        if (!count) {
            this.$content.html(`
                <div class="crm-empty">
                    <div style="font-size:30px;margin-bottom:12px">♙</div>
                    <h4>${__("No contacts found")}</h4>
                    <p>${__("Try changing your filters or search.")}</p>
                    <button class="btn btn-primary crm-empty-create">
                        ${__("Create Contact")}
                    </button>
                </div>
            `);

            this.$content.find(".crm-empty-create").on(
                "click", () => this.new_contact()
            );
            return;
        }

        if (this.view === "grid") {
            this.$content.html(`
                <div class="crm-card-grid">
                    ${this.contacts.map(c => this.get_card(c)).join("")}
                </div>
            `);
        } else {
            this.$content.html(this.get_table());
        }

        this.update_pagination();
    }

    get_card(c) {
        const name = this.escape(c.name);
        const full = this.escape(c.full_name || c.name);
        const email = this.escape(c.email);
        const mobile = this.escape(c.mobile_no);
        const phone = this.escape(c.phone);
        const account = this.escape(c.parent_account || "No Account");
        const title = this.escape(c.title);
        const role = this.escape(c.buying_role);
        const color = this.avatar_color(full);

        return `
            <div class="crm-card" data-name="${name}">

                <input type="checkbox"
                    class="crm-card-select"
                    value="${name}"
                    title="${__("Select contact")}">

                <div class="crm-card-top">
                    <div class="crm-avatar" style="background:${color}">
                        ${this.initials(full)}
                    </div>

                    ${c.is_primary
                        ? `<span class="crm-primary">${__("Primary")}</span>`
                        : ""
                    }
                </div>

                <div class="crm-card-identity">
                    <h4>${full}</h4>
                    ${title ? `<div class="crm-designation">${title}</div>` : ""}
                    <div class="crm-account">▦ ${account}</div>
                    ${role ? `<span class="crm-role">${role}</span>` : ""}
                </div>

                <div class="crm-contact-details">
                    ${email ? `
                        <div class="crm-contact-row">
                            ✉ <a href="mailto:${email}">${email}</a>
                        </div>
                    ` : ""}

                    ${mobile ? `
                        <div class="crm-contact-row">
                            ☎ <a href="tel:${mobile}">${mobile}</a>
                        </div>
                    ` : ""}

                    ${phone && phone !== mobile ? `
                        <div class="crm-contact-row">
                            ☎ <a href="tel:${phone}">${phone}</a>
                        </div>
                    ` : ""}
                </div>

                <div class="crm-card-footer">
                    <span class="crm-modified">
                        ${__("Updated")} ${this.format_date(c.modified)}
                    </span>

                    <button class="crm-details-btn crm-open-contact"
                        data-name="${name}">
                        ${__("View Details")} →
                    </button>
                </div>
            </div>
        `;
    }

    // =====================================================
    // TABLE
    // =====================================================

    get_table() {
        return `
            <div class="crm-table-wrap">
                <table class="crm-table">
                    <thead>
                        <tr>
                            <th>${__("Contact")}</th>
                            <th>${__("Account")}</th>
                            <th>${__("Email")}</th>
                            <th>${__("Mobile")}</th>
                            <th>${__("Buying Role")}</th>
                            <th>${__("Primary")}</th>
                            <th>${__("Modified")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${this.contacts.map(c => {
                            const name = this.escape(c.name);
                            const full = this.escape(c.full_name || c.name);

                            return `
                                <tr>
                                    <td>
                                        <span class="crm-mini-avatar"
                                            style="background:${this.avatar_color(full)}">
                                            ${this.initials(full)}
                                        </span>
                                        <span class="crm-table-name crm-open-contact"
                                            data-name="${name}">${full}</span>
                                    </td>
                                    <td>${this.escape(c.parent_account || "—")}</td>
                                    <td>${this.escape(c.email || "—")}</td>
                                    <td>${this.escape(c.mobile_no || "—")}</td>
                                    <td>${this.escape(c.buying_role || "—")}</td>
                                    <td>${c.is_primary ? __("Yes") : __("No")}</td>
                                    <td>${this.format_date(c.modified)}</td>
                                </tr>
                            `;
                        }).join("")}
                    </tbody>
                </table>
            </div>
        `;
    }

    // =====================================================
    // CONTACT PREVIEW DRAWER
    // =====================================================

    open_drawer(name) {
        this.current_contact = name;

        this.$container.find(".crm-drawer,.crm-backdrop").addClass("open");

        this.$container.find(".crm-drawer-body").html(
            `<div class="crm-loading">${__("Loading contact...")}</div>`
        );

        frappe.call({
            method: "teceze.teceze_crm.page.contacts_crm.contacts_crm.get_contact_details",

            args: { contact_name: name },

            callback: (r) => {
                if (this.current_contact !== name || !r.message) return;
                this.render_drawer(r.message);
            },

            error: (r) => {
                console.error("Contact detail API failed:", r);

                this.$container.find(".crm-drawer-body").html(
                    `<div class="crm-loading">${__("Unable to load contact details.")}</div>`
                );
            }
        });
    }

    render_drawer(c) {
        const full = this.escape(c.full_name || c.name);
        const color = this.avatar_color(full);

        const fields = [
            ["Account", c.parent_account],
            ["Designation", c.title],
            ["Email", c.email],
            ["Mobile", c.mobile_no],
            ["Phone", c.phone],
            ["Buying Role", c.buying_role],
            ["Primary Contact", c.is_primary ? "Yes" : "No"],
            ["Gender", c.gender],
            ["Owner", c.owner],
            ["Modified", this.format_date(c.modified)]
        ];

        this.$container.find(".crm-drawer-body").html(`
            <div class="crm-profile">
                <div class="crm-profile-avatar" style="background:${color}">
                    ${this.initials(full)}
                </div>
                <div>
                    <h3>${full}</h3>
                    <p>${this.escape(c.title || "Contact")}
                        ${c.parent_account
                            ? " · " + this.escape(c.parent_account)
                            : ""
                        }
                    </p>
                    ${c.is_primary
                        ? `<span class="crm-primary">${__("Primary Contact")}</span>`
                        : ""
                    }
                </div>
            </div>

            <div class="crm-drawer-actions">
                ${c.email
                    ? `<a href="mailto:${this.escape(c.email)}">✉ ${__("Email")}</a>`
                    : ""
                }
                ${c.mobile_no
                    ? `<a href="tel:${this.escape(c.mobile_no)}">☎ ${__("Call")}</a>`
                    : ""
                }
                <button class="crm-edit">${__("Edit Contact")}</button>
            </div>

            <div class="crm-section">
                <h5>${__("Contact Information")}</h5>
                <div class="crm-detail-grid">
                    ${fields.map(([label, value]) => `
                        <div class="crm-detail-field">
                            <label>${__(label)}</label>
                            <div>${this.escape(value || "—")}</div>
                        </div>
                    `).join("")}
                </div>
            </div>
        `);
    }

    close_drawer() {
        this.current_contact = null;
        this.$container.find(".crm-drawer,.crm-backdrop").removeClass("open");
    }

    // =====================================================
    // FILTERS AND PAGINATION
    // =====================================================

    clear_filters() {
        this.filters = {
            search: "",
            account: "",
            buying_role: "",
            is_primary: ""
        };

        this.$container.find(".crm-search,.crm-account,.crm-role,.crm-primary-filter").val("");
        this.$container.find(".crm-sort").val("modified|desc");

        this.sort_by = "modified";
        this.sort_order = "desc";

        this.load_contacts(true);
    }

    update_view() {
        this.$container.find(".crm-grid-btn,.crm-table-btn").removeClass("active");

        this.$container.find(
            this.view === "grid" ? ".crm-grid-btn" : ".crm-table-btn"
        ).addClass("active");
    }

    update_pagination() {
        const first = this.contacts.length ? this.start + 1 : 0;
        const last = this.start + this.contacts.length;
        const pages = Math.max(1, Math.ceil(this.total / this.limit));

        this.$container.find(".crm-page-info").text(
            `${__("Showing")} ${first}-${last} ${__("of")} ${this.total}`
        );

        this.$container.find(".crm-page-number").text(
            `${this.page_no} / ${pages}`
        );

        this.$container.find(".crm-prev").prop(
            "disabled", this.page_no <= 1 || this.loading
        );

        this.$container.find(".crm-next").prop(
            "disabled", !this.has_more || this.loading
        );
    }

    // =====================================================
    // HELPERS
    // =====================================================

    initials(value) {
        return String(value || "")
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map(x => x[0])
            .slice(0, 2)
            .join("")
            .toUpperCase() || "?";
    }

    avatar_color(value) {
        const colors = [
            "#2585cf", "#ed8b24", "#0eaa85", "#8462d9",
            "#db579b", "#d7a000", "#169eaf", "#dc5656"
        ];

        let hash = 0;

        for (let i = 0; i < value.length; i++) {
            hash = value.charCodeAt(i) + ((hash << 5) - hash);
        }

        return colors[Math.abs(hash) % colors.length];
    }

    format_date(value) {
        if (!value) return "—";

        try {
            return frappe.datetime.str_to_user(value);
        } catch (e) {
            return this.escape(value);
        }
    }

    escape(value) {
        return frappe.utils.escape_html(
            String(value == null ? "" : value)
        );
    }

    new_contact() {
        frappe.new_doc("Contacts");
    }
}
