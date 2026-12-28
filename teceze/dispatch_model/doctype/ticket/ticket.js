// Your Ticket fieldnames
const F = {
    site_name: 'site_name',
    street: 'street',
    city: 'site_city',
    postal_code: 'postal_code',
    country: 'country',
    lat: 'latitude',
    lon: 'longitude',
    map: 'site_map'
};
frappe.ui.form.on("Ticket", {
    
    setup(frm) {

        // Filter only active countries
        frm.set_query("country", function() {
            return {
                filters: {
                    custom_is_active: 1
                }
            };
        });

        frm.set_query("city", function() {

            return {
                filters: {
                    country: frm.doc.country || "",
                    is_active: 1
                }
            };

        });

        frm.set_query("act_time", function() {
            return {
                filters: {
                    is_active: 1
                }
            };
        });
        frm.set_query("client_name",function() {

            return {
                filters: {
                    disabled: 0
                }
            };

        });
        frm.set_query("project_name", function() {
            return {
                filters: {
                    project_type: "External",
                    custom_client : frm.doc.client_name,
                    status: ["not in", ["Completed", "Cancelled"]]
                }
            };
        });
    },
    client_name(frm) {
        if(!frm.doc.client_name){
            frm.set_value("project_name", "");
        }
    },
    country(frm) {

        // Clear city and timezone when country changes
        frm.set_value("city", "");
        
    },
    
	project_name(frm) {
    frm.set_value("site_location", "");
    clear_site_fields(frm);

    if (frm.doc.project_name) {
        load_site_locations(frm);
    }
	},
	

	site_location(frm) {
		if (!frm.doc.site_location) {
			clear_site_fields(frm);
            frm.set_value("filter_time_zone", "");
			return;
		}

		let locations = frm.site_location_data || [];

		let selected = locations.find(row =>
			get_site_label(row) === frm.doc.site_location
		);

		if (selected) {
			frm.set_value("site_name", selected.site_name || "");
			frm.set_value("site_region", selected.region || "");
			frm.set_value("site_city", selected.city || "");
			frm.set_value("country", selected.country || "");
			frm.set_value("street", selected.street || "");
			frm.set_value("postal_code", selected.postal_code || "");
            set_site_timezone(
            frm,
            selected.country,
            selected.city
        );
		}
	},
    refresh(frm) {
        toggle_other_tools(frm);

		if (frm.doc.project_name) {
			load_site_locations(frm);
		}
        if (!frm.is_new()) {
            render_activity_log(frm);
        }
    },

    tools_required(frm) {
        toggle_other_tools(frm);
    },
    onload_post_render(frm) {
        if (!frm.is_new()) {
            render_activity_log(frm);
        }
    },
	 [F.street]: geocode_ticket,
    [F.city]: geocode_ticket,
    [F.postal_code]: geocode_ticket,
    [F.country]: geocode_ticket,
    [F.site_name]: render_ticket_map

});

