# Payment & Google Authentication Security Audit — Typing Thalaiva

**Package:** `in.srikalaimagal.typingthalaiva`  
**Firebase Project:** `typingthalaiva`  
**Backend:** Custom Node.js HTTP Server (`backend/server.js`) + Firestore / JSON Store (`backend/db/`)  
**Payment Gateway:** PhonePe Standard Checkout v2 OAuth (with v1 fallback)

---

## 1. Architecture Inspected

- **Android / Mobile Client:** Capacitor 6 hybrid application (`www/index.html`, `www/js/firebase_service.js`, `www/js/firebase_config.js`, `www/js/student_portal.js`, `capacitor.config.json`, `android/app/build.gradle`, `android/app/src/main/AndroidManifest.xml`, `android/app/proguard-rules.pro`, `android/app/google-services.json`).
- **Native Auth Plugin:** `@capacitor-firebase/authentication` (`^6.3.1`), configured in `capacitor.config.json` (`skipNativeAuth: false`, `providers: ["google.com"]`).
- **Backend Server:** `backend/server.js` (Node.js HTTP server — note: uses `backend/db/` Firestore adapter in production and JSON file store in local/CI tests, not MongoDB), `backend/services/enrollmentService.js`, `backend/services/phonepeService.js`, `backend/services/firebaseAdmin.js`, `backend/security.js`, `backend/config.js`.
- **Hosted Production Backend:** `https://typing-thalaiva-backend.onrender.com` (`GET /api/health` and `GET /api/public-config` verified `200 OK`).

---

## 2. Google Authentication Audit Findings

| Check / Scenario | Status | Details |
| :--- | :--- | :--- |
| Firebase project & `google-services.json` package match | **PASS** | `in.srikalaimagal.typingthalaiva` matches `android/app/build.gradle`, `capacitor.config.json`, and `android/app/google-services.json`. |
| Web Client ID & Android OAuth Client ID | **PASS** | `type: 1` and `type: 3` OAuth clients present in `google-services.json`; Web Client ID matches `www/js/firebase_config.js` and live `/api/public-config`. |
| ProGuard / R8 keep rules | **PASS** | `android/app/proguard-rules.pro` preserves `io.capawesome.capacitorjs.plugins.firebase.authentication.**`, `com.google.firebase.**`, and `com.google.android.gms.auth.**`. |
| Web `signInWithRedirect` storage-partition failure | **FIXED** | Removed `signInWithRedirect` fallback in `www/js/firebase_service.js` that caused `missing initial state` errors in Chrome/WebView. |
| Native Android Google Sign-In resilience | **FIXED** | Added `scopes: ['profile', 'email']`, Play Services error mapping (`10`, `12500`, `12501`), and `googleIdToken` fallback to `/api/auth/google` in `www/js/firebase_service.js` and `www/js/student_portal.js`. |
| Double-tap duplicate login request guard | **FIXED** | Added `isSigningInGoogle` lock and `#btnStuGoogleAuth` disabled/loading state in `www/js/student_portal.js` and `www/index.html`; verified in `test_auth_payment_security_audit.js`. |
| New, existing, and returning user mapping (no duplicates) | **PASS** | Verified in `test_auth_payment_security_audit.js` and `test_courses_coupons_admin.js`: backend maps `firebaseUid`, `googleUid`, and normalized email atomically in `db.runTransaction()`. |
| Backend Firebase ID token verification & impersonation guard | **PASS** | `/api/auth/firebase` verifies tokens via `firebaseAdmin.verifyFirebaseIdToken(..., { checkRevoked: true })`; client body `uid`/`email` cannot override token identity. |
| Invalid / expired token rejection | **PASS** | Rejected with `401 INVALID_FIREBASE_TOKEN` in `test_auth_payment_security_audit.js`. |
| Single-device session revocation & logout | **PASS** | Verified in `test_auth_and_access.js` (39/39): new login revokes prior device session (`401` on old token) and triggers `deviceRevokedModal`. |
| Live Google Sign-In on physical Android device (debug & release) | **BLOCKED** | Cannot execute without a physical Android device/emulator and Firebase Console SHA-1/SHA-256 verification. |

---

## 3. PhonePe Payment Audit Findings

