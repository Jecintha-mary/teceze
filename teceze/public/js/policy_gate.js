frappe.provide("teceze.policy_gate");

(function () {
	const GATE_PAGE = "company-policies";
	function desk_base() {
		try {
			if (frappe.router && typeof frappe.router.make_url === "function") {
				const url = frappe.router.make_url([GATE_PAGE]);
				const suffix = `/${GATE_PAGE}`;
				if (typeof url === "string" && url.startsWith("/") && url.endsWith(suffix)) {
					return url.slice(0, -suffix.length);
				}
			}
		} catch (e) {
			// fall through to the default
		}
		return "/app";
	}
	const gate_path = () => `${desk_base()}/${GATE_PAGE}`;
	const API = "teceze.api.policy_acceptance";
	const SUPPORT_URL = "";
	const VISIBLE_DOCS = 3;
	const PEEK_PX = 24;

	const svg = (body) =>
		`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

	const ICONS = {
		file: svg(
			'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>'
		),
		building: svg(
			'<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/>'
		),
		clock: svg('<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>'),
		external: svg(
			'<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'
		),
		arrow: svg('<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>'),
		lock: svg('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
		check: svg('<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>'),
		scroll: svg('<path d="m7 6 5 5 5-5"/><path d="m7 13 5 5 5-5"/>'),
	};

	const gate = teceze.policy_gate;
	Object.assign(gate, {
		status: null, // last status from the server
		dismissed: false, // "Later" clicked during this page load
		target: null, // the URL the user asked for while the gate was up
		checked: false,
		busy: false,
		$root: null,
		_loading: null,
		_timer: null,
	});

	const esc = (value) => frappe.utils.escape_html(value == null ? "" : String(value));
	const GATE_PATH_PATTERN = new RegExp(`^/(app|desk)(/[^/]+)?/${GATE_PAGE}$`);
	function is_gate_path(path) {
		const clean = (path || "").split(/[?#]/)[0].replace(/\/+$/, "");
		return clean === gate_path() || GATE_PATH_PATTERN.test(clean);
	}

	// -----------------------------------------------------------------------
	// Opened documents, for this page load only
	// -----------------------------------------------------------------------

	gate.is_pending = () => Boolean(gate.status && gate.status.show_gate);
	gate.is_active = () => gate.is_pending() && !gate.dismissed;

	gate.load = function () {
		if (!gate._loading) {
			gate._loading = frappe
				.xcall(`${API}.get_status`)
				.then((status) => {
					gate.status = status || { show_gate: false };
				})
				.catch((error) => {
					console.error("Company Policies: could not load status", error);
					gate.status = { show_gate: false };
				});
		}
		return gate._loading;
	};

	gate.refresh = function () {
		gate._loading = null;
		return gate.load().then(render);
	};

	// -----------------------------------------------------------------------
	// Route guard
	// -----------------------------------------------------------------------

	function install_route_guard() {
		const router = frappe.router;
		if (!router || typeof router.route !== "function") {
			console.error("Company Policies: frappe.router is not available; the gate is not active.");
			return;
		}
		if (router.__policy_gate_installed) return;

		const original_route = router.route;
		router.route = function (...args) {
			if (!frappe.session || !frappe.session.user || frappe.session.user === "Guest") {
				return original_route.apply(this, args);
			}

			if (!gate.status) {
				return gate.load().then(() => router.route(...args));
			}

			const { pathname, search, hash } = window.location;
			const on_gate = is_gate_path(pathname);

			if (gate.is_active() && !on_gate) {
				gate.target = pathname + search + hash;
				window.history.replaceState(null, "", gate_path());
			} else if (on_gate && !gate.is_pending()) {
				// Already agreed: nothing to show here.
				window.history.replaceState(null, "", take_target());
			}

			return original_route.apply(this, args);
		};
		router.__policy_gate_installed = true;
	}

	function take_target() {
		const target = gate.target && !is_gate_path(gate.target) ? gate.target : desk_base() || "/app";
		gate.target = null;
		return target;
	}

	function leave() {
		document.body.classList.remove("tz-policy-gate-open");
		window.history.replaceState(null, "", take_target());
		frappe.router.route();
	}

	function schedule_relock() {
		clearTimeout(gate._timer);
		const seconds = gate.status && gate.status.seconds_left;
		if (!gate.is_pending() || seconds == null) return;

		const delay = (seconds + 1) * 1000;
		if (delay > 2147483647) return; // beyond what setTimeout supports

		gate._timer = setTimeout(() => {
			gate.dismissed = false;
			gate.refresh().then(() => frappe.router.route());
		}, delay);
	}

	// -----------------------------------------------------------------------
	// Page hooks (called from page/company_policies/company_policies.js)
	// -----------------------------------------------------------------------

	gate.mount = function (wrapper) {
		if (!gate.$root) {
			gate.$root = $('<div class="tz-policy-gate" role="dialog" aria-modal="true" aria-labelledby="tz-pg-title"></div>');
			bind_events(gate.$root);
			let resize_timer = null;
			$(window).on("resize.tz_policy_gate orientationchange.tz_policy_gate", () => {
				clearTimeout(resize_timer);
				resize_timer = setTimeout(() => fit_list(), 120);
			});
		}
		$(wrapper).append(gate.$root);
		render();
	};

	gate.show = function () {
		document.body.classList.add("tz-policy-gate-open");
		render();
		gate.refresh();
	};

	// -----------------------------------------------------------------------
	// Actions
	// -----------------------------------------------------------------------

	function set_busy(busy) {
		gate.busy = busy;
		render();
	}

	function mark_opened(key) {
		const policy = (gate.status.policies || []).find((p) => p.key === key);
		if (!policy) return;
		if (!policy.opened) {
			// Show it as opened right away; the server response confirms it.
			policy.opened = true;
			render();
		}
		frappe
			.xcall(`${API}.mark_opened`, { key })
			.then((status) => {
				gate.status = status;
				render();
			})
			.catch(() => gate.refresh());
	}

	async function later() {
		if (gate.busy) return;
		set_busy(true);
		try {
			gate.status = await frappe.xcall(`${API}.defer`);
			gate.dismissed = true;
			schedule_relock();
			leave();
		} catch (error) {
			// The server's message is already on screen (e.g. the time is over).
			gate.refresh();
		} finally {
			set_busy(false);
		}
	}

	async function agree() {
		if (gate.busy || !gate.checked) return;
		set_busy(true);
		try {
			gate.status = await frappe.xcall(`${API}.agree`);
			gate.checked = false;
			clearTimeout(gate._timer);
			frappe.show_alert({ message: __("Agreed. Thank you for reading the policies."), indicator: "green" });
			leave();
		} catch (error) {
			gate.refresh();
		} finally {
			set_busy(false);
		}
	}

	function bind_events($root) {
		$root.on("click", ".tz-pg-open", function () {
			mark_opened($(this).attr("data-key"));
		});
		$root.on("auxclick", ".tz-pg-open", function (event) {
			if (event.button === 1) mark_opened($(this).attr("data-key")); // middle click
		});
		$root.on("change", ".tz-pg-checkbox", function () {
			gate.checked = this.checked;
			render();
		});
		$root.on("click", "[data-action='later']", later);
		$root.on("click", "[data-action='agree']", agree);
	}

	// -----------------------------------------------------------------------
	// Rendering
	// -----------------------------------------------------------------------

	function render() {
		const $root = gate.$root;
		const s = gate.status;
		if (!$root || !s || !(s.policies || []).length) return;

		const policies = s.policies || [];
		const total = policies.length;
		const opened = policies.filter((p) => p.opened).length;
		const all_opened = total > 0 && opened === total;
		if (!all_opened) gate.checked = false;
		const can_agree = all_opened && gate.checked && !gate.busy;

		let banner_title, banner_text;
		if (s.locked) {
			banner_title = __("The time to agree is over.");
			banner_text = __("The app is locked until you open every document and agree.");
		} else if (s.deadline_label) {
			banner_title = __("Please agree soon.");
			banner_text = __("You have until {0}. After that, the app will be locked until you agree.", [
				esc(s.deadline_label),
			]);
		} else {
			banner_title = __("Please agree soon.");
			banner_text = __("Once the time to agree is over, the app will be locked until you agree.");
		}

		const rows = policies
			.map(
				(p) => `
				<li class="tz-pg-doc">
					<span class="tz-pg-doc-icon">${ICONS[p.icon] || ICONS.file}</span>
					<div class="tz-pg-doc-main">
						<div class="tz-pg-doc-title">${esc(p.title)}</div>
						<div class="tz-pg-doc-state ${p.opened ? "is-opened" : ""}">
							${p.opened ? ICONS.check : '<span class="tz-pg-ring"></span>'}
							<span>${p.opened ? __("Opened") : __("Not opened yet")}</span>
						</div>
					</div>
					<a class="tz-pg-open" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer"
						data-key="${esc(p.key)}" aria-label="${esc(__("Open {0}", [p.title]))}">
						${__("Open")} ${ICONS.external}
					</a>
				</li>`
			)
			.join("");

		const scrollable = total > VISIBLE_DOCS;
		const previous_scroll = $root.find(".tz-pg-docs").scrollTop() || 0;

		$root.html(`
			<div class="tz-pg-card">
				<div class="tz-pg-body">
					<h2 id="tz-pg-title" class="tz-pg-title">${__("Company Policies")}</h2>
					<p class="tz-pg-subtitle">
						${__("Open and read each policy below. Once you've opened them all, confirm that you've read them and tap Agree.")}
					</p>

					<div class="tz-pg-banner ${s.locked ? "is-locked" : ""}" role="status">
						<span class="tz-pg-banner-icon">${ICONS.clock}</span>
						<p><strong>${banner_title}</strong> ${banner_text}</p>
					</div>

					<div class="tz-pg-docs-head">
						<div>
							<span class="tz-pg-docs-title">${__("Documents")}</span>
							<span class="tz-pg-dot" aria-hidden="true">&bull;</span>
							<span class="tz-pg-count" aria-live="polite">${__("{0} of {1} opened", [opened, total])}</span>
						</div>
						<span class="tz-pg-mandatory">${__("Mandatory")}</span>
					</div>

					<div class="tz-pg-docs-wrap ${scrollable ? "is-scrollable" : ""}">
						<ul class="tz-pg-docs" ${
							scrollable ? `tabindex="0" aria-label="${esc(__("Policy documents, scrollable"))}"` : ""
						}>${rows}</ul>
					</div>
					${
						scrollable
							? `<p class="tz-pg-scroll-hint">${ICONS.scroll} ${__("Scroll to see all {0} documents", [total])}</p>`
							: ""
					}

					<label class="tz-pg-confirm ${all_opened ? "" : "is-disabled"}">
						<input type="checkbox" class="tz-pg-checkbox"
							${all_opened ? "" : "disabled"} ${gate.checked ? "checked" : ""}>
						<span>${__("I have read and understood these policies and agree to follow them.")}</span>
					</label>
					${
						all_opened
							? ""
							: `<p class="tz-pg-hint">${__("Open every document to continue ({0} of {1} opened).", [
									opened,
									total,
							  ])}</p>`
					}

					<div class="tz-pg-actions ${s.can_defer ? "" : "is-single"}">
						${
							s.can_defer
								? `<button type="button" class="tz-pg-btn tz-pg-later" data-action="later" ${
										gate.busy ? "disabled" : ""
								  }>${__("Later")}</button>`
								: ""
						}
						<button type="button" class="tz-pg-btn tz-pg-agree" data-action="agree" ${can_agree ? "" : "disabled"}>
							${__("Agree")} ${ICONS.arrow}
						</button>
					</div>
				</div>

				<div class="tz-pg-footer">
					<span class="tz-pg-footer-note">${ICONS.lock} ${__("Encrypted & Logged")}</span>
					${
						SUPPORT_URL
							? `<a href="${esc(SUPPORT_URL)}" target="_blank" rel="noopener">${__("Need assistance?")}</a>`
							: ""
					}
				</div>
			</div>
		`);
		fit_list(previous_scroll);
	}

	function fit_list(scroll_top) {
		const list = gate.$root && gate.$root.find(".tz-pg-docs")[0];
		if (!list) return;
		const keep = scroll_top == null ? list.scrollTop : scroll_top;
		const rows = list.querySelectorAll(".tz-pg-doc");

		list.style.maxHeight = ""; // measure at full height
		if (rows.length > VISIBLE_DOCS) {
			let height = 0;
			for (let i = 0; i < VISIBLE_DOCS; i++) height += rows[i].offsetHeight;
			if (!height) return; // page not visible yet; fitted again when shown
			list.style.maxHeight = `${Math.round(height + PEEK_PX)}px`;
		}

		// The list can also scroll with 3 or fewer documents when a short
		// screen makes the card shrink, so the fades apply in both cases.
		list.scrollTop = keep;
		update_fades(list);
		list.onscroll = () => update_fades(list);
	}

	function update_fades(list) {
		const wrap = list.parentElement;
		wrap.classList.toggle("has-more-above", list.scrollTop > 2);
		wrap.classList.toggle("has-more-below", list.scrollTop + list.clientHeight < list.scrollHeight - 2);
	}

	install_route_guard();
})();