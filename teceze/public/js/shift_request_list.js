
frappe.listview_settings["Shift Request"] = {

    onload(listview) {

        listview.page.add_inner_button(
            __("View My Shift Roaster"),
            function () {

                let dialog = new frappe.ui.Dialog({
                    title: "My Existing Shift Assignments",
                    size: "large",

                    fields: [
                        {
                            label: "Select Month",
                            fieldname: "selected_month",
                            fieldtype: "Date",
                            default: frappe.datetime.get_today(),
                            reqd: 1
                        },
                        {
                            fieldname: "shift_details",
                            fieldtype: "HTML"
                        }
                    ],

                    primary_action_label: "View Shifts",

                    primary_action(values) {

                        frappe.call({
                            method: "teceze.teceze.overrides.shift_request.get_my_shift_assignments",
                            args: {
                                month: values.selected_month
                            },
                            freeze: true,
                            freeze_message: "Loading your shifts...",

                            callback(r) {

                                let assignments = r.message || [];

                                if (!assignments.length) {
                                    dialog.fields_dict.shift_details.$wrapper.html(`
                                        <p class="text-muted">
                                            No shift assignments found for this month.
                                        </p>
                                    `);
                                    return;
                                }

                                // Show imported roster shifts first
                                assignments.sort((a, b) => {
                                    return Number(b.is_monthly_roster_import || 0) -
                                           Number(a.is_monthly_roster_import || 0);
                                });

                                let rows = "";

                                assignments.forEach(d => {

                                    let is_assigned = Number(d.is_monthly_roster_import) === 1;

                                    let row_style = is_assigned
                                        ? `background-color: #e6f4ea; font-weight: 600;`
                                        : "";

                                    let assigned_badge = is_assigned
                                        ? `<span class="indicator-pill green">Assigned Shift</span>`
                                        : "";

                                    rows += `
                                        <tr style="${row_style}">
                                            <td>
                                                ${frappe.utils.escape_html(d.shift_type || "")}
                                                ${assigned_badge}
                                            </td>
                                            <td>
                                                ${frappe.datetime.str_to_user(d.start_date)}
                                            </td>
                                            <td>
                                                ${d.end_date
                                                    ? frappe.datetime.str_to_user(d.end_date)
                                                    : "No end date"}
                                            </td>
                                        </tr>
                                    `;
                                });

                                let html = `
                                    <div style="overflow-x:auto;">
                                        <table class="table table-bordered">
                                            <thead>
                                                <tr>
                                                    <th>Shift Type</th>
                                                    <th>Start Date</th>
                                                    <th>End Date</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                ${rows}
                                            </tbody>
                                        </table>
                                    </div>
                                `;

                                dialog.fields_dict.shift_details.$wrapper.html(html);
                            }
                        });
                    }
                });

                dialog.show();
            }
        );
    }
};
