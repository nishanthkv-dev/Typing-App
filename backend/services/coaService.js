const crypto = require('crypto');
const { createAppError } = require('./couponService');
const { createRateLimiter } = require('../middleware/rateLimiter');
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
const COA_DELETION_LOGS_COLLECTION = 'coa_deletion_logs';
const COA_CONFIG_COLLECTION = 'coa_config';
const COA_PRICING_DOC_ID = 'pricing';
const PRICING_CACHE_TTL_MS = 60_000;
const MAX_PRICING_HISTORY = 25;
const COA_PAYMENT_RETENTION_YEARS = 8; // Covers up to 7 tax years from end of FY/tax year (Income-tax Rules 2026 Rule 46(9)) + GSTR-9 anchor

const DEFAULT_COA_PRICING = Object.freeze({
  complete_pass: Object.freeze({ amount: 149, mrp: 299 }),
  theory_quiz_combo: Object.freeze({ amount: 99, mrp: 199 }),
  practical: Object.freeze({ amount: 99, mrp: 199 }),
  quiz: Object.freeze({ amount: 49, mrp: 99 })
});

const COA_PRICING_KEYS = ['complete_pass', 'theory_quiz_combo', 'practical', 'quiz'];
const pricingCacheByDb = new WeakMap();

/**
 * Computes record-specific statutory minimum retention date (India) — CA review required.
 * - Does NOT assume GST registration: CGST Sec 36 (72 mo from GSTR-9 Dec 31) applies ONLY when gstRegistered === true
 *   (configured via env COA_GST_REGISTERED='true').
 * - Pre-2026-04-01 (transitional): Income-tax Act 1961 / Rule 6F (6 yrs from end of AY) vs CGST Sec 36 (if registered).
 * - On/after 2026-04-01: Income-tax Act 2025 Sec 62 / Rule 46(9) (7 tax yrs from end of Tax Year) vs CGST Sec 36 (if registered).
 * - Never blindly adds 8 yrs to transaction date; anchors to Indian Tax Year end (31 Mar) / GSTR-9 due date (31 Dec).
 * - Reopened assessments / appeals extend retention until finalized (+1 yr GST); set litigationHold: true per record.
 * - NOTE: Verify whether entity carries on a specified profession vs business and confirm Rule 46(8) India backups with a CA.
 */
function computeStatutoryRetention(txnIsoDate, gstRegistered = process.env.COA_GST_REGISTERED === 'true') {
  const parsed = txnIsoDate ? new Date(txnIsoDate) : new Date();
  const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const yr = d.getUTCFullYear();
  const mo = d.getUTCMonth() + 1; // 1..12
  const fyStartYear = mo >= 4 ? yr : yr - 1;
  const fyEndYear = fyStartYear + 1; // Tax Year ends 31 Mar fyEndYear
  const isNewTaxAct = fyStartYear >= 2026;
  const incomeTaxRetainUntil = `${fyEndYear + 7}-03-31T23:59:59+05:30`; // New: 7 TY post-TY; Old: 6 AY post-AY (= TY+1)
  const cgstApplicable = Boolean(gstRegistered);
  const cgstRetainUntil = cgstApplicable ? `${fyEndYear + 6}-12-31T23:59:59+05:30` : null; // 72 mo from GSTR-9 due date
  const retainUntil =
    cgstRetainUntil && Date.parse(cgstRetainUntil) > Date.parse(incomeTaxRetainUntil)
      ? cgstRetainUntil
      : incomeTaxRetainUntil;
  const itFramework = isNewTaxAct ? 'IT_ACT_2025_SEC62_RULE46_9' : 'IT_ACT_1961_RULE6F_TRANSITIONAL';
  return {
    financialYear: `${fyStartYear}-${String(fyEndYear).slice(-2)}`,
    framework: cgstApplicable ? `${itFramework}_AND_CGST_SEC36` : `${itFramework}_NO_GST_ASSUMED`,
    cgstApplicable,
    incomeTaxRetainUntil,
    cgstRetainUntil,
    retainUntil,
    litigationHold: false
  };
}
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
    label: 'COA Practical Workbook',
    amount: 99,
    unlocks: ['practical']
  }
};

function computeDiscountPct(amount, mrp) {
  if (!Number.isFinite(amount) || !Number.isFinite(mrp) || mrp <= amount || mrp <= 0) return 0;
  return Math.round(((mrp - amount) / mrp) * 100);
}

function parseStrictPriceInt(raw, fieldLabel) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
      throw createAppError(`${fieldLabel} must be a whole integer between ₹1 and ₹9999.`, 400, 'INVALID_PRICING');
    }
    if (raw < 1 || raw > 9999) {
      throw createAppError(`${fieldLabel} must be between ₹1 and ₹9999.`, 400, 'INVALID_PRICING');
    }
    return raw;
  }
  if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
    const n = Number(raw.trim());
    if (Number.isInteger(n) && n >= 1 && n <= 9999) return n;
  }
  throw createAppError(`${fieldLabel} must be a whole integer between ₹1 and ₹9999.`, 400, 'INVALID_PRICING');
}

function validateCoaPricingInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw createAppError('Pricing payload must be a JSON object.', 400, 'INVALID_PRICING');
  }
  const source = input.products && typeof input.products === 'object' ? input.products : input;
  const validated = {};

  for (const key of COA_PRICING_KEYS) {
    const entry = source[key];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw createAppError(`Missing pricing entry for ${key}.`, 400, 'INVALID_PRICING');
    }
    const rawAmount = entry.amount !== undefined ? entry.amount : entry.priceInr;
    const rawMrp = entry.mrp !== undefined ? entry.mrp : entry.mrpInr;
    const amount = parseStrictPriceInt(rawAmount, `${key}.amount`);
    const mrp = parseStrictPriceInt(rawMrp, `${key}.mrp`);
    if (mrp < amount) {
      throw createAppError(`${key}.mrp (₹${mrp}) must be greater than or equal to ${key}.amount (₹${amount}).`, 400, 'INVALID_PRICING');
    }
    validated[key] = { amount, mrp };
  }

  if (validated.complete_pass.amount < validated.practical.amount) {
    throw createAppError(
      `complete_pass (₹${validated.complete_pass.amount}) must be >= practical (₹${validated.practical.amount}).`,
      400,
      'INVALID_PRICING'
    );
  }
  if (validated.complete_pass.amount < validated.theory_quiz_combo.amount) {
    throw createAppError(
      `complete_pass (₹${validated.complete_pass.amount}) must be >= theory_quiz_combo (₹${validated.theory_quiz_combo.amount}).`,
      400,
      'INVALID_PRICING'
    );
  }
  if (validated.practical.amount < validated.quiz.amount) {
    throw createAppError(
      `practical (₹${validated.practical.amount}) must be >= quiz (₹${validated.quiz.amount}).`,
      400,
      'INVALID_PRICING'
    );
  }
  if (validated.theory_quiz_combo.amount < validated.quiz.amount) {
    throw createAppError(
      `theory_quiz_combo (₹${validated.theory_quiz_combo.amount}) must be >= quiz (₹${validated.quiz.amount}).`,
      400,
      'INVALID_PRICING'
    );
  }

  return validated;
}

function buildDerivedCoaPricing(rawMap, meta = {}) {
  const safeMap = {};
  for (const key of COA_PRICING_KEYS) {
    const def = DEFAULT_COA_PRICING[key];
    const item = rawMap && rawMap[key] && typeof rawMap[key] === 'object' ? rawMap[key] : def;
    const amount = Number.isInteger(item.amount) && item.amount >= 1 && item.amount <= 9999 ? item.amount : def.amount;
    const mrp = Number.isInteger(item.mrp) && item.mrp >= amount && item.mrp <= 9999 ? item.mrp : Math.max(amount, def.mrp);
    const discountPct = computeDiscountPct(amount, mrp);
    safeMap[key] = {
      key,
      label: COA_MODULES[key].label,
      amount,
      mrp,
      discountPct,
      savingsBadge: discountPct > 0 ? `SAVE ${discountPct}%` : ''
    };
  }
  const cp = safeMap.complete_pass.amount;
  const tq = safeMap.theory_quiz_combo.amount;
  const pr = safeMap.practical.amount;
  const qz = safeMap.quiz.amount;
  const separateTotal = pr + tq;
  return {
    products: safeMap,
    separateTotal,
    bundleSavings: Math.max(0, separateTotal - cp),
    upgrades: {
      practical_to_complete: Math.max(1, cp - pr),
      combo_to_complete: Math.max(1, cp - tq),
      quiz_to_complete: Math.max(1, cp - qz),
      quiz_to_combo: Math.max(1, tq - qz)
    },
    updatedAt: meta.updatedAt || null,
    updatedBy: meta.updatedBy || null,
    isDefault: Boolean(meta.isDefault),
    version: Number.isFinite(Number(meta.version)) ? Number(meta.version) : 1
  };
}

