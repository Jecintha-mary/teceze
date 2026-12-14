# apps/teceze/teceze/esign/email.py
import frappe
from frappe.utils import escape_html, get_url

LOGO_PATH = "/files/teceze-logo.png"  # upload as a Public file, then fix the filename
BRAND = "#1769e0"
EXPIRY_DAYS = 7

# Optional one-line descriptions, keyed by document_type. Unknown types just skip the subtitle.
DOC_SUBTITLES = {
    "Offer Letter": "Terms of your offer",
    "NDA": "Confidentiality terms",
    "Terms of Employment": "Conditions of your role",
}


class EmailService:
    @staticmethod
    def _row(idx, r):
        doc_type = escape_html(r.document_type or "")
        subtitle = DOC_SUBTITLES.get(r.document_type or "", "")
        subtitle_html = (
            f'<br><span style="font-size:13px;color:#6b7280;">{escape_html(subtitle)}</span>'
            if subtitle
            else ""
        )
        return f"""
    <tr><td style="padding:8px 32px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
             style="border:1px solid #e5e7eb;border-radius:8px;">
        <tr>
          <td width="48" valign="middle" style="padding:16px 0 16px 16px;">
            <div style="width:32px;height:32px;line-height:32px;border-radius:50%;background:#e8f0fe;
                        color:{BRAND};font-weight:600;text-align:center;font-size:14px;">{idx}</div>
          </td>
          <td valign="middle" style="padding:16px 12px;font-size:15px;color:#111827;">
            <strong>{doc_type}</strong>{subtitle_html}
          </td>
          <td align="right" valign="middle" style="padding:16px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td bgcolor="{BRAND}" style="border-radius:6px;">
                <a href="{r.signing_url}" target="_blank"
                   style="display:inline-block;padding:10px 20px;font-size:14px;font-weight:600;
                          color:#ffffff;text-decoration:none;border-radius:6px;">Review &amp; Sign</a>
              </td></tr></table>
          </td>
        </tr>
      </table>
    </td></tr>"""

    @staticmethod
    def send_requests(requests):
        first = requests[0]
        name = escape_html(first.applicant_name or "")
        logo_url = get_url(LOGO_PATH)

        rows = "".join(
            EmailService._row(idx, r) for idx, r in enumerate(requests, start=1)
        )

        message = f"""
<div style="margin:0;padding:0;background:#f3f4f6;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f4f6;padding:24px 12px;">
<tr><td align="center">

  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"
         style="width:100%;max-width:600px;background:#ffffff;border-radius:10px;overflow:hidden;
                border:1px solid #e5e7eb;font-family:Segoe UI,Helvetica,Arial,sans-serif;">

    <!-- Logo -->
    <tr>
      <td style="padding:28px 32px 20px;border-bottom:4px solid {BRAND};background:#ffffff;">
        <img src="{logo_url}" alt="TECEZE" width="160"
             style="display:block;border:0;outline:none;height:auto;max-width:160px;">
      </td>
    </tr>

    <!-- Welcome banner -->
    <tr>
      <td style="background:#0f2a4a;padding:22px 32px;">
        <div style="font-size:22px;font-weight:600;color:#ffffff;">Welcome aboard!</div>
        <div style="font-size:13px;color:#93b4e0;margin-top:4px;">Your joining documents are ready to sign</div>
      </td>
    </tr>

    <!-- Intro -->
    <tr>
      <td style="padding:32px 32px 8px;color:#111827;font-size:15px;line-height:1.6;">
        <p style="margin:0 0 14px;">Dear <strong>{name}</strong>,</p>
        <p style="margin:0 0 14px;">Congratulations! We are delighted to share your joining documents.
           Please review and sign <strong>each</strong> of the documents below to complete your onboarding.</p>
      </td>
    </tr>

    <!-- Documents -->
    {rows}

    <!-- Expiry note -->
    <tr>
      <td style="padding:20px 32px 8px;">
        <div style="background:#fff8e6;border-left:4px solid #f5a623;padding:12px 16px;border-radius:4px;
                    font-size:13px;color:#6b4e0a;">
          &#9200; These signing links expire in <strong>{EXPIRY_DAYS} days</strong>.
          Each link is unique to you, so please do not forward this email.
        </div>
      </td>
    </tr>

    <!-- Sign-off -->
    <tr>
      <td style="padding:20px 32px 32px;font-size:15px;color:#111827;line-height:1.6;">
        Regards,<br><strong>HR Team</strong><br>
        <span style="color:#6b7280;font-size:13px;">TECEZE Consultancy Services Pvt. Ltd.</span>
      </td>
    </tr>

    <!-- Footer -->
    <tr>
      <td style="background:#f9fafb;border-top:1px solid #e5e7eb;padding:16px 32px;
                 font-size:12px;color:#9ca3af;text-align:center;">
        This is an automated message. If you have questions, please contact HR.
      </td>
    </tr>
  </table>

</td></tr>
</table>
</div>
"""

        frappe.sendmail(
            recipients=[first.applicant_email],
            subject="Offer Documents - Please Review & Sign",
            message=message,
            delayed=False,
        )
        for r in requests:
            r.db_set("status", "Email Sent")