async function set_site_timezone(frm, country, city) {

    if (!country || !city) {
        await frm.set_value("filter_time_zone", "");
        return;
    }

    const result = await frappe.db.get_list("City", {
        filters: {
            country: country,
            city_name: city,
            is_active: 1
        },
        fields: ["time_zone"],
        limit: 1
    });

    if (result.length && result[0].time_zone) {
        await frm.set_value("filter_time_zone", result[0].time_zone);
    } else {
        await frm.set_value("filter_time_zone", "");
        frappe.show_alert({
            message: __("Timezone not found for this City and Country"),
            indicator: "orange"
        });
    }
}
function toggle_other_tools(frm) {
    let tools = frm.doc.tools_required || [];

    let show_other = tools.some(row => {
        return Object.values(row).includes("Others");
    });

    frm.toggle_display("others", show_other);
    frm.set_df_property("others", "reqd", show_other);

    if (!show_other) {
        frm.set_value("others", "");
    }
}
function render_activity_log(frm) {
	const wrapper = frm.fields_dict.activity_log_html?.$wrapper;
	if (!wrapper) return;

	if (!frm.doc.name || frm.doc.__islocal) {
		wrapper.html(`
			<div style="padding:18px;color:#64748b;font-size:13px;background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;">
				Save the ticket to view activity history.
			</div>
		`);
		return;
	}

	const palette = {
		"Raised": { text: "#4E4780", dot: "#4E4780" },
		"FSO Assigned": { text: "#365A7E", dot: "#365A7E" },
		"In Progress": { text: "#7C5330", dot: "#7C5330" },
        "SDM Pending Approval": { text: "#5A6B2E", dot: "#5A6B2E" },
		"Pending SDC Validation": { text: "#2F6360", dot: "#2F6360" },
		"Rework Required": { text: "#84434F", dot: "#84434F" },
		"Pending Sign-off": { text: "#6E4673", dot: "#6E4673" },
		"Pending FSO Payment": { text: "#2F5F70", dot: "#2F5F70" },
		"Pending SDM Billing": { text: "#695A24", dot: "#695A24" },
		"Pending FSO Head Approval": { text: "#7F4A39", dot: "#7F4A39" },
		"Pending Finance": { text: "#475469", dot: "#475469" },
		"Completed": { text: "#3A6445", dot: "#3A6445" }
	};

	const fallback = { text: "#334155", dot: "#64748b" };

	const get_initials = (name) => {
		const parts = (name || "U").trim().split(/\s+/);
		return parts.length === 1
			? parts[0].slice(0, 2).toUpperCase()
			: (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
	};

	const format_ts = (ts) => {
		if (!ts) return "";
		const m = String(ts).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2}:\d{2})/);
		return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}` : frappe.utils.escape_html(ts);
	};

	frappe.call({
		method: "teceze.dispatch_model.doctype.ticket.ticket.get_ticket_activity_log",
		args: { ticket_name: frm.doc.name },
		callback: (r) => {
			const activities = (r.message && r.message.activities) || [];

			if (!activities.length) {
				wrapper.html(`
					<div style="padding:20px;color:#64748b;font-size:13px;background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;">
						No workflow activity recorded yet.
					</div>
				`);
				return;
			}

			const rowsHtml = activities.map((item, idx) => {
				const oldState = item.old_state || "";
				const newState = item.new_state || "";
				const theme = palette[newState] || fallback;
				const userName = item.user_name || item.user || "User";
				const initials = get_initials(userName);
				const isLast = idx === activities.length - 1;
				const isFirst = idx === 0;

				const titleHtml = oldState
					? `<span style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;line-height:1.4;">
						<span style="color:#64748b;font-size:13.5px;font-weight:500;">
							${frappe.utils.escape_html(oldState)}
						</span>
						<span style="color:#94a3b8;font-size:13px;font-weight:500;">→</span>
						<span style="color:${theme.text};font-size:14px;font-weight:700;">
							${frappe.utils.escape_html(newState)}
						</span>
					</span>`
					: `<span style="color:${theme.text};font-size:14px;font-weight:700;line-height:1.4;">
						${frappe.utils.escape_html(newState)}
					</span>`;

				return `
					<div style="display:grid;grid-template-columns:28px 1fr;gap:12px;position:relative;">
						<!-- Left rail & hollow status ring -->
						<div style="display:flex;flex-direction:column;align-items:center;position:relative;">
							${!isFirst ? `<div style="width:1.5px;height:14px;background:#e2e8f0;"></div>` : `<div style="height:14px;"></div>`}
							<span style="width:10px;height:10px;border-radius:50%;border:2px solid ${theme.dot};background:#ffffff;flex-shrink:0;z-index:1;"></span>
							${!isLast ? `<div style="width:1.5px;flex:1;background:#e2e8f0;min-height:48px;"></div>` : ``}
						</div>

						<!-- Right content block -->
						<div style="padding:10px 4px 16px 0;${!isLast ? "border-bottom:1px solid #f1f5f9;" : "padding-bottom:6px;"}">
							<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px;">
								<div>${titleHtml}</div>
								<div style="font-size:12.5px;color:#64748b;white-space:nowrap;font-variant-numeric:tabular-nums;">
									${format_ts(item.creation)}
								</div>
							</div>

							<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
								<div style="display:flex;align-items:center;gap:10px;">
									<span style="width:26px;height:26px;border-radius:50%;background:#f8fafc;border:1px solid #cbd5e1;color:#475569;font-size:11px;font-weight:600;display:inline-flex;align-items:center;justify-content:center;">
										${frappe.utils.escape_html(initials)}
									</span>
									<span style="font-size:13px;color:#334155;font-weight:500;">
										${frappe.utils.escape_html(userName)}
									</span>
								</div>

								<span style="font-size:12.5px;color:#15803d;font-weight:600;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;">
									<span>✓</span>
									<span>Completed</span>
								</span>
							</div>
						</div>
					</div>
				`;
			}).join("");

			wrapper.html(`
				<div style="background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;padding:12px 18px;">
					${rowsHtml}
				</div>
			`);
		}
	});
}
function load_site_locations(frm) {
    if (!frm.doc.project_name) return;

    frappe.db.get_doc("Project", frm.doc.project_name).then(project => {

        let locations = project.custom_site_location || [];

        frm.site_location_data = locations;

        let $input = frm.fields_dict.site_location.$input;

        if (!$input) return;

        // NEW: create the dropdown only once (replaces datalist)
        if (!frm.site_awesomplete) {
            frm.site_awesomplete = new Awesomplete($input[0], {
                minChars: 0,
                sort: false
            });

            // show list on click
            $input.on("focus click", () => frm.site_awesomplete.evaluate());

            // save the selected value
            $input.on("awesomplete-selectcomplete", () => {
                frm.set_value("site_location", $input.val());
            });

            // scroll inside the list
            $(frm.site_awesomplete.ul).css({
                "max-height": "300px",
                "overflow-y": "auto",
                "width": "100%"
            });
        }

        // load all locations into the dropdown
        frm.site_awesomplete.maxItems = locations.length;
        frm.site_awesomplete.list = locations.map(get_site_label);
    });
}

// Display complete site row
function get_site_label(row) {
    return [
        row.site_name,
        row.region,
        row.city,
        row.country,
        row.street,
        row.postal_code
    ].filter(value => value).join(" | ");
}


// Populate Ticket fields
function fill_site_details(frm, selected) {
    frm.set_value("site_name", selected.site_name || "");
    frm.set_value("site_region", selected.region || "");
    frm.set_value("site_city", selected.city || "");
    frm.set_value("country", selected.country || "");
    frm.set_value("street", selected.street || "");
    frm.set_value("postal_code", selected.postal_code || "");
}



// Display complete child table row
function get_site_label(row) {
    return [
        row.site_name,
        row.region,
        row.city,
        row.country,
        row.street,
        row.postal_code
    ].filter(value => value).join(" | ");
}


// Populate Ticket fields
function fill_site_details(frm, selected) {

    frm.set_value("site_name", selected.site_name || "");
    frm.set_value("site_region", selected.region || "");
    frm.set_value("site_city", selected.city || "");
    frm.set_value("country", selected.country || "");
    frm.set_value("street", selected.street || "");
    frm.set_value("postal_code", selected.postal_code || "");
}


// Clear site details
function clear_site_fields(frm) {

    [
        "site_name",
        "site_region",
        "site_city",
        "street",
        "country",
        "postal_code"
    ].forEach(field => {
        frm.set_value(field, "");
    });
}


function get_site_label(row) {
    return [
        row.site_name,
        row.region,
        row.city,
        row.country,
        row.street,
        row.postal_code
    ].map(value => value || "-").join(" , ");
}

function clear_site_fields(frm) {
    [
        "site_name",
        "site_region",
        "site_city",
        "country",
        "street",
        "postal_code"
    ].forEach(field => {
        frm.set_value(field, "");
    });
}




function ticket_address(doc) {
    return [doc[F.street], doc[F.city], doc[F.postal_code], doc[F.country]]
        .filter(Boolean).join(', ');
}

// Load Leaflet once (free, from CDN)
function load_leaflet() {
    if (window.L) return Promise.resolve();
    if (window._leaflet_loading) return window._leaflet_loading;
    window._leaflet_loading = new Promise((resolve, reject) => {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(css);

        const js = document.createElement('script');
        js.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        js.onload = resolve;
        js.onerror = reject;
        document.head.appendChild(js);
    });
    return window._leaflet_loading;
}

async function render_ticket_map(frm) {
    const field = frm.fields_dict[F.map];
    if (!field) return;

    const lat = frm.doc[F.lat], lon = frm.doc[F.lon];
    if (frm._site_map) { frm._site_map.remove(); frm._site_map = null; }
    if (!lat || !lon) { field.$wrapper.html(''); return; }

    const name = frm.doc[F.site_name] || frm.doc[F.city] || 'Site';

    field.$wrapper.html(`
      <style>
        .site-map-box{position:relative;width:100%;max-width:420px;height:200px;
          border:1px solid var(--border-color);border-radius:12px;overflow:hidden;cursor:pointer}
        .site-map-box .leaflet-container{cursor:pointer}
        .site-map-box .leaflet-control-attribution{font-size:8px;padding:0 4px;
          background:rgba(255,255,255,.6);color:#666}
        .site-map-box .leaflet-control-attribution a{color:#666}
        .site-map-label{font-weight:600;font-size:12px;padding:2px 8px;border-radius:6px}
      </style>
      <div class="site-map-box"><div class="site-map-canvas" style="width:100%;height:100%"></div></div>`);

    await load_leaflet();

    const el = field.$wrapper.find('.site-map-canvas')[0];
    const map = L.map(el, {
        center: [lat, lon],
        zoom: 15,
        zoomControl: false,
        dragging: false,
        scrollWheelZoom: false,
        doubleClickZoom: false,
        boxZoom: false,
        keyboard: false,
        touchZoom: false
    });

    map.attributionControl.setPrefix(false);   // removes "Leaflet" text
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OSM'
    }).addTo(map);

    L.circleMarker([lat, lon], {
        radius: 8, color: '#fff', weight: 2, fillColor: '#e53935', fillOpacity: 1
    })
    .bindTooltip(frappe.utils.escape_html(name), {
        permanent: true, direction: 'top', offset: [0, -8], className: 'site-map-label'
    })
    .addTo(map);

    map.on('click', () => window.open(`https://www.google.com/maps?q=${lat},${lon}`, '_blank'));

    // fix size if the map is inside a tab or section that was hidden when drawn
    setTimeout(() => map.invalidateSize(), 300);
    frm._site_map = map;
}

let geo_timer;
function geocode_ticket(frm) {
    clearTimeout(geo_timer);
    geo_timer = setTimeout(async () => {          // wait until typing stops
        const address = ticket_address(frm.doc);
        if (!address) { render_ticket_map(frm); return; }
        try {
            const res = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q='
                                    + encodeURIComponent(address));
            const data = await res.json();
            if (data.length) {
                await frm.set_value({
                    [F.lat]: parseFloat(data[0].lat),
                    [F.lon]: parseFloat(data[0].lon)
                });
            } else {
                await frm.set_value({ [F.lat]: 0, [F.lon]: 0 });
                frappe.show_alert({ message: __('Address not found on map: {0}', [address]), indicator: 'orange' });
            }
        } catch (e) {
            console.error('Geocoding failed', e);
        }
        render_ticket_map(frm);
    }, 1200);
}

