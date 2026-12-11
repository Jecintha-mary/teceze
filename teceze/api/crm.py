from teceze.api.mobile_app.crud import CRUD
import frappe

@frappe.whitelist(allow_guest=True)
def lead():
#    if frappe.request.method != "POST":
#            frappe.throw(
#                "Only POST requests are allowed",
#                frappe.PermissionError
#               )
   return CRUD.handle(
           doctype="Lead",
            permission=True,
            authentication_required=False
       )
    