/**
 * mailer.js
 *
 * Uses Brevo (formerly Sendinblue) Transactional Email REST API over HTTPS.
 * This bypasses Render's free-tier SMTP port block (ports 465/587 are blocked).
 *
 * Required env var: BREVO_API_KEY
 * Optional env var: EMAIL_USER  (the verified sender address in Brevo)
 *
 * Local dev fallback: if BREVO_API_KEY is not set, emails are logged to console.
 */

const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[character]));
}

function getEventDateRange(event) {
  const startDate = event.date || 'N/A';
  return event.endDate && event.endDate !== event.date
    ? `${startDate} - ${event.endDate}`
    : startDate;
}

/**
 * Low-level send helper using Brevo's Transactional Email API.
 * Falls back to console logging in local dev when BREVO_API_KEY is missing.
 * @param {object} mailOptions - { to, subject, text, html }
 */
export async function sendMail(mailOptions) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.EMAIL_USER || 'noreply@example.com';
  const senderName = 'RRC Lights & Sounds';

  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('BREVO_API_KEY is not set. Add it to your Render environment variables.');
    }
    // Mock mode for local development
    console.log('\n======================================================');
    console.log(`[EMAIL MOCK] To: ${mailOptions.to}`);
    console.log(`[EMAIL MOCK] Subject: ${mailOptions.subject}`);
    console.log(`[EMAIL MOCK] Body: ${mailOptions.text || '(html only)'}`);
    console.log('======================================================\n');
    return;
  }

  const payload = {
    sender: { name: senderName, email: senderEmail },
    to: [{ email: mailOptions.to }],
    subject: mailOptions.subject,
    textContent: mailOptions.text,
    htmlContent: mailOptions.html,
  };

  const response = await fetch(BREVO_API_URL, {
    method: 'POST',
    headers: {
      'accept': 'application/json',
      'api-key': apiKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    const message = `Brevo API error ${response.status}: ${errorBody}`;
    console.error(`[EMAIL] failed to send to ${mailOptions.to}:`, message);
    throw new Error(message);
  }

  const result = await response.json();
  console.log(`[EMAIL] sent to ${mailOptions.to}: messageId=${result.messageId || 'n/a'}`);
}

/**
 * Verifies Brevo API key is valid at startup.
 * Logs ✅ or ❌ — check Render logs after deploy.
 */
export async function verifyMailer() {
  const apiKey = process.env.BREVO_API_KEY;

  if (!apiKey) {
    console.log('[EMAIL] Running in mock mode — BREVO_API_KEY not set.');
    return;
  }

  try {
    const response = await fetch('https://api.brevo.com/v3/account', {
      headers: { 'api-key': apiKey, 'accept': 'application/json' },
    });

    if (response.ok) {
      const account = await response.json();
      console.log(`[EMAIL] ✅ Brevo API key verified. Account: ${account.email}`);
    } else {
      const body = await response.text();
      console.error(`[EMAIL] ❌ Brevo API key invalid (${response.status}): ${body}`);
      console.error('[EMAIL] Check BREVO_API_KEY in Render environment variables.');
    }
  } catch (err) {
    console.error('[EMAIL] ❌ Brevo connectivity check failed:', err.message);
  }
}


// ---------------------------------------------------------------------------
// Reusable email templates
// ---------------------------------------------------------------------------

/**
 * Sends the OTP / verification code used during signup and password reset.
 */
export async function sendVerificationEmail(email, code) {
  await sendMail({
    to: email,
    subject: 'RRC Lights & Sounds – Email Verification Code',
    text: `Your verification code is: ${code}\n\nThis code will expire in 10 minutes.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
        <h2 style="color: #38629B; text-align: center;">RRC Lights &amp; Sounds</h2>
        <p>Thank you for signing up! Please verify your email address by entering the following code on the registration page:</p>
        <div style="font-size: 32px; font-weight: bold; text-align: center; letter-spacing: 5px; margin: 30px 0; color: #1E3F9E;">
          ${code}
        </div>
        <p>This code will expire in <strong>10 minutes</strong>. If you did not request this code, please ignore this email.</p>
        <hr style="border: none; border-top: 1px solid #eee;" />
        <p style="font-size: 12px; color: #777; text-align: center;">This is an automated message. Please do not reply.</p>
      </div>
    `,
  });
}

export async function sendAdminEmailChangeVerificationEmail(email, code) {
  await sendMail({
    to: email,
    subject: 'RRC Lights & Sounds – Verify Your Admin Email',
    text: `Your admin email change verification code is: ${code}\n\nThis code will expire in 10 minutes. If you did not request this change, you can ignore this email.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
        <h2 style="color: #38629B; text-align: center;">RRC Lights &amp; Sounds</h2>
        <p>Enter this code to verify the new email address for your admin account:</p>
        <div style="font-size: 32px; font-weight: bold; text-align: center; letter-spacing: 5px; margin: 30px 0; color: #1E3F9E;">
          ${escapeHtml(code)}
        </div>
        <p>This code expires in <strong>10 minutes</strong>. If you did not request this change, ignore this email.</p>
      </div>
    `,
  });
}

export async function sendCustomerPasswordChangeVerificationEmail(email, code) {
  await sendMail({
    to: email,
    subject: 'RRC Lights & Sounds – Verify Your Password Change',
    text: `Your password change verification code is: ${code}\n\nThis code will expire in 10 minutes. If you did not request this change, please ignore this email.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
        <h2 style="color: #38629B; text-align: center;">RRC Lights &amp; Sounds</h2>
        <p>Enter this code to confirm your customer account password change:</p>
        <div style="font-size: 32px; font-weight: bold; text-align: center; letter-spacing: 5px; margin: 30px 0; color: #1E3F9E;">
          ${escapeHtml(code)}
        </div>
        <p>This code expires in <strong>10 minutes</strong>. If you did not request this change, ignore this email.</p>
      </div>
    `,
  });
}

export async function sendSignupConfirmationEmail(email, username = '') {
  await sendMail({
    to: email,
    subject: `RRC Lights & Sounds – Welcome to RRC, ${username || 'customer'}!`,
    text: `Welcome to RRC Lights & Sounds! Your account has been successfully created for ${email}. We look forward to serving you.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #eee; border-radius: 10px;">
        <h2 style="color: #38629B; text-align: center;">Welcome to RRC Lights &amp; Sounds</h2>
        <p>Hi ${username || 'there'},</p>
        <p>Your account has been successfully created using this email address:</p>
        <p style="font-weight: bold; word-break: break-word;">${email}</p>
        <p>We&apos;re excited to help with your next event. You can now log in anytime and submit equipment or booking requests.</p>
        <p>Thank you for choosing <strong>RRC Lights &amp; Sounds</strong>!</p>
        <hr style="border: none; border-top: 1px solid #eee; margin-top: 24px;" />
        <p style="font-size: 12px; color: #777; text-align: center;">This is an automated message. Please do not reply.</p>
      </div>
    `,
  });
}

/**
 * Confirms to a customer that their service request was received.
 * @param {string} email
 * @param {object} request  - { id, type, event: { title, date, venue } }
 */
export async function sendRequestConfirmationEmail(email, request) {
  const { id, type, event = {} } = request;
  const typeLabel = type === 'book' ? 'Booking' : 'Inquiry';
  const eventDate = getEventDateRange(event);

  await sendMail({
    to: email,
    subject: `RRC Lights & Sounds – ${typeLabel} Request Received (${id})`,
    text: `
Hi there,

We have received your ${typeLabel.toLowerCase()} request (${id}).

Event Details:
  Title : ${event.title || 'N/A'}
  Date  : ${eventDate}
  Venue : ${event.venue || 'N/A'}

Our team will review your request and get back to you shortly.

Thank you for choosing RRC Lights & Sounds!
    `.trim(),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #eee; border-radius: 10px;">
        <h2 style="color: #38629B; text-align: center;">RRC Lights &amp; Sounds</h2>
        <p>Hi there,</p>
        <p>We have received your <strong>${typeLabel.toLowerCase()} request</strong>. Here is a summary:</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
          <tr style="background: #f5f7fb;">
            <td style="padding: 8px 12px; font-weight: bold; color: #555;">Request ID</td>
            <td style="padding: 8px 12px;">${id}</td>
          </tr>
          <tr>
            <td style="padding: 8px 12px; font-weight: bold; color: #555;">Type</td>
            <td style="padding: 8px 12px;">${typeLabel}</td>
          </tr>
          <tr style="background: #f5f7fb;">
            <td style="padding: 8px 12px; font-weight: bold; color: #555;">Event Title</td>
            <td style="padding: 8px 12px;">${event.title || 'N/A'}</td>
          </tr>
          <tr>
            <td style="padding: 8px 12px; font-weight: bold; color: #555;">Event Date</td>
            <td style="padding: 8px 12px;">${escapeHtml(eventDate)}</td>
          </tr>
          <tr style="background: #f5f7fb;">
            <td style="padding: 8px 12px; font-weight: bold; color: #555;">Venue</td>
            <td style="padding: 8px 12px;">${event.venue || 'N/A'}</td>
          </tr>
        </table>
        <p>Our team will review your request and get back to you shortly.</p>
        <p>Thank you for choosing <strong>RRC Lights &amp; Sounds</strong>!</p>
        <hr style="border: none; border-top: 1px solid #eee; margin-top: 24px;" />
        <p style="font-size: 12px; color: #777; text-align: center;">This is an automated message. Please do not reply.</p>
      </div>
    `,
  });
}

export async function sendAdminNewRequestEmail(email, request) {
  const { id, type, event = {}, customerName, customerEmail } = request;
  const typeLabel = type === 'book' ? 'Booking' : 'Rent';
  const eventDate = getEventDateRange(event);
  await sendMail({
    to: email,
    subject: `RRC Lights & Sounds – New ${typeLabel} Request (${id})`,
    text: `A new ${typeLabel.toLowerCase()} request (${id}) is awaiting review.\n\nCustomer: ${customerName || 'Unknown'}\nCustomer email: ${customerEmail || 'N/A'}\nEvent: ${event.title || 'N/A'}\nDate: ${eventDate}\nVenue: ${event.venue || 'N/A'}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #eee; border-radius: 10px;">
        <h2 style="color: #38629B; text-align: center;">RRC Lights &amp; Sounds</h2>
        <p>A new <strong>${escapeHtml(typeLabel.toLowerCase())} request</strong> is awaiting review.</p>
        <p><strong>Request ID:</strong> ${escapeHtml(id)}</p>
        <p><strong>Customer:</strong> ${escapeHtml(customerName || 'Unknown')}</p>
        <p><strong>Customer email:</strong> ${escapeHtml(customerEmail || 'N/A')}</p>
        <p><strong>Event:</strong> ${escapeHtml(event.title || 'N/A')}</p>
        <p><strong>Date:</strong> ${escapeHtml(eventDate)}</p>
        <p><strong>Venue:</strong> ${escapeHtml(event.venue || 'N/A')}</p>
        <p>Please review this request in the admin dashboard.</p>
      </div>
    `,
  });
}

/**
 * Notifies a customer that the status of their request has been updated.
 * @param {string} email
 * @param {object} request  - { id, type, status, event: { title, date, venue } }
 */
export async function sendRequestStatusEmail(email, request) {
  const { id, type, status, event = {}, denialReason } = request;
  const typeLabel = type === 'book' ? 'Booking' : 'Rent';
  const eventDate = getEventDateRange(event);

  const statusConfig = {
    approved:        { color: '#16a34a', label: 'Approved',          msg: 'Your request has been approved! Please check your billing details in My Requests and arrange your downpayment via chat with the admin.' },
    awaitingpayment: { color: '#2563eb', label: 'Approved – Awaiting Downpayment', msg: 'Your request has been approved and is now awaiting your downpayment. Please settle via chat with the admin to confirm your booking.' },
    upcoming:        { color: '#7c3aed', label: 'Upcoming',           msg: 'Your downpayment has been received. Your event is now confirmed and upcoming. We look forward to serving you!' },
    completed:       { color: '#059669', label: 'Completed',          msg: 'Your event has been completed. Thank you for choosing RRC Lights & Sounds! We hope it was a success.' },
    denied:          { color: '#dc2626', label: 'Denied',             msg: denialReason ? `We regret to inform you that your request has been denied. Reason: ${denialReason}` : 'We regret to inform you that your request has been denied. Please contact us for more information.' },
    cancelled:       { color: '#6b7280', label: 'Cancelled',          msg: 'Your request has been cancelled. You may submit a new request anytime.' },
    pending:         { color: '#d97706', label: 'Pending',            msg: 'Your request is currently pending review. We will notify you once our team evaluates it.' },
  };

  const cfg = statusConfig[status] || { color: '#38629B', label: status.charAt(0).toUpperCase() + status.slice(1), msg: 'Your request status has been updated.' };
  await sendMail({
    to: email,
    subject: `RRC Lights & Sounds – Request ${cfg.label} (${id})`,
    text: `
Hi there,

Your ${typeLabel.toLowerCase()} request (${id}) status has been updated.

Status : ${cfg.label}
Event  : ${event.title || 'N/A'} on ${eventDate}
Venue  : ${event.venue || 'N/A'}

${cfg.msg}

Thank you for choosing RRC Lights & Sounds!
    `.trim(),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #eee; border-radius: 10px;">
        <h2 style="color: #38629B; text-align: center;">RRC Lights &amp; Sounds</h2>
        <p>Hi there,</p>
        <p>Your <strong>${typeLabel.toLowerCase()} request</strong> status has been updated:</p>
        <div style="text-align: center; margin: 24px 0;">
          <span style="display: inline-block; padding: 10px 28px; border-radius: 999px; background: ${cfg.color}; color: #fff; font-size: 18px; font-weight: bold; letter-spacing: 1px;">
            ${escapeHtml(cfg.label)}
          </span>
        </div>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
          <tr style="background: #f5f7fb;">
            <td style="padding: 8px 12px; font-weight: bold; color: #555;">Request ID</td>
            <td style="padding: 8px 12px;">${escapeHtml(id)}</td>
          </tr>
          <tr>
            <td style="padding: 8px 12px; font-weight: bold; color: #555;">Type</td>
            <td style="padding: 8px 12px;">${typeLabel}</td>
          </tr>
          <tr style="background: #f5f7fb;">
            <td style="padding: 8px 12px; font-weight: bold; color: #555;">Event Title</td>
            <td style="padding: 8px 12px;">${escapeHtml(event.title || 'N/A')}</td>
          </tr>
          <tr>
            <td style="padding: 8px 12px; font-weight: bold; color: #555;">Event Date</td>
            <td style="padding: 8px 12px;">${escapeHtml(eventDate)}</td>
          </tr>
          <tr style="background: #f5f7fb;">
            <td style="padding: 8px 12px; font-weight: bold; color: #555;">Venue</td>
            <td style="padding: 8px 12px;">${escapeHtml(event.venue || 'N/A')}</td>
          </tr>
        </table>
        <p style="color: ${cfg.color}; font-weight: bold;">${escapeHtml(cfg.msg)}</p>
        <p>Thank you for choosing <strong>RRC Lights &amp; Sounds</strong>!</p>
        <hr style="border: none; border-top: 1px solid #eee; margin-top: 24px;" />
        <p style="font-size: 12px; color: #777; text-align: center;">This is an automated message. Please do not reply.</p>
      </div>
    `,
  });
}

export async function sendAdminRequestExpiryEmail(email, request) {
  const { id, event = {}, denialReason } = request;
  await sendMail({
    to: email,
    subject: `RRC Lights & Sounds – Request ${id} Automatically Denied`,
    text: `Request ${id} for ${event.title || 'an event'} was automatically denied.\n\nReason: ${denialReason}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #eee; border-radius: 10px;">
        <h2 style="color: #38629B; text-align: center;">RRC Lights &amp; Sounds</h2>
        <p>Request <strong>${escapeHtml(id)}</strong> for <strong>${escapeHtml(event.title || 'an event')}</strong> was automatically denied.</p>
        <p><strong>Reason:</strong> ${escapeHtml(denialReason)}</p>
        <p>This is an automated message. Please do not reply.</p>
      </div>
    `,
  });
}

export async function sendCustomerPendingRequestReminderEmail(email, request) {
  const { id, event = {}, businessDays } = request;
  const message = `Your request has been waiting for admin review for ${businessDays} business day${businessDays === 1 ? '' : 's'}. If your event is approaching, please contact the admin through chat. Requests without admin action are automatically denied after 5 business days.`;
  await sendMail({
    to: email,
    subject: `RRC Lights & Sounds – Request ${id} Is Still Awaiting Review`,
    text: `Your request ${id} for ${event.title || 'your event'} is still awaiting admin review.\n\n${message}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #eee; border-radius: 10px;">
        <h2 style="color: #38629B; text-align: center;">RRC Lights &amp; Sounds</h2>
        <p>Your request <strong>${escapeHtml(id)}</strong> for <strong>${escapeHtml(event.title || 'your event')}</strong> is still awaiting admin review.</p>
        <p>${escapeHtml(message)}</p>
        <p>Please sign in and use chat to contact the admin if your event is approaching or you need an update.</p>
        <p>This is an automated message. Please do not reply.</p>
      </div>
    `,
  });
}

export async function sendAdminPendingRequestReminderEmail(email, request) {
  const { id, event = {}, customerName, businessDays } = request;
  const message = `Request ${id} for ${event.title || 'an event'} has been pending for ${businessDays} business day${businessDays === 1 ? '' : 's'} and still needs admin action. It will be automatically denied after 5 business days if it remains pending.`;
  const eventDate = getEventDateRange(event);
  await sendMail({
    to: email,
    subject: `RRC Lights & Sounds – Action Needed for Request ${id}`,
    text: `${message}\nCustomer: ${customerName || 'Unknown'}\nEvent date: ${eventDate}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #eee; border-radius: 10px;">
        <h2 style="color: #38629B; text-align: center;">RRC Lights &amp; Sounds</h2>
        <p>${escapeHtml(message)}</p>
        <p><strong>Customer:</strong> ${escapeHtml(customerName || 'Unknown')}</p>
        <p><strong>Event date:</strong> ${escapeHtml(eventDate)}</p>
        <p>Please review this request in the admin dashboard and confirm or reject it.</p>
        <p>This is an automated message. Please do not reply.</p>
      </div>
    `,
  });
}

/**
 * Notifies a customer by email when the admin replies to their chat message.
 * @param {string} email        - Customer's email address
 * @param {string} adminMessage - The admin's reply text (or '[Photo]' for images)
 * @param {string} customerName - Customer's display name
 */
export async function sendChatReplyEmail(email, adminMessage, customerName = '') {
  const greeting = customerName ? `Hi ${customerName},` : 'Hi there,';
  const msgDisplay = adminMessage && adminMessage.trim() ? adminMessage : '📷 [Photo]';

  await sendMail({
    to: email,
    subject: 'RRC Lights & Sounds – New Message From Admin',
    text: `
${greeting}

You have a new message from RRC Lights & Sounds:

"${msgDisplay}"

Log in to your account and open the Chat page to continue the conversation.

Thank you for choosing RRC Lights & Sounds!
    `.trim(),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #eee; border-radius: 10px;">
        <h2 style="color: #38629B; text-align: center;">RRC Lights &amp; Sounds</h2>
        <p>${greeting}</p>
        <p>You have a <strong>new message</strong> from the RRC admin:</p>
        <div style="background: #f5f8ff; border-left: 4px solid #4A70A9; border-radius: 6px; padding: 14px 18px; margin: 20px 0; font-size: 15px; color: #1a1a1a; word-break: break-word;">
          ${msgDisplay}
        </div>
        <p>Log in to your account and open the <strong>Chat</strong> page to continue the conversation.</p>
        <p style="text-align: center; margin-top: 24px;">
          <a href="https://rrc-lights-sounds.vercel.app/chat"
             style="display: inline-block; background: #4A70A9; color: #fff; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 15px;">
            Open Chat
          </a>
        </p>
        <hr style="border: none; border-top: 1px solid #eee; margin-top: 24px;" />
        <p style="font-size: 12px; color: #777; text-align: center;">This is an automated message. Please do not reply.</p>
      </div>
    `,
  });
}
