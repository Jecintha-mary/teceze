// The screen itself lives in public/js/policy_gate.js, which loads on every
// Desk page so it can also guard routing. This page only gives it a route.
frappe.pages["company-policies"].on_page_load = function (wrapper) {
	teceze.policy_gate.mount(wrapper);
};

frappe.pages["company-policies"].on_page_show = function () {
	teceze.policy_gate.show();
};
