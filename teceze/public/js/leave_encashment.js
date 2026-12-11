frappe.ui.form.on("Leave Encashment", {
    setup: function (frm) {
		frm.set_query("employee", function () {
			return {
				filters: {
					status: "Active",
					employment_type: "Full-Time",
				},
			};
		});
	},
	refresh: function (frm) {
        check_employee_location(frm);
    },

    employee: function (frm) {
        check_employee_location(frm);
    },
	
	encashment_date: function (frm) {
		if (!frm.doc.encashment_date) return;
		if (frappe.user_roles.includes("HR Manager") || frappe.user_roles.includes("Administrator")) return;

		let d = moment(frm.doc.encashment_date);

		// moment months start from 0, so December = 7
		let is_valid = d.month() === 7 && d.date() >= 1 && d.date() <= 7;

		if (!is_valid) {
			frappe.throw(
				__("Leave Encashment can be applied only from 1st to 7th December.")
			);
		}
	},
});
function check_employee_location(frm) {
    if (!frm.doc.employee) {
        frm.toggle_display("encashment_amount", true);
        return;
    }

    frappe.db.get_value(
        "Employee",
        frm.doc.employee,
        "custom_work_location"
    ).then(r => {
        let location =
            (r.message.custom_work_location || "").trim().toLowerCase();

        let is_sri_lanka = location.includes("jaffna");

        frm.toggle_display("encashment_amount", !is_sri_lanka);
    });
}
