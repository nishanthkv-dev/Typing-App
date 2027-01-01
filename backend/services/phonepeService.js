const crypto = require('crypto');

let StandardCheckoutClient = null;
let StandardCheckoutPayRequest = null;
let PhonePeEnv = null;
try {
  const sdk = require('@phonepe-pg/pg-sdk-node');
  StandardCheckoutClient = sdk.StandardCheckoutClient;
  StandardCheckoutPayRequest = sdk.StandardCheckoutPayRequest;
  PhonePeEnv = sdk.Env;
} catch (_) {}

const SANDBOX_BASE_URL = 'https://api-preprod.phonepe.com/apis/pg-sandbox';
const PROD_BASE_URL = 'https://api.phonepe.com/apis/hermes';
const V2_SANDBOX_AUTH_URL = 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token';
const V2_PROD_AUTH_URL = 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token';
const V2_SANDBOX_PG_URL = 'https://api-preprod.phonepe.com/apis/pg-sandbox';
const V2_PROD_PG_URL = 'https://api.phonepe.com/apis/pg';

function isProdEnv(config) {
  return String((config && config.phonepeEnv) || '').trim().toLowerCase() === 'production';
}

const sdkClientCache = new Map();
function getSdkClient(config) {
  if (!StandardCheckoutClient || !config || !config.phonepeClientId || !config.phonepeClientSecret) {
    return null;
  }
  const prod = isProdEnv(config);
  const version = Number(config.phonepeClientVersion) || 1;
  const cacheKey = `${config.phonepeClientId}:${version}:${prod ? 'PROD' : 'SANDBOX'}`;
  if (sdkClientCache.has(cacheKey)) return sdkClientCache.get(cacheKey);
  const env = (prod && PhonePeEnv) ? PhonePeEnv.PRODUCTION : (PhonePeEnv ? PhonePeEnv.SANDBOX : (prod ? 'PRODUCTION' : 'SANDBOX'));
  const client = StandardCheckoutClient.getInstance(config.phonepeClientId, config.phonepeClientSecret, version, env);
  sdkClientCache.set(cacheKey, client);
  return client;
}

const DEFAULT_PHONEPE_TIMEOUT_MS = 15000;

async function fetchWithTimeout(fetchImpl, url, options = {}, timeoutMs = DEFAULT_PHONEPE_TIMEOUT_MS) {
  const resolvedTimeout = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
    ? Number(timeoutMs)
    : DEFAULT_PHONEPE_TIMEOUT_MS;
  const controller = new AbortController();
  const callerSignal = options && options.signal;
  let onCallerAbort = null;
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      onCallerAbort = () => controller.abort(callerSignal.reason);
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }
  const timer = setTimeout(() => {
    const err = new Error(`PhonePe request timed out after ${resolvedTimeout}ms`);
    err.name = 'AbortError';
    controller.abort(err);
  }, resolvedTimeout);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (callerSignal && onCallerAbort) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}

async function getV2AccessToken(config, fetchImpl = global.fetch) {
  const authUrl = isProdEnv(config) ? V2_PROD_AUTH_URL : V2_SANDBOX_AUTH_URL;
  const body = new URLSearchParams({
    client_id: config.phonepeClientId,
    client_version: String(config.phonepeClientVersion || '1'),
    client_secret: config.phonepeClientSecret,
    grant_type: 'client_credentials'
  });
  const resp = await fetchWithTimeout(
    fetchImpl,
    authUrl,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    },
    config && config.phonepeTimeoutMs
  );
  const data = await resp.json();
  if (!data || !data.access_token) {
    throw new Error((data && data.message) || 'Failed to obtain PhonePe v2 OAuth token');
  }
  return data.access_token;
}

function getPhonePeBaseUrl(config) {
  if (config.phonepeBaseUrl) return String(config.phonepeBaseUrl).replace(/\/$/, '');
  return isProdEnv(config) ? PROD_BASE_URL : SANDBOX_BASE_URL;
}

