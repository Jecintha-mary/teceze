
(function () {
    "use strict";

    // Configuration

    const SHARED_SCRIPT = "/assets/teceze/js/oppurtunity.js";
    const SUPPLIER_DOCTYPE = "Quotation Supplier";
    const SUPPLIER_TABLE_DEFAULT = "custom_supplier_item";

    const ITEM_TO_SUPPLIER = {
        custom_items: "items",
        custom_descriptions: "descriptions",
        qty: "qty",
        rate: "rate",
        custom_budget_value: "budget_value",
        hours: "hours",
        scope: "scope",
        resource: "resource"
    };

    const CLEARABLE = [...Object.values(ITEM_TO_SUPPLIER), "amount"];

    const SYNCED = {
        supplier: "custom_supplier",
        rate: "rate",
        budget_value: "custom_budget_value"
    };

    const WATCHED_FIELDS = [
        "custom_items", "custom_descriptions", "description",
        "scope", "resource", "item_code", "item_name"
    ];

    const trim = value => String(value ?? "").trim();
    const get_row = (cdt, cdn) => locals[cdt]?.[cdn];

    let shared_ready = null;

    // Shared Helpers

    function load_shared() {
        if (window.teceze?.apply_service_vertical) {
            return Promise.resolve(window.teceze);
        }

        if (!shared_ready) {
            shared_ready = new Promise((resolve, reject) => {
                frappe.require(SHARED_SCRIPT, () => {
                    if (window.teceze?.apply_service_vertical) {
                        resolve(window.teceze);
                    } else {
                        reject(new Error("Shared helpers unavailable."));
                    }
                });
            }).catch(error => {
                shared_ready = null;
                throw error;
            });
        }

        return shared_ready;
    }

    function supplier_table(frm) {
        const field = Object.values(frm.fields_dict || {}).find(
            f => f.df.fieldtype === "Table" &&
                 f.df.options === SUPPLIER_DOCTYPE
        );

        return field?.df.fieldname || SUPPLIER_TABLE_DEFAULT;
    }

    const supplier_rows = frm => frm.doc[supplier_table(frm)] || [];

    async function set_values(row, values) {
        for (const [field, value] of Object.entries(values)) {
            if (row[field] !== value) {
                await frappe.model.set_value(
                    row.doctype, row.name, field, value
                );
            }
        }
    }

    // Supplier Grid

    async function visible_fields(frm) {
        const shared = await load_shared();
        const visible = ["supplier"];

        if (frm.doc.custom_service_vertical) {
            const service = await shared.get_cached_doc(
                "Service Vertical", frm.doc.custom_service_vertical
            );

            const fields = frappe.get_meta("Quotation Item").fields;

            for (const row of service.required_fields || []) {
                const df = shared.match_field(fields, row.field || row.label);
                const target = df && ITEM_TO_SUPPLIER[df.fieldname];

                if (target && !visible.includes(target)) {
                    visible.push(target);
                }
            }
        }

        return [...visible, "is_selected"];
    }

    function item_values(frm) {
        return [...new Set(
            (frm.doc.items || [])
                .map(row => trim(row.custom_items))
                .filter(Boolean)
        )];
    }

    async function clear_hidden_values(frm, shown) {
        for (const row of supplier_rows(frm)) {
            const values = {
                item_row_reference: "",
                is_selected: 0
            };

            CLEARABLE.forEach(field => {
                if (!shown.includes(field) && field in row) {
                    values[field] = null;
                }
            });

            await set_values(row, values);
        }
    }

    async function save_grid_order(frm, order, columns) {
        const current = frappe.get_user_settings(
            frm.doctype, "GridView"
        ) || {};

        const existing = current[SUPPLIER_DOCTYPE] || [];
        const updated = order.map(fieldname => ({ fieldname, columns }));

        if (JSON.stringify(existing) === JSON.stringify(updated)) return;

        try {
            const result = await frappe.model.user_settings.save(
                frm.doctype, "GridView",
                { ...current, [SUPPLIER_DOCTYPE]: updated }
            );

            if (result?.message) {
                frappe.model.user_settings[frm.doctype] = result.message;
            }
        } catch (error) {
            console.warn("Grid settings update failed:", error);
        }
    }

    async function apply_supplier_grid(frm, clear_hidden = false) {
        const shared = await load_shared();
        const grid = frm.fields_dict[supplier_table(frm)]?.grid;

        if (!grid) return;

        const run = frm.__qs_run = (frm.__qs_run || 0) + 1;
        const vertical = frm.doc.custom_service_vertical;
        const name = frm.doc.name;

        const is_current = () =>
            run === frm.__qs_run &&
            frm.doc.name === name &&
            frm.doc.custom_service_vertical === vertical;

        const fields = shared.value_fields(SUPPLIER_DOCTYPE);
        const visible = await visible_fields(frm);

        if (!is_current()) return;

        const order = visible.filter(
            field => fields.some(df => df.fieldname === field)
        );

        const columns = Math.max(
            1, Math.floor(12 / Math.max(order.length, 1))
        );

        const set = (field, property, value) => {
            if (frappe.meta.has_field(SUPPLIER_DOCTYPE, field)) {
                grid.update_docfield_property(field, property, value);
            }
        };

        set("items", "fieldtype", "Select");
        set("items", "options", "\n" + item_values(frm).join("\n"));
        set("descriptions", "fieldtype", "Data");
        set("amount", "read_only", 1);

        fields.forEach(df => {
            const show = order.includes(df.fieldname);

            set(df.fieldname, "hidden", show ? 0 : 1);
            set(df.fieldname, "in_list_view", show ? 1 : 0);

            if (show) set(df.fieldname, "columns", columns);
        });

        if (clear_hidden && Number(frm.doc.docstatus) === 0) {
            await clear_hidden_values(frm, order);

            if (!is_current()) return;

            await save_grid_order(frm, order, columns);
        }

        if (!is_current()) return;

        grid.visible_columns = undefined;
        grid.user_defined_columns = [];

        grid.reset_grid ? grid.reset_grid() : grid.refresh();
    }

    // Quotation Item Calculations

    async function calculate_item_totals(frm, cdt, cdn) {
        const row = get_row(cdt, cdn);
        if (!row) return;

        const qty = Math.max(0, flt(row.qty));
        const budget = flt(row.custom_budget_value);
        const margin = flt(row.custom_margin_percent);
        const tax = flt(row.custom_tax_percentage);

        const subtotal = qty * budget;
        const margin_amount = subtotal * margin / 100;
        const before_tax = subtotal + margin_amount;
        const tax_amount = before_tax * tax / 100;
        const final_amount = before_tax + tax_amount;

        await set_values(row, {
            custom_subtotal: flt(subtotal, 2),
            custom_margin_amount: flt(margin_amount, 2),
            custom_total_before_tax: flt(before_tax, 2),
            custom_taxable_value: flt(tax_amount, 2),
            custom_per_unit_after_margin: qty ? flt(before_tax / qty, 2) : 0,
            rate: qty ? flt(final_amount / qty, 2) : 0
        });
    }

    // Supplier and Item Mapping

    function find_item(frm, row) {
        const key = trim(row?.items);
        if (!key) return null;

        const matches = (frm.doc.items || []).filter(
            item => trim(item.custom_items) === key
        );

        return matches.find(
            item => item.name === row.item_row_reference
        ) || (matches.length === 1 ? matches[0] : null);
    }

    async function link_to_item(frm, row, item) {
        frm.__linking_suppliers ||= new Set();

        if (frm.__linking_suppliers.has(row.name)) return;

        frm.__linking_suppliers.add(row.name);

        try {
            await set_values(row, {
                item_row_reference: item?.name || "",
                descriptions: item?.custom_descriptions || "",
                qty: item ? flt(item.qty) : 0
            });
        } finally {
            frm.__linking_suppliers.delete(row.name);
        }
    }

    async function sync_to_quotation(frm, cdt, cdn) {
        const row = get_row(cdt, cdn);

        if (!row || !Number(row.is_selected) || !row.items) return;
        if (frm.__linking_suppliers?.has(row.name)) return;

        const item = find_item(frm, row);
        if (!item) return;

        frm.__syncing_suppliers ||= new Set();

        if (frm.__syncing_suppliers.has(row.name)) return;

        frm.__syncing_suppliers.add(row.name);

        try {
            const qty = flt(row.qty) > 0 ? flt(row.qty) : 1;

            await set_values(row, {
                qty,
                item_row_reference: item.name
            });

            const values = { qty };

            for (const [source, target] of Object.entries(SYNCED)) {
                if (row[source] == null) continue;

                values[target] = target === "custom_supplier"
                    ? row[source]
                    : flt(row[source]);
            }

            await set_values(item, values);
            await calculate_item_totals(frm, item.doctype, item.name);

            frm.refresh_field("items");
            frm.refresh_field(supplier_table(frm));
        } finally {
            frm.__syncing_suppliers.delete(row.name);
        }
    }

    async function reject_selection(row, message) {
        await set_values(row, { is_selected: 0 });
        frappe.msgprint(__(message));
    }

    async function select_supplier(frm, cdt, cdn) {
        const row = get_row(cdt, cdn);

        if (!row || !Number(row.is_selected)) return;

        if (!row.supplier) {
            return reject_selection(row, "Select the Supplier first.");
        }

        if (!row.items) {
            return reject_selection(row, "Select the item first.");
        }

        const item = find_item(frm, row);

        if (!item) {
            return reject_selection(
                row, "Item not found or duplicate item names exist."
            );
        }

        await link_to_item(frm, row, item);

        for (const other of supplier_rows(frm)) {
            if (
                other.name !== row.name &&
                Number(other.is_selected) &&
                find_item(frm, other)?.name === item.name
            ) {
                await set_values(other, { is_selected: 0 });
            }
        }

        await sync_to_quotation(frm, cdt, cdn);
    }

    // Validations

    function validate_items(frm) {
        const names = new Set();

        for (const row of frm.doc.items || []) {
            const name = trim(row.custom_items);

            if (name && names.has(name)) {
                frappe.throw(__("Duplicate item name: {0}", [name]));
            }

            if (name) names.add(name);

            for (const field of [
                "qty", "custom_budget_value",
                "custom_margin_percent", "custom_tax_percentage"
            ]) {
                const value = Number(row[field] ?? 0);

                if (!Number.isFinite(value) || value < 0) {
                    frappe.throw(__(
                        "Invalid {0} in row {1}.", [field, row.idx]
                    ));
                }
            }

            if (flt(row.custom_tax_percentage) > 100) {
                frappe.throw(__(
                    "Tax cannot exceed 100% in row {0}.", [row.idx]
                ));
            }
        }
    }

    function validate_suppliers(frm) {
        const selected = new Set();

        for (const row of supplier_rows(frm)) {
            if (!Number(row.is_selected)) continue;

            const item = find_item(frm, row);

            if (!row.supplier || !item) {
                frappe.throw(__("Invalid Supplier row {0}.", [row.idx]));
            }

            if (selected.has(item.name)) {
                frappe.throw(__(
                    "Only one Supplier can be selected for {0}.",
                    [item.custom_items]
                ));
            }

            selected.add(item.name);
        }
    }

    // Grid Refresh

    const run_full_refresh = frappe.utils.debounce(async frm => {
        if (frm.__quotation_validating) return;

        const clear = !!frm.__qs_clear_hidden;
        frm.__qs_clear_hidden = false;

        const name = frm.doc.name;
        const vertical = frm.doc.custom_service_vertical;

        try {
            const shared = await load_shared();
            await shared.apply_service_vertical(frm);

            if (
                frm.doc.name !== name ||
                frm.doc.custom_service_vertical !== vertical
            ) return;

            await apply_supplier_grid(frm, clear);
        } catch (error) {
            console.error("Quotation refresh failed:", error);
        }
    }, 200);

    function refresh_all(frm, clear = false) {
        if (clear) frm.__qs_clear_hidden = true;
        run_full_refresh(frm);
    }

    const refresh_suppliers = frappe.utils.debounce(async frm => {
        if (frm.__quotation_validating) return;

        try {
            await apply_supplier_grid(frm);
        } catch (error) {
            console.error("Supplier refresh failed:", error);
        }
    }, 300);

    // Opportunity Synchronization

    async function update_opportunity(frm) {
        const shared = await load_shared();
        const opportunity = await frappe.db.get_doc(
            "Opportunity", frm.doc.opportunity
        );

        if (
            opportunity.workflow_state === "Quotation Submitted" &&
            opportunity.status === "Quotation" &&
            opportunity.custom_quotation_number === frm.doc.name
        ) return;

        const response = await shared.set_values(
            "Opportunity", frm.doc.opportunity, {
                workflow_state: "Quotation Submitted",
                status: "Quotation",
                custom_quotation_number: frm.doc.name
            }
        );

        if (!response.message) {
            throw new Error("Opportunity update failed.");
        }

        shared.clear_doc_cache?.("Opportunity", frm.doc.opportunity);

        frappe.show_alert({
            message: __("Opportunity updated successfully."),
            indicator: "green"
        });
    }

    // Quotation Events

    frappe.ui.form.on("Quotation", {
        refresh(frm) {
            refresh_all(frm);
        },

        custom_service_vertical(frm) {
            frm.sv_item = null;
            frm.sv_config = [];
            refresh_all(frm, true);
        },

        async validate(frm) {
            frm.__quotation_validating = true;

            try {
                const shared = await load_shared();

                if (frm.__qs_clear_hidden) {
                    frm.__qs_clear_hidden = false;
                    await apply_supplier_grid(frm, true);
                }

                validate_items(frm);
                validate_suppliers(frm);

                for (const row of frm.doc.items || []) {
                    if (flt(row.qty) <= 0) {
                        await set_values(row, { qty: 1 });
                    }
                }

                await shared.validate_items(frm, true);

                for (const row of supplier_rows(frm)) {
                    if (Number(row.is_selected)) {
                        await sync_to_quotation(frm, row.doctype, row.name);
                    }
                }

                validate_items(frm);

                for (const row of frm.doc.items || []) {
                    await calculate_item_totals(frm, row.doctype, row.name);
                }

                frm.refresh_field("items");
            } finally {
                frm.__quotation_validating = false;
            }
        },

        before_workflow_action(frm) {
            frm.__quotation_action = frm.selected_workflow_action;

            if (
                frm.__quotation_action === "Sent To Sales" &&
                !frm.doc.opportunity
            ) {
                frappe.throw(__("Opportunity is not linked."));
            }
        },

        async after_workflow_action(frm) {
            const action = frm.__quotation_action;
            frm.__quotation_action = null;

            if (action !== "Sent To Sales") return;

            try {
                await update_opportunity(frm);
            } catch (error) {
                console.error("Opportunity update failed:", error);

                frappe.msgprint({
                    title: __("Synchronization Failed"),
                    message: __(
                        "Quotation workflow completed, but Opportunity update failed."
                    ),
                    indicator: "orange"
                });
            }
        }
    });

    // Quotation Item Events

    frappe.ui.form.on("Quotation Item", {
        ...Object.fromEntries(
            WATCHED_FIELDS.map(field => [
                field, frm => refresh_suppliers(frm)
            ])
        ),

        items_add(frm, cdt, cdn) {
            window.teceze?.fill_row?.(frm, get_row(cdt, cdn));
            refresh_all(frm);
        },

        items_remove(frm) {
            refresh_suppliers(frm);
        },

        qty: calculate_item_totals,
        custom_budget_value: calculate_item_totals,
        custom_margin_percent: calculate_item_totals,
        custom_tax_percentage: calculate_item_totals
    });

    // Quotation Supplier Events

    frappe.ui.form.on(SUPPLIER_DOCTYPE, {
        async items(frm, cdt, cdn) {
            const row = get_row(cdt, cdn);
            if (!row) return;

            const item = find_item(frm, row);

            await link_to_item(frm, row, item);

            if (!item) {
                await set_values(row, { is_selected: 0 });
            } else if (Number(row.is_selected)) {
                await select_supplier(frm, cdt, cdn);
            }
        },

        supplier: sync_to_quotation,
        qty: sync_to_quotation,
        rate: sync_to_quotation,
        budget_value: sync_to_quotation,
        is_selected: select_supplier
    });

})();