function toPublicPricingPayload(snapshot) {
  return {
    ok: true,
    products: snapshot.products,
    separateTotal: snapshot.separateTotal,
    bundleSavings: snapshot.bundleSavings,
    upgrades: snapshot.upgrades,
    updatedAt: snapshot.updatedAt || null,
    isDefault: Boolean(snapshot.isDefault),
    version: snapshot.version || 1
  };
}

function bustCoaPricingCache(firestore) {
  if (firestore && typeof firestore === 'object') {
    pricingCacheByDb.delete(firestore);
  }
}

function compactPricingMap(pricingSnapshotOrMap) {
  const src = pricingSnapshotOrMap && pricingSnapshotOrMap.products ? pricingSnapshotOrMap.products : pricingSnapshotOrMap;
  const out = {};
  for (const key of COA_PRICING_KEYS) {
    const def = DEFAULT_COA_PRICING[key];
    const row = src && src[key] ? src[key] : def;
    out[key] = { amount: Number(row.amount ?? def.amount), mrp: Number(row.mrp ?? def.mrp) };
  }
  return out;
}

async function getActiveCoaPricing(firestore, { bypassCache = false } = {}) {
  const canCache = Boolean(firestore && typeof firestore === 'object');
  const now = Date.now();
  if (!bypassCache && canCache) {
    const cached = pricingCacheByDb.get(firestore);
    if (cached && cached.expiresAt > now) {
      return cached.snapshot;
    }
  }
  if (!firestore || typeof firestore.collection !== 'function') {
    return buildDerivedCoaPricing(DEFAULT_COA_PRICING, { isDefault: true, updatedAt: null, updatedBy: null, version: 0 });
  }
  try {
    const col = getCoaCollection(firestore, COA_CONFIG_COLLECTION);
    const snap = await col.doc(COA_PRICING_DOC_ID).get();
    if (!snap || !snap.exists) {
      const defSnapshot = buildDerivedCoaPricing(DEFAULT_COA_PRICING, { isDefault: true, updatedAt: null, updatedBy: null, version: 0 });
      if (canCache) {
        pricingCacheByDb.set(firestore, { snapshot: defSnapshot, expiresAt: now + PRICING_CACHE_TTL_MS });
      }
      return defSnapshot;
    }
    const data = snap.data() || {};
    let validated;
    try {
      validated = validateCoaPricingInput(data.products || data);
    } catch {
      const defSnapshot = buildDerivedCoaPricing(DEFAULT_COA_PRICING, { isDefault: true, updatedAt: null, updatedBy: null, version: 0 });
      return defSnapshot;
    }
    const derived = buildDerivedCoaPricing(validated, {
      updatedAt: data.updatedAt || null,
      updatedBy: data.updatedBy || null,
      isDefault: Boolean(data.isDefault),
      version: Number(data.version || 1)
    });
    if (canCache) {
      pricingCacheByDb.set(firestore, { snapshot: derived, expiresAt: now + PRICING_CACHE_TTL_MS });
    }
    return derived;
  } catch (err) {
    console.warn('[COA Pricing] Falling back to defaults:', err && err.message);
    return buildDerivedCoaPricing(DEFAULT_COA_PRICING, { isDefault: true, updatedAt: null, updatedBy: null, version: 0 });
  }
}

async function getCoaPricingWithHistory(firestore) {
  let rawHistory = [];
  let rawData = null;
  if (firestore && typeof firestore.collection === 'function') {
    try {
      const snap = await getCoaCollection(firestore, COA_CONFIG_COLLECTION).doc(COA_PRICING_DOC_ID).get();
      if (snap && snap.exists) {
        rawData = snap.data() || {};
        if (Array.isArray(rawData.history)) {
          rawHistory = rawData.history;
        }
      }
    } catch {
      rawHistory = [];
    }
  }
  const pricing = await getActiveCoaPricing(firestore, { bypassCache: true });
  return {
    pricing,
    defaults: compactPricingMap(DEFAULT_COA_PRICING),
    history: rawHistory.slice(0, MAX_PRICING_HISTORY)
  };
}

async function updateCoaPricing({ firestore, pricingInput, updatedBy = 'admin', note = '' }) {
  const validated = validateCoaPricingInput(pricingInput);
  const col = getCoaCollection(firestore, COA_CONFIG_COLLECTION);
  const docRef = col.doc(COA_PRICING_DOC_ID);
  const prevSnap = await docRef.get();
  const prevData = prevSnap && prevSnap.exists ? (prevSnap.data() || {}) : null;
  const prevCompact = prevData && prevData.products ? compactPricingMap(prevData.products) : compactPricingMap(DEFAULT_COA_PRICING);
  const prevHistory = prevData && Array.isArray(prevData.history) ? prevData.history : [];
  const nextVersion = Number((prevData && prevData.version) || 0) + 1;
  const nowIso = new Date().toISOString();
  const adminLabel = cleanText(updatedBy || 'admin', 120);
  const isDefault = COA_PRICING_KEYS.every(
    (k) => validated[k].amount === DEFAULT_COA_PRICING[k].amount && validated[k].mrp === DEFAULT_COA_PRICING[k].mrp
  );
  const auditEntry = {
    action: 'update',
    version: nextVersion,
    at: nowIso,
    by: adminLabel,
    previous: prevCompact,
    next: validated,
    ...(note ? { note: cleanText(note, 200) } : {})
  };
  const history = [auditEntry, ...prevHistory].slice(0, MAX_PRICING_HISTORY);
  await docRef.set(
    {
      products: validated,
      isDefault,
      version: nextVersion,
      updatedAt: nowIso,
      updatedBy: adminLabel,
      history
    },
    { merge: false }
  );
  bustCoaPricingCache(firestore);
  const derived = buildDerivedCoaPricing(validated, {
    updatedAt: nowIso,
    updatedBy: adminLabel,
    isDefault,
    version: nextVersion
  });
  return { pricing: derived, defaults: compactPricingMap(DEFAULT_COA_PRICING), history };
}

async function resetCoaPricing({ firestore, updatedBy = 'admin' }) {
  const col = getCoaCollection(firestore, COA_CONFIG_COLLECTION);
  const docRef = col.doc(COA_PRICING_DOC_ID);
  const prevSnap = await docRef.get();
  const prevData = prevSnap && prevSnap.exists ? (prevSnap.data() || {}) : null;
  const prevCompact = prevData && prevData.products ? compactPricingMap(prevData.products) : compactPricingMap(DEFAULT_COA_PRICING);
  const prevHistory = prevData && Array.isArray(prevData.history) ? prevData.history : [];
  const nextVersion = Number((prevData && prevData.version) || 0) + 1;
  const nowIso = new Date().toISOString();
  const adminLabel = cleanText(updatedBy || 'admin', 120);
  const nextCompact = compactPricingMap(DEFAULT_COA_PRICING);
  const auditEntry = {
    action: 'reset',
    version: nextVersion,
    at: nowIso,
    by: adminLabel,
    previous: prevCompact,
    next: nextCompact
  };
  const history = [auditEntry, ...prevHistory].slice(0, MAX_PRICING_HISTORY);
  await docRef.set(
    {
      products: nextCompact,
      isDefault: true,
      version: nextVersion,
      updatedAt: nowIso,
      updatedBy: adminLabel,
      history
    },
    { merge: false }
  );
  bustCoaPricingCache(firestore);
  const derived = buildDerivedCoaPricing(nextCompact, {
    updatedAt: nowIso,
    updatedBy: adminLabel,
    isDefault: true,
    version: nextVersion
  });
  return { pricing: derived, defaults: compactPricingMap(DEFAULT_COA_PRICING), history };
}
const MAX_QUIZ_ENTRIES = 500;
const MAX_MISTAKES = 50;
const WEB_HANDOFF_TTL_MS = 60_000;
const MAX_WEB_HANDOFF_ENTRIES = 500;
const MAX_WEB_HANDOFF_PER_UID = 2;
const DELETION_TOMBSTONE_TTL_MS = 10 * 60 * 1000;
const MAX_DELETION_TOMBSTONES = 5000;
const PENDING_DEDUP_WINDOW_MS = 4 * 60 * 1000;
const COA_WEB_HANDOFFS_COLLECTION = 'coa_web_handoffs';
const webHandoffCodes = new Map();
const deletedUidTombstones = new Map();

function hasFirestoreTx(firestore) {
  return Boolean(firestore && typeof firestore.runTransaction === 'function');
}

function hashHandoffCode(code) {
  return crypto.createHash('sha256').update(String(code || '')).digest('hex');
}

function getSafeHttpsRedirectUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function cleanupExpiredTombstones() {
  const now = Date.now();
  for (const [k, exp] of deletedUidTombstones.entries()) {
    if (!Number.isFinite(exp) || exp <= now) {
      deletedUidTombstones.delete(k);
    }
  }
}

function recordDeletionTombstone(uidHash) {
  if (!uidHash) return;
  cleanupExpiredTombstones();
  if (deletedUidTombstones.has(uidHash)) {
    deletedUidTombstones.delete(uidHash);
  }
  while (deletedUidTombstones.size >= MAX_DELETION_TOMBSTONES) {
    const oldest = deletedUidTombstones.keys().next().value;
    if (!oldest) break;
    deletedUidTombstones.delete(oldest);
  }
  deletedUidTombstones.set(uidHash, Date.now() + DELETION_TOMBSTONE_TTL_MS);
}

function isUidHashTombstoned(uidHash) {
  if (!uidHash) return false;
  cleanupExpiredTombstones();
  const exp = deletedUidTombstones.get(uidHash);
  return Boolean(Number.isFinite(exp) && exp > Date.now());
}

function cleanupExpiredHandoffCodes() {
  const now = Date.now();
  for (const [k, v] of webHandoffCodes.entries()) {
    if (!v || v.expiresAt <= now) {
      webHandoffCodes.delete(k);
    }
  }
}

function evictOldestHandoffCodesForUid(uid, maxKeep = MAX_WEB_HANDOFF_PER_UID - 1) {
  const target = String(uid || '').trim();
  if (!target) return 0;
  const matchingKeys = [];
  for (const [k, v] of webHandoffCodes.entries()) {
    if (v && v.uid === target) matchingKeys.push(k);
  }
  let evicted = 0;
  while (matchingKeys.length > maxKeep) {
    const oldestKey = matchingKeys.shift();
    if (oldestKey && webHandoffCodes.delete(oldestKey)) evicted += 1;
  }
  return evicted;
}

function evictWebHandoffCodesForUid(uid) {
  const target = String(uid || '').trim();
  if (!target) return 0;
  let evicted = 0;
  for (const [k, v] of webHandoffCodes.entries()) {
    if (v && v.uid === target) {
      webHandoffCodes.delete(k);
      evicted += 1;
    }
  }
  return evicted;
}

function hashUidForAudit(uid, config = {}) {
  const secret = String(
    (config && (config.coaAuditHashSecret || config.jwtSecret)) ||
    process.env.COA_AUDIT_HASH_SECRET ||
    process.env.JWT_SECRET ||
    'coa-dev-audit-salt'
  );
  return crypto.createHmac('sha256', secret).update(String(uid || '')).digest('hex').slice(0, 32);
}

function isValidCoaStudentUid(uid) {
  const s = String(uid || '');
  if (!s || s.length > 128) return false;
  if (s === '.' || s === '..' || s.includes('..')) return false;
  if (/[\/\\\x00-\x1f\x7f]/.test(s)) return false;
  return true;
}

/**
 * Complete, idempotent COA account deletion (Google Play Account Deletion Policy).
 * - Anonymizes PII in coa_payments FIRST (if this fails, leaves student & Auth intact for safe retry).
 * - Evicts active in-memory web handoff codes, records short-lived deletion tombstone & revokes refresh tokens.
 * - Deletes coa_students/{uid} (profile, progress, scores, streaks, mistakes, completed notes).
 * - Deletes the Firebase Auth user (treating auth/user-not-found as idempotent success).
 * - Writes a PII-free HMAC-hashed audit entry to coa_deletion_logs.
 */
async function deleteCoaStudentAccount({
  firestore,
  firebaseAdmin,
  uid,
  deletedBy = 'unknown',
  source = 'admin',
  skipAuthDelete = false,
  config = {}
}) {
  const targetUid = String(uid || '').trim();
  if (!isValidCoaStudentUid(targetUid)) {
    throw createAppError('Student UID is required.', 400, 'INVALID_UID');
  }
  const nowIso = new Date().toISOString();
  const uidHash = hashUidForAudit(targetUid, config);
  const anonymizedUid = `DELETED_${uidHash}`;

  // 1. Anonymize PII in coa_payments FIRST while preserving ledger records (tax/accounting retention)
  let paymentsAnonymized = 0;
  try {
    const payCol = getCoaCollection(firestore, COA_PAYMENTS_COLLECTION);
    let payDocs = [];
    if (payCol && typeof payCol.where === 'function') {
      const qSnap = await payCol.where('uid', '==', targetUid).get();
      payDocs = qSnap && Array.isArray(qSnap.docs) ? qSnap.docs : [];
    } else {
      const all = await listAllCoaDocs(firestore, COA_PAYMENTS_COLLECTION);
      payDocs = all
        .filter(d => d && d.uid === targetUid && d.id)
        .map(d => ({ id: d.id, ref: payCol.doc(d.id), data: () => d }));
    }
    for (const pDoc of payDocs) {
      const ref = pDoc.ref || payCol.doc(pDoc.id);
      const pData = (typeof pDoc.data === 'function' ? pDoc.data() : pDoc) || {};
      const ret = computeStatutoryRetention(pData.verifiedAt || pData.createdAt || nowIso);
      await ref.set(
        {
          uid: anonymizedUid,
          email: '[redacted]',
          customerEmail: null,
          fullName: '[deleted]',
          mobile: '[redacted]',
          city: null,
          area: null,
          anonymizedAt: nowIso,
          retentionPolicy: ret.framework,
          financialYear: ret.financialYear,
          cgstApplicable: ret.cgstApplicable,
          retainUntil: ret.retainUntil,
          incomeTaxRetainUntil: ret.incomeTaxRetainUntil,
          cgstRetainUntil: ret.cgstRetainUntil,
          litigationHold: Boolean(pData.litigationHold)
        },
        { merge: true }
      );
      paymentsAnonymized += 1;
    }
  } catch (payErr) {
    console.error('[COA Delete] Payment anonymization failed:', payErr && payErr.message);
    throw createAppError('Failed to anonymize payment records. Please retry.', 500, 'PAYMENT_ANONYMIZATION_FAILED');
  }

  // 2. Evict active in-memory web handoff codes, record deletion tombstone & revoke refresh tokens
  const handoffsEvicted = evictWebHandoffCodesForUid(targetUid);
  recordDeletionTombstone(uidHash);
  const authSvc =
    firebaseAdmin && typeof firebaseAdmin.getAuth === 'function'
      ? firebaseAdmin.getAuth()
      : null;
  if (!skipAuthDelete && authSvc && typeof authSvc.revokeRefreshTokens === 'function') {
    try {
      await authSvc.revokeRefreshTokens(targetUid);
    } catch {
      // Non-fatal if user is already missing or revocation unsupported
    }
  }

  // 3. Delete Firestore student document (profile, scores, stats, mistakes, notes)
  const stuCol = getCoaCollection(firestore, COA_COLLECTION);
  const stuRef = stuCol.doc(targetUid);
  const stuSnap = await stuRef.get();
  let firestoreDeleted = false;
  if (stuSnap && stuSnap.exists) {
    await stuRef.delete();
    firestoreDeleted = true;
  }

  // 4. Delete Firebase Auth user (idempotent if already removed)
  let authDeleted = false;
  let authAlreadyMissing = false;
  let authError = null;
  if (!skipAuthDelete && authSvc && typeof authSvc.deleteUser === 'function') {
    try {
      await authSvc.deleteUser(targetUid);
      authDeleted = true;
    } catch (err) {
      const code = String((err && (err.code || err.errorInfo?.code)) || '');
      if (code === 'auth/user-not-found') {
        authDeleted = true;
        authAlreadyMissing = true;
      } else {
        console.error('[COA Delete] Auth delete failed:', code || (err && err.message));
        authError = cleanText(code || 'auth_delete_error', 80);
      }
    }
  }

  // 5. Write PII-free audit record (never stores email/name/mobile/raw uid)
  const auditEntry = {
    uidHash,
    source: cleanText(source, 32),
    deletedByHash: deletedBy === targetUid ? uidHash : hashUidForAudit(deletedBy, config),
    firestoreDeleted,
    paymentsAnonymized,
    handoffsEvicted,
    authDeleted,
    authAlreadyMissing,
    authError,
    retentionYears: COA_PAYMENT_RETENTION_YEARS,
    retentionPolicy: `${COA_PAYMENT_RETENTION_YEARS}y_tax_accounting`,
    deletedAt: nowIso
  };
  try {
    const logCol = getCoaCollection(firestore, COA_DELETION_LOGS_COLLECTION);
    const logId = `${uidHash}_${Date.now()}`;
    if (logCol && typeof logCol.doc === 'function') {
      await logCol.doc(logId).set(auditEntry, { merge: false });
    }
  } catch {
    // Audit write failure must not leave user data undeleted; surfaced in return payload
  }

  return {
    ok: !authError,
    deleted: Boolean(firestoreDeleted || paymentsAnonymized > 0 || authDeleted),
    uidHash,
    firestoreDeleted,
    paymentsAnonymized,
    handoffsEvicted,
    authDeleted,
    authAlreadyMissing,
    authError,
    retentionYears: COA_PAYMENT_RETENTION_YEARS,
    deletedAt: nowIso
  };
}

