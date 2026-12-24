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

async function getV2AccessToken(config, fetchImpl = global.fetch) {
  const authUrl = isProdEnv(config) ? V2_PROD_AUTH_URL : V2_SANDBOX_AUTH_URL;
  const body = new URLSearchParams({
    client_id: config.phonepeClientId,
    client_version: String(config.phonepeClientVersion || '1'),
    client_secret: config.phonepeClientSecret,
    grant_type: 'client_credentials'
  });
  const resp = await fetchImpl(authUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });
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

async function fetchBridgeWithRetry(fetchImpl, url, options, maxRetries = 2) {
  let lastResp = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    lastResp = await fetchImpl(url, options);
    if (![429, 502, 503, 504].includes(lastResp.status) || attempt === maxRetries) {
      return lastResp;
    }
    const retryAfterHeader = lastResp.headers && typeof lastResp.headers.get === 'function'
      ? Number(lastResp.headers.get('retry-after'))
      : NaN;
    const delayMs = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
      ? Math.min(4000, Math.round(retryAfterHeader * 1000))
      : (attempt === 0 ? 1200 : 2500);
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return lastResp;
}

const bridgeStatusCooldownCache = new Map();
const BRIDGE_STATUS_COOLDOWN_MS = 3500;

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
      }
    );
    const data = await resp.json().catch(() => ({}));
    const redirectTarget = (data && data.redirectUrl) || null;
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
    const resp = await fetchImpl(`${pgBase}/checkout/v2/pay`, {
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
    });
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

  const resp = await fetchImpl(`${baseUrl}/pg/v1/pay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-VERIFY': xVerify
    },
    body: JSON.stringify({ request: base64Payload })
  });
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
    amountPaise: data && data.amount ? Number(data.amount) : null,
    code: stateCode,
    raw: data
  };
}

async function checkPhonePeOrderStatus({ config, merchantOrderId, fetchImpl = global.fetch }) {
  if (config.phonepeBridgeUrl && config.phonepeBridgeSecret) {
    const cached = bridgeStatusCooldownCache.get(merchantOrderId);
    if (cached && (Date.now() - cached.at) < BRIDGE_STATUS_COOLDOWN_MS) {
      return cached.result;
    }
    const resp = await fetchBridgeWithRetry(
      fetchImpl,
      `${config.phonepeBridgeUrl}/api/payment/phonepe/bridge/status/${encodeURIComponent(merchantOrderId)}`,
      {
        method: 'GET',
        headers: {
          'x-tt-bridge-secret': config.phonepeBridgeSecret
        }
      }
    );
    const payload = await resp.json().catch(() => ({}));
    if (!resp.ok || !payload || !payload.data) {
      console.warn(`[PhonePe Bridge] status failed: HTTP ${resp.status} for ${merchantOrderId}`);
      return {
        configured: true,
        blocked: true,
        code: (payload && payload.error) || `BRIDGE_HTTP_${resp.status}`
      };
    }
    const mapped = mapV2StatusPayload(payload.data);
    bridgeStatusCooldownCache.set(merchantOrderId, { at: Date.now(), result: mapped });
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
      const resp = await fetchImpl(`${pgBase}/checkout/v2/order/${encodeURIComponent(merchantOrderId)}/status`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `O-Bearer ${token}`
        }
      });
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
  const resp = await fetchImpl(`${baseUrl}${statusPath}`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-VERIFY': xVerify,
      'X-MERCHANT-ID': config.phonepeMerchantId
    }
  });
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
    amountPaise: data && data.data && data.data.amount ? Number(data.data.amount) : null,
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
