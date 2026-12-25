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
  complete_pass: {
    key: 'complete_pass',
    label: 'All-in-One COA Mastery Pass',
    amount: 149,
    allowedUpgradeAmounts: [100, 50],
    unlocks: ['practical', 'theory', 'quiz', 'theory_quiz_combo', 'complete_pass']
  },
  theory_quiz_combo: {
    key: 'theory_quiz_combo',
    label: 'COA Theory Reading + Complete Quiz Combo',
    amount: 99,
    upgradeFromQuizAmount: 50,
    allowedUpgradeAmounts: [50],
    unlocks: ['theory', 'quiz', 'theory_quiz_combo']
  },
  quiz: {
    key: 'quiz',
    label: 'COA Complete Quiz Pack Only',
    amount: 49,
    unlocks: ['quiz']
  },
  practical: {
    key: 'practical',
    label: 'COA Practical Book',
    amount: 99,
    unlocks: ['practical']
  }
};
const MAX_QUIZ_ENTRIES = 500;
const MAX_MISTAKES = 50;
const WEB_HANDOFF_TTL_MS = 60_000;
const MAX_WEB_HANDOFF_ENTRIES = 500;
const webHandoffCodes = new Map();

function cleanupExpiredHandoffCodes() {
  const now = Date.now();
  for (const [k, v] of webHandoffCodes.entries()) {
    if (!v || v.expiresAt <= now) {
      webHandoffCodes.delete(k);
    }
  }
  while (webHandoffCodes.size > MAX_WEB_HANDOFF_ENTRIES) {
    const oldest = webHandoffCodes.keys().next().value;
    if (!oldest) break;
    webHandoffCodes.delete(oldest);
  }
}

function normalizeUnlockedModules(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const isAll = Boolean(obj.complete_pass);
  const practical = Boolean(obj.practical || isAll);
  const theory = Boolean(obj.theory || obj.theory_quiz_combo || isAll);
  const quiz = Boolean(obj.quiz || obj.theory_quiz_combo || isAll);
  const combo = Boolean(obj.theory_quiz_combo || (theory && quiz));
  const complete_pass = Boolean(isAll || (practical && theory && quiz));
  return {
    practical,
    theory,
    quiz,
    theory_quiz_combo: combo,
    complete_pass
  };
}

