
/**
 * NoteFlow Email Service
 * Sends OTP emails through the Maileroo HTTPS Email API.
 */

const MAILEROO_API_URL = 'https://smtp.maileroo.com/api/v2/emails';
const MAILEROO_FROM_EMAIL = 'noteflow@01089e58dd053305.maileroo.org';
const MAILEROO_FROM_NAME = 'NoteFlow';

function isSmtpConfigured() {
  return Boolean(process.env.MAILEROO_API_KEY?.trim());
}

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (char) => {
    const entities = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };

    return entities[char];
  });
}

function buildOtpEmailHtml(recipientName, otp, purpose) {
  const safeName = escapeHtml(recipientName || 'there');
  const safeOtp = escapeHtml(otp);

  return `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:30px auto;padding:28px;border:1px solid #e5e7eb;border-radius:12px;color:#1f2937;">
      <h2 style="color:#4f46e5;margin-top:0;">NoteFlow</h2>
      <h3>${purpose}</h3>
      <p>Hello ${safeName},</p>
      <p>Use the verification code below to continue:</p>
      <div style="font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center;padding:20px;background:#f3f4f6;border-radius:8px;margin:24px 0;">
        ${safeOtp}
      </div>
      <p>This code expires in <strong>5 minutes</strong>.</p>
      <p>If you did not request this code, you can safely ignore this email.</p>
      <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
      <p style="font-size:12px;color:#6b7280;">This is an automated message from NoteFlow. Please do not reply.</p>
    </div>
  `;
}

async function sendEmail({ to, subject, text, html }) {
  const apiKey = process.env.MAILEROO_API_KEY?.trim();

  if (!apiKey) {
    throw new Error('MAILEROO_API_KEY is missing from the server environment.');
  }

  const response = await fetch(MAILEROO_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: {
        address: MAILEROO_FROM_EMAIL,
        display_name: MAILEROO_FROM_NAME,
      },
      to: [
        {
          address: to,
        },
      ],
      subject,
      plain: text,
      html,
    }),
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    console.error('Maileroo API error:', result);
    throw new Error(
      result.message ||
      result.error ||
      `Maileroo API request failed with status ${response.status}`
    );
  }

  console.log('NoteFlow email accepted by Maileroo.');

  return result;
}

async function sendRegistrationOtpEmail(toEmail, recipientName, otp) {
  const subject = 'Verify your NoteFlow account';

  const text = `Hello ${recipientName || 'there'}, your NoteFlow verification code is ${otp}. It expires in 5 minutes.`;

  const html = buildOtpEmailHtml(
    recipientName,
    otp,
    'Verify your NoteFlow account'
  );

  return sendEmail({
    to: toEmail,
    subject,
    text,
    html,
  });
}

async function sendPasswordResetOtpEmail(toEmail, recipientName, otp) {
  const subject = 'Reset your NoteFlow password';

  const text = `Hello ${recipientName || 'there'}, your NoteFlow password reset code is ${otp}. It expires in 5 minutes. If you did not request this, ignore this email.`;

  const html = buildOtpEmailHtml(
    recipientName,
    otp,
    'Reset your password'
  );

  return sendEmail({
    to: toEmail,
    subject,
    text,
    html,
  });
}

module.exports = {
  isSmtpConfigured,
  sendRegistrationOtpEmail,
  sendPasswordResetOtpEmail,
};