function computeXVerify(payloadStr, saltKey, saltIndex = '1') {
  const hash = crypto.createHash('sha256').update(String(payloadStr) + String(saltKey)).digest('hex');
  return `${hash}###${saltIndex}`;
}

function verifyPhonePeWebhookSignature(rawBodyBase64, xVerifyHeader, saltKey, saltIndex = '1') {
  if (!rawBodyBase64 || !xVerifyHeader || !saltKey) return false;
  const expected = computeXVerify(rawBodyBase64, saltKey, saltIndex);
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(xVerifyHeader).trim()));
  } catch (_) {
    return false;
  }
}

const BRIDGE_USER_AGENT = 'TypingThalaiva-COA-Backend/1.0';

function parseRetryAfterMs(headerVal) {
  if (headerVal === null || headerVal === undefined) return NaN;
  const raw = String(headerVal).trim();
  if (!raw) return NaN;
  const secs = Number(raw);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.round(secs * 1000);
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return NaN;
}

async function fetchBridgeWithRetry(fetchImpl, url, options, maxRetries = 1, timeoutMs = DEFAULT_PHONEPE_TIMEOUT_MS) {
  let lastResp = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    lastResp = await fetchWithTimeout(fetchImpl, url, options, timeoutMs);
    if (![429, 502, 503, 504].includes(lastResp.status) || attempt === maxRetries) {
      return lastResp;
    }
    const retryAfterHeader = lastResp.headers && typeof lastResp.headers.get === 'function'
      ? lastResp.headers.get('retry-after')
      : null;
    const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
    const delayMs = Number.isFinite(retryAfterMs) && retryAfterMs > 0
      ? Math.min(4000, retryAfterMs)
      : (attempt === 0 ? 1200 : 2500);
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return lastResp;
}

const bridgeStatusCooldownCache = new Map();
const BRIDGE_STATUS_COOLDOWN_MS = 3500;
const BRIDGE_STATUS_429_MAX_COOLDOWN_MS = 5000;

