const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const ROOT_DIR = path.resolve(__dirname, '..');
const { getConfig } = require('./config');
const { AtomicDatabase } = require('./db');
const { FirestoreDatabase } = require('./firestoreDb');
const { createFirebaseAdminManager } = require('./firebaseAdmin');
const { createRateLimiter, logSafe } = require('./middleware/rateLimiter');
const {
  generateId,
  normalizeEmail,
  isValidEmail,
  roundInr,
  validateStrongPassword,
  hashPassword,
  verifyPassword,
  hashToken,
  signJwt,
  verifyJwt,
  verifyGoogleIdToken,
  sanitizeUser
} = require('./security');
const { evaluateCouponQuote, createAppError, resolveCourseAlias } = require('./services/couponService');
const { sendPasswordResetEmail, sendPaymentConfirmationEmail } = require('./services/emailService');
const {
  verifyPhonePeWebhookSignature,
  initiatePhonePePayment,
  checkPhonePeOrderStatus
} = require('./services/phonepeService');
const {
  addAuditLog,
  addNotification,
  computeStudentEntitlement,
  enrichEnrollment,
  createCheckoutOrEnroll,
  verifyStudentPayment,
  releaseFailedOrCancelledPurchase,
  upsertExamAttempt,
  upsertExamSchedule
} = require('./services/enrollmentService');
const { createCoaRouteHandler } = require('./services/coaService');

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let raw = '';
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(createAppError('Request payload too large.', 413, 'PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(createAppError('Invalid JSON request body.', 400, 'INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.socket ? req.socket.remoteAddress || '' : '';
}

function getCoaClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) {
    const parts = String(fwd).split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return req.socket ? req.socket.remoteAddress || '' : '';
}

const COA_ALLOWED_MODULE_KEYS = new Set(['complete_pass', 'theory_quiz_combo', 'practical', 'quiz']);
const COA_STRICT_TXN_RE = /^COA_[A-Za-z0-9_-]{1,80}$/;
const COA_PUBLIC_EXACT_ORIGINS = new Set([
  'https://typing-app-docs.vercel.app',
  'https://localhost',
  'http://localhost',
  'capacitor://localhost'
]);
const COA_DEV_LOCALHOST_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function paginateList(items, searchParams, defaultLimit = 50) {
  const total = items.length;
  const limit = Math.min(200, Math.max(1, Number(searchParams.get('limit') || defaultLimit)));
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(totalPages, Math.max(1, Number(searchParams.get('page') || 1)));
  const start = (page - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    pagination: { page, limit, total, totalPages }
  };
}

function serveStaticFile(res, filePath, contentType) {
  try {
    if (!fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const buf = fs.readFileSync(filePath);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache'
    });
    res.end(buf);
  } catch (err) {
    logSafe('error', 'static_file_serve_failed', { filePath, error: err.message });
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  }
}

function sendHtmlPage(res, title, bodyHtml) {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, max-age=300'
  });
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} — Typing Thalaiva</title><style>body{font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:740px;margin:0 auto;padding:28px 18px 60px;color:#0f172a;background:#f8fafc}header{margin-bottom:24px;padding-bottom:14px;border-bottom:1px solid #cbd5e1}h1{margin:0 0 6px;font-size:24px;color:#1e3a8a}h2{margin:24px 0 8px;font-size:18px;color:#1e293b}p,li{color:#334155}section{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:18px 20px;margin-bottom:16px}a{color:#2563eb}.btn{background:#dc2626;color:#fff;border:0;border-radius:10px;padding:11px 16px;font-weight:700;cursor:pointer}input{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #cbd5e1;border-radius:8px;margin:6px 0 12px;font-size:15px}.msg{margin-top:10px;font-weight:600}</style></head><body><header><h1>Typing Thalaiva</h1><p style="margin:0;color:#64748b">Powered by K V N Techno Labs</p></header>${bodyHtml}</body></html>`);
}

