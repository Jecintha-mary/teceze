frappe.query_reports["Project Gantt Report"] = {
	filters: [
		{
			fieldname: "project",
			label: __("Project"),
			fieldtype: "Link",
			options: "Project",
			reqd: 1,
		},
		{
			fieldname: "owner",
			label: __("Owner"),
			fieldtype: "Link",
			options: "User",
		},
		{
			fieldname: "status",
			label: __("Status"),
			fieldtype: "Select",
			options: ["All", "Not Started", "In Progress", "Overdue", "Completed"],
			default: "All",
		},
		{
			fieldname: "show_milestones",
			label: __("Show Milestones"),
			fieldtype: "Check",
			default: 1,
		},
		{
			fieldname: "timescale",
			label: __("Timescale"),
			fieldtype: "Select",
			options: ["Day", "Week", "Month"],
			default: "Week",
		},
	],

	onload() {
		window.inject_styles();
	},

	after_datatable_render(datatable) {
		window.render_gantt(datatable);
	},
};

(function () {
	"use strict";

	const DAY = 864e5;
	const ROW_HEIGHT = 32;
	const OWNER_COLORS = ["#3b5bdb", "#7048e8", "#0ca678", "#e8590c", "#e03131", "#9c36b5", "#1098ad", "#2f9e44"];
	let zoom = 26; // pixels per "zoom unit". The chart is never narrower than the screen (see timeline())
	const collapsed_phases = new Set();
	let layout_original = null;
	let resize_timer = null;

	const esc = (value) =>
		String(value == null ? "" : value).replace(/[&<>"']/g, (char) =>
			({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]
		);
	const date_ms = (value) => value ? Date.parse(value + "T00:00:00Z") : 0;
	const fmt_date = (value) =>
		value ? new Date(date_ms(value)).toLocaleDateString("en-US", {
			month: "short",
			day: "numeric",
			year: "numeric",
			timeZone: "UTC",
		}) : "—";
	const initials = (name) =>
		String(name || "")
			.split(" ")
			.map((part) => part[0])
			.join("")
			.slice(0, 2)
			.toUpperCase();
	const owner_color = (name) =>
		OWNER_COLORS[
			[...String(name || "")]
				.reduce((sum, char) => sum + char.charCodeAt(0), 0) % OWNER_COLORS.length
		];
	const status_class = (status) => {
		if (status === "Completed") return "done";
		if (status === "Overdue") return "over";
		if (status === "Working" || status === "Pending Review") return "prog";
		return "not";
	};
	const work_days = (start, finish) => {
		if (!start || !finish) return 0;
		let count = 0;
		for (let time = date_ms(start); time <= date_ms(finish); time += DAY) {
			const weekday = new Date(time).getUTCDay();
			if (weekday !== 0 && weekday !== 6) count++;
		}
		return count;
	};
	const predecessors = (task) => {
		if (Array.isArray(task.pred)) return task.pred;
		if (!task.pred) return [];
		try {
			const parsed = JSON.parse(task.pred);
			return Array.isArray(parsed) ? parsed : [];
		} catch (_) {
			return [];
		}
	};

	/* ------------------------------------------------------------------ */
	/* Styles and page width                                               */
	/* ------------------------------------------------------------------ */

	function inject_styles() {
		if (document.getElementById("project-gantt-report-style")) return;
		const update_route_class = () => {
			const route = frappe.get_route();
			const is_gantt_report =
				route[0] === "query-report" && route[1] === "Project Gantt Report";
			const is_query_report = route[0] === "query-report";
			const report_page = document.querySelector("#page-query-report");
			document.body.classList.toggle("project-gantt-report-route", is_gantt_report);

			if (report_page) {
				if (is_gantt_report || is_query_report) {
					report_page.style.removeProperty("display");
				} else {
					report_page.style.setProperty("display", "none", "important");
				}
			}

			if (!is_gantt_report) {
				report_page?.querySelector(".project-gantt-report")?.remove();
				if (report_page) $(report_page).find(".report-wrapper").show();
				restore_report_layout();
			}
		};
		update_route_class();
		frappe.router.on("change", update_route_class);

		const style = document.createElement("style");
		style.id = "project-gantt-report-style";
		style.textContent = `
			body:not([data-route^="query-report/"]) #page-query-report {
				display: none !important;
			}
			/* let the report use the whole width next to the sidebar (100%, not 100vw, so nothing is pushed off screen) */
			body.project-gantt-report-route #page-query-report .container,
			body.project-gantt-report-route #page-query-report .report-view,
			body.project-gantt-report-route #page-query-report .page-container,
			body.project-gantt-report-route #page-query-report .layout-main,
			body.project-gantt-report-route #page-query-report .layout-main-section,
			body.project-gantt-report-route #page-query-report .layout-main-section-wrapper,
			body.project-gantt-report-route #page-query-report .page-body,
			body.project-gantt-report-route #page-query-report .report-wrapper {
				width: 100% !important;
				min-width: 0 !important;
				max-width: none !important;
				margin-left: 0 !important;
				margin-right: 0 !important;
			}
			body.project-gantt-report-route #page-query-report .report-wrapper {
				display: none !important;
			}
			body.project-gantt-report-route #page-query-report .layout-main-section-wrapper {
				flex: 1 1 auto !important;
			}

			.project-gantt-report {
				--pgr-left: 660px;
				--pgr-cols: 48px minmax(150px, 1fr) 140px 98px 98px 104px;
				width: 100%; max-width: 100%; margin: 12px 0 24px;
				border: 1px solid #dfe6f2; border-radius: 12px; background: #fff;
				box-shadow: 0 8px 24px rgba(39,56,110,.07); overflow: hidden; box-sizing: border-box;
			}
			.project-gantt-report *, .project-gantt-report *::before, .project-gantt-report *::after { box-sizing: border-box; }

			/* header */
			.pgr-head { display:flex; align-items:center; gap:10px 12px; flex-wrap:wrap; padding:12px 16px; background:linear-gradient(105deg,#fff,#f5f7ff); border-bottom:1px solid #dfe6f2; }
			.pgr-title { font-size:17px; font-weight:700; color:#263a78; }
			.pgr-sub { margin-top:2px; color:#6b7787; font-size:12px; }
			.pgr-spacer { flex:1; }
			.pgr-tools { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
			.pgr-btn { padding:6px 11px; border:1px solid #dfe6f2; border-radius:7px; background:#fff; color:#1f2733; font-size:12px; cursor:pointer; white-space:nowrap; }
			.pgr-btn:hover { background:#f2f5ff; border-color:#cbd6e6; }
			.pgr-zoomwrap { display:inline-flex; align-items:center; gap:6px; margin:0; font-size:12px; color:#35415a; white-space:nowrap; }
			.pgr-zoom { width:90px; margin:0; }

			/* split: left table + right timeline. The height is set from JS so it fills the screen */
			.pgr-split { display:flex; height:560px; min-height:380px; }
			.pgr-left { width:var(--pgr-left); flex:0 0 var(--pgr-left); min-width:0; border-right:2px solid #bcc7dc; background:#fff; }
			.pgr-left-scroll { height:100%; overflow-y:auto; overflow-x:hidden; scrollbar-width:none; }
			.pgr-left-scroll::-webkit-scrollbar { display:none; }
			.pgr-left-rows { padding-bottom:16px; }
			.pgr-left-head { position:sticky; top:0; z-index:4; display:grid; grid-template-columns:var(--pgr-cols); height:54px; background:#f3f6ff; border-bottom:1px solid #dfe6f2; font-size:11px; font-weight:700; color:#35415a; text-transform:uppercase; }
			.pgr-left-head > div { display:flex; align-items:center; padding:0 8px; border-right:1px solid #dfe6f2; white-space:nowrap; overflow:hidden; }
			.pgr-left-row { display:grid; grid-template-columns:var(--pgr-cols); height:${ROW_HEIGHT}px; border-bottom:1px solid #edf1f7; font-size:12px; }
			.pgr-left-row > div { display:flex; align-items:center; min-width:0; padding:0 8px; border-right:1px solid #edf1f7; white-space:nowrap; overflow:hidden; }
			.pgr-left-row.is-summary { background:#eef2ff; font-weight:700; cursor:pointer; }
			.pgr-left-row.is-summary .pgr-task-name { color:#2f46ad; }
			.pgr-left-row.is-task:nth-child(even) { background:#fcfdff; }
			.pgr-left-row.is-task:hover { background:#f0f4ff; }
			.pgr-task-name { display:block !important; line-height:${ROW_HEIGHT - 1}px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#263a78; font-weight:600; }
			.pgr-phase-toggle { margin-right:6px; color:#526ce5; }
			.pgr-owner { display:flex; align-items:center; min-width:0; }
			.pgr-owner-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
			.pgr-avatar { display:inline-flex; align-items:center; justify-content:center; width:22px; height:22px; margin-right:6px; border-radius:50%; color:#fff; font-size:9px; font-weight:700; flex:0 0 auto; }
			.pgr-pct { display:flex; align-items:center; gap:5px; }
			.pgr-pbar { width:42px; height:5px; overflow:hidden; border-radius:4px; background:#e9edf5; flex:0 0 auto; }
			.pgr-pbar i { display:block; height:100%; background:#2f9e44; }

			/* timeline */
			.pgr-timeline-scroll { flex:1 1 0; min-width:0; overflow:auto; background:#fff; }
			.pgr-timeline-head { position:sticky; top:0; z-index:3; height:54px; background:#f3f6ff; border-bottom:1px solid #dfe6f2; }
			.pgr-tier { position:relative; height:27px; border-bottom:1px solid #dfe6f2; }
			.pgr-tcol { position:absolute; top:0; bottom:0; display:flex; align-items:center; justify-content:center; border-right:1px solid #dfe6f2; font-size:11px; color:#35415a; white-space:nowrap; overflow:hidden; }
			.pgr-timeline-body { position:relative; }
			.pgr-grid { position:absolute; inset:0; pointer-events:none; }
			.pgr-grid-col { position:absolute; top:0; bottom:0; border-right:1px solid #edf1f7; }
			.pgr-grid-col.is-weekend { background:#fafbfc; }
			.pgr-timeline-row { position:relative; height:${ROW_HEIGHT}px; border-bottom:1px solid #edf1f7; }
			.pgr-timeline-row:nth-child(even) { background:#fcfdff; }
			.pgr-bar { position:absolute; top:8px; height:16px; min-width:4px; border-radius:4px; background:#3b5bdb; box-shadow:0 1px 3px rgba(39,56,110,.18); }
			.pgr-bar.is-summary { top:11px; height:10px; background:#526ce5; border-radius:2px; }
			.pgr-bar.is-done { background:#2f9e44; }
			.pgr-bar.is-prog { background:#3b5bdb; }
			.pgr-bar.is-over { background:#e03131; }
			.pgr-bar.is-not { background:#667085; }
			.pgr-fill { display:block; height:100%; border-radius:inherit; background:#2f9e44; }
			.pgr-bar-label { position:absolute; left:6px; top:-1px; max-width:calc(100% - 12px); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#fff; font-size:10px; font-weight:700; }
			.pgr-milestone { position:absolute; top:7px; width:18px; height:18px; transform:rotate(45deg); border:2px solid #e8590c; background:#fff3e8; }
			.pgr-links { position:absolute; inset:0; pointer-events:none; }
			.pgr-links path { fill:none; stroke:#9aa5b5; stroke-width:1.25; }
			.pgr-links polygon { fill:#9aa5b5; }
			.pgr-today { position:absolute; top:0; bottom:0; width:2px; background:#e03131; z-index:2; }
			.pgr-today span { position:absolute; top:3px; left:4px; padding:1px 5px; border-radius:4px; background:#e03131; color:#fff; font-size:10px; }
			.pgr-empty { padding:50px 20px; text-align:center; color:#6b7787; }
			.pgr-legend { display:flex; gap:14px; flex-wrap:wrap; padding:10px 16px; border-top:1px solid #dfe6f2; background:#f8faff; color:#6b7787; font-size:11px; }
			.pgr-status { display:inline-flex; align-items:center; gap:5px; }
			.pgr-status i { width:7px; height:7px; border-radius:50%; background:#6b7787; }
			.pgr-status.done i { background:#2f9e44; } .pgr-status.prog i { background:#3b5bdb; } .pgr-status.over i { background:#e03131; }

			/* responsive: fewer columns on narrower screens, the timeline always keeps the rest of the width */
			@media (max-width:1499px) {
				.project-gantt-report { --pgr-left:500px; --pgr-cols:44px minmax(130px,1fr) 120px 92px 92px; }
				.project-gantt-report .c-pct { display:none; }
			}
			@media (max-width:1099px) {
				.project-gantt-report { --pgr-left:360px; --pgr-cols:44px minmax(120px,1fr) 90px 90px; }
				.project-gantt-report .c-owner { display:none; }
			}
			@media (max-width:899px) {
				.project-gantt-report { --pgr-left:280px; --pgr-cols:40px minmax(110px,1fr) 90px; }
				.project-gantt-report .c-owner, .project-gantt-report .c-finish { display:none; }
			}
			@media (max-width:699px) {
				.project-gantt-report { --pgr-left:46vw; --pgr-cols:38px minmax(80px,1fr); }
				.project-gantt-report .c-start, .project-gantt-report .c-finish { display:none; }
				.pgr-head { padding:10px 12px; }
				.pgr-zoomwrap span { display:none; }
			}
		`;
		document.head.appendChild(style);
	}

	// Frappe sets some widths inline on the report containers, so they are overridden here too
	function expand_report_layout(host) {
		if (layout_original) return;

		const elements = [
			host.closest(".report-view").get(0),
			host.closest(".page-container").get(0),
			host.closest(".layout-main").get(0),
			host.closest(".layout-main-section").get(0),
			host.closest(".layout-main-section-wrapper").get(0),
			host.closest(".page-body").get(0),
		].filter(Boolean);
		layout_original = elements.map((element) => ({
			element,
			style: element.getAttribute("style") || "",
		}));

		elements.forEach((element) => {
			element.style.setProperty("width", "100%", "important");
			element.style.setProperty("min-width", "0", "important");
			element.style.setProperty("max-width", "none", "important");
			element.style.setProperty("margin-left", "0", "important");
			element.style.setProperty("margin-right", "0", "important");
		});
	}

	function restore_report_layout() {
		if (!layout_original) return;
		layout_original.forEach(({ element, style }) => {
			if (style) element.setAttribute("style", style);
			else element.removeAttribute("style");
		});
		layout_original = null;
	}

	/* ------------------------------------------------------------------ */
	/* Timeline. It always fills the available width ("fit"), and grows    */
	/* beyond it (horizontal scroll) when the zoom asks for more.          */
	/* ------------------------------------------------------------------ */

	function timeline(tasks, scale, zoom_value, available_width) {
		const dated = tasks.filter((task) => task.start && task.finish);
		let start = dated.length ? Math.min(...dated.map((task) => date_ms(task.start))) : date_ms(frappe.datetime.get_today()) - 7 * DAY;
		let end = dated.length ? Math.max(...dated.map((task) => date_ms(task.finish))) : date_ms(frappe.datetime.get_today()) + 30 * DAY;
		start -= 7 * DAY;
		end += 14 * DAY;

		if (scale === "Month") {
			const first = new Date(start);
			const last = new Date(end);
			start = Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1);
			end = Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 0);
		} else {
			start -= ((new Date(start).getUTCDay() + 6) % 7) * DAY;
			end += (6 - ((new Date(end).getUTCDay() + 6) % 7)) * DAY;
		}

		const total_days = Math.round((end - start) / DAY) + 1;
		const unit = scale === "Day" ? 1 : scale === "Week" ? 4 : 9;
		const fit_px = available_width > 0 ? Math.floor(available_width - 2) / total_days : 0;
		const px = Math.max(zoom_value / unit, fit_px);
		const width = total_days * px;
		const columns = [];
		const top = [];
		const month_label = (time, options) =>
			new Date(time).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });

		if (scale === "Day") {
			for (let time = start; time <= end; time += DAY) {
				const weekday = new Date(time).getUTCDay();
				columns.push({
					left: ((time - start) / DAY) * px,
					width: px,
					label: new Date(time).getUTCDate(),
					weekend: weekday === 0 || weekday === 6,
				});
			}
		} else if (scale === "Week") {
			for (let time = start; time <= end; time += 7 * DAY) {
				columns.push({
					left: ((time - start) / DAY) * px,
					width: 7 * px,
					label: month_label(time, { month: "short", day: "numeric" }),
				});
			}
		} else {
			for (let time = start; time <= end; ) {
				const date = new Date(time);
				const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
				columns.push({
					left: ((time - start) / DAY) * px,
					width: ((next - time) / DAY) * px,
					label: month_label(time, { month: "short" }),
				});
				time = next;
			}
		}

		for (let time = start; time <= end; ) {
			const date = new Date(time);
			const next = scale === "Month"
				? Date.UTC(date.getUTCFullYear() + 1, 0, 1)
				: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
			const segment_end = Math.min(next, end + DAY);
			top.push({
				left: ((time - start) / DAY) * px,
				width: ((segment_end - time) / DAY) * px,
				label: scale === "Month"
					? String(date.getUTCFullYear())
					: month_label(time, { month: "short", year: "numeric" }),
			});
			time = next;
		}

		return {
			start,
			end,
			px,
			width,
			columns,
			top,
			fit_zoom: fit_px * unit,
			x: (value) => ((date_ms(value) - start) / DAY) * px,
		};
	}

	function build_rows(tasks) {
		const grouped = new Map();
		tasks.forEach((task) => {
			const phase = task.phase || __("Unphased");
			if (!grouped.has(phase)) grouped.set(phase, []);
			grouped.get(phase).push(task);
		});

		const rows = [];
		let phase_index = 0;
		for (const [phase, phase_tasks] of grouped) {
			phase_index++;
			const dated = phase_tasks.filter((task) => task.start && task.finish);
			const start = dated.length ? dated.map((task) => task.start).sort()[0] : null;
			const finish = dated.length ? dated.map((task) => task.finish).sort().pop() : null;
			const duration = dated.reduce((sum, task) => sum + work_days(task.start, task.finish), 0);
			const pct = duration
				? Math.round(dated.reduce((sum, task) =>
					sum + (Number(task.pct) || 0) * work_days(task.start, task.finish), 0) / duration)
				: 0;
			rows.push({
				id: `phase-${phase_index}`,
				phase,
				phase_index,
				is_summary: true,
				name: phase,
				start,
				finish,
				pct,
				task_count: phase_tasks.length,
			});
			if (!collapsed_phases.has(phase)) {
				phase_tasks.forEach((task, task_index) => {
					rows.push({
						...task,
						phase_index,
						task_index: task_index + 1,
						wbs: `${phase_index}.${task_index + 1}`,
						is_summary: false,
					});
				});
			}
		}
		return rows;
	}

	/* ------------------------------------------------------------------ */
	/* Rendering                                                           */
	/* ------------------------------------------------------------------ */

	function render_gantt(datatable) {
		inject_styles();
		const wrapper = $(datatable.wrapper);
		const host = wrapper.parent();
		expand_report_layout(host);

		// keep the scroll position when the chart is redrawn (expand, collapse, zoom, resize)
		const previous = host.find(".pgr-timeline-scroll");
		const had_previous = previous.length > 0;
		const keep_left = had_previous ? previous.scrollLeft() : 0;
		const keep_top = had_previous ? previous.scrollTop() : 0;

		host.find(".project-gantt-report").remove();
		wrapper.hide();

		const container = $('<div class="project-gantt-report"></div>').appendTo(host);
		const tasks = frappe.query_report.data || [];
		if (!tasks.length) {
			container.html(`<div class="pgr-empty">${__("No tasks match the selected filters.")}</div>`);
			return;
		}

		const project_name = tasks[0].project_name || frappe.query_report.get_filter_value("project");
		const scale = frappe.query_report.get_filter_value("timescale") || "Week";
		const rows = build_rows(tasks);

		container.html(`
			<div class="pgr-head">
				<div><div class="pgr-title">${esc(project_name)}</div><div class="pgr-sub">${__("Read-only Project Gantt Report")}</div></div>
				<div class="pgr-spacer"></div>
				<div class="pgr-tools">
					<button type="button" class="pgr-btn" data-action="expand">${__("Expand all")}</button>
					<button type="button" class="pgr-btn" data-action="collapse">${__("Collapse all")}</button>
					<button type="button" class="pgr-btn" data-action="today">${__("Today")}</button>
					<button type="button" class="pgr-btn" data-action="fit">${__("Fit")}</button>
					<label class="pgr-zoomwrap"><span>${__("Zoom")}:</span><input type="range" class="pgr-zoom" min="4" max="80" value="${Math.round(zoom)}"></label>
				</div>
			</div>
			<div class="pgr-split">
				<div class="pgr-left">
					<div class="pgr-left-scroll">
						<div class="pgr-left-head"><div class="c-wbs">WBS</div><div class="c-task">${__("Task")}</div><div class="c-owner">${__("Owner")}</div><div class="c-start">${__("Start")}</div><div class="c-finish">${__("Finish")}</div><div class="c-pct">${__("Progress")}</div></div>
						<div class="pgr-left-rows"></div>
					</div>
				</div>
				<div class="pgr-timeline-scroll">
					<div class="pgr-timeline-head"></div>
					<div class="pgr-timeline-body"></div>
				</div>
			</div>
			<div class="pgr-legend">
				<span class="pgr-status done"><i></i>${__("Completed")}</span>
				<span class="pgr-status prog"><i></i>${__("In Progress")}</span>
				<span class="pgr-status over"><i></i>${__("Overdue")}</span>
				<span class="pgr-status"><i></i>${__("Not Started")}</span>
				<span>${__("Milestone")} ◆</span>
			</div>
		`);

		fit_height(container);

		// measure the free width first, then build a timeline that fills it
		const available = container.find(".pgr-timeline-scroll").innerWidth();
		const tl = timeline(tasks, scale, zoom, available);
		container.find(".pgr-timeline-head").css("width", tl.width + "px").html(`
			<div class="pgr-tier">${tl.top.map((column) =>
				`<div class="pgr-tcol" style="left:${column.left}px;width:${column.width}px">${esc(column.label)}</div>`
			).join("")}</div>
			<div class="pgr-tier">${tl.columns.map((column) =>
				`<div class="pgr-tcol" style="left:${column.left}px;width:${column.width}px">${esc(column.label)}</div>`
			).join("")}</div>`);
		container.find(".pgr-timeline-body").css({ width: tl.width + "px", height: rows.length * ROW_HEIGHT + "px" });

		render_left(container, rows);
		render_timeline(container, rows, tl);
		bind_gantt(container, tasks, tl);

		const scroller = container.find(".pgr-timeline-scroll");
		if (had_previous) {
			scroller.scrollLeft(keep_left).scrollTop(keep_top);
			container.find(".pgr-left-scroll").scrollTop(keep_top);
		} else {
			scroller.scrollLeft(Math.max(0, container[0].today_x - 200));
		}
	}

	// the chart fills the screen height under the report filters
	function fit_height(container) {
		const top = container[0].getBoundingClientRect().top + window.scrollY;
		const legend = container.find(".pgr-legend").outerHeight() || 40;
		const height = Math.max(380, window.innerHeight - top - legend - 28);
		container.find(".pgr-split").css("height", height + "px");
	}

	function render_left(container, rows) {
		const html = rows.map((row) => {
			if (row.is_summary) {
				return `<div class="pgr-left-row is-summary" data-phase="${esc(row.phase)}">
					<div class="c-wbs">${row.phase_index}</div>
					<div class="c-task pgr-task-name"><span class="pgr-phase-toggle">${collapsed_phases.has(row.phase) ? "▶" : "▼"}</span>${esc(row.name)}</div>
					<div class="c-owner">${row.task_count} ${__("tasks")}</div>
					<div class="c-start">${fmt_date(row.start)}</div><div class="c-finish">${fmt_date(row.finish)}</div>
					<div class="c-pct pgr-pct"><span class="pgr-pbar"><i style="width:${row.pct}%"></i></span>${row.pct}%</div>
				</div>`;
			}
			const owner = row.owner_name || row.owner;
			return `<div class="pgr-left-row is-task" data-id="${esc(row.id)}">
				<div class="c-wbs">${esc(row.wbs)}</div>
				<div class="c-task pgr-task-name" title="${esc(row.name)}">${row.ms ? "◆ " : ""}${esc(row.name)}</div>
				<div class="c-owner">${owner ? `<span class="pgr-owner"><span class="pgr-avatar" style="background:${owner_color(owner)}">${esc(initials(owner))}</span><span class="pgr-owner-name">${esc(owner)}</span></span>` : "—"}</div>
				<div class="c-start">${fmt_date(row.start)}</div><div class="c-finish">${fmt_date(row.finish)}</div>
				<div class="c-pct pgr-pct"><span class="pgr-pbar"><i style="width:${row.pct || 0}%"></i></span>${row.pct || 0}%</div>
			</div>`;
		}).join("");
		container.find(".pgr-left-rows").html(html);
	}

	function render_timeline(container, rows, tl) {
		const body = container.find(".pgr-timeline-body");
		const row_index = {};
		rows.forEach((row, index) => { row_index[row.id] = index; });
		const task_by_id = {};
		rows.filter((row) => !row.is_summary).forEach((row) => { task_by_id[row.id] = row; });

		const grid = tl.columns.map((column) =>
			`<div class="pgr-grid-col${column.weekend ? " is-weekend" : ""}" style="left:${column.left}px;width:${column.width}px"></div>`
		).join("");
		const row_html = rows.map((row) => {
			let bar = "";
			if (row.start && row.finish) {
				const left = tl.x(row.start);
				const width = Math.max(((date_ms(row.finish) - date_ms(row.start)) / DAY + 1) * tl.px, 3);
				if (row.is_summary) {
					bar = `<div class="pgr-bar is-summary" style="left:${left}px;width:${width}px"></div>`;
				} else if (row.ms) {
					bar = `<div class="pgr-milestone" style="left:${left + tl.px / 2 - 9}px" title="${esc(row.name)} · ${fmt_date(row.start)}"></div>`;
				} else {
					const cls = status_class(row.status);
					bar = `<div class="pgr-bar is-${cls}" style="left:${left}px;width:${width}px" title="${esc(row.name)} · ${fmt_date(row.start)} → ${fmt_date(row.finish)} · ${row.pct || 0}%">
						<span class="pgr-fill" style="width:${row.pct || 0}%"></span><span class="pgr-bar-label">${esc(row.name)}</span>
					</div>`;
				}
			}
			return `<div class="pgr-timeline-row">${bar}</div>`;
		}).join("");

		let arrows = "";
		rows.forEach((row, index) => {
			if (row.is_summary || !row.start) return;
			predecessors(row).forEach((predecessor_id) => {
				const predecessor = task_by_id[predecessor_id];
				const predecessor_index = row_index[predecessor_id];
				if (!predecessor || predecessor_index === undefined || !predecessor.finish) return;
				const start_x = predecessor.ms
					? tl.x(predecessor.finish) + tl.px / 2 + 6
					: tl.x(predecessor.finish) + tl.px;
				const end_x = row.ms
					? tl.x(row.start) + tl.px / 2 - 6
					: tl.x(row.start);
				const start_y = predecessor_index * ROW_HEIGHT + ROW_HEIGHT / 2;
				const end_y = index * ROW_HEIGHT + ROW_HEIGHT / 2;
				const middle_x = Math.max(start_x + 6, end_x - 8);
				arrows += `<path d="M ${start_x} ${start_y} L ${middle_x} ${start_y} L ${middle_x} ${end_y} L ${end_x - 3} ${end_y}"/>
					<polygon points="${end_x - 2},${end_y} ${end_x - 8},${end_y - 3} ${end_x - 8},${end_y + 3}"/>`;
			});
		});

		const today = date_ms(frappe.datetime.get_today());
		const today_x = ((today - tl.start) / DAY) * tl.px + tl.px / 2;
		const today_line = today >= tl.start && today_x <= tl.width
			? `<div class="pgr-today" style="left:${today_x}px"><span>${__("Today")}</span></div>`
			: "";

		body.html(`
			<div class="pgr-grid">${grid}</div>
			<div class="pgr-timeline-rows">${row_html}</div>
			<svg class="pgr-links" width="${tl.width}" height="${rows.length * ROW_HEIGHT}">${arrows}</svg>
			${today_line}
		`);
		container[0].today_x = today_x;
	}

	function bind_gantt(container, tasks, tl) {
		const left = container.find(".pgr-left-scroll");
		const right = container.find(".pgr-timeline-scroll");
		right.on("scroll", () => { left.scrollTop(right.scrollTop()); });
		left.on("scroll", () => { right.scrollTop(left.scrollTop()); });

		container.on("click", ".pgr-left-row.is-summary", (event) => {
			const phase = event.currentTarget.dataset.phase;
			if (collapsed_phases.has(phase)) collapsed_phases.delete(phase);
			else collapsed_phases.add(phase);
			render_gantt(frappe.query_report.datatable);
		});
		container.on("click", "[data-action]", (event) => {
			const action = event.currentTarget.dataset.action;
			if (action === "expand") {
				collapsed_phases.clear();
				render_gantt(frappe.query_report.datatable);
			} else if (action === "collapse") {
				new Set(tasks.map((task) => task.phase || __("Unphased"))).forEach((phase) =>
					collapsed_phases.add(phase)
				);
				render_gantt(frappe.query_report.datatable);
			} else if (action === "today") {
				right.scrollLeft(Math.max(0, container[0].today_x - 200));
			} else if (action === "fit") {
				zoom = Math.max(4, Math.min(80, Math.round(tl.fit_zoom)));
				render_gantt(frappe.query_report.datatable);
			}
		});
		container.on("input", ".pgr-zoom", (event) => {
			zoom = parseInt(event.target.value, 10);
			render_gantt(frappe.query_report.datatable);
		});
	}

	// redraw when the window size changes, so the chart always fills the screen
	$(window).off("resize.pgr").on("resize.pgr", () => {
		clearTimeout(resize_timer);
		resize_timer = setTimeout(() => {
			if (!document.body.classList.contains("project-gantt-report-route")) return;
			const report = frappe.query_report;
			if (report && report.datatable && document.querySelector(".project-gantt-report .pgr-split")) {
				render_gantt(report.datatable);
			}
		}, 200);
	});

	window.render_gantt = render_gantt;
	window.inject_styles = inject_styles;
})();