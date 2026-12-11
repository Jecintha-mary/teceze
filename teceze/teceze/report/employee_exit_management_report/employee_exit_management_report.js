// Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
// For license information, please see license.txt

frappe.query_reports["Employee Exit Management Report"] = {
	filters: [
		{
			fieldname: "company",
			label: __("Company"),
			fieldtype: "Link",
			options: "Company",
			default: frappe.defaults.get_user_default("Company"),
		},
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
		{
			fieldname: "employee",
			label: __("Employee"),
			fieldtype: "Link",
			options: "Employee",
		},
		{
			fieldname: "department",
			label: __("Department"),
			fieldtype: "Link",
			options: "Department",
		},
		{
			fieldname: "designation",
			label: __("Designation"),
			fieldtype: "Link",
			options: "Designation",
		},
		{
			fieldname: "custom_reason_for_resignation",
			label: __("Reason For Resignation"),
			fieldtype: "Select",
			options: [
				"",
				"Personal Reasons",
				"Career Growth",
				"Higher Studies",
				"Health Reasons",
				"Relocation",
				"Better Opportunity",
				"Other",
			].join("\n"),
		},
		{
			fieldname: "early_leaving_only",
			label: __("Early Leaving Requests Only"),
			fieldtype: "Check",
		},
		{
			fieldname: "overdue_only",
			label: __("Past Last Working Date (Not Completed)"),
			fieldtype: "Check",
		},
	],

	formatter: function (value, row, column, data, default_formatter) {
		value = default_formatter(value, row, column, data);
		if (!data) return value;

		const badge = (text, color) =>
			`<span class="indicator-pill ${color} ellipsis"><span class="ellipsis">${text}</span></span>`;

		// Clearance / interview statuses
		if (
			["custom_it_clearance_status", "custom_finance_clearance_status", "custom_exit_interview_status"].includes(
				column.fieldname
			)
		) {
			return data[column.fieldname] === "Completed"
				? badge(__("Completed"), "green")
				: badge(__("Pending"), "orange");
		}

		// Workflow state
		if (column.fieldname === "custom_workflow_state") {
			const colors = {
				Completed: "green",
				Rejected: "red",
				Cancelled: "gray",
				Draft: "gray",
			};
			const color = colors[data.custom_workflow_state] || "orange";
			return badge(__(data.custom_workflow_state), color);
		}

		// Days left: red when overdue, orange when within 7 days
		if (column.fieldname === "days_left" && data.days_left !== null && data.days_left !== undefined) {
			if (data.days_left < 0) return `<span style="color:#e24c4c;font-weight:600">${data.days_left}</span>`;
			if (data.days_left <= 7) return `<span style="color:#e08a00;font-weight:600">${data.days_left}</span>`;
		}

		return value;
	},
};