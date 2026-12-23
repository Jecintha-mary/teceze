frappe.pages["project-schedule-timesheet"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __("My Timesheet"),
		single_column: true,
	});

	// the page draws its own header, so hide the default Frappe page head
	// (comment the next line out if you want to keep the default title bar)
	$(wrapper).addClass("mts-page");
	//$(wrapper).find(".page-head").hide();

	wrapper.timesheet = new MyTimesheet(page.main[0]);
};

(function () {
	"use strict";

	/* ------------------------------------------------------------------ */
	/* Settings                                                            */
	/* ------------------------------------------------------------------ */

	const DAY = 864e5;
	const COMPLETED = "Completed", IN_PROGRESS = "In Progress", NOT_STARTED = "Not Started";
	const USER_COLORS = ["#4a7fc4", "#7048e8", "#0ca678", "#f08c00", "#e03131", "#9c36b5", "#1098ad", "#2f9e44"];

	/* ------------------------------------------------------------------ */
	/* Helpers                                                             */
	/* ------------------------------------------------------------------ */

	const esc = (v) =>
		String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
	const D = (s) => new Date(s + "T00:00:00Z").getTime();
	const fmt_date = (s) =>
		s ? new Date(s + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—";
	const gap = (a, b) => Math.round((D(b) - D(a)) / DAY);
	function work_days(a, b) {
		let n = 0;
		for (let t = D(a); t <= D(b); t += DAY) {
			const w = new Date(t).getUTCDay();
			if (w && w < 6) n++;
		}
		return n;
	}
	const initials = (n) => n.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
	const color_for = (n) => USER_COLORS[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % USER_COLORS.length];
	const STATUS_CLASS = { [COMPLETED]: "done", [IN_PROGRESS]: "prog", [NOT_STARTED]: "not" };

	/* ------------------------------------------------------------------ */
	/* My Timesheet                                                        */
	/* ------------------------------------------------------------------ */

	window.MyTimesheet = class MyTimesheet {
		constructor(mount) {
			this.today = frappe.datetime.get_today();
			this.me = frappe.session.user_fullname || frappe.session.user;
			this.all = [];
			this.projects = {};
			this.filter = "active";
			this.project = "";
			this.q = "";
			this.edit_id = null;
			this.status = IN_PROGRESS;
			this.loading = true;
			this.load_error = "";

			this.$root = $(`<div class="mts">
				<header class="mts-top">
					<div><h2>${__("My Timesheet")}</h2><div class="mts-sub">${__("Update progress on the tasks assigned to you")}</div></div>
					<div class="mts-spacer"></div>
					<div class="mts-me"></div>
				</header>
				<div class="mts-wrap">
					<div class="mts-kpis"></div>
					<section class="mts-panel">
						<div class="mts-filters">
							<div class="mts-chips"></div><div class="mts-spacer"></div>
							<select class="mts-sel mts-proj" aria-label="${__("Project")}"></select>
							<input type="search" class="mts-inp mts-search" placeholder="${__("Search my tasks...")}" aria-label="${__("Search my tasks")}">
						</div>
						<div class="mts-tablewrap">
							<table class="mts-table"><thead><tr>
								<th>${__("Project")}</th><th>${__("Task")}</th><th>${__("Planned")}</th><th>${__("Actual start")}</th><th>${__("Actual finish")}</th>
								<th>${__("Status")}</th><th>${__("Progress")}</th><th>${__("Schedule")}</th><th>${__("Update Status")}</th>
							</tr></thead><tbody></tbody></table>
						</div>
						<div class="mts-foot">🔒 ${__("Planned dates and assignments are set by the project manager. You can update the status, actual dates, progress and remarks of your own tasks.")}</div>
					</section>
				</div>
				<div class="mts-overlay"></div>
				<aside class="mts-drawer" aria-hidden="true">
					<div class="mts-dhead"><h3>${__("Update task")}</h3><div class="mts-spacer"></div><button type="button" class="mts-x" data-action="close" aria-label="${__("Close")}">×</button></div>
					<div class="mts-dbody"></div>
					<div class="mts-dfoot"></div>
				</aside>
				<div class="mts-toast"></div>
			</div>`).appendTo($(mount).empty());

			this.bind();
			frappe.call({
				method: "teceze.teceze.overrides.project_schedule_view.get_project_schedule_timesheet_data",
			}).then((r) => {
				const data = r.message;
				if (!data || !data.user || !Array.isArray(data.tasks) || !Array.isArray(data.projects)) {
					throw new Error(__("The server returned an invalid timesheet response."));
				}
				this.me = data.user.full_name || data.user.name || this.me;
				this.projects = Object.fromEntries(data.projects.map((project) => [project.id, project.name]));
				this.all = data.tasks;
				this.loading = false;
				this.render();
			}).catch((error) => {
				this.loading = false;
				this.load_error = error.message || __("Unable to load your assigned tasks.");
				this.render();
				frappe.msgprint({ title: __("Timesheet could not be loaded"), message: this.load_error, indicator: "red" });
			});
		}

		project_label(project) {
			return this.projects[project] || project;
		}

		is_overdue(t) { return t.st !== COMPLETED && D(t.pf) < D(this.today); }
		is_due_soon(t) { return t.st !== COMPLETED && !this.is_overdue(t) && gap(this.today, t.pf) <= 7; }

		// returns [css class, text] for the Schedule column
		schedule(t) {
			if (t.st === COMPLETED) {
				const d = gap(t.pf, t.af || t.as);
				return d > 0 ? ["red", `${d}d ${__("late")}`] : d < 0 ? ["green", `${-d}d ${__("early")}`] : ["green", __("On time")];
			}
			if (this.is_overdue(t)) return ["red", `${gap(t.pf, this.today)}d ${__("overdue")}`];
			if (this.is_due_soon(t)) {
				const d = gap(this.today, t.pf);
				return ["amber", d === 0 ? __("Due today") : `${__("Due in")} ${d}d`];
			}
			if (t.st === NOT_STARTED && D(t.ps) < D(this.today)) return ["amber", __("Should have started")];
			return ["muted", "—"];
		}

		bind() {
			const $r = this.$root;
			$r.on("change", ".mts-proj", (e) => { this.project = e.target.value; this.render(); });
			$r.on("input", ".mts-search", (e) => { this.q = e.target.value.trim().toLowerCase(); this.render(); });
			$r.on("click", "[data-filter]", (e) => { this.filter = e.currentTarget.dataset.filter; this.render(); });
			$r.on("click", "[data-edit]", (e) => this.open_drawer(e.currentTarget.dataset.edit));
			$r.on("click", ".mts-seg button", (e) => { this.status = e.currentTarget.dataset.s; this.sync(true); });
			$r.on("click", ".mts-overlay", () => this.close_drawer());
			$r.on("click", "[data-action]", (e) => {
				const a = e.currentTarget.dataset.action;
				if (a === "close") this.close_drawer();
				else if (a === "save") this.save();
			});
			$r.on("input change", ".mts-dbody input", () => this.sync(false));
			$(document).on("keydown.mts", (e) => { if (e.key === "Escape" && this.$root.find(".mts-drawer").hasClass("is-open")) this.close_drawer(); });
		}

		render() {
			const all = this.all;
			const cnt = { active: 0, over: 0, done: 0, all: all.length };
			all.forEach((t) => { if (t.st === COMPLETED) cnt.done++; else cnt.active++; if (this.is_overdue(t)) cnt.over++; });
			const in_progress = all.filter((t) => t.st === IN_PROGRESS).length;
			const due_week = all.filter((t) => this.is_due_soon(t)).length;
			const pct = all.length ? Math.round((cnt.done / all.length) * 100) : 0;
			const n_proj = new Set(all.map((t) => t.p)).size;

			this.$root.find(".mts-kpis").html(`
				<div class="mts-kpi" style="--c:#3b5bdb"><div class="mts-kl">${__("Assigned to me")}</div><div class="mts-kv">${all.length}</div><div class="mts-kd">${__("across")} ${n_proj} ${n_proj === 1 ? __("project") : __("projects")}</div></div>
				<div class="mts-kpi" style="--c:#3b5bdb"><div class="mts-kl">${__("In progress")}</div><div class="mts-kv">${in_progress}</div><div class="mts-kd">${__("currently working")}</div></div>
				<div class="mts-kpi" style="--c:#f08c00"><div class="mts-kl">${__("Due this week")}</div><div class="mts-kv">${due_week}</div><div class="mts-kd">${__("next 7 days")}</div></div>
				<div class="mts-kpi" style="--c:#e03131"><div class="mts-kl">${__("Overdue")}</div><div class="mts-kv ${cnt.over ? "is-red" : ""}">${cnt.over}</div><div class="mts-kd">${__("past planned finish")}</div></div>
				<div class="mts-kpi" style="--c:#2f9e44"><div class="mts-kl">${__("Completed")}</div><div class="mts-kv">${cnt.done}<small> / ${all.length}</small></div><div class="mts-bar"><i style="width:${pct}%"></i></div></div>`);

			this.$root.find(".mts-chips").html([["active", "Active"], ["over", "Overdue"], ["done", "Completed"], ["all", "All"]]
				.map(([k, l]) => `<button type="button" class="mts-chip ${this.filter === k ? "is-on" : ""}" data-filter="${k}">${__(l)}<b>${cnt[k]}</b></button>`).join(""));
			const projects = [...new Set(all.map((t) => t.p))];
			this.$root.find(".mts-proj").html(`<option value="">${__("All projects")}</option>` +
				projects.map((p) => `<option value="${esc(p)}" ${p === this.project ? "selected" : ""}>${esc(this.project_label(p))}</option>`).join(""));

			const u = this.me;
			this.$root.find(".mts-me").html(`<span class="mts-av" style="background:${color_for(u)}">${esc(initials(u))}</span><div><b>${esc(u)}</b></div>`);

			const rank = (t) => (this.is_overdue(t) ? 0 : t.st === IN_PROGRESS ? 1 : t.st === NOT_STARTED ? 2 : 3);
			const rows = all
				.filter((t) => (this.filter === "all" || (this.filter === "active" && t.st !== COMPLETED) || (this.filter === "over" && this.is_overdue(t)) || (this.filter === "done" && t.st === COMPLETED)) &&
					(!this.project || t.p === this.project) && (!this.q || t.name.toLowerCase().includes(this.q)))
				.sort((a, b) => rank(a) - rank(b) || D(a.pf) - D(b.pf));

			const html = rows.map((t) => {
				const [vc, vt] = this.schedule(t);
				const over = this.is_overdue(t);
				return `<tr class="mts-task ${t.st === COMPLETED ? "is-done" : ""}">
					<td>${esc(this.project_label(t.p))}</td>
					<td><div class="mts-tn">${t.ms ? '<span class="mts-ms">◆</span>' : ""}${esc(t.name)}${t.note ? ` <span title="${esc(t.note)}">💬</span>` : ""}</div>
						<div class="mts-meta">${esc(t.ph)}</div></td>
					<td class="mts-nw">${t.ms ? fmt_date(t.pf) : fmt_date(t.ps) + " → " + fmt_date(t.pf)}<div class="mts-meta">${t.ms ? __("Milestone") : work_days(t.ps, t.pf) + " " + __("working days")}</div></td>
					<td class="mts-nw">${t.as ? fmt_date(t.as) : '<span class="mts-muted">—</span>'}</td>
					<td class="mts-nw">${t.st === COMPLETED ? fmt_date(t.af || t.as) : t.st === IN_PROGRESS ? `<span class="mts-muted">${__("In progress")}</span>` : '<span class="mts-muted">—</span>'}</td>
					<td class="mts-nw"><span class="mts-pill is-${STATUS_CLASS[t.st]}"><i></i>${__(t.st)}</span>${over ? `<span class="mts-od">${__("Overdue")}</span>` : ""}</td>
					<td><div class="mts-pg"><div class="mts-bar"><i style="width:${t.pct}%;background:${over ? "var(--red)" : "var(--green)"}"></i></div><span>${t.pct}%</span></div></td>
					<td class="mts-nw is-${vc}">${vt}</td>
					<td><div class="mts-acts"><button type="button" class="mts-btn is-sm" data-edit="${esc(t.id)}">${__("Update")}</button></div></td>
				</tr>`;
			}).join("");
			const empty = this.loading
				? __("Loading your assigned tasks...")
				: this.load_error
					? esc(this.load_error)
					: `<b>${all.length ? __("Nothing here") : __("No tasks assigned to you")}</b>${all.length ? __("No tasks match this filter.") : __("When a project manager assigns you a task, it will appear here.")}`;
			this.$root.find("tbody").html(html || `<tr><td colspan="9" class="mts-empty">${empty}</td></tr>`);
		}

		toast(msg) {
			const $t = this.$root.find(".mts-toast");
			$t.html(esc(msg)).css("display", "flex");
			clearTimeout(this.toast_timer);
			this.toast_timer = setTimeout(() => $t.hide(), 5000);
		}

		/* ---------------- update drawer ---------------- */

		open_drawer(id) {
			const t = this.all.find((x) => x.id === id);
			if (!t) return;
			this.edit_id = id;
			this.status = t.st;
			const statuses = [NOT_STARTED, IN_PROGRESS, COMPLETED].filter((s) => !(t.ms && s === IN_PROGRESS));
			this.$root.find(".mts-dbody").html(`
				<div class="mts-info"><div class="mts-in">${t.ms ? "◆ " : ""}${esc(t.name)}</div>
					<div class="mts-ir"><span>${__("Project")}</span><b>${esc(this.project_label(t.p))}</b></div>
					<div class="mts-ir"><span>${__("Phase")}</span><b>${esc(t.ph)}</b></div>
					<div class="mts-ir"><span>${__("Planned")}</span><b>${t.ms ? fmt_date(t.pf) : fmt_date(t.ps) + " → " + fmt_date(t.pf)}</b></div>
					<div class="mts-lock">🔒 ${__("Planned dates are set by the project manager")}</div></div>
				<div class="mts-f"><label>${__("Status")}</label><div class="mts-seg">${statuses.map((s) => `<button type="button" data-s="${s}" class="${this.status === s ? "is-on" : ""}">${__(s)}</button>`).join("")}</div></div>
				<div class="mts-g2">
					<div class="mts-f"><label>${t.ms ? __("Actual date") : __("Actual start date")}</label><input class="mts-inp" type="date" id="mts_as" max="${this.today}" value="${esc(t.as || "")}"></div>
					<div class="mts-f" id="mts_afwrap"><label>${__("Actual finish date")}</label><input class="mts-inp" type="date" id="mts_af" max="${this.today}" value="${esc(t.af || "")}"></div>
				</div>
				<div class="mts-prev"></div>
				<div class="mts-f" id="mts_pgwrap"><label>${__("% Complete")}: <span id="mts_pv">${t.pct}%</span></label><input type="range" id="mts_pct" min="0" max="95" step="5" value="${Math.min(t.pct, 95)}" style="width:100%"></div>
				<div class="mts-f"><label>${__("Remarks")} <span class="mts-muted" style="font-weight:400">(${__("optional")})</span></label><textarea id="mts_note" class="mts-ta" maxlength="300" placeholder="${__("e.g. Waiting on API credentials")}"></textarea><div class="mts-meta">${__("Remarks are added to the task comments.")}</div></div>
				<div class="mts-err"></div>`);
			this.$root.find(".mts-dfoot").html(`<button type="button" class="mts-btn is-primary" data-action="save">${__("Save update")}</button><button type="button" class="mts-btn" data-action="close">${__("Cancel")}</button>`);
			this.$root.find(".mts-overlay").addClass("is-open");
			this.$root.find(".mts-drawer").addClass("is-open").attr("aria-hidden", "false");
			this.sync(false);
		}

		// keeps the form consistent with the chosen status and shows the live schedule note
		sync(fill) {
			const t = this.all.find((x) => x.id === this.edit_id);
			if (!t) return;
			const $b = this.$root.find(".mts-dbody");
			const $a = $b.find("#mts_as"), $f = $b.find("#mts_af"), $p = $b.find("#mts_pct");
			const st = this.status;
			if (fill) {
				if (st !== NOT_STARTED && !$a.val()) $a.val(this.today);
				if (st === COMPLETED && !$f.val() && !t.ms) $f.val(this.today);
			}
			if (st === NOT_STARTED) { $a.val(""); $f.val(""); $p.val(0); }
			$a.prop("disabled", st === NOT_STARTED);
			$f.prop("disabled", st !== COMPLETED);
			$p.prop("disabled", st !== IN_PROGRESS).attr("max", st === COMPLETED ? 100 : 95);
			if (st === COMPLETED) $p.val(100);
			$b.find("#mts_pv").text((st === COMPLETED ? 100 : $p.val()) + "%");
			$b.find("#mts_afwrap, #mts_pgwrap").toggle(!t.ms);
			$b.find(".mts-seg button").each((i, el) => $(el).toggleClass("is-on", el.dataset.s === st));

			const fin = t.ms ? $a.val() : $f.val();
			let m = "";
			if (st === COMPLETED && fin) {
				const d = gap(t.pf, fin);
				m = d > 0 ? `<span class="is-red">${__("Finished")} ${d} ${d > 1 ? __("days") : __("day")} ${__("after the planned finish")}</span>`
					: d < 0 ? `<span class="is-green">${__("Finished")} ${-d} ${-d > 1 ? __("days") : __("day")} ${__("before the planned finish")}</span>`
					: `<span class="is-green">${__("Finished on the planned date")}</span>`;
			} else if (st === IN_PROGRESS) {
				const d = gap(t.pf, this.today);
				m = d > 0 ? `<span class="is-red">${__("Planned finish was")} ${d} ${d > 1 ? __("days") : __("day")} ${__("ago")}</span>` : `${__("Planned finish is")} ${fmt_date(t.pf)}`;
			} else if (st === NOT_STARTED) {
				m = __("Not started yet. Actual dates are cleared.");
			}
			$b.find(".mts-prev").html(m || "&nbsp;");
		}

		close_drawer() {
			this.$root.find(".mts-overlay").removeClass("is-open");
			this.$root.find(".mts-drawer").removeClass("is-open").attr("aria-hidden", "true");
			this.edit_id = null;
		}

		save() {
			const t = this.all.find((x) => x.id === this.edit_id);
			if (!t) return;
			const $b = this.$root.find(".mts-dbody");
			const err = (m) => $b.find(".mts-err").text(m);
			const st = this.status;
			const as = $b.find("#mts_as").val();
			const af = t.ms ? as : $b.find("#mts_af").val();
			if (st !== NOT_STARTED && !as) return err(t.ms ? __("Enter the actual date.") : __("Enter the actual start date."));
			if (st === COMPLETED && !af) return err(__("Enter the actual finish date."));
			if ((as && as > this.today) || (af && af > this.today)) return err(__("Actual dates cannot be in the future."));
			if (st === COMPLETED && af < as) return err(__("Actual finish must be on or after the actual start."));
			const note = ($b.find("#mts_note").val() || "").trim();
			const pct = parseInt($b.find("#mts_pct").val(), 10) || 0;
			const $save = this.$root.find('.mts-dfoot [data-action="save"]');
			$save.prop("disabled", true).text(__("Saving..."));
			$b.find(".mts-err").empty();
			frappe.call({
				method: "teceze.teceze.overrides.project_schedule_view.update_project_schedule_timesheet_task",
				type: "POST",
				args: {
					task_name: t.id,
					status: st,
					actual_start: st === NOT_STARTED ? null : as,
					actual_finish: st === COMPLETED ? af : null,
					progress: st === IN_PROGRESS ? pct : 0,
					note,
				},
			}).then((r) => {
				if (!r.message || r.message.id !== t.id) {
					throw new Error(__("The server returned an invalid task update."));
				}
				Object.assign(t, r.message);
				this.close_drawer();
				this.render();
				this.toast(__("Task update saved"));
			}).catch((error) => {
				err(error.message || __("Unable to save the task update."));
				$save.prop("disabled", false).text(__("Save update"));
			});
		}
	};
})();