function createServer(options = {}) {
  const config = getConfig(options);
  const firebaseAdmin = options.firebaseAdmin || createFirebaseAdminManager(config, {
    firebaseApp: options.firebaseApp,
    authClient: options.firebaseAuthClient,
    firestoreClient: options.firestoreInstance
  });
  const verifyFirebaseTokenFn = options.verifyFirebaseTokenFn || null;
  const verifyGoogleTokenFn = options.verifyGoogleTokenFn || null;
  const onPasswordResetToken = options.onPasswordResetToken || null;
  const exposeResetTokenForTest = Boolean(options.exposeResetTokenForTest);

  let db = options.db || null;
  if (!db) {
    if (config.dbDriver === 'firestore' && firebaseAdmin.getFirestore()) {
      db = new FirestoreDatabase(firebaseAdmin.getFirestore());
    } else {
      db = new AtomicDatabase(config.dbPath);
    }
  }

  const authLimiter = createRateLimiter({
    windowMs: config.rateLimitWindowMs,
    max: options.rateLimitAuthMax ?? config.rateLimitAuthMax
  });
  const webHandoffLimiter = createRateLimiter({
    windowMs: config.rateLimitWindowMs,
    max: options.rateLimitWebHandoffMax ?? 60
  });
  const checkoutLimiter = createRateLimiter({
    windowMs: config.rateLimitWindowMs,
    max: options.rateLimitCheckoutMax ?? config.rateLimitCheckoutMax
  });
  const coaExchangeHandoffLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 15 });
  const coaWebHandoffIpLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 30 });
  const coaPayInitiateIpLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 30 });
  const coaPayStatusIpLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 60 });
  const coaPayCallbackIpLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 60 });
  const coaPricingReadIpLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 120 });
  const coaStudentGeneralIpLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 120 });
  const coaAdminIpLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 120 });

  const adminDir = path.resolve(__dirname, '..', 'admin');
  const firebaseLibsDir = path.resolve(__dirname, '..', 'www', 'libs', 'firebase');

  if (config.adminBootstrapEmail && config.adminBootstrapPassword) {
    db.ensureBootstrapAdmin({
      email: config.adminBootstrapEmail,
      password: config.adminBootstrapPassword,
      name: config.adminBootstrapName
    }).catch(err => logSafe('error', 'bootstrap_admin_failed', { error: err.message }));
  }

  async function dispatchPaymentConfirmationEmailIfNeeded({ purchaseId, user }) {
    if (!purchaseId || !user || !user.email) return { sent: false, reason: 'missing_context' };
    let claimed = null;
    try {
      claimed = await db.runTransaction((draft) => {
        const p = draft.purchases.find(x => x.id === purchaseId);
        if (!p || p.paymentStatus !== 'verified') return null;
        if (!p.emailNotification) {
          p.emailNotification = { status: 'pending', attempts: 0, lastAttemptAt: null, deliveredAt: null, lastError: null };
        }
        if (p.emailNotification.status === 'sent') return null;
        const nowMs = Date.now();
        if (p.emailNotification.status === 'sending' && p.emailNotification.lastAttemptAt) {
          const lastMs = new Date(p.emailNotification.lastAttemptAt).getTime();
          if (Number.isFinite(lastMs) && nowMs - lastMs < 60000) return null;
        }
        p.emailNotification.status = 'sending';
        p.emailNotification.attempts = (p.emailNotification.attempts || 0) + 1;
        p.emailNotification.lastAttemptAt = new Date(nowMs).toISOString();
        const enr = draft.enrollments.find(e => e.purchaseId === p.id) || null;
        return {
          purchase: { ...p },
          enrollment: enr ? { ...enr } : null
        };
      });
    } catch (_) {
      return { sent: false, reason: 'claim_failed' };
    }
    if (!claimed) return { sent: false, reason: 'already_sent_or_ineligible' };

    try {
      const emailRes = await sendPaymentConfirmationEmail({
        config,
        student: user,
        purchase: claimed.purchase,
        enrollment: claimed.enrollment,
        emailSendFn: options.emailSendFn || null
      });
      await db.runTransaction((draft) => {
        const p = draft.purchases.find(x => x.id === purchaseId);
        if (!p) return;
        if (!p.emailNotification) p.emailNotification = {};
        if (emailRes && emailRes.sent) {
          p.emailNotification.status = 'sent';
          p.emailNotification.deliveryStatus = emailRes.deliveryStatus || 'api_accepted';
          p.emailNotification.providerMessageId = emailRes.messageId || null;
          p.emailNotification.deliveredAt = new Date().toISOString();
          p.emailNotification.lastError = null;
        } else {
          p.emailNotification.status = 'failed';
          p.emailNotification.lastError = (emailRes && emailRes.reason) || 'email_delivery_not_accepted';
        }
      });
      return emailRes;
    } catch (err) {
      logSafe('warn', 'payment_confirmation_email_failed', { purchaseId, error: err.message });
      await db.runTransaction((draft) => {
        const p = draft.purchases.find(x => x.id === purchaseId);
        if (!p) return;
        if (!p.emailNotification) p.emailNotification = {};
        p.emailNotification.status = 'failed';
        p.emailNotification.lastError = err.message;
      }).catch(() => {});
      return { sent: false, error: err.message };
    }
  }

  async function verifyIncomingFirebaseToken(idToken) {
    try {
      if (verifyFirebaseTokenFn) {
        return await verifyFirebaseTokenFn(idToken);
      }
      return await firebaseAdmin.verifyFirebaseIdToken(idToken, { checkRevoked: true });
    } catch {
      throw createAppError('Invalid or expired Firebase authentication token.', 401, 'INVALID_FIREBASE_TOKEN');
    }
  }

  function applySecurityAndCorsHeaders(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    const origin = req.headers.origin;
    let reqPathname = '';
    try {
      reqPathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      reqPathname = String(req.url || '').split('?')[0];
    }
    const isCoaAdminRoute = reqPathname.startsWith('/api/admin/coa/');
    const isCoaRoute = reqPathname.startsWith('/api/coa/');

    if (isCoaRoute) {
      res.setHeader('Vary', 'Origin');
      if (origin && typeof origin === 'string') {
        const cfgOrigins = Array.isArray(config.allowedOrigins)
          ? config.allowedOrigins.filter(o => o && o !== '*' && !o.includes('*'))
          : [];
        const allowed =
          COA_PUBLIC_EXACT_ORIGINS.has(origin) ||
          cfgOrigins.includes(origin) ||
          COA_DEV_LOCALHOST_RE.test(origin);
        if (allowed) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Idempotency-Key');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        }
      }
      return;
    }

    if (isCoaAdminRoute) {
      res.setHeader('Vary', 'Origin');
      if (origin && typeof origin === 'string' && origin !== 'https://typing-app-docs.vercel.app') {
        const adminOrigins = Array.isArray(config.allowedOrigins)
          ? config.allowedOrigins.filter(o => o && o !== '*' && !o.includes('*'))
          : [];
        if (config.appPublicUrl) {
          try {
            adminOrigins.push(new URL(config.appPublicUrl).origin);
          } catch {
            // Ignore invalid appPublicUrl
          }
        }
        if (adminOrigins.includes(origin)) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Access-Control-Allow-Credentials', 'true');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Idempotency-Key');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        }
      }
      return;
    }

    if (origin && (config.allowedOrigins.includes('*') || config.allowedOrigins.includes(origin) || origin === 'https://nishanthkv-dev.github.io' || origin.endsWith('.vercel.app') || origin.startsWith('http://localhost') || origin.startsWith('https://localhost') || origin.startsWith('capacitor://'))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Idempotency-Key, X-Device-Session, X-TT-Platform');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Vary', 'Origin');
    }
  }

  const usedHandoffJtis = new Set();

  function getClientPlatform(req, body) {
    const raw = String((body && body.clientPlatform) || (req && req.headers && req.headers['x-tt-platform']) || '').trim().toLowerCase();
    if (raw === 'web') return 'web';
    return 'app';
  }

  async function authenticate(req, { preferredCookie = 'tt_student_token', checkSingleDevice = true } = {}) {
    const authHeader = req.headers.authorization || '';
    let token = '';
    if (authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookies(req);
      token = cookies[preferredCookie] || cookies.tt_admin_token || cookies.tt_student_token || '';
    }
    if (!token) {
      throw createAppError('Authentication required.', 401, 'UNAUTHORIZED');
    }

    const state = db.read();
    const claims = verifyJwt(token, config.jwtSecret);
    if (claims && claims.sub) {
      const user = state.users.find(u => u.id === claims.sub);
      if (!user || user.status !== 'active') {
        throw createAppError('Account not found or inactive.', 401, 'ACCOUNT_INACTIVE');
      }
      if (checkSingleDevice && user.role === 'student') {
        const isWebToken = String(claims.platform || '').toLowerCase() === 'web';
        const expectedSession = isWebToken ? user.activeWebSessionId : user.activeSessionId;
        if (!expectedSession || claims.sessionId !== expectedSession) {
          throw createAppError(
            'Your account has been logged in on another device. Please sign in again to continue.',
            401,
            'SESSION_REVOKED'
          );
        }
      }
      return { user, claims };
    }

    // Fallback: verify direct Firebase ID token if Firebase Admin Auth or verifier is active
    if (verifyFirebaseTokenFn || firebaseAdmin.isConfigured()) {
      let decoded = null;
      try {
        decoded = await verifyIncomingFirebaseToken(token);
      } catch {
        throw createAppError('Invalid or expired session token.', 401, 'INVALID_TOKEN');
      }
      const email = normalizeEmail(decoded.email);
      const user = state.users.find(
        u => u.id === decoded.uid || u.googleUid === decoded.uid || (email && u.email === email)
      );
      if (!user || user.status !== 'active') {
        throw createAppError('Account not registered or inactive.', 401, 'ACCOUNT_INACTIVE');
      }
      const reqDeviceSession = req.headers['x-device-session'];
      if (checkSingleDevice && user.role === 'student' && user.activeSessionId) {
        if (!reqDeviceSession || reqDeviceSession !== user.activeSessionId) {
          throw createAppError(
            'Your account has been logged in on another device. Please sign in again to continue.',
            401,
            'DEVICE_SESSION_REVOKED'
          );
        }
      }
      return { user, claims: decoded };
    }

    throw createAppError('Invalid or expired session token.', 401, 'INVALID_TOKEN');
  }

  async function optionalStudentAuth(req) {
    try {
      const { user } = await authenticate(req, { preferredCookie: 'tt_student_token', checkSingleDevice: true });
      return user;
    } catch {
      return null;
    }
  }

  async function requireStudent(req) {
    const { user } = await authenticate(req, { preferredCookie: 'tt_student_token', checkSingleDevice: true });
    if (user.role !== 'student') {
      throw createAppError('Student access required.', 403, 'FORBIDDEN_ROLE');
    }
    return user;
  }

  async function requireAdmin(req) {
    const { user } = await authenticate(req, { preferredCookie: 'tt_admin_token', checkSingleDevice: false });
    if (user.role !== 'admin') {
      throw createAppError('Administrator privileges required.', 403, 'ADMIN_REQUIRED');
    }
    return user;
  }

  const handleCoaRoutes = createCoaRouteHandler({
    config,
    firebaseAdmin,
    verifyIncomingFirebaseToken,
    requireAdmin,
    readJsonBody,
    sendJson,
    paginateList
  });

  function buildStudentDashboard(state, user) {
    const userEnrollments = state.enrollments
      .filter(e => e.userId === user.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map(enr => {
        const purchase = state.purchases.find(p => p.id === enr.purchaseId) || null;
        return enrichEnrollment(enr, purchase);
      });

    const activeEnrollments = userEnrollments.filter(e =>
      ['free_enrollment', 'payment_verified', 'active', 'exam_date_pending', 'scheduled', 'payment_pending'].includes(e.status)
    );
    const completedHistory = userEnrollments.filter(e =>
      e.status === 'completed' || e.status === 'rebooking_eligible'
    );
    const rebookingEligibleCourses = userEnrollments.filter(e =>
      e.status === 'rebooking_eligible' || e.rebookingAllowed === true
    );
    const upcomingExams = userEnrollments.filter(e => e.examDate && e.status === 'scheduled');
    const purchases = state.purchases
      .filter(p => p.userId === user.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const notifications = state.notifications
      .filter(n => n.userId === user.id)
      .slice(0, 30);

    return {
      user: sanitizeUser(user),
      entitlement: computeStudentEntitlement(state, user.id),
      activeEnrollments,
      upcomingExams,
      completedHistory,
      rebookingEligibleCourses,
      allEnrollments: userEnrollments,
      purchases,
      notifications
    };
  }

  async function handleRequest(req, res) {
    applySecurityAndCorsHeaders(req, res);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;
    const method = req.method.toUpperCase();
    const ipAddress = getClientIp(req);

    // -----------------------------------------------------------------------
    // WEBSITE STUDENT PORTAL & SHARED BRAND ASSETS
    // -----------------------------------------------------------------------
    // If PhonePe bridge redirects a COA_ order back to /courses, /api/payments/phonepe/redirect, or /api/coa/payments/return,
    // immediately 302 redirect to the standalone COA payment return page (NEVER leave a COA buyer on Typing App /courses)
    if (
      (method === 'GET' || method === 'POST') &&
      (pathname === '/courses' || pathname === '/api/payments/phonepe/redirect' || pathname === '/api/coa/payments/return')
    ) {
      let maybeTxn = String(
        parsedUrl.searchParams.get('txnId') ||
        parsedUrl.searchParams.get('merchantOrderId') ||
        parsedUrl.searchParams.get('orderId') ||
        parsedUrl.searchParams.get('merchantTransactionId') ||
        parsedUrl.searchParams.get('transactionId') ||
        parsedUrl.searchParams.get('txId') ||
        parsedUrl.searchParams.get('order_id') ||
        ''
      ).trim();
      let statusParam = String(parsedUrl.searchParams.get('status') || parsedUrl.searchParams.get('state') || '').trim();
      const moduleKeyParam = String(parsedUrl.searchParams.get('moduleKey') || '').trim();

      if (!maybeTxn && method === 'POST') {
        try {
          const rawBody = await new Promise((resolve, reject) => {
            const chunks = [];
            let size = 0;
            req.on('data', (chunk) => {
              size += chunk.length;
              if (size > 64 * 1024) {
                req.destroy();
                reject(new Error('Body too large'));
                return;
              }
              chunks.push(chunk);
            });
            req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
            req.on('error', reject);
          });
          let parsedBody = {};
          if (rawBody.trim().startsWith('{')) {
            parsedBody = JSON.parse(rawBody);
          } else if (rawBody) {
            const form = new URLSearchParams(rawBody);
            for (const [k, v] of form.entries()) parsedBody[k] = v;
          }
          if (parsedBody.response && typeof parsedBody.response === 'string') {
            try {
              const dec = JSON.parse(Buffer.from(parsedBody.response, 'base64').toString('utf8'));
              const inner = (dec && dec.data) || dec || {};
              parsedBody = { ...inner, ...parsedBody };
            } catch (_) {}
          }
          maybeTxn = String(
            parsedBody.txnId ||
            parsedBody.merchantOrderId ||
            parsedBody.orderId ||
            parsedBody.merchantTransactionId ||
            parsedBody.transactionId ||
            parsedBody.txId ||
            ''
          ).trim();
          if (!statusParam) {
            statusParam = String(parsedBody.status || parsedBody.state || parsedBody.code || '').trim();
          }
        } catch (_) {}
      }

      if (!maybeTxn) {
        const refHeader = String(req.headers.referer || req.headers.referrer || '');
        const refMatch = refHeader.match(/\b(COA_[A-Za-z0-9_-]+)\b/);
        if (refMatch) maybeTxn = refMatch[1];
      }

      if (COA_STRICT_TXN_RE.test(maybeTxn)) {
        const qs = new URLSearchParams();
        qs.set('txnId', maybeTxn);
        if (COA_ALLOWED_MODULE_KEYS.has(moduleKeyParam)) qs.set('moduleKey', moduleKeyParam);
        const target = `https://typing-app-docs.vercel.app/coa-payment-return.html?${qs.toString()}`;
        res.writeHead(302, { Location: target, 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      if (pathname === '/api/coa/payments/return') {
        res.writeHead(302, { Location: 'https://typing-app-docs.vercel.app/coa-payment-return.html', 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
    }
    if (method === 'GET' && (pathname === '/' || pathname === '/courses' || pathname === '/checkout')) {
      return serveStaticFile(res, path.join(__dirname, 'web_portal.html'), 'text/html; charset=utf-8');
    }
    if (method === 'GET' && (pathname === '/img/logo-light.png' || pathname === '/img/logo-dark.png')) {
      return serveStaticFile(res, path.join(ROOT_DIR, 'www', 'img', path.basename(pathname)), 'image/png');
    }
    if (method === 'GET' && pathname.startsWith('/assets/feedback/') && pathname.endsWith('.mp3')) {
      return serveStaticFile(res, path.join(ROOT_DIR, 'docs', 'assets', 'feedback', path.basename(pathname)), 'audio/mpeg');
    }

    // -----------------------------------------------------------------------
    // SEPARATE WEB ADMIN PORTAL PAGES (/admin, /admin/login, /admin/dashboard)
    // -----------------------------------------------------------------------
    if (method === 'GET' && (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin/dashboard')) {
      return serveStaticFile(res, path.join(adminDir, 'dashboard.html'), 'text/html; charset=utf-8');
    }
    if (method === 'GET' && pathname === '/admin/login') {
      return serveStaticFile(res, path.join(adminDir, 'login.html'), 'text/html; charset=utf-8');
    }
    if (method === 'GET' && pathname === '/admin/styles.css') {
      return serveStaticFile(res, path.join(adminDir, 'styles.css'), 'text/css; charset=utf-8');
    }
    if (method === 'GET' && pathname === '/admin/app.js') {
      return serveStaticFile(res, path.join(adminDir, 'app.js'), 'application/javascript; charset=utf-8');
    }
    if (method === 'GET' && (pathname === '/libs/firebase/firebase-app-compat.js' || pathname === '/libs/firebase/firebase-auth-compat.js' || pathname === '/libs/firebase/firebase-firestore-compat.js')) {
      const fname = path.basename(pathname);
      return serveStaticFile(res, path.join(firebaseLibsDir, fname), 'application/javascript; charset=utf-8');
    }
    if (method === 'GET' && pathname === '/libs/jspdf.umd.min.js') {
      return serveStaticFile(res, path.join(ROOT_DIR, 'www', 'libs', 'jspdf.umd.min.js'), 'application/javascript; charset=utf-8');
    }
    if (method === 'GET' && (pathname === '/privacy-policy' || pathname === '/privacy')) {
      return sendHtmlPage(res, 'Privacy Policy & Data Safety', `
        <section>
          <h2>Privacy Policy &amp; Data Safety</h2>
          <p><strong>Last Updated:</strong> December 2026</p>
          <h3>1. Free Access &amp; Guest Privacy</h3>
          <p>Typing Thalaiva allows students to practice model passages in Guest Mode without registering or logging in. In guest mode, typing history stays local on your device and no personal identifying information is collected by our servers.</p>
          <h3>2. Account Creation &amp; Authentication</h3>
          <p>When a student creates an account or signs in via Google Sign-In / Firebase Authentication, we collect your Display Name, Email Address, optional mobile/institute fields, and Firebase UID solely to sync course enrollments, exam schedules, and receipts.</p>
          <h3>3. Single-Device Security Policy</h3>
          <p>To prevent unauthorized credential sharing and protect institute examination materials, each student account is restricted to one active device session at a time.</p>
          <h3>4. Payments &amp; Billing</h3>
          <p>Course checkout metadata and purchase confirmation receipts are stored securely to verify entitlements. We never store raw payment card numbers, UPI PINs, or banking passwords.</p>
          <h3>5. Account Deletion &amp; Data Retention</h3>
          <p>You can permanently delete your account and associated server data inside the app via <strong>Profile &rarr; Delete Account</strong> or request deletion online at <a href="/delete-account">Account Deletion Portal</a>.</p>
          <h3>6. Contact Us</h3>
          <p>For privacy or data safety requests: <a href="mailto:privacy@srikalaimagal.in">privacy@srikalaimagal.in</a> / <a href="mailto:kvntechnolabs@gmail.com">kvntechnolabs@gmail.com</a>.</p>
        </section>
      `);
    }
    if (method === 'GET' && pathname === '/delete-account') {
      return sendHtmlPage(res, 'Delete Account & Data', `
        <section>
          <h2>Request Permanent Account Deletion</h2>
          <p>Typing Thalaiva lets you erase your student account, Firebase profile, notification records, and backend enrollment metadata permanently.</p>
          <h3>Option A — Inside the Android App</h3>
          <ol><li>Open <strong>Typing Thalaiva</strong> on Android.</li><li>Go to the <strong>Profile</strong> tab.</li><li>Scroll to <strong>Account &amp; Access Tier</strong> and tap <strong>Delete Account</strong>, then confirm.</li></ol>
          <h3>Option B — Request Deletion Without the App</h3>
          <p>Email <a href="mailto:privacy@srikalaimagal.in">privacy@srikalaimagal.in</a> (or <a href="mailto:kvntechnolabs@gmail.com">kvntechnolabs@gmail.com</a>) from your registered Google/student email address with subject <code>Account Deletion Request - Typing Thalaiva</code>. Requests are processed within 7 business days.</p>
          <p>If you created your account with Email &amp; Password, you may also delete it immediately below:</p>
          <form id="delForm">
            <label>Registered Student Email<input type="email" id="delEmail" required placeholder="student@example.com"></label>
            <label>Password<input type="password" id="delPwd" required placeholder="Enter password"></label>
            <button class="btn" type="submit">Permanently Delete My Account</button>
            <div class="msg" id="delMsg"></div>
          </form>
        </section>
        <script>
          document.getElementById('delForm').addEventListener('submit', async function (e) {
            e.preventDefault();
            var msg = document.getElementById('delMsg');
            msg.style.color = '#334155';
            msg.textContent = 'Verifying credentials...';
            try {
              var loginRes = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: document.getElementById('delEmail').value, password: document.getElementById('delPwd').value })
              });
              var loginData = await loginRes.json();
              if (!loginRes.ok || !loginData.token) throw new Error(loginData.error || 'Authentication failed.');
              var delRes = await fetch('/api/student/account', {
                method: 'DELETE',
                headers: { 'Authorization': 'Bearer ' + loginData.token }
              });
              if (!delRes.ok) throw new Error('Account deletion failed.');
              msg.style.color = '#059669';
              msg.textContent = 'Your server account and associated records have been permanently deleted.';
            } catch (err) {
              msg.style.color = '#dc2626';
              msg.textContent = err.message || 'Unable to delete account.';
            }
          });
        </script>
      `);
    }
    if (method === 'GET' && pathname === '/api/payments/phonepe/redirect') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payment returned — Typing Thalaiva</title><body style="margin:0;padding:16px;min-height:100vh;display:flex;align-items:center;justify-content:center;font:16px/1.5 system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;box-sizing:border-box;"><div style="width:100%;max-width:460px;background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:24px;box-shadow:0 8px 24px rgba(15,23,42,0.08);box-sizing:border-box;"><h1 style="margin:0 0 8px;font-size:21px;font-weight:900;color:#1e3a8a;">Payment flow returned</h1><p style="margin:0 0 18px;font-size:14px;color:#475569;">Return to the Typing Thalaiva website to view your verified payment status and course enrollment.</p><div style="display:flex;flex-direction:column;gap:10px;"><a href="/#courses" style="display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:10px 16px;border-radius:12px;background:linear-gradient(135deg,#1d4ed8,#2563eb);color:#fff;font-weight:800;font-size:14px;text-decoration:none;">&#8592; Back to Website</a><a href="/#dashboard" style="display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:10px 16px;border-radius:12px;background:#fff;color:#0f172a;border:1.5px solid #cbd5e1;font-weight:800;font-size:14px;text-decoration:none;">View My Dashboard</a></div></div></body></html>');
      return;
    }

    try {
      // ---------------------------------------------------------------------
      // RATE LIMITING FOR SENSITIVE AUTH & CHECKOUT ENDPOINTS
      // ---------------------------------------------------------------------
      if (method === 'POST' && (pathname === '/api/auth/web-handoff' || pathname === '/api/auth/web-handoff/exchange')) {
        webHandoffLimiter.check(`${ipAddress}:${pathname}`);
      } else if (method === 'POST' && (pathname.startsWith('/api/auth/') || pathname.startsWith('/api/admin/auth/'))) {
        authLimiter.check(`${ipAddress}:${pathname}`);
      }
      if (method === 'POST' && (pathname.startsWith('/api/checkout/') || pathname.startsWith('/api/payments/'))) {
        checkoutLimiter.check(`${ipAddress}:${pathname}`);
      }

      // ---------------------------------------------------------------------
      // HEALTH, PUBLIC CONFIG & CATALOG
      // ---------------------------------------------------------------------
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          service: 'typing-thalaiva-api',
          dbDriver: db instanceof FirestoreDatabase ? 'firestore' : 'json',
          firebaseConfigured: Boolean(verifyFirebaseTokenFn || firebaseAdmin.isConfigured()),
          timestamp: new Date().toISOString()
        });
      }

      // Strictly isolated COA App module (dedicated Firestore collection: coa_students)
      if (pathname.startsWith('/api/coa/') || pathname.startsWith('/api/admin/coa/')) {
        const coaIp = getCoaClientIp(req);
        if (pathname.startsWith('/api/admin/coa/')) {
          coaAdminIpLimiter.check(`${coaIp}:admin`);
        } else if (method === 'POST' && pathname === '/api/coa/auth/exchange-handoff') {
          coaExchangeHandoffLimiter.check(`${coaIp}:exchange`);
        } else if (method === 'POST' && pathname === '/api/coa/auth/web-handoff') {
          coaWebHandoffIpLimiter.check(`${coaIp}:web_handoff`);
        } else if (method === 'POST' && pathname === '/api/coa/payments/initiate') {
          coaPayInitiateIpLimiter.check(`${coaIp}:pay_init`);
        } else if (method === 'GET' && pathname.startsWith('/api/coa/payments/status/')) {
          coaPayStatusIpLimiter.check(`${coaIp}:pay_status`);
        } else if (method === 'POST' && pathname === '/api/coa/payments/callback') {
          coaPayCallbackIpLimiter.check(`${coaIp}:pay_cb`);
        } else if (method === 'GET' && pathname === '/api/coa/pricing') {
          coaPricingReadIpLimiter.check(`${coaIp}:pricing`);
        } else {
          coaStudentGeneralIpLimiter.check(`${coaIp}:student`);
        }
        const handled = await handleCoaRoutes(req, res, pathname, method, parsedUrl.searchParams);
        if (handled !== false) return;
      }

      if (method === 'GET' && pathname === '/api/public-config') {
        const webCfg = config.firebaseWebConfig || {};
        const clientConfigured = Boolean(webCfg.apiKey && webCfg.projectId);
        return sendJson(res, 200, {
          firebaseConfigured: clientConfigured && Boolean(verifyFirebaseTokenFn || firebaseAdmin.isConfigured()),
          firebaseWebConfig: clientConfigured ? webCfg : null,
          googleClientId: config.googleClientId || null
        });
      }

      if (method === 'GET' && pathname === '/api/courses') {
        const state = db.read();
        const courses = state.courses.filter(c => c.active);
        return sendJson(res, 200, { courses });
      }

      // ---------------------------------------------------------------------
      // STUDENT AUTHENTICATION (/api/auth/*)
      // ---------------------------------------------------------------------
      if (method === 'POST' && pathname === '/api/auth/register') {
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const email = normalizeEmail(body.email);
        const password = String(body.password || '');
        const phone = String(body.phone || '').trim();
        const regNumber = String(body.regNumber || '').trim();
        const institute = String(body.institute || '').trim();

        if (!name || name.length < 2) {
          throw createAppError('Full student name is required.', 400, 'INVALID_NAME');
        }
        if (!isValidEmail(email)) {
          throw createAppError('Valid email address is required.', 400, 'INVALID_EMAIL');
        }
        const weakPwdErr = validateStrongPassword(password);
        if (weakPwdErr) {
          throw createAppError(weakPwdErr, 400, 'WEAK_PASSWORD');
        }

        const clientPlatform = getClientPlatform(req, body);
        const result = await db.runTransaction((draft) => {
          const existing = draft.users.find(u => u.email === email);
          if (existing) {
            throw createAppError('An account with this email already exists. Please log in instead.', 409, 'EMAIL_EXISTS');
          }
          const nowIso = new Date().toISOString();
          const sessionId = clientPlatform === 'web' ? `sess_web_${generateId('dev')}` : `sess_${generateId('dev')}`;
          const student = {
            id: generateId('stu'),
            role: 'student', // Hardcoded role: students cannot self-assign admin role
            name,
            email,
            emailVerified: false,
            googleUid: null,
            passwordHash: hashPassword(password),
            authProviders: ['password'],
            phone,
            regNumber,
            institute,
            activeSessionId: clientPlatform === 'web' ? null : sessionId,
            activeWebSessionId: clientPlatform === 'web' ? sessionId : null,
            status: 'active',
            createdAt: nowIso,
            updatedAt: nowIso
          };
          draft.users.push(student);
          addAuditLog(draft, {
            actor: student,
            action: 'STUDENT_REGISTERED',
            entityType: 'user',
            entityId: student.id,
            details: { provider: 'password', platform: clientPlatform },
            ipAddress
          });
          return {
            user: student,
            sessionId,
            entitlement: computeStudentEntitlement(draft, student.id)
          };
        });

        const token = signJwt({
          sub: result.user.id,
          role: 'student',
          sessionId: result.sessionId,
          platform: clientPlatform
        }, config.jwtSecret, config.tokenTtlSeconds);

        return sendJson(res, 201, {
          token,
          sessionId: result.sessionId,
          platform: clientPlatform,
          user: sanitizeUser(result.user),
          entitlement: result.entitlement
        });
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const email = normalizeEmail(body.email);
        const password = String(body.password || '');
        if (!isValidEmail(email) || !password) {
          throw createAppError('Email and password are required.', 400, 'MISSING_CREDENTIALS');
        }

        const clientPlatform = getClientPlatform(req, body);
        const result = await db.runTransaction((draft) => {
          const user = draft.users.find(u => u.email === email);
          if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
            throw createAppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
          }
          if (user.role !== 'student') {
            throw createAppError('Please use the separate Admin Portal for administrator sign-in.', 403, 'USE_ADMIN_PORTAL');
          }
          if (user.status !== 'active') {
            throw createAppError('This account is disabled. Contact support.', 403, 'ACCOUNT_DISABLED');
          }
          const sessionId = clientPlatform === 'web' ? `sess_web_${generateId('dev')}` : `sess_${generateId('dev')}`;
          if (clientPlatform === 'web') {
            user.activeWebSessionId = sessionId;
          } else {
            user.activeSessionId = sessionId;
          }
          user.updatedAt = new Date().toISOString();

          addAuditLog(draft, {
            actor: user,
            action: 'STUDENT_LOGIN_PASSWORD',
            entityType: 'user',
            entityId: user.id,
            details: { sessionId, platform: clientPlatform },
            ipAddress
          });

          return {
            user,
            sessionId,
            entitlement: computeStudentEntitlement(draft, user.id)
          };
        });

        const token = signJwt({
          sub: result.user.id,
          role: 'student',
          sessionId: result.sessionId,
          platform: clientPlatform
        }, config.jwtSecret, config.tokenTtlSeconds);

        return sendJson(res, 200, {
          token,
          sessionId: result.sessionId,
          platform: clientPlatform,
          user: sanitizeUser(result.user),
          entitlement: result.entitlement
        });
      }

      if (method === 'POST' && (pathname === '/api/auth/google' || pathname === '/api/auth/firebase')) {
        const body = await readJsonBody(req);
        let identity = null;
        let authSource = 'google';

        if (pathname === '/api/auth/firebase' || ((verifyFirebaseTokenFn || firebaseAdmin.isConfigured()) && !verifyGoogleTokenFn)) {
          const decoded = await verifyIncomingFirebaseToken(body.idToken);
          if (!decoded || !decoded.uid || !decoded.email) {
            throw createAppError('Invalid Firebase authentication token.', 401, 'INVALID_FIREBASE_TOKEN');
          }
          const signInProvider = decoded.firebase && decoded.firebase.sign_in_provider ? decoded.firebase.sign_in_provider : 'google.com';
          if (signInProvider === 'google.com' && decoded.email_verified === false) {
            throw createAppError('Google email address must be verified.', 401, 'EMAIL_NOT_VERIFIED');
          }
          const googleIdentitySub = decoded.firebase && decoded.firebase.identities && Array.isArray(decoded.firebase.identities['google.com'])
            ? decoded.firebase.identities['google.com'][0]
            : null;
          identity = {
            firebaseUid: String(decoded.uid),
            googleUid: googleIdentitySub ? String(googleIdentitySub) : (signInProvider === 'google.com' ? String(decoded.uid) : null),
            email: normalizeEmail(decoded.email),
            emailVerified: Boolean(decoded.email_verified),
            name: String(body.name || decoded.name || decoded.email.split('@')[0]).trim(),
            photoURL: decoded.picture ? String(decoded.picture) : null,
            provider: signInProvider
          };
          authSource = 'firebase';
        } else {
          const googleProfile = await verifyGoogleIdToken(body.idToken, {
            expectedClientId: config.googleClientId,
            verifyGoogleTokenFn
          });
          identity = {
            firebaseUid: null,
            googleUid: googleProfile.googleUid,
            email: googleProfile.email,
            emailVerified: true,
            name: googleProfile.name,
            photoURL: googleProfile.picture || null,
            provider: 'google.com'
          };
        }

        const clientPlatform = getClientPlatform(req, body);
        const result = await db.runTransaction((draft) => {
          const nowIso = new Date().toISOString();
          const sessionId = clientPlatform === 'web' ? `sess_web_${generateId('dev')}` : `sess_${generateId('dev')}`;

          let user = identity.firebaseUid
            ? draft.users.find(u => u.id === identity.firebaseUid || u.firebaseUid === identity.firebaseUid)
            : null;
          if (!user && identity.googleUid) {
            user = draft.users.find(u => u.googleUid === identity.googleUid);
          }
          if (!user) {
            user = draft.users.find(u => u.email === identity.email);
          }

          if (user && user.role !== 'student') {
            throw createAppError('Administrator accounts cannot authenticate via student login.', 403, 'USE_ADMIN_PORTAL');
          }

          if (user) {
            if (user.status !== 'active') {
              throw createAppError('This account is disabled.', 403, 'ACCOUNT_DISABLED');
            }
            if (identity.firebaseUid) user.firebaseUid = identity.firebaseUid;
            if (identity.googleUid) user.googleUid = identity.googleUid;
            user.emailVerified = Boolean(user.emailVerified || identity.emailVerified);
            if (!user.authProviders.includes('google') && (identity.provider === 'google.com' || authSource === 'google')) {
              user.authProviders.push('google');
            }
            if (!user.authProviders.includes('firebase') && authSource === 'firebase') {
              user.authProviders.push('firebase');
            }
            if (!user.name && identity.name) user.name = identity.name;
            if (identity.photoURL && !user.photoURL) user.photoURL = identity.photoURL;
            if (body.phone && !user.phone) user.phone = String(body.phone).trim().slice(0, 20);
            if (body.regNumber && !user.regNumber) user.regNumber = String(body.regNumber).trim().slice(0, 40);
            if (body.institute && !user.institute) user.institute = String(body.institute).trim().slice(0, 100);
            if (clientPlatform === 'web') {
              user.activeWebSessionId = sessionId;
            } else {
              user.activeSessionId = sessionId;
            }
            user.updatedAt = nowIso;
          } else {
            const newId = identity.firebaseUid || generateId('stu');
            user = {
              id: newId,
              uid: newId,
              firebaseUid: identity.firebaseUid,
              role: 'student',
              name: identity.name,
              email: identity.email,
              emailVerified: Boolean(identity.emailVerified),
              googleUid: identity.googleUid,
              photoURL: identity.photoURL,
              passwordHash: null,
              authProviders: authSource === 'firebase' ? ['firebase', identity.provider === 'google.com' ? 'google' : 'password'] : ['google'],
              phone: String(body.phone || '').trim().slice(0, 20),
              regNumber: String(body.regNumber || '').trim().slice(0, 40),
              institute: String(body.institute || '').trim().slice(0, 100),
              activeSessionId: clientPlatform === 'web' ? null : sessionId,
              activeWebSessionId: clientPlatform === 'web' ? sessionId : null,
              status: 'active',
              createdAt: nowIso,
              updatedAt: nowIso
            };
            draft.users.push(user);
          }

          addAuditLog(draft, {
            actor: user,
            action: authSource === 'firebase' ? 'STUDENT_LOGIN_FIREBASE' : 'STUDENT_LOGIN_GOOGLE',
            entityType: 'user',
            entityId: user.id,
            details: { provider: identity.provider, sessionId },
            ipAddress
          });

          return {
            user,
            sessionId,
            entitlement: computeStudentEntitlement(draft, user.id)
          };
        });

        // Ensure Firebase custom claim marks student explicitly without overwriting admin claims
        if (identity.firebaseUid && firebaseAdmin.isConfigured()) {
          firebaseAdmin.setUserClaims(identity.firebaseUid, { role: 'student', admin: false }).catch(() => {});
        }

        const token = signJwt({
          sub: result.user.id,
          role: 'student',
          sessionId: result.sessionId,
          platform: clientPlatform
        }, config.jwtSecret, config.tokenTtlSeconds);

        return sendJson(res, 200, {
          token,
          sessionId: result.sessionId,
          platform: clientPlatform,
          authMode: authSource,
          user: sanitizeUser(result.user),
          entitlement: result.entitlement
        });
      }

      if (method === 'POST' && pathname === '/api/auth/web-handoff') {
        const student = await requireStudent(req);
        const handoff = signJwt({
          sub: student.id,
          role: 'student',
          purpose: 'web_handoff',
          jti: generateId('hoff')
        }, config.jwtSecret, 300);
        return sendJson(res, 200, { handoff, expiresIn: 300 });
      }

      if (method === 'POST' && pathname === '/api/auth/web-handoff/exchange') {
        const body = await readJsonBody(req);
        const rawHandoff = String(body.handoff || '').trim();
        const claims = verifyJwt(rawHandoff, config.jwtSecret);
        if (!claims || claims.purpose !== 'web_handoff' || !claims.sub || !claims.jti || usedHandoffJtis.has(claims.jti)) {
          throw createAppError('Invalid or expired website handoff link. Please sign in with Google.', 401, 'INVALID_HANDOFF');
        }
        usedHandoffJtis.add(claims.jti);
        if (usedHandoffJtis.size > 5000) {
          const first = usedHandoffJtis.values().next().value;
          usedHandoffJtis.delete(first);
        }
        const webSessionId = `sess_web_${generateId('dev')}`;
        const result = await db.runTransaction((draft) => {
          const user = draft.users.find(u => u.id === claims.sub);
          if (!user || user.status !== 'active' || user.role !== 'student') {
            throw createAppError('Account not found or inactive.', 401, 'ACCOUNT_INACTIVE');
          }
          user.activeWebSessionId = webSessionId;
          user.updatedAt = new Date().toISOString();
          return {
            user,
            entitlement: computeStudentEntitlement(draft, user.id)
          };
        });
        const token = signJwt({
          sub: result.user.id,
          role: 'student',
          sessionId: webSessionId,
          platform: 'web'
        }, config.jwtSecret, config.tokenTtlSeconds);
        return sendJson(res, 200, {
          token,
          sessionId: webSessionId,
          platform: 'web',
          user: sanitizeUser(result.user),
          entitlement: result.entitlement
        });
      }

      if (method === 'POST' && pathname === '/api/auth/forgot-password') {
        const body = await readJsonBody(req);
        const email = normalizeEmail(body.email);
        if (!isValidEmail(email)) {
          throw createAppError('Valid email address is required.', 400, 'INVALID_EMAIL');
        }

        const resetInfo = await db.runTransaction((draft) => {
          const user = draft.users.find(u => u.email === email && u.role === 'student');
          if (!user) return null;
          const rawToken = generateId('rst') + generateId('tok');
          const now = Date.now();
          draft.passwordResets.push({
            id: generateId('pr'),
            userId: user.id,
            email: user.email,
            tokenHash: hashToken(rawToken),
            expiresAt: new Date(now + 15 * 60 * 1000).toISOString(),
            usedAt: null,
            createdAt: new Date(now).toISOString()
          });
          addAuditLog(draft, {
            actor: user,
            action: 'STUDENT_PASSWORD_RESET_REQUESTED',
            entityType: 'user',
            entityId: user.id,
            ipAddress
          });
          return { rawToken, email: user.email, userId: user.id };
        });

        if (resetInfo && typeof onPasswordResetToken === 'function') {
          onPasswordResetToken(resetInfo);
        }
        let emailResult = { sent: false };
        if (resetInfo) {
          emailResult = await sendPasswordResetEmail({
            config,
            to: resetInfo.email,
            resetToken: resetInfo.rawToken
          }).catch(err => {
            logSafe('warn', 'password_reset_email_failed', { error: err.message });
            return { sent: false };
          });
        }

        const responsePayload = {
          ok: true,
          emailSent: Boolean(emailResult && emailResult.sent),
          message: 'If an account matches that email, password reset instructions have been sent.'
        };
        if (exposeResetTokenForTest && resetInfo) {
          responsePayload.resetToken = resetInfo.rawToken;
        }
        return sendJson(res, 200, responsePayload);
      }

      if (method === 'POST' && pathname === '/api/auth/reset-password') {
        const body = await readJsonBody(req);
        const token = String(body.token || '').trim();
        const newPassword = String(body.newPassword || '');
        const weakResetErr = validateStrongPassword(newPassword);
        if (!token || weakResetErr) {
          throw createAppError(weakResetErr || 'Valid reset token and new password are required.', 400, 'INVALID_RESET_PAYLOAD');
        }

        await db.runTransaction((draft) => {
          const tokenHash = hashToken(token);
          const resetRow = draft.passwordResets.find(r => r.tokenHash === tokenHash && !r.usedAt);
          if (!resetRow || new Date(resetRow.expiresAt).getTime() < Date.now()) {
            throw createAppError('Reset token is invalid or has expired.', 400, 'RESET_TOKEN_INVALID');
          }
          const user = draft.users.find(u => u.id === resetRow.userId);
          if (!user) {
            throw createAppError('Associated user account no longer exists.', 404, 'USER_NOT_FOUND');
          }
          user.passwordHash = hashPassword(newPassword);
          if (!user.authProviders.includes('password')) {
            user.authProviders.push('password');
          }
          user.activeSessionId = null; // Force clean re-login across devices
          user.activeWebSessionId = null; // Also revoke active web portal session
          user.updatedAt = new Date().toISOString();
          resetRow.usedAt = new Date().toISOString();

          addAuditLog(draft, {
            actor: user,
            action: 'STUDENT_PASSWORD_RESET_COMPLETED',
            entityType: 'user',
            entityId: user.id,
            ipAddress
          });
        });

        return sendJson(res, 200, { ok: true, message: 'Password updated successfully. Please sign in.' });
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        try {
          const { user, claims } = await authenticate(req, { preferredCookie: 'tt_student_token', checkSingleDevice: false });
          const rawClaimPlatform = claims && claims.platform ? String(claims.platform).toLowerCase() : '';
          const headerPlatform = String(req.headers['x-tt-platform'] || '').trim().toLowerCase();
          const platform = rawClaimPlatform || (headerPlatform === 'web' ? 'web' : 'app');
          await db.runTransaction((draft) => {
            const target = draft.users.find(u => u.id === user.id);
            if (!target) return;
            if (platform === 'web') {
              if (!claims || !claims.sessionId || target.activeWebSessionId === claims.sessionId) {
                target.activeWebSessionId = null;
              }
            } else {
              if (!claims || !claims.sessionId || target.activeSessionId === claims.sessionId) {
                target.activeSessionId = null;
              }
            }
            target.updatedAt = new Date().toISOString();
          });
        } catch {
          // Idempotent logout
        }
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'GET' && pathname === '/api/auth/me') {
        const { user } = await authenticate(req, { preferredCookie: 'tt_student_token', checkSingleDevice: true });
        const state = db.read();
        return sendJson(res, 200, {
          user: sanitizeUser(user),
          entitlement: computeStudentEntitlement(state, user.id)
        });
      }

      // ---------------------------------------------------------------------
      // STUDENT PROFILE, QUOTES, CHECKOUT, PAYMENTS, DASHBOARD
      // ---------------------------------------------------------------------
      if (method === 'PUT' && pathname === '/api/student/profile') {
        const student = await requireStudent(req);
        const body = await readJsonBody(req);
        const updated = await db.runTransaction((draft) => {
          const user = draft.users.find(u => u.id === student.id);
          if (body.name !== undefined && String(body.name).trim()) {
            user.name = String(body.name).trim().slice(0, 60);
          }
          if (body.phone !== undefined) user.phone = String(body.phone).trim().slice(0, 20);
          if (body.city !== undefined) {
            const c = String(body.city).trim();
            if (c.length > 60) throw createAppError('City must be 60 characters or fewer.', 400, 'INVALID_CITY');
            user.city = c;
          }
          if (body.regNumber !== undefined) user.regNumber = String(body.regNumber).trim().slice(0, 40);
          if (body.institute !== undefined) user.institute = String(body.institute).trim().slice(0, 100);
          user.updatedAt = new Date().toISOString();
          return sanitizeUser(user);
        });
        return sendJson(res, 200, { user: updated });
      }

      if (method === 'DELETE' && pathname === '/api/student/account') {
        const student = await requireStudent(req);
        if (typeof firebaseAdmin.deleteAuthUser === 'function' && student.firebaseUid) {
          try {
            await firebaseAdmin.deleteAuthUser(student.firebaseUid);
          } catch (err) {
            logSafe('warn', 'firebase_auth_delete_failed', { userId: student.id, error: err.message });
          }
        }
        await db.runTransaction((draft) => {
          const scrubPiiFields = (rec) => {
            if (!rec || rec.userId !== student.id) return;
            if ('userName' in rec) rec.userName = 'Deleted Student';
            if ('userEmail' in rec) rec.userEmail = '';
            if ('email' in rec) rec.email = '';
            if ('userPhone' in rec) rec.userPhone = '';
            if ('studentName' in rec) rec.studentName = 'Deleted Student';
            if ('studentEmail' in rec) rec.studentEmail = '';
            if ('studentPhone' in rec) rec.studentPhone = '';
            if ('studentRegNumber' in rec) rec.studentRegNumber = '';
            rec.anonymized = true;
          };

          draft.users = draft.users.filter(u => u.id !== student.id);
          draft.notifications = draft.notifications.filter(n => n.userId !== student.id);
          if (Array.isArray(draft.passwordResets)) {
            draft.passwordResets = draft.passwordResets.filter(r => r.userId !== student.id && r.email !== student.email);
          }
          (draft.purchases || []).forEach(scrubPiiFields);
          (draft.enrollments || []).forEach(scrubPiiFields);
          (draft.examSchedules || []).forEach(scrubPiiFields);
          (draft.examAttempts || []).forEach(scrubPiiFields);
          (draft.couponRedemptions || []).forEach(scrubPiiFields);
          if (Array.isArray(draft.auditLogs)) {
            for (const log of draft.auditLogs) {
              if (log.actorId === student.id) {
                log.actorEmail = '[deleted]';
              }
            }
          }
          addAuditLog(draft, {
            actor: { id: 'deleted', role: 'student', email: '[deleted]' },
            action: 'STUDENT_ACCOUNT_DELETED',
            entityType: 'user',
            entityId: student.id,
            ipAddress
          });
        });
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'POST' && pathname === '/api/checkout/quote') {
        const maybeStudent = await optionalStudentAuth(req);
        const body = await readJsonBody(req);
        const state = db.read();
        const quote = evaluateCouponQuote({
          db: state,
          userId: maybeStudent ? maybeStudent.id : null,
          courseId: body.courseId,
          couponCode: body.couponCode
        });
        return sendJson(res, 200, {
          course: quote.course,
          couponApplied: quote.couponApplied,
          couponCode: quote.couponCode,
          couponDescription: quote.coupon ? quote.coupon.description : null,
          originalPrice: quote.originalPrice,
          discountAmount: quote.discountAmount,
          finalPrice: quote.finalPrice,
          isFreeEnrollment: quote.isFreeEnrollment,
          breakdownLabel: quote.breakdownLabel
        });
      }

      if (method === 'POST' && pathname === '/api/checkout/complete') {
        const student = await requireStudent(req);
        const body = await readJsonBody(req);
        const idempotencyKey = req.headers['x-idempotency-key'] || body.idempotencyKey || '';
        const result = await createCheckoutOrEnroll({
          db,
          user: student,
          courseId: body.courseId,
          couponCode: body.couponCode || '',
          attemptType: body.attemptType || 'initial',
          paymentMethod: body.paymentMethod || 'razorpay',
          idempotencyKey: String(idempotencyKey),
          ipAddress,
          config
        });
        return sendJson(res, result.idempotentReplay ? 200 : 201, result);
      }

      if (method === 'POST' && pathname === '/api/payments/verify') {
        const student = await requireStudent(req);
        const body = await readJsonBody(req);
        const result = await verifyStudentPayment({
          db,
          user: student,
          purchaseId: body.purchaseId,
          orderId: body.orderId,
          paymentId: body.paymentId,
          signature: body.signature,
          ipAddress,
          config
        });
        await dispatchPaymentConfirmationEmailIfNeeded({ purchaseId: body.purchaseId, user: student });
        return sendJson(res, 200, result);
      }

      if (method === 'GET' && pathname === '/api/exams/upcoming') {
        const state = db.read();
        const nowStr = new Date().toISOString().slice(0, 10);
        const upcoming = (state.exams || [])
          .filter(ex => !ex.archived && ex.status !== 'archived' && String(ex.date || '') >= nowStr)
          .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
        return sendJson(res, 200, {
          nextExam: upcoming[0] || null,
          exams: upcoming
        });
      }

      if (method === 'POST' && pathname === '/api/payments/phonepe/initiate') {
        if (process.env.ALLOW_ANDROID_CHECKOUT !== 'true' && (String(req.headers['x-tt-platform'] || '').toLowerCase() === 'android' || String(req.headers.origin || '').toLowerCase().startsWith('capacitor://'))) {
          throw createAppError('Course purchases are only available on the official website.', 403, 'CONSUMPTION_ONLY_PLATFORM');
        }
        const student = await requireStudent(req);
        const body = await readJsonBody(req);

        const isDevLike = config.nodeEnv !== 'production';
        const isLoopbackHost = (h) => h === 'localhost' || h === '127.0.0.1';
        const allowedPaymentOrigins = new Set(['https://typing-thalaiva-backend.onrender.com']);
        if (config.appPublicUrl) {
          try { allowedPaymentOrigins.add(new URL(config.appPublicUrl).origin); } catch (_) {}
        }
        for (const o of (Array.isArray(config.allowedOrigins) ? config.allowedOrigins : [])) {
          if (!o || o === '*' || o.includes('*')) continue;
          try {
            const parsedO = new URL(o);
            if (parsedO.protocol === 'https:' || (isDevLike && parsedO.protocol === 'http:' && isLoopbackHost(parsedO.hostname))) {
              allowedPaymentOrigins.add(parsedO.origin);
            }
          } catch (_) {}
        }
        const validatePaymentUrl = (rawUrl, { isCallback = false } = {}) => {
          if (rawUrl === undefined || rawUrl === null || String(rawUrl).trim() === '') return undefined;
          let parsed;
          try {
            parsed = new URL(String(rawUrl).trim());
          } catch (_) {
            throw createAppError(
              isCallback ? 'Invalid callback URL.' : 'Invalid redirect URL.',
              400,
              isCallback ? 'INVALID_CALLBACK_URL' : 'INVALID_REDIRECT_URL'
            );
          }
          if (parsed.username || parsed.password) {
            throw createAppError(
              isCallback ? 'Invalid callback URL.' : 'Invalid redirect URL.',
              400,
              isCallback ? 'INVALID_CALLBACK_URL' : 'INVALID_REDIRECT_URL'
            );
          }
          const isHttps = parsed.protocol === 'https:';
          const isDevLoopbackHttp = isDevLike && parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname);
          if (!isHttps && !isDevLoopbackHttp) {
            throw createAppError(
              isCallback ? 'Callback URL must use HTTPS.' : 'Redirect URL must use HTTPS.',
              400,
              isCallback ? 'INVALID_CALLBACK_URL' : 'INVALID_REDIRECT_URL'
            );
          }
          const isTestExampleRedirect = !isCallback && isDevLike && parsed.origin === 'https://typing-thalaiva.example';
          const isAllowedOrigin = allowedPaymentOrigins.has(parsed.origin)
            || (isDevLike && isLoopbackHost(parsed.hostname))
            || isTestExampleRedirect;
          if (!isAllowedOrigin) {
            throw createAppError(
              isCallback ? 'Untrusted callback URL origin.' : 'Untrusted redirect URL origin.',
              400,
              isCallback ? 'INVALID_CALLBACK_URL' : 'INVALID_REDIRECT_URL'
            );
          }
          if (isCallback && parsed.pathname !== '/api/payments/phonepe/webhook') {
            throw createAppError('Callback URL must point to the webhook endpoint.', 400, 'INVALID_CALLBACK_URL');
          }
          return parsed.toString();
        };
        const safeRedirectUrl = validatePaymentUrl(body.redirectUrl, { isCallback: false });
        const safeCallbackUrl = validatePaymentUrl(body.callbackUrl, { isCallback: true })
          || `${String(config.appPublicUrl || 'https://typing-thalaiva-backend.onrender.com').replace(/\/+$/, '')}/api/payments/phonepe/webhook`;

        const idempotencyKey = body.idempotencyKey || req.headers['x-idempotency-key'] || generateId('pp_idem');
        const checkout = await createCheckoutOrEnroll({
          db,
          user: student,
          courseId: body.courseId,
          couponCode: body.couponCode || '',
          attemptType: body.attemptType || 'initial',
          paymentMethod: 'phonepe',
          idempotencyKey: String(idempotencyKey),
          ipAddress,
          config
        });
        if (checkout.nextStep === 'enrolled_free') {
          return sendJson(res, 201, checkout);
        }
        const merchantOrderId = checkout.purchase.orderId || checkout.purchase.gatewayOrderId || `PP_${checkout.purchase.id}`;
        const initRes = await initiatePhonePePayment({
          config,
          merchantOrderId,
          amountPaise: roundInr(checkout.purchase.finalAmount) * 100,
          studentId: student.id,
          studentPhone: student.phone || '',
          redirectUrl: safeRedirectUrl,
          callbackUrl: safeCallbackUrl,
          fetchImpl: options.phonepeFetch || global.fetch
        });
        const response = {
          ...checkout,
          merchantOrderId,
          phonepe: initRes
        };
        if (initRes.blocked || !initRes.ok || !initRes.redirectUrl) {
          await db.runTransaction((draft) => {
            releaseFailedOrCancelledPurchase(draft, checkout.purchase.id, 'failed');
          });
          return sendJson(res, initRes.blocked ? 503 : 502, {
            ...response,
            error: initRes.error || 'PhonePe did not return a checkout URL.',
            code: initRes.code || 'PHONEPE_INITIATION_FAILED'
          });
        }
        return sendJson(res, 201, response);
      }

      const assertPhonePeAmountAndCurrency = ({ amountPaise, currency, finalAmount, contextLabel }) => {
        const expectedPaise = roundInr(finalAmount) * 100;
        if (amountPaise !== null && amountPaise !== undefined) {
          const parsedAmt = Number(amountPaise);
          if (!Number.isFinite(parsedAmt) || Math.round(parsedAmt) !== expectedPaise) {
            throw createAppError(`Payment amount mismatch detected in ${contextLabel}.`, 400, 'PAYMENT_AMOUNT_MISMATCH');
          }
        }
        if (currency !== null && currency !== undefined && String(currency).trim() !== '' && String(currency).trim().toUpperCase() !== 'INR') {
          throw createAppError(`Invalid payment currency in ${contextLabel}. Expected INR.`, 400, 'PAYMENT_CURRENCY_MISMATCH');
        }
      };

      if (method === 'POST' && pathname === '/api/payments/phonepe/webhook') {
        const body = await readJsonBody(req);
        let merchantOrderId = null;
        let code = '';
        let txnId = null;
        let webhookAmountPaise = null;
        let webhookCurrency = null;

        if (body && body.response) {
          // PhonePe v1 webhook (base64 payload + X-VERIFY)
          const rawB64 = String(body.response || '');
          const xVerify = req.headers['x-verify'] || req.headers['X-VERIFY'] || '';
          if (!verifyPhonePeWebhookSignature(rawB64, xVerify, config.phonepeSaltKey, config.phonepeSaltIndex || '1')) {
            throw createAppError('Invalid PhonePe webhook signature.', 401, 'INVALID_PHONEPE_SIGNATURE');
          }
          const decoded = JSON.parse(Buffer.from(rawB64, 'base64').toString('utf8'));
          merchantOrderId = decoded && decoded.data && decoded.data.merchantTransactionId;
          code = String((decoded && decoded.code) || '').toUpperCase();
          txnId = decoded && decoded.data && decoded.data.transactionId;
          const rawAmt = decoded && decoded.data ? decoded.data.amount : undefined;
          webhookAmountPaise = (rawAmt !== undefined && rawAmt !== null && rawAmt !== '')
            ? (Number.isFinite(Number(rawAmt)) ? Math.round(Number(rawAmt)) : NaN)
            : null;
          webhookCurrency = decoded && decoded.data && decoded.data.currency !== undefined && decoded.data.currency !== null && String(decoded.data.currency).trim() !== ''
            ? String(decoded.data.currency).trim().toUpperCase()
            : null;
        } else if (body && body.payload && body.payload.merchantOrderId) {
          // PhonePe v2 webhook: validate Authorization header if configured, and ALWAYS cross-verify via server-to-server order status API
          const whUser = process.env.PHONEPE_WEBHOOK_USERNAME || '';
          const whPass = process.env.PHONEPE_WEBHOOK_PASSWORD || '';
          if (whUser && whPass) {
            const expectedHash = crypto.createHash('sha256').update(`${whUser}:${whPass}`).digest('hex');
            const authHeader = String(req.headers.authorization || '').trim();
            const suppliedHash = authHeader.startsWith('SHA256 ') ? authHeader.slice(7).trim() : authHeader;
            const a = Buffer.from(suppliedHash);
            const b = Buffer.from(expectedHash);
            if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
              throw createAppError('Invalid PhonePe v2 webhook authorization.', 401, 'INVALID_PHONEPE_SIGNATURE');
            }
          }
          merchantOrderId = String(body.payload.merchantOrderId);
          const v2Status = await checkPhonePeOrderStatus({
            config,
            merchantOrderId,
            fetchImpl: options.phonepeFetch || global.fetch
          });
          if (v2Status.blocked) {
            throw createAppError('PhonePe v2 verification unavailable.', 503, 'PHONEPE_VERIFICATION_UNAVAILABLE');
          }
          code = v2Status.status === 'PAID' ? 'PAYMENT_SUCCESS' : (v2Status.status === 'PENDING' ? 'PAYMENT_PENDING' : 'PAYMENT_ERROR');
          txnId = v2Status.gatewayTxnId;
          webhookAmountPaise = v2Status.amountPaise;
          webhookCurrency = v2Status.currency || null;
        } else if (body && body.event && !String(body.event).startsWith('checkout.')) {
          const whUser = process.env.PHONEPE_WEBHOOK_USERNAME || '';
          const whPass = process.env.PHONEPE_WEBHOOK_PASSWORD || '';
          if (whUser && whPass) {
            const expectedHash = crypto.createHash('sha256').update(`${whUser}:${whPass}`).digest('hex');
            const authHeader = String(req.headers.authorization || '').trim();
            const suppliedHash = authHeader.startsWith('SHA256 ') ? authHeader.slice(7).trim() : authHeader;
            const a = Buffer.from(suppliedHash);
            const b = Buffer.from(expectedHash);
            if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
              throw createAppError('Invalid PhonePe v2 webhook authorization.', 401, 'INVALID_PHONEPE_SIGNATURE');
            }
          }
          return sendJson(res, 200, { ok: true, ignored: true, event: String(body.event) });
        } else {
          throw createAppError('Invalid PhonePe webhook payload.', 400, 'INVALID_PHONEPE_WEBHOOK');
        }

        const state = db.read();
        const purchase = state.purchases.find(p => p.orderId === merchantOrderId || p.gatewayOrderId === merchantOrderId || p.id === merchantOrderId);
        if (!purchase) {
          return sendJson(res, 404, { error: 'Purchase not found for merchantOrderId' });
        }
        if (code === 'PAYMENT_SUCCESS') {
          assertPhonePeAmountAndCurrency({
            amountPaise: webhookAmountPaise,
            currency: webhookCurrency,
            finalAmount: purchase.finalAmount,
            contextLabel: 'PhonePe webhook'
          });
          const user = state.users.find(u => u.id === purchase.userId);
          if (user && purchase.paymentStatus !== 'verified') {
            const ppTxnId = txnId || `PP_TXN_${purchase.id}`;
            const sig = require('./security').computePaymentSignature({
              orderId: purchase.orderId,
              paymentId: ppTxnId,
              amount: purchase.finalAmount,
              secret: config.paymentWebhookSecret
            });
            await verifyStudentPayment({
              db,
              user,
              purchaseId: purchase.id,
              orderId: purchase.orderId,
              paymentId: ppTxnId,
              signature: sig,
              ipAddress,
              config
            });
          }
          if (user) {
            await dispatchPaymentConfirmationEmailIfNeeded({ purchaseId: purchase.id, user });
          }
          return sendJson(res, 200, { ok: true, status: 'PAID' });
        }
        await db.runTransaction((draft) => {
          if (code === 'PAYMENT_PENDING') {
            const p = draft.purchases.find(x => x.id === purchase.id);
            if (p && p.paymentStatus !== 'verified') {
              p.paymentStatus = 'pending';
              p.status = 'pending';
              p.updatedAt = new Date().toISOString();
            }
          } else {
            releaseFailedOrCancelledPurchase(draft, purchase.id, 'failed');
          }
        });
        return sendJson(res, 200, { ok: true, status: code || 'FAILED' });
      }

      const ppStatusMatch = pathname.match(/^\/api\/payments\/phonepe\/status\/([^/]+)$/);
      if (method === 'GET' && ppStatusMatch) {
        const student = await requireStudent(req);
        const merchantOrderId = decodeURIComponent(ppStatusMatch[1]);
        const state = db.read();
        const purchase = state.purchases.find(p => (p.orderId === merchantOrderId || p.gatewayOrderId === merchantOrderId || p.id === merchantOrderId) && p.userId === student.id);
        if (!purchase) throw createAppError('Order not found.', 404, 'ORDER_NOT_FOUND');
        if (purchase.paymentStatus === 'verified') {
          return sendJson(res, 200, { status: 'PAID', purchase });
        }
        const stRes = await checkPhonePeOrderStatus({
          config,
          merchantOrderId: purchase.orderId || purchase.gatewayOrderId || merchantOrderId,
          fetchImpl: options.phonepeFetch || global.fetch
        });
        if (stRes.blocked) {
          return sendJson(res, 503, { status: purchase.paymentStatus, blocked: true, code: stRes.code });
        }
        if (stRes.status === 'PAID') {
          assertPhonePeAmountAndCurrency({
            amountPaise: stRes.amountPaise,
            currency: stRes.currency || null,
            finalAmount: purchase.finalAmount,
            contextLabel: 'PhonePe status check'
          });
          const ppTxnId = stRes.gatewayTxnId || `PP_TXN_${purchase.id}`;
          const sig = require('./security').computePaymentSignature({
            orderId: purchase.orderId,
            paymentId: ppTxnId,
            amount: purchase.finalAmount,
            secret: config.paymentWebhookSecret
          });
          const verified = await verifyStudentPayment({
            db,
            user: student,
            purchaseId: purchase.id,
            orderId: purchase.orderId,
            paymentId: stRes.gatewayTxnId || `PP_TXN_${purchase.id}`,
            signature: sig,
            ipAddress,
            config
          });
          await dispatchPaymentConfirmationEmailIfNeeded({ purchaseId: purchase.id, user: student });
          return sendJson(res, 200, { status: 'PAID', ...verified });
        }
        if (stRes.status === 'FAILED') {
          await db.runTransaction((draft) => {
            releaseFailedOrCancelledPurchase(draft, purchase.id, 'failed');
          });
        }
        return sendJson(res, 200, { status: stRes.status, purchase });
      }

      const ppCancelMatch = pathname.match(/^\/api\/payments\/phonepe\/cancel\/([^/]+)$/);
      if (method === 'POST' && ppCancelMatch) {
        const student = await requireStudent(req);
        const merchantOrderId = decodeURIComponent(ppCancelMatch[1]);
        const state = db.read();
        const purchase = state.purchases.find(p => (p.orderId === merchantOrderId || p.gatewayOrderId === merchantOrderId || p.id === merchantOrderId) && p.userId === student.id);
        if (!purchase) throw createAppError('Order not found.', 404, 'ORDER_NOT_FOUND');
        if (purchase.paymentStatus === 'verified') {
          return sendJson(res, 200, { status: 'PAID', purchase });
        }
        const stRes = await checkPhonePeOrderStatus({
          config,
          merchantOrderId: purchase.orderId || purchase.gatewayOrderId || merchantOrderId,
          fetchImpl: options.phonepeFetch || global.fetch
        }).catch(() => ({ blocked: true }));
        if (!stRes.blocked && stRes.status === 'PAID') {
          assertPhonePeAmountAndCurrency({
            amountPaise: stRes.amountPaise,
            currency: stRes.currency || null,
            finalAmount: purchase.finalAmount,
            contextLabel: 'PhonePe cancel status check'
          });
          const ppTxnId = stRes.gatewayTxnId || `PP_TXN_${purchase.id}`;
          const sig = require('./security').computePaymentSignature({
            orderId: purchase.orderId,
            paymentId: ppTxnId,
            amount: purchase.finalAmount,
            secret: config.paymentWebhookSecret
          });
          const verified = await verifyStudentPayment({
            db,
            user: student,
            purchaseId: purchase.id,
            orderId: purchase.orderId,
            paymentId: ppTxnId,
            signature: sig,
            ipAddress,
            config
          });
          await dispatchPaymentConfirmationEmailIfNeeded({ purchaseId: purchase.id, user: student });
          return sendJson(res, 200, { status: 'PAID', ...verified });
        }
        await db.runTransaction((draft) => {
          releaseFailedOrCancelledPurchase(draft, purchase.id, 'cancelled');
        });
        return sendJson(res, 200, { ok: true, status: 'CANCELLED', couponReleased: Boolean(purchase.couponCode) });
      }

      if (method === 'GET' && pathname === '/api/student/dashboard') {
        const student = await requireStudent(req);
        const state = db.read();
        return sendJson(res, 200, buildStudentDashboard(state, student));
      }

      if (method === 'POST' && pathname === '/api/student/notifications/read') {
        const student = await requireStudent(req);
        await db.runTransaction((draft) => {
          for (const n of draft.notifications) {
            if (n.userId === student.id) n.read = true;
          }
        });
        return sendJson(res, 200, { ok: true });
      }

      if ((method === 'GET' || method === 'POST') && pathname === '/api/student/progress') {
        await requireStudent(req);
        return sendJson(res, 410, {
          error: 'Typing reports and practice history are stored locally on the student device only.',
          code: 'LOCAL_ONLY_REPORTS'
        });
      }

      // ---------------------------------------------------------------------
      // ADMIN PORTAL AUTHENTICATION (/api/admin/auth/*)
      // ---------------------------------------------------------------------
      if (method === 'POST' && pathname === '/api/admin/auth/login') {
        const body = await readJsonBody(req);
        const email = normalizeEmail(body.email);
        const password = String(body.password || '');
        if (!isValidEmail(email) || !password) {
          throw createAppError('Admin email and password are required.', 400, 'MISSING_CREDENTIALS');
        }

        const adminUser = await db.runTransaction((draft) => {
          const user = draft.users.find(u => u.email === email && u.role === 'admin');
          if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
            throw createAppError('Invalid administrator credentials.', 401, 'INVALID_ADMIN_CREDENTIALS');
          }
          if (user.status !== 'active') {
            throw createAppError('Administrator account is disabled.', 403, 'ADMIN_DISABLED');
          }
          addAuditLog(draft, {
            actor: user,
            action: 'ADMIN_LOGIN',
            entityType: 'user',
            entityId: user.id,
            ipAddress
          });
          return user;
        });

        const token = signJwt({
          sub: adminUser.id,
          role: 'admin'
        }, config.jwtSecret, config.tokenTtlSeconds);

        const cookieFlags = `HttpOnly; Path=/; SameSite=Strict; Max-Age=${config.tokenTtlSeconds}${config.nodeEnv === 'production' ? '; Secure' : ''}`;
        return sendJson(
          res,
          200,
          { token, admin: sanitizeUser(adminUser) },
          { 'Set-Cookie': `tt_admin_token=${encodeURIComponent(token)}; ${cookieFlags}` }
        );
      }

      if (method === 'POST' && pathname === '/api/admin/auth/firebase') {
        const body = await readJsonBody(req);
        const decoded = await verifyIncomingFirebaseToken(body.idToken);
        if (!decoded || !decoded.uid || !decoded.email || decoded.email_verified === false) {
          throw createAppError('Verified Google/Firebase credentials required.', 401, 'INVALID_FIREBASE_TOKEN');
        }
        const email = normalizeEmail(decoded.email);

        const adminUser = await db.runTransaction((draft) => {
          const existingAdmin = draft.users.find(u => (u.email === email || u.id === decoded.uid) && u.role === 'admin');
          const hasAdminClaim = decoded.admin === true && decoded.role === 'admin';
          const isAllowlisted = config.adminAllowedEmails.includes(email);

          if (!existingAdmin && !hasAdminClaim && !isAllowlisted) {
            throw createAppError('This Google account is not authorized as an institute administrator.', 403, 'ADMIN_UNAUTHORIZED');
          }

          const nowIso = new Date().toISOString();
          let target = existingAdmin;
          if (!target) {
            // Ensure an existing student email cannot silently double-bind without explicit allowlist/claim
            const nonAdmin = draft.users.find(u => u.email === email && u.role !== 'admin');
            if (nonAdmin && !hasAdminClaim) {
              throw createAppError('Student accounts cannot access the Admin Portal.', 403, 'ADMIN_UNAUTHORIZED');
            }
            target = {
              id: String(decoded.uid),
              role: 'admin',
              name: String(decoded.name || email.split('@')[0]).trim(),
              email,
              emailVerified: true,
              googleUid: String(decoded.uid),
              passwordHash: null,
              authProviders: ['firebase', 'google'],
              phone: '',
              regNumber: '',
              institute: 'Sri Kalaimagal Typewriting Institute',
              activeSessionId: null,
              status: 'active',
              createdAt: nowIso,
              updatedAt: nowIso
            };
            draft.users.push(target);
          } else {
            if (target.status !== 'active') {
              throw createAppError('Administrator account is disabled.', 403, 'ADMIN_DISABLED');
            }
            target.firebaseUid = String(decoded.uid);
            target.updatedAt = nowIso;
          }

          addAuditLog(draft, {
            actor: target,
            action: 'ADMIN_LOGIN_FIREBASE',
            entityType: 'user',
            entityId: target.id,
            ipAddress
          });
          return target;
        });

        if (firebaseAdmin.isConfigured()) {
          firebaseAdmin.setUserClaims(String(decoded.uid), { admin: true, role: 'admin' }).catch(() => {});
        }

        const token = signJwt({
          sub: adminUser.id,
          role: 'admin'
        }, config.jwtSecret, config.tokenTtlSeconds);

        const cookieFlags = `HttpOnly; Path=/; SameSite=Strict; Max-Age=${config.tokenTtlSeconds}${config.nodeEnv === 'production' ? '; Secure' : ''}`;
        return sendJson(
          res,
          200,
          { token, admin: sanitizeUser(adminUser) },
          { 'Set-Cookie': `tt_admin_token=${encodeURIComponent(token)}; ${cookieFlags}` }
        );
      }

      if (method === 'POST' && pathname === '/api/admin/auth/logout') {
        return sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': 'tt_admin_token=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0' }
        );
      }

      if (method === 'GET' && pathname === '/api/admin/auth/me') {
        const admin = await requireAdmin(req);
        return sendJson(res, 200, { admin: sanitizeUser(admin) });
      }

      // ---------------------------------------------------------------------
      // ADMIN PORTAL PROTECTED APIs (/api/admin/* — STRICT RBAC: ADMIN ONLY)
      // ---------------------------------------------------------------------
      if (pathname.startsWith('/api/admin/')) {
        const admin = await requireAdmin(req);

        // OVERVIEW
        if (method === 'GET' && pathname === '/api/admin/overview') {
          const state = db.read();
          const students = state.users.filter(u => u.role === 'student');
          const totalRevenueInr = state.purchases
            .filter(p => p.paymentStatus === 'verified')
            .reduce((sum, p) => sum + roundInr(p.finalAmount), 0);
          const totalDiscountInr = state.purchases
            .filter(p => p.paymentStatus === 'verified' || p.paymentStatus === 'free_enrollment')
            .reduce((sum, p) => sum + roundInr(p.discountAmount), 0);
          const nowMs = Date.now();
          const istToday = new Date(nowMs + 19800000).toISOString().slice(0, 10);
          const weekAgoMs = nowMs - 7 * 86400000;
          const monthAgoMs = nowMs - 30 * 86400000;
          const verifiedPurchases = state.purchases.filter(p => p.paymentStatus === 'verified');
          const todayRevenueInr = verifiedPurchases
            .filter(p => new Date(new Date(p.createdAt || 0).getTime() + 19800000).toISOString().slice(0, 10) === istToday)
            .reduce((s, p) => s + roundInr(p.finalAmount), 0);
          const expiredEnrollments = state.enrollments.filter(e => e.expiresAt && new Date(e.expiresAt).getTime() < nowMs).length;
          const expiringSoonEnrollments = state.enrollments.filter(e => {
            if (!e.expiresAt) return false;
            const t = new Date(e.expiresAt).getTime();
            return t >= nowMs && t <= nowMs + 7 * 86400000;
          }).length;

          return sendJson(res, 200, {
            metrics: {
              totalStudents: students.length,
              joinedToday: students.filter(s => s.createdAt && new Date(new Date(s.createdAt).getTime() + 19800000).toISOString().slice(0, 10) === istToday).length,
              joinedThisWeek: students.filter(s => s.createdAt && new Date(s.createdAt).getTime() >= weekAgoMs).length,
              joinedThisMonth: students.filter(s => s.createdAt && new Date(s.createdAt).getTime() >= monthAgoMs).length,
              totalCourses: state.courses.length,
              activeCourses: state.courses.filter(c => c.active).length,
              totalEnrollments: state.enrollments.length,
              activeEnrollments: state.enrollments.filter(e =>
                ['free_enrollment', 'payment_verified', 'active', 'exam_date_pending', 'scheduled'].includes(e.status)
              ).length,
              expiredEnrollments,
              expiringSoonEnrollments,
              awaitingExamDate: state.enrollments.filter(e => e.status === 'exam_date_pending').length,
              scheduledExams: state.enrollments.filter(e => e.status === 'scheduled').length,
              completedExams: state.enrollments.filter(e => e.status === 'completed' || e.status === 'rebooking_eligible').length,
              pendingPayments: state.purchases.filter(p => p.paymentStatus === 'pending').length,
              failedPayments: state.purchases.filter(p => p.paymentStatus === 'failed').length,
              cancelledPayments: state.purchases.filter(p => p.paymentStatus === 'cancelled').length,
              verifiedPaymentsCount: verifiedPurchases.length,
              avgPaymentInr: verifiedPurchases.length ? Math.round(totalRevenueInr / verifiedPurchases.length) : 0,
              todayRevenueInr,
              freeCouponEnrollments: state.purchases.filter(p => p.paymentStatus === 'free_enrollment').length,
              totalCoupons: state.coupons.length,
              activeCoupons: state.coupons.filter(c => c.active).length,
              couponRedemptionsCount: state.couponRedemptions.filter(r => r.status !== 'released').length,
              upcomingCentralExams: (state.exams || []).filter(ex => !ex.archived && String(ex.date || '') >= istToday).length,
              totalRevenueInr,
              totalDiscountInr
            },
            recentPurchases: state.purchases.slice(0, 8),
            recentAuditLogs: state.auditLogs.slice(0, 12)
          });
        }

        // STUDENTS
        if (method === 'GET' && pathname === '/api/admin/students') {
          const state = db.read();
          const q = (parsedUrl.searchParams.get('q') || '').trim().toLowerCase();
          const courseFilter = parsedUrl.searchParams.get('courseId') || '';
          const statusFilter = parsedUrl.searchParams.get('status') || '';

          let students = state.users
            .filter(u => u.role === 'student')
            .map(u => {
              const enrollments = state.enrollments
                .filter(e => e.userId === u.id)
                .map(e => enrichEnrollment(e, state.purchases.find(p => p.id === e.purchaseId) || null));
              const purchases = state.purchases.filter(p => p.userId === u.id);
              const couponsUsed = state.couponRedemptions
                .filter(r => r.userId === u.id && r.status !== 'released')
                .map(r => r.couponCode);
              return {
                ...sanitizeUser(u),
                enrollments,
                purchases,
                couponsUsed
              };
            });

          if (q) {
            students = students.filter(s =>
              s.name.toLowerCase().includes(q) ||
              s.email.toLowerCase().includes(q) ||
              (s.phone || '').toLowerCase().includes(q) ||
              (s.city || '').toLowerCase().includes(q) ||
              (s.regNumber || '').toLowerCase().includes(q)
            );
          }
          if (courseFilter) {
            students = students.filter(s => s.enrollments.some(e => e.courseId === courseFilter));
          }
          if (statusFilter) {
            students = students.filter(s => s.enrollments.some(e => e.status === statusFilter));
          }

          const paged = paginateList(students, parsedUrl.searchParams, 50);
          return sendJson(res, 200, { students: paged.items, pagination: paged.pagination });
        }

        // TYPING APP: BULK SET EXPIRY DATE (strictly Typing App users & enrollments; never touches coa_students)
        if (method === 'POST' && pathname === '/api/admin/students/bulk-expiry') {
          const body = await readJsonBody(req);
          const rawIds = Array.isArray(body.studentIds) ? body.studentIds : [];
          const studentIds = [...new Set(rawIds.map(id => String(id || '').trim()).filter(Boolean))].slice(0, 500);
          if (!studentIds.length) {
            throw createAppError('studentIds must be a non-empty array.', 400, 'INVALID_STUDENT_IDS');
          }
          const clearFlag = Boolean(body.clear) || body.expiryDate === null || body.expiresAt === null;
          const rawExpiry = String(body.expiryDate ?? body.expiresAt ?? '').trim();
          let parsedIso = null;
          if (!clearFlag) {
            if (!rawExpiry) {
              throw createAppError('expiryDate is required (YYYY-MM-DD or ISO date).', 400, 'MISSING_EXPIRY');
            }
            const dt = /^\d{4}-\d{2}-\d{2}$/.test(rawExpiry)
              ? new Date(`${rawExpiry}T23:59:59+05:30`)
              : new Date(rawExpiry);
            if (Number.isNaN(dt.getTime())) {
              throw createAppError('Invalid expiryDate format. Use YYYY-MM-DD or ISO date.', 400, 'INVALID_EXPIRY_DATE');
            }
            parsedIso = dt.toISOString();
          }

          const result = await db.runTransaction((draft) => {
            const idSet = new Set(studentIds);
            const updatedIds = [];
            let updatedEnrollments = 0;
            const nowIso = new Date().toISOString();
            for (const u of draft.users) {
              if (u.role !== 'student' || !idSet.has(u.id)) continue;
              u.expiresAt = parsedIso;
              u.accessExpiresAt = parsedIso;
              u.updatedAt = nowIso;
              updatedIds.push(u.id);
            }
            const updatedSet = new Set(updatedIds);
            for (const enr of draft.enrollments || []) {
              if (updatedSet.has(enr.userId)) {
                enr.expiresAt = parsedIso;
                enr.updatedAt = nowIso;
                updatedEnrollments += 1;
              }
            }
            addAuditLog(draft, {
              actor: admin,
              action: 'ADMIN_STUDENTS_BULK_EXPIRY_UPDATED',
              entityType: 'student',
              entityId: updatedIds.length === 1 ? updatedIds[0] : 'bulk',
              details: { count: updatedIds.length, studentIds: updatedIds, updatedEnrollments, expiresAt: parsedIso },
              ipAddress
            });
            return { updatedCount: updatedIds.length, updatedIds, updatedEnrollments };
          });
          return sendJson(res, 200, { ok: true, ...result, expiresAt: parsedIso, accessExpiresAt: parsedIso });
        }

        // TYPING APP: BULK DELETE STUDENTS (strictly Typing App users; never touches admins or coa_students)
        if (method === 'POST' && pathname === '/api/admin/students/bulk-delete') {
          const body = await readJsonBody(req);
          const rawIds = Array.isArray(body.studentIds) ? body.studentIds : [];
          const studentIds = [...new Set(rawIds.map(id => String(id || '').trim()).filter(Boolean))].slice(0, 500);
          if (!studentIds.length) {
            throw createAppError('studentIds must be a non-empty array.', 400, 'INVALID_STUDENT_IDS');
          }
          const result = await db.runTransaction((draft) => {
            const idSet = new Set(studentIds);
            const victims = draft.users.filter(u => u.role === 'student' && idSet.has(u.id));
            if (!victims.length) return { deletedCount: 0, deletedIds: [] };
            const victimIds = new Set(victims.map(v => v.id));
            const victimEmails = new Set(victims.map(v => v.email).filter(Boolean));
            const scrubPiiFields = (rec) => {
              if (!rec || !victimIds.has(rec.userId)) return;
              if ('userName' in rec) rec.userName = 'Deleted Student';
              if ('userEmail' in rec) rec.userEmail = '';
              if ('email' in rec) rec.email = '';
              if ('userPhone' in rec) rec.userPhone = '';
              if ('studentName' in rec) rec.studentName = 'Deleted Student';
              if ('studentEmail' in rec) rec.studentEmail = '';
              if ('studentPhone' in rec) rec.studentPhone = '';
              if ('studentRegNumber' in rec) rec.studentRegNumber = '';
              rec.anonymized = true;
            };
            draft.users = draft.users.filter(u => !victimIds.has(u.id));
            if (Array.isArray(draft.notifications)) {
              draft.notifications = draft.notifications.filter(n => !victimIds.has(n.userId));
            }
            if (Array.isArray(draft.passwordResets)) {
              draft.passwordResets = draft.passwordResets.filter(r => !victimIds.has(r.userId) && !victimEmails.has(r.email));
            }
            (draft.purchases || []).forEach(scrubPiiFields);
            (draft.enrollments || []).forEach(scrubPiiFields);
            (draft.examSchedules || []).forEach(scrubPiiFields);
            (draft.examAttempts || []).forEach(scrubPiiFields);
            (draft.couponRedemptions || []).forEach(scrubPiiFields);
            if (Array.isArray(draft.auditLogs)) {
              for (const log of draft.auditLogs) {
                if (victimIds.has(log.actorId)) log.actorEmail = '[deleted]';
              }
            }
            const deletedIds = [...victimIds];
            addAuditLog(draft, {
              actor: admin,
              action: 'ADMIN_STUDENTS_BULK_DELETED',
              entityType: 'student',
              entityId: deletedIds.length === 1 ? deletedIds[0] : 'bulk',
              details: { deletedCount: deletedIds.length, deletedIds },
              ipAddress
            });
            return { deletedCount: deletedIds.length, deletedIds };
          });
          return sendJson(res, 200, { ok: true, ...result });
        }

        // TYPING APP: SINGLE DELETE STUDENT (strictly Typing App user; never touches admins or coa_students)
        const delStudentMatch = pathname.match(/^\/api\/admin\/students\/([^/]+)$/);
        if (method === 'DELETE' && delStudentMatch) {
          const targetId = decodeURIComponent(delStudentMatch[1]).trim();
          if (!targetId) throw createAppError('Student ID is required.', 400, 'INVALID_STUDENT_ID');
          const result = await db.runTransaction((draft) => {
            const victim = draft.users.find(u => u.id === targetId && u.role === 'student');
            if (!victim) return null;
            const scrubPiiFields = (rec) => {
              if (!rec || rec.userId !== victim.id) return;
              if ('userName' in rec) rec.userName = 'Deleted Student';
              if ('userEmail' in rec) rec.userEmail = '';
              if ('email' in rec) rec.email = '';
              if ('userPhone' in rec) rec.userPhone = '';
              if ('studentName' in rec) rec.studentName = 'Deleted Student';
              if ('studentEmail' in rec) rec.studentEmail = '';
              if ('studentPhone' in rec) rec.studentPhone = '';
              if ('studentRegNumber' in rec) rec.studentRegNumber = '';
              rec.anonymized = true;
            };
            draft.users = draft.users.filter(u => u.id !== victim.id);
            if (Array.isArray(draft.notifications)) {
              draft.notifications = draft.notifications.filter(n => n.userId !== victim.id);
            }
            if (Array.isArray(draft.passwordResets)) {
              draft.passwordResets = draft.passwordResets.filter(r => r.userId !== victim.id && r.email !== victim.email);
            }
            (draft.purchases || []).forEach(scrubPiiFields);
            (draft.enrollments || []).forEach(scrubPiiFields);
            (draft.examSchedules || []).forEach(scrubPiiFields);
            (draft.examAttempts || []).forEach(scrubPiiFields);
            (draft.couponRedemptions || []).forEach(scrubPiiFields);
            if (Array.isArray(draft.auditLogs)) {
              for (const log of draft.auditLogs) {
                if (log.actorId === victim.id) log.actorEmail = '[deleted]';
              }
            }
            addAuditLog(draft, {
              actor: admin,
              action: 'ADMIN_STUDENT_DELETED',
              entityType: 'student',
              entityId: victim.id,
              details: { deletedEmail: victim.email, deletedName: victim.name },
              ipAddress
            });
            return { deletedId: victim.id, deletedCount: 1 };
          });
          if (!result) {
            return sendJson(res, 404, { ok: false, error: 'Typing App student not found.', code: 'STUDENT_NOT_FOUND' });
          }
          return sendJson(res, 200, { ok: true, ...result });
        }

        // COURSES CRUD
        if (method === 'GET' && pathname === '/api/admin/courses') {
          const state = db.read();
          return sendJson(res, 200, { courses: state.courses });
        }

        if (method === 'POST' && pathname === '/api/admin/courses') {
          const body = await readJsonBody(req);
          const title = String(body.title || '').trim();
          const code = String(body.code || '').trim().toUpperCase();
          const priceInr = roundInr(body.priceInr);
          if (!title || !code) {
            throw createAppError('Course title and code are required.', 400, 'INVALID_COURSE');
          }
          const created = await db.runTransaction((draft) => {
            const id = String(body.id || generateId('crs')).trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
            if (draft.courses.find(c => c.id === id || c.code === code)) {
              throw createAppError('Course ID or code already exists.', 409, 'COURSE_EXISTS');
            }
            const nowIso = new Date().toISOString();
            const course = {
              id,
              code,
              title,
              description: String(body.description || '').trim(),
              language: ['en', 'ta', 'both'].includes(body.language) ? body.language : 'both',
              level: ['junior', 'senior', 'coa', 'combo'].includes(body.level) ? body.level : 'senior',
              durationDays: Math.max(1, Number(body.durationDays || 365)),
              priceInr,
              badge: String(body.badge || '').trim() || 'COURSE',
              syllabusCount: Number(body.syllabusCount || 50),
              features: Array.isArray(body.features) ? body.features : [],
              active: body.active !== false,
              createdAt: nowIso,
              updatedAt: nowIso
            };
            draft.courses.push(course);
            addAuditLog(draft, {
              actor: admin,
              action: 'ADMIN_COURSE_CREATED',
              entityType: 'course',
              entityId: course.id,
              details: { code, title, priceInr },
              ipAddress
            });
            return course;
          });
          return sendJson(res, 201, { course: created });
        }

        const courseMatch = pathname.match(/^\/api\/admin\/courses\/([^/]+)$/);
        if (method === 'PUT' && courseMatch) {
          const courseId = decodeURIComponent(courseMatch[1]);
          const body = await readJsonBody(req);
          const updated = await db.runTransaction((draft) => {
            const course = draft.courses.find(c => c.id === courseId);
            if (!course) throw createAppError('Course not found.', 404, 'COURSE_NOT_FOUND');
            if (body.title !== undefined) course.title = String(body.title).trim();
            if (body.description !== undefined) course.description = String(body.description).trim();
            if (body.priceInr !== undefined) course.priceInr = roundInr(body.priceInr);
            if (body.durationDays !== undefined) course.durationDays = Math.max(1, Number(body.durationDays));
            if (body.active !== undefined) course.active = Boolean(body.active);
            if (body.badge !== undefined) course.badge = String(body.badge).trim();
            course.updatedAt = new Date().toISOString();
            addAuditLog(draft, {
              actor: admin,
              action: 'ADMIN_COURSE_UPDATED',
              entityType: 'course',
              entityId: course.id,
              details: body,
              ipAddress
            });
            return course;
          });
          return sendJson(res, 200, { course: updated });
        }

        // PURCHASES & PAYMENT VERIFICATION
        if (method === 'GET' && pathname === '/api/admin/purchases') {
          const state = db.read();
          const status = parsedUrl.searchParams.get('status') || '';
          const couponCode = (parsedUrl.searchParams.get('couponCode') || '').trim().toUpperCase();
          const q = (parsedUrl.searchParams.get('q') || '').trim().toLowerCase();

          let purchases = state.purchases.map(p => {
            const student = state.users.find(u => u.id === p.userId);
            const enrollment = state.enrollments.find(e => e.purchaseId === p.id);
            return {
              ...p,
              studentName: student ? student.name : p.userName,
              studentEmail: student ? student.email : p.userEmail,
              enrollmentStatus: enrollment ? enrollment.status : null,
              enrollmentId: enrollment ? enrollment.id : null
            };
          });

          if (status) purchases = purchases.filter(p => p.paymentStatus === status);
          if (couponCode) purchases = purchases.filter(p => p.couponCode === couponCode);
          if (q) {
            purchases = purchases.filter(p =>
              (p.studentName || '').toLowerCase().includes(q) ||
              (p.studentEmail || '').toLowerCase().includes(q) ||
              (p.courseTitle || '').toLowerCase().includes(q) ||
              (p.couponCode || '').toLowerCase().includes(q) ||
              (p.transactionRef || '').toLowerCase().includes(q)
            );
          }
          const paged = paginateList(purchases, parsedUrl.searchParams, 50);
          return sendJson(res, 200, { purchases: paged.items, pagination: paged.pagination });
        }

        const purchaseVerifyMatch = pathname.match(/^\/api\/admin\/purchases\/([^/]+)\/verify$/);
        if (method === 'POST' && purchaseVerifyMatch) {
          const purchaseId = decodeURIComponent(purchaseVerifyMatch[1]);
          const body = await readJsonBody(req);
          const actionStatus = body.status === 'failed' ? 'failed' : 'verified';

          const updated = await db.runTransaction((draft) => {
            const purchase = draft.purchases.find(p => p.id === purchaseId);
            if (!purchase) throw createAppError('Purchase not found.', 404, 'PURCHASE_NOT_FOUND');

            const nowIso = new Date().toISOString();
            const enrollment = draft.enrollments.find(e => e.purchaseId === purchase.id);

            if (actionStatus === 'failed') {
              purchase.paymentStatus = 'failed';
              if (enrollment) {
                enrollment.paymentStatus = 'failed';
                enrollment.status = 'cancelled';
                enrollment.updatedAt = nowIso;
              }
              const redemption = draft.couponRedemptions.find(r => r.purchaseId === purchase.id);
              if (redemption) {
                redemption.status = 'released';
                const coupon = draft.coupons.find(c => c.id === redemption.couponId);
                if (coupon) {
                  coupon.redemptionCount = draft.couponRedemptions.filter(
                    r => r.couponId === coupon.id && r.status !== 'released'
                  ).length;
                }
              }
            } else {
              purchase.paymentStatus = purchase.finalAmount === 0 ? 'free_enrollment' : 'verified';
              if (body.transactionRef) purchase.transactionRef = String(body.transactionRef).trim();
              purchase.verifiedAt = nowIso;
              purchase.verifiedByAdminId = admin.id;

              if (enrollment) {
                enrollment.paymentStatus = purchase.paymentStatus;
                if (enrollment.status === 'payment_pending') {
                  enrollment.status = 'exam_date_pending';
                  enrollment.activatedAt = nowIso;
                }
                enrollment.updatedAt = nowIso;
              }
              const redemption = draft.couponRedemptions.find(r => r.purchaseId === purchase.id);
              if (redemption) redemption.status = 'redeemed';

              addNotification(draft, {
                userId: purchase.userId,
                type: 'payment_verified',
                title: `Enrollment Activated: ${purchase.courseTitle}`,
                message: `Admin verified your payment. Your course access is now active; exam date will be assigned shortly.`,
                enrollmentId: enrollment ? enrollment.id : null
              });
            }

            addAuditLog(draft, {
              actor: admin,
              action: actionStatus === 'failed' ? 'ADMIN_PURCHASE_REJECTED' : 'ADMIN_PURCHASE_VERIFIED',
              entityType: 'purchase',
              entityId: purchase.id,
              details: { status: purchase.paymentStatus, transactionRef: purchase.transactionRef },
              ipAddress
            });

            return {
              purchase,
              enrollment: enrollment ? enrichEnrollment(enrollment, purchase) : null
            };
          });
          return sendJson(res, 200, updated);
        }

        // ENROLLMENTS LIFECYCLE
        if (method === 'GET' && pathname === '/api/admin/enrollments') {
          const state = db.read();
          const status = parsedUrl.searchParams.get('status') || '';
          const courseId = parsedUrl.searchParams.get('courseId') || '';
          const q = (parsedUrl.searchParams.get('q') || '').trim().toLowerCase();

          let enrollments = state.enrollments.map(enr => {
            const student = state.users.find(u => u.id === enr.userId);
            const purchase = state.purchases.find(p => p.id === enr.purchaseId) || null;
            return {
              ...enrichEnrollment(enr, purchase),
              studentName: student ? student.name : 'Unknown Student',
              studentEmail: student ? student.email : '',
              studentPhone: student ? student.phone : '',
              studentRegNumber: student ? student.regNumber : ''
            };
          });

          if (status) enrollments = enrollments.filter(e => e.status === status);
          if (courseId) enrollments = enrollments.filter(e => e.courseId === courseId);
          if (q) {
            enrollments = enrollments.filter(e =>
              e.studentName.toLowerCase().includes(q) ||
              e.studentEmail.toLowerCase().includes(q) ||
              e.courseTitle.toLowerCase().includes(q) ||
              e.id.toLowerCase().includes(q) ||
              (e.purchase && e.purchase.couponCode && e.purchase.couponCode.toLowerCase().includes(q))
            );
          }

          const paged = paginateList(enrollments, parsedUrl.searchParams, 50);
          return sendJson(res, 200, { enrollments: paged.items, pagination: paged.pagination });
        }

        const enrActivateMatch = pathname.match(/^\/api\/admin\/enrollments\/([^/]+)\/activate$/);
        if (method === 'POST' && enrActivateMatch) {
          const enrollmentId = decodeURIComponent(enrActivateMatch[1]);
          const result = await db.runTransaction((draft) => {
            const enr = draft.enrollments.find(e => e.id === enrollmentId);
            if (!enr) throw createAppError('Enrollment not found.', 404, 'ENROLLMENT_NOT_FOUND');
            const nowIso = new Date().toISOString();
            enr.status = enr.examDate ? 'scheduled' : 'exam_date_pending';
            if (enr.paymentStatus === 'pending') enr.paymentStatus = 'verified';
            enr.activatedAt = enr.activatedAt || nowIso;
            enr.updatedAt = nowIso;
            upsertExamAttempt(draft, enr);
            const purchase = draft.purchases.find(p => p.id === enr.purchaseId);
            if (purchase && purchase.paymentStatus === 'pending') {
              purchase.paymentStatus = 'verified';
              purchase.verifiedAt = nowIso;
              purchase.verifiedByAdminId = admin.id;
            }
            addNotification(draft, {
              userId: enr.userId,
              type: 'enrollment_activated',
              title: `Course Activated: ${enr.courseTitle}`,
              message: `Your enrollment (Attempt #${enr.attemptNumber}) has been activated by the institute admin.`,
              enrollmentId: enr.id
            });
            addAuditLog(draft, {
              actor: admin,
              action: 'ADMIN_ENROLLMENT_ACTIVATED',
              entityType: 'enrollment',
              entityId: enr.id,
              ipAddress
            });
            return enrichEnrollment(enr, purchase);
          });
          return sendJson(res, 200, { enrollment: result });
        }

        const enrScheduleMatch = pathname.match(/^\/api\/admin\/enrollments\/([^/]+)\/schedule-exam$/);
        if (method === 'POST' && enrScheduleMatch) {
          const enrollmentId = decodeURIComponent(enrScheduleMatch[1]);
          const body = await readJsonBody(req);
          const examDate = String(body.examDate || '').trim();
          if (!examDate) {
            throw createAppError('Exam date is required (YYYY-MM-DD or readable schedule date).', 400, 'INVALID_EXAM_DATE');
          }

          const result = await db.runTransaction((draft) => {
            const enr = draft.enrollments.find(e => e.id === enrollmentId);
            if (!enr) throw createAppError('Enrollment not found.', 404, 'ENROLLMENT_NOT_FOUND');
            if (enr.status === 'cancelled') {
              throw createAppError('Cannot schedule an exam for a cancelled enrollment.', 400, 'ENROLLMENT_CANCELLED');
            }
            const wasScheduled = Boolean(enr.examDate);
            const nowIso = new Date().toISOString();
            enr.examDate = examDate;
            enr.examSlot = String(body.examSlot || '10:00 AM Batch').trim();
            enr.examCenter = String(body.examCenter || enr.examCenter || 'Sri Kalaimagal Typewriting Institute').trim();
            enr.examRemarks = body.examRemarks ? String(body.examRemarks).trim() : enr.examRemarks;
            if (enr.status !== 'completed' && enr.status !== 'rebooking_eligible') {
              enr.status = 'scheduled';
            }
            enr.updatedAt = nowIso;
            upsertExamSchedule(draft, enr);
            upsertExamAttempt(draft, enr);

            addNotification(draft, {
              userId: enr.userId,
              type: wasScheduled ? 'exam_rescheduled' : 'exam_scheduled',
              title: `${wasScheduled ? 'Exam Rescheduled' : 'Exam Date Assigned'}: ${enr.courseTitle}`,
              message: `Your exam (Attempt #${enr.attemptNumber}) is scheduled for ${enr.examDate} (${enr.examSlot}) at ${enr.examCenter}.`,
              enrollmentId: enr.id
            });
            addAuditLog(draft, {
              actor: admin,
              action: wasScheduled ? 'ADMIN_EXAM_RESCHEDULED' : 'ADMIN_EXAM_SCHEDULED',
              entityType: 'enrollment',
              entityId: enr.id,
              details: { examDate: enr.examDate, examSlot: enr.examSlot, examCenter: enr.examCenter },
              ipAddress
            });
            const purchase = draft.purchases.find(p => p.id === enr.purchaseId) || null;
            return enrichEnrollment(enr, purchase);
          });
          return sendJson(res, 200, { enrollment: result });
        }

        const enrCompleteMatch = pathname.match(/^\/api\/admin\/enrollments\/([^/]+)\/complete-exam$/);
        if (method === 'POST' && enrCompleteMatch) {
          const enrollmentId = decodeURIComponent(enrCompleteMatch[1]);
          const body = await readJsonBody(req);

          const result = await db.runTransaction((draft) => {
            const enr = draft.enrollments.find(e => e.id === enrollmentId);
            if (!enr) throw createAppError('Enrollment not found.', 404, 'ENROLLMENT_NOT_FOUND');
            const nowIso = new Date().toISOString();
            const enableRebooking = Boolean(body.enableRebooking);
            enr.status = enableRebooking ? 'rebooking_eligible' : 'completed';
            enr.rebookingAllowed = enableRebooking;
            enr.completedAt = enr.completedAt || nowIso;
            enr.scoreSummary = body.scoreSummary ? String(body.scoreSummary).trim() : (enr.scoreSummary || 'Completed');
            enr.examRemarks = body.examRemarks ? String(body.examRemarks).trim() : enr.examRemarks;
            enr.updatedAt = nowIso;
            upsertExamAttempt(draft, enr);
            if (enr.examDate) upsertExamSchedule(draft, enr);

            addNotification(draft, {
              userId: enr.userId,
              type: 'exam_completed',
              title: `Examination Completed: ${enr.courseTitle}`,
              message: `Attempt #${enr.attemptNumber} has been marked completed (${enr.scoreSummary}).${enableRebooking ? ' Rebooking is now enabled if you wish to take another attempt.' : ''}`,
              enrollmentId: enr.id
            });
            addAuditLog(draft, {
              actor: admin,
              action: 'ADMIN_EXAM_COMPLETED',
              entityType: 'enrollment',
              entityId: enr.id,
              details: { scoreSummary: enr.scoreSummary, enableRebooking },
              ipAddress
            });
            const purchase = draft.purchases.find(p => p.id === enr.purchaseId) || null;
            return enrichEnrollment(enr, purchase);
          });
          return sendJson(res, 200, { enrollment: result });
        }

        const enrRebookMatch = pathname.match(/^\/api\/admin\/enrollments\/([^/]+)\/enable-rebooking$/);
        if (method === 'POST' && enrRebookMatch) {
          const enrollmentId = decodeURIComponent(enrRebookMatch[1]);
          const result = await db.runTransaction((draft) => {
            const enr = draft.enrollments.find(e => e.id === enrollmentId);
            if (!enr) throw createAppError('Enrollment not found.', 404, 'ENROLLMENT_NOT_FOUND');
            if (enr.status !== 'completed' && enr.status !== 'rebooking_eligible') {
              throw createAppError('Only a completed examination attempt can be unlocked for rebooking.', 400, 'NOT_COMPLETED_YET');
            }
            const nowIso = new Date().toISOString();
            enr.status = 'rebooking_eligible';
            enr.rebookingAllowed = true;
            enr.updatedAt = nowIso;
            upsertExamAttempt(draft, enr);

            addNotification(draft, {
              userId: enr.userId,
              type: 'rebooking_enabled',
              title: `Rebooking Enabled: ${enr.courseTitle}`,
              message: `You are now eligible to enroll for Attempt #${enr.attemptNumber + 1} of ${enr.courseTitle}.`,
              enrollmentId: enr.id
            });
            addAuditLog(draft, {
              actor: admin,
              action: 'ADMIN_REBOOKING_ENABLED',
              entityType: 'enrollment',
              entityId: enr.id,
              ipAddress
            });
            const purchase = draft.purchases.find(p => p.id === enr.purchaseId) || null;
            return enrichEnrollment(enr, purchase);
          });
          return sendJson(res, 200, { enrollment: result });
        }

        // ENROLLMENT EXPIRY MANAGEMENT (IST day boundaries + audit log)
        const expiryMatch = pathname.match(/^\/api\/admin\/enrollments\/([^/]+)\/expiry$/);
        if (method === 'PUT' && expiryMatch) {
          const enrollmentId = decodeURIComponent(expiryMatch[1]);
          const body = await readJsonBody(req);
          const newExpiryDate = String(body.expiresAt || '').trim();
          const reason = String(body.reason || '').trim();
          if (!newExpiryDate) throw createAppError('expiresAt date is required.', 400, 'MISSING_EXPIRY');
          const parsedIso = /^\d{4}-\d{2}-\d{2}$/.test(newExpiryDate)
            ? new Date(`${newExpiryDate}T23:59:59+05:30`).toISOString()
            : new Date(newExpiryDate).toISOString();
          const updated = await db.runTransaction((draft) => {
            const enr = draft.enrollments.find(e => e.id === enrollmentId);
            if (!enr) throw createAppError('Enrollment not found.', 404, 'ENROLLMENT_NOT_FOUND');
            const prevExpiry = enr.expiresAt || null;
            enr.expiresAt = parsedIso;
            enr.updatedAt = new Date().toISOString();
            addAuditLog(draft, {
              actor: admin,
              action: 'ADMIN_ENROLLMENT_EXPIRY_UPDATED',
              entityType: 'enrollment',
              entityId: enr.id,
              details: { previousExpiry: prevExpiry, newExpiry: parsedIso, reason },
              ipAddress
            });
            return enr;
          });
          return sendJson(res, 200, { enrollment: updated });
        }

        // CENTRAL EXAMS CRUD
        if (method === 'GET' && pathname === '/api/admin/exams') {
          const state = db.read();
          return sendJson(res, 200, { exams: state.exams || [] });
        }
        if (method === 'POST' && pathname === '/api/admin/exams') {
          const body = await readJsonBody(req);
          const name = String(body.name || '').trim();
          const date = String(body.date || '').trim();
          if (!name || !date) throw createAppError('Exam name and date are required.', 400, 'INVALID_EXAM');
          const created = await db.runTransaction((draft) => {
            if (!draft.exams) draft.exams = [];
            const ex = {
              id: generateId('exm'),
              name,
              date,
              registrationDeadline: String(body.registrationDeadline || '').trim(),
              type: String(body.type || 'DoTE Typewriting').trim(),
              status: String(body.status || 'upcoming').trim(),
              archived: Boolean(body.archived),
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            };
            draft.exams.push(ex);
            addAuditLog(draft, { actor: admin, action: 'ADMIN_EXAM_CREATED', entityType: 'exam', entityId: ex.id, details: ex, ipAddress });
            return ex;
          });
          return sendJson(res, 201, { exam: created });
        }
        const examMatch = pathname.match(/^\/api\/admin\/exams\/([^/]+)$/);
        if (examMatch && (method === 'PUT' || method === 'DELETE')) {
          const examId = decodeURIComponent(examMatch[1]);
          const body = method === 'PUT' ? await readJsonBody(req) : {};
          const updated = await db.runTransaction((draft) => {
            if (!draft.exams) draft.exams = [];
            const ex = draft.exams.find(x => x.id === examId);
            if (!ex) throw createAppError('Exam not found.', 404, 'EXAM_NOT_FOUND');
            if (method === 'DELETE') {
              ex.archived = true;
              ex.status = 'archived';
            } else {
              if (body.name !== undefined) ex.name = String(body.name).trim();
              if (body.date !== undefined) ex.date = String(body.date).trim();
              if (body.registrationDeadline !== undefined) ex.registrationDeadline = String(body.registrationDeadline).trim();
              if (body.type !== undefined) ex.type = String(body.type).trim();
              if (body.status !== undefined) ex.status = String(body.status).trim();
              if (body.archived !== undefined) ex.archived = Boolean(body.archived);
            }
            ex.updatedAt = new Date().toISOString();
            addAuditLog(draft, { actor: admin, action: method === 'DELETE' ? 'ADMIN_EXAM_ARCHIVED' : 'ADMIN_EXAM_UPDATED', entityType: 'exam', entityId: ex.id, details: ex, ipAddress });
            return ex;
          });
          return sendJson(res, 200, { exam: updated });
        }

        // COUPONS MANAGEMENT
        if (method === 'GET' && pathname === '/api/admin/coupons') {
          const state = db.read();
          const coupons = state.coupons.map(c => {
            const activeRedemptions = state.couponRedemptions.filter(
              r => r.couponId === c.id && r.status !== 'released'
            );
            return {
              ...c,
              redemptionCount: activeRedemptions.length,
              remainingRedemptions: c.maxRedemptions === null || c.maxRedemptions === undefined
                ? null
                : Math.max(0, Number(c.maxRedemptions) - activeRedemptions.length)
            };
          });
          return sendJson(res, 200, { coupons });
        }

        if (method === 'POST' && pathname === '/api/admin/coupons') {
          const body = await readJsonBody(req);
          const code = String(body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
          const discountType = String(body.discountType || 'percentage');
          let discountValue = Number(body.discountValue ?? 0);

          if (!code || code.length < 3) {
            throw createAppError('Coupon code must be at least 3 alphanumeric characters.', 400, 'INVALID_COUPON_CODE');
          }
          if (!['percentage', 'fixed', 'free_100'].includes(discountType)) {
            throw createAppError('Discount type must be percentage, fixed, or free_100.', 400, 'INVALID_DISCOUNT_TYPE');
          }
          if (discountType === 'free_100') {
            discountValue = 100;
          } else if (discountType === 'percentage') {
            if (isNaN(discountValue) || discountValue <= 0 || discountValue > 100) {
              throw createAppError('Percentage discount must be between 1 and 100.', 400, 'INVALID_PERCENTAGE');
            }
          } else if (discountType === 'fixed') {
            if (isNaN(discountValue) || discountValue <= 0) {
              throw createAppError('Fixed discount amount must be positive.', 400, 'INVALID_FIXED_DISCOUNT');
            }
          }

          const created = await db.runTransaction((draft) => {
            if (draft.coupons.find(c => c.code === code)) {
              throw createAppError(`Coupon "${code}" already exists.`, 409, 'COUPON_EXISTS');
            }
            const nowIso = new Date().toISOString();
            const applicableCourseIds = Array.isArray(body.applicableCourseIds)
              ? body.applicableCourseIds.map(resolveCourseAlias).filter(Boolean)
              : [];

            const coupon = {
              id: generateId('cpn'),
              code,
              description: String(body.description || '').trim(),
              discountType,
              discountValue,
              applicableCourseIds,
              startsAt: body.startsAt || nowIso,
              expiresAt: body.expiresAt || null,
              maxRedemptions: (body.maxRedemptions === null || body.maxRedemptions === '' || body.maxRedemptions === undefined)
                ? null
                : Math.max(1, Number(body.maxRedemptions)),
              perStudentLimit: Math.max(1, Number(body.perStudentLimit || 1)),
              minPurchaseAmount: Math.max(0, roundInr(body.minPurchaseAmount || 0)),
              active: body.active !== false,
              redemptionCount: 0,
              createdByAdminId: admin.id,
              createdAt: nowIso,
              updatedAt: nowIso
            };
            draft.coupons.unshift(coupon);
            addAuditLog(draft, {
              actor: admin,
              action: 'ADMIN_COUPON_CREATED',
              entityType: 'coupon',
              entityId: coupon.id,
              details: {
                code: coupon.code,
                discountType: coupon.discountType,
                discountValue: coupon.discountValue,
                applicableCourseIds: coupon.applicableCourseIds,
                maxRedemptions: coupon.maxRedemptions
              },
              ipAddress
            });
            return coupon;
          });

          return sendJson(res, 201, { coupon: created });
        }

        const couponMatch = pathname.match(/^\/api\/admin\/coupons\/([^/]+)$/);
        if (method === 'PUT' && couponMatch) {
          const couponId = decodeURIComponent(couponMatch[1]);
          const body = await readJsonBody(req);
          const updated = await db.runTransaction((draft) => {
            const coupon = draft.coupons.find(c => c.id === couponId || c.code === couponId.toUpperCase());
            if (!coupon) throw createAppError('Coupon not found.', 404, 'COUPON_NOT_FOUND');
            if (body.description !== undefined) coupon.description = String(body.description).trim();
            if (body.active !== undefined) coupon.active = Boolean(body.active);
            if (body.expiresAt !== undefined) coupon.expiresAt = body.expiresAt || null;
            if (body.startsAt !== undefined) coupon.startsAt = body.startsAt || null;
            if (body.maxRedemptions !== undefined) {
              coupon.maxRedemptions = (body.maxRedemptions === null || body.maxRedemptions === '')
                ? null
                : Math.max(1, Number(body.maxRedemptions));
            }
            if (body.perStudentLimit !== undefined) coupon.perStudentLimit = Math.max(1, Number(body.perStudentLimit));
            if (body.minPurchaseAmount !== undefined) coupon.minPurchaseAmount = Math.max(0, roundInr(body.minPurchaseAmount));
            if (Array.isArray(body.applicableCourseIds)) {
              coupon.applicableCourseIds = body.applicableCourseIds.map(resolveCourseAlias).filter(Boolean);
            }
            coupon.updatedAt = new Date().toISOString();
            addAuditLog(draft, {
              actor: admin,
              action: 'ADMIN_COUPON_UPDATED',
              entityType: 'coupon',
              entityId: coupon.id,
              details: body,
              ipAddress
            });
            return coupon;
          });
          return sendJson(res, 200, { coupon: updated });
        }

        const couponRedeemMatch = pathname.match(/^\/api\/admin\/coupons\/([^/]+)\/redemptions$/);
        if (method === 'GET' && couponRedeemMatch) {
          const couponKey = decodeURIComponent(couponRedeemMatch[1]);
          const state = db.read();
          const coupon = state.coupons.find(c => c.id === couponKey || c.code === couponKey.toUpperCase());
          if (!coupon) throw createAppError('Coupon not found.', 404, 'COUPON_NOT_FOUND');
          const redemptions = state.couponRedemptions
            .filter(r => r.couponId === coupon.id)
            .map(r => {
              const student = state.users.find(u => u.id === r.userId);
              const course = state.courses.find(c => c.id === r.courseId);
              return {
                ...r,
                studentName: student ? student.name : 'Deleted Student',
                studentEmail: student ? student.email : '',
                courseTitle: course ? course.title : r.courseId
              };
            });
          return sendJson(res, 200, { coupon, redemptions });
        }

        // AUDIT LOGS
        if (method === 'GET' && pathname === '/api/admin/audit-logs') {
          const state = db.read();
          const paged = paginateList(state.auditLogs, parsedUrl.searchParams, 50);
          return sendJson(res, 200, { logs: paged.items, pagination: paged.pagination });
        }
      }

      return sendJson(res, 404, { error: 'Route not found.', code: 'NOT_FOUND' });
    } catch (err) {
      const status = err.statusCode || 500;
      if (status >= 500) {
        logSafe('error', 'api_internal_error', { path: pathname, method, status, error: err.message });
      }
      const extraHeaders = {};
      if (status === 429 && err.retryAfterSec) {
        extraHeaders['Retry-After'] = String(err.retryAfterSec);
      }
      const isCoaPath = pathname.startsWith('/api/coa/') || pathname.startsWith('/api/admin/coa/');
      const safeCoa500Codes = new Set(['FIREBASE_NOT_CONFIGURED', 'PAYMENT_ANONYMIZATION_FAILED', 'AUTH_DELETE_FAILED']);
      const errorMsg = (isCoaPath && status >= 500)
        ? 'Internal server error.'
        : (err.message || 'Internal server error.');
      const errorCode = (isCoaPath && status >= 500 && !safeCoa500Codes.has(err.code))
        ? 'INTERNAL_ERROR'
        : (err.code || 'INTERNAL_ERROR');
      return sendJson(res, status, {
        error: errorMsg,
        code: errorCode
      }, extraHeaders);
    }
  }

  const server = http.createServer(handleRequest);

  return {
    server,
    db,
    config,
    firebaseAdmin,
    async start(portOverride) {
      if (typeof db.init === 'function') {
        await db.init();
      }
      const listenPort = portOverride !== undefined ? portOverride : config.port;
      const listenHost = options.host || config.host || '127.0.0.1';
      return new Promise((resolve) => {
        server.listen(listenPort, listenHost, () => {
          const addr = server.address();
          const publicHost = listenHost === '0.0.0.0' ? '127.0.0.1' : listenHost;
          resolve({ port: addr.port, baseUrl: `http://${publicHost}:${addr.port}` });
        });
      });
    },
    stop() {
      return new Promise((resolve) => {
        server.close(() => resolve());
        if (typeof server.closeAllConnections === 'function') {
          server.closeAllConnections();
        }
      });
    }
  };
}

if (require.main === module) {
  const srv = createServer();
  srv.start().then(({ port }) => {
    console.log(`Typing Thalaiva Backend & Admin Portal listening on http://127.0.0.1:${port}`);
    console.log(`Web Admin Portal: http://127.0.0.1:${port}/admin`);
  });
}

module.exports = { createServer };
