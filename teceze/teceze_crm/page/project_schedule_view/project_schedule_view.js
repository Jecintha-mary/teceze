frappe.pages["project-schedule-view"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __("Project Schedule"),
		single_column: true,
	});

	// the page draws its own header, so hide the default Frappe page head
	// (comment the next line out if you want to keep the default title bar)
	$(wrapper).addClass("pst-page");
	//$(wrapper).find(".page-head").hide();

	wrapper.schedule = new ProjectScheduleTasks(page.main[0]);
};

frappe.pages["project-schedule-view"].on_page_show = function (wrapper) {
	const schedule = wrapper.schedule;
	if (!schedule) return;

	const project = frappe.route_options && frappe.route_options.project;
	if (project) {
		frappe.route_options = null;
		schedule.select_project(project);
	} else if (schedule.loaded) {
		schedule.refresh_data(schedule.pid);
	}
};

(function () {
	"use strict";

	/* ------------------------------------------------------------------ */
	/* Settings                                                            */
	/* ------------------------------------------------------------------ */

	const GANTT_ROUTE = "query-report";
	const GANTT_REPORT = "Project Gantt Report";

	const RES_COLORS = ["#3b5bdb", "#7048e8", "#0ca678", "#e8590c", "#e03131", "#9c36b5", "#1098ad", "#2f9e44"];
	const DAY = 864e5;

	/* ------------------------------------------------------------------ */
	/* Database loading                                                    */
	/* ------------------------------------------------------------------ */

	function load_data(project) {
		return frappe.call({
			method: "teceze.teceze.overrides.project_schedule_view.get_project_schedule_data",
			args: { project: project || null },
		}).then((r) => {
			const data = r.message || {};
			const projects = data.projects || [];
			const db = {};

			projects.forEach((project) => {
				db[project.id] = {
					name: project.name,
					phases: [],
					phase_ids: {},
					selectable_phases: [],
					disabled_phases: [],
					tasks: [],
				};
			});

			const selected = data.project?.id || null;
			if (selected && db[selected]) {
				db[selected].phases = data.phases || [];
				db[selected].phase_ids = data.phase_ids || {};
				db[selected].selectable_phases = data.selectable_phases || data.phases || [];
				db[selected].disabled_phases = data.disabled_phases || [];
				db[selected].tasks = data.tasks || [];
			}

			return { db, default_pid: selected };
		});
	}

	/* ------------------------------------------------------------------ */
	/* Helpers                                                             */
	/* ------------------------------------------------------------------ */

	const esc = (v) =>
		String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
	const ms_of = (s) => s ? new Date(s + "T00:00:00Z").getTime() : 0;
	const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
	const fmt_date = (s) =>
		s ? new Date(s + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—";
	const add_days = (s, n) => iso(ms_of(s) + n * DAY);
	function work_days(a, b) {
		if (!a || !b) return 0;
		let n = 0;
		for (let t = ms_of(a); t <= ms_of(b); t += DAY) {
			const w = new Date(t).getUTCDay();
			if (w && w < 6) n++;
		}
		return n;
	}
	const initials = (n) => n.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
	const owner_color = (name) =>
		RES_COLORS[[...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % RES_COLORS.length];

	const STATUS_LABEL = { done: "Completed", prog: "In Progress", over: "Overdue", not: "Not Started" };
	const STATUS_CLASS = { done: "done", prog: "prog", over: "over", not: "not" };
	const FILTERS = [["all", "All"], ["not", "Not Started"], ["prog", "In Progress"], ["over", "Overdue"], ["done", "Completed"]];

	/* ------------------------------------------------------------------ */
	/* Project Schedule (task list)                                        */
	/* ------------------------------------------------------------------ */

	window.ProjectScheduleTasks = class ProjectScheduleTasks {
		constructor(mount) {
			this.today = frappe.datetime.get_today();
			this.db = {};
			this.pid = null;
			this.filter = "all";
			this.owner = "";
			this.q = "";
			this.collapsed = {};
			this.edit_id = null;
			this.kind = "task";
			this.owner_control = null;
			this.loaded = false;

			this.$root = $(`<div class="pst">
				<header class="pst-top">
					<div><h2>${__("Project Schedule")}</h2><div class="pst-sub">${__("Plan tasks, owners and dates")}</div></div>
					<div class="pst-projsel" aria-label="${__("Project")}"></div>
					<div class="pst-spacer"></div>
					<input type="search" class="pst-inp pst-search" placeholder="${__("Search tasks...")}" aria-label="${__("Search tasks")}">
					<button type="button" class="pst-btn" data-action="gantt">📊 ${__("View Gantt Report")}</button>
					<button type="button" class="pst-btn" data-action="export">⬇ ${__("Export")}</button>
					<button type="button" class="pst-btn is-primary" data-action="add">+ ${__("Add Task")}</button>
				</header>
				<div class="pst-wrap">
					<div class="pst-kpis"></div>
					<section class="pst-panel">
						<div class="pst-filters">
							<div class="pst-chips"></div><div class="pst-spacer"></div>
							<select class="pst-sel pst-own" aria-label="${__("Owner")}"></select>
							<button type="button" class="pst-btn is-sm" data-action="collapse">${__("Collapse all")}</button>
						</div>
						<div class="pst-tablewrap">
							<table class="pst-table"><thead><tr>
								<th>WBS</th><th>${__("Task")}</th><th>${__("Owner")}</th><th>${__("Start")}</th><th>${__("Finish")}</th><th>${__("Duration")}</th>
								<th>${__("Predecessors")}</th><th>${__("Progress")}</th><th>${__("Status")}</th><th>${__("Timeline")}</th><th></th>
							</tr></thead><tbody></tbody></table>
						</div>
						<div class="pst-foot"></div>
					</section>
				</div>
				<div class="pst-overlay"></div>
				<aside class="pst-drawer" aria-hidden="true">
					<div class="pst-dhead"><h3 class="pst-dtitle"></h3><div class="pst-spacer"></div><button type="button" class="pst-x" data-action="close" aria-label="${__("Close")}">×</button></div>
					<div class="pst-dbody"></div>
					<div class="pst-dfoot"></div>
				</aside>
			</div>`).appendTo($(mount).empty());

			this.bind();
			this.project_control = frappe.ui.form.make_control({
				parent: this.$root.find(".pst-projsel").get(0),
				df: {
					fieldname: "project",
					fieldtype: "Link",
					options: "Project",
					placeholder: __("Search projects..."),
					input_class: "pst-sel",
					onchange: () => {
						const project = this.project_control.get_value();
						if (project && project !== this.pid) this.select_project(project);
					},
				},
				render_input: true,
				only_input: true,
			});
			const wanted = frappe.route_options && frappe.route_options.project;
			frappe.route_options = null;
			load_data(wanted).then(({ db, default_pid }) => {
				this.db = db;
				this.pid = default_pid;
				this.loaded = true;
				this.populate_projects();
				this.render();
			});
		}

		get proj() { return this.db[this.pid]; }
		get tasks() { return this.proj ? this.proj.tasks : []; }

		populate_projects() {
			this.project_control.set_value(this.pid);
		}

		refresh_data(project) {
			return load_data(project).then(({ db, default_pid }) => {
				this.db = db;
				this.pid = default_pid;
				this.loaded = true;
				this.populate_projects();
				this.render();
			});
		}

		select_project(project) {
			this.owner = "";
			this.filter = "all";
			this.q = "";
			this.$root.find(".pst-search").val("");
			return this.refresh_data(project);
		}

		status(t) {
			if (t.status === "Completed") return "done";
			if (t.status === "Overdue") return "over";
			if (t.status === "Working" || t.status === "Pending Review") return "prog";
			return "not";
		}

		// tasks in phase order, then by date; also assigns the WBS numbers
		ordered() {
			const out = [];
			this.proj.phases.forEach((p, pi) => {
				const ts = this.tasks.filter((t) => t.phase === p).sort((a, b) => ms_of(a.start) - ms_of(b.start) || ms_of(a.finish) - ms_of(b.finish));
				ts.forEach((t, i) => { t.wbs = pi + 1 + "." + (i + 1); });
				out.push(...ts);
			});
			return out;
		}

		weighted_pct(list) {
			const real = list.filter((t) => !t.ms);
			const total = real.reduce((a, t) => a + work_days(t.start, t.finish), 0) || 1;
			return Math.round(real.reduce((a, t) => a + t.pct * work_days(t.start, t.finish), 0) / total);
		}

		bind() {
			const $r = this.$root;
			$r.on("change", ".pst-own", (e) => { this.owner = e.target.value; this.render(); });
			$r.on("input", ".pst-search", (e) => { this.q = e.target.value.trim().toLowerCase(); this.render(); });
			$r.on("click", "[data-filter]", (e) => { this.filter = e.currentTarget.dataset.filter; this.render(); });
			$r.on("click", "tr.pst-phase", (e) => { const p = e.currentTarget.dataset.phase; this.collapsed[p] = !this.collapsed[p]; this.render(); });
			$r.on("click", "tr.pst-task", (e) => this.open_drawer(e.currentTarget.dataset.id));
			$r.on("click", "[data-action]", (e) => {
				e.stopPropagation();
				const a = e.currentTarget.dataset.action;
				if (a === "add") this.open_drawer();
				else if (a === "edit") this.open_drawer(e.currentTarget.dataset.id);
				else if (a === "close") this.close_drawer();
				else if (a === "save") this.save();
				else if (a === "delete") this.delete_task();
				else if (a === "export") this.export_data();
				else if (a === "gantt") this.open_gantt();
				else if (a === "collapse") this.toggle_all();
				else if (a === "newphase") this.new_phase();
			});
			$r.on("click", ".pst-overlay", () => this.close_drawer());
			$r.on("input change", ".pst-dbody input, .pst-dbody select", () => this.sync_form());
			$(document).on("keydown.pst", (e) => { if (e.key === "Escape" && this.$root.find(".pst-drawer").hasClass("is-open")) this.close_drawer(); });
		}

		render() {
			if (!this.proj) return;
			const all = this.ordered();
			const wbs_of = (id) => (all.find((t) => t.id === id) || {}).wbs || "?";
			const cnt = { all: all.length, not: 0, prog: 0, over: 0, done: 0 };
			all.forEach((t) => cnt[this.status(t)]++);
			const overall = this.weighted_pct(all);
			const scheduled = all.filter((t) => t.start && t.finish);
			const s = scheduled.length ? Math.min(...scheduled.map((t) => ms_of(t.start))) : 0;
			const e = scheduled.length ? Math.max(...scheduled.map((t) => ms_of(t.finish))) : 0;
			const span = e - s || 1;

			this.$root.find(".pst-kpis").html(`
				<div class="pst-kpi" style="--c:#3b5bdb"><div class="pst-kl">${__("Total tasks")}</div><div class="pst-kv">${cnt.all}</div><div class="pst-kd">${all.filter((t) => t.ms).length} ${__("milestones")}</div></div>
				<div class="pst-kpi" style="--c:#2f9e44"><div class="pst-kl">${__("Completed")}</div><div class="pst-kv">${cnt.done}</div><div class="pst-kd">${__("of")} ${cnt.all} ${__("tasks")}</div></div>
				<div class="pst-kpi" style="--c:#3b5bdb"><div class="pst-kl">${__("In progress")}</div><div class="pst-kv">${cnt.prog}</div><div class="pst-kd">${__("currently active")}</div></div>
				<div class="pst-kpi" style="--c:#e03131"><div class="pst-kl">${__("Overdue")}</div><div class="pst-kv ${cnt.over ? "is-red" : ""}">${cnt.over}</div><div class="pst-kd">${__("past finish date, not done")}</div></div>
				<div class="pst-kpi" style="--c:#f08c00"><div class="pst-kl">${__("Overall progress")}</div><div class="pst-kv">${overall}%</div><div class="pst-bar"><i style="width:${overall}%"></i></div></div>`);

			this.$root.find(".pst-chips").html(FILTERS.map(([k, l]) => `<button type="button" class="pst-chip ${this.filter === k ? "is-on" : ""}" data-filter="${k}">${__(l)}<b>${cnt[k]}</b></button>`).join(""));
			const owners = [...new Set(all.map((t) => t.owner_name || t.owner).filter(Boolean))];
			this.$root.find(".pst-own").html(`<option value="">${__("All owners")}</option>` + owners.map((o) => `<option ${o === this.owner ? "selected" : ""}>${esc(o)}</option>`).join(""));

			const vis = all.filter((t) => (this.filter === "all" || this.status(t) === this.filter) && (!this.owner || (t.owner_name || t.owner) === this.owner) &&
				(!this.q || (t.name + " " + (t.owner_name || t.owner || "")).toLowerCase().includes(this.q)));

			let html = "";
			this.proj.phases.forEach((p, pi) => {
				const inphase = all.filter((t) => t.phase === p);
				const shown = vis.filter((t) => t.phase === p);
				if (!shown.length) return;
				const closed = this.collapsed[p];
				const scheduled_phase = inphase.filter((t) => t.start && t.finish);
				const first = scheduled_phase.length ? scheduled_phase.reduce((a, t) => (t.start < a ? t.start : a), "9999-12-31") : null;
				const last = scheduled_phase.length ? scheduled_phase.reduce((a, t) => (t.finish > a ? t.finish : a), "0000-01-01") : null;
				html += `<tr class="pst-phase" data-phase="${esc(p)}"><td colspan="11"><span class="pst-tg">${closed ? "▶" : "▼"}</span>${pi + 1}. ${esc(p)}
					<span class="pst-pm">${shown.length} ${shown.length > 1 ? __("tasks") : __("task")} · ${this.weighted_pct(inphase)}% ${__("complete")} · ${first ? fmt_date(first) + " → " + fmt_date(last) : "—"}</span></td></tr>`;
				if (closed) return;
				shown.forEach((t) => {
					const st = this.status(t);
					const has_dates = Boolean(t.start && t.finish);
					const left = has_dates ? ((ms_of(t.start) - s) / span) * 100 : 0;
					const width = has_dates ? Math.max(((ms_of(t.finish) - ms_of(t.start)) / span) * 100, 2) : 0;
					const tl = has_dates ? ((ms_of(this.today) - s) / span) * 100 : -1;
					html += `<tr class="pst-task" data-id="${esc(t.id)}">
						<td class="pst-wbs">${t.wbs}</td>
						<td class="pst-tn">${t.ms ? '<span class="pst-ms">◆</span>' : ""}${esc(t.name)}</td>
						<td class="pst-nw">${t.owner ? `<span class="pst-av" style="background:${owner_color(t.owner_name || t.owner)}">${esc(initials(t.owner_name || t.owner))}</span>${esc(t.owner_name || t.owner)}` : `<span class="pst-muted">${__("Unassigned")}</span>`}</td>
						<td class="pst-nw">${fmt_date(t.start)}</td>
						<td class="pst-nw">${t.ms ? "—" : fmt_date(t.finish)}</td>
						<td class="pst-nw">${t.ms ? __("Milestone") : work_days(t.start, t.finish) + " " + __("days")}</td>
						<td>${t.pred.map(wbs_of).join(", ") || "—"}</td>
						<td><div class="pst-pg"><div class="pst-bar"><i style="width:${t.pct}%;background:${st === "over" ? "var(--red)" : "var(--green)"}"></i></div><span>${t.pct}%</span></div></td>
						<td><span class="pst-pill is-${STATUS_CLASS[st]}"><i></i>${__(STATUS_LABEL[st])}</span></td>
						<td><div class="pst-mini">${has_dates ? `<b style="left:${left}%;width:${width}%"></b>` : ""}${tl >= 0 && tl <= 100 ? `<u style="left:${tl}%"></u>` : ""}</div></td>
						<td class="pst-act"><button type="button" class="pst-btn is-sm" data-action="edit" data-id="${esc(t.id)}">${__("Edit")}</button></td>
					</tr>`;
				});
			});
			this.$root.find("tbody").html(html || `<tr><td colspan="11" class="pst-empty">${all.length ? __("No tasks match your filters.") : __("No tasks yet. Click “+ Add Task” to create the first one.")}</td></tr>`);
			this.$root.find(".pst-foot").html(`<span>${__("Project")}: <b>${scheduled.length ? fmt_date(iso(s)) + " → " + fmt_date(iso(e)) : "—"}</b></span>
				<span>${__("Status date")}: <b>${fmt_date(this.today)}</b></span>
				<span>${__("Showing")} <b>${vis.length}</b> ${__("of")} ${all.length} ${__("tasks")}</span>
				<span class="pst-right">${__("Click a row to edit it")}</span>`);
		}

		toggle_all() {
			const all_closed = this.proj.phases.every((p) => this.collapsed[p]);
			this.proj.phases.forEach((p) => { this.collapsed[p] = !all_closed; });
			this.$root.find("[data-action=collapse]").text(all_closed ? __("Collapse all") : __("Expand all"));
			this.render();
		}

		/* ---------------- drawer ---------------- */

		open_drawer(id) {
			this.edit_id = id || null;
			const t = id ? this.tasks.find((x) => x.id === id) : null;
			this.kind = t && t.ms ? "ms" : "task";
			this.$root.find(".pst-dtitle").text(t ? __("Edit Task") : __("Add Task"));
			const others = this.ordered().filter((x) => x.id !== id);
			this.$root.find(".pst-dbody").html(`
				<div class="pst-f"><label>${__("Task name")} *</label><input class="pst-inp" id="pst_name" value="${esc(t ? t.name : "")}" placeholder="e.g. Backend API build" maxlength="140"></div>
				<div class="pst-f"><label>${__("Phase")} *</label><select class="pst-sel" id="pst_phase" required>${this.phase_options(t ? t.phase : "")}</select>
					<button type="button" class="pst-link" data-action="newphase">+ ${__("New phase")}</button></div>
				<div class="pst-f"><label>${__("Assign Resource")} *</label><div id="pst_owner_control"></div></div>
				<div class="pst-g2">
					<div class="pst-f"><label>${__("Planned Start Date")} *</label><input class="pst-inp" type="date" id="pst_start" value="${t ? t.start : this.today}"></div>
					<div class="pst-f" id="pst_finishwrap"><label>${__("Planned Finish Date")} *</label><input class="pst-inp" type="date" id="pst_finish" value="${t ? t.finish : add_days(this.today, 4)}"><div class="pst-hint" id="pst_dur"></div></div>
				</div>
				<div class="pst-f"><label>${__("Predecessors (finish-to-start)")}</label><div class="pst-mc">${others.map((x) => `<label><input type="checkbox" value="${esc(x.id)}" ${t && t.pred.includes(x.id) ? "checked" : ""}>${x.wbs} ${esc(x.name)}</label>`).join("") || `<span class="pst-hint">${__("No other tasks yet")}</span>`}</div></div>
				<div class="pst-f"><label>${__("% Complete")}: <span id="pst_pcv">${t ? t.pct : 0}%</span></label><input type="range" id="pst_pct" min="0" max="100" step="5" value="${t ? t.pct : 0}" style="width:100%"></div>
				<div class="pst-err" id="pst_err"></div>`);
			this.$root.find(".pst-dfoot").html(`<button type="button" class="pst-btn is-primary" data-action="save">${t ? __("Save changes") : __("Create task")}</button>
				<button type="button" class="pst-btn" data-action="close">${__("Cancel")}</button><div class="pst-spacer"></div>
				${t ? `<button type="button" class="pst-btn is-danger" data-action="delete">${__("Delete")}</button>` : ""}`);
			this.$root.find(".pst-overlay").addClass("is-open");
			this.$root.find(".pst-drawer").addClass("is-open").attr("aria-hidden", "false");
			this.sync_form();
			setTimeout(() => this.$root.find("#pst_name").trigger("focus"), 60);
			this.owner_control = frappe.ui.form.make_control({
				parent: this.$root.find("#pst_owner_control").get(0),
				df: {
					fieldname: "pst_owner",
					fieldtype: "Link",
					options: "User",
					placeholder: __("Select a resource"),
					input_class: "pst-inp",
				},
				render_input: true,
				only_input: true,
			});
			if (t && t.owner) this.owner_control.set_value(t.owner);
		}

		phase_options(selected) {
			const options = [...(this.proj.selectable_phases || this.proj.phases)]
				.filter((p) => p !== "Unphased");
			const selected_phase = selected === "Unphased" ? "" : selected;
			if (selected_phase && !options.includes(selected_phase)) options.push(selected_phase);
			const placeholder = selected_phase ? "" :
				`<option value="" disabled selected hidden>${__("Select the phase")}</option>`;
			return placeholder + options.map((p) =>
				`<option value="${esc(p)}" ${p === selected_phase ? "selected" : ""}>${esc(p)}</option>`
			).join("");
		}

		new_phase() {
			frappe.prompt({ fieldname: "phase", fieldtype: "Data", label: __("Phase name"), reqd: 1 }, (v) => {
				const name = (v.phase || "").trim();
				if (!name) return;
				if (name === "Unphased") return;
				if (this.proj.phases.includes(name)) {
					if (this.proj.disabled_phases.includes(name)) {
						frappe.msgprint(__("This phase is disabled."));
						return;
					}
					this.$root.find("#pst_phase").html(this.phase_options(name));
					return;
				}
				frappe.call({
					method: "teceze.teceze.overrides.project_schedule_view.create_project_schedule_phase",
					args: {
						project: this.pid,
						phase_name: name,
					},
				}).then((r) => {
					if (!r.message) {
						frappe.msgprint(__("Phase creation did not return a Task record."));
						return;
					}
					this.proj.phases.push(name);
					this.proj.selectable_phases.push(name);
					this.$root.find("#pst_phase").html(this.phase_options(name));
				});
			}, __("New Phase"), __("Add"));
		}

		sync_form() {
			const $b = this.$root.find(".pst-dbody");
			$b.find("#pst_phase").toggleClass("is-placeholder", !$b.find("#pst_phase").val());
			$b.find("#pst_finishwrap").toggle(this.kind !== "ms");
			const s = $b.find("#pst_start").val(), f = $b.find("#pst_finish").val();
			$b.find("#pst_pcv").text($b.find("#pst_pct").val() + "%");
			$b.find("#pst_dur").text(this.kind !== "ms" && s && f && f >= s ? __("Duration") + ": " + work_days(s, f) + " " + __("working days") : "");
		}

		close_drawer() {
			this.$root.find(".pst-overlay").removeClass("is-open");
			this.$root.find(".pst-drawer").removeClass("is-open").attr("aria-hidden", "true");
			this.edit_id = null;
		}

		save() {
			const $b = this.$root.find(".pst-dbody");
			const err = (m) => $b.find("#pst_err").text(m);
			const name = ($b.find("#pst_name").val() || "").trim();
			const start = $b.find("#pst_start").val();
			const finish = this.kind === "ms" ? start : $b.find("#pst_finish").val();
			const phase_id = $b.find("#pst_phase").val();
			const owner = this.owner_control ? this.owner_control.get_value() : "";
			if (!name) return err(__("Task name is required."));
			if (!phase_id) return err(__("Phase is required."));
			if (!owner) return err(__("Assign Resource is required."));
			if (!start || !finish) return err(__("Start and finish dates are required."));
			if (finish < start) return err(__("Finish must be on or after the start date."));
			const data = {
				name, phase: phase_id, owner, start, finish, ms: this.kind === "ms",
				pct: parseInt($b.find("#pst_pct").val(), 10) || 0,
				pred: $b.find(".pst-mc input:checked").map((i, c) => c.value).get(),
			};
			const is_edit = Boolean(this.edit_id);
			const save = frappe.call({
				method: "teceze.teceze.overrides.project_schedule_view.save_project_schedule_task",
				args: {
					project: this.pid,
					task_name: this.edit_id || null,
					task_data: {
						name: data.name,
						start: data.start,
						finish: data.finish,
						ms: data.ms,
						pct: data.pct,
						pred: data.pred,
						phase: phase_id,
						owner: data.owner,
					},
				},
			});

			save.then((r) => {
				if (!r.message) {
					frappe.msgprint(__("Task save did not return a Task record."));
					return;
				}
				frappe.show_alert({ message: is_edit ? __("Task updated") : __("Task added"), indicator: "green" });
				this.close_drawer();
				this.refresh_data(this.pid);
			});
		}

		delete_task() {
			const id = this.edit_id;
			frappe.confirm(__("Delete this task?"), () => {
				frappe.call({
					method: "teceze.teceze.overrides.project_schedule_view.delete_project_schedule_task",
					args: { task_name: id },
				}).then(() => {
					frappe.show_alert({ message: __("Task deleted"), indicator: "green" });
					this.close_drawer();
					this.refresh_data(this.pid);
				});
			});
		}

		open_gantt() {
			frappe.set_route(GANTT_ROUTE, GANTT_REPORT, { project: this.pid });
		}

		export_data() {
			const blob = new Blob([JSON.stringify(this.proj, null, 2)], { type: "application/json" });
			const a = document.createElement("a");
			a.href = URL.createObjectURL(blob);
			a.download = this.pid + "-tasks.json";
			a.click();
			URL.revokeObjectURL(a.href);
		}
	};
})();