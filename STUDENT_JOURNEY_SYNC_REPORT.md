# Typing Thalaiva — Website-First Student Journey & Cross-Platform Course Sync Report

**Date:** 2026-12-15  
**Branch:** `main`  
**Status:** **IMPLEMENTED & LOCALLY VERIFIED** (Not yet pushed/deployed to Render or uploaded to Google Play)

---

## 1. Exact Student Journey
`ANDROID APP (Guest/Learning) → INDEPENDENT WEBSITE VISIT (/) → GOOGLE SIGN-IN (Firebase typingthalaiva) → COURSE SELECTION & COUPON → PHONEPE CHECKOUT → BACKEND VERIFICATION & FIRESTORE ACTIVATION → ANDROID APP LOGIN / RESUME / REFRESH COURSES → UNLOCKED ACCESS`

---

## 2. Implementation Status
| Component | Status | Summary |
| :--- | :--- | :--- |
| **Brand Logos (`logo-light.png`, `logo-dark.png`)** | **IMPLEMENTED & VERIFIED** | Installed in `www/img/logo-light.png` (Light theme) and `www/img/logo-dark.png` (Dark/Gold themes & dark hero). `setAppTheme()` swaps `#hdrBrandLogo` automatically. |
| **Android Consumption-Only Mode (`www/index.html`, `www/js/student_portal.js`)** | **IMPLEMENTED & VERIFIED** | `isConsumptionOnlyAndroid()` hides `#upgradePricingWrap`, `₹` prices, Buy/Upgrade/Unlock buttons, PhonePe, and checkout URLs on Capacitor Android; displays neutral message + `🔄 Refresh Courses` (`StudentPortal.refreshCourses()`). |
| **Auto & Manual Course Sync (`www/js/student_portal.js`)** | **IMPLEMENTED & VERIFIED** | Syncs on login (`completeAuthAndResume`), app resume (`visibilitychange` & Capacitor `appStateChange`, 10s throttle), and manual `Refresh Courses` using Firebase ID token + `GET /api/student/dashboard`. |
| **Website Student Portal (`backend/web_portal.html`, `backend/server.js`)** | **IMPLEMENTED & VERIFIED** | Served at `/`, `/courses`, `/checkout` with Google Sign-In (`typingthalaiva`), email login, course catalog, coupon validation, PhonePe v2 checkout, dashboard, purchase history, and support/policies. |
| **Backend Checkout Enforcement (`backend/server.js`)** | **IMPLEMENTED & VERIFIED** | `POST /api/payments/phonepe/initiate` rejects `X-TT-Platform: android` and `Origin: capacitor://...` with `403 CONSUMPTION_ONLY_PLATFORM`. |

---

## 3. Verification Evidence
- **Cross-Platform Sync & Compliance (`test_student_journey_sync.js`):** **PASS**
  - Website portal (`/`), `/img/logo-light.png`, `/img/logo-dark.png` return HTTP 200.
  - Same Firebase UID (`uid_shared_123`) resolves to the identical student record across Website and Android.
  - Pending PhonePe payment leaves `entitlement.isPremium === false`; verified PhonePe webhook activates course once (`activeEnrollments.length === 1`, `entitlement.isPremium === true`); duplicate webhook is idempotent.
  - Different Firebase UID (`uid_other_456`) sees `0` enrollments.
  - Android checkout attempt (`X-TT-Platform: android`) rejected with `403 CONSUMPTION_ONLY_PLATFORM`.
  - Playwright (`TT_CONSUMPTION_ONLY = true`, `360x740`): zero `₹` prices, zero `PhonePe`/`Buy`/`Unlock Full Access` strings, `Refresh Courses` present, Light/Dark logo switching verified.
- **Capacitor Sync (`npx cap sync android`):** **PASS** (`1.978s`).
- **Master Regression (`node run_master_regression.js`):** **18/18 PASSED** (`0` failed).
- **Deep E2E QA (`node e2e_deep_qa.js`):** **22/22 PASSED**.
- **Real-Device PhonePe & Play Console Submission:** **NOT EXECUTED** (held per safety rules until approval).

---

## 4. Modified & Created Files
- `www/img/logo-light.png` (new)
- `www/img/logo-dark.png` (new)
- `www/index.html`
- `www/js/student_portal.js`
- `backend/web_portal.html` (new)
- `backend/server.js`
- `STUDENT_JOURNEY_SYNC_REPORT.md` (new)

---

## 5. Remaining Production Steps (Awaiting Approval)
1. Push `main` to `origin/main`.
2. Deploy `typing-thalaiva-backend` on Render so `/` (`web_portal.html`), `27d403c` coupon release, and `403` Android checkout guard go live.
3. Add `typing-thalaiva-backend.onrender.com` (and any custom website domain) to Firebase Auth **Authorized Domains** if not already listed.
4. Build the updated signed `.aab` in GitHub Actions (`buildRelease=true`) and upload to Play Console **Internal Testing** (and add Play App Signing SHA-1/SHA-256 to Firebase Console).
