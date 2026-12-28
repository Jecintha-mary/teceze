
frappe.listview_settings["Salary Slip"] = frappe.listview_settings["Salary Slip"] || {};
{
	const settings = frappe.listview_settings["Salary Slip"];
	settings.add_fields = [...new Set([...(settings.add_fields || []), "employee", "employee_name"])];
}

frappe.listview_settings["Salary Slip"].onload = function (listview) {
	frappe.call({
		method: "teceze.teceze.overrides.salary_slip.get_my_personal_email_context",
		callback(r) {
			const me = r.message || {};
			if (!me.name) return; // only users linked to an Employee
			listview.page.add_actions_menu_item(__("Send to Personal Email"), () =>
				send_selected_to_personal_email(listview, me)
			);
		},
	});
};

function send_selected_to_personal_email(listview, me) {
	const selected = listview.get_checked_items();
	if (!selected.length) {
		frappe.msgprint(__("Please select the Salary Slips to email."));
		return;
	}

	if (!me.personal_email) {
		frappe.msgprint({
			title: __("Personal Email Missing"),
			indicator: "red",
			message: __("Personal Email is not set on your Employee record. Please contact HR to update it."),
		});
		return;
	}

	const others = selected.filter((d) => d.employee !== me.name);
	if (others.length) {
		frappe.msgprint({
			title: __("Not Allowed"),
			indicator: "red",
			message:
				__("You can only send your own Salary Slips. Please unselect:") +
				"<br>" +
				others.map((d) => `${d.name} (${d.employee_name || d.employee})`).join("<br>"),
		});
		return;
	}

	const names = selected.map((d) => d.name);
	frappe.confirm(
		__("Send {0} Salary Slip(s) to {1}?", [names.length, me.personal_email.bold()]),
		() => {
			frappe.call({
				method: "teceze.teceze.overrides.salary_slip.send_salary_slips_to_personal_email",
				args: { names },
				freeze: true,
				freeze_message: __("Sending Salary Slips..."),
				callback(r) {
					if (r.exc || !r.message) return;
					const sent = r.message.filter((d) => d.status === "Queued");
					const not_sent = r.message.filter((d) => d.status !== "Queued");

					let msg = `<p>${__("{0} Salary Slip(s) queued to be sent to {1}.", [
						sent.length,
						me.personal_email,
					])}</p>`;
					if (not_sent.length) {
						msg +=
							`<p><b>${__("Not sent:")}</b></p><ul>` +
							not_sent.map((d) => `<li>${d.salary_slip}: ${d.message}</li>`).join("") +
							"</ul>";
					}
					frappe.msgprint({
						title: __("Send to Personal Email"),
						indicator: not_sent.length ? "orange" : "green",
						message: msg,
					});
					listview.clear_checked_items();
				},
			});
		}
	);
}
