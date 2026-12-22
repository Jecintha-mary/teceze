
window.teceze = window.teceze || {};

(function (ns) {
    "use strict";

    if (ns.loaded) return;
    ns.loaded = true;

    const ITEM_TABLE = "items";
    const CACHE_TTL = 5 * 60 * 1000;
    const MAX_CACHE_SIZE = 200;

    const OPPORTUNITY_API =
        "teceze.teceze.overrides.opportunity.";

    const CLARIFICATION_API =
        "teceze.api.clarification.";

    const doc_cache = new Map();
    const item_requests = new Map();
    const original_reqd = new Map();
    const mappings_registered = new Set();

    const esc = value =>
        frappe.utils.escape_html(String(value ?? ""));

    const is_blank = value =>
        value === null ||
        value === undefined ||
        value === "";

    const norm = value =>
        String(value ?? "")
            .trim()
            .toLowerCase()
            .replace(/[\s_-]+/g, "");

    const value_fields = doctype =>
        frappe.get_meta(doctype).fields.filter(
            df => !frappe.model.no_value_type.includes(df.fieldtype)
        );

    function match_field(fields, name) {

        const key = norm(name);

        if (!key) return null;

        return fields.find(
            df =>
                norm(df.fieldname) === key ||
                norm(df.label) === key
        ) || null;
    }

async function calculate_usd_value(frm) {
    const { name, currency, company } = frm.doc;

    if (!currency || !company || !flt(frm.doc.opportunity_amount)) {
        return frm.set_value("custom_usd_value", 0);
    }

    let rate = 1;

    if (currency !== "USD") {
        const { message } = await frappe.call({
            method: "teceze.teceze.overrides.opportunity.get_opportunity_exchange_rate",
            args: {
                currency,
                company,
                target_currency: "USD"
            }
        });

        rate = message;
    }

    if (
        frm.doc.name !== name ||
        frm.doc.currency !== currency ||
        frm.doc.company !== company
    ) {
        return;
    }

    await frm.set_value(
        "custom_usd_value",
        flt(frm.doc.opportunity_amount * rate, 2)
    );
}
    function set_values(doctype, name, values) {

        return frappe.call({
            method: "frappe.client.set_value",
            args: {
                doctype,
                name,
                fieldname: values
            }
        });
    }

    function cleanup_cache(cache) {

        const now = Date.now();

        for (const [key, value] of cache.entries()) {

            if (now - value.time >= CACHE_TTL) {
                cache.delete(key);
            }
        }

        while (cache.size >= MAX_CACHE_SIZE) {

            const first_key = cache.keys().next().value;

            cache.delete(first_key);
        }
    }

    async function get_cached_doc(doctype, name) {

        if (!doctype || !name) {
            throw new Error("Document type and name are required.");
        }

        const key = JSON.stringify([doctype, name]);

        const cached = doc_cache.get(key);

        if (
            cached &&
            Date.now() - cached.time < CACHE_TTL
        ) {
            return cached.promise;
        }

        cleanup_cache(doc_cache);

        const promise = frappe.db.get_doc(
            doctype,
            name
        );

        doc_cache.set(key, {
            promise,
            time: Date.now()
        });

        try {

            return await promise;

        } catch (error) {

            if (doc_cache.get(key)?.promise === promise) {
                doc_cache.delete(key);
            }

            throw error;
        }
    }

    function clear_doc_cache(doctype, name) {

        if (doctype && name) {

            doc_cache.delete(
                JSON.stringify([doctype, name])
            );

            return;
        }

        doc_cache.clear();
    }

    Object.assign(ns, {
        norm,
        match_field,
        value_fields,
        set_values,
        get_cached_doc,
        clear_doc_cache
    });

    async function get_or_create_item(item_code) {

        item_code = String(item_code || "").trim();

        if (!item_code) {
            throw new Error("Item code is required.");
        }

        const { message } = await frappe.db.get_value(
            "Item",
            { item_code },
            [
                "name",
                "item_code",
                "item_name",
                "stock_uom"
            ]
        );

        if (message?.name) {
            return message;
        }

        return frappe.db.insert({
            doctype: "Item",
            item_code,
            item_name: item_code,
            item_group: "All Item Groups",
            stock_uom: "Nos",
            is_stock_item: 0,
            is_sales_item: 1,
            is_purchase_item: 0
        });
    }

    async function get_item(item_code) {

        const key = String(item_code || "").trim();

        if (!key) {
            throw new Error("Item code is required.");
        }

        if (item_requests.has(key)) {
            return item_requests.get(key);
        }

        const promise = get_or_create_item(key);

        item_requests.set(key, promise);

        try {

            return await promise;

        } finally {

            if (item_requests.get(key) === promise) {
                item_requests.delete(key);
            }
        }
    }

    ns.fill_row = function (frm, row) {

        const cached = frm.sv_item;

        if (
            !row ||
            !cached ||
            cached.vertical !== frm.doc.custom_service_vertical
        ) {
            return;
        }

        const { item } = cached;

        let changed = false;

        const set = (field, value, force = false) => {

            if (
                !is_blank(value) &&
                frappe.meta.has_field(row.doctype, field) &&
                (force || is_blank(row[field])) &&
                row[field] !== value
            ) {
                row[field] = value;
                changed = true;
            }
        };

        set("item_code", item.item_code, true);
        set("item_name", item.item_name, true);
        set("uom", item.stock_uom);
        set("stock_uom", item.stock_uom);
        set("conversion_factor", 1);

        if (changed) {
            frm.dirty();
        }
    };

    ns.ensure_items = async function (
        frm,
        table = ITEM_TABLE
    ) {

        const vertical = frm.doc.custom_service_vertical;
        const document_name = frm.doc.name;

        const run =
            (frm.__ensure_items_run || 0) + 1;

        frm.__ensure_items_run = run;

        frm.sv_item = null;

        if (!vertical) return null;

        const is_current = () =>
            run === frm.__ensure_items_run &&
            frm.doc.name === document_name &&
            frm.doc.custom_service_vertical === vertical;

        const service = await get_cached_doc(
            "Service Vertical",
            vertical
        );

        if (!is_current()) return null;

        if (!service.item_name) return null;

        const item = await get_item(service.item_name);

        if (!is_current()) return null;

        frm.sv_item = {
            vertical,
            item
        };

        (frm.doc[table] || []).forEach(
            row => ns.fill_row(frm, row)
        );

        frm.refresh_field(table);

        return item;
    };

    ns.validate_items = async function (
        frm,
        strict = false,
        table = ITEM_TABLE
    ) {

        if (!(frm.doc[table] || []).length) {
            return;
        }

        try {

            await ns.ensure_items(frm, table);

        } catch (error) {

            console.error("Item setup failed:", error);

            frappe.throw(
                __(
                    "Could not set the Item for Service Vertical {0}.",
                    [frm.doc.custom_service_vertical]
                )
            );
        }

        if (
            strict &&
            (frm.doc[table] || []).some(
                row => !row.item_code
            )
        ) {

            frappe.throw(
                frm.doc.custom_service_vertical
                    ? __(
                        "Item is not set. Add an Item to Service Vertical {0}.",
                        [frm.doc.custom_service_vertical]
                    )
                    : __("Please select a Service Vertical.")
            );
        }
    };

    function apply_grid_columns(grid, fields, config) {

        const chosen = new Map();

        (config || []).forEach(row => {

            const df = match_field(
                fields,
                row.field || row.label
            );

            if (df) {
                chosen.set(df.fieldname, row);
            }
        });

        const count = config
            ? chosen.size
            : fields.length;

        const columns = Math.max(
            1,
            Math.floor(20 / (count || 1))
        );

        const is_opportunity =
            grid.frm?.doctype === "Opportunity";

        fields.forEach(df => {

            const row = chosen.get(df.fieldname);

            const show = !config || !!row;

            const key =
                `${grid.doctype}.${df.fieldname}`;

            const set = (property, value) =>
                grid.update_docfield_property(
                    df.fieldname,
                    property,
                    value
                );

            if (!original_reqd.has(key)) {

                original_reqd.set(
                    key,
                    df.reqd || 0
                );
            }

            if (
                is_opportunity &&
                df.fieldname === "amount"
            ) {

                set("hidden", 1);
                set("in_list_view", 0);

                return;
            }

            set("hidden", show ? 0 : 1);

            set("in_list_view", show ? 1 : 0);

            set(
                "reqd",
                row?.mandatory
                    ? 1
                    : original_reqd.get(key)
            );

            if (show) {
                set("columns", columns);
            }
        });

        grid.visible_columns = undefined;

        if (grid.reset_grid) {
            grid.reset_grid();
        } else {
            grid.refresh();
        }
    }

    function register_mappings(fields, child_doctype) {

        fields.forEach(df => {

            const key =
                `${child_doctype}.${df.fieldname}`;

            if (mappings_registered.has(key)) {
                return;
            }

            mappings_registered.add(key);

            frappe.ui.form.on(
                child_doctype,
                df.fieldname,
                async (frm, cdt, cdn) => {

                    const row = locals[cdt]?.[cdn];

                    if (!row) return;

                    frm.__active_mappings =
                        frm.__active_mappings || new Set();

                    const mapping_key =
                        `${cdt}:${cdn}:${df.fieldname}`;

                    if (
                        frm.__active_mappings.has(mapping_key)
                    ) {
                        return;
                    }

                    frm.__active_mappings.add(mapping_key);

                    try {

                        for (const cfg of frm.sv_config || []) {

                            const from = match_field(
                                fields,
                                cfg.field
                            );

                            const to = match_field(
                                fields,
                                cfg.maping__column
                            );

                            if (
                                !from ||
                                !to ||
                                from.fieldname !== df.fieldname ||
                                from.fieldname === to.fieldname
                            ) {
                                continue;
                            }

                            const target_key =
                                `${cdt}:${cdn}:${to.fieldname}`;

                            if (
                                frm.__active_mappings.has(target_key)
                            ) {
                                continue;
                            }

                            const value = row[from.fieldname];

                            if (row[to.fieldname] !== value) {

                                await frappe.model.set_value(
                                    cdt,
                                    cdn,
                                    to.fieldname,
                                    value
                                );
                            }
                        }

                    } finally {

                        frm.__active_mappings.delete(
                            mapping_key
                        );
                    }
                }
            );
        });
    }

    ns.apply_service_vertical = async function (
        frm,
        table = ITEM_TABLE
    ) {

        const grid = frm.fields_dict[table]?.grid;

        if (!grid) return;

        const vertical = frm.doc.custom_service_vertical;
        const document_name = frm.doc.name;

        const run = (frm.__sv_run || 0) + 1;

        frm.__sv_run = run;

        const fields = value_fields(grid.doctype);

        frm.sv_config = [];

        const is_current = () =>
            run === frm.__sv_run &&
            frm.doc.name === document_name &&
            frm.doc.custom_service_vertical === vertical;

        if (!vertical) {

            frm.sv_item = null;

            apply_grid_columns(
                grid,
                fields,
                null
            );

            return;
        }

        try {

            const service = await get_cached_doc(
                "Service Vertical",
                vertical
            );

            if (!is_current()) return;

            frm.sv_config =
                service.required_fields || [];

            apply_grid_columns(
                grid,
                fields,
                frm.sv_config
            );

            register_mappings(
                fields,
                grid.doctype
            );

            await ns.ensure_items(frm, table);

        } catch (error) {

            if (!is_current()) return;

            console.error(
                "Service Vertical setup failed:",
                error
            );

            frappe.show_alert({
                message: __(
                    "Could not load Service Vertical settings or Item."
                ),
                indicator: "red"
            });
        }
    };

    frappe.dom.set_style(`
        [data-fieldname="${ITEM_TABLE}"] .row-index {
            display: none;
        }

        [data-fieldname="${ITEM_TABLE}"]
        .grid-heading-row .static-area {
            width: 100%;
            text-align: left;
            justify-content: center;
        }

        .opp-pro {
            padding: 14px 20px 13px;
            background: var(--card-bg, #fff);
            border: 1px solid var(--border-color, #e8eaed);
            border-radius: 10px;
            box-shadow: 0 1px 2px rgba(0,0,0,.02),
                        0 4px 12px rgba(0,0,0,.025);
        }

        .opp-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 11px;
        }

        .opp-title {
            color: var(--text-color, #16181c);
            font-size: 13px;
            font-weight: 650;
        }

        .opp-subtitle {
            margin-top: 1px;
            color: #9aa1aa;
            font-size: 9px;
        }

        .opp-status {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 4px 9px;
            border: 1px solid #e3ebf7;
            border-radius: 20px;
            background: #f8fbff;
            color: #3474c9;
            font-size: 9px;
            font-weight: 650;
        }

        .opp-status span {
            width: 5px;
            height: 5px;
            border-radius: 50%;
            background: #3474c9;
        }

        .opp-track {
            display: flex;
            align-items: flex-start;
            width: 100%;
            overflow-x: auto;
        }

        .opp-stage {
            flex: 1;
            min-width: 65px;
            text-align: center;
            color: #b2b8c0;
        }

        .opp-node {
            position: relative;
            width: 32px;
            height: 32px;
            margin: auto;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 50%;
            background: #fafbfc;
            border: 1px solid #e5e8eb;
            color: #b4bac2;
        }

        .opp-node svg {
            width: 15px;
            height: 15px;
            stroke-width: 1.7;
            fill: none;
            stroke: currentColor;
            stroke-linecap: round;
            stroke-linejoin: round;
        }

        .opp-stage.completed .opp-node {
            background: #20242a;
            border-color: #20242a;
            color: #fff;
        }

        .opp-stage.active .opp-node {
            background: #fff;
            border: 2px solid #2563eb;
            color: #2563eb;
            box-shadow: 0 0 0 4px rgba(37,99,235,.06);
        }

        .opp-name {
            margin-top: 6px;
            color: #b0b6be;
            font-size: 10px;
            font-weight: 550;
            white-space: nowrap;
        }

        .opp-stage.completed .opp-name {
            color: var(--text-color, #25292e);
            font-weight: 600;
        }

        .opp-stage.active .opp-name {
            color: var(--text-color, #16191d);
            font-weight: 650;
        }

        .opp-label {
            min-height: 10px;
            margin-top: 2px;
            color: #c1c6cc;
            font-size: 6.5px;
            font-weight: 700;
            letter-spacing: .45px;
        }

        .opp-stage.completed .opp-label {
            color: #8c949d;
        }

        .opp-stage.active .opp-label {
            color: #3474c9;
        }

        .opp-check {
            position: absolute;
            right: -3px;
            bottom: -2px;
            width: 11px;
            height: 11px;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 50%;
            background: #fff;
            color: #1f9d69;
            border: 1px solid #dcefe6;
            font-size: 7px;
            font-weight: 800;
        }

        .opp-line {
            flex: 1;
            min-width: 22px;
            height: 1px;
            margin-top: 16px;
            background: #e8eaed;
        }

        .opp-line.completed {
            background: #4b83d8;
        }

        .opp-line.active {
            background: #2563eb;
        }
    `, "opportunity-custom-css");

    const CIRCLE =
        '<circle cx="12" cy="12" r="9"/>';

    const CHECK =
        '<path d="m8 12 2.5 2.5L16 9"/>';

    const ICONS = {
        Open:
            '<path d="M12 5v14M5 12h14"/>',

        "Presales Assessment":
            '<circle cx="11" cy="11" r="6.5"/>' +
            '<path d="m16 16 5 5M8.5 11h5"/>',

        Quotation:
            '<path d="M6 3h12v18l-6-3-6 3z"/>' +
            '<path d="M9 8h6M9 12h4"/>',

        Negotiation:
            '<path d="M4 8h16M4 16h16M8 4v8M16 12v8"/>',

        Converted: CIRCLE + CHECK,
        Closed: CIRCLE + CHECK,
        Won: CIRCLE + CHECK,

        Lost:
            CIRCLE +
            '<path d="m9 9 6 6M15 9l-6 6"/>'
    };

    const PIPELINE_STAGES = [
        "Open",
        "Presales Assessment",
        "Quotation",
        "Negotiation",
        "Converted",
        "Won"
    ];

    const STATE_LABEL = {
        completed: "COMPLETED",
        active: "CURRENT"
    };

    function pipeline_icon(status) {

        return `
            <svg viewBox="0 0 24 24">
                ${ICONS[status] ||
                    '<circle cx="12" cy="12" r="8"/>'}
            </svg>
        `;
    }

    function render_pipeline(frm) {

        const $wrapper =
            frm.get_field(
                "custom_custom_opportunity_tracking"
            )?.$wrapper;

        if (!$wrapper) return;

        if (frm.is_new()) {
            return $wrapper.empty();
        }

        const current = frm.doc.status || "Open";

        const current_index = PIPELINE_STAGES.findIndex(
            stage =>
                stage.toLowerCase() === current.toLowerCase()
        );

        const terminal = [
            "lost",
            "closed",
            "not feasible"
        ].includes(current.toLowerCase());

        const stage = (name, state) => `
            <div class="opp-stage ${state}">
                <div class="opp-node">
                    ${pipeline_icon(name)}

                    ${state === "completed"
                        ? '<span class="opp-check">✓</span>'
                        : ""}
                </div>

                <div class="opp-name">
                    ${esc(name)}
                </div>

                <div class="opp-label">
                    ${STATE_LABEL[state] || "UPCOMING"}
                </div>
            </div>
        `;

        const line = state =>
            `<div class="opp-line ${state}"></div>`;

        let html = PIPELINE_STAGES.map((name, index) => {

            const state =
                current_index > index
                    ? "completed"
                    : current_index === index
                        ? "active"
                        : "";

            const line_state =
                index < current_index - 1
                    ? "completed"
                    : index === current_index - 1
                        ? "active"
                        : "";

            return (
                stage(name, state) +
                (
                    index < PIPELINE_STAGES.length - 1
                        ? line(line_state)
                        : ""
                )
            );

        }).join("");

        if (terminal) {
            html += line("") + stage(current, "active");
        }

        $wrapper.html(`
            <div class="opp-pro">
                <div class="opp-header">
                    <div>
                        <div class="opp-title">
                            ${__("Opportunity Progress")}
                        </div>

                        <div class="opp-subtitle">
                            ${__("Track the opportunity through each stage")}
                        </div>
                    </div>

                    <div class="opp-status">
                        <span></span>
                        ${esc(current)}
                    </div>
                </div>

                <div class="opp-track">
                    ${html}
                </div>
            </div>
        `);
    }

    const TH =
        "padding:12px;text-align:left;" +
        "white-space:nowrap;background:#f8fafc;" +
        "border-bottom:1px solid #e2e8f0;" +
        "font-weight:600;";

    const TD =
        "padding:12px;" +
        "border-bottom:1px solid #e2e8f0;" +
        "vertical-align:top;";

    const TF =
        "padding:14px;font-weight:700;" +
        "border-top:1px solid #e2e8f0;";

    async function render_quotation_items(frm) {

        const $wrapper =
            frm.fields_dict.custom_quotation_items?.$wrapper;

        if (!$wrapper) return;

        const quotation_name =
            frm.doc.custom_quotation_number;

        const vertical =
            frm.doc.custom_service_vertical;

        const document_name = frm.doc.name;

        const run =
            (frm.__quotation_render_run || 0) + 1;

        frm.__quotation_render_run = run;

        const is_current = () =>
            run === frm.__quotation_render_run &&
            frm.doc.name === document_name &&
            frm.doc.custom_quotation_number === quotation_name &&
            frm.doc.custom_service_vertical === vertical;

        const box = (
            message,
            color = "#64748b",
            border = "#e2e8f0"
        ) => {

            if (!is_current()) return;

            $wrapper.html(`
                <div style="
                    padding:16px;
                    color:${color};
                    border:1px solid ${border};
                    border-radius:10px;
                ">
                    ${esc(message)}
                </div>
            `);
        };

        if (!quotation_name) {

            return box(
                __("No quotation linked to this Opportunity.")
            );
        }

        if (!vertical) {

            return box(
                __("Please select a Service Vertical.")
            );
        }

        box(__("Loading quotation items..."));

        try {

            const [quotation, service] =
                await Promise.all([
                    frappe.db.get_doc(
                        "Quotation",
                        quotation_name
                    ),
                    get_cached_doc(
                        "Service Vertical",
                        vertical
                    )
                ]);

            if (!is_current()) return;

            await frappe.model.with_doctype(
                "Quotation Item"
            );

            if (!is_current()) return;

            const meta = value_fields(
                "Quotation Item"
            );

            const items = quotation.items || [];

            const currency =
                quotation.currency || frm.doc.currency;

            if (!items.length) {

                return box(
                    __("No quotation items found.")
                );
            }

            const columns = [];

            (service.required_fields || []).forEach(cfg => {

                const df = match_field(
                    meta,
                    cfg.field || cfg.label
                );

                if (
                    df &&
                    df.fieldname !== "amount" &&
                    !columns.some(
                        column =>
                            column.fieldname === df.fieldname
                    )
                ) {
                    columns.push(df);
                }
            });

            const amount = meta.find(
                df => df.fieldname === "amount"
            );

            if (amount) {
                columns.push(amount);
            }

            if (!columns.length) {

                return box(
                    __("No matching configured fields found."),
                    "#b45309",
                    "#fde68a"
                );
            }

            const cell = (df, row) => {

                const value = row[df.fieldname];

                if (is_blank(value)) {
                    return "—";
                }

                if (df.fieldtype === "Currency") {

                    return esc(
                        format_currency(
                            flt(value),
                            row.currency || currency
                        )
                    );
                }

                return esc(value);
            };

            const head = columns.map(
                df => `
                    <th style="${TH}">
                        ${esc(df.label)}
                    </th>
                `
            ).join("");

            const body = items.map(
                row => `
                    <tr>
                        ${columns.map(
                            df => `
                                <td style="${TD}">
                                    ${cell(df, row)}
                                </td>
                            `
                        ).join("")}
                    </tr>
                `
            ).join("");

            const grand_total = esc(
                format_currency(
                    flt(quotation.grand_total),
                    currency
                )
            );

            const footer = columns.length > 1
                ? `
                    <td
                        colspan="${columns.length - 1}"
                        style="${TF}text-align:right;"
                    >
                        ${__("Grand Total")}
                    </td>

                    <td style="${TF}text-align:right;">
                        ${grand_total}
                    </td>
                `
                : `
                    <td style="${TF}text-align:right;">
                        ${__("Grand Total")}: ${grand_total}
                    </td>
                `;

            $wrapper.html(`
                <div style="
                    border:1px solid #e2e8f0;
                    border-radius:12px;
                    overflow:hidden;
                    background:var(--card-bg);
                ">
                    <div style="
                        padding:16px 18px;
                        border-bottom:1px solid #e2e8f0;
                    ">
                        <div style="
                            font-size:16px;
                            font-weight:700;
                        ">
                            ${__("Quotation Items")}
                        </div>

                        <div style="
                            font-size:12px;
                            color:#64748b;
                            margin-top:4px;
                        ">
                            ${esc(quotation.name)}
                            · ${items.length} item(s)
                        </div>
                    </div>

                    <div style="overflow-x:auto;">
                        <table style="
                            width:100%;
                            border-collapse:collapse;
                            font-size:13px;
                            min-width:max-content;
                        ">
                            <thead>
                                <tr>${head}</tr>
                            </thead>

                            <tbody>${body}</tbody>

                            <tfoot>
                                <tr>${footer}</tr>
                            </tfoot>
                        </table>
                    </div>
                </div>
            `);

        } catch (error) {

            if (!is_current()) return;

            console.error(
                "Quotation rendering failed:",
                error
            );

            box(
                __("Unable to load quotation items."),
                "#b91c1c",
                "#fecaca"
            );
        }
    }

    async function calculate_base_amount(frm) {

        const rate = Number(frm.doc.conversion_rate);

        const amount = flt(
            frm.doc.opportunity_amount
        );

        const base_amount =
            Number.isFinite(rate) && rate > 0
                ? amount * rate
                : 0;

        if (
            flt(frm.doc.base_opportunity_amount) !==
            base_amount
        ) {

            await frm.set_value(
                "base_opportunity_amount",
                base_amount
            );
        }
    }

    async function calculate_opportunity_amount(frm) {

        const items = frm.doc.items || [];

        if (!items.length) return;

        const total = items.reduce(
            (sum, row) => sum + flt(row.amount),
            0
        );

        if (flt(frm.doc.opportunity_amount) !== total) {

            await frm.set_value(
                "opportunity_amount",
                total
            );
        }
    }

    async function update_exchange_rate(frm) {

        const { currency, company, name } = frm.doc;

        const run =
            (frm.__exchange_rate_run || 0) + 1;

        frm.__exchange_rate_run = run;

        frm.__exchange_rate_valid = false;

        const is_current = () =>
            run === frm.__exchange_rate_run &&
            frm.doc.name === name &&
            frm.doc.currency === currency &&
            frm.doc.company === company;

        if (!currency || !company) {

            await frm.set_value({
                conversion_rate: 0,
                custom_exchange_rates: 0,
                base_opportunity_amount: 0
            });

            return null;
        }

        try {

            const { message } = await frappe.call({
                method:
                    OPPORTUNITY_API +
                    "get_opportunity_exchange_rate",

                args: {
                    currency,
                    company
                }
            });

            if (!is_current()) return null;

            const rate = Number(message);

            if (!Number.isFinite(rate) || rate <= 0) {

                throw new Error(
                    "Invalid exchange rate."
                );
            }

            await frm.set_value({
                conversion_rate: rate,
                custom_exchange_rates: rate
            });

            if (!is_current()) return null;

            await calculate_base_amount(frm);

            if (!is_current()) return null;

            frm.__exchange_rate_valid = true;

            return rate;

        } catch (error) {

            if (!is_current()) return null;

            console.error(
                "Exchange rate lookup failed:",
                error
            );

            await frm.set_value({
                conversion_rate: 0,
                custom_exchange_rates: 0,
                base_opportunity_amount: 0
            });

            frappe.show_alert({
                message: __(
                    "Unable to fetch exchange rate. Please try again."
                ),
                indicator: "red"
            });

            return null;
        }
    }

    ns.update_exchange_rate = update_exchange_rate;

    function toggle_create_menu(frm) {

        setTimeout(() => {

            frm.page.wrapper.find(
                '.inner-group-button[data-label="Create"]'
            ).toggle(
                frm.doc.status === "Quotation"
            );

        }, 100);
    }

    function toggle_lost_button(frm) {

        frm.remove_custom_button(__("Lost"));

        const status = String(
            frm.doc.status || ""
        ).trim().toLowerCase();

        if (
            frm.is_new() ||
            !["closed", "not feasible"].includes(status)
        ) {
            return;
        }

        frm.add_custom_button(
            __("Lost"),
            async () => {

                frm.set_df_property(
                    "status",
                    "hidden",
                    0
                );

                await frm.set_value(
                    "status",
                    "Closed"
                );

                await frm.save();
            }
        );
    }

    async function create_quotation_from_workflow(frm) {

        if (frm.is_new()) return;

        if (frm.__creating_quotation) return;

        frm.__creating_quotation = true;

        try {

            const existing = await frappe.db.get_list(
                "Quotation",
                {
                    filters: {
                        opportunity: frm.doc.name,
                        docstatus: ["<", 2]
                    },
                    fields: ["name"],
                    limit_page_length: 1
                }
            );

            if (existing.length) {

                return existing[0].name;
            }

            const mapped = await frappe.call({
                method:
                    "erpnext.crm.doctype.opportunity." +
                    "opportunity.make_quotation",

                args: {
                    source_name: frm.doc.name
                }
            });

            if (!mapped.message) {

                throw new Error(
                    "Quotation mapping returned no document."
                );
            }

            const result = await frappe.call({
                method: "frappe.client.insert",
                args: {
                    doc: mapped.message
                }
            });

            if (!result.message?.name) {

                throw new Error(
                    "Quotation creation failed."
                );
            }

            frappe.show_alert({
                message: __(
                    "Quotation {0} created successfully.",
                    [result.message.name]
                ),
                indicator: "green"
            });

            return result.message.name;

        } catch (error) {

            console.error(
                "Quotation creation failed:",
                error
            );

            frappe.msgprint({
                title: __("Quotation Creation Failed"),
                message: __("Unable to create the Quotation."),
                indicator: "red"
            });

        } finally {

            frm.__creating_quotation = false;
        }
    }

    function ask_delivery_date() {

        return new Promise((resolve, reject) => {

            let completed = false;

            const dialog = new frappe.ui.Dialog({
                title: __("Create Sales Order"),

                fields: [
                    {
                        fieldname: "delivery_date",
                        label: __("Delivery Date"),
                        fieldtype: "Date",
                        reqd: 1,

                        default:
                            frappe.datetime.add_days(
                                frappe.datetime.get_today(),
                                7
                            )
                    }
                ],

                primary_action_label: __("Create"),

                primary_action(values) {

                    const date = values.delivery_date;

                    if (
                        !date ||
                        date < frappe.datetime.get_today()
                    ) {

                        return frappe.msgprint(
                            __("Please select a valid Delivery Date.")
                        );
                    }

                    completed = true;

                    dialog.hide();

                    resolve(date);
                }
            });

            dialog.$wrapper.one(
                "hidden.bs.modal",
                () => {

                    if (!completed) {

                        const error = new Error(
                            "Sales Order creation cancelled."
                        );

                        error.cancelled = true;

                        reject(error);
                    }
                }
            );

            dialog.show();
        });
    }

    async function create_sales_order_from_opportunity(frm) {

        if (frm.is_new()) {

            frappe.throw(
                __("Please save the Opportunity first.")
            );
        }

        if (frm.__creating_sales_order) {

            frappe.throw(
                __("Sales Order creation is already in progress.")
            );
        }

        frm.__creating_sales_order = true;

        let frozen = false;

        try {

            const quotation_name =
                frm.doc.custom_quotation_number;

            if (!quotation_name) {

                frappe.throw(
                    __("No Quotation linked to this Opportunity.")
                );
            }

            let quotation = await frappe.db.get_doc(
                "Quotation",
                quotation_name
            );

            if (
                quotation.opportunity !== frm.doc.name
            ) {

                frappe.throw(
                    __("Quotation does not belong to this Opportunity.")
                );
            }

            if (Number(quotation.docstatus) === 2) {

                frappe.throw(
                    __(
                        "Quotation {0} is cancelled.",
                        [quotation_name]
                    )
                );
            }

            const delivery_date =
                await ask_delivery_date();

            frappe.dom.freeze(
                __("Creating Sales Order...")
            );

            frozen = true;

            quotation = await frappe.db.get_doc(
                "Quotation",
                quotation_name
            );

            if (
                quotation.opportunity !== frm.doc.name
            ) {

                frappe.throw(
                    __("Quotation does not belong to this Opportunity.")
                );
            }

            if (Number(quotation.docstatus) === 0) {

                const result = await frappe.call({
                    method: "frappe.client.submit",

                    args: {
                        doc: quotation
                    }
                });

                quotation = result.message;

                frappe.show_alert({
                    message: __(
                        "Quotation {0} submitted successfully.",
                        [quotation_name]
                    ),
                    indicator: "green"
                });
            }

            if (Number(quotation?.docstatus) !== 1) {

                frappe.throw(
                    __("Quotation submission was unsuccessful.")
                );
            }

            const mapped = await frappe.call({
                method:
                    "erpnext.selling.doctype.quotation." +
                    "quotation.make_sales_order",

                args: {
                    source_name: quotation_name
                }
            });

            if (!mapped.message) {

                frappe.throw(
                    __("Sales Order mapping returned no document.")
                );
            }

            const sales_order = mapped.message;

            sales_order.delivery_date = delivery_date;

            (sales_order.items || []).forEach(item => {

                item.delivery_date = delivery_date;
            });

            const result = await frappe.call({
                method: "frappe.client.insert",

                args: {
                    doc: sales_order
                }
            });

            if (!result.message?.name) {

                frappe.throw(
                    __("Sales Order was not created.")
                );
            }

            frm.created_sales_order_name =
                result.message.name;

            frappe.show_alert({
                message: __(
                    "Sales Order {0} created successfully.",
                    [result.message.name]
                ),
                indicator: "green"
            });

            return result.message.name;

        } catch (error) {

            if (!error.cancelled) {

                console.error(
                    "Sales Order creation failed:",
                    error
                );

                frappe.msgprint({
                    title: __("Sales Order Creation Failed"),
                    message: __("Unable to create Sales Order."),
                    indicator: "red"
                });
            }

            throw error;

        } finally {

            if (frozen) {
                frappe.dom.unfreeze();
            }

            frm.__creating_sales_order = false;
        }
    }

    async function get_or_create_customer(frm) {

        const {
            opportunity_from,
            party_name
        } = frm.doc;

        if (!party_name) {

            frappe.throw(
                __("No party linked to this Opportunity.")
            );
        }

        if (opportunity_from === "Customer") {

            return party_name;
        }

        if (opportunity_from !== "Lead") {

            frappe.throw(
                __(
                    "Unsupported Opportunity party type: {0}",
                    [opportunity_from]
                )
            );
        }

        const existing = await frappe.db.get_list(
            "Customer",
            {
                filters: {
                    lead_name: party_name
                },

                fields: ["name"],
                limit_page_length: 1
            }
        );

        if (existing.length) {

            return existing[0].name;
        }

        const mapped = await frappe.call({
            method:
                "erpnext.crm.doctype.lead.lead.make_customer",

            args: {
                source_name: party_name
            }
        });

        if (!mapped.message) {

            frappe.throw(
                __("Customer mapping failed.")
            );
        }

        const result = await frappe.call({
            method: "frappe.client.insert",

            args: {
                doc: mapped.message
            }
        });

        if (!result.message?.name) {

            frappe.throw(
                __("Customer creation failed.")
            );
        }

        return result.message.name;
    }

    async function create_contract_from_opportunity(frm) {

        if (frm.is_new()) {

            frappe.throw(
                __("Please save the Opportunity first.")
            );
        }

        if (frm.__creating_contract) {

            frappe.throw(
                __("Contract creation is already in progress.")
            );
        }

        frm.__creating_contract = true;

        frappe.dom.freeze(
            __("Creating Contract...")
        );

        try {

            const existing = await frappe.db.get_list(
                "Contract",
                {
                    filters: {
                        custom_opportunity: frm.doc.name,
                        docstatus: ["<", 2]
                    },

                    fields: ["name"],
                    limit_page_length: 1
                }
            );

            if (existing.length) {

                frm.created_contract_name =
                    existing[0].name;

                return existing[0].name;
            }

            const customer_name =
                await get_or_create_customer(frm);

            const contract_doc = {
                doctype: "Contract",
                docstatus: 0,
                party_type: "Customer",
                party_name: customer_name,
                custom_opportunity: frm.doc.name,
                custom_contract_values:
                    frm.doc.opportunity_amount,
                is_signed: 0
            };

            const result = await frappe.call({
                method: "frappe.client.insert",

                args: {
                    doc: contract_doc
                }
            });

            if (!result.message?.name) {

                frappe.throw(
                    __("Contract creation failed.")
                );
            }

            frm.created_contract_name =
                result.message.name;

            frappe.show_alert({
                message: __(
                    "Draft Contract {0} created successfully.",
                    [result.message.name]
                ),
                indicator: "green"
            });

            return result.message.name;

        } catch (error) {

            console.error(
                "Contract creation failed:",
                error
            );

            throw error;

        } finally {

            frm.__creating_contract = false;

            frappe.dom.unfreeze();
        }
    }

    function ask_revision_reason(frm) {

        return new Promise((resolve, reject) => {

            let completed = false;
            let submitting = false;

            const dialog = new frappe.ui.Dialog({
                title: __("Revised Quotation"),

                fields: [
                    {
                        label: __("Revise Reason"),
                        fieldname: "revise_reason",
                        fieldtype: "Small Text",
                        reqd: 1
                    }
                ],

                primary_action_label: __("Submit"),

                async primary_action(values) {

                    if (submitting) return;

                    const reason = String(
                        values.revise_reason || ""
                    ).trim();

                    if (!reason) {

                        return frappe.msgprint(
                            __("Please enter the revision reason.")
                        );
                    }

                    submitting = true;

                    dialog.disable_primary_action();

                    try {

                        if (frm.doc.custom_quotation_number) {

                            const quotation =
                                await frappe.db.get_doc(
                                    "Quotation",
                                    frm.doc.custom_quotation_number
                                );

                            if (
                                quotation.opportunity !== frm.doc.name
                            ) {

                                frappe.throw(
                                    __("Quotation does not belong to this Opportunity.")
                                );
                            }
                        }

                        await set_values(
                            "Opportunity",
                            frm.doc.name,
                            {
                                custom_revise_reason: reason
                            }
                        );

                        await frm.set_value(
                            "custom_revise_reason",
                            reason
                        );

                        if (frm.doc.custom_quotation_number) {

                            await set_values(
                                "Quotation",
                                frm.doc.custom_quotation_number,
                                {
                                    custom_revision_reason: reason,
                                    workflow_state: "Revision"
                                }
                            );
                        }

                        completed = true;

                        dialog.hide();

                        resolve();

                    } catch (error) {

                        console.error(
                            "Revision request failed:",
                            error
                        );

                        frappe.msgprint(
                            __("Failed to save the revision reason.")
                        );

                    } finally {

                        submitting = false;

                        dialog.enable_primary_action();
                    }
                }
            });

            dialog.$wrapper.one(
                "hidden.bs.modal",
                () => {

                    if (!completed) {

                        reject(
                            new Error("Revision cancelled.")
                        );
                    }
                }
            );

            dialog.show();
        });
    }

    async function load_presales_owners(frm) {

        const vertical =
            frm.doc.custom_service_vertical;

        const document_name = frm.doc.name;

        const run =
            (frm.__presales_owner_run || 0) + 1;

        frm.__presales_owner_run = run;

        frm.presales_owner_users = [];

        const is_current = () =>
            run === frm.__presales_owner_run &&
            frm.doc.name === document_name &&
            frm.doc.custom_service_vertical === vertical;

        if (!vertical) {

            frm.refresh_field(
                "custom_presales_owner"
            );

            return;
        }

        try {

            const service = await get_cached_doc(
                "Service Vertical",
                vertical
            );

            if (!is_current()) return;

            if (!service.department) return;

            const response = await frappe.call({
                method:
                    OPPORTUNITY_API +
                    "get_department_presales_users",

                args: {
                    department: service.department
                }
            });

            if (!is_current()) return;

            const users = Array.isArray(response.message)
                ? response.message
                : [];

            frm.presales_owner_users = [
                ...new Set(
                    users
                        .map(user => user.name)
                        .filter(Boolean)
                )
            ];

        } catch (error) {

            if (!is_current()) return;

            console.error(
                "Presales Owner loading failed:",
                error
            );

            frappe.show_alert({
                message: __("Unable to load Presales Owners."),
                indicator: "red"
            });

        } finally {

            if (is_current()) {

                frm.refresh_field(
                    "custom_presales_owner"
                );
            }
        }
    }

    function lock_past_closing_date(frm) {

        const field =
            frm.fields_dict.expected_closing;

        if (!field?.$input) return;

        const lock = () => {

            const datepicker = field.datepicker;

            if (
                !datepicker ||
                datepicker._past_locked
            ) {
                return;
            }

            const today = new Date();

            today.setHours(0, 0, 0, 0);

            datepicker.update({
                minDate: today,

                onRenderCell(date, type) {

                    if (
                        type === "day" &&
                        date < today
                    ) {

                        return {
                            disabled: true
                        };
                    }

                    return {};
                }
            });

            datepicker._past_locked = true;
        };

        lock();

        setTimeout(lock, 500);

        field.$input
            .off("focus.mindate")
            .on("focus.mindate", lock);
    }

    function restrict_inputs(frm) {

        frm.fields_dict.probability?.$input
            ?.off("input.probcheck")
            .on("input.probcheck", function () {

                let value = String(
                    $(this).val() || ""
                )
                    .replace(/\D/g, "")
                    .slice(0, 3);

                if (Number(value) > 100) {
                    value = "100";
                }

                $(this).val(value);
            });

        frm.fields_dict.opportunity_amount?.$input
            ?.off("input.amtcheck")
            .on("input.amtcheck", function () {

                const [whole, ...rest] = String(
                    $(this).val() || ""
                )
                    .replace(/[^0-9.]/g, "")
                    .split(".");

                $(this).val(
                    rest.length
                        ? `${whole}.${rest.join("").slice(0, 2)}`
                        : whole
                );
            });
    }

    function render_clarification_center(frm) {

        const field =
            frm.fields_dict.custom_clarification_html;

        if (!field) return;

        const $wrapper = field.$wrapper;

        const document_name = frm.doc.name;

        const run =
            (frm.__clarification_render_run || 0) + 1;

        frm.__clarification_render_run = run;

        const is_current = () =>
            run === frm.__clarification_render_run &&
            frm.doc.name === document_name;

        if (frm.is_new()) {

            $wrapper.off(".clarification");

            return $wrapper.empty();
        }

        const roles = frappe.user_roles || [];

        const needed =
            frm.doc.workflow_state ===
            "Clarification Needed";

        const can_raise =
            roles.includes("Clarification Raiser") &&
            needed;

        const can_respond =
            roles.includes("Responder") &&
            needed;

        let threads = new Map();

        const fmt_date = value =>
            value
                ? esc(frappe.datetime.str_to_user(value))
                : "";

        function message_dialog({
            title,
            label,
            button,
            method,
            args = {},
            value = ""
        }) {

            const dialog = new frappe.ui.Dialog({
                title: __(title),

                fields: [
                    {
                        fieldname: "message",
                        label: __(label),
                        fieldtype: "Small Text",
                        reqd: 1,
                        default: value
                    }
                ],

                primary_action_label: __(button),

                async primary_action(values) {

                    const message = String(
                        values.message || ""
                    ).trim();

                    if (!message) {

                        return frappe.msgprint(
                            __("Please enter a value.")
                        );
                    }

                    dialog.disable_primary_action();

                    try {

                        await frappe.call({
                            method:
                                CLARIFICATION_API + method,

                            args: {
                                opportunity: document_name,
                                message,
                                ...args
                            },

                            freeze: true
                        });

                        dialog.hide();

                        if (is_current()) {

                            render_clarification_center(frm);
                        }

                    } catch (error) {

                        console.error(
                            "Clarification request failed:",
                            error
                        );

                        frappe.show_alert({
                            message: __(
                                "Unable to save clarification."
                            ),
                            indicator: "red"
                        });

                    } finally {

                        dialog.enable_primary_action();
                    }
                }
            });

            dialog.show();
        }

        const thread_of = element =>
            threads.get(
                $(element).attr("data-name")
            );

        $wrapper.html(`
            <div class="clarification-center">

                <div style="
                    display:flex;
                    justify-content:space-between;
                    align-items:center;
                    gap:12px;
                    flex-wrap:wrap;
                    margin-bottom:18px;
                ">
                    <div>
                        <h3 style="margin:0 0 5px 0;">
                            ${__("Clarifications")}
                        </h3>

                        <div class="text-muted">
                            ${__("Clarification history and responses")}
                        </div>
                    </div>

                    ${can_raise
                        ? `
                            <button
                                type="button"
                                class="btn btn-primary btn-sm add-clarification"
                            >
                                <span class="fa fa-plus"></span>
                                ${__("Raise clarification")}
                            </button>
                        `
                        : ""}
                </div>

                <div
                    class="clarification-summary"
                    style="
                        display:flex;
                        gap:10px;
                        flex-wrap:wrap;
                        margin-bottom:16px;
                    "
                ></div>

                <div class="clarification-list">
                    <div
                        class="text-muted"
                        style="padding:20px;text-align:center;"
                    >
                        ${__("Loading clarifications...")}
                    </div>
                </div>
            </div>
        `);

        $wrapper
            .off(".clarification")

            .on(
                "click.clarification",
                ".add-clarification",
                () => {

                    if (!can_raise) return;

                    message_dialog({
                        title: "Raise Clarification",
                        label: "Clarification",
                        button: "Submit",
                        method: "create_clarification"
                    });
                }
            )

            .on(
                "click.clarification",
                ".edit-clarification",
                function () {

                    if (!can_raise) return;

                    const item = thread_of(this);

                    if (!item || item.response) return;

                    message_dialog({
                        title: "Edit Clarification",
                        label: "Clarification",
                        button: "Save",
                        method: "update_clarification",

                        args: {
                            clarification_name: item.name
                        },

                        value: item.message || ""
                    });
                }
            )

            .on(
                "click.clarification",
                ".reply-clarification",
                function () {

                    if (!can_respond) return;

                    const item = thread_of(this);

                    if (!item || item.response) return;

                    message_dialog({
                        title: "Respond to Clarification",
                        label: "Response",
                        button: "Submit Response",
                        method: "submit_response",

                        args: {
                            clarification_name: item.name
                        }
                    });
                }
            );

        const summary_card = (label, count) => `
            <div style="
                flex:1;
                min-width:100px;
                padding:12px 14px;
                border:1px solid var(--border-color);
                border-radius:10px;
            ">
                <div
                    class="text-muted"
                    style="font-size:12px;"
                >
                    ${esc(label)}
                </div>

                <div style="
                    font-size:22px;
                    font-weight:600;
                    margin-top:4px;
                ">
                    ${Number(count)}
                </div>
            </div>
        `;

        const thread_card = item => {

            const answered = !!item.response;

            const breached =
                !answered &&
                item.status === "SLA Breach";

            const [status, color] = answered
                ? ["Answered", "var(--green-600)"]
                : breached
                    ? ["SLA Breach", "var(--red-600)"]
                    : ["Waiting", "var(--orange-600)"];

            const name = esc(item.name);

            const edit_button =
                can_raise && !answered
                    ? `
                        <div style="
                            display:flex;
                            justify-content:flex-end;
                            margin-top:12px;
                        ">
                            <button
                                type="button"
                                class="btn btn-default btn-xs edit-clarification"
                                data-name="${name}"
                            >
                                ${__("Edit Clarification")}
                            </button>
                        </div>
                    `
                    : "";

            const reply_button =
                can_respond && !answered
                    ? `
                        <div style="margin-top:10px;">
                            <button
                                type="button"
                                class="btn btn-primary btn-xs reply-clarification"
                                data-name="${name}"
                            >
                                ${__("Respond")}
                            </button>
                        </div>
                    `
                    : "";

            const response_html = answered
                ? `
                    <div style="
                        margin:16px 0 0 18px;
                        padding:14px 16px;
                        border-left:3px solid var(--green-500);
                        border-radius:0 9px 9px 0;
                        background:var(--subtle-fg);
                    ">
                        <div style="
                            font-weight:600;
                            margin-bottom:8px;
                        ">
                            <span class="fa fa-reply"></span>
                            ${__("Response")}
                        </div>

                        <div style="
                            white-space:pre-wrap;
                            overflow-wrap:anywhere;
                        ">
                            ${esc(item.response.message)}
                        </div>

                        <div
                            class="text-muted"
                            style="font-size:12px;margin-top:10px;"
                        >
                            ${esc(item.response.owner)}
                            · ${fmt_date(item.response.creation)}
                        </div>
                    </div>
                `
                : `
                    <div style="
                        margin:14px 0 0 18px;
                        padding:12px;
                        border:1px dashed var(--border-color);
                        border-radius:8px;
                    ">
                        <div class="text-muted">
                            ${__("Awaiting response")}
                        </div>

                        ${reply_button}
                    </div>
                `;

            return `
                <article style="
                    border:1px solid var(--border-color);
                    border-radius:12px;
                    padding:18px;
                    margin-bottom:14px;
                    background:var(--card-bg);
                ">
                    <div style="
                        display:flex;
                        justify-content:space-between;
                        align-items:center;
                        gap:12px;
                        flex-wrap:wrap;
                    ">
                        <div style="
                            font-weight:650;
                            font-size:14px;
                        ">
                            <span class="fa fa-commenting-o"></span>
                            ${__("Clarification")}
                        </div>

                        <span style="
                            color:${color};
                            font-size:12px;
                            font-weight:600;
                        ">
                            ${esc(status)}
                        </span>
                    </div>

                    <div
                        class="text-muted"
                        style="font-size:12px;margin:8px 0 12px;"
                    >
                        ${__("Raised by")}
                        ${esc(item.owner)}
                        · ${fmt_date(item.creation)}
                    </div>

                    <div style="
                        white-space:pre-wrap;
                        overflow-wrap:anywhere;
                        line-height:1.6;
                    ">
                        ${esc(item.message)}
                    </div>

                    ${edit_button}
                    ${response_html}
                </article>
            `;
        };

        frappe.call({
            method: CLARIFICATION_API + "get_threads",

            args: {
                opportunity: document_name
            },

            callback(response) {

                if (
                    response.exc ||
                    !is_current()
                ) {
                    return;
                }

                const list = Array.isArray(response.message)
                    ? response.message
                    : [];

                threads = new Map(
                    list.map(item => [item.name, item])
                );

                const answered = list.filter(
                    item => item.response
                ).length;

                const breached = list.filter(
                    item =>
                        !item.response &&
                        item.status === "SLA Breach"
                ).length;

                $wrapper.find(
                    ".clarification-summary"
                ).html(
                    summary_card(
                        __("Total"),
                        list.length
                    ) +

                    summary_card(
                        __("Waiting"),
                        list.length - answered - breached
                    ) +

                    summary_card(
                        __("SLA Breach"),
                        breached
                    ) +

                    summary_card(
                        __("Answered"),
                        answered
                    )
                );

                $wrapper.find(
                    ".clarification-list"
                ).html(
                    list.length
                        ? list.map(thread_card).join("")
                        : `
                            <div style="
                                padding:32px 16px;
                                text-align:center;
                                border:1px dashed var(--border-color);
                                border-radius:12px;
                            ">
                                <div style="
                                    font-size:24px;
                                    margin-bottom:8px;
                                ">
                                    <span class="fa fa-comments-o"></span>
                                </div>

                                <div style="font-weight:600;">
                                    ${__("No clarifications yet")}
                                </div>

                                <div
                                    class="text-muted"
                                    style="margin-top:5px;"
                                >
                                    ${__("Clarifications and responses will appear here.")}
                                </div>
                            </div>
                        `
                );
            },

            error() {

                if (!is_current()) return;

                $wrapper.find(
                    ".clarification-list"
                ).text(
                    __("Unable to load clarifications.")
                );
            }
        });
    }

    const SHIPPING_FROM_BILLING = {
        custom_ship_street: "custom_street",
        custom_ship_zip_code: "custom_zip_code",
        custom_ship_city: "custom_bill_city",
        custom_ship_stateprovince: "custom_stateprovince",
        custom_ship_location: "custom_location",
        custom_ship_country: "custom_bill_country"
    };
function set_current_opportunity_owner(frm) {
    if (
        frm.is_new() &&
        frm.doc.opportunity_owner !== frappe.session.user
    ) {
        return frm.set_value(
            "opportunity_owner",
            frappe.session.user
        );
    }
}
    function hide_workflow_buttons(frm) {

        const state = frm.doc.workflow_state;

        const labels = {
            "Preparing Quotation": "Submit Quotation",
            "Sent Revision Request": "Submit"
        };

        const label = labels[state];

        if (!label) return;

        frm.page.wrapper
            .find(".dropdown-menu a, .dropdown-menu button")
            .filter(function () {

                return $(this).text().trim() === label;
            })
            .hide();
    }

    frappe.ui.form.off(
        "Opportunity",
        "currency"
    );

    frappe.ui.form.on("Opportunity", {

    onload: set_current_opportunity_owner,
    opportunity_owner: set_current_opportunity_owner,

        setup(frm) {

            frm.presales_owner_users = [];

            frm.set_query(
                "custom_sub_service_vertical",
                () => ({
                    filters: {
                        service_vertical:
                            frm.doc.custom_service_vertical
                    }
                })
            );

            frm.set_query(
                "opportunity_from",
                () => ({
                    filters: {
                        name: [
                            "in",
                            ["Customer", "Lead"]
                        ]
                    }
                })
            );

            frm.set_query(
                "custom_presales_owner",
                () => ({
                    filters: {
                        name: [
                            "in",

                            frm.presales_owner_users.length
                                ? frm.presales_owner_users
                                : ["__no_matching_user__"]
                        ]
                    }
                })
            );

            frm.custom_make_buttons = {
                Quotation: "Quotation",
                "Supplier Quotation": "Supplier Quotation"
            };

            frm.email_field = "contact_email";
        },

        async refresh(frm) {
      if (frm.doc.opportunity_from === "Lead" && frm.doc.party_name) {
                    frappe.db.get_value(
                        "Lead", frm.doc.party_name, "custom_client_company",
                        r => frm.set_value("custom_client", r.custom_client_company || "")
                    );
                } else if (frm.doc.opportunity_from === "Customer") {
                    frm.set_value("custom_client", frm.doc.party_name || "");
                }

            frm.wrapper.classList.add(
                "lead-lightning"
            );

            frm.remove_custom_button(
                __("Fetch Latest Exchange Rate")
            );

            hide_workflow_buttons(frm);

            frm.set_df_property(
                "conversion_rate",
                "hidden",
                1
            );

            frm.set_df_property(
                "conversion_rate",
                "read_only",
                1
            );

            frm.set_df_property(
                "base_opportunity_amount",
                "hidden",
                1
            );

            frm.set_df_property(
                "base_opportunity_amount",
                "read_only",
                1
            );

            frm.set_df_property(
                "custom_exchange_rates",
                "hidden",
                0
            );

            frm.set_df_property(
                "custom_exchange_rates",
                "read_only",
                1
            );

            toggle_create_menu(frm);
            toggle_lost_button(frm);
            render_pipeline(frm);
            render_quotation_items(frm);
            render_clarification_center(frm);
            lock_past_closing_date(frm);
            restrict_inputs(frm);

            await ns.apply_service_vertical(frm);

            if (frm.doc.custom_service_vertical) {

                await load_presales_owners(frm);
            }

            if (
                frm.is_new() &&
                frm.doc.currency &&
                frm.doc.company
            ) {

                await update_exchange_rate(frm);
            }
        },

        workflow_state(frm) {

            render_pipeline(frm);

            render_clarification_center(frm);

            hide_workflow_buttons(frm);
        },

        async validate(frm) {

            await ns.validate_items(frm);

            await calculate_opportunity_amount(frm);
            set_current_opportunity_owner(frm);

            if (
                frm.doc.currency &&
                frm.doc.company
            ) {

                const rate =
                    await update_exchange_rate(frm);

                if (!rate) {

                    frappe.throw(
                        __("A valid currency exchange rate is required.")
                    );
                }
            }

            const probability = Number(
                frm.doc.probability || 0
            );

            if (
                !Number.isFinite(probability) ||
                probability < 0 ||
                probability > 100
            ) {

                frappe.throw(
                    __("Probability must be between 0 and 100.")
                );
            }

            const amount = Number(
                frm.doc.opportunity_amount || 0
            );

            if (
                !Number.isFinite(amount) ||
                amount < 0
            ) {

                frappe.throw(
                    __("Opportunity Amount must be a valid positive or zero value.")
                );
            }
        },

        async items_add(frm, cdt, cdn) {

            ns.fill_row(
                frm,
                locals[cdt]?.[cdn]
            );

            await calculate_opportunity_amount(frm);
        },

        async items_remove(frm) {

            if (!(frm.doc.items || []).length) {

                await frm.set_value(
                    "opportunity_amount",
                    0
                );

                return;
            }

            await calculate_opportunity_amount(frm);
        },

        status(frm) {

            toggle_create_menu(frm);

            toggle_lost_button(frm);

            render_pipeline(frm);
        },

        async currency(frm) {

            await update_exchange_rate(frm);

            await frm.trigger(
                "set_dynamic_field_label"
            );
            calculate_usd_value(frm);
        },

        async company(frm) {

            await update_exchange_rate(frm);
            calculate_usd_value(frm);
        },

        opportunity_amount(frm) {
            calculate_usd_value(frm);

            return calculate_base_amount(frm);
            
        },

        conversion_rate(frm) {

            return calculate_base_amount(frm);
        },

        custom_quotation_number(frm) {

            return render_quotation_items(frm);
        },

        custom_region(frm) {

            return frm.set_value(
                "custom_client_country",
                ""
            );
        },

        async custom_zip_code(frm) {

            const value = String(
                frm.doc.custom_zip_code || ""
            )
                .replace(/[^0-9]/g, "")
                .slice(0, 6);

            if (value !== frm.doc.custom_zip_code) {

                await frm.set_value(
                    "custom_zip_code",
                    value
                );
            }
        },

        async custom_client_country(frm) {

            const country =
                frm.doc.custom_client_country;

            const document_name = frm.doc.name;

            const run =
                (frm.__country_run || 0) + 1;

            frm.__country_run = run;

            const is_current = () =>
                run === frm.__country_run &&
                frm.doc.name === document_name &&
                frm.doc.custom_client_country === country;

            await frm.set_value(
                "custom_bill_country",
                country || ""
            );

            if (!country) return;

            const { message } =
                await frappe.db.get_value(
                    "Country",
                    country,
                    "custom_currency"
                );

            if (!is_current()) return;

            if (!message?.custom_currency) return;

            if (
                frm.doc.currency ===
                message.custom_currency
            ) {

                await update_exchange_rate(frm);

            } else {

                await frm.set_value(
                    "currency",
                    message.custom_currency
                );
            }
        },

        async custom_service_vertical(frm) {

            const vertical =
                frm.doc.custom_service_vertical;

            const document_name = frm.doc.name;

            const run =
                (frm.__vertical_change_run || 0) + 1;

            frm.__vertical_change_run = run;

            const is_current = () =>
                run === frm.__vertical_change_run &&
                frm.doc.name === document_name &&
                frm.doc.custom_service_vertical === vertical;

            frm.sv_item = null;
            frm.sv_config = [];
            frm.presales_owner_users = [];

            await frm.set_value({
                custom_sub_service_vertical: null,
                custom_presales_owner: ""
            });

            if (!is_current()) return;

            ["custom_item", ITEM_TABLE].forEach(table => {

                if (!frm.fields_dict[table]) return;

                frm.clear_table(table);

                frm.refresh_field(table);
            });

            await frm.set_value(
                "opportunity_amount",
                0
            );

            if (!is_current()) return;

            await ns.apply_service_vertical(frm);

            if (!is_current()) return;

            if (!vertical) {

                frm.refresh_field(
                    "custom_presales_owner"
                );

                return;
            }

            await load_presales_owners(frm);

            if (!is_current()) return;

            const service = await get_cached_doc(
                "Service Vertical",
                vertical
            );

            if (!is_current()) return;

            if (service.abbrevation && frm.is_new()) {

                const abbreviation = String(
                    service.abbrevation
                ).trim().toUpperCase();

                if (!/^[A-Z0-9_-]+$/.test(abbreviation)) {

                    frappe.throw(
                        __("Invalid Service Vertical abbreviation.")
                    );
                }

                const series =
                    `${abbreviation}-`;

                frm.set_df_property(
                    "naming_series",
                    "options",
                    series
                );

                await frm.set_value(
                    "naming_series",
                    series
                );

                frm.refresh_field("naming_series");
            }

            await render_quotation_items(frm);
        },

       async party_name(frm) {
                const party_name = frm.doc.party_name;
                const opportunity_from = frm.doc.opportunity_from;
                const document_name = frm.doc.name;

                let owner = "";

                if (opportunity_from === "Lead" && party_name) {
                    const { message } = await frappe.db.get_value(
                        "Lead",
                        party_name,
                        "lead_owner"
                    );

                    owner = message?.lead_owner || "";
                }

                if (
                    frm.doc.name !== document_name ||
                    frm.doc.party_name !== party_name ||
                    frm.doc.opportunity_from !== opportunity_from
                ) {
                    return;
                }

                await frm.set_value("custom_lead_owner", owner);

                if (frm.is_new()) {
                    await frm.set_value(
                        "opportunity_owner",
                        frappe.session.user
                    );
                }
            },
        async custom_use_billing_address(frm) {

            if (!frm.doc.custom_use_billing_address) {
                return;
            }

            const values = Object.fromEntries(
                Object.entries(
                    SHIPPING_FROM_BILLING
                ).map(
                    ([target, source]) => [
                        target,
                        frm.doc[source] || ""
                    ]
                )
            );

            await frm.set_value(values);
        },

        async custom_assessment_date(frm) {

            const date =
                frm.doc.custom_assessment_date;

            if (
                date &&
                date < frappe.datetime.get_today()
            ) {

                frappe.msgprint({
                    title: __("Invalid Date"),

                    message: __(
                        "Previous date is not allowed. Please select today or a future date."
                    ),

                    indicator: "red"
                });

                await frm.set_value(
                    "custom_assessment_date",
                    ""
                );
            }
        },

        async before_workflow_action(frm) {

            const action =
                frm.selected_workflow_action;

            if (action === "Sent Revision Request") {

                await ask_revision_reason(frm);

                return;
            }

            if (action === "Create Sales Order") {

                await create_sales_order_from_opportunity(
                    frm
                );

                return;
            }

            if (action === "Create Contract") {

                await create_contract_from_opportunity(
                    frm
                );
            }
        },

        async after_workflow_action(frm) {

            if (
                frm.doc.workflow_state ===
                "Preparing Quotation"
            ) {

                await create_quotation_from_workflow(
                    frm
                );
            }

            if (
                frm.selected_workflow_action ===
                "Create Sales Order" &&
                frm.created_sales_order_name
            ) {

                const sales_order =
                    frm.created_sales_order_name;

                frm.created_sales_order_name = null;

                frappe.set_route(
                    "Form",
                    "Sales Order",
                    sales_order
                );
            }
        }
    });

    frappe.ui.form.on(
        "Opportunity Item",
        {
            amount(frm) {

                return calculate_opportunity_amount(frm);
            },

            rate(frm) {

                return calculate_opportunity_amount(frm);
            },

            qty(frm) {

                return calculate_opportunity_amount(frm);
            }
        }
    );

})(window.teceze);
