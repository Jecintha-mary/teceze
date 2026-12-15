
// frappe.ui.form.on("Ats Score Configuration", {
//     refresh(frm) {
//         load_screening_field_options(frm);
//     }
// });

// async function load_screening_field_options(frm) {
//     const grid = frm.fields_dict.screening_criteria?.grid;

//     if (!grid) return;

//     try {
//         const [opening_response, applicant_response] = await Promise.all([
//             frappe.call({
//                 method: "teceze.teceze.overrides.screening_configuration.get_screening_fields",
//                 args: { doctype: "Job Opening" }
//             }),
//             frappe.call({
//                 method: "teceze.teceze.overrides.screening_configuration.get_screening_fields",
//                 args: { doctype: "Job Applicant" }
//             })
//         ]);

//         const opening_options = [
//             "",
//             ...(opening_response.message || []).map(field => field.fieldname)
//         ].join("\n");

//         const applicant_options = [
//             "",
//             ...(applicant_response.message || []).map(field => field.fieldname)
//         ].join("\n");

//         grid.update_docfield_property(
//             "job_opening_field",
//             "options",
//             opening_options
//         );

//         grid.update_docfield_property(
//             "job_applicant_field",
//             "options",
//             applicant_options
//         );

//         grid.refresh();

//     } catch (error) {
//         console.error("Resume Screening field loading failed:", error);
//         frappe.msgprint("Unable to load Resume Screening fields.");
//     }
// }
