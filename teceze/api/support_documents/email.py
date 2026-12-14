
import frappe


class SupportDocumentsEmail:

    HEADER_URL = (
        "https://dzvvsqwqeo85o.cloudfront.net/teceze/2026/07/16/"
        "Letter%20Head/3TG7BH49_letterhead-header.png"
    )

    FOOTER_URL = (
        "https://dzvvsqwqeo85o.cloudfront.net/teceze/2026/07/16/"
        "Letter%20Head/H2LO3R4V_letterhead-footer.png"
    )

    @staticmethod
    def send(applicant_email, applicant_name, upload_url):

        safe_name = frappe.utils.escape_html(
            applicant_name or "Applicant"
        )

        safe_url = frappe.utils.escape_html(upload_url)

        message = f"""
        <div style="
            margin: 0;
            padding: 25px 10px;
            background-color: #f3f6fa;
            font-family: Arial, Helvetica, sans-serif;
        ">

            <table width="100%" cellpadding="0" cellspacing="0"
                   style="
                       max-width: 620px;
                       margin: auto;
                       background: #ffffff;
                       border-collapse: collapse;
                   ">

                <!-- TECEZE HEADER IMAGE -->
                <tr>
                    <td style="padding: 0;">
                        <img src="{SupportDocumentsEmail.HEADER_URL}"
                             alt="TECEZE"
                             width="620"
                             style="
                                 display: block;
                                 width: 100%;
                                 max-width: 620px;
                                 height: auto;
                                 border: 0;
                             ">
                    </td>
                </tr>

                <!-- MAIN CONTENT -->
                <tr>
                    <td style="padding: 35px 32px 30px;">

                        <h2 style="
                            color: #0f2a4a;
                            font-size: 22px;
                            margin: 0 0 24px;
                        ">
                            Supporting Documents Required
                        </h2>

                        <p style="
                            color: #333333;
                            font-size: 15px;
                            line-height: 1.7;
                        ">
                            Dear <strong>{safe_name}</strong>,
                        </p>

                        <p style="
                            color: #555555;
                            font-size: 14px;
                            line-height: 1.8;
                        ">
                            We are pleased to inform you that you have
                            progressed to the next stage of our recruitment
                            process.
                        </p>

                        <p style="
                            color: #555555;
                            font-size: 14px;
                            line-height: 1.8;
                        ">
                            To proceed further, please submit your required
                            supporting documents through our secure upload
                            portal using the button below.
                        </p>

                        <!-- ACTION REQUIRED -->
                        <table width="100%" cellpadding="0" cellspacing="0"
                               style="
                                   background-color: #f3f6fa;
                                   border-left: 4px solid #1769e0;
                                   margin: 25px 0;
                               ">
                            <tr>
                                <td style="padding: 16px;">
                                    <p style="
                                        color: #0f2a4a;
                                        font-size: 14px;
                                        font-weight: bold;
                                        margin: 0 0 6px;
                                    ">
                                        Action Required
                                    </p>

                                    <p style="
                                        color: #555555;
                                        font-size: 13px;
                                        line-height: 1.6;
                                        margin: 0;
                                    ">
                                        Please upload clear and valid copies
                                        of your required documents within
                                        7 days.
                                    </p>
                                </td>
                            </tr>
                        </table>

                        <!-- UPLOAD BUTTON -->
                        <table cellpadding="0" cellspacing="0"
                               align="center"
                               style="margin: 28px auto;">
                            <tr>
                                <td align="center"
                                    bgcolor="#1769e0"
                                    style="border-radius: 5px;">

                                    <a href="{safe_url}"
                                       target="_blank"
                                       style="
                                           display: inline-block;
                                           padding: 15px 32px;
                                           color: #ffffff;
                                           font-size: 15px;
                                           font-weight: bold;
                                           text-decoration: none;
                                           border-radius: 5px;
                                       ">
                                        Upload Documents
                                    </a>

                                </td>
                            </tr>
                        </table>

                        <p style="
                            color: #777777;
                            font-size: 12px;
                            line-height: 1.7;
                        ">
                            If the button does not work, copy and paste
                            the following link into your browser:
                        </p>

                        <p style="
                            font-size: 12px;
                            line-height: 1.6;
                            word-break: break-all;
                        ">
                            <a href="{safe_url}"
                               style="color: #1769e0;">
                                {safe_url}
                            </a>
                        </p>

                        <p style="
                            color: #555555;
                            font-size: 14px;
                            line-height: 1.7;
                            margin-top: 28px;
                        ">
                            If you have any questions or need assistance,
                            please contact our HR team.
                        </p>

                        <p style="
                            color: #333333;
                            font-size: 14px;
                            line-height: 1.7;
                        ">
                            Regards,<br>
                            <strong>Teceze Recruitment Team</strong>
                        </p>

                    </td>
                </tr>

                <!-- TECEZE FOOTER IMAGE -->
                <tr>
                    <td style="padding: 0;">
                        <img src="{SupportDocumentsEmail.FOOTER_URL}"
                             alt="TECEZE Footer"
                             width="620"
                             style="
                                 display: block;
                                 width: 100%;
                                 max-width: 620px;
                                 height: auto;
                                 border: 0;
                             ">
                    </td>
                </tr>

                <!-- AUTOMATED EMAIL NOTE -->
                <tr>
                    <td style="
                        background-color: #f1f4f8;
                        padding: 14px 20px;
                        text-align: center;
                    ">
                        <p style="
                            color: #777777;
                            font-size: 11px;
                            line-height: 1.6;
                            margin: 0;
                        ">
                            This is an automated recruitment notification.
                            Please do not reply directly to this email.
                        </p>
                    </td>
                </tr>

            </table>
        </div>
        """

        frappe.sendmail(
            recipients=[applicant_email],
            subject="Submission of Employment Verification Documents",
            message=message,
            delayed=False
        )
