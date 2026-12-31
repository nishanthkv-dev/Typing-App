const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { JSDOM } = require('jsdom');
const { createServer } = require('./backend/server');
const { computeXVerify } = require('./backend/services/phonepeService');

const tmpDb = path.join(os.tmpdir(), `tt_audit_${Date.now()}.json`);

async function reqJson(baseUrl, method, p, body, headers = {}) {
  const res = await fetch(`${baseUrl}${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

(async () => {
  let phonepeMode = 'v2_paid';
  let mockPaidAmountPaise = 24900;
  let webhookCheckCalls = 0;
  let emailFailMode = false;
  const sentEmails = [];

  const mockEmailSendFn = async (payload) => {
    if (emailFailMode) {
      throw new Error('Simulated Resend 503 transient failure');
    }
    sentEmails.push(payload);
    return { sent: true, provider: 'mock_resend' };
  };

  const mockPhonePeFetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('/oauth/token')) {
      return { json: async () => ({ access_token: 'mock_v2_token_123' }) };
    }
    if (u.includes('/checkout/v2/pay')) {
      return { json: async () => ({ orderId: 'OMO_MOCK_1', state: 'PENDING', redirectUrl: 'https://mercury-t2.phonepe.com/transact/pgv3?token=mock' }) };
    }
    if (u.includes('/checkout/v2/order/')) {
      webhookCheckCalls++;
      if (phonepeMode === 'v2_failed') {
        return { json: async () => ({ state: 'FAILED', amount: mockPaidAmountPaise }) };
      }
      return {
        json: async () => ({
          orderId: 'OMO_MOCK_1',
          state: 'COMPLETED',
          amount: mockPaidAmountPaise,
          paymentDetails: [{ transactionId: 'PP_V2_TXN_999' }]
        })
      };
    }
    return { json: async () => ({}) };
  };

  const mockVerifyFirebase = async (token) => {
    if (token === 'valid_fb_user_a') {
      return { uid: 'fb_uid_a', email: 'studenta@example.com', name: 'Student A', email_verified: true, firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['g_sub_a'] } } };
    }
    if (token === 'valid_fb_user_b') {
      return { uid: 'fb_uid_b', email: 'studentb@example.com', name: 'Student B', email_verified: true, firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['g_sub_b'] } } };
    }
    throw Object.assign(new Error('Invalid or expired Firebase ID token.'), { code: 'INVALID_FIREBASE_TOKEN' });
  };

  const app = createServer({
    dbDriver: 'json',
    dbPath: tmpDb,
    port: 0,
    host: '127.0.0.1',
    nodeEnv: 'test',
    phonepeClientId: 'MOCK_CLIENT_ID',
    phonepeClientSecret: 'MOCK_CLIENT_SECRET',
    phonepeClientVersion: '1',
    phonepeSaltKey: 'test_salt_key',
    phonepeSaltIndex: '1',
    phonepeFetch: mockPhonePeFetch,
    verifyFirebaseTokenFn: mockVerifyFirebase,
    emailSendFn: mockEmailSendFn,
    adminBootstrapEmail: 'admin@test.local',
    adminBootstrapPassword: 'StrongAdminPass!123'
  });

  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;

  try {
    console.log('--- 1. GOOGLE / FIREBASE AUTH SECURITY TESTS ---');
    // 1.1 New user Google/Firebase sign-in
    const loginA1 = await reqJson(baseUrl, 'POST', '/api/auth/firebase', { idToken: 'valid_fb_user_a' });
    assert.strictEqual(loginA1.status, 200, 'New Firebase Google user signs in');
    const tokenA = loginA1.data.token;
    const userAId = loginA1.data.user.id;

    // 1.2 Returning user sign-in (no duplicate account, new session supersedes old token)
    const loginA2 = await reqJson(baseUrl, 'POST', '/api/auth/firebase', { idToken: 'valid_fb_user_a' });
    assert.strictEqual(loginA2.status, 200, 'Returning Firebase Google user signs in');
    assert.strictEqual(loginA2.data.user.id, userAId, 'No duplicate student record created');
    const activeTokenA = loginA2.data.token;

    // 1.3 Invalid / expired Firebase token rejected
    const badTok = await reqJson(baseUrl, 'POST', '/api/auth/firebase', { idToken: 'tampered_or_expired' });
    assert.strictEqual(badTok.status, 401, 'Invalid/expired Firebase token rejected with 401');

    // 1.4 Client cannot impersonate another student via body fields
    const impersonate = await reqJson(baseUrl, 'POST', '/api/auth/firebase', {
      idToken: 'valid_fb_user_b',
      uid: userAId,
      email: 'studenta@example.com'
    });
    assert.strictEqual(impersonate.status, 200);
    assert.notStrictEqual(impersonate.data.user.id, userAId, 'Body uid/email cannot override verified Firebase token');
    const tokenB = impersonate.data.token;

    // 1.5 Double-tap guard in StudentPortal.handleGoogleAuth
    const html = fs.readFileSync(path.join(__dirname, 'www', 'index.html'), 'utf8');
    const portalJs = fs.readFileSync(path.join(__dirname, 'www', 'js', 'student_portal.js'), 'utf8');
    const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only' });
    dom.window.eval(portalJs);
    let fbSignInCalls = 0;
    dom.window.FirebaseService = {
      signInWithGoogle: async () => {
        fbSignInCalls++;
        await new Promise(r => setTimeout(r, 40));
        throw new Error('Cancelled');
      }
    };
    dom.window.StudentPortal.loadPublicConfig = async () => {};
    dom.window.TYPING_API_BASE = baseUrl;
    const p1 = dom.window.StudentPortal.handleGoogleAuth().catch(() => {});
    const p2 = dom.window.StudentPortal.handleGoogleAuth().catch(() => {});
    await Promise.all([p1, p2]);
    assert.strictEqual(fbSignInCalls, 1, 'Double-tap on Continue with Google triggers only 1 sign-in flow');

    console.log('--- 2. PHONEPE PAYMENT SECURITY & LIFECYCLE TESTS ---');
    // 2.1 Tampered amount in initiate body is ignored by server
    const initA = await reqJson(baseUrl, 'POST', '/api/payments/phonepe/initiate', {
      courseId: 'coa_exam',
      amount: 1,
      finalAmount: 0,
      idempotencyKey: 'idem_audit_1'
    }, { Authorization: `Bearer ${activeTokenA}` });
    assert.strictEqual(initA.status, 201);
    assert.strictEqual(initA.data.purchase.finalAmount, 249, 'Server enforces authoritative course price (249 INR)');
    const orderA = initA.data.merchantOrderId;

    // 2.2 Simultaneous duplicate initiation with same idempotencyKey replays order
    const initA2 = await reqJson(baseUrl, 'POST', '/api/payments/phonepe/initiate', {
      courseId: 'coa_exam',
      idempotencyKey: 'idem_audit_1'
    }, { Authorization: `Bearer ${activeTokenA}` });
    assert.strictEqual(initA2.status, 201);
    assert.strictEqual(initA2.data.idempotentReplay, true, 'Duplicate idempotencyKey replays existing order');
    assert.strictEqual(initA2.data.merchantOrderId, orderA);

    // 2.3 Student B cannot query Student A's payment status
    const unauthStatus = await reqJson(baseUrl, 'GET', `/api/payments/phonepe/status/${orderA}`, undefined, { Authorization: `Bearer ${tokenB}` });
    assert.strictEqual(unauthStatus.status, 404, 'Student B cannot access Student A order status');

    // 2.4 Invalid v1 X-VERIFY webhook rejected
    const v1Payload = Buffer.from(JSON.stringify({ code: 'PAYMENT_SUCCESS', data: { merchantTransactionId: orderA, transactionId: 'T1', amount: 24900 } })).toString('base64');
    const badWh = await reqJson(baseUrl, 'POST', '/api/payments/phonepe/webhook', { response: v1Payload }, { 'x-verify': 'fake_sig###1' });
    assert.strictEqual(badWh.status, 401, 'Invalid PhonePe webhook signature rejected with 401');

    // 2.5 Amount mismatch in v1 webhook rejected
    const badAmtPayload = Buffer.from(JSON.stringify({ code: 'PAYMENT_SUCCESS', data: { merchantTransactionId: orderA, transactionId: 'T1', amount: 100 } })).toString('base64');
    const badAmtSig = computeXVerify(badAmtPayload, 'test_salt_key', '1');
    const badAmtWh = await reqJson(baseUrl, 'POST', '/api/payments/phonepe/webhook', { response: badAmtPayload }, { 'x-verify': badAmtSig });
    assert.strictEqual(badAmtWh.status, 400, 'Amount mismatch in webhook rejected with 400');

    // 2.6 Amount mismatch in v2 status polling rejected
    mockPaidAmountPaise = 100;
    const badStatus = await reqJson(baseUrl, 'GET', `/api/payments/phonepe/status/${orderA}`, undefined, { Authorization: `Bearer ${activeTokenA}` });
    assert.strictEqual(badStatus.status, 400, 'Amount mismatch in PhonePe status check rejected with 400');

    // 2.7 Failed payment does NOT unlock course
    const initB = await reqJson(baseUrl, 'POST', '/api/payments/phonepe/initiate', {
      courseId: 'coa_exam',
      idempotencyKey: 'idem_audit_b'
    }, { Authorization: `Bearer ${tokenB}` });
    assert.strictEqual(initB.status, 201);
    phonepeMode = 'v2_failed';
    const failSt = await reqJson(baseUrl, 'GET', `/api/payments/phonepe/status/${initB.data.merchantOrderId}`, undefined, { Authorization: `Bearer ${tokenB}` });
    assert.strictEqual(failSt.status, 200);
    assert.strictEqual(failSt.data.status, 'FAILED');
    const dashB = await reqJson(baseUrl, 'GET', '/api/student/dashboard', undefined, { Authorization: `Bearer ${tokenB}` });
    assert.strictEqual(dashB.data.entitlement.isPremium, false, 'Failed payment never grants entitlement');

    // 2.8 PhonePe v2 webhook cross-verifies via server-to-server status API, unlocks once, and replay is idempotent
    phonepeMode = 'v2_paid';
    mockPaidAmountPaise = 24900;
    const wh1 = await reqJson(baseUrl, 'POST', '/api/payments/phonepe/webhook', { event: 'checkout.order.completed', payload: { merchantOrderId: orderA } });
    assert.strictEqual(wh1.status, 200);
    assert.strictEqual(wh1.data.status, 'PAID');
    const wh2 = await reqJson(baseUrl, 'POST', '/api/payments/phonepe/webhook', { event: 'checkout.order.completed', payload: { merchantOrderId: orderA } });
    assert.strictEqual(wh2.status, 200);
    const dashA = await reqJson(baseUrl, 'GET', '/api/student/dashboard', undefined, { Authorization: `Bearer ${activeTokenA}` });
    assert.strictEqual(dashA.data.allEnrollments.filter(e => e.courseId === 'coa_exam').length, 1, 'Replayed webhook creates only 1 enrollment');
    assert.strictEqual(dashA.data.allEnrollments[0].paymentStatus, 'verified');
    assert(webhookCheckCalls >= 2, 'v2 webhook cross-verified via server-to-server order status API');

    console.log('--- 3. PAYMENT CONFIRMATION EMAIL & IDEMPOTENCY TESTS ---');
    // 3.1 Exactly 1 email sent for Student A despite duplicate webhook & status check
    const statusCheckAfterPaid = await reqJson(baseUrl, 'GET', `/api/payments/phonepe/status/${orderA}`, undefined, { Authorization: `Bearer ${activeTokenA}` });
    assert.strictEqual(statusCheckAfterPaid.status, 200);
    assert.strictEqual(sentEmails.length, 1, 'Exactly 1 confirmation email sent across initial webhook + replay + status check');
    const mailA = sentEmails[0];
    assert.strictEqual(mailA.to, 'studenta@example.com', 'Email TO matches authenticated Google email');
    const bccList = Array.isArray(mailA.bcc) ? mailA.bcc : [mailA.bcc];
    assert(bccList.includes('nishanthnarayanaoff@gmail.com'), 'Email BCC includes required address');
    assert(!mailA.html.includes('nishanthnarayanaoff@gmail.com'), 'BCC address never exposed in HTML body');
    assert(mailA.subject.includes('Payment Successful'), 'Subject confirms payment success');
    assert(mailA.html.includes('Student A') && mailA.html.includes('249') && /successful/i.test(mailA.html) && mailA.html.includes('PP_V2_TXN_999'), 'Email body includes student, amount, status, and PhonePe txn ID');

    // 3.2 Email provider failure does not revoke payment/course access, records failure, and retries safely
    const loginC = await reqJson(baseUrl, 'POST', '/api/auth/register', { name: 'Student C', email: 'studentc@example.com', password: 'StrongPassword!123', phone: '9876500000' });
    assert.strictEqual(loginC.status, 201);
    const tokenC = loginC.data.token;
    const initC = await reqJson(baseUrl, 'POST', '/api/payments/phonepe/initiate', { courseId: 'coa_exam', idempotencyKey: 'idem_email_fail' }, { Authorization: `Bearer ${tokenC}` });
    assert.strictEqual(initC.status, 201);
    emailFailMode = true;
    const whC1 = await reqJson(baseUrl, 'POST', '/api/payments/phonepe/webhook', { event: 'checkout.order.completed', payload: { merchantOrderId: initC.data.merchantOrderId } });
    assert.strictEqual(whC1.status, 200);
    const dashC = await reqJson(baseUrl, 'GET', '/api/student/dashboard', undefined, { Authorization: `Bearer ${tokenC}` });
    assert.strictEqual(dashC.data.entitlement.isPremium, true, 'Course remains unlocked even when email provider fails');
    assert.strictEqual(sentEmails.length, 1, 'Failed email attempt not counted as sent');

    // Recover email provider and retry via status/webhook
    emailFailMode = false;
    const whC2 = await reqJson(baseUrl, 'POST', '/api/payments/phonepe/webhook', { event: 'checkout.order.completed', payload: { merchantOrderId: initC.data.merchantOrderId } });
    assert.strictEqual(whC2.status, 200);
    assert.strictEqual(sentEmails.length, 2, 'Retry succeeds once provider recovers');
    assert.strictEqual(sentEmails[1].to, 'studentc@example.com', 'Retry sends to Student C only');

    // Replay again -> no duplicate email
    await reqJson(baseUrl, 'POST', '/api/payments/phonepe/webhook', { event: 'checkout.order.completed', payload: { merchantOrderId: initC.data.merchantOrderId } });
    assert.strictEqual(sentEmails.length, 2, 'No duplicate email after successful retry');

    console.log('--- 4. GOOGLE PLAY POLICY COMPLIANCE CHECKS ---');
    /**
     * Validates that a source AndroidManifest.xml strips SCHEDULE_EXACT_ALARM
     * via tools:node="remove" and never declares it as an active permission.
     */
    function assertExactAlarmBlockedInSourceManifest(xmlContent) {
      const stripped = xmlContent.replace(/<!--[\s\S]*?-->/g, '');
      const permTags = stripped.match(/<(?:uses-permission|uses-permission-sdk-23)\b[^>]*>/gi) || [];
      const exactAlarmTags = permTags.filter(tag => /android\.permission\.SCHEDULE_EXACT_ALARM\b/.test(tag));
      const activeExactAlarmTags = exactAlarmTags.filter(tag => !/\btools:node\s*=\s*["']remove["']/.test(tag));
      assert.strictEqual(
        activeExactAlarmTags.length,
        0,
        'Active SCHEDULE_EXACT_ALARM permission must not be declared in AndroidManifest.xml'
      );
      assert(
        exactAlarmTags.some(tag => /\btools:node\s*=\s*["']remove["']/.test(tag)),
        'AndroidManifest.xml must explicitly include tools:node="remove" for SCHEDULE_EXACT_ALARM to prevent library merger reintroduction'
      );
    }

    // Regression self-tests: ensure validator catches accidental reintroduction or missing removal guard
    assert.throws(
      () => assertExactAlarmBlockedInSourceManifest(
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" /></manifest>'
      ),
      /Active SCHEDULE_EXACT_ALARM/,
      'Regression check: active SCHEDULE_EXACT_ALARM declaration must fail validation'
    );
    assert.throws(
      () => assertExactAlarmBlockedInSourceManifest(
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools"><uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" tools:node="merge" /></manifest>'
      ),
      /Active SCHEDULE_EXACT_ALARM/,
      'Regression check: non-remove tools:node on SCHEDULE_EXACT_ALARM must fail validation'
    );
    assert.throws(
      () => assertExactAlarmBlockedInSourceManifest(
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><uses-permission android:name="android.permission.INTERNET" /></manifest>'
      ),
      /tools:node="remove"/,
      'Regression check: missing tools:node="remove" guard must fail validation'
    );

    const manifestXml = fs.readFileSync(path.join(__dirname, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
    assertExactAlarmBlockedInSourceManifest(manifestXml);

    // If merged manifests have been built locally, verify SCHEDULE_EXACT_ALARM is completely absent
    for (const relMergedPath of [
      path.join('android', 'app', 'build', 'intermediates', 'merged_manifests', 'release', 'processReleaseManifest', 'AndroidManifest.xml'),
      path.join('android', 'app', 'build', 'intermediates', 'merged_manifests', 'debug', 'processDebugManifest', 'AndroidManifest.xml')
    ]) {
      const fullMergedPath = path.join(__dirname, relMergedPath);
      if (fs.existsSync(fullMergedPath)) {
        const mergedXml = fs.readFileSync(fullMergedPath, 'utf8');
        assert(
          !mergedXml.includes('SCHEDULE_EXACT_ALARM'),
          `Merged manifest ${relMergedPath} must not contain SCHEDULE_EXACT_ALARM`
        );
      }
    }

    const privRes = await fetch(`${baseUrl}/privacy-policy`);
    assert.strictEqual(privRes.status, 200, 'GET /privacy-policy returns 200');
    const privHtml = await privRes.text();
    assert(privHtml.includes('Privacy Policy') && privHtml.includes('/delete-account'), 'Privacy policy page includes disclosure and account deletion link');

    const delRes = await fetch(`${baseUrl}/delete-account`);
    assert.strictEqual(delRes.status, 200, 'GET /delete-account returns 200');
    const delHtml = await delRes.text();
    assert(delHtml.includes('/api/student/account') && delHtml.includes('Delete Account'), 'Account deletion page provides in-app steps and web deletion endpoint');

    console.log('ALL_AUTH_AND_PAYMENT_SECURITY_AUDIT_TESTS_PASSED');
  } finally {
    await new Promise(r => app.server.close(r));
    try { fs.unlinkSync(tmpDb); } catch (_) {}
  }
})();