function getEmptyUnlockedModules() {
  return {
    practical: false,
    theory: false,
    quiz: false,
    theory_quiz_combo: false,
    complete_pass: false
  };
}

function getExpiryState(docData, nowMs = Date.now()) {
  const effExpiry = (docData && (docData.accessExpiresAt || docData.expiresAt)) || null;
  const expMs = effExpiry ? Date.parse(effExpiry) : NaN;
  const isExpired = Number.isFinite(expMs) && expMs < nowMs;
  return { effExpiry, expMs, isExpired };
}

function isValidCoaTxnId(txnId) {
  return /^COA_[A-Za-z0-9_-]{1,80}$/.test(String(txnId || ''));
}

function safeDecodeParam(val) {
  try {
    return decodeURIComponent(String(val || '')).trim();
  } catch {
    return '';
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

  const emailCandidate = normalizeEmail(decodedToken.email || (existing && existing.email) || '');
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
        accuracy: mergedTotal > 0 ? Math.min(100, Math.round((mergedEarned / mergedTotal) * 100)) : 0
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
  return `COA_${Date.now()}_${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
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
  const webHandoffUidLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });
  const payInitiateUidLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });
  const studentSyncUidLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 60 });
  const studentAccountUidLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 5 });
  const adminEmailTestLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 5 });

  async function writeAdminExpiryAudit({ firestore, uid, adminId, expiresAt, source, updatedAt }) {
    try {
      const logCol = getCoaCollection(firestore, COA_DELETION_LOGS_COLLECTION);
      const uidHash = hashUidForAudit(uid, config);
      const logId = `exp_${uidHash}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      if (logCol && typeof logCol.doc === 'function') {
        await logCol.doc(logId).set(
          {
            uidHash,
            deletedByHash: hashUidForAudit(adminId, config),
            action: 'expiry_updated',
            expiresAt,
            source: cleanText(source, 32),
            updatedAt
          },
          { merge: false }
        );
      }
    } catch {
      // Non-fatal: expiry mutation already succeeded
    }
  }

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
    // Snapshot-first: ALWAYS verify strictly against the order's snapshotted expectedAmountPaise
    // so mid-checkout admin price changes NEVER cause AMOUNT_MISMATCH.
    const snapshottedPaise = Number(payData.expectedAmountPaise);
    const hasSnapshottedPaise = Number.isFinite(snapshottedPaise) && snapshottedPaise > 0;
    const storedPaise = Number(payData.amountPaise || (payData.amount ? Number(payData.amount) * 100 : 0));
    const expectedPaise = hasSnapshottedPaise
      ? snapshottedPaise
      : (Number.isFinite(storedPaise) && storedPaise > 0
        ? (moduleSpec && allowedPaise.includes(storedPaise) ? storedPaise : storedPaise)
        : (moduleSpec ? moduleSpec.amount * 100 : 0));

    // Already verified PAID — strictly idempotent (never duplicate email or re-unlock expired/superseded access)
    if (payData.status === 'PAID' && payData.verifiedAt) {
      if (!payData.uid) {
        return {
          verified: true,
          status: 'PAID',
          unlocked: false,
          unlockedModules: getEmptyUnlockedModules(),
          amountMismatch: false,
          message: 'Payment already verified.'
        };
      }
      const stuRef = getCoaCollection(firestore, COA_COLLECTION).doc(payData.uid);
      const stuSnap = await stuRef.get();
      const stuRaw = stuSnap && stuSnap.exists ? stuSnap.data() : {};
      const { isExpired } = getExpiryState(stuRaw);
      if (isExpired) {
        return {
          verified: true,
          status: 'PAID',
          unlocked: false,
          isExpired: true,
          unlockedModules: getEmptyUnlockedModules(),
          amountMismatch: false,
          message: 'Previous course access has expired. Your study history is safely preserved — renew anytime to continue.'
        };
      }
      const curUnlocked = normalizeUnlockedModules(stuRaw.unlockedModules);
      const resetMs = stuRaw.accessResetAt ? Date.parse(stuRaw.accessResetAt) : NaN;
      const verifiedMs = Date.parse(payData.verifiedAt);
      const supersededByReset = Number.isFinite(resetMs) && Number.isFinite(verifiedMs) && verifiedMs <= resetMs;
      const canSelfHeal = !payData.appliedAt && !supersededByReset && (!stuRaw.lastPaymentTxnId || stuRaw.lastPaymentTxnId === txnId);
      if (canSelfHeal && moduleSpec) {
        let changed = false;
        for (const uk of moduleSpec.unlocks) {
          if (!curUnlocked[uk]) {
            curUnlocked[uk] = true;
            changed = true;
          }
        }
        if (changed) {
          await stuRef.set({ unlockedModules: normalizeUnlockedModules(curUnlocked), paymentStatus: 'paid', paidAt: payData.verifiedAt, lastPaymentTxnId: txnId }, { merge: true });
        }
        await payRef.set({ appliedAt: nowIso }, { merge: true });
      }
      const finalUnlocked = normalizeUnlockedModules(curUnlocked);
      const moduleCurrentlyUnlocked = Boolean(moduleSpec && moduleSpec.unlocks.every(uk => finalUnlocked[uk]));
      return {
        verified: true,
        status: 'PAID',
        unlocked: moduleCurrentlyUnlocked,
        unlockedModules: finalUnlocked,
        amountMismatch: false,
        message: moduleCurrentlyUnlocked ? 'Payment already verified.' : 'Payment was previously settled and superseded by a newer access cycle.'
      };
    }

    // Already terminally FAILED
    if (payData.status === 'FAILED') {
      if (payData.failureReason === 'AMOUNT_MISMATCH') {
        return {
          verified: false,
          status: 'FAILED',
          code: 'AMOUNT_MISMATCH',
          unlocked: false,
          unlockedModules: null,
          amountMismatch: false,
          message: 'Payment amount mismatch detected. Access was not unlocked — please contact support.'
        };
      }
      const failCode = String(payData.gatewayCode || '').toUpperCase();
      const isUserCancelled = ['USER_CANCELLED', 'CANCELLED', 'CANCELED'].includes(failCode);
      return {
        verified: false,
        status: 'FAILED',
        ...(failCode ? { code: failCode } : {}),
        unlocked: false,
        unlockedModules: null,
        amountMismatch: false,
        message: isUserCancelled
          ? 'Payment was cancelled — no course was unlocked. Try again anytime.'
          : 'Payment failed — no course was unlocked. You can try again anytime.'
      };
    }

    // Mandatory server-to-server verification with PhonePe
    let check = null;
    try {
      check = await checkOrderStatusFn({ config, merchantOrderId: txnId });
    } catch (err) {
      console.warn('[COA Payment] Status check failed:', err && err.message);
      return {
        verified: false,
        status: 'PENDING',
        unlocked: false,
        unlockedModules: null,
        amountMismatch: false,
        message: 'Payment verification is in progress. Please tap Verify Pending Payment in a moment — do not pay twice.',
        reason: 'gateway_unreachable'
      };
    }

    if (!check || check.blocked || !check.configured) {
      return {
        verified: false,
        status: 'PENDING',
        unlocked: false,
        unlockedModules: null,
        amountMismatch: false,
        message: 'Payment verification is in progress. Please tap Verify Pending Payment in a moment — do not pay twice.',
        reason: (check && check.code) || 'gateway_unverified'
      };
    }

    const liveState = normalizePaymentStatus(check.status || check.state || check.code);
    if (liveState === 'FAILED') {
      const rawFailCode = cleanText(check.code || 'FAILED', 60).toUpperCase();
      const isUserCancelled = ['USER_CANCELLED', 'CANCELLED', 'CANCELED'].includes(rawFailCode);
      await payRef.set({ status: 'FAILED', gatewayCode: rawFailCode, updatedAt: nowIso }, { merge: true });
      return {
        verified: false,
        status: 'FAILED',
        code: rawFailCode,
        unlocked: false,
        unlockedModules: null,
        amountMismatch: false,
        message: isUserCancelled
          ? 'Payment was cancelled — no course was unlocked. Try again anytime.'
          : 'Payment failed — no course was unlocked. You can try again anytime.'
      };
    }
    if (liveState !== 'PAID') {
      return {
        verified: false,
        status: 'PENDING',
        unlocked: false,
        unlockedModules: null,
        amountMismatch: false,
        message: 'Payment verification is in progress. Please tap Verify Pending Payment in a moment — do not pay twice.'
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
        message: 'Payment verification is in progress. Please tap Verify Pending Payment in a moment — do not pay twice.'
      };
    }
    if (!moduleSpec || !Number.isFinite(expectedPaise) || expectedPaise <= 0) {
      return {
        verified: false,
        status: 'PENDING',
        code: 'AMOUNT_UNVERIFIED',
        unlocked: false,
        unlockedModules: null,
        amountMismatch: false,
        message: 'Payment verification is in progress. Please tap Verify Pending Payment in a moment — do not pay twice.'
      };
    }
    if (paidPaise !== expectedPaise) {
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

    // Verified PAID — atomically persist payment, unlock module (resetting expired modules first), and claim receipt email once
    const stuRef = payData.uid ? getCoaCollection(firestore, COA_COLLECTION).doc(payData.uid) : null;
    const applySettlement = (freshPay, freshStu) => {
      const { isExpired: isStuExpired } = getExpiryState(freshStu);
      if (freshPay && freshPay.status === 'PAID' && freshPay.verifiedAt) {
        return {
          alreadySettled: true,
          isExpired: isStuExpired,
          unlockedModules: isStuExpired ? getEmptyUnlockedModules() : normalizeUnlockedModules(freshStu && freshStu.unlockedModules),
          shouldSendEmail: false
        };
      }
      // If previous access had expired, do NOT resurrect old expired modules when repurchasing a smaller pack!
      const baseUnlocked = isStuExpired
        ? getEmptyUnlockedModules()
        : normalizeUnlockedModules(freshStu && freshStu.unlockedModules);
      // F-04: Fail closed on stale upgrade orders if prerequisite pack is missing or expired (unsettled branch only)
      const explicitIsUpgrade =
        Object.prototype.hasOwnProperty.call(freshPay, 'isUpgrade') ||
        Object.prototype.hasOwnProperty.call(payData, 'isUpgrade');
      const isUpgradeCheck = explicitIsUpgrade
        ? Boolean(freshPay.isUpgrade ?? payData.isUpgrade)
        : Boolean(moduleSpec && expectedPaise < moduleSpec.amount * 100);
      if (moduleSpec && isUpgradeCheck) {
        const basis = freshPay.upgradeBasis || payData.upgradeBasis || null;
        let prereqSatisfied = false;
        if (moduleSpec.key === 'complete_pass') {
          if (basis === 'practical') prereqSatisfied = Boolean(baseUnlocked.practical);
          else if (basis === 'combo') prereqSatisfied = Boolean(baseUnlocked.theory && baseUnlocked.quiz);
          else if (basis === 'quiz') prereqSatisfied = Boolean(baseUnlocked.quiz);
          else if (expectedPaise === 10000) prereqSatisfied = Boolean(baseUnlocked.quiz);
          else prereqSatisfied = Boolean(baseUnlocked.practical || (baseUnlocked.theory && baseUnlocked.quiz) || baseUnlocked.quiz);
        } else if (moduleSpec.key === 'theory_quiz_combo') {
          prereqSatisfied = Boolean(baseUnlocked.quiz);
        }
        if (!prereqSatisfied) {
          return {
            alreadySettled: false,
            prereqFailed: true,
            isStuExpired,
            unlockedModules: null,
            shouldSendEmail: false,
            payPatch: {
              status: 'FAILED',
              failureReason: 'UPGRADE_PREREQ_EXPIRED',
              expectedPaise,
              receivedPaise: paidPaise,
              gatewayTxnId: cleanText(check.gatewayTxnId || '', 120),
              gatewayCode: cleanText(check.code || 'COMPLETED', 60),
              updatedAt: nowIso
            },
            stuPatch: null
          };
        }
      }
      if (moduleSpec) {
        for (const uk of moduleSpec.unlocks) {
          baseUnlocked[uk] = true;
        }
      }
      const nextUnlocked = normalizeUnlockedModules(baseUnlocked);
      const claimMs = freshPay && freshPay.receiptEmailClaimedAt ? Date.parse(freshPay.receiptEmailClaimedAt) : NaN;
      const shouldSendEmail = Boolean(
        (!freshPay || !freshPay.receiptEmailSentAt) &&
        !(Number.isFinite(claimMs) && (Date.now() - claimMs) < 60_000)
      );
      return {
        alreadySettled: false,
        isStuExpired,
        unlockedModules: nextUnlocked,
        shouldSendEmail,
        payPatch: {
          status: 'PAID',
          verifiedAt: nowIso,
          appliedAt: nowIso,
          gatewayTxnId: cleanText(check.gatewayTxnId || '', 120),
          gatewayCode: cleanText(check.code || 'COMPLETED', 60),
          updatedAt: nowIso,
          ...(shouldSendEmail ? { receiptEmailClaimedAt: nowIso } : {})
        },
        stuPatch: {
          unlockedModules: nextUnlocked,
          paymentStatus: 'paid',
          paidAt: nowIso,
          lastPaymentTxnId: txnId,
          expiresAt: null,
          accessExpiresAt: null,
          ...(isStuExpired ? { accessResetAt: nowIso } : {})
        }
      };
    };

    let outcome;
    if (firestore && typeof firestore.runTransaction === 'function') {
      outcome = await firestore.runTransaction(async (tx) => {
        const freshPaySnap = await tx.get(payRef);
        const freshStuSnap = stuRef ? await tx.get(stuRef) : null;
        const freshPay = freshPaySnap && freshPaySnap.exists ? freshPaySnap.data() : payData;
        const freshStu = freshStuSnap && freshStuSnap.exists ? freshStuSnap.data() : {};
        const res = applySettlement(freshPay, freshStu);
        if (!res.alreadySettled) {
          tx.set(payRef, res.payPatch, { merge: true });
          if (stuRef && res.stuPatch) tx.set(stuRef, res.stuPatch, { merge: true });
        }
        return res;
      });
    } else {
      const freshPaySnap = await payRef.get();
      const freshStuSnap = stuRef ? await stuRef.get() : null;
      const freshPay = freshPaySnap && freshPaySnap.exists ? freshPaySnap.data() : payData;
      const freshStu = freshStuSnap && freshStuSnap.exists ? freshStuSnap.data() : {};
      outcome = applySettlement(freshPay, freshStu);
      if (!outcome.alreadySettled) {
        await payRef.set(outcome.payPatch, { merge: true });
        if (stuRef && outcome.stuPatch) await stuRef.set(outcome.stuPatch, { merge: true });
      }
    }

    if (outcome.prereqFailed) {
      return {
        verified: false,
        status: 'FAILED',
        code: 'UPGRADE_PREREQ_EXPIRED',
        unlocked: false,
        unlockedModules: null,
        amountMismatch: false,
        message: 'Upgrade prerequisite is missing or expired. Access was not unlocked — please contact support or renew.'
      };
    }

    if (outcome.alreadySettled) {
      if (outcome.isExpired) {
        return {
          verified: true,
          status: 'PAID',
          unlocked: false,
          isExpired: true,
          unlockedModules: getEmptyUnlockedModules(),
          amountMismatch: false,
          message: 'Previous course access has expired. Your study history is safely preserved — renew anytime to continue.'
        };
      }
      const alreadyUnlocked = Boolean(moduleSpec && moduleSpec.unlocks.every(uk => outcome.unlockedModules[uk]));
      return {
        verified: true,
        status: 'PAID',
        unlocked: alreadyUnlocked,
        unlockedModules: outcome.unlockedModules,
        amountMismatch: false,
        message: 'Payment already verified.'
      };
    }

    if (outcome.shouldSendEmail) {
      try {
        const mailRes = await sendCoaEmailFn({
          config,
          payment: { ...payData, txnId, status: 'PAID', updatedAt: nowIso }
        });
        if (mailRes && mailRes.sent) {
          await payRef.set({ receiptEmailSentAt: nowIso }, { merge: true });
        } else {
          await payRef.set({ receiptEmailClaimedAt: null }, { merge: true });
        }
      } catch {
        // Non-fatal: email error must never block unlocking; clear claim so retry can occur
        await payRef.set({ receiptEmailClaimedAt: null }, { merge: true }).catch(() => {});
      }
    }

    return {
      verified: true,
      status: 'PAID',
      unlocked: Boolean(moduleSpec),
      unlockedModules: stuRef ? outcome.unlockedModules : null,
      amountMismatch: false,
      message: 'Payment verified successfully!'
    };
  }
  return async function handleCoaRoutes(req, res, pathname, method, searchParams) {
    // 0. Public Read-Only Active COA Pricing Endpoint
    if (method === 'GET' && pathname === '/api/coa/pricing') {
      let firestore = null;
      try {
        firestore = firebaseAdmin.getFirestore();
      } catch {
        firestore = null;
      }
      const pricing = await getActiveCoaPricing(firestore);
      return sendJson(res, 200, toPublicPricingPayload(pricing), { 'Cache-Control': 'no-store' });
    }

    // 1. Student Auth & Sync Endpoints (/api/coa/*)
    if (method === 'POST' && pathname === '/api/coa/student/sync') {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        throw createAppError('Firebase Bearer token is required.', 401, 'UNAUTHORIZED');
      }
      const token = authHeader.slice(7).trim();
      const decoded = await verifyIncomingFirebaseToken(token);
      studentSyncUidLimiter.check(`sync:${decoded.uid}`);
      const body = await readJsonBody(req, 512 * 1024);

      const firestore = firebaseAdmin.getFirestore();
      const col = getCoaCollection(firestore, COA_COLLECTION);
      const docRef = col.doc(decoded.uid);
      const uidHash = hashUidForAudit(decoded.uid, config);

      const runSync = async (existing) => {
        if (!existing && isUidHashTombstoned(uidHash)) {
          throw createAppError('Account has been deleted.', 410, 'ACCOUNT_DELETED');
        }
        const record = buildStudentPayload(decoded, body, existing);
        const writeRecord = { ...record };
        // F-03: Never write entitlement fields from sync so concurrent payment settlement cannot be clobbered
        delete writeRecord.unlockedModules;
        delete writeRecord.paymentStatus;
        return { record, writeRecord, existing };
      };

      let syncRes;
      if (firestore && typeof firestore.runTransaction === 'function') {
        syncRes = await firestore.runTransaction(async (tx) => {
          const existingSnap = await tx.get(docRef);
          const existing = existingSnap && existingSnap.exists ? existingSnap.data() : null;
          const out = await runSync(existing);
          tx.set(docRef, out.writeRecord, { merge: true });
          return out;
        });
      } else {
        const existingSnap = await docRef.get();
        const existing = existingSnap && existingSnap.exists ? existingSnap.data() : null;
        syncRes = await runSync(existing);
        await docRef.set(syncRes.writeRecord, { merge: true });
      }

      const { effExpiry, isExpired } = getExpiryState(syncRes.existing);
      return sendJson(res, 200, {
        ok: true,
        student: {
          ...syncRes.record,
          accessExpiresAt: effExpiry,
          isExpired,
          // Preserve historical unlockedModules in DB, but never return active access to an expired account on sync
          unlockedModules: isExpired ? getEmptyUnlockedModules() : syncRes.record.unlockedModules
        }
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
      const { effExpiry, isExpired } = getExpiryState(rawData);
      const effectiveUnlockedModules = isExpired
        ? getEmptyUnlockedModules()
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

    // 1.1 Self-service complete account deletion (strictly authenticated owner only)
    if (method === 'DELETE' && pathname === '/api/coa/student/account') {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        throw createAppError('Firebase Bearer token is required.', 401, 'UNAUTHORIZED');
      }
      const token = authHeader.slice(7).trim();
      const decoded = await verifyIncomingFirebaseToken(token);
      studentAccountUidLimiter.check(`del:${decoded.uid}`);
      const body = await readJsonBody(req, 8 * 1024);
      if (!body || body.confirm !== 'DELETE_MY_ACCOUNT') {
        throw createAppError('Explicit confirmation (DELETE_MY_ACCOUNT) is required.', 400, 'CONFIRMATION_REQUIRED');
      }
      // Strictly delete ONLY the verified caller's own UID (never accepts target uid from client body)
      const result = await deleteCoaStudentAccount({
        firestore: firebaseAdmin.getFirestore(),
        firebaseAdmin,
        uid: decoded.uid,
        deletedBy: decoded.uid,
        source: 'self',
        config
      });
      if (result.authError) {
        return sendJson(res, 500, {
          ok: false,
          error: 'Personal data removed, but authentication account deletion needs retry.',
          code: 'AUTH_DELETE_FAILED',
          ...result
        });
      }
      return sendJson(res, 200, result);
    }

    // 1a. Secure 60-second single-use App -> Browser Auto-Login Handoff
    if (method === 'POST' && pathname === '/api/coa/auth/web-handoff') {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        throw createAppError('Firebase Bearer token is required.', 401, 'UNAUTHORIZED');
      }
      const token = authHeader.slice(7).trim();
      const decoded = await verifyIncomingFirebaseToken(token);
      webHandoffUidLimiter.check(`wh:${decoded.uid}`);
      const code = crypto.randomBytes(32).toString('hex');
      const codeHash = hashHandoffCode(code);
      const firestore = firebaseAdmin.getFirestore();
      if (hasFirestoreTx(firestore)) {
        const nowMs = Date.now();
        await getCoaCollection(firestore, COA_WEB_HANDOFFS_COLLECTION).doc(codeHash).set({
          uid: decoded.uid,
          email: normalizeEmail(decoded.email || ''),
          expiresAtMs: nowMs + WEB_HANDOFF_TTL_MS,
          createdAt: new Date(nowMs).toISOString()
        });
      } else {
        cleanupExpiredHandoffCodes();
        evictOldestHandoffCodesForUid(decoded.uid, MAX_WEB_HANDOFF_PER_UID - 1);
        if (webHandoffCodes.size >= MAX_WEB_HANDOFF_ENTRIES) {
          const err = createAppError('Too many active checkout handoffs. Please try again in a moment.', 429, 'RATE_LIMITED');
          err.retryAfterSec = 30;
          throw err;
        }
        webHandoffCodes.set(codeHash, {
          uid: decoded.uid,
          email: normalizeEmail(decoded.email || ''),
          expiresAt: Date.now() + WEB_HANDOFF_TTL_MS
        });
      }
      return sendJson(res, 200, {
        ok: true,
        code,
        expiresInSeconds: 60
      });
    }

    if (method === 'POST' && pathname === '/api/coa/auth/exchange-handoff') {
      const body = await readJsonBody(req, 16 * 1024);
      const code = cleanText(body && body.code, 128).toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(code)) {
        return sendJson(res, 401, {
          ok: false,
          error: 'Handoff expired. Please sign in with Google.',
          code: 'HANDOFF_EXPIRED'
        });
      }
      const codeHash = hashHandoffCode(code);
      const firestore = firebaseAdmin.getFirestore();
      let entry = null;
      if (hasFirestoreTx(firestore)) {
        const handoffRef = getCoaCollection(firestore, COA_WEB_HANDOFFS_COLLECTION).doc(codeHash);
        entry = await firestore.runTransaction(async (tx) => {
          const snap = await tx.get(handoffRef);
          if (!snap || !snap.exists) return null;
          const data = snap.data() || {};
          // Strictly single-use: delete inside the same transaction
          tx.delete(handoffRef);
          const expMs = Number(data.expiresAtMs);
          if (!data.uid || !Number.isFinite(expMs) || expMs <= Date.now()) return null;
          return data;
        });
      } else {
        cleanupExpiredHandoffCodes();
        const rawEntry = webHandoffCodes.get(codeHash);
        // Strictly single-use: delete immediately on lookup
        webHandoffCodes.delete(codeHash);
        if (rawEntry && rawEntry.uid && rawEntry.expiresAt > Date.now()) {
          entry = rawEntry;
        }
      }
      if (!entry || !entry.uid) {
        return sendJson(res, 401, {
          ok: false,
          error: 'Handoff expired. Please sign in with Google.',
          code: 'HANDOFF_EXPIRED'
        });
      }
      if (isUidHashTombstoned(hashUidForAudit(entry.uid, config))) {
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
      payInitiateUidLimiter.check(`payinit:${decoded.uid}`);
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
      const { isExpired: stuIsExpired } = getExpiryState(stuData);
      // If course is expired, treat effective unlocked as false so student can validly repurchase & restore access!
      const existingUnlocked = stuIsExpired
        ? getEmptyUnlockedModules()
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

      // Strictly enforce server-side dynamic pricing — NEVER trust client amount
      const activePricing = await getActiveCoaPricing(firestore);
      let amount = activePricing.products[moduleKey].amount;
      let isUpgrade = false;
      let upgradeBasis = null;
      let moduleLabel = moduleSpec.label;
      if (moduleKey === 'complete_pass') {
        if (existingUnlocked.practical) {
          amount = activePricing.upgrades.practical_to_complete;
          isUpgrade = true;
          upgradeBasis = 'practical';
          moduleLabel = 'Upgrade to All-in-One COA Mastery Pass';
        } else if (existingUnlocked.theory && existingUnlocked.quiz) {
          amount = activePricing.upgrades.combo_to_complete;
          isUpgrade = true;
          upgradeBasis = 'combo';
          moduleLabel = 'Upgrade to All-in-One COA Mastery Pass';
        } else if (existingUnlocked.quiz) {
          amount = activePricing.upgrades.quiz_to_complete;
          isUpgrade = true;
          upgradeBasis = 'quiz';
          moduleLabel = 'Upgrade to All-in-One COA Mastery Pass';
        }
      } else if (moduleKey === 'theory_quiz_combo' && existingUnlocked.quiz && !existingUnlocked.theory) {
        amount = activePricing.upgrades.quiz_to_combo;
        isUpgrade = true;
        upgradeBasis = 'quiz';
        moduleLabel = 'Upgrade to 31 Theory Notes (Combo)';
      }
      const amountPaise = Math.round(amount * 100);
      const expectedAmountPaise = amountPaise;

      // Reject invalid or tampered client amounts immediately across EVERY supplied amount field
      const clientAmountChecks = [
        { val: body.amount, isPaise: false },
        { val: body.expectedAmount, isPaise: false },
        { val: body.amountPaise, isPaise: true },
        { val: body.expectedAmountPaise, isPaise: true }
      ].filter(item => item.val !== undefined);
      for (const item of clientAmountChecks) {
        const rawVal = item.val;
        const parsed = Number(rawVal);
        if (
          typeof rawVal === 'boolean' ||
          rawVal === null ||
          Array.isArray(rawVal) ||
          (typeof rawVal === 'string' && rawVal.trim() === '') ||
          !Number.isInteger(parsed) ||
          parsed <= 0
        ) {
          return sendJson(res, 400, {
            ok: false,
            error: 'Invalid payment amount submitted.',
            code: 'INVALID_AMOUNT',
            expectedAmount: amount,
            expectedAmountPaise
          });
        }
        const clientPaise = item.isPaise ? parsed : parsed * 100;
        if (clientPaise !== expectedAmountPaise) {
          return sendJson(res, 409, {
            ok: false,
            error: 'Course price does not match active server pricing. Please refresh and try again.',
            code: 'AMOUNT_MISMATCH',
            expectedAmount: amount,
            expectedAmountPaise,
            pricing: toPublicPricingPayload(activePricing)
          });
        }
      }

      const payCol = getCoaCollection(firestore, COA_PAYMENTS_COLLECTION);

      // F-10: Reuse matching recent PENDING checkout order unless forceNew === true
      if (body.forceNew !== true) {
        try {
          let userPayDocs = [];
          if (payCol && typeof payCol.where === 'function') {
            const qSnap = await payCol.where('uid', '==', decoded.uid).get();
            userPayDocs = qSnap && Array.isArray(qSnap.docs)
              ? qSnap.docs.map(d => (typeof d.data === 'function' ? { id: d.id, ...d.data() } : d))
              : [];
          } else {
            const allPay = await listAllCoaDocs(firestore, COA_PAYMENTS_COLLECTION);
            userPayDocs = allPay.filter(p => p && p.uid === decoded.uid);
          }
          const nowMs = Date.now();
          const reusable = userPayDocs
            .filter(p => {
              if (!p || normalizePaymentStatus(p.status) !== 'PENDING') return false;
              if (p.moduleKey !== moduleKey) return false;
              if (Number(p.expectedAmountPaise || p.amountPaise) !== expectedAmountPaise) return false;
              if ((p.upgradeBasis || null) !== upgradeBasis) return false;
              const createdMs = Date.parse(p.createdAt || '');
              if (!Number.isFinite(createdMs) || nowMs - createdMs > PENDING_DEDUP_WINDOW_MS) return false;
              return Boolean(getSafeHttpsRedirectUrl(p.redirectUrl));
            })
            .sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0))[0];
          if (reusable) {
            const safeExistingUrl = getSafeHttpsRedirectUrl(reusable.redirectUrl);
            const existingReturnUrl = `${COA_RETURN_PAGE_URL}?txnId=${encodeURIComponent(reusable.txnId)}&moduleKey=${encodeURIComponent(moduleKey)}`;
            return sendJson(res, 200, {
              ok: true,
              reused: true,
              payment: reusable,
              gateway: {
                configured: true,
                initiated: true,
                redirectUrl: safeExistingUrl,
                returnUrl: existingReturnUrl,
                error: null
              }
            });
          }
        } catch {
          // Non-fatal: proceed to create a new checkout order
        }
      }

      const txnId = generateCoaTxnId();
      const nowIso = new Date().toISOString();
      const email = normalizeEmail(decoded.email || (stuData && stuData.email) || '');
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
        upgradeBasis,
        planId: moduleKey,
        amount,
        amountPaise,
        expectedAmountPaise,
        pricingVersion: activePricing.version || 0,
        pricingSnapshot: compactPricingMap(activePricing),
        currency: 'INR',
        status: 'PENDING',
        gateway: 'phonepe',
        createdAt: nowIso,
        updatedAt: nowIso
      };

      await payCol.doc(txnId).set(payDoc, { merge: true });

      // PhonePe initiates through the whitelisted Sri Kalaimagal bridge (config.phonepeBridgeUrl)
      // and redirects the user cleanly to our standalone Vercel payment-return page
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
          message: `COA Topper - ${moduleSpec.label}`
        });
      } catch (pgErr) {
        console.error('[COA Payment] Gateway initiate threw:', pgErr && pgErr.message);
        pgResult = {
          configured: true,
          ok: false,
          error: 'Payment gateway is temporarily unavailable. Please retry shortly.',
          redirectUrl: null
        };
      }

      if (pgResult && pgResult.redirectUrl) {
        const safeRedirectUrl = getSafeHttpsRedirectUrl(pgResult.redirectUrl);
        if (!safeRedirectUrl) {
          const invalidAt = new Date().toISOString();
          const failedPayDoc = { ...payDoc, status: 'FAILED', failureReason: 'INVALID_REDIRECT_URL', updatedAt: invalidAt };
          await payCol.doc(txnId).set({ status: 'FAILED', failureReason: 'INVALID_REDIRECT_URL', updatedAt: invalidAt }, { merge: true }).catch(() => {});
          return sendJson(res, 502, {
            ok: false,
            error: 'Invalid payment redirect URL.',
            code: 'INVALID_REDIRECT_URL',
            payment: failedPayDoc,
            gateway: {
              configured: Boolean(pgResult.configured),
              initiated: false,
              redirectUrl: null,
              returnUrl: redirectUrl,
              error: 'Invalid payment redirect URL.'
            }
          });
        }
        await payCol.doc(txnId).set({ redirectUrl: safeRedirectUrl, updatedAt: new Date().toISOString() }, { merge: true });
        return sendJson(res, 200, {
          ok: true,
          payment: payDoc,
          gateway: {
            configured: Boolean(pgResult.configured),
            initiated: Boolean(pgResult.ok),
            redirectUrl: safeRedirectUrl,
            returnUrl: redirectUrl,
            error: pgResult.error || null
          }
        });
      }

      const isRateLimited =
        pgResult.httpStatus === 429 ||
        /BRIDGE_HTTP_429|RATE_LIMIT|momentarily\s*busy/i.test(String(pgResult.code || pgResult.error || ''));
      const failStatus = isRateLimited ? 429 : 502;
      const failCode = isRateLimited ? 'GATEWAY_RATE_LIMITED' : 'GATEWAY_INITIATE_FAILED';
      const safeGatewayError = isRateLimited
        ? 'Payment gateway is momentarily busy. Please tap Retry in a few seconds.'
        : (pgResult.error || 'Payment gateway did not return a checkout link. Please retry shortly.');
      const failedAt = new Date().toISOString();
      const responsePayment = { ...payDoc, status: 'FAILED', failureReason: failCode, updatedAt: failedAt };
      await payCol.doc(txnId).set({ status: 'FAILED', failureReason: failCode, updatedAt: failedAt }, { merge: true }).catch(() => {});
      return sendJson(res, failStatus, {
        ok: false,
        error: safeGatewayError,
        code: failCode,
        ...(isRateLimited && pgResult.retryAfterSec ? { retryAfterSec: pgResult.retryAfterSec } : {}),
        payment: responsePayment,
        gateway: {
          configured: Boolean(pgResult.configured),
          initiated: false,
          redirectUrl: null,
          returnUrl: redirectUrl,
          error: safeGatewayError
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
      if (!isValidCoaTxnId(txnId)) {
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
        ...(settled.isExpired ? { isExpired: true } : {}),
        ...(settled.code ? { code: settled.code } : {}),
        message: settled.message,
        ...(settled.unlockedModules ? { unlockedModules: settled.unlockedModules } : {})
      });
    }

    if (method === 'GET' && pathname.startsWith('/api/coa/payments/status/')) {
      const txnId = safeDecodeParam(pathname.slice('/api/coa/payments/status/'.length));
      if (!isValidCoaTxnId(txnId)) {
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
        ...(settled.isExpired ? { isExpired: true } : {}),
        ...(settled.code ? { code: settled.code } : {}),
        message: settled.message,
        payment: safePayment,
        ...(isOwner && settled.unlockedModules ? { unlockedModules: settled.unlockedModules } : {})
      });
    }

    // 2. Admin Portal Backend Endpoints (/api/admin/coa/*)
    if (pathname.startsWith('/api/admin/coa/')) {
      const adminSession = await requireAdmin(req);

      // Isolated Dynamic COA Pricing Manager (strictly coa_config/pricing — never touches Typing App)
      if (method === 'GET' && pathname === '/api/admin/coa/pricing') {
        const result = await getCoaPricingWithHistory(firebaseAdmin.getFirestore());
        return sendJson(res, 200, { ok: true, ...result }, { 'Cache-Control': 'no-store' });
      }

      if (method === 'PUT' && pathname === '/api/admin/coa/pricing') {
        const body = await readJsonBody(req, 16 * 1024);
        const adminLabel = String(
          (adminSession && (adminSession.email || adminSession.name || adminSession.id)) || 'admin'
        );
        const result = await updateCoaPricing({
          firestore: firebaseAdmin.getFirestore(),
          pricingInput: body,
          updatedBy: adminLabel,
          note: body && typeof body.note === 'string' ? body.note : ''
        });
        return sendJson(res, 200, { ok: true, ...result }, { 'Cache-Control': 'no-store' });
      }

      if (method === 'POST' && pathname === '/api/admin/coa/pricing/reset') {
        const adminLabel = String(
          (adminSession && (adminSession.email || adminSession.name || adminSession.id)) || 'admin'
        );
        const result = await resetCoaPricing({
          firestore: firebaseAdmin.getFirestore(),
          updatedBy: adminLabel
        });
        return sendJson(res, 200, { ok: true, ...result }, { 'Cache-Control': 'no-store' });
      }

      if (method === 'POST' && pathname === '/api/admin/coa/email/test') {
        const adminKey = String((adminSession && (adminSession.id || adminSession.email)) || 'admin');
        adminEmailTestLimiter.check(`emailtest:${adminKey}`);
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
              amount: 149,
              status: 'PAID',
              planId: 'complete_pass (SAMPLE TEST)',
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
        if (uids.some(u => !isValidCoaStudentUid(u))) {
          throw createAppError('Invalid student UID format.', 400, 'INVALID_UID');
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
        const adminId = String((adminSession && (adminSession.id || adminSession.email)) || 'admin');
        const firestore = firebaseAdmin.getFirestore();
        const col = getCoaCollection(firestore, COA_COLLECTION);
        const updatedUids = [];
        const nowIso = new Date().toISOString();
        for (const uid of uids) {
          const docRef = col.doc(uid);
          const snap = await docRef.get();
          if (!snap || !snap.exists) continue;
          await docRef.set({ expiresAt, accessExpiresAt: expiresAt, expiryUpdatedAt: nowIso }, { merge: true });
          await writeAdminExpiryAudit({ firestore, uid, adminId, expiresAt, source: 'admin_bulk', updatedAt: nowIso });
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

      // COA APP: BULK DELETE STUDENTS (strictly coa_students + anonymized coa_payments + Auth; never touches Typing App students)
      if (method === 'POST' && pathname === '/api/admin/coa/students/bulk-delete') {
        const body = await readJsonBody(req, 64 * 1024);
        const rawUids = Array.isArray(body && body.uids) ? body.uids : [];
        const uids = [...new Set(rawUids.map(u => String(u || '').trim()).filter(Boolean))].slice(0, 500);
        if (!uids.length) {
          throw createAppError('uids must be a non-empty array.', 400, 'INVALID_UIDS');
        }
        if (uids.some(u => !isValidCoaStudentUid(u))) {
          throw createAppError('Invalid student UID format.', 400, 'INVALID_UID');
        }
        // F-16: Always delete Auth account on bulk-delete (ignore client skipAuthDelete)
        const adminId = String((adminSession && (adminSession.id || adminSession.email)) || 'admin');
        const firestore = firebaseAdmin.getFirestore();
        const deletedUids = [];
        let paymentsAnonymizedTotal = 0;
        let authDeletedTotal = 0;
        for (const uid of uids) {
          const result = await deleteCoaStudentAccount({
            firestore,
            firebaseAdmin,
            uid,
            deletedBy: adminId,
            source: 'admin_bulk',
            skipAuthDelete: false,
            config
          });
          if (!result.deleted) continue;
          deletedUids.push(uid);
          paymentsAnonymizedTotal += result.paymentsAnonymized;
          if (result.authDeleted && !result.authAlreadyMissing) authDeletedTotal += 1;
        }
        return sendJson(res, 200, {
          ok: true,
          deletedCount: deletedUids.length,
          deletedUids,
          paymentsAnonymizedTotal,
          authDeletedTotal,
          retentionYears: COA_PAYMENT_RETENTION_YEARS
        });
      }

      if (method === 'PATCH' && pathname.startsWith('/api/admin/coa/students/') && pathname.endsWith('/expiry')) {
        const uid = safeDecodeParam(
          pathname.slice('/api/admin/coa/students/'.length, -'/expiry'.length)
        );
        if (!isValidCoaStudentUid(uid)) {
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
        const firestore = firebaseAdmin.getFirestore();
        const col = getCoaCollection(firestore, COA_COLLECTION);
        const docRef = col.doc(uid);
        const snap = await docRef.get();
        if (!snap || !snap.exists) {
          return sendJson(res, 404, {
            ok: false,
            error: 'COA student not found.',
            code: 'COA_STUDENT_NOT_FOUND'
          });
        }
        const nowIso = new Date().toISOString();
        const adminId = String((adminSession && (adminSession.id || adminSession.email)) || 'admin');
        await docRef.set({ expiresAt, accessExpiresAt: expiresAt, expiryUpdatedAt: nowIso }, { merge: true });
        await writeAdminExpiryAudit({ firestore, uid, adminId, expiresAt, source: 'admin', updatedAt: nowIso });
        const expMs = expiresAt ? Date.parse(expiresAt) : NaN;
        const isExpired = Number.isFinite(expMs) && expMs < Date.now();
        return sendJson(res, 200, { ok: true, uid, expiresAt, accessExpiresAt: expiresAt, isExpired });
      }

      if (method === 'DELETE' && pathname.startsWith('/api/admin/coa/students/')) {
        const uid = safeDecodeParam(pathname.slice('/api/admin/coa/students/'.length));
        if (!isValidCoaStudentUid(uid)) {
          throw createAppError('Student UID is required.', 400, 'INVALID_UID');
        }
        const adminId = String((adminSession && (adminSession.id || adminSession.email)) || 'admin');
        const result = await deleteCoaStudentAccount({
          firestore: firebaseAdmin.getFirestore(),
          firebaseAdmin,
          uid,
          deletedBy: adminId,
          source: 'admin',
          config
        });
        if (!result.deleted) {
          return sendJson(res, 404, {
            ok: false,
            error: 'COA student not found.',
            code: 'COA_STUDENT_NOT_FOUND'
          });
        }
        return sendJson(res, 200, {
          ...result,
          deletedUid: uid
        });
      }

      if (method === 'GET' && pathname.startsWith('/api/admin/coa/students/')) {
        const uid = safeDecodeParam(pathname.slice('/api/admin/coa/students/'.length));
        if (!isValidCoaStudentUid(uid)) {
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
  COA_WEB_HANDOFFS_COLLECTION,
  COA_DELETION_LOGS_COLLECTION,
  COA_CONFIG_COLLECTION,
  COA_PRICING_DOC_ID,
  DEFAULT_COA_PRICING,
  COA_MODULES,
  KALAIMAGAL_BASE_URL,
  getActiveCoaPricing,
  getCoaPricingWithHistory,
  updateCoaPricing,
  resetCoaPricing,
  bustCoaPricingCache,
  validateCoaPricingInput,
  buildDerivedCoaPricing,
  createCoaRouteHandler,
  deleteCoaStudentAccount,
  buildStudentPayload,
  buildOverview,
  getSafeHttpsRedirectUrl,
  isValidCoaStudentUid,
  hashUidForAudit,
  hashHandoffCode,
  _debugWebHandoffCodes: webHandoffCodes
};
