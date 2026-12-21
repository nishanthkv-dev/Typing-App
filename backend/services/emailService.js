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

function getLogoUrl(config) {
  const base = (config && config.appPublicUrl)
    ? config.appPublicUrl.replace(/\/$/, '')
    : 'https://typing-thalaiva-backend.onrender.com';
  return `${base}/img/logo-dark.png`;
}

function formatReadableDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  try {
    return d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }) + ' IST';
  } catch (_) {
    return d.toISOString();
  }
}

function buildReceiptRows(rows) {
  return rows.map(([label, value, opts = {}], idx) => {
    const borderTop = idx === 0 ? 'none' : '1px solid #e2e8f0';
    const valColor = opts.color || '#0f172a';
    const fontFamily = opts.mono
      ? "'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace"
      : "'Segoe UI',Roboto,Arial,sans-serif";
    const fontWeight = opts.bold ? '700' : '600';
    return `
      <tr>
        <td style="padding:11px 14px;border-top:${borderTop};vertical-align:top;">
          <div style="font-size:10px;line-height:1.3;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:#64748b;margin-bottom:3px;">${escHtml(label)}</div>
          <div style="font-family:${fontFamily};font-size:13.5px;line-height:1.4;font-weight:${fontWeight};color:${valColor};word-break:break-word;overflow-wrap:anywhere;">${escHtml(value)}</div>
        </td>
      </tr>
    `;
  }).join('');
}

function buildMobileEmailShell({ config, badgeText, title, innerHtml }) {
  const logoUrl = getLogoUrl(config);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>${escHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#eef2ff;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;font-family:'Segoe UI',Roboto,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#eef2ff;padding:16px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;width:100%;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #dbe4f3;box-shadow:0 6px 20px rgba(5,22,110,0.08);">
          <tr>
            <td align="center" style="background-color:#05166E;padding:24px 18px 20px;">
              <img src="${escHtml(logoUrl)}" alt="Typing Thalaiva" width="84" style="display:block;width:84px;max-width:100%;height:auto;margin:0 auto 10px;border:0;outline:none;text-decoration:none;" />
              <div style="font-size:10px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;color:#fde68a;margin-bottom:4px;">${escHtml(badgeText)}</div>
              <h1 style="margin:0;font-size:20px;line-height:1.3;font-weight:800;color:#ffffff;">${escHtml(title)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 18px 22px;">
              ${innerHtml}
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;border-top:1px solid #e2e8f0;padding-top:14px;">
                <tr>
                  <td align="center" style="padding-top:12px;font-size:11.5px;line-height:1.55;color:#64748b;text-align:center;">
                    <strong style="color:#0f172a;">Typing Thalaiva</strong> &bull; Powered by <strong style="color:#0f172a;">KVN Techno Labs</strong><br />
                    Sri Kalaimagal Typewriting Institute, Gummidipoondi<br />
                    Faculty Helpline: <a href="tel:+919384510098" style="color:#1e3a8a;text-decoration:none;font-weight:700;">+91 93845 10098</a>
                  </td>
                </tr>
              </table>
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
  const paidAt = formatReadableDate(purchase.verifiedAt || new Date().toISOString());
  const receiptRowsHtml = buildReceiptRows([
    ['Student Account', to],
    ['Course Name', purchase.courseTitle, { bold: true }],
    ['PhonePe Transaction ID', purchase.transactionRef || 'N/A', { mono: true }],
    ['Order / Payment Ref', purchase.orderId || purchase.id, { mono: true }],
    ['Enrollment ID', enrollment ? enrollment.id : 'Active', { mono: true }],
    ['Payment Date & Time', paidAt]
  ]);

  const html = buildMobileEmailShell({
    config,
    badgeText: 'K V N Techno Labs • Typing Thalaiva',
    title: 'Payment Successful',
    innerHtml: `
      <p style="margin:0 0 10px;font-size:14.5px;line-height:1.5;color:#0f172a;">Dear <strong>${escHtml(student.name || 'Student')}</strong>,</p>
      <p style="margin:0 0 16px;font-size:13.5px;line-height:1.55;color:#334155;">
        Your payment has been verified and your <strong>Typing Thalaiva</strong> course access is now <strong style="color:#059669;">ACTIVATED</strong>.
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;margin-bottom:16px;">
        <tr>
          <td align="center" style="padding:14px 12px;">
            <div style="font-size:10px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:#047857;margin-bottom:4px;">Amount Paid • Successful</div>
            <div style="font-size:28px;font-weight:800;color:#065f46;line-height:1.1;">₹${escHtml(purchase.finalAmount)}</div>
          </td>
        </tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;margin-bottom:16px;">
        ${receiptRowsHtml}
      </table>
      <div style="background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:12px 14px;font-size:12.5px;line-height:1.55;color:#1e3a8a;margin-bottom:16px;">
        <strong>How to Access:</strong> Open the <strong>Typing Thalaiva</strong> app (sign in with <strong>${escHtml(to)}</strong>) and open <strong>Academy → My Enrollments</strong>.
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td align="center">
            <a href="${escHtml(loginUrl)}" style="display:block;width:100%;box-sizing:border-box;padding:13px 18px;background-color:#05166E;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;font-size:14px;text-align:center;">Open Student Portal</a>
          </td>
        </tr>
      </table>
    `
  });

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
  const paidAt = formatReadableDate(payment.updatedAt || new Date().toISOString());
  const receiptRowsHtml = buildReceiptRows([
    ['Student Account', to],
    ['App / Plan', `COA Exam DoTE Prep (${payment.planId || 'Full Access'})`, { bold: true }],
    ['Transaction ID', payment.txnId, { mono: true }],
    ['Payment Status', 'SUCCESSFUL', { color: '#059669', bold: true }],
    ['Payment Date & Time', paidAt]
  ]);

  const html = buildMobileEmailShell({
    config,
    badgeText: 'COA Exam DoTE Prep • By Typing Thalaiva',
    title: 'Payment Receipt',
    innerHtml: `
      <p style="margin:0 0 10px;font-size:14.5px;line-height:1.5;color:#0f172a;">Dear <strong>${escHtml(payment.fullName || 'Student')}</strong>,</p>
      <p style="margin:0 0 16px;font-size:13.5px;line-height:1.55;color:#334155;">
        Thank you for your purchase! Your payment for <strong>COA Exam DoTE Prep</strong> has been verified and confirmed.
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;margin-bottom:16px;">
        <tr>
          <td align="center" style="padding:14px 12px;">
            <div style="font-size:10px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:#047857;margin-bottom:4px;">Amount Paid • Successful</div>
            <div style="font-size:28px;font-weight:800;color:#065f46;line-height:1.1;">₹${escHtml(payment.amount)}</div>
          </td>
        </tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;margin-bottom:16px;">
        ${receiptRowsHtml}
      </table>
      <div style="background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:12px 14px;font-size:12.5px;line-height:1.55;color:#1e3a8a;">
        <strong>Need Help?</strong> Keep this Transaction ID for your records. Open the <strong>COA Exam DoTE Prep</strong> app anytime to continue your units, mock tests, and PDF books.
      </div>
    `
  });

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
