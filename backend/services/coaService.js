const crypto = require('crypto');
const { createAppError } = require('./couponService');
const { normalizeEmail, isValidEmail } = require('../security');
const {
  verifyPhonePeWebhookSignature,
  initiatePhonePePayment,
  checkPhonePeOrderStatus
} = require('./phonepeService');
const {
  sendPaymentConfirmationEmail,
  sendCoaPaymentConfirmationEmail,
  getAdminAlertEmails
} = require('./emailService');

const COA_COLLECTION = 'coa_students';
const COA_PAYMENTS_COLLECTION = 'coa_payments';
const KALAIMAGAL_BASE_URL = 'https://sri-kalaimagal-institute-gummidipoondi.in';
const COA_RETURN_PAGE_URL = 'https://typing-app-docs.vercel.app/coa-payment-return.html';
const COA_MODULES = {
  practical: { key: 'practical', label: 'COA Practical Book', amount: 99 },
  theory: { key: 'theory', label: 'COA Theory Book', amount: 49 },
  quiz: { key: 'quiz', label: 'COA Complete Quiz Pack', amount: 49 }
};
const MAX_QUIZ_ENTRIES = 500;
const MAX_MISTAKES = 50;

function normalizeUnlockedModules(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  return {
    practical: Boolean(obj.practical),
    theory: Boolean(obj.theory),
    quiz: Boolean(obj.quiz)
  };
}

function cleanText(val, maxLen = 120) {
  if (val === null || val === undefined) return '';
  return String(val).trim().slice(0, maxLen);
}

