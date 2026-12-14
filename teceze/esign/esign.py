import base64

import fitz  # PyMuPDF  ->  bench pip install pymupdf

import frappe
from frappe.utils import escape_html, get_datetime, get_url, now_datetime
from frappe.utils.pdf import get_pdf
from teceze.teceze.overrides.job_offer import sync_job_applicant_status


from teceze.esign.token import TokenService

DOCTYPE = "E-Sign Request"
SIGNABLE = ("Pending", "Email Sent", "Viewed")


def set_state(doctype, name, state, status=None):
    """workflow_state + status rendayum update pannum (workflow validation bypass)."""
    values = {"status": status or state}
    wf_field = frappe.db.get_value(
        "Workflow", {"document_type": doctype, "is_active": 1}, "workflow_state_field"
    )
    if wf_field:
        values[wf_field] = state
    frappe.db.set_value(doctype, name, values)


ESIGN_TO_JOB_OFFER = {
    "Pending": "Awaiting Response",
    "Email Sent": "Awaiting Response",
    "Viewed": "Awaiting Response",
    "Signed": "Accepted",
    "Rejected": "Rejected",
    "Expired": "Expired",
    "Cancelled": "Cancelled",
}
# Ovvoru document-oda signature/date idathai PDF text-ah vechi kandupidikkum.
# mode "text"  -> andha text irukkura idathulaye signature (placeholder text-ah cover pannum)
# mode "below" -> andha label-ku keezha irukkura box-la signature
FILLS = [
    {"key": "offer_date",   "find": "received the letter of offer on"},
    {"key": "joining_date", "find": "join service on"},
]
STAMP_RULES = {
    "Offer Letter": {
        "sig": {"mode": "right", "find": "Signature", "first": False,
                "w": 150, "h": 28, "dx": 16, "dy": -2},
        "date": {"mode": "right", "find": "Date:", "dx": 20},
    },
    "NDA": {
        "sig": {"mode": "below", "find": "Employee Signature", "first": False, "w": 160, "h": 32, "gap": 8},
        "date": None,
    },
    "Terms of Employment": {
        "sig": {"mode": "right", "find": "Signature", "first": False,
                "w": 170, "h": 28, "dx": 34, "dy": -2},
        "date": {"mode": "right", "find": "Date", "dx": 58},
        "fills": FILLS,
    },
}

def sync_job_offer_status(doc, method=None):
    if not doc.job_offer:
        return

    new_status = ESIGN_TO_JOB_OFFER.get(doc.status)
    if not new_status:
        return

    meta = frappe.get_meta("Job Offer")
    options = (meta.get_field("status").options or "").split("\n")
    if new_status not in options:
        frappe.log_error(f"'{new_status}' not in Job Offer status options: {options}",
                         "E-Sign to Job Offer sync")
        return

    if frappe.db.get_value("Job Offer", doc.job_offer, "status") == new_status:
        return

    frappe.db.set_value("Job Offer", doc.job_offer, "status", new_status)

    # db.set_value does not fire Job Offer hooks, so update the applicant directly
    sync_job_applicant_status(frappe.get_doc("Job Offer", doc.job_offer))


def _find(pdf, text, first):
    pages = range(len(pdf)) if first else range(len(pdf) - 1, -1, -1)
    for pno in pages:
        hits = pdf[pno].search_for(text)
        if hits:
            return pno, (hits[0] if first else hits[-1])
    return None, None


