frappe.ui.form.on("Salary Slip", {
	refresh(frm) {
		if (frm.doc.docstatus !== 1 || !frm.doc.employee) return;

		// Only the employee this slip belongs to sees the button (the server enforces it too).
		frappe.call({
			method: "teceze.teceze.overrides.salary_slip.get_personal_email_send_context",
			args: { salary_slip: frm.doc.name },
			callback(r) {
				if (r.message && r.message.allowed) {
					add_personal_email_button(frm, r.message.personal_email);
				}
			},
		});
	},
});

function add_personal_email_button(frm, email) {
	const btn = frm.add_custom_button(
		__("Send to Personal Email"),
		() => {
			if (!email) {
				frappe.msgprint({
					title: __("Personal Email Missing"),
					indicator: "red",
					message: __(
						"Personal Email is not set on your Employee record. Please contact HR to update it."
					),
				});
				return;
			}

			frappe.confirm(__("Send this Salary Slip to {0}?", [email.bold()]), () => {
				frappe.call({
					method: "teceze.teceze.overrides.salary_slip.send_salary_slip_to_personal_email",
					args: { salary_slip: frm.doc.name },
					freeze: true,
					freeze_message: __("Sending Salary Slip..."),
					callback(r) {
						if (r.exc) return;
						frappe.show_alert({
							message: __("Salary Slip queued to be sent to {0}", [r.message]),
							indicator: "green",
						});
						frm.reload_doc();
					},
				});
			});
		}
	);
	teceze_inject_personal_email_btn_style();
	btn.addClass("teceze-personal-email-btn");
}

// Gradient style for the "Send to Personal Email" button (teal -> navy).
function teceze_inject_personal_email_btn_style() {
	if (document.getElementById("teceze-personal-email-btn-style")) return;
	const style = document.createElement("style");
	style.id = "teceze-personal-email-btn-style";
	style.textContent = `
		.btn.teceze-personal-email-btn {
			background: linear-gradient(135deg, #0f8a8c 0%, #1e3f7a 100%);
			color: #fff;
			border: none;
			border-radius: 8px;
			font-weight: 600;
			box-shadow: 0 1px 3px rgba(15, 60, 110, 0.35);
		}
		.btn.teceze-personal-email-btn:hover,
		.btn.teceze-personal-email-btn:focus {
			background: linear-gradient(135deg, #0c7a7c 0%, #18346a 100%);
			color: #fff;
		}
	`;
	document.head.appendChild(style);
}

