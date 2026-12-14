// // Client Script -> DocType: Job Offer -> Form
// frappe.ui.form.on("Job Offer", {
//     refresh(frm) {
//         if (frm.is_new() || frm.doc.status !== "Awaiting Response") return;

//         frm.add_custom_button("Send for E-Sign", () => {
//             frappe.confirm(
//                 `Send offer letter to ${frm.doc.applicant_email} for e-signature?`,
//                 () => {
//                     frappe.call({
//                         method: "teceze.api.esign.send_offer_for_signature",
//                         args: { job_offer: frm.doc.name },
//                         freeze: true,
//                         freeze_message: "Sending...",
//                         callback: (r) => {
//                             if (r.message) {
//                                 frappe.msgprint(`Sent. E-Sign Request: ${r.message}`);
//                             }
//                         },
//                     });
//                 }
//             );
//         });

//         frm.add_custom_button("View E-Sign Requests", () => {
//             frappe.set_route("List", "E-Sign Request", { job_offer: frm.doc.name });
//         });
//     },
// });