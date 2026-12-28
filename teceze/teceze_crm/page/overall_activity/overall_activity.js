(() => {
    "use strict";

    const API = "teceze.teceze_crm.page.overall_activity.overall_activity.get_activities";

    const CATEGORIES = [
        { key: "", label: "All activities", icon: "all", color: "#0d9488" },
        { key: "Call", label: "Calls", icon: "phone", color: "#2563eb" },
        { key: "Email", label: "Emails", icon: "mail", color: "#7c3aed" },
        { key: "Message", label: "Messages", icon: "message", color: "#0891b2" },
        { key: "Meeting", label: "Meetings", icon: "calendar", color: "#b45309" },
        { key: "Visit", label: "Visits", icon: "pin", color: "#059669" },
        { key: "Proposal", label: "Proposals", icon: "file", color: "#be185d" }
    ];

    const ICONS = {
        all: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
        phone: '<path d="M7 3H4a1 1 0 0 0-1 1 17 17 0 0 0 17 17 1 1 0 0 0 1-1v-3l-5-2-2 3a13 13 0 0 1-8-8l3-2z"/>',
        mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
        message: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.5-4A8.5 8.5 0 1 1 21 11.5Z"/><path d="M8 11h.01M12 11h.01M16 11h.01" stroke-width="3"/>',
        calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 14h2M14 14h2M8 17h2"/>',
        pin: '<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
        file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
        clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
        refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 8a7 7 0 0 1 12-2l2 3M4 15l2 3a7 7 0 0 0 12-2"/>',
        chevron: '<path d="m8 10 4 4 4-4"/>',
        external: '<path d="M14 4h6v6M20 4l-9 9M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5"/>',
        user: '<circle cx="12" cy="8" r="3"/><path d="M5 21v-3a7 7 0 0 1 14 0v3"/>',
        building: '<rect x="4" y="3" width="12" height="18" rx="1"/><path d="M16 10h4v11M8 7h4M8 11h4M8 15h4M10 21v-3"/>',
        layers: '<path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/>'
    };

    const PERIODS = [
        ["today", "Today"], ["7", "Last 7 days"], ["30", "Last 30 days"],
        ["90", "Last 90 days"], ["all", "All time"]
    ];
    const SOURCES = [["all", "Sales & Marketing"], ["sales", "Sales"], ["marketing", "Marketing"]];
    const esc = value => frappe.utils.escape_html(String(value ?? ""));
    const tr = value => esc(__(value));
    const icon = (name, size = 18) =>
        '<svg aria-hidden="true" width="' + size + '" height="' + size +
        '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" ' +
        'stroke-linecap="round" stroke-linejoin="round">' +
        (Object.hasOwn(ICONS, name) ? ICONS[name] : ICONS.all) + '</svg>';

    function categoryInfo(kind) {
        return CATEGORIES.find(c => c.key === kind) ||
            { key: "", label: "Activity", icon: "layers", color: "#64748b" };
    }

    function present(value) {
        return value !== undefined && value !== null && String(value).trim() !== "";
    }

    // Group by the site-calendar date returned by the existing backend.
    function dayKey(value) {
        return /^\d{4}-\d{2}-\d{2}/.exec(String(value || ""))?.[0] || "";
    }

    function dateLabel(day) {
        if (!day) return __("Date unavailable");
        const date = new Date(day + "T00:00:00");
        if (Number.isNaN(date.getTime())) return day;
        const now = frappe.datetime.get_today?.();
        if (day === now) return __("Today");
        if (now && frappe.datetime.add_days?.(now, -1) === day) return __("Yesterday");
        return new Intl.DateTimeFormat(undefined, {
            weekday: "short", day: "numeric", month: "long", year: "numeric"
        }).format(date);
    }

    function timeLabel(value) {
        const match = /[ T](\d{2}):(\d{2})/.exec(String(value || ""));
        if (!match) return "";
        const hour = Number(match[1]);
        return (hour % 12 || 12) + ":" + match[2] + (hour < 12 ? " AM" : " PM");
    }

    function formatDate(value) {
        if (!value) return "";
        try { return frappe.datetime.str_to_user(value); }
        catch (_) { return String(value); }
    }

    function detailPairs(row) {
        const specific = {
            Call: [["Call outcome", row.call_outcome],
                ["Duration (minutes)", Number(row.call_duration_minutes) > 0 ? row.call_duration_minutes : ""]],
            Email: [["Subject", row.subject && row.subject !== row.email_subject && row.email_subject ? row.subject : ""]],
            Message: [["Channel", row.message_channel]],
            Meeting: [["Meeting mode", row.meeting_mode]],
            Visit: [["Location", row.visit_location]],
            Proposal: [["Proposal reference", row.proposal_reference]]
        };
        const fields = Object.hasOwn(specific, row.activity_type) ? specific[row.activity_type] : [];
        if (Number(row.is_followup) === 1) {
            fields.push(["Follow-up", row.is_follow_completed == null ? __("Scheduled")
                : Number(row.is_follow_completed) === 1 ? __("Completed") : __("Pending")]);
            fields.push(["Follow-up date", formatDate(row.follow_up_date)]);
        }
        fields.push(["Recorded by", row.recorded_by]);
        return fields.filter(([, value]) => present(value));
    }

    function renderCard(row, index) {
        const kind = row.activity_type || __("Activity");
        const category = categoryInfo(kind);
        const subject = row.email_subject || row.subject || kind;
        const source = row.source === "marketing" ? "Marketing" : "Sales";
        const sourceClass = row.source === "marketing" ? "marketing" : "sales";
        const details = detailPairs(row);
        return `
            <article class="oa-event" style="--oa-type:${category.color}">
                <div class="oa-event-marker" aria-hidden="true">${icon(category.icon, 20)}</div>
                <details class="oa-event-card">
                    <summary class="oa-summary">
                        <div class="oa-info">
                            <div class="oa-tags">
                                <span class="oa-kind">${esc(kind)}</span>
                                <span class="oa-source-badge ${sourceClass}"><i></i>${tr(source)}</span>
                                ${Number(row.is_followup) === 1 ? `<span class="oa-follow-badge">${icon("clock", 13)}${tr("Follow-up")}</span>` : ""}
                            </div>
                            <div class="oa-subject">${esc(subject)}</div>
                            <div class="oa-meta">
                                <span>${icon("user", 14)}${esc(row.lead_name || row.lead)}</span>
                                ${row.company ? `<span>${icon("building", 14)}${esc(row.company)}</span>` : ""}
                            </div>
                        </div>
                        <div class="oa-event-end">
                            <time title="${esc(formatDate(row.event_date))}">${esc(timeLabel(row.event_date) || formatDate(row.event_date))}</time>
                            <span class="oa-chevron">${icon("chevron", 18)}</span>
                        </div>
                    </summary>
                    <div class="oa-expanded">
                        ${row.description ? `<div class="oa-description">${esc(row.description)}</div>` : ""}
                        ${details.length ? `<div class="oa-detail-grid">
                        ${details.map(([label, value]) => `
                            <div class="oa-detail"><span>${tr(label)}</span><strong>${esc(value)}</strong></div>`).join("")}
                        </div>` : ""}
                        <div class="oa-card-footer">
                            <button type="button" class="oa-open" data-index="${index}">${tr("Open Lead")}${icon("external", 14)}</button>
                        </div>
                    </div>
                </details>
            </article>`;
    }

    function mount(page) {
        const main = page.main?.[0] || page.main;
        const root = document.createElement("div");
        root.className = "oa-root";
        main.replaceChildren(root);

        const state = {
            category: "", source: "all", period: "today", rows: [],
            cursor: null, request: 0, busy: false, lastDay: null
        };

        root.innerHTML = `${STYLE}
            <div class="oa-layout">
                <aside class="oa-rail">
                    <div class="oa-rail-heading">${tr("Activity type")}</div>
                    <nav class="oa-categories" aria-label="${tr("Activity type")}">
                        ${CATEGORIES.map(c => `<button type="button" class="oa-category"
                            data-category="${c.key}" style="--oa-type:${c.color}" aria-pressed="false">
                            <span class="oa-nav-icon">${icon(c.icon, 18)}</span>
                            <span>${tr(c.label)}</span>
                            <span class="oa-nav-arrow">${icon("chevron", 16)}</span>
                        </button>`).join("")}
                    </nav>
                </aside>
                <section class="oa-panel" aria-label="${tr("Activity feed")}">
                    <div class="oa-panel-head">
                        <div class="oa-title-row">
                            <div>
                                <h2 class="oa-heading"></h2>
                                <div class="oa-status" role="status" aria-live="polite"></div>
                            </div>
                            <button type="button" class="oa-btn oa-refresh">${icon("refresh", 16)}<span>${tr("Refresh")}</span></button>
                        </div>
                        <div class="oa-filters">
                            <label>
                                <span>${tr("Source")}</span>
                                <div class="oa-select-wrap">
                                    ${icon("layers", 16)}
                                    <select class="oa-select oa-source">
                                        ${SOURCES.map(([key, label]) => `<option value="${key}">${tr(label)}</option>`).join("")}
                                    </select>
                                    ${icon("chevron", 16)}
                                </div>
                            </label>
                            <label>
                                <span>${tr("Period")}</span>
                                <div class="oa-select-wrap">
                                    ${icon("calendar", 16)}
                                    <select class="oa-select oa-period">
                                        ${PERIODS.map(([key, label]) => `<option value="${key}">${tr(label)}</option>`).join("")}
                                    </select>
                                    ${icon("chevron", 16)}
                                </div>
                            </label>
                            <button type="button" class="oa-expand-all" hidden>${tr("Expand all")}</button>
                        </div>
                    </div>
                    <div class="oa-list" role="region" aria-label="${tr("Activity timeline")}"
                        tabindex="0" aria-busy="false"></div>
                    <div class="oa-footer" hidden>
                        <button type="button" class="oa-btn oa-more">${tr("Load more")}${icon("chevron", 16)}</button>
                    </div>
                </section>
            </div>`;

        const $ = selector => root.querySelector(selector);
        const list = $(".oa-list");
        const setStatus = value => { $(".oa-status").textContent = value; };

        // Fit this page to the viewport without changing Frappe's global layout.
        function fitWorkspace() {
            if (!root.isConnected) {
                window.removeEventListener("resize", fitWorkspace);
                return;
            }
            if (!root.getClientRects().length) return;
            const top = Math.max(0, root.getBoundingClientRect().top);
            const height = Math.max(0, Math.floor(window.innerHeight - top - 12));
            root.style.setProperty("--oa-workspace-height", height + "px");
        }

        window.addEventListener("resize", fitWorkspace);
        requestAnimationFrame(fitWorkspace);

        function syncExpand() {
            const cards = [...list.querySelectorAll("details")];
            const btn = $(".oa-expand-all");
            btn.hidden = !cards.length;
            btn.textContent = cards.length && cards.every(c => c.open) ? __("Collapse all") : __("Expand all");
        }

        function sync() {
            root.querySelectorAll(".oa-category").forEach(btn => {
                const active = btn.dataset.category === state.category;
                btn.classList.toggle("is-active", active);
                btn.setAttribute("aria-pressed", String(active));
            });
            $(".oa-heading").textContent = __(categoryInfo(state.category).label);
            $(".oa-footer").hidden = !state.cursor;
            $(".oa-more").disabled = state.busy;
            $(".oa-refresh").disabled = state.busy;
            list.setAttribute("aria-busy", String(state.busy));
            syncExpand();
        }

        function empty(message, isError = false) {
            list.innerHTML = `<div class="oa-empty">
                <div class="oa-empty-icon">${icon(isError ? "refresh" : "calendar", 28)}</div>
                <strong>${esc(message)}</strong>
                <span>${isError ? tr("Refresh to try again.") : tr("Try another activity type or date range.")}</span>
            </div>`;
        }

        function appendRows(rows, offset) {
            const fragment = document.createDocumentFragment();
            let group = list.lastElementChild;
            let events = group?.classList.contains("oa-day") ? group.querySelector(".oa-events") : null;
            rows.forEach((row, i) => {
                const day = dayKey(row.event_date);
                if (!events || day !== state.lastDay) {
                    group = document.createElement("section");
                    group.className = "oa-day";
                    group.innerHTML = `<div class="oa-day-heading"><span>${esc(dateLabel(day))}</span><span class="oa-day-line"></span></div><div class="oa-events"></div>`;
                    fragment.appendChild(group);
                    events = group.querySelector(".oa-events");
                    state.lastDay = day;
                }
                events.insertAdjacentHTML("beforeend", renderCard(row, offset + i));
            });
            list.appendChild(fragment);
        }

        function showLoading() {
            list.innerHTML = `<div class="oa-loading" aria-hidden="true">
                ${Array.from({length: 3}, () => '<div class="oa-skeleton"><i></i><div><b></b><span></span></div></div>').join("")}
            </div>`;
        }

        async function load(append = false) {
            if (append && (state.busy || !state.cursor)) return;
            const request = ++state.request;
            const cursor = append ? state.cursor : null;
            state.busy = true;
            if (!append) {
                state.rows = [];
                state.cursor = null;
                state.lastDay = null;
                list.scrollTop = 0;
                showLoading();
            }
            setStatus(__("Loading activities..."));
            sync();
            try {
                const response = await frappe.call({
                    method: API,
                    type: "POST",
                    args: {
                        source: state.source,
                        category: state.category,
                        period: state.period,
                        cursor: cursor ? JSON.stringify(cursor) : ""
                    }
                });
                if (request !== state.request) return;
                const data = response.message;
                if (!data || !Array.isArray(data.rows)) throw new Error("Invalid activity response.");

                const offset = state.rows.length;
                state.rows.push(...data.rows);
                state.cursor = data.cursor || null;
                if (!append) list.replaceChildren();

                if (state.rows.length) {
                    appendRows(data.rows, offset);
                    setStatus(__("{0} activities loaded", [state.rows.length]));
                } else {
                    empty(__("No activities found"));
                    setStatus(__("0 activities loaded"));
                }
            } catch (error) {
                if (request !== state.request) return;
                console.error("Overall Activity API error:", error);
                state.rows = [];
                state.cursor = null;
                state.lastDay = null;
                empty(__("Unable to load activities"), true);
                setStatus(__("Activity request failed"));
            } finally {
                if (request === state.request) {
                    state.busy = false;
                    sync();
                }
            }
        }

        root.addEventListener("click", event => {
            const btn = event.target.closest("button");
            if (!btn || !root.contains(btn)) return;
            if (btn.matches(".oa-category")) {
                if (state.category !== btn.dataset.category) {
                    state.category = btn.dataset.category;
                    load();
                }
            } else if (btn.matches(".oa-refresh")) {
                load();
            } else if (btn.matches(".oa-more")) {
                load(true);
            } else if (btn.matches(".oa-open")) {
                const row = state.rows[Number(btn.dataset.index)];
                if (row?.lead) frappe.set_route("Form", "Lead", row.lead);
            } else if (btn.matches(".oa-expand-all")) {
                const cards = [...list.querySelectorAll("details")];
                const expand = !cards.every(card => card.open);
                cards.forEach(card => { card.open = expand; });
                syncExpand();
            }
        });

        root.addEventListener("change", event => {
            if (event.target.matches(".oa-source")) {
                state.source = event.target.value;
                load();
            } else if (event.target.matches(".oa-period")) {
                state.period = event.target.value;
                load();
            }
        });

        list.addEventListener("toggle", syncExpand, true);

        return {
            fit: () => requestAnimationFrame(fitWorkspace),
            reload: () => {
                requestAnimationFrame(fitWorkspace);
                return load();
            }
        };
    }

    const STYLE = `<style>
        .oa-root {
            --oa-bg: #f3f6f9;
            --oa-surface: #ffffff;
            --oa-text: #172638;
            --oa-muted: #64748b;
            --oa-border: #e2e8f0;
            --oa-soft: #f6f8fb;
            --oa-brand: #0b817a;
            --oa-active: #e8f5f3;
            --oa-hover: #f1f5f9;
            background: var(--oa-bg);
            color: var(--oa-text);
            padding: 24px clamp(12px, 2vw, 32px) 16px;
            height: var(--oa-workspace-height, calc(100vh - 80px));
            min-height: 0;
            overflow: hidden;
            font-size: 13px;
            box-sizing: border-box;
        }
        [data-theme="dark"] .oa-root {
            --oa-bg: #151b23; --oa-surface: #1e2630; --oa-text: #edf2f7;
            --oa-muted: #a9b6c6; --oa-border: #354252; --oa-soft: #222e39;
            --oa-brand: #5eead4; --oa-active: #153c3b; --oa-hover: #293644;
        }
        [data-theme="dark"] .oa-root .oa-nav-icon,
        [data-theme="dark"] .oa-root .oa-event-marker,
        [data-theme="dark"] .oa-root .oa-kind {
            color: color-mix(in srgb, var(--oa-type) 60%, white);
        }
        [data-theme="dark"] .oa-root .oa-follow-badge { color: #fbbf24; }
        .oa-root *, .oa-root *::before, .oa-root *::after { box-sizing: border-box; }
        .oa-root [hidden] { display: none !important; }
        .oa-root button, .oa-root select { font: inherit; }
        .oa-root button { cursor: pointer; }
        .oa-root button:disabled { opacity: .55; cursor: wait; }
        .oa-root button:focus-visible, .oa-root summary:focus-visible, .oa-root select:focus-visible {
            outline: 2px solid var(--oa-brand); outline-offset: 3px;
        }
        .oa-root svg { flex-shrink: 0; vertical-align: middle; }
        .oa-layout {
            max-width: 1440px; margin: 0 auto;
            display: grid; grid-template-columns: 226px minmax(0, 1fr);
            grid-template-rows: minmax(0, 1fr);
            height: 100%; min-height: 0;
            align-items: start; gap: 22px;
        }
        .oa-rail, .oa-panel {
            background: var(--oa-surface); border: 1px solid var(--oa-border);
            border-radius: 14px; min-width: 0; box-shadow: 0 2px 8px #0f172a05;
        }
        .oa-rail {
            padding: 14px 10px;
            max-height: 100%; min-height: 0;
            overflow-y: auto;
            overscroll-behavior-y: contain;
        }
        .oa-panel {
            display: flex; flex-direction: column;
            height: 100%; min-height: 0; overflow: hidden;
        }
        .oa-rail-heading {
            padding: 7px 12px 13px; color: var(--oa-muted);
            font-weight: 600; font-size: 12px;
        }
        .oa-categories { display: grid; gap: 4px; }
        .oa-category {
            position: relative; display: flex; width: 100%; align-items: center;
            gap: 11px; padding: 10px 11px; border: 0;
            border-radius: 8px; background: transparent; text-align: left;
            color: var(--oa-text); min-height: 43px; font-weight: 500;
        }
        .oa-category:hover { background: var(--oa-hover); }
        .oa-category.is-active { background: var(--oa-active); color: var(--oa-brand); font-weight: 650; }
        .oa-category.is-active::before {
            content: ""; position: absolute; left: 0; top: 10px; bottom: 10px;
            width: 3px; border-radius: 3px; background: var(--oa-brand);
        }
        .oa-nav-icon { display: grid; place-items: center; width: 24px; min-width: 24px; color: var(--oa-type); }
        .oa-nav-arrow { margin-left: auto; color: var(--oa-muted); transform: rotate(-90deg); opacity: 0; }
        .oa-category.is-active .oa-nav-arrow { opacity: 1; color: var(--oa-brand); }
        .oa-panel-head {
            flex: 0 0 auto;
            padding: 22px 24px 17px;
            border-bottom: 1px solid var(--oa-border);
            background: var(--oa-surface);
        }
        .oa-title-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-bottom: 21px; }
        .oa-heading { font-size: 21px; line-height: 1.3; font-weight: 700; margin: 0 0 5px; letter-spacing: -.35px; color: var(--oa-text); }
        .oa-status { font-size: 12px; color: var(--oa-muted); min-height: 18px; }
        .oa-btn {
            display: inline-flex; align-items: center; justify-content: center; gap: 7px;
            background: var(--oa-surface); color: var(--oa-text); border: 1px solid var(--oa-border);
            padding: 8px 13px; min-height: 36px; border-radius: 8px; font-weight: 550;
        }
        .oa-btn:hover:not(:disabled) { background: var(--oa-hover); border-color: #9baabd; }
        .oa-refresh svg { color: var(--oa-brand); }
        .oa-filters { display: flex; flex-wrap: wrap; align-items: end; gap: 14px; }
        .oa-filters label { display: grid; gap: 5px; margin: 0; color: var(--oa-muted); font-weight: 550; font-size: 11px; }
        .oa-select-wrap {
            display: flex; align-items: center; gap: 8px; position: relative;
            background: var(--oa-soft); border: 1px solid var(--oa-border);
            border-radius: 8px; padding: 0 10px; color: var(--oa-muted);
        }
        .oa-select-wrap > svg:last-child { pointer-events: none; position: absolute; right: 9px; }
        .oa-select {
            appearance: none; border: 0; outline: 0; background: transparent;
            min-height: 37px; color: var(--oa-text); padding: 0 22px 0 0;
            cursor: pointer; min-width: 154px; width: 100%; font-size: 13px; font-weight: 500;
        }
        .oa-select option { background: var(--oa-surface); color: var(--oa-text); }
        .oa-expand-all {
            margin-left: auto; border: 0; color: var(--oa-brand); background: none;
            min-height: 37px; padding: 5px 0; font-weight: 600; white-space: nowrap;
        }
        .oa-expand-all:hover { text-decoration: underline; }
        .oa-list {
            flex: 1 1 0; min-height: 0;
            padding: 4px 24px 22px;
            overflow-y: auto; overflow-x: hidden;
            overscroll-behavior-y: contain;
            scrollbar-gutter: stable;
        }
        .oa-list:focus-visible {
            outline: 2px solid var(--oa-brand); outline-offset: -2px;
        }
        .oa-day { margin-top: 19px; }
        .oa-day-heading {
            display: flex; align-items: center; gap: 13px; margin-bottom: 14px;
            color: var(--oa-muted); font-weight: 600; font-size: 12px;
        }
        .oa-day-line { height: 1px; background: var(--oa-border); flex: 1; }
        .oa-events { display: grid; gap: 11px; position: relative; }
        .oa-events::before {
            content: ""; position: absolute; top: 20px; bottom: 25px; left: 20px;
            width: 1px; background: var(--oa-border);
        }
        .oa-event {
            position: relative; display: grid; grid-template-columns: 40px minmax(0, 1fr);
            gap: 13px; align-items: start;
        }
        .oa-event-marker {
            display: grid; place-items: center; width: 40px; height: 40px;
            margin-top: 17px; border-radius: 12px; color: var(--oa-type);
            border: 1px solid var(--oa-border); background: var(--oa-soft);
            background: color-mix(in srgb, var(--oa-type) 9%, var(--oa-surface));
            border-color: color-mix(in srgb, var(--oa-type) 20%, var(--oa-border));
            z-index: 1;
        }
        .oa-event-card { min-width: 0; overflow: hidden; border: 1px solid var(--oa-border); border-radius: 11px; background: var(--oa-surface); }
        .oa-event-card:hover { border-color: #bac8d6; }
        .oa-event-card[open] { border-color: color-mix(in srgb, var(--oa-type) 40%, var(--oa-border)); }
        .oa-summary {
            display: flex; align-items: center; justify-content: space-between; gap: 14px;
            padding: 14px 16px; cursor: pointer; list-style: none; min-width: 0;
        }
        .oa-summary:hover { background: var(--oa-soft); }
        .oa-summary::-webkit-details-marker { display: none; }
        .oa-info { flex: 1 1 auto; min-width: 0; }
        .oa-tags { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; margin-bottom: 5px; }
        .oa-kind, .oa-source-badge, .oa-follow-badge {
            display: inline-flex; align-items: center; gap: 4px; min-height: 21px;
            padding: 2px 7px; font-size: 10.5px; line-height: 1.2; border-radius: 5px; font-weight: 600;
        }
        .oa-kind { color: var(--oa-type); background: var(--oa-soft);
            background: color-mix(in srgb, var(--oa-type) 9%, var(--oa-surface)); }
        .oa-source-badge { color: var(--oa-muted); border: 1px solid var(--oa-border); }
        .oa-source-badge i { width: 6px; height: 6px; border-radius: 50%; background: #10a393; }
        .oa-source-badge.marketing i { background: #9163ce; }
        .oa-follow-badge { color: #b45309; background: var(--oa-soft); }
        .oa-subject { font-size: 14px; line-height: 1.45; font-weight: 650; color: var(--oa-text); overflow-wrap: anywhere; }
        .oa-meta { display: flex; flex-wrap: wrap; gap: 5px 14px; margin-top: 6px; color: var(--oa-muted); font-size: 12px; }
        .oa-meta span { display: flex; align-items: center; gap: 5px; min-width: 0; overflow-wrap: anywhere; }
        .oa-meta svg { opacity: .72; }
        .oa-event-end { display: flex; align-items: center; flex: 0 0 auto; gap: 12px; color: var(--oa-muted); }
        .oa-event-end time { white-space: nowrap; font-size: 11px; font-variant-numeric: tabular-nums; }
        .oa-chevron { display: grid; place-items: center; width: 27px; height: 27px; border: 1px solid var(--oa-border); border-radius: 7px; }
        .oa-event-card[open] .oa-chevron svg { transform: rotate(180deg); }
        .oa-expanded { padding: 15px 16px 12px; background: var(--oa-soft); border-top: 1px solid var(--oa-border); }
        .oa-description { line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; margin-bottom: 14px; color: var(--oa-text); }
        .oa-detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 13px 20px; }
        .oa-detail { display: grid; gap: 4px; min-width: 0; }
        .oa-detail span { color: var(--oa-muted); font-size: 11px; }
        .oa-detail strong { font-size: 12px; color: var(--oa-text); font-weight: 550; overflow-wrap: anywhere; }
        .oa-card-footer { display: flex; justify-content: flex-end; padding-top: 12px; }
        .oa-open { display: inline-flex; align-items: center; gap: 7px; background: var(--oa-surface); color: var(--oa-brand);
            border: 1px solid var(--oa-border); border-radius: 7px; padding: 7px 11px; font-size: 12px; font-weight: 600; }
        .oa-open:hover { background: var(--oa-active); }
        .oa-footer {
            display: flex; justify-content: center; flex: 0 0 auto;
            padding: 10px 24px 12px;
            border-top: 1px solid var(--oa-border);
            background: var(--oa-surface);
        }
        .oa-empty {
            display: grid; justify-items: center; align-content: center;
            min-height: 100%; text-align: center; gap: 8px;
            padding: 24px 15px; color: var(--oa-muted);
        }
        .oa-empty strong { color: var(--oa-text); font-size: 15px; }
        .oa-empty-icon { display: grid; place-items: center; background: var(--oa-soft); color: var(--oa-brand); border-radius: 16px; width: 56px; height: 56px; margin-bottom: 6px; }
        .oa-loading { display: grid; gap: 12px; margin-top: 28px; }
        .oa-skeleton { display: flex; gap: 13px; align-items: center; padding: 15px 8px; }
        .oa-skeleton > i, .oa-skeleton b, .oa-skeleton span { display: block; background: var(--oa-border); border-radius: 6px; animation: oa-pulse 1.3s ease-in-out infinite alternate; }
        .oa-skeleton > i { width: 40px; height: 40px; flex: 0 0 40px; }
        .oa-skeleton > div { flex: 1; display: grid; gap: 9px; }
        .oa-skeleton b { width: 42%; height: 13px; }
        .oa-skeleton span { width: 65%; height: 10px; }
        @keyframes oa-pulse { to { opacity: .45; } }
        @media (prefers-reduced-motion: reduce) { .oa-root * { animation: none !important; } }
        @media (max-width: 1050px) {
            .oa-layout {
                grid-template-columns: minmax(0, 1fr);
                grid-template-rows: auto minmax(0, 1fr); gap: 14px;
            }
            .oa-rail { padding: 10px; }
            .oa-rail-heading { display: none; }
            .oa-categories { display: flex; overflow-x: auto; gap: 5px; }
            .oa-category { width: auto; flex: 0 0 auto; white-space: nowrap; min-height: 39px; padding: 7px 10px; gap: 6px; }
            .oa-category.is-active::before, .oa-nav-arrow { display: none; }
        }
        @media (max-width: 620px) {
            .oa-root { padding: 12px 8px 24px; }
            .oa-panel-head { padding: 15px 12px; }
            .oa-title-row { margin-bottom: 15px; }
            .oa-heading { font-size: 18px; }
            .oa-filters { gap: 10px; align-items: stretch; }
            .oa-filters label { flex: 1 1 140px; }
            .oa-select { min-width: 0; }
            .oa-expand-all { flex: 0 0 auto; margin-left: auto; min-height: 26px; }
            .oa-list { padding: 0 10px 15px; }
            .oa-day-heading { font-size: 11px; }
            .oa-event { gap: 8px; grid-template-columns: 30px minmax(0, 1fr); }
            .oa-event-marker { width: 30px; height: 30px; border-radius: 8px; margin-top: 14px; }
            .oa-event-marker svg { width: 17px; height: 17px; }
            .oa-events::before { left: 15px; }
            .oa-summary { padding: 11px; align-items: flex-start; gap: 7px; }
            .oa-event-end { flex-direction: column; align-items: flex-end; gap: 8px; }
            .oa-event-end time { font-size: 10px; white-space: normal; text-align: right; }
            .oa-subject { font-size: 13px; }
            .oa-meta { font-size: 11px; gap: 4px 10px; }
            .oa-expanded { padding: 12px; }
            .oa-detail-grid { grid-template-columns: 1fr; }
        }
    </style>`;

    frappe.pages["overall-activity"].on_page_load = function (wrapper) {
        const page = frappe.ui.make_app_page({
            parent: wrapper,
            title: __("Overall Activity"),
            single_column: true
        });
        wrapper.overallActivity = mount(page);
        wrapper.overallActivity.reload();
    };

    frappe.pages["overall-activity"].on_page_show = function (wrapper) {
        if (!wrapper.overallActivity) return;
        wrapper.overallActivity.fit();
        if (wrapper._overallActivityShown) wrapper.overallActivity.reload();
        wrapper._overallActivityShown = true;
    };
})();
 