def locate_fields(pdf, doc_type):
    """Signature box + date + fill-in blanks position-ah kandupidikkum."""
    out = {"sig": None, "date": None, "cover": None, "fills": []}
    rule = STAMP_RULES.get(doc_type)

    if rule:
        s = rule["sig"]
        pno, r = _find(pdf, s["find"], s["first"])
        if r:
            if s["mode"] == "right":
                # box sits on the line, to the right of the label
                x0 = r.x1 + s.get("dx", 6)
                top = r.y1 + 3 - s["h"] + s.get("dy", 0)
                out["sig"] = (pno, fitz.Rect(x0, top, x0 + s["w"], top + s["h"]))
            else:
                if s["mode"] == "text":
                    top = r.y0 - 2
                    out["cover"] = (pno, r)  # covers the placeholder text
                else:
                    top = r.y1 + s["gap"]
                out["sig"] = (pno, fitz.Rect(r.x0, top, r.x0 + s["w"], top + s["h"]))

        d = rule.get("date")
        if d:
            pno, r = _find(pdf, d["find"], False)
            if r:
                if d["mode"] == "right":
                    pt = (r.x1 + d.get("dx", 10), r.y1 - 4)
                else:
                    pt = (r.x0 + 4, r.y1 + 22)
                out["date"] = (pno, pt)

        for fl in rule.get("fills", []):
            pno, r = _find(pdf, fl["find"], False)
            if r:
                out["fills"].append((pno, (r.x1 + 8, r.y1 - 3), fl["key"]))

    if not out["sig"]:  # label kidaikkala na last page-la keezha
        last = len(pdf) - 1
        h = pdf[last].rect.height
        out["sig"] = (last, fitz.Rect(50, h - 150, 210, h - 108))
    return out

def stamp_document(pdf_bytes, doc_type, png_bytes, date_text,values=None):
    """Signature + date-ah PDF-la stamp panni fitz document return pannum."""
    pdf = fitz.open(stream=pdf_bytes, filetype="pdf")
    f = locate_fields(pdf, doc_type)

    if f["cover"]:
        pno, r = f["cover"]
        pdf[pno].draw_rect(r, color=None, fill=(1, 1, 1))
    pno, box = f["sig"]
    pdf[pno].insert_image(box, stream=png_bytes, keep_proportion=True)
    if f["date"]:
        pno, pt = f["date"]
        pdf[pno].insert_text(pt, date_text, fontsize=10)
    for pno, pt, key in f["fills"]:
        val = (values or {}).get(key)
        if val:
            pdf[pno].insert_text(pt, val, fontsize=10)
    return pdf


def layout_for_browser(pdf, doc_type):
    """Browser-ku: page sizes + signature/date box coordinates (PDF points)."""
    f = locate_fields(pdf, doc_type)
    pno, box = f["sig"]
    layout = {
        "pages": [{"w": p.rect.width, "h": p.rect.height} for p in pdf],
        "sig": {"page": pno, "x0": box.x0, "y0": box.y0, "x1": box.x1, "y1": box.y1},
        "date": None,
    }
    if f["date"]:
        dpno, (x, y) = f["date"]
        layout["date"] = {"page": dpno, "x0": x, "y0": y - 11, "x1": x + 85, "y1": y + 3}
    return layout


# ----------------------------------------------------------------------
# Helpers
# ----------------------------------------------------------------------
def _get_request(token):
    if not token:
        frappe.throw("Invalid signing link")
    try:
        plain = TokenService.decrypt(token)
    except Exception:
        frappe.throw("Invalid signing link")
    name = frappe.db.get_value(DOCTYPE, {"token": plain})
    if not name:
        frappe.throw("Invalid signing link")
    doc = frappe.get_doc(DOCTYPE, name)

    if doc.status in SIGNABLE and doc.expires_on and now_datetime() > get_datetime(doc.expires_on):
        doc.db_set("status", "Expired")
        doc.status = "Expired"
        doc.workflow_state = "Expired"
    return doc


def _file_bytes(file_url):
    file_name = frappe.db.get_value("File", {"file_url": file_url})
    if not file_name:
        frappe.throw("Document not found")
    return frappe.get_doc("File", file_name).get_content()
def _applicant_name(doc):
    if doc.job_offer:
        name = frappe.db.get_value("Job Offer", doc.job_offer, "applicant_name")
        if name:
            return name
    return doc.applicant_name or ""


