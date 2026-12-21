const https = require('https');

const DEFAULT_ADMIN_ALERT_EMAILS = [
  'nishanthnarayanaoff@gmail.com',
  'mail4kvnishanth@gmail.com'
];

function getAdminAlertEmails() {
  const raw = process.env.ADMIN_ALERT_EMAILS;
  if (raw && String(raw).trim()) {
    const parsed = String(raw)
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);
    if (parsed.length) return parsed;
  }
  return DEFAULT_ADMIN_ALERT_EMAILS;
}

const PAYMENT_RECEIPT_BCC = getAdminAlertEmails();

function escHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Transactional email dispatcher for backend notifications and payment receipts.
 * Uses Resend HTTPS API when RESEND_API_KEY is configured.
 */
function sendViaResend({ apiKey, from, to, bcc, subject, html }) {
  return new Promise((resolve, reject) => {
    const bodyObj = { from, to: [to], subject, html };
    if (bcc) {
      bodyObj.bcc = Array.isArray(bcc) ? bcc : [bcc];
    }
    const payload = JSON.stringify(bodyObj);
    const req = https.request(
      {
        hostname: 'api.resend.com',
        path: '/emails',
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        }
      },
      (res) => {
        let body = '';
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            let parsed = null;
            try { parsed = JSON.parse(body); } catch (_) {}
            resolve({ sent: true, provider: 'resend', messageId: (parsed && parsed.id) || null, deliveryStatus: 'api_accepted' });
          } else {
            reject(new Error(`Resend API error (${res.statusCode}): ${body}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function sendViaBrevo({ apiKey, senderEmail, senderName, replyToEmail, to, bcc, subject, html }) {
  return new Promise((resolve, reject) => {
    const toLower = String(to || '').trim().toLowerCase();
    const bccList = (Array.isArray(bcc) ? bcc : (bcc ? [bcc] : []))
      .map(e => String(e || '').trim().toLowerCase())
      .filter(e => e && e !== toLower);

    const bodyObj = {
      sender: {
        name: senderName || 'K V N TECHNO LABS',
        email: senderEmail
      },
      to: [{ email: toLower }],
      subject,
      htmlContent: html
    };
    if (bccList.length > 0) {
      bodyObj.bcc = bccList.map(email => ({ email }));
    }
    if (replyToEmail) {
      bodyObj.replyTo = { email: String(replyToEmail).trim().toLowerCase() };
    }

    const payload = JSON.stringify(bodyObj);
    const req = https.request(
      {
        hostname: 'api.brevo.com',
        path: '/v3/smtp/email',
        method: 'POST',
        headers: {
          'api-key': apiKey,
          'accept': 'application/json',
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        }
      },
      (res) => {
        let body = '';
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            let parsed = null;
            try { parsed = JSON.parse(body); } catch (_) {}
            resolve({ sent: true, provider: 'brevo', messageId: (parsed && parsed.messageId) || null, deliveryStatus: 'api_accepted' });
          } else {
            reject(new Error(`Brevo API error (${res.statusCode}): ${body}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function hasEmailProvider(config) {
  return Boolean(config && (config.brevoApiKey || config.resendApiKey));
}

function dispatchEmail({ config, from, to, bcc, subject, html }) {
  if (config && config.brevoApiKey) {
    const senderEmail = config.brevoSenderEmail || from || 'support.kvntech@gmail.com';
    return sendViaBrevo({
      apiKey: config.brevoApiKey,
      senderEmail,
      senderName: config.brevoSenderName || 'K V N TECHNO LABS',
      replyToEmail: config.brevoReplyToEmail || senderEmail,
      to,
      bcc,
      subject,
      html
    });
  }
  return sendViaResend({
    apiKey: config.resendApiKey,
    from: from || config.emailFrom || 'no-reply@srikalaimagal.in',
    to,
    bcc,
    subject,
    html
  });
}

async function sendPasswordResetEmail({ config, to, resetToken }) {
  if (!hasEmailProvider(config)) {
    return { sent: false, reason: 'no_email_provider_configured' };
  }
  const resetLink = config.appPublicUrl
    ? `${config.appPublicUrl.replace(/\/$/, '')}/?resetToken=${encodeURIComponent(resetToken)}`
    : null;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:20px;border:1px solid #e2e8f0;border-radius:12px;">
      <h2 style="margin:0 0 12px;color:#1e293b;">Typing Thalaiva — Password Reset</h2>
      <p style="color:#475569;font-size:14px;line-height:1.5;">
        We received a request to reset your Typing Thalaiva student password. This token expires in <strong>15 minutes</strong>.
      </p>
      ${resetLink ? `<p><a href="${escHtml(resetLink)}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;">Reset Password</a></p>` : ''}
      <p style="font-size:13px;color:#64748b;">Or enter this reset token in the app:</p>
      <div style="background:#f8fafc;padding:10px 14px;border-radius:8px;font-family:monospace;font-size:14px;font-weight:bold;color:#0f172a;">${escHtml(resetToken)}</div>
    </div>
  `;
  return dispatchEmail({
    config,
    from: config.emailFrom || 'no-reply@srikalaimagal.in',
    to,
    subject: 'Typing Thalaiva — Password Reset Instructions',
    html
  });
}

async function sendPaymentConfirmationEmail({ config, student, purchase, enrollment, emailSendFn = null }) {
  if (!student || !student.email) {
    return { sent: false, reason: 'missing_student_email' };
  }
  if (!purchase || purchase.paymentStatus !== 'verified') {
    return { sent: false, reason: 'payment_not_verified' };
  }
  if (!emailSendFn && !hasEmailProvider(config)) {
    return { sent: false, reason: 'no_email_provider_configured' };
  }

  const from = (config && config.emailFrom) || 'no-reply@srikalaimagal.in';
  const to = String(student.email).trim().toLowerCase();
  const bcc = PAYMENT_RECEIPT_BCC;
  const subject = 'Typing Thalaiva – Payment Successful | Your Course Is Activated';
  const loginUrl = (config && config.appPublicUrl)
    ? config.appPublicUrl.replace(/\/$/, '')
    : 'https://typing-thalaiva-backend.onrender.com';
  const paidAt = purchase.verifiedAt || new Date().toISOString();

  const html = `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;background:#f8fafc;padding:24px;">
      <div style="background:linear-gradient(135deg,#1e3a8a,#2563eb);color:#ffffff;padding:22px 24px;border-radius:12px 12px 0 0;">
        <div style="font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;opacity:0.85;">K V N Techno Labs • Sri Kalaimagal Technical Institute</div>
        <h1 style="margin:6px 0 0;font-size:20px;font-weight:800;">Typing Thalaiva — Payment Receipt</h1>
      </div>
      <div style="background:#ffffff;padding:24px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 12px 12px;">
        <p style="margin:0 0 14px;font-size:14px;color:#0f172a;">Dear <strong>${escHtml(student.name || 'Student')}</strong>,</p>
        <p style="margin:0 0 18px;font-size:14px;color:#334155;line-height:1.5;">
          Your payment has been verified and your course access is now <strong>ACTIVATED</strong>.
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:18px;">
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">Student Account</td><td style="padding:8px 10px;border:1px solid #e2e8f0;color:#0f172a;">${escHtml(to)}</td></tr>
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">Course Name</td><td style="padding:8px 10px;border:1px solid #e2e8f0;color:#0f172a;"><strong>${escHtml(purchase.courseTitle)}</strong></td></tr>
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">Amount Paid</td><td style="padding:8px 10px;border:1px solid #e2e8f0;color:#059669;font-weight:800;">₹${escHtml(purchase.finalAmount)} INR</td></tr>
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">Payment Status</td><td style="padding:8px 10px;border:1px solid #e2e8f0;color:#059669;font-weight:800;">SUCCESSFUL</td></tr>
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">PhonePe Transaction ID</td><td style="padding:8px 10px;border:1px solid #e2e8f0;font-family:monospace;color:#0f172a;">${escHtml(purchase.transactionRef || 'N/A')}</td></tr>
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">Order / Payment Ref</td><td style="padding:8px 10px;border:1px solid #e2e8f0;font-family:monospace;color:#0f172a;">${escHtml(purchase.orderId || purchase.id)}</td></tr>
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">Enrollment ID</td><td style="padding:8px 10px;border:1px solid #e2e8f0;font-family:monospace;color:#0f172a;">${escHtml(enrollment ? enrollment.id : 'Active')}</td></tr>
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">Payment Date &amp; Time</td><td style="padding:8px 10px;border:1px solid #e2e8f0;color:#0f172a;">${escHtml(paidAt)}</td></tr>
        </table>
        <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:12px 14px;font-size:13px;color:#1e3a8a;margin-bottom:18px;">
          <strong>How to Access Your Course:</strong> Open the <strong>Typing Thalaiva</strong> app (or sign in using your Google account <strong>${escHtml(to)}</strong>) and open <strong>Academy → My Enrollments</strong> or select any unlocked DoTE passage in Studio.
        </div>
        <p style="margin:0 0 18px;text-align:center;">
          <a href="${escHtml(loginUrl)}" style="display:inline-block;padding:11px 22px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:13px;">Open Typing Thalaiva Student Portal</a>
        </p>
        <div style="border-top:1px solid #e2e8f0;padding-top:14px;font-size:11.5px;color:#64748b;line-height:1.5;">
          <strong>Support:</strong> Sri Kalaimagal Typewriting Institute, Gummidipoondi • Faculty Helpline: +91 93845 10098<br>
          This is an automated payment confirmation from Typing Thalaiva.
        </div>
      </div>
    </div>
  `;

  if (typeof emailSendFn === 'function') {
    return await emailSendFn({ from, to, bcc, subject, html, purchaseId: purchase.id });
  }
  return dispatchEmail({ config, from, to, bcc, subject, html });
}

async function sendCoaPaymentConfirmationEmail({ config, payment, emailSendFn = null }) {
  if (!payment || !payment.email) {
    return { sent: false, reason: 'missing_student_email' };
  }
  if (String(payment.status || '').toUpperCase() !== 'PAID') {
    return { sent: false, reason: 'payment_not_paid' };
  }
  if (!emailSendFn && !hasEmailProvider(config)) {
    return { sent: false, reason: 'no_email_provider_configured' };
  }

  const from = (config && config.emailFrom) || 'no-reply@srikalaimagal.in';
  const to = String(payment.email).trim().toLowerCase();
  const bcc = getAdminAlertEmails();
  const subject = 'COA Exam DoTE Prep – Payment Successful | Receipt & Access Confirmed';
  const paidAt = payment.updatedAt || new Date().toISOString();

  const html = `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;background:#f8fafc;padding:24px;">
      <div style="background:linear-gradient(135deg,#05166E,#1e3a8a);color:#ffffff;padding:22px 24px;border-radius:12px 12px 0 0;">
        <div style="font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;opacity:0.85;">Typing Thalaiva • Powered by KVN Techno Labs</div>
        <h1 style="margin:6px 0 0;font-size:20px;font-weight:800;">COA Exam DoTE Prep — Payment Receipt</h1>
      </div>
      <div style="background:#ffffff;padding:24px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 12px 12px;">
        <p style="margin:0 0 14px;font-size:14px;color:#0f172a;">Dear <strong>${escHtml(payment.fullName || 'Student')}</strong>,</p>
        <p style="margin:0 0 18px;font-size:14px;color:#334155;line-height:1.5;">
          Thank you for your purchase! Your payment for <strong>COA Exam DoTE Prep</strong> has been verified and confirmed.
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:18px;">
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">Student Account</td><td style="padding:8px 10px;border:1px solid #e2e8f0;color:#0f172a;">${escHtml(to)}</td></tr>
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">App / Plan</td><td style="padding:8px 10px;border:1px solid #e2e8f0;color:#0f172a;"><strong>COA Exam DoTE Prep (${escHtml(payment.planId || 'Full Access')})</strong></td></tr>
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">Amount Paid</td><td style="padding:8px 10px;border:1px solid #e2e8f0;color:#059669;font-weight:800;">₹${escHtml(payment.amount)} INR</td></tr>
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">Payment Status</td><td style="padding:8px 10px;border:1px solid #e2e8f0;color:#059669;font-weight:800;">SUCCESSFUL</td></tr>
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">Transaction ID</td><td style="padding:8px 10px;border:1px solid #e2e8f0;font-family:monospace;color:#0f172a;">${escHtml(payment.txnId)}</td></tr>
          <tr><td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;color:#475569;">Payment Date &amp; Time</td><td style="padding:8px 10px;border:1px solid #e2e8f0;color:#0f172a;">${escHtml(paidAt)}</td></tr>
        </table>
        <div style="border-top:1px solid #e2e8f0;padding-top:14px;font-size:11.5px;color:#64748b;line-height:1.5;">
          <strong>Support:</strong> Sri Kalaimagal Typewriting Institute, Gummidipoondi • Faculty Helpline: +91 93845 10098<br>
          This is an automated payment confirmation from COA Exam DoTE Prep by Typing Thalaiva.
        </div>
      </div>
    </div>
  `;

  if (typeof emailSendFn === 'function') {
    return await emailSendFn({ from, to, bcc, subject, html, txnId: payment.txnId });
  }
  return dispatchEmail({ config, from, to, bcc, subject, html });
}

module.exports = {
  PAYMENT_RECEIPT_BCC,
  getAdminAlertEmails,
  sendPasswordResetEmail,
  sendPaymentConfirmationEmail,
  sendCoaPaymentConfirmationEmail
};
