const PARENT = "Engineer Onboarding";
const TABLE = "bank_details";
const load_meta = (dt) => new Promise((resolve) => frappe.model.with_doctype(dt, resolve));

// Shared across all form instances in the current session
let shared_fields = null;

function set_if_changed(frm, fieldname, value) {
	const current = frm.doc[fieldname] ?? "";
	const next = value ?? "";
	if (current !== next) {
		return frm.set_value(fieldname, next);
	}
	return Promise.resolve();
}

frappe.ui.form.on("FSO Engineer Alignment", {
	// refresh: (frm) => load_banks(frm, true),
	engineer_name: (frm) => {
	load_banks(frm, false);

		if (!frm.doc.engineer_name) {
			clear_engineer_budget(frm);
		} else {
			fetch_engineer_budget(frm);
		}
	},

	ticket: (frm) => {
		if (!frm.doc.ticket) {
			clear_engineer_budget(frm);
		} else {
			fetch_engineer_budget(frm);
		}
	},
	full_day_rate(frm) {
    update_engineer_margin(frm);
	},
	half_day_rate(frm) {
		update_engineer_margin(frm);
	},
	hourly_rate(frm) {
		update_engineer_margin(frm);
	},
	fixed_rate(frm) {
		update_engineer_margin(frm);
	},
	travel_cost(frm) {
		update_engineer_margin(frm);
	},

	budget_fullday_rate(frm) {
		update_engineer_margin(frm);
	},
	budget_halfday_rate(frm) {
		update_engineer_margin(frm);
	},
	budget_hourly_rate(frm) {
		update_engineer_margin(frm);
	},
	budget_fixedvisit_rate(frm) {
		update_engineer_margin(frm);
	},
	budget_travel_cost(frm) {
		update_engineer_margin(frm);
	},
	onload_post_render(frm) {
    render_engineer_margin(frm);
	},


	async bank_account(frm) {
		const row = frm._banks?.[frm.doc.bank_account];
		const fields = await get_fields(frm);
		await Promise.all(fields.map((f) => set_if_changed(frm, f, row?.[f] ?? "")));
	},

	eng_cost(frm) {
		calculate_billing_total(frm);
	},

	other_cost(frm) {
		calculate_billing_total(frm);
	},

	travel_cst(frm) {
		calculate_billing_total(frm);
	},

    ot_cost(frm){
        calculate_billing_total(frm);
    }

});

// Child fieldnames that also exist on this doctype (cached once per session)
async function get_fields(frm) {
	if (shared_fields) return shared_fields;

	await load_meta(PARENT);
	const child = frappe.get_meta(PARENT).fields.find((df) => df.fieldname === TABLE)?.options;
	if (!child) return (shared_fields = []);

	await load_meta(child);

	const own = new Set(frappe.get_meta(frm.doctype).fields.map((df) => df.fieldname));
	shared_fields = frappe.get_meta(child).fields
		.filter((df) => !frappe.model.no_value_type.includes(df.fieldtype) && own.has(df.fieldname))
		.map((df) => df.fieldname);

	return shared_fields;
}

