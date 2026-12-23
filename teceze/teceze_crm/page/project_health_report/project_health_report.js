frappe.pages["project-health-report"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __("Project Health Report"),
		single_column: true,
	});

	// the dashboard draws its own header, so hide the default Frappe page head
	$(wrapper).addClass("pdb-page");
	//$(wrapper).find(".page-head").hide();

	wrapper.dashboard = new ProjectDashboard(page.main[0]);
};

(function () {
	"use strict";

	const COLORS = ["#3b5bdb", "#7048e8", "#0ca678", "#f08c00", "#e03131", "#1098ad", "#9c36b5", "#2f9e44"];
	const PAGE_SIZE = 10;

	const color_for = (value) => {
		const key = String(value || "");
		let hash = 0;
		for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) | 0;
		return COLORS[Math.abs(hash) % COLORS.length];
	};

	function load_data() {
		return frappe.call({
			method: "teceze.teceze_crm.page.project_health_report.project_health_report.get_project_health_report_data",
		}).then((response) => {
			const data = response.message;
			if (!data || !Array.isArray(data.projects) || !Array.isArray(data.resources)) {
				throw new Error(__("The server returned an invalid Project Health Report response."));
			}

			return {
				projects: data.projects.map((project) => ({ ...project, color: color_for(project.id) })),
				resources: data.resources.map((resource) => ({
					...resource,
					color: color_for(resource.id),
				})),
			};
		});
	}

	/* ------------------------------------------------------------------ */
	/* Helpers                                                             */
	/* ------------------------------------------------------------------ */

	const esc = (v) =>
		String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
	const initials = (name) => name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
	const today = () => frappe.datetime.get_today(); // YYYY-MM-DD
	const fmt_date = (d) =>
		d ? new Date(d + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";
	const fmt_money = (n, currency) => format_currency(Number(n) || 0, currency || undefined);
	const percent = (a, b) => (b ? Math.round((a / b) * 100) : 0);

	const STATUS_CLASS = {
		"On Track": "ontrack",
		"At Risk": "atrisk",
		Delayed: "delayed",
		Done: "done",
		Cancelled: "cancelled",
		"Not Started": "notstarted",
	};
	const PRIORITY_CLASS = { Urgent: "delayed", High: "delayed", Medium: "atrisk", Low: "ontrack" };
	const MILESTONE_CLASS = { done: "done", current: "atrisk", future: "notstarted", delayed: "delayed" };

	const pill = (text, cls, dot = true) => `<span class="pdb-pill is-${cls}">${dot ? "<i></i>" : ""}${esc(text)}</span>`;
	const bar = (value) => {
		const tone = value >= 70 ? "green" : value >= 40 ? "amber" : "red";
		return `<div class="pdb-progress is-${tone}"><i style="width:${value}%"></i></div>`;
	};

	/* ------------------------------------------------------------------ */
	/* Dashboard                                                           */
	/* ------------------------------------------------------------------ */

	window.ProjectDashboard = class ProjectDashboard {
		constructor(mount) {
			this.q = "";
			this.page = 1;
			this.page_count = 1;
			this.data = { projects: [], resources: [] };
			this.$root = $(`<div class="pdb">
				<header class="pdb-top">
					<div>
						<h2>${__("Dashboard")}</h2>
						<div class="pdb-sub">${__("Portfolio overview from existing Project and Task records")}</div>
					</div>
					<div class="pdb-spacer"></div>
					<input type="search" class="pdb-search" placeholder="${__("Search projects...")}" aria-label="${__("Search projects")}">
					<button type="button" class="pdb-btn" data-action="export">⬇ ${__("Export")}</button>
				</header>
				<div class="pdb-content"></div>
				<div class="pdb-drawer-bg" data-action="close"></div>
				<aside class="pdb-drawer" aria-label="${__("Project details")}"></aside>
			</div>`).appendTo($(mount).empty());

			this.bind();
			this.$root.find(".pdb-content").html(`<div class="pdb-loading">${__("Loading project health data...")}</div>`);
			load_data().then((data) => {
				this.data = data;
				this.render();
			}).catch((error) => {
				const message = error && error.message ? error.message : __("An unknown error occurred.");
				this.$root.find(".pdb-content").html(`<div class="pdb-error">${esc(message)}</div>`);
				frappe.msgprint({
					title: __("Unable to load Project Health Report"),
					message: esc(message),
					indicator: "red",
				});
			});
		}

		bind() {
			this.$root.on("input", ".pdb-search", (e) => {
				this.q = e.target.value.trim().toLowerCase();
				this.page = 1;
				this.render_projects();
			});
			this.$root.on("click", "[data-action]", (e) => {
				const { action, id } = e.currentTarget.dataset;
				if (action === "open") this.open_project(id);
				else if (action === "close") this.close_drawer();
				else if (action === "export") this.export_data();
				else if (action === "first") this.set_page(1);
				else if (action === "previous") this.set_page(this.page - 1);
				else if (action === "page") this.set_page(Number(e.currentTarget.dataset.page));
				else if (action === "next") this.set_page(this.page + 1);
				else if (action === "last") this.set_page(this.page_count);
			});
			// cards and rows can also be opened with the keyboard
			this.$root.on("keydown", '[data-action="open"]', (e) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					this.open_project(e.currentTarget.dataset.id);
				}
			});
			$(document).on("keydown.pdb", (e) => {
				if (e.key === "Escape") this.close_drawer();
			});
		}

		resource(id) {
			return this.data.resources.find((r) => r.id === id);
		}

		avatar(id) {
			const r = this.resource(id);
			if (!r) return "";
			return `<span class="pdb-avatar" style="background:${r.color}" title="${esc(r.name)}">${esc(initials(r.name))}</span>`;
		}

		render() {
			this.$root.find(".pdb-content").html(`
				${this.stats_html()}
				<section class="pdb-panel">
					<div class="pdb-panel-head">
						<h3>${__("Projects")}</h3><div class="pdb-spacer"></div>
					</div>
					<div class="pdb-grid"></div>
					<div class="pdb-pagination" aria-label="${__("Project pagination")}">
						<div class="pdb-page-summary" aria-live="polite"></div>
						<div class="pdb-page-controls"></div>
					</div>
				</section>
				${this.milestones_html()}
			`);
			this.render_projects();
		}

		stats_html() {
			const ps = this.data.projects;
			const tasks = ps.flatMap((p) => p.tasks);
			const done = tasks.filter((t) => t.status === "Completed" || t.progress >= 100).length;
			const money_totals = new Map();
			ps.forEach((project) => {
				const currency = project.currency || frappe.defaults.get_default("currency") || "";
				const totals = money_totals.get(currency) || { budget: 0, spent: 0 };
				totals.budget += Number(project.budget) || 0;
				totals.spent += Number(project.spent) || 0;
				money_totals.set(currency, totals);
			});
			const grouped_money = [...money_totals.entries()].sort(([a], [b]) => a.localeCompare(b));
			const spent_value = grouped_money.length
				? grouped_money.map(([currency, totals]) => fmt_money(totals.spent, currency)).join(" · ")
				: fmt_money(0);
			const spent_note = grouped_money.length
				? grouped_money
						.map(([currency, totals]) => `${esc(currency)}: ${percent(totals.spent, totals.budget)}% of ${fmt_money(totals.budget, currency)}`)
						.join(" · ")
				: __("No project budget data");
			const active_projects = ps.filter(
				(project) =>
					project.status !== "Done" &&
					project.status !== "Cancelled" &&
					project.is_active !== "No" &&
					project.is_active !== 0 &&
					project.is_active !== false
			).length;
			const stat = (tone, label, value, note, note_class = "") => `
				<div class="pdb-stat is-${tone}">
					<div class="pdb-stat-label">${label}</div>
					<div class="pdb-stat-value">${value}</div>
					<div class="pdb-stat-note ${note_class}">${note}</div>
				</div>`;

			return `<div class="pdb-stats">
				${stat("brand", __("Active Projects"), active_projects, `▲ ${ps.length} total in portfolio`, "is-up")}
				${stat("green", __("Tasks Completed"), `${done}/${tasks.length}`, `▲ ${percent(done, tasks.length)}% overall completion`, "is-up")}
				${stat("amber", __("At Risk / Delayed"), ps.filter((p) => p.status === "At Risk" || p.status === "Delayed").length, __("Needs attention this week"))}
				${stat("red", __("Budget Consumed"), spent_value, spent_note, "is-down")}
			</div>`;
		}

		// only the card grid is redrawn while searching
		render_projects() {
			const list = this.data.projects.filter((p) => !this.q || `${p.name} ${p.code} ${p.client}`.toLowerCase().includes(this.q));
			this.page_count = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
			this.page = Math.min(this.page, this.page_count);
			const start = (this.page - 1) * PAGE_SIZE;
			const visible_projects = list.slice(start, start + PAGE_SIZE);
			const cards = visible_projects.map(
				(p) => `<article class="pdb-card" data-action="open" data-id="${esc(p.id)}" role="button" tabindex="0">
					<span class="pdb-accent" style="background:${p.color}"></span>
					<div class="pdb-card-top">
						<div><h4>${esc(p.name)}</h4><div class="pdb-code">${esc(p.code)} · ${esc(p.client)}</div></div>
						${pill(p.status, STATUS_CLASS[p.status] || "notstarted")}
					</div>
					<p class="pdb-desc">${esc(p.desc || __("No description available."))}</p>
					<div class="pdb-card-progress"><span>${__("Progress")}</span><b>${p.progress}%</b></div>
					${bar(p.progress)}
					<div class="pdb-card-foot">
						<span>${fmt_date(p.start)} → ${fmt_date(p.end)}</span>
						<span class="pdb-avatars">${p.members.slice(0, 4).map((m) => this.avatar(m)).join("")}</span>
					</div>
				</article>`
			);
			this.$root.find(".pdb-grid").html(cards.join("") || `<div class="pdb-empty">${__("No projects match your search.")}</div>`);
			this.render_pagination(list.length, start, start + visible_projects.length);
		}

		render_pagination(total, start, end) {
			const first_page = Math.max(1, Math.min(this.page - 2, this.page_count - 4));
			const last_page = Math.min(this.page_count, first_page + 4);
			const pages = [];

			if (first_page > 1) pages.push(`<span class="pdb-page-ellipsis" aria-hidden="true">…</span>`);
			for (let page = first_page; page <= last_page; page++) {
				pages.push(`<button type="button" class="pdb-page-btn${page === this.page ? " is-current" : ""}" data-action="page" data-page="${page}" aria-label="${__("Page")} ${page}" ${page === this.page ? 'aria-current="page"' : ""}>${page}</button>`);
			}
			if (last_page < this.page_count) pages.push(`<span class="pdb-page-ellipsis" aria-hidden="true">…</span>`);

			this.$root.find(".pdb-page-summary").text(
				total
					? __("Showing {0}-{1} of {2} projects", [start + 1, end, total])
					: __("Showing 0 of 0 projects")
			);
			this.$root.find(".pdb-page-controls").html(`
				<button type="button" class="pdb-page-btn" data-action="first" ${this.page === 1 ? "disabled" : ""}>${__("First")}</button>
				<button type="button" class="pdb-page-btn" data-action="previous" ${this.page === 1 ? "disabled" : ""}>${__("Previous")}</button>
				${pages.join("")}
				<button type="button" class="pdb-page-btn" data-action="next" ${this.page === this.page_count ? "disabled" : ""}>${__("Next")}</button>
				<button type="button" class="pdb-page-btn" data-action="last" ${this.page === this.page_count ? "disabled" : ""}>${__("Last")}</button>
			`);
		}

		set_page(page) {
			const next_page = Math.max(1, Math.min(page, this.page_count));
			if (next_page === this.page) return;
			this.page = next_page;
			this.render_projects();
			this.$root.find(".pdb-grid").get(0)?.scrollIntoView({ behavior: "smooth", block: "start" });
		}

		milestones_html() {
			const rows = this.data.projects
				.flatMap((p) => p.milestones.map((m) => ({ ...m, project: p })))
				.filter((m) => m.date && m.date >= today())
				.sort((a, b) => a.date.localeCompare(b.date))
				.slice(0, 6)
				.map(
					(m) => `<tr data-action="open" data-id="${esc(m.project.id)}" role="button" tabindex="0">
						<td><b>${esc(m.name)}</b></td>
						<td>${esc(m.project.code)}</td>
						<td>${esc(m.project.name)}</td>
						<td>${fmt_date(m.date)}</td>
						<td>${pill(m.status, MILESTONE_CLASS[m.status])}</td>
					</tr>`
				)
				.join("");

			return `<section class="pdb-panel">
				<div class="pdb-panel-head">
					<h3>${__("Upcoming Milestones")}</h3><div class="pdb-spacer"></div>
					<span class="pdb-sub">${__("Next 6 across portfolio")}</span>
				</div>
				<div class="pdb-tablewrap">
					<table class="pdb-table">
						<thead><tr><th>${__("Milestone")}</th><th>${__("Project")}</th><th>${__("Project Name")}</th><th>${__("Due")}</th><th>${__("Status")}</th></tr></thead>
						<tbody>${rows || `<tr><td colspan="5" class="pdb-empty">${__("No upcoming milestones.")}</td></tr>`}</tbody>
					</table>
				</div>
			</section>`;
		}

		/* ---------- project drawer ---------- */

		open_project(id) {
			const p = this.data.projects.find((x) => x.id === id);
			if (!p) return;
			const lead = this.resource(p.lead);
			const done = p.tasks.filter((t) => t.status === "Completed" || t.progress >= 100).length;
			const overdue = p.tasks.filter(
				(t) =>
					t.progress < 100 &&
					t.status !== "Completed" &&
					(t.status === "Overdue" || (t.end && t.end < today()))
			).length;
			const days = p.start && p.end ? Math.round((new Date(p.end) - new Date(p.start)) / 86400000) + 1 : null;
			const kv = (label, value) => `<div class="pdb-kv"><span>${label}</span><b>${value}</b></div>`;

			this.$root.find(".pdb-drawer").html(`
				<div class="pdb-drawer-head">
					<div><h3>${esc(p.name)}</h3><div class="pdb-sub">${esc(p.code)} · ${esc(p.client)}</div></div>
					<button type="button" class="pdb-btn is-sm" data-action="close" aria-label="${__("Close")}">✕</button>
				</div>
				<div class="pdb-drawer-body">
					<div class="pdb-pills">
						${pill(p.status, STATUS_CLASS[p.status] || "notstarted")}
						${p.priority ? pill(p.priority, PRIORITY_CLASS[p.priority] || "notstarted", false) : ""}
						${pill(`${p.progress}% complete`, "notstarted", false)}
					</div>
					<p class="pdb-sub">${esc(p.desc || __("No description available."))}</p>
					<h4>${__("Overview")}</h4>
					${kv(__("Project Lead"), esc(lead ? lead.name : __("Not specified")))}
					${kv(__("Start Date"), fmt_date(p.start))}
					${kv(__("End Date"), fmt_date(p.end))}
					${kv(__("Duration"), days ? `${days} days` : "—")}
					${kv(__("Budget"), `${fmt_money(p.budget, p.currency)} (${percent(p.spent, p.budget)}% used)`)}
					${kv(__("Tasks"), `${done}/${p.tasks.length} done · ${overdue} overdue`)}
					<h4>${__("Team")} (${p.members.length})</h4>
					<div class="pdb-team">${p.members.map((m) => `<span>${this.avatar(m)} ${esc((this.resource(m) || {}).name || m)}</span>`).join("")}</div>
					<h4>${__("Milestones")} (${p.milestones.length})</h4>
					${p.milestones.map((m) => kv(esc(m.name), `${fmt_date(m.date)} ${pill(m.status, MILESTONE_CLASS[m.status], false)}`)).join("") || `<div class="pdb-sub">${__("No milestones yet.")}</div>`}
					<h4>${__("Task Breakdown")}</h4>
					${p.tasks.map((t) => kv(esc(t.name), `${esc(t.owner_name || ((this.resource(t.owner) || {}).name) || __("Unassigned"))} · ${t.progress}%`)).join("") || `<div class="pdb-sub">${__("No tasks yet.")}</div>`}
				</div>`);
			this.$root.addClass("has-drawer");
		}

		close_drawer() {
			this.$root.removeClass("has-drawer");
		}

		/* ---------- header actions ---------- */
		export_data() {
			const blob = new Blob([JSON.stringify(this.data, null, 2)], { type: "application/json" });
			const a = document.createElement("a");
			a.href = URL.createObjectURL(blob);
			a.download = "project-health-report.json";
			a.click();
			URL.revokeObjectURL(a.href);
		}
	};
})();