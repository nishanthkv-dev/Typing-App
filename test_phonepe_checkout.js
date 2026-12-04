const fs = require('fs');
const os = require('os');
const path = require('path');
const { JSDOM } = require('jsdom');
const { createServer } = require('./backend/server');

async function run() {
  const dom = new JSDOM(
    '<!doctype html><div id="courseCheckoutBody"></div><div id="courseCheckoutModal"></div>',
    { url: 'https://typing-thalaiva.example/checkout', runScripts: 'dangerously' }
  );
  const { window } = dom;
  const requests = [];
  let statusChecks = 0;
  const dashboard = {
    user: { id: 'student-1', name: 'Student', email: 'student@example.com' },
    entitlement: {},
    activeEnrollments: [],
    upcomingExams: [],
    completedHistory: [],
    allEnrollments: [],
    rebookingEligibleCourses: [],
    purchases: [],
    notifications: []
  };

  window.TYPING_API_BASE = 'https://api.typing-thalaiva.example';
  window.fetch = async (url, options = {}) => {
    const requestUrl = new URL(url);
    requests.push({ path: requestUrl.pathname, options });
    let response;
    if (requestUrl.pathname === '/api/payments/phonepe/initiate') {
      response = {
        merchantOrderId: 'PP_order_123',
        purchase: { id: 'purchase-123', finalAmount: 199 },
        paymentOrder: { orderId: 'order-123', amount: 199 },
        phonepe: { redirectUrl: 'https://phonepe.example/checkout' }
      };
    } else if (requestUrl.pathname === '/api/payments/phonepe/status/PP_order_123') {
      statusChecks++;
      response = { status: statusChecks === 1 ? 'PENDING' : 'PAID' };
    } else if (requestUrl.pathname === '/api/student/dashboard') {
      response = dashboard;
    } else {
      throw new Error(`Unexpected API request: ${requestUrl.pathname}`);
    }
    return { ok: true, status: 200, json: async () => response };
  };
  window.eval(fs.readFileSync(path.join(__dirname, 'www/js/student_portal.js'), 'utf8'));

  const portal = window.StudentPortal;
  portal.token = 'student-test-token';
  portal.dashboard = { user: dashboard.user };
  portal.checkoutState = {
    courseId: 'english_senior',
    course: { id: 'english_senior', title: 'English Senior Typewriting' },
    couponCode: '',
    attemptType: 'initial',
    quote: { couponApplied: false, finalPrice: 199, couponCode: '' },
    idempotencyKey: 'phonepe-checkout-1'
  };

  await portal.completeCheckout();
  await new Promise(resolve => setTimeout(resolve, 0));

  const initiate = requests.find(request => request.path === '/api/payments/phonepe/initiate');
  if (!initiate) throw new Error('Checkout did not call the PhonePe initiation API.');
  const initiateBody = JSON.parse(initiate.options.body);
  if (initiateBody.idempotencyKey !== 'phonepe-checkout-1') {
    throw new Error('PhonePe initiation did not preserve the checkout idempotency key.');
  }
  if (!initiateBody.redirectUrl || !initiateBody.redirectUrl.startsWith('https://typing-thalaiva.example/checkout')) {
    throw new Error('PhonePe initiation did not configure a return URL for the current web app.');
  }

  const body = window.document.getElementById('courseCheckoutBody').textContent;
  if (!body.includes('Open PhonePe Checkout') || !body.includes('Check Payment Status')) {
    throw new Error('Pending checkout UI is missing the PhonePe checkout or status action.');
  }
  if (!requests.some(request => request.path === '/api/payments/phonepe/status/PP_order_123')) {
    throw new Error('PhonePe status polling did not start after initiation.');
  }

  await portal.checkPhonePeStatus();
  if (portal.checkoutState.pendingPhonePePayment.status !== 'PAID') {
    throw new Error('PhonePe paid status was not reflected in the checkout UI state.');
  }
  if (portal.dashboard !== dashboard) {
    throw new Error('Student dashboard was not refreshed after PhonePe payment verification.');
  }
  if (portal.pollTimer) {
    portal.stopPhonePeStatusPolling();
    throw new Error('PhonePe status polling did not stop after payment verification.');
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-phonepe-'));
  const srv = createServer({
    port: 0,
    dbDriver: 'json',
    dbPath: path.join(tmpDir, 'store.json'),
    jwtSecret: 'phonepe-test-jwt-secret-1234567890',
    paymentWebhookSecret: 'phonepe-test-payment-secret',
    phonepeMerchantId: 'test-merchant',
    phonepeSaltKey: 'phonepe-test-salt',
    phonepeFetch: async (url) => {
      if (url.endsWith('/pg/v1/pay')) {
        return {
          json: async () => ({
            success: true,
            data: { instrumentResponse: { redirectInfo: { url: 'https://phonepe.example/checkout' } } }
          })
        };
      }
      return {
        json: async () => ({
          success: true,
          code: 'PAYMENT_SUCCESS',
          data: { state: 'COMPLETED', transactionId: 'phonepe-txn-1', amount: 19900 }
        })
      };
    }
  });
  let baseUrl;
  try {
    ({ baseUrl } = await srv.start(0));
    const registerResponse = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'PhonePe Test Student',
        email: 'phonepe.student@example.com',
        password: 'StrongPass#2026'
      })
    });
    const registration = await registerResponse.json();
    if (registerResponse.status !== 201) throw new Error('Could not register the PhonePe test student.');

    const initiateResponse = await fetch(`${baseUrl}/api/payments/phonepe/initiate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${registration.token}`
      },
      body: JSON.stringify({
        courseId: 'english_senior',
        idempotencyKey: 'phonepe-server-flow-1',
        redirectUrl: 'https://typing-thalaiva.example/checkout'
      })
    });
    const initiation = await initiateResponse.json();
    if (
      initiateResponse.status !== 201 ||
      initiation.nextStep !== 'payment_required' ||
      initiation.phonepe.redirectUrl !== 'https://phonepe.example/checkout'
    ) {
      throw new Error('Backend PhonePe initiation did not create a checkout URL.');
    }

    const statusResponse = await fetch(
      `${baseUrl}/api/payments/phonepe/status/${encodeURIComponent(initiation.merchantOrderId)}`,
      { headers: { Authorization: `Bearer ${registration.token}` } }
    );
    const paymentStatus = await statusResponse.json();
    if (statusResponse.status !== 200 || paymentStatus.status !== 'PAID') {
      throw new Error('Backend did not verify the completed PhonePe payment.');
    }

    const redirectResponse = await fetch(`${baseUrl}/api/payments/phonepe/redirect`);
    if (redirectResponse.status !== 200 || !(await redirectResponse.text()).includes('Payment flow returned')) {
      throw new Error('PhonePe redirect fallback page was not served.');
    }
  } finally {
    if (srv.server.listening) await srv.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  dom.window.close();
  console.log('PhonePe student checkout, status polling, and backend flow: PASS');
}

run().catch((err) => {
  console.error('PhonePe checkout test failed:', err);
  process.exitCode = 1;
});
