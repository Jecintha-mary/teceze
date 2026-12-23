/*
 * Bulk Upload - Client Script (Frappe)
 * Same sf-bulk design, fully driven by the backend.
 * Backend: teceze.teceze.bulk_upload
 *
 * New DocType support needs NO change here: add it to DOCTYPE_CONFIG in the .py file.
 */

frappe.ui.form.on("Bulk Upload", {
    refresh(frm) {
        if (!frm.fields_dict.vision) return;

        // The workspace creates its own job, so the standard Save button is not needed.
        frm.disable_save();

        const current = frm.__bulk;
        if (current && current.docname === frm.doc.name) {
            current.sync();
            return;
        }
        if (current) current.destroy();
        frm.__bulk = bulk_workspace(frm);
    }
});

function bulk_markup() {
    return `
    <style>
        .sf-bulk{--blue:#0176d3;--dark:#16325c;--muted:#64748b;--border:#e5eaf0;--bg:#f3f6f9;color:#181818;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:8px 5px 30px}
        .sf-bulk *{box-sizing:border-box}
        .sf-bulk-header{display:flex;align-items:center;justify-content:space-between;gap:15px;margin:10px 0 24px}
        .sf-bulk-breadcrumb{color:var(--muted);font-size:12px;margin-bottom:8px}
        .sf-bulk-title{font-size:25px;font-weight:700;color:var(--dark);letter-spacing:-.5px}
        .sf-bulk-subtitle{font-size:13px;color:var(--muted);margin-top:5px}
        .sf-bulk-status{background:#e5f5eb;color:#16804a;padding:8px 13px;border-radius:20px;font-size:11px;font-weight:650;white-space:nowrap}

        .sf-bulk-stepper{display:grid;grid-template-columns:repeat(3,1fr);background:white;border:1px solid var(--border);border-radius:10px;padding:19px 22px;margin-bottom:20px}
        .sf-bulk-step{display:flex;align-items:center;gap:10px;min-width:0}
        .sf-bulk-step-circle{width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#edf0f3;color:#64748b;font-size:12px;font-weight:700;flex-shrink:0}
        .sf-bulk-step.active .sf-bulk-step-circle{background:var(--blue);color:white}
        .sf-bulk-step.completed .sf-bulk-step-circle{background:#e2f4e8;color:#16804a}
        .sf-bulk-step-name{font-size:12px;font-weight:650;color:#64748b}
        .sf-bulk-step.active .sf-bulk-step-name{color:var(--blue)}
        .sf-bulk-step.completed .sf-bulk-step-name{color:#16804a}

        .sf-bulk-panel{background:white;border:1px solid var(--border);border-radius:10px;padding:22px;margin-bottom:17px}
        .sf-bulk-panel-title{color:var(--dark);font-size:16px;font-weight:700}
        .sf-bulk-description{color:var(--muted);font-size:12px;margin-top:5px}
        .sf-bulk-panel-header{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:20px}

        .sf-bulk-label{display:block;font-size:12px;font-weight:650;color:#344563;margin-bottom:8px}
        .sf-bulk-select,.sf-bulk-search{height:40px;width:100%;border:1px solid #cbd5e1;border-radius:6px;padding:0 12px;background:white;color:#26364a;font-size:13px;outline:none}
        .sf-bulk-select:focus,.sf-bulk-search:focus{border-color:var(--blue);box-shadow:0 0 0 2px #0176d31c}
        .sf-bulk-object-row{display:grid;grid-template-columns:1fr 1fr;gap:18px;padding:17px;background:#f8fafc;border:1px solid var(--border);border-radius:8px}

        .sf-bulk-workspace{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(260px,.8fr);gap:17px;align-items:start}
        .sf-bulk-field-tools{display:flex;gap:9px;margin-bottom:15px}
        .sf-bulk-field-tools .sf-bulk-search{flex:1}
        .sf-bulk-filter{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:15px}
        .sf-bulk-filter button{background:white;border:1px solid var(--border);color:#64748b;border-radius:20px;padding:7px 13px;font-size:11px;cursor:pointer}
        .sf-bulk-filter button.active{background:#eaf4fc;color:var(--blue);border-color:#a9d3f5;font-weight:650}
        .sf-bulk-field-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
        .sf-bulk-field{display:flex;align-items:center;gap:10px;padding:13px 11px;border:1px solid var(--border);border-radius:7px;cursor:pointer;min-width:0;transition:.15s}
        .sf-bulk-field:hover{border-color:#7ab9ed;background:#f6fbff}
        .sf-bulk-field.checked{border-color:#9dc9ec;background:#f0f7fd}
        .sf-bulk-field input{width:15px;height:15px;accent-color:var(--blue);flex-shrink:0}
        .sf-bulk-field-label{font-size:12px;font-weight:600;color:#26364a;overflow-wrap:anywhere}
        .sf-bulk-field-name{color:#8592a3;font-size:10px;margin-top:3px;overflow-wrap:anywhere}
        .sf-bulk-req{color:#d14343;margin-left:3px}
        .sf-bulk-type{margin-left:auto;font-size:9px;color:#52647a;background:#eef1f5;padding:4px 6px;border-radius:4px;flex-shrink:0}
        .sf-bulk-type.link{color:#0176d3;background:#eaf4fc}

        .sf-bulk-selected-card{position:sticky;top:15px}
        .sf-bulk-count{background:#eaf4fc;color:var(--blue);padding:6px 10px;border-radius:20px;font-size:11px;font-weight:700;white-space:nowrap}
        .sf-bulk-selected-list{display:flex;flex-direction:column;gap:7px}
        .sf-bulk-selected-item{display:flex;align-items:center;gap:8px;padding:10px;border:1px solid var(--border);border-radius:7px;background:white;font-size:11px;color:#344563}
        .sf-bulk-order{color:#9aa5b1}
        .sf-bulk-action-icon{cursor:pointer;color:var(--blue);font-size:13px;padding:2px}
        .sf-bulk-remove{color:#d14343;cursor:pointer;font-size:15px;margin-left:auto}

        .sf-bulk-footer{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;background:white;border:1px solid var(--border);border-radius:9px;padding:14px 18px;margin-top:17px}
        .sf-bulk-buttons{display:flex;gap:9px;flex-wrap:wrap}
        .sf-bulk-primary,.sf-bulk-secondary,.sf-bulk-mini{padding:10px 17px;border-radius:6px;font-size:12px;font-weight:650;cursor:pointer}
        .sf-bulk-primary{background:var(--blue);color:white;border:1px solid var(--blue)}
        .sf-bulk-primary:hover:not(:disabled){background:#005fb2}
        .sf-bulk-secondary,.sf-bulk-mini{background:white;border:1px solid #cbd5e1;color:#344563}
        .sf-bulk-mini{padding:9px 12px;font-size:11px}
        .sf-bulk-primary:disabled,.sf-bulk-secondary:disabled,.sf-bulk-mini:disabled{opacity:.45;cursor:not-allowed}

        .sf-bulk-upload-zone{text-align:center;padding:55px 20px;border:2px dashed #b7c6d6;border-radius:9px;background:#f8fbfe;cursor:pointer;transition:.2s}
        .sf-bulk-upload-zone:hover,.sf-bulk-upload-zone.dragging{border-color:var(--blue);background:#f0f7fd}
        .sf-bulk-upload-icon{font-size:38px;color:var(--blue);margin-bottom:14px}
        .sf-bulk-file-info{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px;border:1px solid var(--border);border-radius:8px;margin-top:15px}

        .sf-bulk-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:18px}
        .sf-bulk-stat{border:1px solid var(--border);border-radius:8px;padding:17px;background:white}
        .sf-bulk-stat-number{font-size:25px;font-weight:700;color:var(--dark)}
        .sf-bulk-stat-label{font-size:11px;color:var(--muted);margin-top:6px}

        .sf-bulk-banner{margin-top:15px;padding:11px 14px;border-radius:7px;font-size:12px;font-weight:600;line-height:1.5}
        .sf-bulk-banner.info{background:#eaf4fc;color:#0b5cab}
        .sf-bulk-banner.success{background:#e2f4e8;color:#16804a}
        .sf-bulk-banner.warning{background:#fff1d6;color:#946200}
        .sf-bulk-banner.error{background:#fce8e6;color:#ba2929}

        .sf-bulk-table-wrap{overflow:auto;border:1px solid var(--border);border-radius:8px}
        .sf-bulk-table{width:100%;border-collapse:collapse;font-size:12px;white-space:nowrap}
        .sf-bulk-table th{padding:13px;background:#f5f7fa;color:#52647a;text-align:left}
        .sf-bulk-table td{padding:13px;border-top:1px solid var(--border);color:#344563}
        .sf-bulk-badge{display:inline-block;border-radius:20px;padding:5px 9px;font-size:10px;font-weight:650}
        .sf-bulk-error{background:#fce8e6;color:#ba2929}
        .sf-bulk-success{background:#e2f4e8;color:#16804a}
        .sf-bulk-warning{background:#fff1d6;color:#946200}

        .sf-bulk-screen{display:none}
        .sf-bulk-screen.active{display:block}
        .sf-bulk-empty{text-align:center;padding:25px 10px;color:#8492a6;font-size:12px}

        @media(max-width:850px){.sf-bulk-workspace{grid-template-columns:1fr}.sf-bulk-selected-card{position:static}}
        @media(max-width:600px){
            .sf-bulk-field-grid{grid-template-columns:1fr}
            .sf-bulk-stats{grid-template-columns:repeat(2,1fr)}
            .sf-bulk-object-row{grid-template-columns:1fr}
            .sf-bulk-stepper{padding:12px 8px}
            .sf-bulk-step{gap:5px}
            .sf-bulk-step-name{font-size:10px}
            .sf-bulk-header{flex-wrap:wrap}
        }
    </style>

    <div class="sf-bulk">

        <div class="sf-bulk-header">
            <div>
                <div class="sf-bulk-title">Bulk Data Manager</div>
                <div class="sf-bulk-subtitle">Import and validate large volumes of CRM records.</div>
            </div>
            <span class="sf-bulk-status" id="sf-status">● New Operation</span>
        </div>

        <div class="sf-bulk-stepper">
            <div class="sf-bulk-step active" data-step="1"><div class="sf-bulk-step-circle">1</div><div class="sf-bulk-step-name">Configure Template</div></div>
            <div class="sf-bulk-step" data-step="2"><div class="sf-bulk-step-circle">2</div><div class="sf-bulk-step-name">Upload Data</div></div>
            <div class="sf-bulk-step" data-step="3"><div class="sf-bulk-step-circle">3</div><div class="sf-bulk-step-name">Review &amp; Import</div></div>
        </div>

        <!-- STEP 1 -->
        <section class="sf-bulk-screen active" data-screen="1">

            <div class="sf-bulk-panel">
                <div class="sf-bulk-panel-title">Import Configuration</div>
                <div class="sf-bulk-description">Choose the CRM object and import operation.</div>

                <div class="sf-bulk-object-row" style="margin-top:20px">
                    <div>
                        <label class="sf-bulk-label">Target Object</label>
                        <select class="sf-bulk-select" id="sf-doctype"></select>
                    </div>
                    <div>
                        <label class="sf-bulk-label">Import Operation</label>
                        <select class="sf-bulk-select" id="sf-operation">
                            <option value="Insert New Records">Insert New Records</option>
                            <option value="Update Existing Records">Update Existing Records</option>
                        </select>
                    </div>
                </div>

                <div id="sf-campaign-wrap" style="display:none;margin-top:14px">
                    <div id="sf-campaign-control"></div>
                    <div class="sf-bulk-description">Select one Campaign for all new records in this upload. No Campaign column is needed in the file.</div>
                </div>
                <div id="sf-match-wrap" style="display:none;margin-top:14px">
                    <label class="sf-bulk-label">Match Existing Records By</label>
                    <select class="sf-bulk-select" id="sf-match-field"></select>
                    <div class="sf-bulk-description">Select a unique field to identify existing records. Blank cells keep the current value.</div>
                </div>
            </div>

            <div class="sf-bulk-workspace">

                <div class="sf-bulk-panel">
                    <div class="sf-bulk-panel-header">
                        <div>
                            <div class="sf-bulk-panel-title">Available Fields</div>
                            <div class="sf-bulk-description">Choose fields to include in your Excel template.</div>
                        </div>
                    </div>

                    <div class="sf-bulk-field-tools">
                        <input class="sf-bulk-search" id="sf-search" placeholder="⌕  Search fields...">
                        <button class="sf-bulk-mini" type="button" id="sf-select-all">Select All</button>
                    </div>

                    <div class="sf-bulk-filter">
                        <button type="button" class="active" data-filter="All">All Fields</button>
                        <button type="button" data-filter="Data">Data</button>
                        <button type="button" data-filter="Link">Link</button>
                        <button type="button" data-filter="Select">Select</button>
                        <button type="button" data-filter="Other">Other</button>
                    </div>

                    <div class="sf-bulk-field-grid" id="sf-field-grid"></div>
                </div>

                <div class="sf-bulk-panel sf-bulk-selected-card">
                    <div class="sf-bulk-panel-header">
                        <div>
                            <div class="sf-bulk-panel-title">Selected Fields</div>
                            <div class="sf-bulk-description">Columns included in your template.</div>
                        </div>
                        <span class="sf-bulk-count" id="sf-count">00 Selected</span>
                    </div>

                    <div class="sf-bulk-selected-list" id="sf-selected-list"></div>

                    <div class="sf-bulk-description" style="margin-top:15px">
                        Arrange the column order using the arrow controls.
                    </div>
                </div>
            </div>

            <div class="sf-bulk-footer">
                <div style="font-size:11px;color:#64748b" id="sf-footer-note"></div>
                <div class="sf-bulk-buttons">
                    <button type="button" class="sf-bulk-secondary" id="sf-download" disabled>↓ Download Template</button>
                    <button type="button" class="sf-bulk-primary" id="sf-next-2" disabled>Continue to Upload →</button>
                </div>
            </div>
        </section>

        <!-- STEP 2 -->
        <section class="sf-bulk-screen" data-screen="2">

            <div class="sf-bulk-panel">
                <div class="sf-bulk-panel-header">
                    <div>
                        <div class="sf-bulk-panel-title">Upload Import File</div>
                        <div class="sf-bulk-description">Upload the completed template to continue.</div>
                    </div>
                </div>

                <div class="sf-bulk-upload-zone" id="sf-dropzone">
                    <div class="sf-bulk-upload-icon">⇧</div>
                    <div style="font-size:17px;font-weight:700;color:#16325c">Drag and drop your file here</div>
                    <div class="sf-bulk-description" style="margin:10px 0 18px">Or browse files from your computer</div>
                    <button type="button" class="sf-bulk-primary">Browse Files</button>
                    <div class="sf-bulk-description" style="margin-top:15px">Supported formats: XLSX, CSV (max 25 MB)</div>
                    <input type="file" id="sf-file" accept=".xlsx,.csv" hidden>
                </div>

                <div id="sf-file-info"></div>
            </div>

            <div class="sf-bulk-panel">
                <div class="sf-bulk-panel-title">Before You Continue</div>
                <div class="sf-bulk-description" style="line-height:2.2;margin-top:12px">
                    ✓ &nbsp; Use the downloaded template.<br>
                    ✓ &nbsp; Do not modify the column headers.<br>
                    ✓ &nbsp; Ensure mandatory fields are populated.<br>
                    ✓ &nbsp; Verify Link field values against CRM records.
                </div>
            </div>

            <div class="sf-bulk-footer">
                <button type="button" class="sf-bulk-secondary" id="sf-back-1">← Back</button>
                <button type="button" class="sf-bulk-primary" id="sf-validate" disabled>Validate File →</button>
            </div>
        </section>

        <!-- STEP 3 -->
        <section class="sf-bulk-screen" data-screen="3">

            <div class="sf-bulk-panel">
                <div class="sf-bulk-title" style="font-size:18px">Import Validation Overview</div>
                <div class="sf-bulk-description" id="sf-job-desc">Review your records before importing.</div>

                <div style="height:7px;background:#edf1f5;border-radius:20px;overflow:hidden;margin-top:15px">
                    <div id="sf-progress-bar" style="height:100%;width:0;background:#0176d3;transition:width .3s"></div>
                </div>
                <div class="sf-bulk-description" id="sf-progress-label">Waiting for validation</div>

                <div class="sf-bulk-banner info" id="sf-banner" style="display:none"></div>
            </div>

            <div class="sf-bulk-stats">
                <div class="sf-bulk-stat"><div class="sf-bulk-stat-number" id="sf-total">0</div><div class="sf-bulk-stat-label">Total Records</div></div>
                <div class="sf-bulk-stat"><div class="sf-bulk-stat-number" style="color:#16804a" id="sf-valid">0</div><div class="sf-bulk-stat-label">Valid Records</div></div>
                <div class="sf-bulk-stat"><div class="sf-bulk-stat-number" style="color:#ba2929" id="sf-invalid">0</div><div class="sf-bulk-stat-label">Invalid Records</div></div>
                <div class="sf-bulk-stat"><div class="sf-bulk-stat-number" style="color:#b7791f" id="sf-duplicate">0</div><div class="sf-bulk-stat-label">Duplicates</div></div>
            </div>

            <div class="sf-bulk-panel">
                <div class="sf-bulk-panel-header">
                    <div>
                        <div class="sf-bulk-panel-title">Validation Issues</div>
                        <div class="sf-bulk-description" id="sf-issue-note">Review errors before importing your records.</div>
                    </div>
                    <button type="button" class="sf-bulk-mini" id="sf-error-download">↓ Error Report</button>
                </div>

                <div class="sf-bulk-table-wrap">
                    <table class="sf-bulk-table">
                        <thead>
                            <tr><th>Row</th><th>Record</th><th>Field</th><th>Issue</th><th>Status</th></tr>
                        </thead>
                        <tbody id="sf-issue-rows">
                            <tr><td colspan="5" class="sf-bulk-empty">Validation results will appear here.</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <div class="sf-bulk-footer">
                <div class="sf-bulk-buttons">
                    <button type="button" class="sf-bulk-secondary" id="sf-new">+ New Import</button>
                    <button type="button" class="sf-bulk-secondary" id="sf-cancel" style="display:none">Cancel Job</button>
                </div>
                <button type="button" class="sf-bulk-primary" id="sf-confirm" disabled>Confirm Import →</button>
            </div>
        </section>

    </div>`;
}

