(() => {
    "use strict";

    // Shared activity report
    const render_activity = frm => frappe.require(
        "/assets/teceze/js/activity.js", () => {
            return window.teceze.activity.render(frm, {
                child_doctype: "Lead Activity",
                html_field: "custom_report",
                table_field: "custom_activity_table",
                status_field: "status",
                status_label: "Qualification",
                owner_field: "lead_owner",
                owner_label: "Lead Owner"
            });
        }
    );
      // Shared activity report
    const render_activity_marketing = frm => frappe.require(
        "/assets/teceze/js/activity.js", () => {
            return window.teceze.activity.render(frm, {
                child_doctype: "Marketing Lead Activity",
                html_field: "custom_activity_marketings",
                table_field: "custom_marketing_side_activity",
                status_field: "status",
                status_label: "Qualification",
                owner_field: "lead_owner",
                owner_label: "Lead Owner"
            });
        }
    );

    // Lead form events
    frappe.ui.form.on("Lead", {

        refresh(frm) {
            show_comment_box(frm);

            frm.wrapper.classList.add("lead-lightning");

            // set_lead_header_indicator(frm);

            render_score_cards(frm);

            if (window.erpnext && erpnext.LeadController) {
                frm.cscript.make_opportunity = function () {
                    frappe.model.open_mapped_doc({
                        method: "erpnext.crm.doctype.lead.lead.make_opportunity",
                        frm: frm
                    });
                };
            }

            hide_unwanted_create_options(frm);
            render_activity_marketing(frm);

            return render_activity(frm);
        },
        custom_lead_stage(frm) {
            // set_lead_header_indicator(frm);
        },

        after_save(frm) {
            render_activity_marketing(frm);
            return render_activity(frm);
        },

        country(frm) {
            if (!frm.doc.country) return;

            frappe.db.get_value(
                "Country",
                frm.doc.country,
                "custom_phone_code"
            ).then(r => {
                let code = r.message && r.message.custom_phone_code;

                if (!code) return;

                code = String(code).trim();

                if (!code.startsWith("+")) {
                    code = "+" + code;
                }

                const number = (frm.doc.mobile_no || "")
                    .replace(/^\+\d+\s*/, "");

                frm.set_value("mobile_no", code + " " + number);
            });
        }
    });

    // Lead stage indicator
    function set_lead_header_indicator(frm) {
        const stage = frm.doc.custom_lead_stage;

        if (!stage) return;

        const stage_colors = {
            "New": "gray",
            "Prospect": "blue",
            "Assigned": "orange",
            "Contacted": "cyan",
            "MQL - Marketing Qualified": "purple",
            "SAL - Sales Acceptance": "blue",
            "SQL - Sales Qualified": "green",
            "Converted": "green",
            "Disqualified": "red",
            "Archived": "gray"
        };

        frm.page.set_indicator(stage, stage_colors[stage] || "gray");
    }

    // Hide unwanted buttons
    function hide_unwanted_create_options(frm) {
        setTimeout(() => {
            frm.page.remove_inner_button("Customer", "Create");
            frm.page.remove_inner_button("Prospect", "Create");
            frm.remove_custom_button("Add to Prospect", "Action");
        }, 100);
    }

    // Comment box
    function show_comment_box(frm) {
        if (frm.is_new()) return;

        const show = () => {
            const box = frm.footer && frm.footer.wrapper
                ? frm.footer.wrapper.find(".comment-box")
                : $();

            if (box.length && box.css("display") === "none") {
                box.show();
            }
        };

        show();
        setTimeout(show, 300);
        setTimeout(show, 1000);
    }

    // Score cards
    function render_score_cards(frm) {
        const field = frm.fields_dict.custom_lead;

        if (!field) return;

        const scores = [
            {
                label: "FIT SCORE",
                value: 72,
                max: 100,
                icon: "target",
                color: "#087C58",
                bg: "#E2F4EC",
                track: "#E7EFEA"
            },
            {
                label: "INTENT SCORE",
                value: 65,
                max: 100,
                icon: "activity",
                color: "#3567C8",
                bg: "#E7EEFC",
                track: "#E8EDF5"
            },
            {
                label: "TOTAL LEAD SCORE",
                value: 137,
                max: 200,
                icon: "trophy",
                color: "#B8A0FF",
                bg: "#414A69",
                track: "#424B65",
                dark: true
            }
        ];

        field.$wrapper.html(`
            <style>
                .premium-scores {
                    display:grid;
                    grid-template-columns:repeat(3,minmax(0,1fr));
                    gap:12px;
                    margin:8px 0;
                }

                .premium-scores .premium-card {
                    height:88px;
                    box-sizing:border-box;
                    padding:10px 15px;
                    border:1px solid #E1E7EE;
                    border-radius:10px;
                    background:#fff;
                    box-shadow:0 2px 7px rgba(20,35,55,.035);
                    transition:transform .25s,box-shadow .25s;
                    overflow:hidden;
                }

                .premium-scores .premium-card:hover {
                    transform:translateY(-3px);
                    box-shadow:0 7px 20px rgba(20,35,55,.10);
                }

                .premium-scores .premium-card.dark {
                    background:#222A43;
                    border-color:#39435E;
                }

                .premium-scores .premium-head {
                    display:flex;
                    align-items:center;
                    justify-content:space-between;
                }

                .premium-scores .premium-label {
                    font-size:10px;
                    font-weight:750;
                    letter-spacing:.65px;
                    color:#64748B;
                }

                .premium-scores .dark .premium-label {
                    color:#D3D9EC;
                }

                .premium-scores .premium-icon {
                    width:25px;
                    height:25px;
                    display:flex;
                    align-items:center;
                    justify-content:center;
                    border-radius:7px;
                    background:var(--icon-bg);
                    color:var(--accent);
                    font-size:15px;
                }

                .premium-scores .premium-value {
                    display:flex;
                    align-items:baseline;
                    gap:4px;
                    margin-top:3px;
                    font-size:26px;
                    font-weight:750;
                    letter-spacing:-1px;
                    line-height:1.1;
                    color:#183C32;
                }

                .premium-scores .premium-value small {
                    font-size:11px;
                    font-weight:500;
                    color:#89959F;
                    letter-spacing:0;
                }

                .premium-scores .dark .premium-value {
                    color:#fff;
                }

                .premium-scores .dark .premium-value small {
                    color:#AAB4CE;
                }

                .premium-scores .premium-track {
                    height:4px;
                    border-radius:10px;
                    margin-top:7px;
                    background:var(--track);
                    overflow:hidden;
                }

                .premium-scores .premium-fill {
                    height:100%;
                    width:0;
                    border-radius:10px;
                    background:var(--accent);
                    transition:width 1.2s cubic-bezier(.2,.8,.2,1);
                }

                @media(max-width:650px) {
                    .premium-scores {
                        grid-template-columns:1fr;
                    }
                }
            </style>

            <div class="premium-scores">
                ${scores.map(s => `
                    <div class="premium-card ${s.dark ? "dark" : ""}"
                        style="
                            --accent:${s.color};
                            --icon-bg:${s.bg};
                            --track:${s.track};
                        ">

                        <div class="premium-head">
                            <span class="premium-label">${s.label}</span>

                            <span class="premium-icon">
                                ${s.icon === "target" ? "◎" :
                                  s.icon === "activity" ? "⌁" : "★"}
                            </span>
                        </div>

                        <div class="premium-value">
                            <span class="premium-count"
                                data-value="${s.value}">0</span>

                            <small>/ ${s.max}</small>
                        </div>

                        <div class="premium-track">
                            <div class="premium-fill"
                                data-width="${s.value / s.max * 100}">
                            </div>
                        </div>
                    </div>
                `).join("")}
            </div>
        `);

        const root = field.$wrapper[0];

        root.querySelectorAll(".premium-count").forEach(el => {
            const target = Number(el.dataset.value);
            const start = performance.now();
            const duration = 1100;

            function count(now) {
                const p = Math.min((now - start) / duration, 1);

                el.textContent = Math.round(
                    target * (1 - Math.pow(1 - p, 4))
                );

                if (p < 1) requestAnimationFrame(count);
            }

            requestAnimationFrame(count);
        });

        requestAnimationFrame(() => {
            root.querySelectorAll(".premium-fill").forEach(el => {
                el.style.width = el.dataset.width + "%";
            });
        });
    }
})();