async function load_banks(frm, keep) {
	const engineer = frm.doc.engineer_name;
	const seq = (frm._seq = (frm._seq || 0) + 1);
	const fields = await get_fields(frm);

	if (!keep) {
		await Promise.all([
			set_if_changed(frm, "bank_account", ""),
			...fields.map((f) => set_if_changed(frm, f, "")),
		]);
		if (seq !== frm._seq) return;
	}

	let rows = [];
	if (engineer) {
		frm._cache = frm._cache || {};
		if (!frm._cache[engineer]) {
			const doc = await frappe.db.get_doc(PARENT, engineer);
			if (seq !== frm._seq) return; // stale response
			frm._cache[engineer] = doc[TABLE] || [];
		}
		rows = frm._cache[engineer];
	}

	const active_rows = rows.filter((r) => r.is_active);
	const banks = {};
	const options = [""];

	for (const r of active_rows) {
		const status = r.is_active ? "Active" : "Inactive";
		let label = `${r.bank_name || "Bank"} - ${r.account_number || r.idx} (${status})`;
		if (banks[label]) label += ` [${r.idx}]`;
		banks[label] = r;
		options.push(label);
	}

	frm._banks = banks;
	frm.set_df_property("bank_account", "options", options.join("\n"));

	if (frm.doc.bank_account && !banks[frm.doc.bank_account]) {
		await set_if_changed(frm, "bank_account", "");
	}
}
function calculate_billing_total(frm) {

    // 1. Get input values
    let eng_cost = flt(frm.doc.eng_cost);
    let other_cost = flt(frm.doc.other_cost);
    let travel_cst = flt(frm.doc.travel_cst);
    let ot_cost=flt(frm.doc.ot_cost)
    let total_cost = eng_cost + other_cost + ot_cost + travel_cst ;
    frm.set_value("total_cost", total_cost);

}
async function fetch_engineer_budget(frm) {
    if (!frm.doc.engineer_name || !frm.doc.ticket) {
        return;
    }

    try {
        // Step 1: Fetch Ticket
        const ticket = await frappe.db.get_doc(
            "Ticket",
            frm.doc.ticket
        );

        const project_name = ticket.project_name;
        const ticket_street = (ticket.street || "").trim();

        if (!project_name) {
            frappe.msgprint("No Project linked to this Ticket.");
            clear_engineer_budget(frm);
            return;
        }

        if (!ticket_street) {
            frappe.msgprint("Ticket Street is missing.");
            clear_engineer_budget(frm);
            return;
        }

        // Step 2: Fetch Project
        const project = await frappe.db.get_doc(
            "Project",
            project_name
        );

        const margin = flt(project.custom_target_margin_);

        // Step 3: Match Rate Card using Ticket Street = Rate Card Address
        const rate = (project.custom_rate_card || []).find(row =>
            (row.address || "").trim() === ticket_street
        );

        if (!rate) {
            frappe.msgprint(
                `No Rate Card found for Address: ${ticket_street}`
            );
            clear_engineer_budget(frm);
            return;
        }

        if (!rate.currency) {
            frappe.msgprint(
                `Currency is missing in the matched Rate Card for ${ticket_street}.`
            );
            clear_engineer_budget(frm);
            return;
        }

        // Step 4: Set Project Rate Card Currency
        await frm.set_value("rate_currency", rate.currency);

        // Step 5: Calculate Budget using FSO Target Margin
        const factor = (100 - margin) / 100;

        const budget = {
            budget_fullday_rate: flt(rate.full_day) * factor,
            budget_halfday_rate: flt(rate.half_day) * factor,
            budget_hourly_rate: flt(rate.hourly) * factor,
            budget_fixedvisit_rate: flt(rate.fixed_visit) * factor,
            budget_travel_cost: flt(rate.travel) * factor
        };

        // Step 6: Update Budget Fields
        await Promise.all(
            Object.entries(budget).map(([field, value]) =>
                frm.set_value(field, value)
            )
        );

        // Step 7: Update Engineer Margin
        update_engineer_margin(frm);

        frappe.show_alert({
            message: "Engineer Budget rates updated successfully",
            indicator: "green"
        });

    } catch (error) {
        console.error("Engineer Budget Error:", error);

        frappe.msgprint({
            title: "Budget Fetch Error",
            message: error.message || "Unable to fetch Engineer Budget rates.",
            indicator: "red"
        });
    }
}


function clear_engineer_budget(frm) {
    const fields = [
        "rate_currency",
        "budget_hourly_rate",
        "budget_fixedvisit_rate",
        "budget_halfday_rate",
        "budget_travel_cost",
        "budget_fullday_rate"
    ];

    fields.forEach(field => {
        frm.set_value(field, field === "rate_currency" ? "" : 0);
    });

    update_engineer_margin(frm);

}
function update_engineer_margin(frm) {
    const comparisons = [
        {
            label: "Full Day",
            rate: "full_day_rate",
            budget: "budget_fullday_rate",
            margin: "fullday_margin"
        },
        {
            label: "Half Day",
            rate: "half_day_rate",
            budget: "budget_halfday_rate",
            margin: "halfday_margin"
        },
        {
            label: "Hourly",
            rate: "hourly_rate",
            budget: "budget_hourly_rate",
            margin: "hourlyrate_margin"
        },
        {
            label: "Fixed Visit",
            rate: "fixed_rate",
            budget: "budget_fixedvisit_rate",
            margin: "fixedvisit_margin"
        },
        {
            label: "Travel",
            rate: "travel_cost",
            budget: "budget_travel_cost",
            margin: "travelcost_margin"
        }
    ];

    comparisons.forEach(item => {
        const difference =
            flt(frm.doc[item.budget]) - flt(frm.doc[item.rate]);

        if (Math.abs(flt(frm.doc[item.margin]) - difference) > 0.000001) {
            frm.set_value(item.margin, difference);
        }
    });

    render_engineer_margin(frm);
}


function render_engineer_margin(frm) {
    const comparisons = [
        { label: "Full Day", field: "fullday_margin" },
        { label: "Half Day", field: "halfday_margin" },
        { label: "Hourly", field: "hourlyrate_margin" },
        { label: "Fixed Visit", field: "fixedvisit_margin" },
        
    ];

    let html = `<div style="line-height:2;font-size:15px;">`;

    comparisons.forEach(item => {
        const difference = flt(frm.doc[item.field]);

        const color = difference > 0 ? "#16834a" :
                      difference < 0 ? "#dc3545" : "#64748b";

        const arrow = difference > 0 ? "▲" :
                      difference < 0 ? "▼" : "●";

        html += `
            <div>
                <b style="color:${color};">
                    ${arrow} ${format_currency(
                        difference,
                        frm.doc.rate_currency || frappe.boot.sysdefaults.currency
                    )}
                </b>
                &nbsp; ${item.label}
            </div>
        `;
    });

    html += `</div>`;

    if (frm.fields_dict.engineer_margin) {
        frm.fields_dict.engineer_margin.$wrapper.html(html);
    }
}