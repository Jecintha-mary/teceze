frappe.listview_settings["Marketing Lead"] = {
    onload(listview) {
        $(listview.page.wrapper)
            .closest(".page-container")
            .addClass("lead-lightning");
    }
};  