def _certificate_pdf(doc, signature_b64, signer_name):
    sig_img = f"data:image/png;base64,{signature_b64}"
    html = f"""
    <div style="font-family:Arial,sans-serif;padding:40px;">
      <h2 style="margin-bottom:4px;">Electronic Signature Certificate</h2>
      <hr>
      <p><b>Document:</b> {escape_html(doc.document_type or 'Offer Document')} ({escape_html(doc.job_offer or doc.name)})</p>
      <p><b>Signed by:</b> {escape_html(signer_name)}</p>
      <p><b>Email:</b> {escape_html(doc.applicant_email or '')}</p>
      <p><b>Signed on:</b> {escape_html(str(doc.signed_on))}</p>
      <p><b>IP address:</b> {escape_html(doc.ip_address or '')}</p>
      <p><b>Request ID:</b> {escape_html(doc.name)}</p>
      <p style="margin-top:30px;"><b>Signature:</b></p>
      <div style="border:1px solid #ccc;display:inline-block;padding:10px;">
        <img src="{sig_img}" style="width:300px;">
      </div>
      <p style="margin-top:30px;font-size:12px;color:#555;">
        The signer agreed to sign this document electronically.
      </p>
    </div>
    """
    return get_pdf(html)

def _fmt(d, with_time=False):
    if not d:
        return ""
    return get_datetime(d).strftime("%d-%m-%Y %I:%M %p" if with_time else "%d-%m-%Y")

def _fill_values(doc):
    joining = ""
    if doc.job_offer:
        joining = frappe.db.get_value("Job Offer", doc.job_offer, "custom_joining_date")
    return {
        # offer release date + time = E-Sign request anuppina neram
        "offer_date": _fmt(doc.requested_on or doc.creation, with_time=True),
        "joining_date": _fmt(joining),
    }


def _build_signed_pdf(doc, png_bytes, signature_b64, signer_name):
    signed_on = get_datetime(doc.signed_on)
    pdf = stamp_document(
        _file_bytes(doc.original_document), doc.document_type, png_bytes,
        signed_on.strftime("%d-%m-%Y"), values=_fill_values(doc),
    )
    return pdf.tobytes(garbage=3, deflate=True)


# ----------------------------------------------------------------------
# Candidate side (guest)
# ----------------------------------------------------------------------
@frappe.whitelist(allow_guest=True)
def get_document(key):
    doc = _get_request(key)

    if doc.status in ("Pending", "Email Sent"):
        doc.db_set({"status": "Viewed", "viewed_on": now_datetime()})
        frappe.db.set_value(DOCTYPE, doc.name, "viewed_on", now_datetime())
        doc.status = "Viewed"                                           # memory-la update
        doc.workflow_state = "Viewed"

    signable = doc.status in SIGNABLE
    status = "Pending" if signable else doc.status

    out = {
        "status": status,
        "document_type": doc.document_type,
         "applicant_name": _applicant_name(doc),
        "original_document": f"{get_url()}/api/method/teceze.esign.esign.download_original?token={key}",
        "page_image_url": f"{get_url()}/api/method/teceze.esign.esign.get_page_image?token={key}&page=",
        "layout": None,
    }
    if signable:
        pdf = fitz.open(stream=_file_bytes(doc.original_document), filetype="pdf")
        out["layout"] = layout_for_browser(pdf, doc.document_type)
    return out


@frappe.whitelist(allow_guest=True)
def get_page_image(token, page=0):
    doc = _get_request(token)
    if doc.status not in SIGNABLE:
        frappe.throw("Link expired")
    pdf = fitz.open(stream=_file_bytes(doc.original_document), filetype="pdf")
    page = int(page)
    if page < 0 or page >= len(pdf):
        frappe.throw("Invalid page")
    png = pdf[page].get_pixmap(dpi=100).tobytes("png")
    frappe.local.response.filename = f"page_{page + 1}.png"
    frappe.local.response.filecontent = png
    frappe.local.response.type = "download"
    frappe.local.response.content_type = "image/png"
    frappe.local.response.display_content_as = "inline"


