async function fill_from_applicant(frm) {
    if (!frm.doc.job_applicant) return;

    const a = await frappe.db.get_value(
        "Job Applicant",
        frm.doc.job_applicant,
        ["resume_attachment", "job_title"]
    );
    const applicant = a.message || {};
    console.log("Applicant data:", applicant);

    let description = "";
    if (applicant.job_title) {
        const j = await frappe.db.get_value(
            "Job Opening",
            applicant.job_title,
            "description"
        );
        console.log("Job Opening data:", j.message);
        description = frappe.utils.html2text((j.message || {}).description || "");
    }

    await frm.set_value({
        resume_attachment: applicant.resume_attachment || "",
        job_description: description
    });
}

frappe.ui.form.on("Offer Request", {
    refresh(frm) {
        // Workflow la irunthu new form open aanaa, applicant munnadiye irukkum
        if (
            frm.is_new() &&
            frm.doc.job_applicant &&
            !frm.doc.resume_attachment &&
            !frm.doc.job_description
        ) {
            fill_from_applicant(frm);
        }
    },

    job_applicant(frm) {
        if (!frm.doc.job_applicant) {
            frm.set_value({ resume_attachment: "", job_description: "" });
            return;
        }
        fill_from_applicant(frm);
    }
});