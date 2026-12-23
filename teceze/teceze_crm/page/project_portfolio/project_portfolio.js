frappe.pages["project-portfolio"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __("Project Portfolio"),
		single_column: true,
	});

	// the page draws its own header, so hide the default Frappe page head
	$(wrapper).addClass("ppf-page");
	//$(wrapper).find(".page-head").hide();

	wrapper.portfolio = new ProjectPortfolio(page.main[0]);
};

(function () {
	"use strict";

	const PAGE_SIZE = 10;

	function load_data() {
		return frappe.call({
			method: "frappe.client.get_list",
			args: {
				doctype: "Project",
				fields: [
					"name",
					"project_name",
					"notes",
					"priority",
					"status",
					"percent_complete",
					"expected_start_date",
					"expected_end_date",
					"estimated_costing",
					"total_costing_amount",
				],
				order_by: "modified desc",
				limit_page_length: 500,
			},
		}).then((r) =>
			r.message.map((project) => ({
				id: project.name,
				code: project.name,
				name: project.project_name,
				desc: project.notes || "",
				priority: project.priority,
				status: project.status,
				progress: Number(project.percent_complete) || 0,
				spi: null,
				tasks_done: null,
				tasks_total: null,
				start: project.expected_start_date,
				end: project.expected_end_date,
				budget: project.estimated_costing || 0,
				spent: project.total_costing_amount || 0,
			}))
		);
	}

	/* ------------------------------------------------------------------ */
	/* Helpers                                                             */
	/* ------------------------------------------------------------------ */

	const esc = (v) =>
		String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
	const fmt_date = (s) =>
		s ? new Date(s + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—";
	const fmt_money = (n) => "$" + (n / 1000).toFixed(0) + "k";

	const STATUS_CLASS = {
		"On Track": "ontrack",
		"At Risk": "atrisk",
		Delayed: "delayed",
		Done: "done",
		"Not Started": "notstarted",
		Open: "notstarted",
		Completed: "done",
		Cancelled: "delayed",
	};
	const PRIORITY_CLASS = { High: "delayed", Medium: "atrisk", Low: "ontrack" };

	// SPI: 1.0 = on schedule. 0.95 to 1.05 healthy, 0.8 to 0.95 at risk, lower is critical
	const spi_tone = (v) => (v >= 0.95 && v <= 1.05 ? "green" : v >= 0.8 ? "amber" : "red");
	const HEALTH_LABEL = { green: "Healthy", amber: "At Risk", red: "Critical" };

	const pill = (text, cls) => `<span class="ppf-pill is-${cls}"><i></i>${esc(text)}</span>`;
	const pill_plain = (text, cls) => `<span class="ppf-pill is-${cls}">${esc(text)}</span>`;

	/* ------------------------------------------------------------------ */
	/* Portfolio page                                                      */
	/* ------------------------------------------------------------------ */

	window.ProjectPortfolio = class ProjectPortfolio {
		constructor(mount) {
			this.q = "";
			this.projects = [];
			this.page = 1;
			this.page_count = 1;
			this.$root = $(`<div class="ppf">
				<header class="ppf-top">
					<div>
						<h2>${__("Projects")}</h2>
						<div class="ppf-sub">${__("All projects in the portfolio")}</div>
					</div>
					<div class="ppf-spacer"></div>
					<input type="search" class="ppf-search" placeholder="${__("Search projects...")}" aria-label="${__("Search projects")}">
					<button type="button" class="ppf-btn" data-action="export">⬇ ${__("Export")}</button>
					<button type="button" class="ppf-btn is-primary" data-action="new">+ ${__("New Project")}</button>
				</header>
				<div class="ppf-content">
					<section class="ppf-panel">
						<div class="ppf-tablewrap">
							<table class="ppf-table">
								<thead><tr>
									<th>${__("Code")}</th><th>${__("Project")}</th><th>${__("Priority")}</th><th>${__("Status")}</th>
									<th>${__("Progress")}</th><th>SPI</th><th>${__("Health")}</th><th>${__("Schedule")}</th><th>${__("Budget")}</th><th></th>
								</tr></thead>
								<tbody></tbody>
							</table>
						</div>
						<div class="ppf-pagination" aria-label="${__("Project pagination")}">
							<div class="ppf-page-summary" aria-live="polite"></div>
							<div class="ppf-page-controls"></div>
						</div>
					</section>
				</div>
			</div>`).appendTo($(mount).empty());

			this.bind();
			this.refresh_projects();
		}

		refresh_projects() {
			return load_data().then((rows) => {
				this.projects = rows;
				this.page = 1;
				this.render();
			});
		}

		bind() {
			this.$root.on("input", ".ppf-search", (e) => {
				this.q = e.target.value.trim().toLowerCase();
				this.page = 1;
				this.render();
			});
			this.$root.on("click", "[data-action]", (e) => {
				e.stopPropagation();
				const { action, id } = e.currentTarget.dataset;
				if (action === "new") this.new_project();
				else if (action === "export") this.export_data();
				else if (action === "schedule") this.open_schedule(id);
				else if (action === "first") this.set_page(1);
				else if (action === "previous") this.set_page(this.page - 1);
				else if (action === "page") this.set_page(Number(e.currentTarget.dataset.page));
				else if (action === "next") this.set_page(this.page + 1);
				else if (action === "last") this.set_page(this.page_count);
			});
			// clicking anywhere else on a row opens its schedule
			this.$root.on("click", "tr[data-id]", (e) => this.open_schedule(e.currentTarget.dataset.id));
			this.$root.on("keydown", "tr[data-id]", (e) => {
				if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
					e.preventDefault();
					this.open_schedule(e.currentTarget.dataset.id);
				}
			});
		}

		render() {
			const list = this.projects.filter((p) => !this.q || `${p.name} ${p.code || ""}`.toLowerCase().includes(this.q));
			this.page_count = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
			this.page = Math.min(this.page, this.page_count);
			const start = (this.page - 1) * PAGE_SIZE;
			const visible_projects = list.slice(start, start + PAGE_SIZE);
			const rows = visible_projects.map((p) => {
				const tone = p.spi == null ? null : spi_tone(p.spi);
				const bar_tone = p.progress >= 70 ? "green" : p.progress >= 40 ? "amber" : "red";
				return `<tr data-id="${esc(p.id)}" tabindex="0">
					<td><span class="ppf-code">${esc(p.code || "—")}</span></td>
					<td><div class="ppf-name">${esc(p.name)}</div><div class="ppf-desc">${esc(p.desc)}</div></td>
					<td>${pill_plain(p.priority || "—", PRIORITY_CLASS[p.priority] || "notstarted")}</td>
					<td>${pill(p.status, STATUS_CLASS[p.status] || "notstarted")}</td>
					<td class="ppf-progress-cell">
						<div class="ppf-progress is-${bar_tone}"><i style="width:${p.progress}%"></i></div>
						<div class="ppf-pct">${p.progress}%${p.tasks_done == null || p.tasks_total == null ? "" : ` · ${p.tasks_done}/${p.tasks_total} ${__("tasks")}`}</div>
					</td>
					<td><b class="ppf-spi${tone ? ` is-${tone}` : ""}">${p.spi == null ? "—" : esc(p.spi)}</b></td>
					<td class="ppf-nowrap">${tone ? `<span class="ppf-traffic is-${tone}"></span> ${HEALTH_LABEL[tone]}` : "—"}</td>
					<td class="ppf-nowrap">${fmt_date(p.start)} → ${fmt_date(p.end)}</td>
					<td class="ppf-nowrap"><span class="ppf-spent">${fmt_money(p.spent)}</span><span class="ppf-budget-separator"> / </span><span class="ppf-budget">${fmt_money(p.budget)}</span></td>
					<td class="ppf-nowrap">
						<button type="button" class="ppf-btn is-sm" data-action="schedule" data-id="${esc(p.id)}">${__("Schedule")}</button>
					</td>
				</tr>`;
			});
			this.$root.find("tbody").html(rows.join("") || `<tr><td colspan="10" class="ppf-empty">${__("No projects match your search.")}</td></tr>`);
			this.render_pagination(list.length, start, start + visible_projects.length);
		}

		render_pagination(total, start, end) {
			const first_page = Math.max(1, Math.min(this.page - 2, this.page_count - 4));
			const last_page = Math.min(this.page_count, first_page + 4);
			const pages = [];

			if (first_page > 1) pages.push(`<span class="ppf-page-ellipsis" aria-hidden="true">…</span>`);
			for (let page = first_page; page <= last_page; page++) {
				pages.push(`<button type="button" class="ppf-page-btn${page === this.page ? " is-current" : ""}" data-action="page" data-page="${page}" aria-label="${__("Page")} ${page}" ${page === this.page ? 'aria-current="page"' : ""}>${page}</button>`);
			}
			if (last_page < this.page_count) pages.push(`<span class="ppf-page-ellipsis" aria-hidden="true">…</span>`);

			this.$root.find(".ppf-page-summary").text(
				total
					? __("Showing {0}-{1} of {2} projects", [start + 1, end, total])
					: __("Showing 0 of 0 projects")
			);
			this.$root.find(".ppf-page-controls").html(`
				<button type="button" class="ppf-page-btn" data-action="first" ${this.page === 1 ? "disabled" : ""}>${__("First")}</button>
				<button type="button" class="ppf-page-btn" data-action="previous" ${this.page === 1 ? "disabled" : ""}>${__("Previous")}</button>
				${pages.join("")}
				<button type="button" class="ppf-page-btn" data-action="next" ${this.page === this.page_count ? "disabled" : ""}>${__("Next")}</button>
				<button type="button" class="ppf-page-btn" data-action="last" ${this.page === this.page_count ? "disabled" : ""}>${__("Last")}</button>
			`);
		}

		set_page(page) {
			if (page === this.page) return;
			this.page = page;
			this.render();
			this.$root.find(".ppf-tablewrap").get(0)?.scrollIntoView({ behavior: "smooth", block: "start" });
		}

		open_schedule(id) {
			frappe.route_options = { project: id };
			frappe.set_route("project-schedule-view");
		}

		new_project() {
			const dialog = new frappe.ui.Dialog({
				title: __("New Project"),
				fields: [
					{ fieldname: "name", fieldtype: "Data", label: __("Project Name"), reqd: 1 },
					{ fieldname: "priority", fieldtype: "Select", label: __("Priority"), options: "High\nMedium\nLow" },
					{ fieldname: "desc", fieldtype: "Small Text", label: __("Description") },
					{ fieldtype: "Column Break" },
					{ fieldname: "start", fieldtype: "Date", label: __("Start Date"), reqd: 1 },
					{ fieldname: "end", fieldtype: "Date", label: __("End Date"), reqd: 1 },
					{ fieldname: "budget", fieldtype: "Int", label: __("Budget ($)") },
					{
						fieldname: "lead",
						fieldtype: "Link",
						label: __("Project Lead"),
						options: "User",
						get_query: () => ({
							filters: {
								enabled: 1,
							},
						}),
					},
					{ fieldname: "company", fieldtype: "Link", label: __("Company"), options: "Company", reqd: 1 },
				],
				primary_action_label: __("Create Project"),
				primary_action: (v) => {
					if (v.end <= v.start) {
						frappe.msgprint(__("End date must be after start date"));
						return;
					}
					frappe.call({
						method: "frappe.client.insert",
						args: {
							doc: {
								doctype: "Project",
								project_name: v.name,
								company: v.company,
								naming_series: "PROJ-.####",
								status: "Open",
								priority: v.priority,
								notes: v.desc || "",
								expected_start_date: v.start,
								expected_end_date: v.end,
								estimated_costing: v.budget || 0,
							},
						},
					}).then((r) => {
						if (!r.message) {
							frappe.msgprint(__("Project creation did not return a Project record."));
							return;
						}

						dialog.hide();
						frappe.show_alert({ message: __("Project created"), indicator: "green" });
						this.refresh_projects();
					});
				},
			});
			dialog.show();
		}

		export_data() {
			const blob = new Blob([JSON.stringify(this.projects, null, 2)], { type: "application/json" });
			const a = document.createElement("a");
			a.href = URL.createObjectURL(blob);
			a.download = "project-portfolio.json";
			a.click();
			URL.revokeObjectURL(a.href);
		}
	};
})();