| Check / Scenario | Status | Details |
| :--- | :--- | :--- |
| Server-side price & coupon calculation | **PASS** | `createCheckoutOrEnroll()` ignores client-supplied `amount`/`finalAmount` and computes authoritative price from `courses` + `coupons` in `db.runTransaction()`. |
| Live PhonePe v2 OAuth checkout initiation on Render | **PASS** | Tested directly against `https://typing-thalaiva-backend.onrender.com/api/payments/phonepe/initiate` (`201 Created`, `configured: true`, valid `mercury-t2.phonepe.com` checkout URL). |
| PhonePe v2 webhook handling | **FIXED** | `backend/server.js` previously only handled v1 (`body.response` + `X-VERIFY`). Added v2 webhook support (`payload.merchantOrderId` + optional `Authorization` SHA256 check + mandatory server-to-server `checkPhonePeOrderStatus()` cross-verification). |
| Payment amount tampering guard (webhook & status polling) | **FIXED** | Added strict `Math.round(Number(paidPaise)) !== roundInr(purchase.finalAmount) * 100` check (`400 PAYMENT_AMOUNT_MISMATCH`) in both `/api/payments/phonepe/webhook` and `/api/payments/phonepe/status/:orderId`. |
| Idempotent checkout & replayed webhook protection | **PASS** | Duplicate `idempotencyKey` replays the same `purchase`/`orderId`; replayed webhooks return `200` without creating duplicate enrollments (`test_auth_payment_security_audit.js`). |
| Unauthorized status access (Student B checking Student A order) | **PASS** | Rejected with `404 ORDER_NOT_FOUND` (`test_auth_payment_security_audit.js`). |
| Failed / cancelled payment never activates course | **PASS** | `FAILED` status leaves `entitlement.isPremium === false` (`test_auth_payment_security_audit.js`, `test_phonepe_checkout.js`). |
| App resume / visibility sync after external PhonePe checkout | **FIXED** | Added `visibilitychange` listener in `StudentPortal.init()` (`www/js/student_portal.js`) to immediately re-check `pendingPhonePePayment` when returning to the app. |
| Real rupee/sandbox end-to-end PhonePe transaction & callback | **BLOCKED** | Requires completing an interactive PhonePe checkout in a real browser/device with merchant dashboard callback delivery. |

---

## 4. Security Vulnerabilities Identified

1. **CRITICAL — Missing PhonePe v2 Webhook Support & Server-to-Server Cross-Verification (`backend/server.js`):** When `PHONEPE_CLIENT_ID` / `PHONEPE_CLIENT_SECRET` (v2) were active without `PHONEPE_SALT_KEY` (v1), `/api/payments/phonepe/webhook` rejected valid v2 webhooks with `401 INVALID_PHONEPE_SIGNATURE`. **Fixed.**
2. **CRITICAL — Missing Amount Comparison in PhonePe Webhook & Status Verification (`backend/server.js`):** Neither `/api/payments/phonepe/webhook` nor `/api/payments/phonepe/status/:orderId` compared the gateway's reported `amount` (paise) against `roundInr(purchase.finalAmount) * 100`. **Fixed.**
3. **HIGH — Concurrent Google Sign-In Tap Race (`www/js/student_portal.js`, `www/index.html`):** Rapid taps on "Continue with Google" could fire duplicate concurrent auth flows. **Fixed.**
4. **MEDIUM — Delayed Status Check on App Resume (`www/js/student_portal.js`):** Returning from external PhonePe checkout waited for the polling interval instead of checking immediately on `visibilitychange`. **Fixed.**

---

## 5. Bugs Fixed

- Added PhonePe v2 webhook parsing, optional `PHONEPE_WEBHOOK_USERNAME`/`PHONEPE_WEBHOOK_PASSWORD` SHA256 header validation, and mandatory server-to-server `checkPhonePeOrderStatus()` cross-verification in `backend/server.js`.
- Enforced strict paise amount equality (`400 PAYMENT_AMOUNT_MISMATCH`) in both `/api/payments/phonepe/webhook` and `/api/payments/phonepe/status/:orderId` in `backend/server.js`.
- Added `#btnStuGoogleAuth`, `isSigningInGoogle` double-tap guard, loading indicator, and `visibilitychange` payment status sync in `www/index.html` and `www/js/student_portal.js`.

---

## 6. Files Modified

