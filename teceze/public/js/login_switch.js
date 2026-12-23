// Login page: Employee / Client switch. Works on Frappe v15 and v16 login pages.
// Employee -> only "Login with Office 365". Client -> email + password.
// The server also blocks password login for employees (auth.py, on_login hook).
(function () {
	var STORAGE_KEY = "proeze_login_mode";
	// __ is provided by Frappe on website pages; fall back to plain text.
	var __ = window.__ || function (s) { return s; };

	function mark(el, cls) {
		if (el) el.classList.add(cls);
	}

	function init() {
		var body = document.body;
		if (!body || body.getAttribute("data-path") !== "login") return;

		var card = document.querySelector("section.for-login .login-content");
		if (!card || card.querySelector(".pz-login-switch")) return;

		// Client-only parts: email/password fields, Login button, LDAP,
		// email link, forgot password and sign-up text.
		var email = card.querySelector("#login_email");
		mark(email && email.closest(".page-card-body"), "pz-client-only");
		card.querySelectorAll(
			'button[type="submit"], .btn-login, .btn-ldap-login, .btn-login-with-email-link,' +
			" .forgot-password-message, .sign-up-message"
		).forEach(function (el) { mark(el, "pz-client-only"); });

		// The "or" divider (Frappe v15) is not needed on either tab.
		card.querySelectorAll(".login-divider").forEach(function (el) {
			mark(el, "pz-client-only");
			mark(el, "pz-employee-only");
		});

		// Employee-only parts: the social login buttons (Office 365).
		var socialButtons = Array.prototype.filter.call(
			card.querySelectorAll(".social-logins .btn-login-option"),
			function (el) { return !el.classList.contains("btn-login-with-email-link"); }
		);
		socialButtons.forEach(function (el) {
			mark(el.closest(".login-button-wrapper") || el, "pz-employee-only");
		});

		var hint = document.createElement("p");
		hint.className = "pz-employee-hint pz-employee-only";
		if (socialButtons.length) {
			hint.textContent = __("Use your Teceze Microsoft account");
		} else {
			hint.textContent = __("Office 365 sign-in is not set up. Please contact your administrator.");
			hint.classList.add("pz-employee-hint-warning");
		}
		var social = card.querySelector(".social-logins");
		if (social) social.appendChild(hint);
		else card.appendChild(hint);

		var switcher = document.createElement("div");
		switcher.className = "pz-login-switch";
		switcher.setAttribute("role", "tablist");
		switcher.innerHTML =
			'<button type="button" role="tab" data-mode="employee">' + __("Employee") + "</button>" +
			'<button type="button" role="tab" data-mode="client">' + __("Client") + "</button>";
		var head = card.querySelector(".page-card-head");
		card.insertBefore(switcher, head ? head.nextSibling : card.firstChild);

		function setMode(mode) {
			body.classList.toggle("pz-mode-employee", mode === "employee");
			body.classList.toggle("pz-mode-client", mode === "client");
			switcher.querySelectorAll("button").forEach(function (btn) {
				var active = btn.getAttribute("data-mode") === mode;
				btn.classList.toggle("active", active);
				btn.setAttribute("aria-selected", active ? "true" : "false");
			});
			try {
				localStorage.setItem(STORAGE_KEY, mode);
			} catch (e) {}
			if (mode === "client" && email) email.focus();
		}

		switcher.addEventListener("click", function (e) {
			var btn = e.target.closest("button[data-mode]");
			if (btn) setMode(btn.getAttribute("data-mode"));
		});

		var saved = null;
		try {
			saved = localStorage.getItem(STORAGE_KEY);
		} catch (e) {}
		setMode(saved === "client" ? "client" : "employee");
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", init);
	} else {
		init();
	}
})();