function toSafeNum(val, fallback = 0, min = 0, max = 1000000) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function toIsoOrNull(val) {
  if (!val) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function normalizeQuizScores(rawScores) {
  const out = {};
  if (!rawScores || typeof rawScores !== 'object' || Array.isArray(rawScores)) {
    return out;
  }
  const entries = Object.entries(rawScores).slice(0, MAX_QUIZ_ENTRIES);
  for (const [rawId, rec] of entries) {
    const qid = cleanText(rawId, 80);
    if (!qid || !rec || typeof rec !== 'object') continue;
    const maxMarks = Math.max(0, Math.round(toSafeNum(rec.maxMarks, 0, 0, 500)));
    const bestRaw = rec.bestScore !== undefined ? rec.bestScore : rec.score;
    const bestScore = Math.min(maxMarks || 500, Math.max(0, Math.round(toSafeNum(bestRaw, 0, 0, 500))));
    const latestScore = Math.min(
      maxMarks || 500,
      Math.max(0, Math.round(toSafeNum(rec.latestScore !== undefined ? rec.latestScore : bestScore, bestScore, 0, 500)))
    );
    const attempts = Math.max(1, Math.round(toSafeNum(rec.attempts, 1, 1, 10000)));
    const passMark = maxMarks === 50 ? 20 : Math.ceil(maxMarks * 0.4);
    const passed = typeof rec.passed === 'boolean' ? rec.passed : (maxMarks > 0 && bestScore >= passMark);
    const lastAttemptedAt = toIsoOrNull(rec.lastAttemptedAt || rec.lastAt) || new Date().toISOString();

    out[qid] = {
      bestScore,
      latestScore,
      maxMarks,
      attempts,
      passed,
      lastAttemptedAt
    };
  }
  return out;
}

function normalizeUnitStats(rawUnits) {
  const out = {};
  if (!rawUnits || typeof rawUnits !== 'object' || Array.isArray(rawUnits)) {
    return out;
  }
  for (let i = 1; i <= 7; i += 1) {
    const key = `U${i}`;
    const rec = rawUnits[key];
    if (!rec || typeof rec !== 'object') continue;
    const earned = Math.max(0, toSafeNum(rec.earned, 0, 0, 100000));
    const total = Math.max(0, toSafeNum(rec.total, 0, 0, 100000));
    const attempts = Math.max(0, Math.round(toSafeNum(rec.attempts, 0, 0, 100000)));
    const accuracy = total > 0 ? Math.round((earned / total) * 100) : 0;
    const completed = Math.max(0, Math.round(toSafeNum(rec.completed, attempts > 0 ? 1 : 0, 0, 1000)));
    out[key] = { earned, total, attempts, completed, accuracy };
  }
  return out;
}

function normalizeTopMistakes(rawMistakes) {
  let list = [];
  if (Array.isArray(rawMistakes)) {
    list = rawMistakes;
  } else if (rawMistakes && typeof rawMistakes === 'object') {
    list = Object.entries(rawMistakes).map(([qid, rec]) => ({
      questionId: (rec && rec.questionId) || qid,
      ...(rec && typeof rec === 'object' ? rec : {})
    }));
  }
  return list
    .map(item => {
      if (!item || typeof item !== 'object') return null;
      const questionId = cleanText(item.questionId, 100);
      if (!questionId) return null;
      const unit = cleanText(item.unit, 16) || 'U1';
      const wrongCount = Math.max(1, Math.round(toSafeNum(item.wrongCount, 1, 1, 10000)));
      const lastWrongAt = toIsoOrNull(item.lastWrongAt) || new Date().toISOString();
      return { questionId, unit, wrongCount, lastWrongAt };
    })
    .filter(Boolean)
    .sort((a, b) => b.wrongCount - a.wrongCount)
    .slice(0, MAX_MISTAKES);
}

function computeUnitStrengths(unitStats) {
  const ranked = Object.entries(unitStats)
    .filter(([, u]) => u && u.total > 0)
    .map(([unit, u]) => ({ unit, accuracy: u.accuracy }))
    .sort((a, b) => b.accuracy - a.accuracy);
  if (!ranked.length) return { strongestUnit: null, weakestUnit: null };
  return {
    strongestUnit: ranked[0].unit,
    weakestUnit: ranked[ranked.length - 1].unit
  };
}

function mergeQuizScoreMaps(existingMap = {}, incomingMap = {}) {
  const merged = { ...existingMap };
  for (const [qid, inc] of Object.entries(incomingMap)) {
    const prev = merged[qid];
    if (!prev) {
      merged[qid] = inc;
      continue;
    }
    const maxMarks = Math.max(prev.maxMarks || 0, inc.maxMarks || 0);
    const bestScore = Math.max(prev.bestScore || 0, inc.bestScore || 0);
    const attempts = Math.max(prev.attempts || 0, inc.attempts || 0);
    const prevTime = Date.parse(prev.lastAttemptedAt || '') || 0;
    const incTime = Date.parse(inc.lastAttemptedAt || '') || 0;
    const latestScore = incTime >= prevTime ? inc.latestScore : prev.latestScore;
    const lastAttemptedAt = incTime >= prevTime ? inc.lastAttemptedAt : prev.lastAttemptedAt;
    const passMark = maxMarks === 50 ? 20 : Math.ceil(maxMarks * 0.4);
    merged[qid] = {
      bestScore,
      latestScore,
      maxMarks,
      attempts,
      passed: prev.passed || inc.passed || (maxMarks > 0 && bestScore >= passMark),
      lastAttemptedAt
    };
  }
  return merged;
}

function buildStudentPayload(decodedToken, body = {}, existing = null) {
  const uid = cleanText(decodedToken.uid, 128);
  if (!uid) {
    throw createAppError('Authenticated Firebase UID missing.', 401, 'INVALID_FIREBASE_TOKEN');
  }

  const emailCandidate = normalizeEmail(body.email || decodedToken.email || (existing && existing.email) || '');
  if (emailCandidate && !isValidEmail(emailCandidate)) {
    throw createAppError('Invalid email address format.', 400, 'INVALID_EMAIL');
  }

  const mobileRaw = cleanText(body.mobile || body.mobileNumber || (existing && existing.mobile) || '', 20);
  const mobileDigits = mobileRaw.replace(/[^\d+]/g, '');
  if (mobileDigits && mobileDigits.replace(/\D/g, '').length < 10) {
    throw createAppError('Mobile number must contain at least 10 digits.', 400, 'INVALID_MOBILE');
  }

  const incomingScores = normalizeQuizScores(body.quizScores || body.bestScores);
  const quizScores = mergeQuizScoreMaps(existing && existing.quizScores ? existing.quizScores : {}, incomingScores);

  const incomingUnits = normalizeUnitStats(body.unitStats);
  const unitStats = Object.keys(incomingUnits).length > 0
    ? { ...(existing && existing.unitStats ? existing.unitStats : {}), ...incomingUnits }
    : (existing && existing.unitStats ? existing.unitStats : {});

  const topMistakes = body.topMistakes !== undefined || body.mistakes !== undefined
    ? normalizeTopMistakes(body.topMistakes !== undefined ? body.topMistakes : body.mistakes)
    : (existing && Array.isArray(existing.topMistakes) ? existing.topMistakes : []);

  const quizEntries = Object.values(quizScores);
  const quizzesCompleted = quizEntries.length;
  const totalQuizzesAttempted = quizEntries.reduce((s, q) => s + (q.attempts || 1), 0);
  const totalBestMarks = quizEntries.reduce((s, q) => s + (q.bestScore || 0), 0);
  const totalPossibleMarks = quizEntries.reduce((s, q) => s + (q.maxMarks || 0), 0);
  const overallAccuracy = totalPossibleMarks > 0 ? Math.round((totalBestMarks / totalPossibleMarks) * 100) : 0;

  const { strongestUnit, weakestUnit } = computeUnitStrengths(unitStats);

  const streakObj = body.streak && typeof body.streak === 'object' ? body.streak : {};
  const currentStreak = Math.max(
    0,
    Math.round(toSafeNum(body.currentStreak !== undefined ? body.currentStreak : streakObj.current, (existing && existing.currentStreak) || 0, 0, 3650))
  );
  const bestStreak = Math.max(
    currentStreak,
    Math.round(toSafeNum(body.bestStreak !== undefined ? body.bestStreak : streakObj.best, (existing && existing.bestStreak) || 0, 0, 3650))
  );

  const nowIso = new Date().toISOString();

  return {
    uid,
    email: emailCandidate,
    fullName: cleanText(body.fullName || body.name || decodedToken.name || (existing && existing.fullName) || '', 120),
    area: cleanText(body.area || body.areaName || (existing && existing.area) || '', 120),
    mobile: mobileDigits,
    authProvider: cleanText(body.authProvider || body.provider || 'google', 40) || 'google',
    appVersion: cleanText(body.appVersion || (existing && existing.appVersion) || '1.0.0', 32),
    createdAt: (existing && existing.createdAt) || nowIso,
    lastActiveAt: nowIso,
    quizzesCompleted,
    totalQuizzesAttempted,
    totalBestMarks,
    totalPossibleMarks,
    overallAccuracy,
    currentStreak,
    bestStreak,
    strongestUnit: cleanText(body.strongestUnit, 16) || strongestUnit,
    weakestUnit: cleanText(body.weakestUnit, 16) || weakestUnit,
    // TAMPER PROTECTION: unlockedModules & paymentStatus are ONLY updated by verified PhonePe payments or admin
    unlockedModules: normalizeUnlockedModules(existing && existing.unlockedModules),
    paymentStatus: (existing && existing.paymentStatus) || 'free',
    quizScores,
    unitStats,
    topMistakes
  };
}

function getCoaCollection(firestore, collectionName = COA_COLLECTION) {
  if (!firestore || typeof firestore.collection !== 'function') {
    throw createAppError('Firestore is not configured for COA cloud sync.', 503, 'FIREBASE_NOT_CONFIGURED');
  }
  return firestore.collection(collectionName);
}

async function listAllCoaDocs(firestore, collectionName) {
  const col = getCoaCollection(firestore, collectionName);
  const snap = await col.get();
  const rows = [];
  snap.forEach(docSnap => {
    const data = docSnap.data();
    if (data) rows.push({ id: docSnap.id, ...data });
  });
  return rows;
}

async function listAllCoaStudents(firestore) {
  const rows = await listAllCoaDocs(firestore, COA_COLLECTION);
  return rows.map(r => ({ uid: r.uid || r.id, ...r }));
}

function generateCoaTxnId() {
  return `COA_${Date.now()}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function normalizePaymentStatus(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (['PAID', 'COMPLETED', 'PAYMENT_SUCCESS', 'SUCCESS', 'VERIFIED'].includes(s)) return 'PAID';
  if (['FAILED', 'PAYMENT_ERROR', 'ERROR', 'CANCELLED', 'CANCELED', 'EXPIRED'].includes(s)) return 'FAILED';
  return 'PENDING';
}

function buildOverview(students) {
  const now = Date.now();
  const ms7 = 7 * 24 * 60 * 60 * 1000;
  const ms30 = 30 * 24 * 60 * 60 * 1000;

  let activeLast7Days = 0;
  let activeLast30Days = 0;
  let totalQuizAttempts = 0;
  let accuracySum = 0;
  let accuracyCount = 0;
  let exam50Passed = 0;
  let exam50Attempted = 0;
  const unitAgg = {};

  for (const s of students) {
    const activeMs = Date.parse(s.lastActiveAt || '') || 0;
    if (activeMs && now - activeMs <= ms7) activeLast7Days += 1;
    if (activeMs && now - activeMs <= ms30) activeLast30Days += 1;

    totalQuizAttempts += Number(s.totalQuizzesAttempted || 0);
    if (Number(s.quizzesCompleted || 0) > 0) {
      accuracySum += Number(s.overallAccuracy || 0);
      accuracyCount += 1;
    }

    const qScores = s.quizScores && typeof s.quizScores === 'object' ? s.quizScores : {};
    for (const q of Object.values(qScores)) {
      if (q && Number(q.maxMarks) === 50) {
        exam50Attempted += 1;
        if (q.passed || Number(q.bestScore) >= 20) exam50Passed += 1;
      }
    }

    const uStats = s.unitStats && typeof s.unitStats === 'object' ? s.unitStats : {};
    for (const [unit, u] of Object.entries(uStats)) {
      if (!u || typeof u !== 'object') continue;
      if (!unitAgg[unit]) unitAgg[unit] = { unit, attempts: 0, earned: 0, total: 0 };
      unitAgg[unit].attempts += Number(u.attempts || 0);
      unitAgg[unit].earned += Number(u.earned || 0);
      unitAgg[unit].total += Number(u.total || 0);
    }
  }

  const mostAttemptedUnits = Object.values(unitAgg)
    .map(u => ({
      unit: u.unit,
      attempts: u.attempts,
      accuracy: u.total > 0 ? Math.round((u.earned / u.total) * 100) : 0
    }))
    .sort((a, b) => b.attempts - a.attempts);

  return {
    totalStudents: students.length,
    activeLast7Days,
    activeLast30Days,
    totalQuizAttempts,
    averageScorePct: accuracyCount > 0 ? Math.round(accuracySum / accuracyCount) : 0,
    mostAttemptedUnits,
    exam50PassRate: {
      passedCount: exam50Passed,
      attemptedCount: exam50Attempted,
      passRatePct: exam50Attempted > 0 ? Math.round((exam50Passed / exam50Attempted) * 100) : 0
    }
  };
}

function createCoaRouteHandler({
  config = {},
  firebaseAdmin,
  verifyIncomingFirebaseToken,
  requireAdmin,
  readJsonBody,
  sendJson,
  paginateList
}) {
  return async function handleCoaRoutes(req, res, pathname, method, searchParams) {
    // 1. Student Auth & Sync Endpoints (/api/coa/*)
    if (method === 'POST' && pathname === '/api/coa/student/sync') {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        throw createAppError('Firebase Bearer token is required.', 401, 'UNAUTHORIZED');
      }
      const token = authHeader.slice(7).trim();
      const decoded = await verifyIncomingFirebaseToken(token);
      const body = await readJsonBody(req, 512 * 1024);

      const col = getCoaCollection(firebaseAdmin.getFirestore(), COA_COLLECTION);
      const docRef = col.doc(decoded.uid);
      const existingSnap = await docRef.get();
      const existing = existingSnap && existingSnap.exists ? existingSnap.data() : null;

      const record = buildStudentPayload(decoded, body, existing);
      await docRef.set(record, { merge: true });

      return sendJson(res, 200, {
        ok: true,
        student: record
      });
    }

    if (method === 'GET' && pathname === '/api/coa/student/me') {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        throw createAppError('Firebase Bearer token is required.', 401, 'UNAUTHORIZED');
      }
      const token = authHeader.slice(7).trim();
      const decoded = await verifyIncomingFirebaseToken(token);

      const col = getCoaCollection(firebaseAdmin.getFirestore(), COA_COLLECTION);
      const snap = await col.doc(decoded.uid).get();
      if (!snap || !snap.exists) {
        return sendJson(res, 404, {
          ok: false,
          error: 'No COA student profile synced yet.',
          code: 'COA_STUDENT_NOT_FOUND'
        });
      }
      const rawData = snap.data() || {};
      return sendJson(res, 200, {
        ok: true,
        student: {
          uid: decoded.uid,
          ...rawData,
          unlockedModules: normalizeUnlockedModules(rawData.unlockedModules)
        }
      });
    }

    // 1b. Isolated COA Payments (PhonePe via whitelisted Sri Kalaimagal bridge, dedicated coa_payments collection)
    if (method === 'POST' && pathname === '/api/coa/payments/initiate') {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        throw createAppError('Firebase Bearer token is required.', 401, 'UNAUTHORIZED');
      }
      const token = authHeader.slice(7).trim();
      const decoded = await verifyIncomingFirebaseToken(token);
      const body = await readJsonBody(req, 64 * 1024);

      const moduleKey = cleanText(body.moduleKey || body.planId || '', 32).toLowerCase();
      const moduleSpec = COA_MODULES[moduleKey];
      if (!moduleSpec) {
        throw createAppError('Invalid moduleKey. Must be practical, theory, or quiz.', 400, 'INVALID_MODULE_KEY');
      }

      const firestore = firebaseAdmin.getFirestore();
      const stuCol = getCoaCollection(firestore, COA_COLLECTION);
      const stuSnap = await stuCol.doc(decoded.uid).get();
      const stuData = stuSnap && stuSnap.exists ? stuSnap.data() : {};
      const existingUnlocked = normalizeUnlockedModules(stuData && stuData.unlockedModules);
      if (existingUnlocked[moduleKey]) {
        return sendJson(res, 409, {
          ok: false,
          error: `${moduleSpec.label} is already unlocked for your account.`,
          code: 'ALREADY_UNLOCKED',
          unlockedModules: existingUnlocked
        });
      }

      // Strictly enforce server-side pricing — NEVER trust client amount
      const amount = moduleSpec.amount;
      const amountPaise = amount * 100;
      const txnId = generateCoaTxnId();
      const nowIso = new Date().toISOString();
      const email = normalizeEmail(body.email || decoded.email || (stuData && stuData.email) || '');
      const mobile = cleanText(body.mobile || body.mobileNumber || (stuData && stuData.mobile) || '', 20).replace(/[^\d+]/g, '');

      const payDoc = {
        app: 'coa',
        txnId,
        uid: decoded.uid,
        email,
        fullName: cleanText(body.fullName || body.name || decoded.name || (stuData && stuData.fullName) || '', 120),
        mobile,
        moduleKey,
        moduleLabel: moduleSpec.label,
        planId: moduleKey,
        amount,
        amountPaise,
        currency: 'INR',
        status: 'PENDING',
        gateway: 'phonepe',
        createdAt: nowIso,
        updatedAt: nowIso
      };

      const payCol = getCoaCollection(firestore, COA_PAYMENTS_COLLECTION);
      await payCol.doc(txnId).set(payDoc, { merge: true });

      // PhonePe initiates through the whitelisted Sri Kalaimagal bridge (config.phonepeBridgeUrl)
      // and redirects the user cleanly to our standalone Vercel payment-return page
      const kalaimagalBase = String(config.phonepeBridgeUrl || KALAIMAGAL_BASE_URL).replace(/\/+$/, '');
      const backendBase = String(config.appPublicUrl || 'https://typing-thalaiva-backend.onrender.com').replace(/\/+$/, '');
      const redirectUrl = `${COA_RETURN_PAGE_URL}?txnId=${encodeURIComponent(txnId)}&moduleKey=${encodeURIComponent(moduleKey)}`;
      const callbackUrl = `${backendBase}/api/coa/payments/callback`;

      let pgResult = { configured: false, ok: false, redirectUrl: null };
      try {
        pgResult = await initiatePhonePePayment({
          config,
          merchantOrderId: txnId,
          amountPaise,
          studentId: decoded.uid,
          studentPhone: mobile,
          redirectUrl,
          callbackUrl,
          message: `COA Exam DoTE Prep - ${moduleSpec.label}`
        });
      } catch (pgErr) {
        pgResult = { configured: true, ok: false, error: pgErr.message, redirectUrl: null };
      }

      if (pgResult && pgResult.redirectUrl) {
        await payCol.doc(txnId).set({ redirectUrl: pgResult.redirectUrl, updatedAt: new Date().toISOString() }, { merge: true });
      }

      return sendJson(res, 200, {
        ok: true,
        payment: payDoc,
        gateway: {
          configured: Boolean(pgResult.configured),
          initiated: Boolean(pgResult.ok),
          redirectUrl: pgResult.redirectUrl || null,
          returnUrl: redirectUrl,
          bridgeBase: kalaimagalBase,
          error: pgResult.error || null
        }
      });
    }

    if (method === 'POST' && pathname === '/api/coa/payments/callback') {
      const body = await readJsonBody(req, 256 * 1024);
      const rawBase64 = body && typeof body.response === 'string' ? body.response : null;
      const xVerify = req.headers['x-verify'] || '';

      if (rawBase64 && config.phonepeSaltKey) {
        const valid = verifyPhonePeWebhookSignature(rawBase64, xVerify, config.phonepeSaltKey, config.phonepeSaltIndex || '1');
        if (!valid) {
          throw createAppError('Invalid PhonePe webhook signature.', 401, 'INVALID_SIGNATURE');
        }
      }

      let payload = body || {};
      if (rawBase64) {
        try {
          payload = JSON.parse(Buffer.from(rawBase64, 'base64').toString('utf8'));
        } catch {
          throw createAppError('Invalid base64 callback payload.', 400, 'INVALID_CALLBACK_PAYLOAD');
        }
      }

      const dataObj = (payload && payload.data) || payload || {};
      const txnId = cleanText(dataObj.merchantOrderId || dataObj.merchantTransactionId || body.txnId || '', 120);
      if (!txnId || !txnId.startsWith('COA_')) {
        throw createAppError('Valid COA_ transaction ID is required.', 400, 'INVALID_TXN_ID');
      }

      const newStatus = normalizePaymentStatus(dataObj.state || dataObj.code || payload.code || body.status);
      const firestore = firebaseAdmin.getFirestore();
      const payCol = getCoaCollection(firestore, COA_PAYMENTS_COLLECTION);
      const payRef = payCol.doc(txnId);
      const paySnap = await payRef.get();
      if (!paySnap || !paySnap.exists) {
        return sendJson(res, 404, { ok: false, error: 'COA payment not found.', code: 'COA_PAYMENT_NOT_FOUND' });
      }
      const payData = paySnap.data();
      const nowIso = new Date().toISOString();
      await payRef.set({ status: newStatus, updatedAt: nowIso, callbackCode: cleanText(payload.code || dataObj.state || '', 60) }, { merge: true });

      let unlockedModules = null;
      if (newStatus === 'PAID' && payData.uid) {
        const stuCol = getCoaCollection(firestore, COA_COLLECTION);
        const stuRef = stuCol.doc(payData.uid);
        const stuSnap = await stuRef.get();
        const curUnlocked = normalizeUnlockedModules(stuSnap && stuSnap.exists ? stuSnap.data().unlockedModules : null);
        const mKey = cleanText(payData.moduleKey || payData.planId || '', 32).toLowerCase();
        if (COA_MODULES[mKey]) curUnlocked[mKey] = true;
        unlockedModules = curUnlocked;
        await stuRef.set({ unlockedModules: curUnlocked, paymentStatus: 'paid', paidAt: nowIso, lastPaymentTxnId: txnId }, { merge: true });
        if (!payData.receiptEmailSentAt) {
          try {
            const mailRes = await sendCoaPaymentConfirmationEmail({
              config,
              payment: { ...payData, txnId, status: 'PAID', updatedAt: nowIso }
            });
            if (mailRes && mailRes.sent) {
              await payRef.set({ receiptEmailSentAt: nowIso }, { merge: true });
            }
          } catch {
            // Non-fatal
          }
        }
      }

      return sendJson(res, 200, { ok: true, txnId, status: newStatus, ...(unlockedModules ? { unlockedModules } : {}) });
    }

    if (method === 'GET' && pathname.startsWith('/api/coa/payments/status/')) {
      const txnId = decodeURIComponent(pathname.slice('/api/coa/payments/status/'.length)).trim();
      if (!txnId || !txnId.startsWith('COA_')) {
        throw createAppError('Valid COA_ transaction ID is required.', 400, 'INVALID_TXN_ID');
      }
      const firestore = firebaseAdmin.getFirestore();
      const payCol = getCoaCollection(firestore, COA_PAYMENTS_COLLECTION);
      const payRef = payCol.doc(txnId);
      const snap = await payRef.get();
      if (!snap || !snap.exists) {
        return sendJson(res, 404, { ok: false, error: 'COA payment not found.', code: 'COA_PAYMENT_NOT_FOUND' });
      }
      let payment = { txnId, ...snap.data() };
      let unlockedModules = null;
      if (payment.status === 'PENDING' && (config.phonepeClientId || config.phonepeSaltKey || config.phonepeBridgeUrl)) {
        try {
          const check = await checkPhonePeOrderStatus({ config, merchantOrderId: txnId });
          const checkedState = normalizePaymentStatus((check && (check.status || check.state || check.code)) || '');
          if (checkedState !== 'PENDING') {
            const nowIso = new Date().toISOString();
            await payRef.set({ status: checkedState, updatedAt: nowIso }, { merge: true });
            payment = { ...payment, status: checkedState, updatedAt: nowIso };
          }
        } catch {
          // Keep stored status if gateway check is temporarily unreachable
        }
      }
      if (payment.status === 'PAID' && payment.uid) {
        const stuCol = getCoaCollection(firestore, COA_COLLECTION);
        const stuRef = stuCol.doc(payment.uid);
        const stuSnap = await stuRef.get();
        const curUnlocked = normalizeUnlockedModules(stuSnap && stuSnap.exists ? stuSnap.data().unlockedModules : null);
        const mKey = cleanText(payment.moduleKey || payment.planId || '', 32).toLowerCase();
        if (COA_MODULES[mKey] && !curUnlocked[mKey]) {
          curUnlocked[mKey] = true;
          await stuRef.set({ unlockedModules: curUnlocked, paymentStatus: 'paid', paidAt: payment.updatedAt || new Date().toISOString(), lastPaymentTxnId: txnId }, { merge: true });
        }
        unlockedModules = curUnlocked;
        if (!payment.receiptEmailSentAt) {
          try {
            const mailRes = await sendCoaPaymentConfirmationEmail({
              config,
              payment: { ...payment, txnId, status: 'PAID' }
            });
            if (mailRes && mailRes.sent) {
              const sentAt = new Date().toISOString();
              await payRef.set({ receiptEmailSentAt: sentAt }, { merge: true });
              payment = { ...payment, receiptEmailSentAt: sentAt };
            }
          } catch {
            // Non-fatal
          }
        }
      }
      return sendJson(res, 200, { ok: true, payment, ...(unlockedModules ? { unlockedModules } : {}) });
    }

    // 2. Admin Portal Backend Endpoints (/api/admin/coa/*)
    if (pathname.startsWith('/api/admin/coa/')) {
      await requireAdmin(req);

      if (method === 'POST' && pathname === '/api/admin/coa/email/test') {
        const admins = getAdminAlertEmails();
        const primaryTo = admins[0] || 'nishanthnarayanaoff@gmail.com';
        const nowIso = new Date().toISOString();
        const out = { typing: null, coa: null };
        try {
          out.typing = await sendPaymentConfirmationEmail({
            config,
            student: { name: 'Sample Student (TEST)', email: primaryTo },
            purchase: {
              id: `TEST_TYP_${Date.now()}`,
              paymentStatus: 'verified',
              courseTitle: 'English Junior Typewriting (SAMPLE TEST)',
              finalAmount: 149,
              orderId: `TEST_ORD_${Date.now()}`,
              transactionRef: 'SAMPLE_PHONEPE_REF',
              verifiedAt: nowIso
            },
            enrollment: { id: 'SAMPLE_ENR_001' }
          });
        } catch (err) {
          out.typing = { sent: false, error: err.message };
        }
        try {
          out.coa = await sendCoaPaymentConfirmationEmail({
            config,
            payment: {
              txnId: `COA_TEST_${Date.now()}`,
              email: primaryTo,
              fullName: 'Sample Student (TEST)',
              amount: 299,
              status: 'PAID',
              planId: 'coa_full_access (SAMPLE TEST)',
              updatedAt: nowIso
            }
          });
        } catch (err) {
          out.coa = { sent: false, error: err.message };
        }
        return sendJson(res, 200, { ok: true, recipients: admins, results: out });
      }

      if (method === 'GET' && pathname === '/api/admin/coa/overview') {
        const students = await listAllCoaStudents(firebaseAdmin.getFirestore());
        return sendJson(res, 200, {
          ok: true,
          overview: buildOverview(students)
        });
      }

      if (method === 'GET' && pathname === '/api/admin/coa/students') {
        const students = await listAllCoaStudents(firebaseAdmin.getFirestore());
        const q = String(searchParams.get('search') || '').trim().toLowerCase();
        const sortBy = String(searchParams.get('sort') || 'lastActiveAt').trim();
        const order = String(searchParams.get('order') || 'desc').trim().toLowerCase() === 'asc' ? 1 : -1;

        const filtered = q
          ? students.filter(s =>
              [s.fullName, s.email, s.mobile, s.area]
                .some(v => String(v || '').toLowerCase().includes(q))
            )
          : students;

        const allowedSorts = new Set(['lastActiveAt', 'totalBestMarks', 'quizzesCompleted']);
        const key = allowedSorts.has(sortBy) ? sortBy : 'lastActiveAt';

        filtered.sort((a, b) => {
          if (key === 'lastActiveAt') {
            return ((Date.parse(a.lastActiveAt || '') || 0) - (Date.parse(b.lastActiveAt || '') || 0)) * order;
          }
          return (Number(a[key] || 0) - Number(b[key] || 0)) * order;
        });

        const mapped = filtered.map(s => {
          const expMs = s.expiresAt ? Date.parse(s.expiresAt) : NaN;
          const isExpired = Number.isFinite(expMs) && expMs < Date.now();
          return {
            uid: s.uid,
            fullName: s.fullName || '',
            email: s.email || '',
            area: s.area || '',
            mobile: s.mobile || '',
            quizzesCompleted: Number(s.quizzesCompleted || 0),
            totalBestMarks: Number(s.totalBestMarks || 0),
            overallAccuracy: Number(s.overallAccuracy || 0),
            strongestUnit: s.strongestUnit || null,
            weakestUnit: s.weakestUnit || null,
            currentStreak: Number(s.currentStreak || 0),
            lastActiveAt: s.lastActiveAt || null,
            paymentStatus: s.paymentStatus || 'free',
            unlockedModules: normalizeUnlockedModules(s.unlockedModules),
            expiresAt: s.expiresAt || null,
            isExpired
          };
        });

        const paged = paginateList(mapped, searchParams, 25);
        return sendJson(res, 200, {
          ok: true,
          students: paged.items,
          pagination: paged.pagination
        });
      }

      if (method === 'GET' && pathname === '/api/admin/coa/payments') {
        const allPayments = await listAllCoaDocs(firebaseAdmin.getFirestore(), COA_PAYMENTS_COLLECTION);
        const q = String(searchParams.get('search') || '').trim().toLowerCase();
        const statusFilter = String(searchParams.get('status') || '').trim().toUpperCase();

        let totalRevenue = 0;
        let paidCount = 0;
        let pendingCount = 0;
        let failedCount = 0;

        for (const p of allPayments) {
          const st = normalizePaymentStatus(p.status);
          if (st === 'PAID') {
            paidCount += 1;
            totalRevenue += Number(p.amount || 0);
          } else if (st === 'FAILED') {
            failedCount += 1;
          } else {
            pendingCount += 1;
          }
        }

        const filtered = allPayments
          .filter(p => {
            if (statusFilter && normalizePaymentStatus(p.status) !== statusFilter) return false;
            if (!q) return true;
            return [p.txnId, p.email, p.fullName, p.mobile, p.uid]
              .some(v => String(v || '').toLowerCase().includes(q));
          })
          .sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0));

        const paged = paginateList(filtered, searchParams, 25);
        return sendJson(res, 200, {
          ok: true,
          summary: { totalRevenue, paidCount, pendingCount, failedCount, totalCount: allPayments.length },
          payments: paged.items,
          pagination: paged.pagination
        });
      }

      if (method === 'PATCH' && pathname.startsWith('/api/admin/coa/students/') && pathname.endsWith('/expiry')) {
        const uid = decodeURIComponent(
          pathname.slice('/api/admin/coa/students/'.length, -'/expiry'.length)
        ).trim();
        if (!uid) {
          throw createAppError('Student UID is required.', 400, 'INVALID_UID');
        }
        const body = await readJsonBody(req, 16 * 1024);
        let expiresAt = null;
        if (body && body.expiresAt && !body.clear) {
          const raw = String(body.expiresAt).trim();
          const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T23:59:59.999Z` : raw;
          const parsed = new Date(normalized);
          if (Number.isNaN(parsed.getTime())) {
            throw createAppError('Invalid expiry date format. Use YYYY-MM-DD or ISO date.', 400, 'INVALID_EXPIRY_DATE');
          }
          expiresAt = parsed.toISOString();
        }
        const col = getCoaCollection(firebaseAdmin.getFirestore(), COA_COLLECTION);
        const docRef = col.doc(uid);
        const snap = await docRef.get();
        if (!snap || !snap.exists) {
          return sendJson(res, 404, {
            ok: false,
            error: 'COA student not found.',
            code: 'COA_STUDENT_NOT_FOUND'
          });
        }
        await docRef.set({ expiresAt, expiryUpdatedAt: new Date().toISOString() }, { merge: true });
        const expMs = expiresAt ? Date.parse(expiresAt) : NaN;
        const isExpired = Number.isFinite(expMs) && expMs < Date.now();
        return sendJson(res, 200, { ok: true, uid, expiresAt, isExpired });
      }

      if (method === 'DELETE' && pathname.startsWith('/api/admin/coa/students/')) {
        const uid = decodeURIComponent(pathname.slice('/api/admin/coa/students/'.length)).trim();
        if (!uid) {
          throw createAppError('Student UID is required.', 400, 'INVALID_UID');
        }
        const col = getCoaCollection(firebaseAdmin.getFirestore(), COA_COLLECTION);
        const docRef = col.doc(uid);
        const snap = await docRef.get();
        if (!snap || !snap.exists) {
          return sendJson(res, 404, {
            ok: false,
            error: 'COA student not found.',
            code: 'COA_STUDENT_NOT_FOUND'
          });
        }
        await docRef.delete();
        return sendJson(res, 200, {
          ok: true,
          deletedUid: uid
        });
      }

      if (method === 'GET' && pathname.startsWith('/api/admin/coa/students/')) {
        const uid = decodeURIComponent(pathname.slice('/api/admin/coa/students/'.length)).trim();
        if (!uid) {
          throw createAppError('Student UID is required.', 400, 'INVALID_UID');
        }
        const col = getCoaCollection(firebaseAdmin.getFirestore());
        const snap = await col.doc(uid).get();
        if (!snap || !snap.exists) {
          return sendJson(res, 404, {
            ok: false,
            error: 'COA student not found.',
            code: 'COA_STUDENT_NOT_FOUND'
          });
        }
        const data = { uid: snap.id, ...snap.data() };
        const quizBreakdown = Object.entries(data.quizScores || {})
          .map(([quizId, rec]) => ({ quizId, ...rec }))
          .sort((a, b) => (Date.parse(b.lastAttemptedAt || '') || 0) - (Date.parse(a.lastAttemptedAt || '') || 0));

        return sendJson(res, 200, {
          ok: true,
          student: data,
          quizBreakdown,
          unitBreakdown: data.unitStats || {},
          mistakeSummary: {
            totalTracked: Array.isArray(data.topMistakes) ? data.topMistakes.length : 0,
            topMistakes: Array.isArray(data.topMistakes) ? data.topMistakes : []
          }
        });
      }

      return sendJson(res, 404, { error: 'COA admin route not found.', code: 'NOT_FOUND' });
    }

    return false;
  };
}

module.exports = {
  COA_COLLECTION,
  COA_PAYMENTS_COLLECTION,
  COA_MODULES,
  KALAIMAGAL_BASE_URL,
  createCoaRouteHandler,
  buildStudentPayload,
  buildOverview
};
