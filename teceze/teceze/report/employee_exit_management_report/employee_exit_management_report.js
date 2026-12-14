// Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
// For license information, please see license.txt

const EXIT_REPORT = "Employee Exit Management Report";

function add_exit_report_styles() {
	if (document.getElementById("exit-report-styles")) return;

	// Scoped to this report's route, so other reports are not affected
	const s = `body[data-route="query-report/${EXIT_REPORT}"]`;
	const style = document.createElement("style");
	style.id = "exit-report-styles";
	style.textContent = `
		${s} .report-summary {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
			gap: 12px;
			padding: 12px 0;
			border: 0;
		}
		${s} .report-summary .summary-item {
			margin: 0;
			min-width: 0;
			height: auto;
			padding: 14px 16px;
			text-align: left;
			background: var(--card-bg);
			border: 1px solid var(--border-color);
			border-radius: 8px;
		}
		${s} .report-summary .summary-label {
			flex-shrink: 0;
			overflow: visible;
			color: var(--text-muted);
			font-size: 12px;
			line-height: 1.5;
		}
		${s} .report-summary .summary-value { margin: 4px 0 0; line-height: 1.3; font-size: 24px; font-weight: 600; }
		${s} .chart-wrapper {
			margin-bottom: 12px;
			border: 1px solid var(--border-color);
			border-radius: 8px;
		}
		${s} .dt-cell--header { font-weight: 600; background: var(--subtle-fg); }
	`;
	document.head.appendChild(style);
}

const select = (fieldname, label, options) => ({
	fieldname,
	label: __(label),
	fieldtype: "Select",
	options: ["", ...options].join("\n"),
});

const link = (fieldname, label, options) => ({
	fieldname,
	label: __(label),
	fieldtype: "Link",
	options,
});

frappe.query_reports[EXIT_REPORT] = {
	onload: add_exit_report_styles,

	filters: [
		{ ...link("company", "Company", "Company"), default: frappe.defaults.get_user_default("Company") },
		{
			fieldname: "from_date",
			label: __("Resignation From"),
			fieldtype: "Date",
			default: frappe.datetime.add_months(frappe.datetime.get_today(), -6),
		},
		{
			fieldname: "to_date",
			label: __("Resignation To"),
			fieldtype: "Date",
			default: frappe.datetime.get_today(),
		},
		select("custom_workflow_state", "Stage", [
			"Draft",
			"Pending Manager Approval",
			"Pending HR Review",
			"Pending Exit Process",
			"Exit Interview Submitted",
			"Pending Final Closure",
			"Completed",
			"Rejected",
			"Cancelled",
		]),
		link("employee", "Employee", "Employee"),
		link("department", "Department", "Department"),
		link("designation", "Designation", "Designation"),
		select("custom_reason_for_resignation", "Reason For Resignation", [
			"Personal Reasons",
			"Career Growth",
			"Higher Studies",
			"Health Reasons",
			"Relocation",
			"Better Opportunity",
			"Other",
		]),
		{ fieldname: "early_leaving_only", label: __("Early Exit Requests Only"), fieldtype: "Check" },
		{ fieldname: "overdue_only", label: __("Overdue Exits Only"), fieldtype: "Check" },
	],

	formatter(value, row, column, data, default_formatter) {
		value = default_formatter(value, row, column, data);
		if (!data) return value;

		const field = column.fieldname;
		const pill = (text, color) =>
			`<span class="indicator-pill ${color}">${frappe.utils.escape_html(__(text))}</span>`;

		if (
			["custom_it_clearance_status", "custom_finance_clearance_status", "custom_exit_interview_status"].includes(field)
		) {
			const status = data[field];
			return pill(status, ["Completed", "Submitted"].includes(status) ? "green" : "orange");
		}

		if (field === "custom_workflow_state") {
			const colors = {
				Draft: "gray",
				Completed: "green",
				Rejected: "red",
				Cancelled: "gray",
				"Pending Exit Process": "blue",
				"Exit Interview Submitted": "purple",
				"Pending Final Closure": "blue",
			};
			return pill(data[field], colors[data[field]] || "orange");
		}

		if (field === "days_left") {
			const days = data.days_left;
			if (days === null || days === undefined) return `<span class="text-muted">-</span>`;
			if (days < 0) return pill(`${-days} days overdue`, "red");
			if (days === 0) return pill("Due today", "red");
			return days <= 7 ? pill(`${days} days`, "orange") : `${days} days`;
		}

		if (field === "employee_name") return `<b>${value}</b>`;

		return value;
	},
};