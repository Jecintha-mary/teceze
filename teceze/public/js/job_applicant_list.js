(function () {
    const existing = frappe.listview_settings["Job Applicant"] || {};
    const original_onload = existing.onload;

    const BULK_UPLOAD_ROLES = ["Recruiter", "Recruiter Lead"];

    function can_bulk_upload() {
        return BULK_UPLOAD_ROLES.some(role => frappe.user.has_role(role));
    }
    function open_data_import() {
        frappe.new_doc("Data Import", {
            reference_doctype: "Job Applicant",
            import_type: "Insert New Records"
        });
    }

    const RESUME_PARSE_API = "teceze.teceze.overrides.resume_parser.parse_resume";
    const RESUME_CREATE_API = "teceze.teceze.overrides.resume_parser.create_applicant_from_resume";

    /* ======================================================================
       RESUME UPLOAD  (upload -> parse -> dialog -> save)
       ====================================================================== */

    // Child doctype definitions are loaded ONCE and cached (speed).
    let child_meta_promise = null;
    function load_child_meta() {
        if (!child_meta_promise) {
            child_meta_promise = Promise.all(
                ["Education", "Work Experience"].map(
                    dt => new Promise(resolve => frappe.model.with_doctype(dt, resolve))
                )
            );
        }
        return child_meta_promise;
    }

    // Builds grid columns from the real child doctype (no duplicated options)
    function table_fields(doctype, list_cols) {
        return frappe.get_meta(doctype).fields
            .filter(df => !frappe.model.no_value_type.includes(df.fieldtype))
            .map(df => ({
                fieldname: df.fieldname,
                fieldtype: df.fieldtype,
                label: df.label,
                options: df.options,
                in_list_view: list_cols[df.fieldname] ? 1 : 0,
                columns: list_cols[df.fieldname] || 0
            }));
    }

    // Step 1: choose / upload the resume file
    function open_resume_upload(listview) {
        // Start loading child doctype meta while the user picks the file
        load_child_meta();

        new frappe.ui.FileUploader({
            allow_multiple: false,
            disable_file_browser: true,
            restrictions: {
                allowed_file_types: [".pdf", ".doc", ".docx"]
            },
            on_success(file_doc) {
                parse_resume_and_open_dialog(listview, file_doc.file_url);
            }
        });
    }

    // Step 2: server parses the resume (in parallel with meta loading), then open dialog
    async function parse_resume_and_open_dialog(listview, file_url) {
        let fields = {};

        try {
            const [r] = await Promise.all([
                frappe.call({
                    method: RESUME_PARSE_API,
                    args: { file_url: file_url },
                    freeze: true,
                    freeze_message: __("Reading resume...")
                }),
                load_child_meta()
            ]);

            const result = r.message || {};

            if (result.error) {
                // Not fatal: dialog still opens, user types manually
                frappe.show_alert({ message: result.error, indicator: "orange" }, 7);
            }

            fields = result.fields || {};
        } catch (e) {
            console.error("Resume parse error:", e);
            frappe.show_alert({
                message: __("Could not read the resume. Please fill the details manually."),
                indicator: "orange"
            }, 7);
            await load_child_meta();
        }

        show_resume_dialog(listview, file_url, fields);
    }

    // Step 3: dialog with pre-filled details, Save creates the record
    function show_resume_dialog(listview, file_url, f) {
        const work_rows = (f.work_history || []).map(r => ({ ...r }));
        const edu_rows = (f.education_details || []).map(r => ({ ...r }));

        const d = new frappe.ui.Dialog({
            title: __("New Job Applicant from Resume"),
            size: "extra-large",
            fields: [
                {
                    fieldname: "job_title",
                    fieldtype: "Link",
                    options: "Job Opening",
                    label: __("Job Opening"),
                    get_query: () => ({ filters: { status: "In Progress" } }),
                    change() {
                        const opening = d.get_value("job_title");
                        if (!opening) return;

                        frappe.db.get_value("Job Opening", opening, "custom_work_type")
                            .then(r => {
                                const work_type = r.message && r.message.custom_work_type;
                                if (work_type) d.set_value("custom_work_type", work_type);
                            });
                    }
                },
                {
                    fieldname: "custom_work_type",
                    fieldtype: "Select",
                    label: __("Work Type"),
                    options: "\nInternal\nExternal",
                    reqd: 1
                },
                {
                    fieldname: "applicant_name",
                    fieldtype: "Data",
                    label: __("Full Name"),
                    reqd: 1,
                    default: f.applicant_name || ""
                },
                {
                    fieldname: "email_id",
                    fieldtype: "Data",
                    options: "Email",
                    label: __("Email Address"),
                    reqd: 1,
                    default: f.email_id || ""
                },

                { fieldtype: "Column Break" },

                {
                    fieldname: "country",
                    fieldtype: "Link",
                    options: "Country",
                    label: __("Country"),
                    default: f.country || ""
                },
                {
                    fieldname: "custom_mobile_number",
                    fieldtype: "Data",
                    label: __("Mobile Number"),
                    reqd: 1,
                    default: f.mobile_number || "",
                    description: __("Format: +91-9876543210 (country code, then number)")
                },
                {
                    fieldname: "link",
                    fieldtype: "Data",
                    label: __("LinkedIn / Portfolio Link"),
                    default: f.link || ""
                },
                {
                    fieldname: "custom_work_experience",
                    fieldtype: "Select",
                    label: __("Work Experience"),
                    options: "\nFresher\n0-2 years\n2-4 years\n4-5 years\n5+ years\n10+ years",
                    default: f.work_experience || ""
                },

                { fieldtype: "Section Break", label: __("Resume & Skills") },

                {
                    fieldname: "resume_attachment",
                    fieldtype: "Attach",
                    label: __("Resume"),
                    reqd: 1,
                    default: file_url
                },
                {
                    fieldname: "skills",
                    fieldtype: "Small Text",
                    label: __("Skill Set"),
                    default: f.skills || ""
                },

                { fieldtype: "Section Break", label: __("Work History") },
                {
                    fieldname: "work_history",
                    fieldtype: "Table",
                    label: __("Work History"),
                    data: work_rows,
                    get_data: () => work_rows,
                    fields: table_fields("Work Experience", {
                        title: 3, company: 2, start_date: 2, end_date: 2, currently_working: 1
                    })
                },

                { fieldtype: "Section Break", label: __("Education") },
                {
                    fieldname: "education_details",
                    fieldtype: "Table",
                    label: __("Education"),
                    data: edu_rows,
                    get_data: () => edu_rows,
                    fields: table_fields("Education", {
                        institution_name: 3, degree: 3, field_of_study: 2, grade: 1, end_date: 1
                    })
                }
            ],
            primary_action_label: __("Save"),
            primary_action(values) {
                d.disable_primary_action();

                frappe.call({
                    method: RESUME_CREATE_API,
                    args: { data: values },
                    freeze: true,
                    freeze_message: __("Saving applicant..."),
                    callback(r) {
                        const name = r.message && r.message.name;

                        d.hide();
                        listview.refresh();

                        // Refresh the cards on top
                        if (typeof listview.__reload_dashboard === "function") {
                            listview.__reload_dashboard();
                        }

                        frappe.show_alert({
                            message: name
                                ? __("Job Applicant created: {0}", [
                                    `<a href="/app/job-applicant/${encodeURIComponent(name)}">${frappe.utils.escape_html(name)}</a>`
                                ])
                                : __("Job Applicant created"),
                            indicator: "green"
                        }, 7);
                    },
                    error() {
                        // Server validation message is already shown by Frappe
                        d.enable_primary_action();
                    }
                });
            }
        });

        d.show();
    }

    function show_bulk_report(report) {
        report = report || {};
        const esc = frappe.utils.escape_html;

        const details = (report.details || []).map(x => `
            <tr>
                <td>${esc(x.file)}</td>
                <td>${esc(x.status)}</td>
                <td>${esc(x.message)}</td>
            </tr>
        `).join("");

        frappe.msgprint({
            title: __("Bulk Upload Summary"),
            wide: true,
            message: `
                <div style="display:flex;gap:14px;flex-wrap:wrap;margin-bottom:12px">
                    <div><b>Total Uploaded:</b> ${report.total || 0}</div>
                    <div><b>Created:</b> ${report.created || 0}</div>
                    <div><b>Duplicates:</b> ${report.duplicate || 0}</div>
                    <div><b>Failed:</b> ${report.failed || 0}</div>
                    <div><b>Manual Review:</b> ${report.review || 0}</div>
                </div>
                <div class="bu-table-wrap">
                    <table class="bu-table">
                        <thead><tr><th>File</th><th>Result</th><th>Message</th></tr></thead>
                        <tbody>${details}</tbody>
                    </table>
                </div>
            `
        });
    }

    /* ======================================================================
       LIST VIEW SETTINGS  (formatters + onload: buttons + dashboard cards)
       ====================================================================== */

    frappe.listview_settings["Job Applicant"] = Object.assign(existing, {
        formatters: {
            custom_ats_score(value, df) {
                const score = flt(value);
                const width = Math.min(Math.max(Math.round(score), 0), 100);

                return `<div class="flex align-center justify-end" style="gap: 8px;"
            title="${__(df.label)}: ${format_number(score, null, 2)}%">
            <div class="progress" style="margin: 0; flex: 1; height: 6px;">
                <div class="progress-bar progress-bar-success" style="width: ${width}%;"></div>
            </div>
            <span>${format_number(score, null, 2)}%</span>
        </div>`;
            },

            custom_work_type(value) {
                if (!value) return "";

                const colors = {
                    Internal: "#2563eb",
                    External: "#16a34a"
                };

                const color = colors[value];
                if (!color) return frappe.utils.escape_html(value);

                return `<span style="
            background: ${color}18;
            color: ${color};
            padding: 4px 10px;
            border-radius: 12px;
            font-weight: 600;
        ">${frappe.utils.escape_html(value)}</span>`;
            }
        },

        onload: function (listview) {
            if (typeof original_onload === "function") original_onload(listview);
            if (can_bulk_upload() && !listview.__bulk_upload_added) {
                listview.__bulk_upload_added = true;

                const $btn = listview.page.add_inner_button(
                    __("+ Bulk Upload"),
                    open_data_import
                );

                $btn.css({
                    background: "linear-gradient(135deg, #12a091 0%, #22489f 100%)",
                    color: "#fff",
                    border: "none"
                });
                const $resume_btn = listview.page.add_inner_button(
                    __("Upload Resume"),
                    () => open_resume_upload(listview)
                );

                $resume_btn.css({
                    background: "linear-gradient(135deg, #12a091 0%, #22489f 100%)",
                    color: "#fff",
                    border: "none"
                });

                // Past imports of Job Applicant
                // listview.page.add_inner_button(__("Import History"), () => {
                //     frappe.set_route("List", "Data Import", {
                //         reference_doctype: "Job Applicant"
                //     });
                // });
            }


            const page_main = listview.page.main;
            if (page_main.find(".ja-dashboard").length) return;
            const ICONS = {
                layers: '<path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
                user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
                link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
                clip: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
                star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
                mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
                file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
                shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
                check: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
                xcircle: '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>',
                pause: '<circle cx="12" cy="12" r="10"/><line x1="10" y1="15" x2="10" y2="9"/><line x1="14" y1="15" x2="14" y2="9"/>',
                left: '<polyline points="15 18 9 12 15 6"/>',
                right: '<polyline points="9 18 15 12 9 6"/>'
            };

            // Pipeline order (lowercase). Unknown statuses go to the end.
            const ORDER = [
                "open", "associated", "interview scheduled", "interview selected",
                "interview rejected", "shortlist", "rejected",
                "offer request sent to hr", "sent for support doc",
                "offer sent to candidate", "bgv processed", "bgv procressed",
                "bgv on hold", "bgv failed", "offer accepted", "offer rejected",
                "joined", "no show"
            ];

            // Colour/icon by status text, so new statuses still look right
            function meta_for(status) {
                const s = String(status || "").toLowerCase();
                if (/reject|failed|no show/.test(s)) return { color: "#ef4444", icon: "xcircle" };
                if (/hold/.test(s)) return { color: "#f59e0b", icon: "pause" };
                if (/^joined/.test(s)) return { color: "#22c55e", icon: "check" };
                if (/offer accepted/.test(s)) return { color: "#10b981", icon: "shield" };
                if (/bgv/.test(s)) return { color: "#0ea5e9", icon: "shield" };
                if (/offer sent/.test(s)) return { color: "#f59e0b", icon: "mail" };
                if (/offer request/.test(s)) return { color: "#8b5cf6", icon: "mail" };
                if (/support doc/.test(s)) return { color: "#f59e0b", icon: "file" };
                if (/shortlist/.test(s)) return { color: "#10b981", icon: "star" };
                if (/interview/.test(s)) return { color: "#8b5cf6", icon: "clip" };
                if (/associated/.test(s)) return { color: "#06b6d4", icon: "link" };
                if (/^open/.test(s)) return { color: "#3b82f6", icon: "user" };
                return { color: "#64748b", icon: "user" };
            }

            function sort_index(status) {
                const i = ORDER.indexOf(String(status).toLowerCase());
                return i === -1 ? 999 : i;
            }

            // ------------------------------------------------------
            // CSS
            // ------------------------------------------------------
            if (!document.getElementById("ja-dashboard-styles")) {
                const style = document.createElement("style");
                style.id = "ja-dashboard-styles";
                style.textContent = `
                    .ja-dashboard { margin:14px 11px 22px }
                    .ja-header { display:flex; align-items:flex-end; justify-content:space-between; margin-bottom:12px; }
                    .ja-header h4 { font-size:17px; font-weight:700; margin:0 0 3px; color:var(--heading-color); letter-spacing:-0.01em; }
                    .ja-header p { font-size:12px; color:var(--text-muted); margin:0; }
                    .ja-actions { display:flex; align-items:center; gap:8px; }
                    .ja-clear { font-size:12px; font-weight:600; color:var(--primary); cursor:pointer; display:none; margin-right:4px; }
                    .ja-clear:hover { text-decoration:underline; }
                    .ja-nav {
                        width:28px; height:28px; border-radius:9px; cursor:pointer; display:grid; place-items:center;
                        background:var(--card-bg); color:var(--text-muted); border:1px solid var(--border-color); transition:all .2s ease;
                    }
                    .ja-nav:hover { color:var(--primary); border-color:var(--primary); }
                    .ja-nav svg { width:14px; height:14px; fill:none; stroke:currentColor; stroke-width:2.4; stroke-linecap:round; stroke-linejoin:round; }

                    .ja-grid {
                        display:flex; flex-wrap:nowrap; gap:12px; overflow-x:auto; overflow-y:hidden;
                        padding:8px 4px 16px; scroll-snap-type:x proximity; scroll-behavior:smooth; scrollbar-width:thin;
                    }
                    .ja-grid::-webkit-scrollbar { height:6px; }
                    .ja-grid::-webkit-scrollbar-thumb { background:var(--border-color); border-radius:999px; }

                    .ja-card {
                        --c:#3b82f6; flex:0 0 250px; min-height:88px;
                        display:grid; grid-template-columns:42px minmax(0,1fr); column-gap:14px; align-items:center;
                        position:relative; overflow:hidden; isolation:isolate;
                        border-radius:12px; padding:14px 16px 14px 20px; cursor:pointer; scroll-snap-align:start;
                        border:1px solid color-mix(in srgb, var(--c) 24%, var(--border-color));
                        box-shadow:0 1px 2px rgba(15,23,42,.04);
                        transition:transform .25s cubic-bezier(.2,.8,.2,1), box-shadow .25s ease, border-color .25s ease;
                        animation:ja-rise .45s cubic-bezier(.2,.8,.2,1) both;
                    }
                    .ja-card::before {
                        content:""; position:absolute; inset:0 auto 0 0; width:4px;
                        background:linear-gradient(180deg, var(--c), color-mix(in srgb, var(--c) 35%, transparent));
                    }
                    .ja-card:hover { transform:translateY(-2px); border-color:var(--c);
                        box-shadow:0 10px 22px -10px color-mix(in srgb, var(--c) 45%, transparent); }
                    .ja-card.active { border-color:var(--c);
                        box-shadow:0 0 0 2px color-mix(in srgb, var(--c) 35%, transparent),
                                   0 10px 22px -10px color-mix(in srgb, var(--c) 50%, transparent); }

                    .ja-icon {
                        grid-column:1; grid-row:1 / span 4; align-self:center;
                        width:42px; height:42px; border-radius:12px; display:grid; place-items:center;
                        background:color-mix(in srgb, var(--c) 16%, transparent); color:var(--c);
                    }
                    .ja-icon svg { width:20px; height:20px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }

                    .ja-label { grid-column:2; grid-row:1; font-size:10.5px; font-weight:600; text-transform:uppercase;
                        letter-spacing:.06em; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
                    .ja-count { grid-column:2; grid-row:2; justify-self:start; font-size:24px; line-height:1.1; font-weight:800;
                        margin:4px 0 2px; color:var(--heading-color); font-variant-numeric:tabular-nums; letter-spacing:-0.02em; }
                    .ja-bar { grid-column:2; grid-row:3; height:4px; border-radius:999px; margin-top:6px; overflow:hidden;
                        background:color-mix(in srgb, var(--c) 14%, transparent); }
                    .ja-bar > span { display:block; height:100%; border-radius:999px; width:0;
                        background:linear-gradient(90deg, var(--c), color-mix(in srgb, var(--c) 60%, #fff));
                        transition:width .9s cubic-bezier(.2,.8,.2,1); }
                    .ja-foot { grid-column:2; grid-row:4; font-size:10px; color:var(--text-muted); margin-top:4px; }

                    @keyframes ja-rise { from { opacity:0; transform:translateY(10px); } to { opacity:1; transform:none; } }
                    .ja-loading { opacity:.5; pointer-events:none; }
                    .ja-error { color:var(--text-muted); font-size:12px; margin-top:4px; }
                `;
                document.head.appendChild(style);
            }

            // ------------------------------------------------------
            // SKELETON
            // ------------------------------------------------------
            const svg = name => `<svg viewBox="0 0 24 24">${ICONS[name]}</svg>`;

            const dashboard = $(`
                <div class="ja-dashboard">
                    <div class="ja-header">
                        <div>
                            <h4>${__("Applicant Overview")}</h4>
                            <p>${__("Monitor and track your applicant pipeline")}</p>
                        </div>
                        <div class="ja-actions">
                            <a class="ja-clear">${__("Clear filter")}</a>
                            <div class="ja-nav ja-prev">${svg("left")}</div>
                            <div class="ja-nav ja-next">${svg("right")}</div>
                        </div>
                    </div>
                    <div class="ja-grid"></div>
                </div>
            `);

            page_main.prepend(dashboard);
            const grid = dashboard.find(".ja-grid");

            dashboard.on("click", ".ja-prev", () => grid[0].scrollBy({ left: -340, behavior: "smooth" }));
            dashboard.on("click", ".ja-next", () => grid[0].scrollBy({ left: 340, behavior: "smooth" }));

            // ------------------------------------------------------
            // HELPERS
            // ------------------------------------------------------
            function animate_count(el, to) {
                const duration = 700, start = performance.now();
                function frame(now) {
                    const p = Math.min((now - start) / duration, 1);
                    el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))).toLocaleString();
                    if (p < 1) requestAnimationFrame(frame);
                }
                requestAnimationFrame(frame);
            }

            function card_html(c, i) {
                return `
                    <div class="ja-card" data-type="${c.type}" data-key="${frappe.utils.escape_html(c.key)}"
                         style="--c:${c.color}; animation-delay:${i * 45}ms">
                        <div class="ja-icon">${svg(c.icon)}</div>
                        <div class="ja-label">${frappe.utils.escape_html(__(c.label))}</div>
                        <div class="ja-count" data-to="${c.count}">0</div>
                        <div class="ja-bar"><span data-w="${c.pct}"></span></div>
                        <div class="ja-foot">${c.pct}% ${__("of total")}</div>
                    </div>`;
            }

            // ------------------------------------------------------
            // RENDER (only statuses with count > 0)
            // ------------------------------------------------------
            function render(data) {
                const total = data.total || 0;
                const statuses = data.statuses || {};
                const cards = [];

                if (total > 0) {
                    cards.push({
                        type: "all", key: "ALL", label: "Total Applicants",
                        count: total, color: "#6366f1", icon: "layers", pct: 100
                    });
                }

                Object.keys(statuses)
                    .filter(s => statuses[s] > 0)
                    .sort((a, b) => sort_index(a) - sort_index(b))
                    .forEach(s => {
                        const m = meta_for(s);
                        cards.push({
                            type: "status", key: s, label: s, count: statuses[s],
                            color: m.color, icon: m.icon,
                            pct: total ? Math.round((statuses[s] / total) * 100) : 0
                        });
                    });

                grid.html(cards.map(card_html).join(""));

                grid.find(".ja-count").each(function () {
                    animate_count(this, parseInt($(this).attr("data-to"), 10));
                });
                requestAnimationFrame(() => {
                    grid.find(".ja-bar > span").each(function () {
                        $(this).css("width", $(this).attr("data-w") + "%");
                    });
                });
            }

            // ------------------------------------------------------
            // LOAD DATA
            // ------------------------------------------------------
            function load_dashboard() {
                dashboard.addClass("ja-loading");
                // Standard Frappe API: group Job Applicants by status and count.
                // No custom Python needed. User permissions are respected.
                frappe.call({
                    method: "teceze.teceze.overrides.job_applicant.get_applicant_status_counts",

                    callback: function (r) {
                        dashboard.removeClass("ja-loading");

                        const rows = r.message || [];
                        const statuses = {};
                        let total = 0;

                        rows.forEach(row => {
                            const key = row.status || "Open";
                            const count = parseInt(row.count, 10) || 0;

                            statuses[key] = count;
                            total += count;
                        });

                        render({
                            total: total,
                            statuses: statuses
                        });
                    },

                    error: function () {
                        dashboard.removeClass("ja-loading");

                        grid.html(
                            `<div class="ja-error">
                                ${__("Failed to load dashboard counts.")}
                            </div>`
                        );
                    }
                });
            }

            // Lets the resume dialog refresh the cards after Save
            listview.__reload_dashboard = load_dashboard;

            load_dashboard();

            // ------------------------------------------------------
            // FILTERING
            // ------------------------------------------------------
            function clear_all() {
                grid.find(".ja-card").removeClass("active");
                dashboard.find(".ja-clear").hide();
                listview.filter_area.remove("status");
                listview.refresh();
            }

            dashboard.on("click", ".ja-clear", clear_all);

            dashboard.on("click", ".ja-card", function () {
                const card = $(this);
                if (card.hasClass("active")) return clear_all();

                grid.find(".ja-card").removeClass("active");
                card.addClass("active");
                dashboard.find(".ja-clear").show();

                listview.filter_area.remove("status");

                if (card.attr("data-type") === "status") {
                    listview.filter_area.add([["Job Applicant", "status", "=", card.attr("data-key")]]);
                } else {
                    listview.refresh();
                }
            });

            // listview.page.add_inner_button(__("Refresh Dashboard"), load_dashboard);
        }
    });
})();