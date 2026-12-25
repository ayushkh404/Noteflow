const nodemailer = require('nodemailer');

/**
 * Read SMTP settings from environment variables.
 * Never hardcode email credentials in source code.
 */
function getSmtpConfig() {
  const host = (process.env.SMTP_HOST || '').trim();
  const portRaw = (process.env.SMTP_PORT || '').trim();
  const port = Number(portRaw);
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const from = (process.env.SMTP_FROM || '').trim();

  return { host, port, user, pass, from };
}

/**
 * Return true only if all required SMTP environment variables are configured.
 */
function isSmtpConfigured() {
  const { host, port, user, pass, from } = getSmtpConfig();
  return Boolean(
    host &&
      Number.isInteger(port) &&
      port > 0 &&
      port <= 65535 &&
      user &&
      pass &&
      from
  );
}

/**
 * Create a Nodemailer transporter using the configured SMTP credentials.
 */
function createTransporter() {
  const { host, port, user, pass } = getSmtpConfig();
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465, // TLS on port 465, STARTTLS on 587
    auth: { user, pass },
  });
}

/**
 * Escape HTML special characters when inserting user names into email HTML.
 */
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Build a responsive, branded NoteFlow HTML email for registration or password reset OTPs.
 */
function buildOtpEmailHtml({ recipientName, otp, heading, intro, badgeLabel }) {
  const safeName = recipientName ? escapeHtml(recipientName) : 'there';
  const spacedOtp = otp.split('').join('&nbsp;&nbsp;');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#040712;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f1f5f9;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#040712;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#0f172a;border:1px solid #1e293b;border-radius:18px;overflow:hidden;">
          <!-- Header -->
          <tr>
            <td style="padding:28px 32px 20px;background:linear-gradient(135deg,#1e3a8a 0%,#312e81 55%,#4c1d95 100%);text-align:center;">
              <div style="display:inline-block;padding:10px 16px;border-radius:12px;background:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.18);margin-bottom:10px;">
                <span style="font-size:20px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">NoteFlow</span>
              </div>
              <div style="font-size:11px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:#c7d2fe;">
                ${escapeHtml(badgeLabel)}
              </div>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:32px;">
              <h1 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#ffffff;">
                ${escapeHtml(heading)}
              </h1>
              <p style="margin:0 0 10px;font-size:15px;line-height:1.6;color:#cbd5e1;">
                Hi ${safeName},
              </p>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#cbd5e1;">
                ${escapeHtml(intro)}
              </p>

              <!-- OTP Box -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:24px;">
                <tr>
                  <td align="center" style="background-color:#070c1c;border:1px solid #3b82f6;border-radius:14px;padding:22px 16px;">
                    <div style="font-size:11px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#93c5fd;margin-bottom:8px;">
                      One-Time Verification Code
                    </div>
                    <div style="font-size:34px;font-weight:700;letter-spacing:0.12em;color:#ffffff;font-family:'Courier New',monospace;">
                      ${spacedOtp}
                    </div>
                    <div style="font-size:13px;color:#94a3b8;margin-top:10px;">
                      Expires in <strong style="color:#e2e8f0;">5 minutes</strong>
                    </div>
                  </td>
                </tr>
              </table>

              <!-- Security Notice -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="background-color:rgba(239,68,68,0.12);border:1px solid rgba(248,113,113,0.35);border-radius:10px;padding:14px 16px;">
                    <p style="margin:0;font-size:13px;line-height:1.5;color:#fecaca;">
                      <strong>Security Notice:</strong> Never share this OTP with anyone. NoteFlow will never ask you for this code by phone, chat, or email.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:18px 32px;background-color:#090e1f;border-top:1px solid #1e293b;text-align:center;">
              <p style="margin:0;font-size:12px;color:#64748b;line-height:1.5;">
                If you didn&apos;t request this email, you can safely ignore it.<br />
                &copy; ${new Date().getFullYear()} NoteFlow &mdash; Personal Notes Manager
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Send a real 6-digit registration verification OTP email via SMTP.
 */
async function sendRegistrationOtpEmail(toEmail, recipientName, otp) {
  const { from } = getSmtpConfig();
  const transporter = createTransporter();

  const html = buildOtpEmailHtml({
    recipientName,
    otp,
    badgeLabel: 'Email Verification',
    heading: 'Welcome to NoteFlow!',
    intro:
      'Thank you for creating your NoteFlow account. Enter the 6-digit verification code below to verify your email address and activate your workspace.',
  });

  await transporter.sendMail({
    from,
    to: toEmail,
    subject: 'Verify your NoteFlow email address',
    text: `Welcome to NoteFlow, ${recipientName}! Your 6-digit verification OTP is ${otp}. It expires in 5 minutes. Never share your OTP with anyone.`,
    html,
  });
}

/**
 * Send a real 6-digit password reset verification OTP email via SMTP.
 */
async function sendPasswordResetOtpEmail(toEmail, recipientName, otp) {
  const { from } = getSmtpConfig();
  const transporter = createTransporter();

  const html = buildOtpEmailHtml({
    recipientName,
    otp,
    badgeLabel: 'Password Reset',
    heading: 'Reset Your Password',
    intro:
      'We received a request to reset the password for your NoteFlow account. Enter the 6-digit code below to verify your identity and choose a new password.',
  });

  await transporter.sendMail({
    from,
    to: toEmail,
    subject: 'NoteFlow Password Reset Verification Code',
    text: `Your NoteFlow password reset OTP is ${otp}. It expires in 5 minutes. Never share your OTP with anyone. If you did not request this, ignore this email.`,
    html,
  });
}

module.exports = {
  isSmtpConfigured,
  sendRegistrationOtpEmail,
  sendPasswordResetOtpEmail,
};
