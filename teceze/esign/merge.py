from io import BytesIO

try:
    from pypdf import PdfReader, PdfWriter
except ImportError:
    from PyPDF2 import PdfReader, PdfWriter


class PDFMergeService:

    @staticmethod
    def merge_pdfs(pdf_list):


        writer = PdfWriter()

        for pdf in pdf_list:

            if not pdf:
                continue

            reader = PdfReader(BytesIO(pdf))

            for page in reader.pages:
                writer.add_page(page)

        output = BytesIO()

        writer.write(output)

        output.seek(0)

        return output.read()