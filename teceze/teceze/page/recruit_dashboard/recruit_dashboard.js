frappe.pages["recruit-dashboard"].on_page_load = function (wrapper) {
	  const page = frappe.ui.make_app_page({
    parent: wrapper,
    title: "Recruit Dashboard",
    single_column: true,
  });

  // render the HTML template (recruit_dashboard.html) into the page body
  $(frappe.render_template("recruit_dashboard", {})).appendTo(page.body);

  new RecruitDashboard(wrapper);
};

class RecruitDashboard {
  constructor(wrapper) {
    this.root = wrapper.querySelector(".rd");
    this.API = "teceze.teceze.page.recruit_dashboard.recruit_dashboard.";

    this.TITLES = {
      jobs: "Jobs Performance Overview",
      apps: "Applications Pipeline Overview",
    };

    // Card icons (inline SVG paths, 24x24 stroke icons)
    const PERSON = '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>';
    this.ICONS = {
      briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
      check:     '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
      users:     PERSON + '<path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
      user_check: PERSON + '<polyline points="16 11 18 13 22 9"/>',
      user_x:    PERSON + '<line x1="17" y1="8" x2="22" y2="13"/><line x1="22" y1="8" x2="17" y2="13"/>',
      user_minus: PERSON + '<line x1="22" y1="11" x2="16" y2="11"/>',
      activity:  '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
      x_circle:  '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
      clock:     '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
      hourglass: '<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22"/><path d="M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/>',
      alert:     '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
      target:    '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
      pause:     '<circle cx="12" cy="12" r="10"/><line x1="10" y1="15" x2="10" y2="9"/><line x1="14" y1="15" x2="14" y2="9"/>',
      file:      '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/>',
      star:      '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
      chat:      '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    };

    this.JOB_CARDS = [
      { key: "jobs_created",   label: "Jobs Created",        color: "grey",   icon: "briefcase",  sub: () => "Job openings in selected range" },
      { key: "closed_jobs",    label: "Closed Jobs",         color: "green",  icon: "check",      sub: (d) => this.pct(d.closed_jobs, d.jobs_created) + " of jobs created" },
      { key: "total_demands",  label: "Total Demands",       color: "blue",   icon: "users",      sub: () => "Positions requested" },
      { key: "closed_demands", label: "Closed Demands",      color: "green",  icon: "user_check", sub: (d) => this.pct(d.closed_demands, d.total_demands) + " of total demands" },
      { key: "in_progress",    label: "In Progress - Jobs",  color: "blue",   icon: "activity",   sub: (d) => this.pct(d.in_progress, d.jobs_created) + " of jobs created" },
      { key: "cancelled",      label: "Cancelled - Jobs",    color: "red",    icon: "x_circle",   sub: (d) => this.pct(d.cancelled, d.jobs_created) + " of jobs created" },
      { key: "avg_ip_tat",     label: "Avg In Progress TAT", color: "orange", icon: "clock",      unit: "days", sub: () => "Average age of open jobs" },
      { key: "avg_closed_tat", label: "Avg Closed TAT",      color: "purple", icon: "hourglass",  unit: "days", sub: () => "Created → closed, on average" },
      { key: "overdue",        label: "Overdue Jobs",        color: "red",    icon: "alert",      sub: (d) => this.pct(d.overdue, d.in_progress) + " of in-progress past target" },
      { key: "fulfilment",     label: "Fulfilment Ratio",    color: "green",  icon: "target",     unit: "%", bar: true, sub: () => "Closed ÷ total demands" },
      { key: "on_hold",        label: "On Hold - Jobs",      color: "orange", icon: "pause",      sub: (d) => this.pct(d.on_hold, d.jobs_created) + " of jobs created" },
    ];

    this.APP_CARDS = [
      { key: "total",       label: "Total Profiles Submitted", color: "grey",   icon: "file",       sub: () => "Applications in selected range" },
      { key: "in_progress", label: "In Progress",              color: "blue",   icon: "activity",   sub: (d) => this.pct(d.in_progress, d.total) + " of profiles" },
      { key: "shortlisted", label: "Shortlisted",              color: "purple", icon: "star",       sub: (d) => this.pct(d.shortlisted, d.total) + " of profiles" },
      { key: "interviewed", label: "Interviewed",              color: "blue",   icon: "chat",       sub: (d) => this.pct(d.interviewed, d.total) + " of profiles" },
      { key: "hired",       label: "Hired",                    color: "green",  icon: "user_check", sub: (d) => this.pct(d.hired, d.total) + " of profiles" },
      { key: "hold",        label: "Hold",                     color: "orange", icon: "pause",      sub: (d) => this.pct(d.hold, d.total) + " of profiles" },
      { key: "rejected",    label: "Rejected",                 color: "red",    icon: "user_x",     sub: (d) => this.pct(d.rejected, d.total) + " of profiles" },
      { key: "no_show",     label: "No Show",                  color: "red",    icon: "user_minus", sub: (d) => this.pct(d.no_show, d.total) + " of profiles" },
    ];

    this.bind_events();
    this.load_owners();
    this.make_job_opening_filter();
    this.load_jobs();
    this.load_apps();
  }

  // helpers
  qs(s)  { return this.root.querySelector(s); }
  qsa(s) { return this.root.querySelectorAll(s); }
  fmt(v) { return Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 }); }
  pct(a, b) { return (b ? ((a / b) * 100).toFixed(1) : "0.0") + "%"; }

  range(a, b) {
    const from = this.qs("#" + a).value;
    const to = this.qs("#" + b).value;
    return from && to ? [from, to] : null;
  }

  render(target, cards, d) {
    const el = this.qs(target);
    el.innerHTML = cards.map((c) => {
      const v = d[c.key] || 0;
      const unit = c.unit ? `<span class="unit">${c.unit}</span>` : "";
      const bar = c.bar ? `<div class="rd-bar"><span style="width:${Math.min(v, 100)}%"></span></div>` : "";
      const icon = c.icon
        ? `<span class="rd-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${this.ICONS[c.icon]}</svg></span>`
        : "";
      return `<div class="rd-card ${c.color}">
                <div class="rd-card-head"><div class="lbl">${c.label}</div>${icon}</div>
                <div class="val">${this.fmt(v)}${unit}</div>
                ${bar}
                <div class="sub">${c.sub(d)}</div>
              </div>`;
    }).join("");
    el.classList.remove("loading");
    this.qs("#synced").textContent = "Updated: " + new Date().toLocaleString("en-IN", {
      day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
  }

  load_jobs() {
    this.qs("#job_cards").classList.add("loading");
    frappe.call({
      method: this.API + "get_job_stats",
      args: {
        filters: {
          created: this.range("c_from", "c_to"),
          closed: this.range("cl_from", "cl_to"),
          target: this.range("t_from", "t_to"),
        },
      },
      callback: (r) => this.render("#job_cards", this.JOB_CARDS, r.message || {}),
      error: () => this.qs("#job_cards").classList.remove("loading"),
    });
  }

  load_apps() {
    this.qs("#app_cards").classList.add("loading");
    frappe.call({
      method: this.API + "get_application_stats",
      args: {
        filters: {
          created: this.range("ac_from", "ac_to"),
          status_time: this.range("s_from", "s_to"),
          owner: this.qs("#owner").value,
          job_opening: this.job_opening.get_value() || "",
        },
      },
      callback: (r) => this.render("#app_cards", this.APP_CARDS, r.message || {}),
      error: () => this.qs("#app_cards").classList.remove("loading"),
    });
  }

  load_owners() {
    frappe.call({
      method: this.API + "get_application_owners",
      callback: (r) => {
        (r.message || []).forEach((u) => {
          const o = document.createElement("option");
          o.value = u;
          o.textContent = u;
          this.qs("#owner").appendChild(o);
        });
      },
    });
  }

  // Type-and-search Link field: only fetches matching Job Openings as the user types
  make_job_opening_filter() {
    this.job_opening = frappe.ui.form.make_control({
      parent: this.qs("#job_opening_wrap"),
      df: {
        fieldtype: "Link",
        options: "Job Opening",
        fieldname: "job_opening",
        placeholder: __("All openings (type to search)"),
      },
      render_input: true,
      only_input: true,
    });
  }

  bind_events() {
    // tabs
    this.qsa(".seg-btn").forEach((btn) =>
      btn.addEventListener("click", () => {
        this.qsa(".seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
        this.qsa(".pane").forEach((p) => p.classList.toggle("rd-hidden", p.id !== btn.dataset.tab));
        this.qs("#page_title").textContent = this.TITLES[btn.dataset.tab];
      })
    );

    // Apply
    this.qsa(".apply").forEach((btn) =>
      btn.addEventListener("click", () => {
        btn.dataset.pane === "jobs" ? this.load_jobs() : this.load_apps();
      })
    );

    // Reset
    this.qsa(".reset").forEach((btn) =>
      btn.addEventListener("click", () => {
        this.qsa(`#${btn.dataset.pane} input, #${btn.dataset.pane} select`).forEach((i) => (i.value = ""));
        if (btn.dataset.pane === "apps") this.job_opening.set_value("");   // clear the Link control's stored value too
        btn.dataset.pane === "jobs" ? this.load_jobs() : this.load_apps();
      })
    );
  }
}