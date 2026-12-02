// Copyright (c) 2026, Teceze Consultancy Pvt. Ltd. and contributors
// For license information, please see license.txt

frappe.query_reports["Policy and Agreement Tracking"] = {
	filters: [
		{
			fieldname: "status",
			label: __("Employee Status"),
			fieldtype: "Select",
			options: "Active\nInactive",
			default: "Active",
		},
		{
			fieldname: "country",
			label: __("Country"),
			fieldtype: "Link",
			options: "Country",
			default: "India",
		},
		{
			fieldname: "work_location",
			label: __("Work Location"),
			fieldtype: "Link",
			options: "Location",
		},
		{
			fieldname: "employee",
			label: __("Employee"),
			fieldtype: "Link",
			options: "Employee",
		},
		{
			fieldname: "policy",
			label: __("Policy"),
			fieldtype: "Link",
			options: "Policy and agreement",
		},
		{
			fieldname: "viewing_status",
			label: __("Viewing Status"),
			fieldtype: "Select",
			options: "All\nFully Viewed\nPartially Viewed\nNot Viewed",
			default: "All",
		},
	],

	formatter: function (value, row, column, data, default_formatter) {
		// Total row
		if (data && data.employee === "Total") {
			if (column.fieldname === "employee") return `<b>Total</b>`;
			if (value === null || value === undefined || value === "") return "";
			return `<div class="pa-center"><b>${value}</b></div>`;
		}

		// Employee ID: show the ID only, as a link to the employee
		if (column.fieldname === "employee") {
			return `<a href="/desk/employee/${encodeURIComponent(value)}" target="_blank">${frappe.utils.escape_html(value)}</a>`;
		}

		const original = default_formatter(value, row, column, data);

		// Status badge
		if (column.fieldname === "status") {
			if (value === "Fully Viewed") return `<div class="pa-center"><span class="pa-status pa-st-full">Fully Viewed</span></div>`;
			if (value === "Partially Viewed") return `<div class="pa-center"><span class="pa-status pa-st-part">Partially Viewed</span></div>`;
			if (value === "Not Viewed") return `<div class="pa-center"><span class="pa-status pa-st-none">Not Viewed</span></div>`;
			return `<div class="pa-center"><span class="pa-dash">–</span></div>`;
		}

		// Policy columns: tick / cross / dash badges
		if (column.fieldname.startsWith("policy_")) {
			const v = data[column.fieldname];
			if (v === "✓") return `<div class="pa-center"><span class="pa-badge pa-yes">✓</span></div>`;
			if (v === "✗") return `<div class="pa-center"><span class="pa-badge pa-no">✗</span></div>`;
			if (v === "-") return `<div class="pa-center"><span class="pa-dash">–</span></div>`;
		}

		if (column.fieldname === "total_viewed") {
			return `<div class="pa-center"><span class="pa-num pa-green">${value}</span></div>`;
		}

		if (column.fieldname === "total_not_viewed") {
			return `<div class="pa-center"><span class="pa-num pa-red">${value}</span></div>`;
		}

		return original;
	},

	onload: function (report) {
		report.page.set_title("Policy and Agreement Tracking");

		// Scope all styling to this report only
		report.page.wrapper.addClass("pa-report");

		if (document.getElementById("pa-report-style")) {
			document.getElementById("pa-report-style").remove();
		}

		const style = document.createElement("style");
		style.id = "pa-report-style";
		style.innerHTML = `
			/* ---------- Dropdown layering fix ---------- */
			.pa-report .page-head,
			.pa-report .page-form {
				position: relative;
				z-index: 1020 !important;
				overflow: visible !important;
			}
			.pa-report .awesomplete > ul,
			.pa-report .dropdown-menu {
				z-index: 2000 !important;
			}
			.pa-report .datatable {
				position: relative;
				z-index: 0;
				isolation: isolate;
			}

			/* ---------- Filters card ---------- */
			.pa-report .page-form {
				background: #ffffff;
				border: 1px solid #e5e7eb;
				border-radius: 12px;
				padding: 12px 16px;
				margin: 0 0 14px 0;
				box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
			}
			.pa-report .page-form .form-control,
			.pa-report .page-form .input-with-feedback {
				background: #ffffff !important;
				border: 1px solid #d1d5db !important;
				border-radius: 8px !important;
				height: 36px;
				font-size: 13px;
				box-shadow: none !important;
			}
			.pa-report .page-form .form-control:focus,
			.pa-report .page-form .input-with-feedback:focus {
				border-color: #6366f1 !important;
				box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.12) !important;
			}

			/* Hide the "report generated x minutes ago" line */
			.pa-report .report-wrapper .alert,
			.pa-report .form-message,
			.pa-report .chart-wrapper:empty {
				display: none !important;
			}

			/* ---------- Summary cards ---------- */
			.pa-report .report-summary {
				display: flex;
				flex-wrap: wrap;
				gap: 12px;
				padding: 0;
				margin: 0 0 16px 0;
				background: transparent;
				border: none;
				box-shadow: none;
			}
			.pa-report .report-summary .summary-stat {
				flex: 1 1 130px;
				display: flex;
				flex-direction: column-reverse;
				align-items: flex-start;
				text-align: left;
				background: #ffffff;
				border: 1px solid #e5e7eb;
				border-left: 4px solid #6366f1;
				border-radius: 12px;
				padding: 12px 16px;
				margin: 0;
				box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
			}
			.pa-report .report-summary .summary-stat:nth-child(1) { border-left-color: #2563eb; }
			.pa-report .report-summary .summary-stat:nth-child(2) { border-left-color: #16a34a; }
			.pa-report .report-summary .summary-stat:nth-child(3) { border-left-color: #f59e0b; }
			.pa-report .report-summary .summary-stat:nth-child(4) { border-left-color: #dc2626; }
			.pa-report .report-summary .summary-stat:nth-child(5) { border-left-color: #0d9488; }
			.pa-report .report-summary .summary-stat:nth-child(6) { border-left-color: #e11d48; }
			.pa-report .report-summary .summary-stat:nth-child(7) { border-left-color: #7c3aed; }
			.pa-report .report-summary .summary-value {
				font-size: 24px;
				font-weight: 700;
				line-height: 1.2;
			}
			.pa-report .report-summary .summary-label {
				font-size: 10.5px;
				font-weight: 600;
				letter-spacing: 0.06em;
				text-transform: uppercase;
				color: #6b7280;
				margin-top: 2px;
			}

			/* ---------- Table ---------- */
			.pa-report .datatable {
				border: 1px solid #e5e7eb;
				border-radius: 12px;
				overflow: hidden;
			}
			.pa-report .dt-header .dt-cell {
				background: #f3f4f6 !important;
			}
			.pa-report .dt-header .dt-cell__content {
				font-size: 12px;
				font-weight: 600;
				text-transform: uppercase;
				letter-spacing: 0.04em;
				color: #4b5563;
			}
			.pa-report .dt-row:hover .dt-cell {
				background: #f9fafb !important;
			}
			.pa-report .dt-cell {
				border-color: #eef0f3 !important;
			}
			.pa-report .dt-row-filter .dt-cell {
				background: #ffffff !important;
			}
			.pa-report .dt-cell__content a {
				color: #2563eb;
				font-weight: 500;
			}

			/* ---------- Cell badges ---------- */
			.pa-center { text-align: center; width: 100%; }
			.pa-badge {
				display: inline-flex; align-items: center; justify-content: center;
				width: 24px; height: 24px; border-radius: 50%;
				font-size: 13px; font-weight: 700;
			}
			.pa-yes { background: #dcfce7; color: #15803d; }
			.pa-no  { background: #fee2e2; color: #b91c1c; }
			.pa-dash { color: #cbd5e1; font-weight: 600; }
			.pa-num {
				display: inline-block; min-width: 30px; padding: 2px 8px;
				border-radius: 10px; font-weight: 600; font-size: 12px;
			}
			.pa-green { background: #dcfce7; color: #15803d; }
			.pa-red   { background: #fee2e2; color: #b91c1c; }

			/* ---------- Status pills ---------- */
			.pa-status {
				display: inline-block; padding: 3px 12px; border-radius: 999px;
				font-size: 11.5px; font-weight: 600; white-space: nowrap;
			}
			.pa-st-full { background: #dcfce7; color: #15803d; }
			.pa-st-part { background: #fef3c7; color: #b45309; }
			.pa-st-none { background: #fee2e2; color: #b91c1c; }
		`;
		document.head.appendChild(style);
	},
};