async function initiatePhonePePayment({
  config,
  merchantOrderId,
  amountPaise,
  studentId,
  studentPhone,
  redirectUrl,
  callbackUrl,
  message,
  fetchImpl = global.fetch
}) {
  const checkoutMsg = message || 'Course Enrollment - Typing Thalaiva';
  if (config.phonepeBridgeUrl && config.phonepeBridgeSecret) {
    const isCoaOrder = String(merchantOrderId || '').startsWith('COA_');
    const defaultReturn = isCoaOrder
      ? `https://typing-app-docs.vercel.app/coa-payment-return.html?txnId=${encodeURIComponent(merchantOrderId)}`
      : `${config.appPublicUrl || 'https://typing-thalaiva-backend.onrender.com'}/courses`;
    const resolvedRedirectUrl = redirectUrl || defaultReturn;
    const resp = await fetchBridgeWithRetry(
      fetchImpl,
      `${config.phonepeBridgeUrl}/api/payment/phonepe/bridge/initiate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': BRIDGE_USER_AGENT,
          'x-tt-bridge-secret': config.phonepeBridgeSecret
        },
        body: JSON.stringify({
          merchantOrderId,
          amountPaise: Math.round(Number(amountPaise)),
          returnUrl: resolvedRedirectUrl,
          redirectUrl: resolvedRedirectUrl,
          redirectMode: 'REDIRECT',
          callbackUrl: callbackUrl || undefined,
          message: checkoutMsg
        })
      },
      1,
      config && config.phonepeTimeoutMs
    );
    const data = await resp.json().catch(() => ({}));
    const redirectTarget = (data && data.redirectUrl) || null;
    const retryAfterMs = resp.status === 429 && resp.headers && typeof resp.headers.get === 'function'
      ? parseRetryAfterMs(resp.headers.get('retry-after'))
      : NaN;
    const retryAfterSec = Number.isFinite(retryAfterMs) && retryAfterMs > 0
      ? Math.ceil(Math.min(retryAfterMs, 60000) / 1000)
      : undefined;
    if (!resp.ok) {
      console.warn(`[PhonePe Bridge] initiate failed: HTTP ${resp.status} for ${merchantOrderId}`);
    }
    const friendlyError = resp.status === 429
      ? 'Payment gateway is momentarily busy. Please tap Retry in a few seconds.'
      : (resp.status >= 500
        ? 'Payment gateway is temporarily unavailable. Please retry shortly.'
        : ((data && data.error) || `Payment initiation failed (HTTP ${resp.status}).`));
    return {
      configured: true,
      blocked: false,
      httpStatus: resp.status,
      ...(retryAfterSec ? { retryAfterSec } : {}),
      ok: Boolean(resp.ok && redirectTarget),
      code: data && (data.error || (redirectTarget ? 'INITIATED' : `BRIDGE_HTTP_${resp.status}`)),
      redirectUrl: redirectTarget,
      error: !resp.ok ? friendlyError : undefined,
      raw: data
    };
  }
  if (config.phonepeClientId && config.phonepeClientSecret) {
    const resolvedRedirectUrl = redirectUrl || `${config.appPublicUrl || 'https://typing-thalaiva-backend.onrender.com'}/api/payments/phonepe/redirect`;
    if (fetchImpl === global.fetch && StandardCheckoutClient && StandardCheckoutPayRequest) {
      const client = getSdkClient(config);
      if (client) {
        const payRequest = StandardCheckoutPayRequest.builder()
          .merchantOrderId(merchantOrderId)
          .amount(Math.round(Number(amountPaise)))
          .redirectUrl(resolvedRedirectUrl)
          .message('Course Enrollment - Typing Thalaiva')
          .build();
        const data = await client.pay(payRequest);
        const redirectTarget = (data && data.redirectUrl) || null;
        return {
          configured: true,
          blocked: false,
          ok: Boolean(redirectTarget || (data && data.orderId)),
          code: data && (data.state || data.code),
          redirectUrl: redirectTarget,
          raw: data
        };
      }
    }
    const token = await getV2AccessToken(config, fetchImpl);
    const pgBase = isProdEnv(config) ? V2_PROD_PG_URL : V2_SANDBOX_PG_URL;
    const resp = await fetchWithTimeout(
      fetchImpl,
      `${pgBase}/checkout/v2/pay`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `O-Bearer ${token}`
        },
        body: JSON.stringify({
          merchantOrderId,
          amount: Math.round(Number(amountPaise)),
          paymentFlow: {
            type: 'PG_CHECKOUT',
            merchantUrls: {
              redirectUrl: resolvedRedirectUrl
            }
          },
          metaInfo: { udf1: studentId, udf2: studentPhone || '' }
        })
      },
      config && config.phonepeTimeoutMs
    );
    const data = await resp.json();
    const redirectTarget = (data && data.redirectUrl) || null;
    return {
      configured: true,
      blocked: false,
      ok: Boolean(redirectTarget || (data && data.orderId)),
      code: data && (data.state || data.code),
      redirectUrl: redirectTarget,
      raw: data
    };
  }
  if (!config.phonepeMerchantId || !config.phonepeSaltKey) {
    return {
      configured: false,
      blocked: true,
      code: 'PHONEPE_SANDBOX_CREDENTIALS_MISSING',
      error: 'PhonePe sandbox credentials (PHONEPE_MERCHANT_ID / PHONEPE_SALT_KEY) are not configured.'
    };
  }
  const baseUrl = getPhonePeBaseUrl(config);
  const payloadObj = {
    merchantId: config.phonepeMerchantId,
    merchantTransactionId: merchantOrderId,
    merchantUserId: studentId,
    amount: Math.round(Number(amountPaise)),
    redirectUrl: redirectUrl || `${config.appPublicUrl || 'http://localhost:4000'}/api/payments/phonepe/redirect`,
    redirectMode: 'REDIRECT',
    callbackUrl: callbackUrl || `${config.appPublicUrl || 'http://localhost:4000'}/api/payments/phonepe/webhook`,
    mobileNumber: studentPhone || undefined,
    paymentInstrument: { type: 'PAY_PAGE' }
  };
  const base64Payload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64');
  const xVerify = computeXVerify(`${base64Payload}/pg/v1/pay`, config.phonepeSaltKey, config.phonepeSaltIndex || '1');

  const resp = await fetchWithTimeout(
    fetchImpl,
    `${baseUrl}/pg/v1/pay`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-VERIFY': xVerify
      },
      body: JSON.stringify({ request: base64Payload })
    },
    config && config.phonepeTimeoutMs
  );
  const data = await resp.json();
  const redirectTarget = data && data.data && data.data.instrumentResponse && data.data.instrumentResponse.redirectInfo
    ? data.data.instrumentResponse.redirectInfo.url
    : null;
  return {
    configured: true,
    blocked: false,
    ok: Boolean(data && data.success),
    code: data && data.code,
    redirectUrl: redirectTarget,
    raw: data
  };
}

function parseAmountPaise(val) {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? Math.round(num) : NaN;
}

function extractCurrency(data) {
  const raw = (data && (data.currency || (Array.isArray(data.paymentDetails) && data.paymentDetails[0] && data.paymentDetails[0].currency))) || '';
  const trimmed = String(raw).trim().toUpperCase();
  return trimmed || null;
}

function mapV2StatusPayload(data) {
  const stateCode = String((data && data.state) || (data && data.code) || '').toUpperCase();
  const mappedStatus = stateCode === 'COMPLETED' || stateCode === 'PAYMENT_SUCCESS'
    ? 'PAID'
    : (stateCode === 'PENDING' || stateCode === 'PAYMENT_PENDING' ? 'PENDING' : 'FAILED');
  const txnId = data && Array.isArray(data.paymentDetails) && data.paymentDetails[0]
    ? data.paymentDetails[0].transactionId
    : (data && data.orderId ? data.orderId : null);
  return {
    configured: true,
    blocked: false,
    status: mappedStatus,
    gatewayTxnId: txnId,
    amountPaise: parseAmountPaise(data && data.amount),
    currency: extractCurrency(data),
    code: stateCode,
    raw: data
  };
}

async function checkPhonePeOrderStatus({ config, merchantOrderId, fetchImpl = global.fetch }) {
  if (config.phonepeBridgeUrl && config.phonepeBridgeSecret) {
    const cached = bridgeStatusCooldownCache.get(merchantOrderId);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.result;
    }
    const resp = await fetchBridgeWithRetry(
      fetchImpl,
      `${config.phonepeBridgeUrl}/api/payment/phonepe/bridge/status/${encodeURIComponent(merchantOrderId)}`,
      {
        method: 'GET',
        headers: {
          'User-Agent': BRIDGE_USER_AGENT,
          'x-tt-bridge-secret': config.phonepeBridgeSecret
        }
      },
      2,
      config && config.phonepeTimeoutMs
    );
    const payload = await resp.json().catch(() => ({}));
    if (!resp.ok || !payload || !payload.data) {
      console.warn(`[PhonePe Bridge] status failed: HTTP ${resp.status} for ${merchantOrderId}`);
      const retryAfterMs = resp.status === 429 && resp.headers && typeof resp.headers.get === 'function'
        ? parseRetryAfterMs(resp.headers.get('retry-after'))
        : NaN;
      const retryAfterSec = Number.isFinite(retryAfterMs) && retryAfterMs > 0
        ? Math.ceil(Math.min(retryAfterMs, 60000) / 1000)
        : undefined;
      const failedRes = {
        configured: true,
        blocked: true,
        httpStatus: resp.status,
        ...(retryAfterSec ? { retryAfterSec } : {}),
        code: (payload && payload.error) || `BRIDGE_HTTP_${resp.status}`
      };
      if (resp.status === 429) {
        const cooldownMs = Number.isFinite(retryAfterMs) && retryAfterMs > 0
          ? Math.min(BRIDGE_STATUS_429_MAX_COOLDOWN_MS, Math.max(BRIDGE_STATUS_COOLDOWN_MS, retryAfterMs))
          : BRIDGE_STATUS_COOLDOWN_MS;
        bridgeStatusCooldownCache.set(merchantOrderId, { expiresAt: Date.now() + cooldownMs, result: failedRes });
        if (bridgeStatusCooldownCache.size > 500) {
          const oldestKey = bridgeStatusCooldownCache.keys().next().value;
          if (oldestKey) bridgeStatusCooldownCache.delete(oldestKey);
        }
      }
      return failedRes;
    }
    const mapped = mapV2StatusPayload(payload.data);
    bridgeStatusCooldownCache.set(merchantOrderId, { expiresAt: Date.now() + BRIDGE_STATUS_COOLDOWN_MS, result: mapped });
    if (bridgeStatusCooldownCache.size > 500) {
      const oldestKey = bridgeStatusCooldownCache.keys().next().value;
      if (oldestKey) bridgeStatusCooldownCache.delete(oldestKey);
    }
    return mapped;
  }
  if (config.phonepeClientId && config.phonepeClientSecret) {
    let data = null;
    if (fetchImpl === global.fetch && StandardCheckoutClient) {
      const client = getSdkClient(config);
      if (client) {
        data = await client.getOrderStatus(merchantOrderId, true);
      }
    }
    if (!data) {
      const token = await getV2AccessToken(config, fetchImpl);
      const pgBase = isProdEnv(config) ? V2_PROD_PG_URL : V2_SANDBOX_PG_URL;
      const resp = await fetchWithTimeout(
        fetchImpl,
        `${pgBase}/checkout/v2/order/${encodeURIComponent(merchantOrderId)}/status`,
        {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `O-Bearer ${token}`
          }
        },
        config && config.phonepeTimeoutMs
      );
      data = await resp.json();
    }
    return mapV2StatusPayload(data);
  }
  if (!config.phonepeMerchantId || !config.phonepeSaltKey) {
    return {
      configured: false,
      blocked: true,
      code: 'PHONEPE_SANDBOX_CREDENTIALS_MISSING'
    };
  }
  const baseUrl = getPhonePeBaseUrl(config);
  const statusPath = `/pg/v1/status/${config.phonepeMerchantId}/${merchantOrderId}`;
  const xVerify = computeXVerify(statusPath, config.phonepeSaltKey, config.phonepeSaltIndex || '1');
  const resp = await fetchWithTimeout(
    fetchImpl,
    `${baseUrl}${statusPath}`,
    {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-VERIFY': xVerify,
        'X-MERCHANT-ID': config.phonepeMerchantId
      }
    },
    config && config.phonepeTimeoutMs
  );
  const data = await resp.json();
  const stateCode = String((data && data.code) || (data && data.data && data.data.state) || '').toUpperCase();
  const mappedStatus = stateCode === 'PAYMENT_SUCCESS' || stateCode === 'COMPLETED'
    ? 'PAID'
    : (stateCode === 'PAYMENT_PENDING' || stateCode === 'PENDING' ? 'PENDING' : 'FAILED');
  return {
    configured: true,
    blocked: false,
    status: mappedStatus,
    gatewayTxnId: data && data.data && data.data.transactionId ? data.data.transactionId : null,
    amountPaise: parseAmountPaise(data && data.data && data.data.amount),
    currency: extractCurrency(data && data.data),
    code: stateCode,
    raw: data
  };
}

module.exports = {
  computeXVerify,
  verifyPhonePeWebhookSignature,
  initiatePhonePePayment,
  checkPhonePeOrderStatus
};