function normalizeCompletedTheorySubtopics(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  for (const item of raw) {
    const id = cleanText(item, 32).toUpperCase();
    if (id && /^U[1-7]-ST\d+$/.test(id)) seen.add(id);
  }
  return [...seen].sort();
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

  // Non-regressing unitStats merge: never let a stale/empty client wipe higher cloud progress
  const incomingUnits = normalizeUnitStats(body.unitStats);
  const existingUnits = existing && existing.unitStats && typeof existing.unitStats === 'object' ? existing.unitStats : {};
  const unitStats = { ...existingUnits };
  for (const [uk, incU] of Object.entries(incomingUnits)) {
    const prevU = existingUnits[uk];
    if (!prevU || incU.total >= (prevU.total || 0) || incU.attempts >= (prevU.attempts || 0)) {
      const mergedEarned = Math.max(prevU ? (prevU.earned || 0) : 0, incU.earned || 0);
      const mergedTotal = Math.max(prevU ? (prevU.total || 0) : 0, incU.total || 0);
      const mergedAttempts = Math.max(prevU ? (prevU.attempts || 0) : 0, incU.attempts || 0);
      unitStats[uk] = {
        earned: mergedEarned,
        total: mergedTotal,
        attempts: mergedAttempts,
        completed: Math.max(prevU ? (prevU.completed || 0) : 0, incU.completed || 0),
        accuracy: mergedTotal > 0 ? Math.round((mergedEarned / mergedTotal) * 100) : 0
      };
    }
  }

  // Preserve existing mistakes when a fresh reinstall sends an empty array
  const existingMistakes = existing && Array.isArray(existing.topMistakes) ? existing.topMistakes : [];
  const rawIncomingMistakes = body.topMistakes !== undefined ? body.topMistakes : body.mistakes;
  const incomingMistakes = rawIncomingMistakes !== undefined ? normalizeTopMistakes(rawIncomingMistakes) : null;
  const topMistakes =
    incomingMistakes === null
      ? existingMistakes
      : (incomingMistakes.length === 0 && existingMistakes.length > 0 && !body.clearMistakes
        ? existingMistakes
        : incomingMistakes);

  const quizEntries = Object.values(quizScores);
  const quizzesCompleted = quizEntries.length;
  const totalQuizzesAttempted = quizEntries.reduce((s, q) => s + (q.attempts || 1), 0);
  const totalBestMarks = quizEntries.reduce((s, q) => s + (q.bestScore || 0), 0);
  const totalPossibleMarks = quizEntries.reduce((s, q) => s + (q.maxMarks || 0), 0);
  const overallAccuracy = totalPossibleMarks > 0 ? Math.round((totalBestMarks / totalPossibleMarks) * 100) : 0;

  const { strongestUnit, weakestUnit } = computeUnitStrengths(unitStats);

  const streakObj = body.streak && typeof body.streak === 'object' ? body.streak : {};
  const existingBestStreak = Math.max(0, Number((existing && existing.bestStreak) || 0));
  const incomingCurrentStreak = Math.max(
    0,
    Math.round(toSafeNum(body.currentStreak !== undefined ? body.currentStreak : streakObj.current, (existing && existing.currentStreak) || 0, 0, 3650))
  );
  const incomingBestStreak = Math.max(
    incomingCurrentStreak,
    Math.round(toSafeNum(body.bestStreak !== undefined ? body.bestStreak : streakObj.best, existingBestStreak, 0, 3650))
  );
  const currentStreak = incomingCurrentStreak;
  const bestStreak = Math.max(existingBestStreak, incomingBestStreak);
  const incomingLastDate = cleanText(body.lastStudyDate || streakObj.lastStudyDate || '', 16);
  const existingLastDate = cleanText((existing && existing.lastStudyDate) || '', 16);
  const lastStudyDate =
    incomingLastDate && /^\d{4}-\d{2}-\d{2}$/.test(incomingLastDate)
      ? (!existingLastDate || incomingLastDate >= existingLastDate ? incomingLastDate : existingLastDate)
      : (existingLastDate || null);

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
    lastStudyDate,
    strongestUnit: cleanText(body.strongestUnit, 16) || strongestUnit,
    weakestUnit: cleanText(body.weakestUnit, 16) || weakestUnit,
    // TAMPER PROTECTION: unlockedModules & paymentStatus are ONLY updated by verified PhonePe payments or admin
    unlockedModules: normalizeUnlockedModules(existing && existing.unlockedModules),
    paymentStatus: (existing && existing.paymentStatus) || 'free',
    completedTheorySubtopics: normalizeCompletedTheorySubtopics([
      ...((existing && Array.isArray(existing.completedTheorySubtopics)) ? existing.completedTheorySubtopics : []),
      ...(Array.isArray(body.completedTheorySubtopics) ? body.completedTheorySubtopics : [])
    ]),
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
  if (['FAILED', 'PAYMENT_ERROR', 'PAYMENT_DECLINED', 'ERROR', 'USER_CANCELLED', 'CANCELLED', 'CANCELED', 'TIMED_OUT', 'TIMEOUT', 'EXPIRED'].includes(s)) return 'FAILED';
  return 'PENDING';
}