@frappe.whitelist(allow_guest=True)
def download_original(token):
    doc = _get_request(token)
    if doc.status not in SIGNABLE + ("Signed",):
        frappe.throw("Link expired")
    frappe.local.response.filename = f"{(doc.document_type or 'Document').replace(' ', '_')}.pdf"
    frappe.local.response.filecontent = _file_bytes(doc.original_document)
    frappe.local.response.type = "pdf"


@frappe.whitelist(allow_guest=True)
def submit_signature(key, signer_name, signature, signature_type="Draw"):
    doc = _get_request(key)

    # double-sign thadukka
    status = frappe.db.get_value(DOCTYPE, doc.name, "status", for_update=True)
    if status not in SIGNABLE:
        frappe.throw("This document can no longer be signed")

    signer_name = (signer_name or "").strip() or _applicant_name(doc)

    prefix = "data:image/png;base64,"
    if not signature or not signature.startswith(prefix) or len(signature) > 2_000_000:
        frappe.throw("Invalid signature")
    sig_b64 = signature[len(prefix):]
    png_bytes = base64.b64decode(sig_b64)

    # 1) Signature image -> File -> signature_image field
    sig_file = frappe.get_doc({
        "doctype": "File",
        "file_name": f"signature_{doc.name}.png",
        "content": png_bytes,
        "attached_to_doctype": DOCTYPE,
        "attached_to_name": doc.name,
        "attached_to_field": "signature_image",
        "is_private": 1,
    }).insert(ignore_permissions=True)

    doc.signature_image = sig_file.file_url
    doc.signature_type = signature_type if signature_type in ("Draw", "Type") else "Draw"
    doc.signer_name = signer_name
    doc.ip_address = frappe.local.request_ip
    doc.signed_on = now_datetime()

    # 2) Signed PDF -> File -> signed_document field
    signed_pdf = _build_signed_pdf(doc, png_bytes, sig_b64, signer_name)
    signed_file = frappe.get_doc({
        "doctype": "File",
        "file_name": f"Signed_{doc.name}.pdf",
        "content": signed_pdf,
        "attached_to_doctype": DOCTYPE,
        "attached_to_name": doc.name,
        "attached_to_field": "signed_document",
        "is_private": 1,
    }).insert(ignore_permissions=True)

    doc.signed_document = signed_file.file_url
    # doc.status = "Signed"
    doc.save(ignore_permissions=True)
    set_state(DOCTYPE, doc.name, "Signed") 
    frappe.db.commit()

    # innum sign pannanum-nu irukkura documents
    remaining = frappe.get_all(
        DOCTYPE,
        filters={"job_offer": doc.job_offer, "status": ["in", list(SIGNABLE)], "name": ["!=", doc.name]},
        fields=["name", "document_type", "signing_url"],
        order_by="creation asc",
    )
    next_doc = remaining[0] if remaining else None

    if not remaining:
        _all_signed(doc)

    return {
        "ok": True,
        "remaining": len(remaining),
        "next_url": next_doc.signing_url if next_doc else None,
        "next_label": next_doc.document_type if next_doc else None,
    }


def _all_signed(doc):
    if doc.job_offer:
        set_state("Job Offer", doc.job_offer, "Accepted")
    if doc.job_applicant:
        set_state("Job Applicant", doc.job_applicant, "Offer Accepted")
    frappe.db.commit()
    try:
        signed = frappe.get_all(
            DOCTYPE,
            filters={"job_offer": doc.job_offer, "status": "Signed"},
            fields=["signed_document", "document_type"],
        )
        attachments = [
            {"fname": f"Signed_{(s.document_type or 'Document').replace(' ', '_')}.pdf",
             "fcontent": _file_bytes(s.signed_document)}
            for s in signed if s.signed_document
        ]
        if doc.applicant_email:
            frappe.sendmail(
                recipients=[doc.applicant_email],
                subject="Your signed Offer documents",
                message=f"Hi {escape_html(doc.applicant_name or '')},<br><br>"
                        "Thank you for signing. Your signed documents are attached.",
                attachments=attachments,
            )
    except Exception:
        frappe.log_error(title="E-Sign: signed copies email failed")