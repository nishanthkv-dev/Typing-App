# Production Deployment Checklist — Typing Thalaiva

**Service:** `typing-thalaiva-backend` (`https://typing-thalaiva-backend.onrender.com`)  
**Android Package:** `in.srikalaimagal.typingthalaiva`  
**Firebase Project:** `typingthalaiva`

---

## 1. Render Backend Environment Variables

Verify these keys exist in Render Dashboard → **Environment** (never commit secret values to Git):

| Variable | Purpose | Required Value / Notes |
| :--- | :--- | :--- |
| `NODE_ENV` | Runtime mode | `production` |
| `DB_DRIVER` | Database adapter | `firestore` |
| `FIREBASE_PROJECT_ID` | Firebase project | `typingthalaiva` |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Firebase Admin SDK | Service account JSON (secret) |
| `GOOGLE_CLIENT_ID` | Google OAuth Web Client | `1063058977311-rdj90sp2641te7errsq6shncpvql3fth.apps.googleusercontent.com` |
| `JWT_SECRET` | Session signing | Strong 32+ char random secret |
| `PAYMENT_WEBHOOK_SECRET` | Internal payment HMAC | Strong 32+ char random secret |
| `PHONEPE_ENV` | Gateway mode | `sandbox` (for testing) or `production` (live) |
| `PHONEPE_CLIENT_ID` | PhonePe v2 OAuth | From PhonePe Business Dashboard |
| `PHONEPE_CLIENT_SECRET` | PhonePe v2 OAuth | Secret |
| `PHONEPE_CLIENT_VERSION` | PhonePe v2 OAuth | `"1"` |
| `PHONEPE_WEBHOOK_USERNAME` | PhonePe v2 webhook auth | Username configured in PhonePe Webhooks (optional) |
| `PHONEPE_WEBHOOK_PASSWORD` | PhonePe v2 webhook auth | Password configured in PhonePe Webhooks (optional) |
| `RESEND_API_KEY` | Transactional email API | Secret API key from Resend |
| `EMAIL_FROM` | Verified sender address | Verified domain sender (e.g. `no-reply@srikalaimagal.in`) |
| `APP_PUBLIC_URL` | Login link in receipts | `https://typing-thalaiva-backend.onrender.com` |
| `ADMIN_ALLOWED_EMAILS` | Admin Portal allowlist | Comma-separated admin Google emails |

---

## 2. Resend Email Delivery Setup

1. Verify sending domain (`srikalaimagal.in` or your active domain) in **Resend Dashboard → Domains** (SPF, DKIM, DMARC).
2. Add `RESEND_API_KEY` and `EMAIL_FROM` to Render Environment Variables.
3. Server-side BCC (`nishanthnarayanaoff@gmail.com`) is enforced in `backend/services/emailService.js` (`PAYMENT_RECEIPT_BCC`) and cannot be overridden by any client request.
4. Confirm a test receipt reaches `TO: <student google email>` and `BCC: nishanthnarayanaoff@gmail.com` and inspect `purchase.emailNotification.providerMessageId` in Firestore.

---

## 3. Firebase SHA-1 / SHA-256 Fingerprints

Observed local debug keystore (`%USERPROFILE%\.android\debug.keystore`):
- **Debug SHA-1:** `5A:CC:69:2C:57:78:52:B8:CA:64:12:87:29:48:A3:57:D7:C0:32:EC`
- **Debug SHA-256:** `24:30:96:EA:A4:F5:8E:36:4C:2E:5B:87:C4:83:59:35:B2:69:DD:35:FA:60:66:AA:80:74:C3:70:7D:A8:7B:E1`

**Manual Action Required:**
1. Add Debug, Upload/Release, and Google Play App Signing SHA-1 & SHA-256 in **Firebase Console → Project Settings → Android App**.
2. Re-download `google-services.json` if updated and save it to GitHub Secret `GOOGLE_SERVICES_JSON`.

---

## 4. Android SDK & Release Artifact Build

- **Local Windows Host:** Android Studio (`C:\Program Files\Android\Android Studio`) and Java `23.0.1` are present, but Android SDK (`ANDROID_HOME`) is not installed yet (`SDK location not found`).
  - To build locally: Open **Android Studio → SDK Manager**, install **Android SDK Platform 34/35** & **Build-Tools**, and set `ANDROID_HOME` (or `android/local.properties`, which is gitignored).
- **GitHub Actions CI (`.github/workflows/build-apk.yml`):** Already configured with Java 17 + Android SDK on `ubuntu-latest`. Run `workflow_dispatch` with `buildRelease = true` after verifying `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, and `GOOGLE_SERVICES_JSON` in GitHub Secrets.

---

## 5. Git Hygiene Check (Verified)

- Modified tracked files: `backend/server.js`, `backend/services/emailService.js`, `backend/services/enrollmentService.js`, `render.yaml`, `www/index.html`, `www/js/student_portal.js`.
- New test & report files: `test_auth_payment_security_audit.js`, `FINAL_VERIFICATION_REPORT.md`, `AUTHENTICATION_TEST_RESULTS.md`, `PHONEPE_PAYMENT_TEST_RESULTS.md`, `EMAIL_NOTIFICATION_TEST_RESULTS.md`, `SECURITY_TEST_RESULTS.md`, `ANDROID_BUILD_RESULTS.md`, `PRODUCTION_DEPLOYMENT_CHECKLIST.md`.
- Zero `.env`, `.jks`, `.keystore`, or secret credentials are staged or tracked.