function bulk_workspace(frm) {
    const API = "teceze.teceze.doctype.bulk_upload.bulk_upload";
    const INSERT = "Insert New Records";
    const UPDATE = "Update Existing Records";
    const ACTIVE = ["Validating", "Queued", "Processing"];
    const MAX_MB = 25;

    const docname = frm.doc.name;
    const $root = frm.fields_dict.vision.$wrapper;
    $root.html(bulk_markup());
    const $app = $root.find(".sf-bulk");
    const $q = selector => $app.find(selector);

    const state = {
        doctype: "",
        operation: INSERT,
        meta: null,
        metaRequest: 0,
        fields: [],
        selected: [],
        match: "",
        campaign: "",
        file: null,
        downloaded: false,
        search: "",
        filter: "All",
        timer: null,
        busy: false,
        errorsKey: "",
        failures: 0
    };

    const esc = value => frappe.utils.escape_html(String(value ?? ""));
    const num = value => Number(value || 0).toLocaleString();

    // ------------------------------------------------------------------
    // API helpers
    // ------------------------------------------------------------------

    function api(method, args = {}, silent = false) {
        return frappe.call({
            method: `${API}.${method}`,
            type: "POST",
            args,
            silent
        }).then(response => response.message);
    }

    function server_message(body) {
        try {
            const messages = JSON.parse(body._server_messages || "[]");
            const text = messages.map(item => JSON.parse(item).message).join("<br>");
            if (text) return text;
        } catch (error) { /* fall through */ }
        return body.exception || __("Request failed.");
    }

    function campaign_required() {
        return state.operation === INSERT && Boolean(state.meta?.campaign_field);
    }

    let campaign_control;
    function render_campaign() {
        const required = campaign_required();
        $q("#sf-campaign-wrap").toggle(required);
        if (!required) {
            state.campaign = "";
            campaign_control = null;
            $q("#sf-campaign-control").empty();
            return;
        }
        if (!campaign_control) {
            campaign_control = frappe.ui.form.make_control({
                parent: $q("#sf-campaign-control"),
                df: {
                    fieldname: "campaign",
                    label: __("Campaign"),
                    fieldtype: "Link",
                    options: "Campaign",
                    reqd: 1,
                    onchange() {
                        if (this !== campaign_control || !campaign_required()) return;
                        state.campaign = this.get_value() || "";
                        render_selected();
                    }
                },
                render_input: true
            });
            campaign_control.refresh();
        }
    }

    async function post_job() {
        const form = new FormData();
        form.append("file", state.file);
        if (campaign_required()) form.append("campaign", state.campaign);
        form.append("doctype", state.doctype);
        form.append("operation", state.operation);
        form.append("selected_fields", JSON.stringify(state.selected));
        form.append("match_field", state.operation === UPDATE ? state.match : "");

        const response = await fetch(`/api/method/${API}.create_job`, {
            method: "POST",
            headers: {"X-Frappe-CSRF-Token": frappe.csrf_token, "Accept": "application/json"},
            body: form,
            credentials: "same-origin"
        });

        let body = {};
        try { body = await response.json(); } catch (error) { /* non-JSON error */ }

        if (!response.ok || body.exc || body.exception) {
            throw new Error(server_message(body));
        }
        return body.message;
    }

    function save_base64(data) {
        const binary = atob(data.content_base64);
        const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes], {type: data.mime_type}));
        const link = document.createElement("a");
        link.href = url;
        link.download = data.filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // ------------------------------------------------------------------
    // Status pill + steps
    // ------------------------------------------------------------------

    const PILL = {
        Ready: ["#e5f5eb", "#16804a"],
        Completed: ["#e5f5eb", "#16804a"],
        Failed: ["#fce8e6", "#ba2929"],
        Cancelled: ["#fff1d6", "#946200"],
        "Partially Completed": ["#fff1d6", "#946200"],
        Validating: ["#eaf4fc", "#0176d3"],
        Queued: ["#eaf4fc", "#0176d3"],
        Processing: ["#eaf4fc", "#0176d3"]
    };

    function set_status(status) {
        const [background, color] = PILL[status] || ["#e5f5eb", "#16804a"];
        $q("#sf-status").text(`● ${status}`).css({background, color});
    }

    function show_step(step) {
        $app.find(".sf-bulk-screen").removeClass("active");
        $app.find(`[data-screen="${step}"]`).addClass("active");

        $app.find(".sf-bulk-step").each(function () {
            const number = Number($(this).attr("data-step"));
            $(this).removeClass("active completed");
            if (number === step) $(this).addClass("active");
            if (number < step) $(this).addClass("completed");
        });

        const $layout = $root.closest(".form-layout");
        if ($layout.length) $layout[0].scrollIntoView({behavior: "smooth", block: "start"});
    }

    // ------------------------------------------------------------------
    // Step 1: fields
    // ------------------------------------------------------------------

    function missing_required() {
        return state.fields
            .filter(field => field.required && !state.selected.includes(field.fieldname))
            .map(field => field.label);
    }

    function match_is_valid() {
        return state.operation !== UPDATE ||
            (state.match && state.selected.includes(state.match));
    }

    function visible_fields() {
        const query = state.search.toLowerCase();
        return state.fields.filter(field =>
            `${field.label} ${field.fieldname}`.toLowerCase().includes(query) &&
            (state.filter === "All" || field.group === state.filter)
        );
    }

    function render_match() {
        const update = state.operation === UPDATE;
        $q("#sf-match-wrap").toggle(update);
        if (!update) return;

        if (!state.selected.includes(state.match)) {
            const preferred = state.meta && state.meta.match_field;
            state.match = state.selected.includes(preferred)
                ? preferred
                : (state.selected.includes("name") ? "name" : "");
        }

        const options = state.selected.map(key => {
            const field = state.fields.find(item => item.fieldname === key);
            return field
                ? `<option value="${esc(key)}">${esc(field.label)} (${esc(key)})</option>`
                : "";
        }).join("");

        $q("#sf-match-field")
            .html(`<option value="">Select a field</option>${options}`)
            .val(state.match);
    }

    function render_selected() {
        const count = state.selected.length;
        const missing = missing_required();

        $q("#sf-count").text(String(count).padStart(2, "0") + " Selected");

        $q("#sf-selected-list").html(
            state.selected.map((key, index) => {
                const field = state.fields.find(item => item.fieldname === key);
                if (!field) return "";
                return `
                    <div class="sf-bulk-selected-item">
                        <span class="sf-bulk-order">${index + 1}.</span>
                        <span style="flex:1">${esc(field.label)}</span>
                        <span class="sf-bulk-remove" data-remove="${esc(key)}">×</span>
                        <span class="sf-bulk-action-icon" data-up="${esc(key)}">↑</span>
                        <span class="sf-bulk-action-icon" data-down="${esc(key)}">↓</span>
                    </div>`;
            }).join("") || `<div class="sf-bulk-empty">No fields selected.</div>`
        );

        render_match();

        let note = `<b>${count}</b> columns selected`;
        if (missing.length) {
            note += ` · <span style="color:#ba2929">Required: ${esc(missing.join(", "))}</span>`;
        }
        if (campaign_required() && !state.campaign) {
            note += ' · <span style="color:#ba2929">Select a Campaign</span>';
        }
        $q("#sf-footer-note").html(note);

        const blocked = !state.meta || !count || missing.length || !match_is_valid() || (campaign_required() && !state.campaign);
        $q("#sf-download").prop("disabled", !!blocked);
        $q("#sf-next-2").prop("disabled", !!blocked || !state.downloaded);
    }

    function render_fields() {
        $q("#sf-field-grid").html(
            visible_fields().map(field => {
                const checked = state.selected.includes(field.fieldname);
                return `
                    <label class="sf-bulk-field ${checked ? "checked" : ""}">
                        <input type="checkbox" class="sf-field-checkbox"
                            value="${esc(field.fieldname)}" ${checked ? "checked" : ""}>
                        <div style="min-width:0">
                            <div class="sf-bulk-field-label">
                                ${esc(field.label)}${field.required ? '<span class="sf-bulk-req">*</span>' : ""}
                            </div>
                            <div class="sf-bulk-field-name">${esc(field.fieldname)}</div>
                        </div>
                        <span class="sf-bulk-type ${field.fieldtype === "Link" ? "link" : ""}">
                            ${esc(field.fieldtype)}
                        </span>
                    </label>`;
            }).join("") || `<div class="sf-bulk-empty">No fields found.</div>`
        );
        render_selected();
    }

    async function load_meta(keepSelection) {
        const request = ++state.metaRequest;
        const doctype = state.doctype;
        const operation = state.operation;
        state.meta = null;
        render_campaign();
        render_selected();

        try {
            const meta = await api("get_doctype_metadata", {doctype, operation});
            if (request !== state.metaRequest || doctype !== state.doctype || operation !== state.operation) return;
            if (!meta || !Object.prototype.hasOwnProperty.call(meta, "campaign_field")) {
                frappe.msgprint(__("Update the Bulk Upload Python backend before continuing."));
                return;
            }

            state.meta = meta;
            state.fields = meta.fields || [];

            const valid = new Set(state.fields.map(field => field.fieldname));
            let selected = keepSelection
                ? state.selected.filter(key => valid.has(key))
                : [];
            if (!selected.length) selected = (meta.default_fields || []).slice();

            state.fields
                .filter(field => field.required && !selected.includes(field.fieldname))
                .forEach(field => selected.push(field.fieldname));

            if (
                state.operation === UPDATE && meta.match_field &&
                valid.has(meta.match_field) && !selected.includes(meta.match_field)
            ) {
                selected.unshift(meta.match_field);
            }

            state.selected = selected;
            render_campaign();
            render_fields();
        } catch (error) {
            // frappe.call already shows the server message.
        }
    }

    function reset_download() {
        state.downloaded = false;
    }

    async function download_template() {
        if (!state.meta || (campaign_required() && !state.campaign)) return;
        $q("#sf-download").prop("disabled", true);
        try {
            const data = await api("download_template", {
                doctype: state.doctype,
                operation: state.operation,
                selected_fields: JSON.stringify(state.selected)
            });
            save_base64(data);
            state.downloaded = true;
            frappe.show_alert({
                message: __("Template downloaded successfully. You can continue."),
                indicator: "green"
            });
        } catch (error) {
            // server message already shown
        } finally {
            render_selected();
        }
    }

    // ------------------------------------------------------------------
    // Step 2: file
    // ------------------------------------------------------------------

    function handle_file(file) {
        if (!file) return;

        const extension = file.name.split(".").pop().toLowerCase();
        if (!["csv", "xlsx"].includes(extension)) {
            frappe.msgprint(__("Only CSV and XLSX files are supported."));
            return;
        }
        if (!file.size) {
            frappe.msgprint(__("The selected file is empty."));
            return;
        }
        if (file.size > MAX_MB * 1024 * 1024) {
            frappe.msgprint(__("Maximum file size is {0} MB.", [MAX_MB]));
            return;
        }

        state.file = file;
        $q("#sf-file-info").html(`
            <div class="sf-bulk-file-info">
                <div>
                    <div style="font-size:13px;font-weight:650;color:#16325c">${esc(file.name)}</div>
                    <div class="sf-bulk-description">${(file.size / 1024).toFixed(2)} KB</div>
                </div>
                <span style="color:#16804a;font-size:12px;font-weight:650">✓ Selected</span>
            </div>`);
        $q("#sf-validate").prop("disabled", false);
        frappe.show_alert({message: __("File selected successfully"), indicator: "green"});
    }

    async function submit_job() {
        if (!state.meta || !state.file || state.busy) return;
        if (campaign_required() && !state.campaign) {
            frappe.msgprint(__("Please select a Campaign."));
            return;
        }
        state.busy = true;
        $q("#sf-validate").prop("disabled", true).text("Uploading…");

        try {
            const job = await post_job();
            frappe.show_alert({message: __("File uploaded. Validation started."), indicator: "green"});
            frappe.set_route("Form", "Bulk Upload", job.name);
        } catch (error) {
            frappe.msgprint({
                title: __("Validation Could Not Start"),
                message: error.message,
                indicator: "red"
            });
            $q("#sf-validate").prop("disabled", false).text("Validate File →");
        } finally {
            state.busy = false;
        }
    }

    // ------------------------------------------------------------------
    // Step 3: status, errors, import
    // ------------------------------------------------------------------

    function banner(kind, text) {
        const $banner = $q("#sf-banner");
        if (!text) return $banner.hide();
        $banner.attr("class", `sf-bulk-banner ${kind}`).html(text).show();
    }

    function render_status(data) {
        set_status(data.status);

        $q("#sf-total").text(num(data.total_records));
        $q("#sf-valid").text(num(data.valid_records));
        $q("#sf-invalid").text(num(data.invalid_records));
        $q("#sf-duplicate").text(num(data.duplicate_records));

        const percent = Math.max(0, Math.min(100, Number(data.progress_percent || 0)));
        $q("#sf-progress-bar").css("width", `${percent}%`);

        $q("#sf-job-desc").text(
            `${data.reference_doctype || ""} · ${data.operation || ""}`
            + (data.campaign ? ` · Campaign: ${data.campaign}` : "")
        );

        const skipped = (data.invalid_records || 0) + (data.duplicate_records || 0);
        let label = data.status;
        let kind = "info";
        let text = "";

        switch (data.status) {
            case "Validating":
                label = `Validating · ${percent}% · ${num(data.total_records)} rows read`;
                break;
            case "Ready":
                label = "Validation complete";
                kind = "success";
                text = `${num(data.valid_records)} record(s) are ready to import.` +
                    (skipped ? ` ${num(skipped)} record(s) with issues will be skipped.` : "");
                break;
            case "Queued":
                label = "Import queued";
                break;
            case "Processing":
                label = `Importing · ${percent}% · ${num(data.processed_records)} of ${num(data.valid_records)} processed`;
                break;
            case "Completed":
                label = "Import completed";
                kind = "success";
                text = `${num(data.successful_records)} record(s) imported successfully.` +
                    (skipped ? ` ${num(skipped)} record(s) with issues were skipped.` : "");
                break;
            case "Partially Completed":
                label = "Import completed with errors";
                kind = "warning";
                text = `${num(data.successful_records)} imported, ${num(data.failed_records)} failed.` +
                    (skipped ? ` ${num(skipped)} skipped during validation.` : "");
                break;
            case "Cancelled":
                label = "Cancelled";
                kind = "warning";
                text = data.message || "The job was cancelled.";
                break;
            case "Failed":
                label = "Failed";
                kind = "error";
                text = data.message || "The job failed.";
                break;
        }

        $q("#sf-progress-label").text(label);

        let banner_text = text;
        if (data.warning) banner_text += (banner_text ? "<br>" : "") + esc(data.warning);
        banner(text ? kind : "warning", banner_text);

        const active = ACTIVE.includes(data.status);
        const finished = !active && data.status !== "Ready";

        $q("#sf-cancel").toggle(active);
        $q("#sf-confirm")
            .toggle(!finished)
            .prop("disabled", data.status !== "Ready")
            .text(
                data.status === "Ready"
                    ? `Confirm Import (${num(data.valid_records)}) →`
                    : (data.status === "Validating" ? "Validating…" : "Importing…")
            );

        $q("#sf-error-download").prop("disabled", !data.error_total && !data.failed_records);
    }

    async function load_errors(data) {
        const key = `${data.status}:${data.error_total}:${data.failed_records}`;
        if (key === state.errorsKey) return;
        state.errorsKey = key;

        if (!data.error_total) {
            $q("#sf-issue-rows").html(
                `<tr><td colspan="5" class="sf-bulk-empty">No validation issues found.</td></tr>`
            );
            $q("#sf-issue-note").text("Review errors before importing your records.");
            return;
        }

        try {
            const result = await api("get_errors", {
                operation_name: docname, start: 0, limit: 100
            }, true);

            $q("#sf-issue-rows").html(
                (result.errors || []).map(error => {
                    const type = String(error.type || "");
                    const duplicate = type.startsWith("Duplicate");
                    const failed = type === "Import Error";
                    const badge = duplicate ? "sf-bulk-warning" : "sf-bulk-error";
                    const status = duplicate ? "Duplicate" : (failed ? "Failed" : "Error");
                    return `
                        <tr>
                            <td>${esc(error.row)}</td>
                            <td>${esc(error.record || "—")}</td>
                            <td>${esc(error.field || "—")}</td>
                            <td>${esc(error.message || type)}</td>
                            <td><span class="sf-bulk-badge ${badge}">${status}</span></td>
                        </tr>`;
                }).join("")
            );

            const shown = Math.min((result.errors || []).length, result.total);
            $q("#sf-issue-note").text(
                `Showing ${num(shown)} of ${num(result.total)} issues. Download the error report for the full list.`
            );
        } catch (error) {
            // keep page usable if the preview cannot load
        }
    }

    function alive() {
        return window.cur_frm && cur_frm.doc && cur_frm.doc.name === docname;
    }

    function stop_polling() {
        if (state.timer) clearTimeout(state.timer);
        state.timer = null;
    }

    async function poll() {
        stop_polling();
        if (!alive()) return;

        let data;
        try {
            data = await api("get_job_status", {operation_name: docname}, true);
            state.failures = 0;
        } catch (error) {
            state.failures += 1;
            if (state.failures < 5) state.timer = setTimeout(poll, 4000);
            return;
        }

        render_status(data);

        if (ACTIVE.includes(data.status)) {
            state.timer = setTimeout(poll, 2000);
        } else {
            await load_errors(data);
        }
    }

    function enter_job_mode() {
        show_step(3);
        poll();
    }

    async function start_import() {
        if (state.busy) return;
        state.busy = true;
        $q("#sf-confirm").prop("disabled", true).text("Queuing…");

        try {
            await api("start_import", {operation_name: docname});
            state.errorsKey = "";
            frappe.show_alert({message: __("Import queued successfully."), indicator: "green"});
            poll();
        } catch (error) {
            $q("#sf-confirm").prop("disabled", false).text("Confirm Import →");
        } finally {
            state.busy = false;
        }
    }

    function cancel_job() {
        frappe.confirm(__("Cancel this job? Records already imported will stay."), async () => {
            try {
                await api("cancel_job", {operation_name: docname});
                frappe.show_alert({message: __("Cancellation requested."), indicator: "orange"});
                poll();
            } catch (error) { /* message already shown */ }
        });
    }

    async function download_error_report() {
        try {
            save_base64(await api("download_error_report", {operation_name: docname}));
        } catch (error) { /* message already shown */ }
    }

    // ------------------------------------------------------------------
    // Events (namespaced; $app is rebuilt with the form, so no duplicates)
    // ------------------------------------------------------------------

    $app.on("change.bulk", "#sf-doctype", function () {
        state.doctype = this.value;
        state.selected = [];
        state.match = "";
        reset_download();
        load_meta(false);
    });

    $app.on("change.bulk", "#sf-operation", function () {
        state.operation = this.value;
        reset_download();
        load_meta(true);
    });

    $app.on("change.bulk", "#sf-match-field", function () {
        state.match = this.value;
        reset_download();
        render_selected();
    });

    $app.on("change.bulk", ".sf-field-checkbox", function () {
        const key = this.value;
        if (this.checked && !state.selected.includes(key)) state.selected.push(key);
        if (!this.checked) state.selected = state.selected.filter(item => item !== key);
        reset_download();
        render_fields();
    });

    $app.on("input.bulk", "#sf-search", function () {
        state.search = this.value;
        render_fields();
    });

    $app.on("click.bulk", ".sf-bulk-filter button", function () {
        state.filter = $(this).data("filter");
        $app.find(".sf-bulk-filter button").removeClass("active");
        $(this).addClass("active");
        render_fields();
    });

    $app.on("click.bulk", "#sf-select-all", function () {
        visible_fields().forEach(field => {
            if (!state.selected.includes(field.fieldname)) state.selected.push(field.fieldname);
        });
        reset_download();
        render_fields();
    });

    $app.on("click.bulk", "[data-remove]", function () {
        const key = $(this).data("remove");
        state.selected = state.selected.filter(item => item !== key);
        reset_download();
        render_fields();
    });

    $app.on("click.bulk", "[data-up]", function () {
        const list = state.selected;
        const index = list.indexOf($(this).data("up"));
        if (index > 0) {
            [list[index - 1], list[index]] = [list[index], list[index - 1]];
            reset_download();
            render_fields();
        }
    });

    $app.on("click.bulk", "[data-down]", function () {
        const list = state.selected;
        const index = list.indexOf($(this).data("down"));
        if (index >= 0 && index < list.length - 1) {
            [list[index + 1], list[index]] = [list[index], list[index + 1]];
            reset_download();
            render_fields();
        }
    });

    $app.on("click.bulk", "#sf-download", download_template);

    $app.on("click.bulk", "#sf-next-2", function () {
        if (!state.meta) return;
        if (campaign_required() && !state.campaign) {
            frappe.msgprint(__("Please select a Campaign."));
            return;
        }
        if (!state.downloaded) {
            frappe.msgprint(__("Please download the template first."));
            return;
        }
        show_step(2);
    });

    $app.on("click.bulk", "#sf-dropzone", function (event) {
        if ($(event.target).closest("#sf-file").length) return;
        $q("#sf-file")[0].click();
    });

    $app.on("change.bulk", "#sf-file", function () {
        handle_file(this.files[0]);
        this.value = "";
    });

    $app.on("dragover.bulk", "#sf-dropzone", function (event) {
        event.preventDefault();
        $(this).addClass("dragging");
    });

    $app.on("dragleave.bulk", "#sf-dropzone", function () {
        $(this).removeClass("dragging");
    });

    $app.on("drop.bulk", "#sf-dropzone", function (event) {
        event.preventDefault();
        $(this).removeClass("dragging");
        handle_file(event.originalEvent.dataTransfer.files[0]);
    });

    $app.on("click.bulk", "#sf-back-1", () => show_step(1));
    $app.on("click.bulk", "#sf-validate", submit_job);
    $app.on("click.bulk", "#sf-confirm", start_import);
    $app.on("click.bulk", "#sf-cancel", cancel_job);
    $app.on("click.bulk", "#sf-error-download", download_error_report);
    $app.on("click.bulk", "#sf-new", () => frappe.new_doc("Bulk Upload"));

    // ------------------------------------------------------------------
    // Init
    // ------------------------------------------------------------------

    async function init_new() {
        set_status("New Operation");
        show_step(1);

        try {
            const doctypes = await api("get_importable_doctypes");
            if (!doctypes.length) {
                frappe.msgprint(__("You do not have permission to import any DocType."));
                return;
            }
            $q("#sf-doctype").html(
                doctypes.map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join("")
            );
            state.doctype = doctypes[0];
            await load_meta(false);
        } catch (error) {
            // message already shown
        }
    }

    const is_job = !frm.is_new() && frm.doc.status && frm.doc.status !== "Draft";
    if (is_job) {
        set_status(frm.doc.status);
        enter_job_mode();
    } else {
        init_new();
    }

    return {
        docname,
        sync() {
            if (!frm.is_new() && frm.doc.status && frm.doc.status !== "Draft" && !state.timer) {
                poll();
            }
        },
        destroy() {
            state.metaRequest++;
            stop_polling();
            $app.off(".bulk");
        }
    };
}