function constantTimeEquals(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || !sb) return false;
  const ba = Buffer.from(sa, 'utf8');
  const bb = Buffer.from(sb, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function verifyCoaCallbackAuth(req, rawBase64, config = {}) {
  const xVerify = String(req.headers['x-verify'] || '').trim();
  const bridgeSecretHeader = String(req.headers['x-tt-bridge-secret'] || '').trim();
  const hasSalt = Boolean(config.phonepeSaltKey);
  const hasBridge = Boolean(config.phonepeBridgeSecret);

  if (rawBase64 && hasSalt && xVerify) {
    if (verifyPhonePeWebhookSignature(rawBase64, xVerify, config.phonepeSaltKey, config.phonepeSaltIndex || '1')) {
      return { valid: true, method: 'phonepe_x_verify' };
    }
    return { valid: false, reason: 'invalid_x_verify' };
  }
  if (hasBridge && bridgeSecretHeader) {
    if (constantTimeEquals(bridgeSecretHeader, config.phonepeBridgeSecret)) {
      return { valid: true, method: 'bridge_secret' };
    }
    return { valid: false, reason: 'invalid_bridge_secret' };
  }
  // Reject all unsigned / unverified callbacks
  return { valid: false, reason: hasSalt || hasBridge ? 'missing_signature' : 'no_verification_secret_configured' };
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
  paginateList,
  initiatePaymentFn = initiatePhonePePayment,
  checkOrderStatusFn = checkPhonePeOrderStatus,
  sendCoaEmailFn = sendCoaPaymentConfirmationEmail
}) {
  async function verifyAndSettleCoaPayment({ firestore, payRef, txnId, payData }) {
    const nowIso = new Date().toISOString();
    const mKey = cleanText(payData.moduleKey || payData.planId || '', 32).toLowerCase();
    const moduleSpec = COA_MODULES[mKey];
    const upgradeAmounts = moduleSpec && Array.isArray(moduleSpec.allowedUpgradeAmounts)
      ? moduleSpec.allowedUpgradeAmounts
      : (moduleSpec && moduleSpec.upgradeFromQuizAmount ? [moduleSpec.upgradeFromQuizAmount] : []);
    const allowedPaise = moduleSpec
      ? [moduleSpec.amount * 100, ...upgradeAmounts.map((v) => v * 100)]
      : [];
    const storedPaise = Number(payData.amountPaise || (payData.amount ? Number(payData.amount) * 100 : 0));
    const expectedPaise =
      moduleSpec && allowedPaise.includes(storedPaise)
        ? storedPaise
        : (moduleSpec ? moduleSpec.amount * 100 : storedPaise);

    // Already verified PAID — strictly idempotent (never duplicate email or re-unlock an expired account)
    if (payData.status === 'PAID' && payData.verifiedAt) {
      const stuRef = getCoaCollection(firestore, COA_COLLECTION).doc(payData.uid);
      const stuSnap = await stuRef.get();
      const stuRaw = stuSnap && stuSnap.exists ? stuSnap.data() : {};
      const effExpiry = stuRaw.accessExpiresAt || stuRaw.expiresAt || null;
      const expMs = effExpiry ? Date.parse(effExpiry) : NaN;
      const isExpired = Number.isFinite(expMs) && expMs < Date.now();
      if (isExpired) {
        return {
          verified: true,
          status: 'PAID',
          unlocked: false,
          isExpired: true,
          unlockedModules: { practical: false, theory: false, quiz: false, theory_quiz_combo: false, complete_pass: false },
          amountMismatch: false,
          message: 'Previous course access has expired. Your study history is safely preserved — renew anytime to continue.'
        };
      }
      const curUnlocked = normalizeUnlockedModules(stuRaw.unlockedModules);
      const unlockKeys = moduleSpec ? moduleSpec.unlocks : [];
      let changed = false;
      for (const uk of unlockKeys) {
        if (!curUnlocked[uk]) {
          curUnlocked[uk] = true;
          changed = true;
        }
      }
      if (changed) {
        await stuRef.set({ unlockedModules: normalizeUnlockedModules(curUnlocked), paymentStatus: 'paid', paidAt: payData.verifiedAt, lastPaymentTxnId: txnId }, { merge: true });
      }
      return { verified: true, status: 'PAID', unlocked: Boolean(moduleSpec), unlockedModules: normalizeUnlockedModules(curUnlocked), amountMismatch: false, message: 'Payment already verified.' };
    }

    // Already terminally FAILED
    if (payData.status === 'FAILED') {
      return { verified: false, status: 'FAILED', unlocked: false, unlockedModules: null, amountMismatch: false, message: 'Payment failed or was cancelled.' };
    }

    // Mandatory server-to-server verification with PhonePe
    let check = null;
    try {
      check = await checkOrderStatusFn({ config, merchantOrderId: txnId });
    } catch (err) {
      return {
        verified: false,
        status: 'PENDING',
        unlocked: false,
        unlockedModules: null,
        amountMismatch: false,
        message: 'Payment verification is in progress. Please tap Recheck Status in a moment — do not pay twice.',
        reason: err && err.message ? err.message : 'gateway_unreachable'
      };
    }

    if (!check || check.blocked || !check.configured) {
      return {
        verified: false,
        status: 'PENDING',
        unlocked: false,
        unlockedModules: null,
        amountMismatch: false,
        message: 'Payment verification is in progress. Please tap Recheck Status in a moment — do not pay twice.',
        reason: (check && check.code) || 'gateway_unverified'
      };
    }

    const liveState = normalizePaymentStatus(check.status || check.state || check.code);
    if (liveState === 'FAILED') {
      await payRef.set({ status: 'FAILED', gatewayCode: cleanText(check.code || 'FAILED', 60), updatedAt: nowIso }, { merge: true });
      return { verified: false, status: 'FAILED', unlocked: false, unlockedModules: null, amountMismatch: false, message: 'Payment was cancelled — no course was unlocked. Try again anytime.' };
    }
    if (liveState !== 'PAID') {
      return {
        verified: false,
        status: 'PENDING',
        unlocked: false,
        unlockedModules: null,
        amountMismatch: false,
        message: 'Payment verification is in progress. Please tap Recheck Status in a moment — do not pay twice.'
      };
    }

    // Strict fail-closed amount check in paise before unlocking
    const paidPaise = check.amountPaise !== undefined && check.amountPaise !== null ? Number(check.amountPaise) : null;
    if (paidPaise === null || !Number.isFinite(paidPaise) || paidPaise <= 0) {
      return {
        verified: false,
        status: 'PENDING',
        code: 'AMOUNT_UNVERIFIED',
        unlocked: false,
        unlockedModules: null,
        amountMismatch: false,
        message: 'Payment verification is in progress. Please tap Recheck Status in a moment — do not pay twice.'
      };
    }
    if (expectedPaise > 0 && paidPaise !== expectedPaise) {
      await payRef.set({ status: 'FAILED', failureReason: 'AMOUNT_MISMATCH', expectedPaise, receivedPaise: paidPaise, updatedAt: nowIso }, { merge: true });
      return {
        verified: false,
        status: 'FAILED',
        code: 'AMOUNT_MISMATCH',
        unlocked: false,
        unlockedModules: null,
        amountMismatch: true,
        message: 'Payment amount mismatch detected. Access was not unlocked — please contact support.'
      };
    }

    // Verified PAID — persist payment, unlock module, send email exactly once
    await payRef.set({
      status: 'PAID',
      verifiedAt: nowIso,
      gatewayTxnId: cleanText(check.gatewayTxnId || '', 120),
      gatewayCode: cleanText(check.code || 'COMPLETED', 60),
      updatedAt: nowIso
    }, { merge: true });

    let unlockedModules = null;
    if (payData.uid) {
      const stuRef = getCoaCollection(firestore, COA_COLLECTION).doc(payData.uid);
      const stuSnap = await stuRef.get();
      const curUnlocked = normalizeUnlockedModules(stuSnap && stuSnap.exists ? stuSnap.data().unlockedModules : null);
      if (moduleSpec) {
        for (const uk of moduleSpec.unlocks) {
          curUnlocked[uk] = true;
        }
      }
      unlockedModules = normalizeUnlockedModules(curUnlocked);
      // Upon verified payment / repurchase after expiry, clear any stale expired flag while preserving 100% of learning history
      await stuRef.set({
        unlockedModules,
        paymentStatus: 'paid',
        paidAt: nowIso,
        lastPaymentTxnId: txnId,
        expiresAt: null,
        accessExpiresAt: null
      }, { merge: true });
    }

    if (!payData.receiptEmailSentAt) {
      try {
        const mailRes = await sendCoaEmailFn({
          config,
          payment: { ...payData, txnId, status: 'PAID', updatedAt: nowIso }
        });
        if (mailRes && mailRes.sent) {
          await payRef.set({ receiptEmailSentAt: nowIso }, { merge: true });
        }
      } catch {
        // Non-fatal: email error must never block unlocking
      }
    }

    return {
      verified: true,
      status: 'PAID',
      unlocked: Boolean(moduleSpec),
      unlockedModules,
      amountMismatch: false,
      message: 'Payment verified successfully!'
    };
  }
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
      const effExpiry = rawData.accessExpiresAt || rawData.expiresAt || null;
      const expMs = effExpiry ? Date.parse(effExpiry) : NaN;
      const isExpired = Number.isFinite(expMs) && expMs < Date.now();
      const effectiveUnlockedModules = isExpired
        ? { practical: false, theory: false, quiz: false, theory_quiz_combo: false, complete_pass: false }
        : normalizeUnlockedModules(rawData.unlockedModules);
      return sendJson(res, 200, {
        ok: true,
        student: {
          uid: decoded.uid,
          ...rawData,
          accessExpiresAt: effExpiry,
          isExpired,
          // Course expiry revokes active access cleanly while preserving 100% of learning history!
          unlockedModules: effectiveUnlockedModules
        }
      });
    }

    // 1a. Secure 60-second single-use App -> Browser Auto-Login Handoff
    if (method === 'POST' && pathname === '/api/coa/auth/web-handoff') {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        throw createAppError('Firebase Bearer token is required.', 401, 'UNAUTHORIZED');
      }
      const token = authHeader.slice(7).trim();
      const decoded = await verifyIncomingFirebaseToken(token);
      cleanupExpiredHandoffCodes();
      const code = crypto.randomBytes(32).toString('hex');
      webHandoffCodes.set(code, {
        uid: decoded.uid,
        email: normalizeEmail(decoded.email || ''),
        expiresAt: Date.now() + WEB_HANDOFF_TTL_MS
      });
      return sendJson(res, 200, {
        ok: true,
        code,
        expiresInSeconds: 60
      });
    }

    if (method === 'POST' && pathname === '/api/coa/auth/exchange-handoff') {
      const body = await readJsonBody(req, 16 * 1024);
      const code = cleanText(body && body.code, 128).toLowerCase();
      cleanupExpiredHandoffCodes();
      const entry = code ? webHandoffCodes.get(code) : null;
      // Strictly single-use: delete immediately on lookup
      if (code) webHandoffCodes.delete(code);
      if (!entry || !entry.uid || entry.expiresAt <= Date.now()) {
        return sendJson(res, 401, {
          ok: false,
          error: 'Handoff expired. Please sign in with Google.',
          code: 'HANDOFF_EXPIRED'
        });
      }
      const customToken = await firebaseAdmin.getAuth().createCustomToken(entry.uid);
      return sendJson(res, 200, {
        ok: true,
        customToken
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
        throw createAppError('Invalid moduleKey. Must be complete_pass, theory_quiz_combo, quiz, or practical.', 400, 'INVALID_MODULE_KEY');
      }

      const firestore = firebaseAdmin.getFirestore();
      const stuCol = getCoaCollection(firestore, COA_COLLECTION);
      const stuSnap = await stuCol.doc(decoded.uid).get();
      const stuData = stuSnap && stuSnap.exists ? stuSnap.data() : {};
      const stuExpiry = (stuData && (stuData.accessExpiresAt || stuData.expiresAt)) || null;
      const stuExpMs = stuExpiry ? Date.parse(stuExpiry) : NaN;
      const stuIsExpired = Number.isFinite(stuExpMs) && stuExpMs < Date.now();
      // If course is expired, treat effective unlocked as false so student can validly repurchase & restore access!
      const existingUnlocked = stuIsExpired
        ? { practical: false, theory: false, quiz: false, theory_quiz_combo: false, complete_pass: false }
        : normalizeUnlockedModules(stuData && stuData.unlockedModules);
      if (
        (moduleKey === 'complete_pass' && existingUnlocked.complete_pass) ||
        (moduleKey === 'theory_quiz_combo' && existingUnlocked.theory && existingUnlocked.quiz) ||
        (moduleKey === 'quiz' && existingUnlocked.quiz) ||
        (moduleKey === 'practical' && existingUnlocked.practical)
      ) {
        return sendJson(res, 409, {
          ok: false,
          error: `${moduleSpec.label} is already unlocked for your account.`,
          code: 'ALREADY_UNLOCKED',
          unlockedModules: existingUnlocked
        });
      }

      // Strictly enforce server-side pricing — NEVER trust client amount
      // Smart Upgrade Rules:
      // - complete_pass: ₹149 (new), ₹50 if student owns practical (₹99) OR theory+quiz combo (₹99), ₹100 if student owns quiz only (₹49)
      // - theory_quiz_combo: ₹99 (new), ₹50 if student owns quiz only (₹49)
      let amount = moduleSpec.amount;
      let isUpgrade = false;
      let moduleLabel = moduleSpec.label;
      if (moduleKey === 'complete_pass') {
        if (existingUnlocked.practical || (existingUnlocked.theory && existingUnlocked.quiz)) {
          amount = 50;
          isUpgrade = true;
          moduleLabel = 'Upgrade to All-in-One COA Mastery Pass';
        } else if (existingUnlocked.quiz) {
          amount = 100;
          isUpgrade = true;
          moduleLabel = 'Upgrade to All-in-One COA Mastery Pass';
        }
      } else if (moduleKey === 'theory_quiz_combo' && existingUnlocked.quiz && !existingUnlocked.theory) {
        amount = moduleSpec.upgradeFromQuizAmount;
        isUpgrade = true;
        moduleLabel = 'Upgrade to Theory Notes + FREE PDF (Combo)';
      }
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
        moduleLabel,
        isUpgrade,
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
        pgResult = await initiatePaymentFn({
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

      // STRICT cryptographic signature / bridge secret check — reject unsigned/forged callbacks
      const authCheck = verifyCoaCallbackAuth(req, rawBase64, config);
      if (!authCheck.valid) {
        throw createAppError('Unauthorized or forged payment callback rejected.', 401, 'INVALID_SIGNATURE');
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

      const firestore = firebaseAdmin.getFirestore();
      const payRef = getCoaCollection(firestore, COA_PAYMENTS_COLLECTION).doc(txnId);
      const paySnap = await payRef.get();
      if (!paySnap || !paySnap.exists) {
        return sendJson(res, 404, { ok: false, error: 'COA payment not found.', code: 'COA_PAYMENT_NOT_FOUND' });
      }
      const payData = paySnap.data();

      // Mandatory server-to-server verification — NEVER trust callback body status alone
      const settled = await verifyAndSettleCoaPayment({ firestore, payRef, txnId, payData });
      return sendJson(res, settled.amountMismatch ? 409 : 200, {
        ok: !settled.amountMismatch,
        txnId,
        verified: settled.verified,
        status: settled.status,
        unlocked: settled.unlocked,
        ...(settled.code ? { code: settled.code } : {}),
        message: settled.message,
        ...(settled.unlockedModules ? { unlockedModules: settled.unlockedModules } : {})
      });
    }

    if (method === 'GET' && pathname.startsWith('/api/coa/payments/status/')) {
      const txnId = decodeURIComponent(pathname.slice('/api/coa/payments/status/'.length)).trim();
      if (!txnId || !txnId.startsWith('COA_')) {
        throw createAppError('Valid COA_ transaction ID is required.', 400, 'INVALID_TXN_ID');
      }
      const firestore = firebaseAdmin.getFirestore();
      const payRef = getCoaCollection(firestore, COA_PAYMENTS_COLLECTION).doc(txnId);
      const snap = await payRef.get();
      if (!snap || !snap.exists) {
        return sendJson(res, 404, { ok: false, error: 'COA payment not found.', code: 'COA_PAYMENT_NOT_FOUND' });
      }
      const payData = snap.data() || {};

      // Check optional authenticated ownership before exposing unlockedModules
      let callerUid = null;
      const authHeader = req.headers.authorization || '';
      if (authHeader.startsWith('Bearer ')) {
        try {
          const decoded = await verifyIncomingFirebaseToken(authHeader.slice(7).trim());
          callerUid = decoded && decoded.uid ? decoded.uid : null;
        } catch {
          callerUid = null;
        }
      }
      const isOwner = Boolean(callerUid && payData.uid && callerUid === payData.uid);

      const settled = await verifyAndSettleCoaPayment({ firestore, payRef, txnId, payData });
      const mKey = cleanText(payData.moduleKey || payData.planId || '', 32).toLowerCase();
      const moduleSpec = COA_MODULES[mKey];

      // Zero PII leak: NEVER expose email, mobile, fullName, or uid to unauthenticated callers
      const safePayment = {
        txnId,
        moduleKey: mKey,
        moduleLabel: moduleSpec ? moduleSpec.label : (payData.moduleLabel || 'COA Course'),
        amount: Number(payData.amount || (moduleSpec ? moduleSpec.amount : 0)),
        status: settled.status,
        verified: settled.verified,
        unlocked: settled.unlocked
      };

      return sendJson(res, 200, {
        ok: true,
        txnId,
        moduleKey: mKey,
        status: settled.status,
        verified: settled.verified,
        unlocked: settled.unlocked,
        ...(settled.code ? { code: settled.code } : {}),
        message: settled.message,
        payment: safePayment,
        ...(isOwner && settled.unlockedModules ? { unlockedModules: settled.unlockedModules } : {})
      });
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
          const effExpiry = s.accessExpiresAt || s.expiresAt || null;
          const expMs = effExpiry ? Date.parse(effExpiry) : NaN;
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
            expiresAt: effExpiry,
            accessExpiresAt: effExpiry,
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

      // COA APP: BULK SET EXPIRY DATE (strictly coa_students; supports setting date or clearing to null)
      if (method === 'POST' && pathname === '/api/admin/coa/students/bulk-expiry') {
        const body = await readJsonBody(req, 64 * 1024);
        const rawUids = Array.isArray(body && body.uids) ? body.uids : [];
        const uids = [...new Set(rawUids.map(u => String(u || '').trim()).filter(Boolean))].slice(0, 500);
        if (!uids.length) {
          throw createAppError('uids must be a non-empty array.', 400, 'INVALID_UIDS');
        }
        const clearFlag = Boolean(body && body.clear) || (body && (body.expiryDate === null || body.expiresAt === null));
        const rawDate = body ? String(body.expiryDate ?? body.expiresAt ?? '').trim() : '';
        let expiresAt = null;
        if (!clearFlag) {
          if (!rawDate) {
            throw createAppError('expiryDate is required (YYYY-MM-DD or ISO date) or null to clear.', 400, 'MISSING_EXPIRY');
          }
          const normalized = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? `${rawDate}T23:59:59+05:30` : rawDate;
          const parsed = new Date(normalized);
          if (Number.isNaN(parsed.getTime())) {
            throw createAppError('Invalid expiry date format. Use YYYY-MM-DD or ISO date.', 400, 'INVALID_EXPIRY_DATE');
          }
          expiresAt = parsed.toISOString();
        }
        const col = getCoaCollection(firebaseAdmin.getFirestore(), COA_COLLECTION);
        const updatedUids = [];
        const nowIso = new Date().toISOString();
        for (const uid of uids) {
          const docRef = col.doc(uid);
          const snap = await docRef.get();
          if (!snap || !snap.exists) continue;
          await docRef.set({ expiresAt, accessExpiresAt: expiresAt, expiryUpdatedAt: nowIso }, { merge: true });
          updatedUids.push(uid);
        }
        return sendJson(res, 200, {
          ok: true,
          updatedCount: updatedUids.length,
          updatedUids,
          expiresAt,
          accessExpiresAt: expiresAt
        });
      }

      // COA APP: BULK DELETE STUDENTS (strictly coa_students; never touches Typing App students)
      if (method === 'POST' && pathname === '/api/admin/coa/students/bulk-delete') {
        const body = await readJsonBody(req, 64 * 1024);
        const rawUids = Array.isArray(body && body.uids) ? body.uids : [];
        const uids = [...new Set(rawUids.map(u => String(u || '').trim()).filter(Boolean))].slice(0, 500);
        if (!uids.length) {
          throw createAppError('uids must be a non-empty array.', 400, 'INVALID_UIDS');
        }
        const col = getCoaCollection(firebaseAdmin.getFirestore(), COA_COLLECTION);
        const deletedUids = [];
        for (const uid of uids) {
          const docRef = col.doc(uid);
          const snap = await docRef.get();
          if (!snap || !snap.exists) continue;
          await docRef.delete();
          deletedUids.push(uid);
        }
        return sendJson(res, 200, {
          ok: true,
          deletedCount: deletedUids.length,
          deletedUids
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
        if (body && (body.expiresAt || body.expiryDate) && !body.clear) {
          const raw = String(body.expiresAt ?? body.expiryDate).trim();
          const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T23:59:59+05:30` : raw;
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
        await docRef.set({ expiresAt, accessExpiresAt: expiresAt, expiryUpdatedAt: new Date().toISOString() }, { merge: true });
        const expMs = expiresAt ? Date.parse(expiresAt) : NaN;
        const isExpired = Number.isFinite(expMs) && expMs < Date.now();
        return sendJson(res, 200, { ok: true, uid, expiresAt, accessExpiresAt: expiresAt, isExpired });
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
