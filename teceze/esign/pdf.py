import frappe
from frappe.utils.pdf import get_pdf


class PDFService:

    @staticmethod
    def generate_pdf(doctype, docname, print_format):

        html = frappe.get_print(
            doctype=doctype,
            name=docname,
            print_format=print_format,
            letterhead="Teceze Letter Pad",
            no_letterhead=0,
            as_pdf=False,
        )

        return get_pdf(html)
    