frappe.ui.form.on('Project', {

    setup: function(frm) {
        frm.set_query('custom_sdm', function() {
            return {
                filters: {
                    is_active: 1,
                    service_team: "SDM"
                }
            };
        });
        frm.set_query('custom_sdc_members', function() {
            return {
                filters: {
                    is_active: 1,
                    service_team: "SDC"
                }
            };
        });

        frm.set_query('country', 'custom_site_location', function(doc, cdt, cdn) {
            const row = locals[cdt][cdn];
            return {
                filters: {
                    custom_region: row.region || '',
                    custom_is_active: 1
                }
            };
        });
        
        frm.set_query('city', 'custom_site_location', function(doc, cdt, cdn) {
            const row = locals[cdt][cdn];
            return {
                filters: {
                    country: row.country || '',
                    is_active: 1
                }
            };
        });
    }
});

frappe.ui.form.on('Ticket SLA', {
    'default'(frm, cdt, cdn) {
        const row = locals[cdt][cdn];
        if (!row['default']) return;

        (frm.doc.custom_ticket_sla || []).forEach(d => {
            if (d.name !== cdn && d['default']) {
                frappe.model.set_value(d.doctype, d.name, 'default', 0);
            }
        });
        frm.refresh_field('custom_ticket_sla');
    }
});


// Clear City when the row's Country changes
frappe.ui.form.on('Dispatch Location Items', {
    country(frm, cdt, cdn) {
        frappe.model.set_value(cdt, cdn, 'city', '');
    },
    region(frm, cdt, cdn) {
        frappe.model.set_value(cdt, cdn, 'country', '');
    }
});