- `backend/server.js` — PhonePe v2 webhook support + strict amount verification in webhook and status endpoints.
- `www/js/student_portal.js` — `isSigningInGoogle` guard, loading state, `visibilitychange` PhonePe status re-check.
- `www/index.html` — Added `id="btnStuGoogleAuth"` to the Google Sign-In button.
- `android/app/src/main/assets/public/` — Synced via `npx cap sync android`.

---

## 7. New Tests Created

- `test_auth_payment_security_audit.js` — Dedicated security & integration audit suite testing new/returning Firebase Google login, invalid token rejection (`401`), body impersonation rejection, double-tap guard, client amount tampering, idempotent replay, cross-user order access (`404`), invalid v1 `X-VERIFY` (`401`), v1 & v2 amount mismatch (`400`), failed payment non-activation, and v2 webhook server-to-server cross-verification + replay idempotency.

---

## 8. Tests Executed and Actual Results

| Suite | Result | Details |
| :--- | :--- | :--- |
| `node test_auth_payment_security_audit.js` | **PASS** | `ALL_AUTH_AND_PAYMENT_SECURITY_AUDIT_TESTS_PASSED` |
| `node test_auth_and_access.js` | **PASS** | `39/39 PASSED (100%)` |
| `node test_firebase_integration.js` | **PASS** | `44/44 PASSED` |
| `node test_phonepe_checkout.js` | **PASS** | `PhonePe student checkout, status polling, and backend flow: PASS` |
| `node test_courses_coupons_admin.js` | **PASS** | `50/50 PASSED` |
| Live Render `/api/payments/phonepe/initiate` probe | **PASS** | `201 Created`, `configured: true`, valid `mercury-t2.phonepe.com` URL returned |

---

## 9. Android Build Status

- `npx cap sync android`: **PASS** (`Sync finished in 2.201s`, all 6 plugins synced).
- `.\gradlew.bat assembleDebug --no-daemon`: **BLOCKED** locally (`SDK location not found. Define a valid SDK location with an ANDROID_HOME environment variable or ... android\local.properties`). CI workflow `.github/workflows/build-apk.yml` is configured to build Debug APK and Signed Release AAB on `ubuntu-latest`.

---

## 10. Firebase Configuration Requiring Manual Action

1. **Firebase Console → Project Settings → Your Android App (`in.srikalaimagal.typingthalaiva`):**
   - Verify **Debug**, **Upload/Release**, and **Google Play App Signing** SHA-1 and SHA-256 certificate fingerprints are all added.
   - Re-download `google-services.json` if any SHA fingerprint was newly added, and update GitHub Secret `GOOGLE_SERVICES_JSON`.
2. **Firebase Console → Authentication → Settings → Authorized domains:**
   - Ensure `typingthalaiva.firebaseapp.com`, `typing-thalaiva-backend.onrender.com`, and `localhost` are authorized for Web `signInWithPopup`.

---

## 11. PhonePe Configuration Requiring Manual Action

1. **PhonePe Business Dashboard → Developer Settings → Webhooks:**
   - Set Webhook URL to `https://typing-thalaiva-backend.onrender.com/api/payments/phonepe/webhook`.
   - If using SHA256 Username/Password authentication on v2 webhooks, set `PHONEPE_WEBHOOK_USERNAME` and `PHONEPE_WEBHOOK_PASSWORD` in Render Environment Variables to match.
2. **Google Play Payments Policy Check:**
   - If in-app PhonePe purchases unlock digital features inside the Play-distributed Android app, ensure compliance with Google Play Payments Policy (Google Play Billing or User Choice Billing enrollment in India).

---

## 12. Remaining Issues

- Local Android SDK (`ANDROID_HOME`) is not installed in this Windows environment (`assembleDebug` / `bundleRelease` must run in GitHub Actions or on a machine with Android SDK).
- Live end-to-end physical Android device verification of Google Sign-In and an interactive PhonePe payment completion remains **BLOCKED** until tested on a physical Android device.

---

## 13. Production Readiness Assessment

- **Backend Auth & Payment Security:** **Ready (with fixes applied)** — server-side Firebase token verification, single-device enforcement, authoritative server pricing, PhonePe v2 OAuth + v2 webhook cross-verification, and strict paise amount validation are implemented and verified by automated security tests.
- **Pending Before Play Store Rollout:** Deploy the new backend/frontend changes (when approved), run a signed CI AAB build (`buildRelease = true`), register Play App Signing SHA-1/SHA-256 in Firebase Console, and complete one physical-device smoke test for Google Sign-In and PhonePe checkout.
