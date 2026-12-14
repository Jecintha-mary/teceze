import frappe
class DocumentBuilder:
    @staticmethod
    def get_print_formats():
        return [
            "Teceze Offer Letter - new",
            "Teceze NDA - New",
            "Teceze Terms of Employment - new"
        ]
    