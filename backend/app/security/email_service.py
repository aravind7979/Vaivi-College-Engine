import os
import smtplib
import httpx

from pathlib import Path
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from dotenv import load_dotenv

env_path = Path(__file__).resolve().parent.parent.parent / ".env"
load_dotenv(dotenv_path=env_path)


GMAIL_USER = os.getenv("GMAIL_USER")
GMAIL_APP_PASSWORD = os.getenv("GMAIL_APP_PASSWORD")
RESEND_API_KEY = os.getenv("RESEND_API_KEY")
EMAIL_FROM = os.getenv("EMAIL_FROM", "Vaivi College Engine <noreply@mail.vaivitechnologies.app>")

def send_otp_email(to_email: str, otp_code: str, college_code: str) -> bool:
    subject = f"{otp_code} is your Vaivi College Engine verification code"
    sender_name = "Vaivi College Engine"
    from_header = f"{sender_name} <{GMAIL_USER}>"

    plain_text = (
        f"Welcome to Vaivi College Engine!\n\n"
        f"Your 6-digit verification code for {college_code} is: {otp_code}\n\n"
        f"This code will expire in 10 minutes.\n"
        f"If you did not request this, please ignore this email."
    )

    html_content = f"""
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>{subject}</title>
    </head>
    <body style="margin: 0; padding: 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #1e293b;">
      <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
        
        <!-- Header -->
        <div style="background: linear-gradient(135deg, #1a73e8 0%, #0d47a1 100%); padding: 28px 24px; text-align: center;">
          <img
            src="https://collegeengine.vaivitechnologies.app/pwa-192x192.png"
            alt="Vaivi College Engine"
            width="54"
            height="54"
            style="display: block; margin: 0 auto 12px; width: 54px; height: 54px; border-radius: 50%; border: 2px solid rgba(255, 255, 255, 0.35); background-color: #000000;"
          />
          <h1 style="margin: 0; color: #ffffff; font-size: 22px; font-weight: 700; letter-spacing: -0.5px;">
            Vaivi College Engine
          </h1>
          <p style="margin: 6px 0 0; color: #e0e7ff; font-size: 13px;">
            Campus Knowledge & Document Retrieval Engine
          </p>
        </div>
        <!-- Body -->
        <div style="padding: 32px 28px;">
          <h2 style="margin: 0 0 12px; font-size: 18px; color: #0f172a; font-weight: 600;">
            Verify Your College Email
          </h2>
          <p style="margin: 0 0 24px; font-size: 14px; line-height: 1.6; color: #475569;">
            You requested a verification code to register for <strong>{college_code}</strong> on Vaivi College Engine. Use the code below to complete your registration:
          </p>
          <!-- OTP Box -->
          <div style="text-align: center; margin: 28px 0;">
            <span style="display: inline-block; font-family: 'Courier New', Courier, monospace; font-size: 34px; font-weight: 800; letter-spacing: 10px; color: #1a73e8; background: #eff6ff; padding: 14px 28px; border-radius: 10px; border: 2px dashed #93c5fd;">
              {otp_code}
            </span>
          </div>
          <p style="margin: 0 0 12px; font-size: 13px; color: #64748b; text-align: center;">
            ⏱️ This code is valid for <strong>10 minutes</strong>.
          </p>
          <p style="margin: 0; font-size: 12px; color: #94a3b8; text-align: center;">
            If you did not make this request, you can safely ignore this email.
          </p>
        </div>
        <!-- Footer -->
        <div style="background: #f8fafc; padding: 16px 24px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 12px; color: #94a3b8;">
          © Vaivi College Engine • Powered by <a href="https://collegeengine.vaivitechnologies.app" style="color: #64748b; text-decoration: none;">Vaivi Technologies</a>
        </div>
      </div>
    </body>
    </html>
    """

    if RESEND_API_KEY:
      try:
        response = httpx.post(
          "https://api.resend.com/emails",
          headers={
            "Authorization": f"Bearer {RESEND_API_KEY}",
            "Content-Type": "application/json",
          },
          json={
            "from": EMAIL_FROM,
            "to": [to_email],
            "subject": subject,
            "html": html_content,
            "text": plain_text,
          },
          timeout=10.0
        )
        if response.status_code in (200, 201):
          print(f"[Email Service] Successfully sent OTP via Resend to {to_email}")
          return True
        print(f"[Email Service] Resend error {response.status_code}: {response.text}")
        return False
      except Exception as e:
        print(f"[Email Service] Resend exception sending to {to_email}: {e}")
        return False

    if not GMAIL_USER or not GMAIL_APP_PASSWORD:
        print("[Email Service] ERROR: Neither RESEND_API_KEY nor Gmail credentials are set in .env")
        return False

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = from_header
    msg["To"] = to_email

    msg.attach(MIMEText(plain_text, "plain"))
    msg.attach(MIMEText(html_content, "html"))

    try:
        with smtplib.SMTP("smtp.gmail.com", 587, timeout=10) as server:
            server.starttls()
            server.login(GMAIL_USER, GMAIL_APP_PASSWORD)
            server.send_message(msg)

            print(f"[Email Service] Successfully sent OTP email to {to_email}")
            return True

    except Exception as e:
        print(f"[Email Service] ERROR: Sending email to {to_email}: {e}")
        return False