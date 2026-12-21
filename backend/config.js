const fs = require('fs');
const path = require('path');

/**
 * Lightweight zero-dependency .env parser for local & CI runtime.
 */
function loadDotEnv(envFilePath) {
  if (!fs.existsSync(envFilePath)) return;
  const raw = fs.readFileSync(envFilePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv(path.resolve(__dirname, '..', '.env'));

function getConfig(overrides = {}) {
  const nodeEnv = overrides.nodeEnv || process.env.NODE_ENV || 'development';
  const jwtSecret = overrides.jwtSecret || process.env.JWT_SECRET || (
    nodeEnv === 'production' ? '' : 'dev-only-insecure-secret-change-in-production'
  );
  if (nodeEnv === 'production' && !jwtSecret) {
    throw new Error('FATAL: JWT_SECRET environment variable must be set in production.');
  }

  const paymentWebhookSecret = overrides.paymentWebhookSecret ?? process.env.PAYMENT_WEBHOOK_SECRET ?? (
    nodeEnv === 'production' ? '' : 'dev-payment-hmac-secret'
  );
  if (nodeEnv === 'production' && !paymentWebhookSecret) {
    throw new Error('FATAL: PAYMENT_WEBHOOK_SECRET environment variable must be set in production.');
  }

  const firebaseProjectId = overrides.firebaseProjectId ?? process.env.FIREBASE_PROJECT_ID ?? '';
  const firebaseServiceAccountPath = overrides.firebaseServiceAccountPath ?? process.env.FIREBASE_SERVICE_ACCOUNT_PATH ?? process.env.GOOGLE_APPLICATION_CREDENTIALS ?? '';
  const firebaseServiceAccountJson = overrides.firebaseServiceAccountJson ?? process.env.FIREBASE_SERVICE_ACCOUNT_JSON ?? '';
  const hasFirebaseCreds = Boolean(firebaseServiceAccountJson || firebaseServiceAccountPath || overrides.firestoreInstance || process.env.FIRESTORE_EMULATOR_HOST);

  const dbDriver = overrides.dbDriver || process.env.DB_DRIVER || (hasFirebaseCreds ? 'firestore' : 'json');

  const firebaseWebConfig = {
    apiKey: overrides.firebaseWebApiKey ?? process.env.FIREBASE_WEB_API_KEY ?? '',
    authDomain: overrides.firebaseAuthDomain ?? process.env.FIREBASE_AUTH_DOMAIN ?? (firebaseProjectId ? `${firebaseProjectId}.firebaseapp.com` : ''),
    projectId: firebaseProjectId,
    storageBucket: overrides.firebaseStorageBucket ?? process.env.FIREBASE_STORAGE_BUCKET ?? (firebaseProjectId ? `${firebaseProjectId}.appspot.com` : ''),
    messagingSenderId: overrides.firebaseMessagingSenderId ?? process.env.FIREBASE_MESSAGING_SENDER_ID ?? '',
    appId: overrides.firebaseAppId ?? process.env.FIREBASE_APP_ID ?? '',
    measurementId: overrides.firebaseMeasurementId ?? process.env.FIREBASE_MEASUREMENT_ID ?? '',
    googleWebClientId: overrides.googleClientId ?? process.env.GOOGLE_CLIENT_ID ?? ''
  };

  const adminAllowedEmails = (overrides.adminAllowedEmails ?? process.env.ADMIN_ALLOWED_EMAILS ?? overrides.adminBootstrapEmail ?? process.env.ADMIN_BOOTSTRAP_EMAIL ?? '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);

  const isCloudRuntime = Boolean(
    nodeEnv === 'production' ||
    process.env.K_SERVICE ||
    process.env.RENDER ||
    process.env.RAILWAY_ENVIRONMENT ||
    process.env.FLY_APP_NAME
  );

  return {
    nodeEnv,
    port: Number(overrides.port ?? process.env.PORT ?? 4000),
    host: overrides.host ?? process.env.HOST ?? (isCloudRuntime ? '0.0.0.0' : '127.0.0.1'),
    jwtSecret,
    tokenTtlSeconds: Number(overrides.tokenTtlSeconds ?? process.env.TOKEN_TTL_SECONDS ?? 60 * 60 * 24 * 7),
    dbDriver,
    dbPath: path.resolve(overrides.dbPath || process.env.DB_PATH || path.join(__dirname, 'data', 'store.json')),
    googleClientId: overrides.googleClientId ?? process.env.GOOGLE_CLIENT_ID ?? '',
    firebaseProjectId,
    firebaseServiceAccountPath,
    firebaseServiceAccountJson,
    firebaseWebConfig,
    adminAllowedEmails,
    allowedOrigins: (overrides.allowedOrigins || process.env.ALLOWED_ORIGINS || 'http://localhost:4000,http://localhost:3000,https://localhost,http://localhost,capacitor://localhost')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
    paymentWebhookSecret,
    phonepeEnv: String(overrides.phonepeEnv ?? process.env.PHONEPE_ENV ?? 'sandbox').trim().toLowerCase(),
    phonepeClientId: overrides.phonepeClientId ?? process.env.PHONEPE_CLIENT_ID ?? '',
    phonepeClientSecret: overrides.phonepeClientSecret ?? process.env.PHONEPE_CLIENT_SECRET ?? '',
    phonepeClientVersion: overrides.phonepeClientVersion ?? process.env.PHONEPE_CLIENT_VERSION ?? '1',
    phonepeMerchantId: overrides.phonepeMerchantId ?? process.env.PHONEPE_MERCHANT_ID ?? '',
    phonepeSaltKey: overrides.phonepeSaltKey ?? process.env.PHONEPE_SALT_KEY ?? '',
    phonepeSaltIndex: overrides.phonepeSaltIndex ?? process.env.PHONEPE_SALT_INDEX ?? '1',
    phonepeBaseUrl: overrides.phonepeBaseUrl ?? process.env.PHONEPE_BASE_URL ?? '',
    phonepeBridgeUrl: String(overrides.phonepeBridgeUrl ?? process.env.PHONEPE_BRIDGE_URL ?? '').trim().replace(/\/+$/, ''),
    phonepeBridgeSecret: String(overrides.phonepeBridgeSecret ?? process.env.PHONEPE_BRIDGE_SECRET ?? '').trim(),
    brevoApiKey: String(overrides.brevoApiKey ?? process.env.BREVO_API_KEY ?? '').trim(),
    brevoSenderEmail: String(overrides.brevoSenderEmail ?? process.env.BREVO_SENDER_EMAIL ?? '').trim(),
    brevoSenderName: String(overrides.brevoSenderName ?? process.env.BREVO_SENDER_NAME ?? 'K V N TECHNO LABS').trim(),
    brevoReplyToEmail: String(overrides.brevoReplyToEmail ?? process.env.BREVO_REPLY_TO_EMAIL ?? '').trim(),
    resendApiKey: overrides.resendApiKey ?? process.env.RESEND_API_KEY ?? '',
    emailFrom: overrides.emailFrom ?? process.env.EMAIL_FROM ?? 'no-reply@srikalaimagal.in',
    appPublicUrl: overrides.appPublicUrl ?? process.env.APP_PUBLIC_URL ?? '',
    adminBootstrapEmail: overrides.adminBootstrapEmail ?? process.env.ADMIN_BOOTSTRAP_EMAIL ?? '',
    adminBootstrapPassword: overrides.adminBootstrapPassword ?? process.env.ADMIN_BOOTSTRAP_PASSWORD ?? '',
    adminBootstrapName: overrides.adminBootstrapName ?? process.env.ADMIN_BOOTSTRAP_NAME ?? 'Institute Administrator',
    rateLimitWindowMs: Number(overrides.rateLimitWindowMs ?? process.env.RATE_LIMIT_WINDOW_MS ?? 15 * 60 * 1000),
    rateLimitAuthMax: Number(overrides.rateLimitAuthMax ?? process.env.RATE_LIMIT_AUTH_MAX ?? 25),
    rateLimitCheckoutMax: Number(overrides.rateLimitCheckoutMax ?? process.env.RATE_LIMIT_CHECKOUT_MAX ?? 40)
  };
}

module.exports = { getConfig, loadDotEnv };
