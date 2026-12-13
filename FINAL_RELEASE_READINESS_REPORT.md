# Final Release Readiness Report — Typing Thalaiva

**Date:** 2026-12-13  
**Repository:** `https://github.com/nishanthkv-dev/Typing-App` (`main`)  
**Package ID:** `in.srikalaimagal.typingthalaiva` (`1.0.0`, `versionCode: 1`, `minSdk 24`, `compileSdk 36`, `targetSdk 36`)  
**Test Device:** Motorola Edge 50 Pro (`ZD222M4BQ7`, Android 16 / SDK 36, `1220x2712`, `arm64-v8a`)

---

## 1. Master Audit & Verification Matrix

| Area | Status | Evidence / Blocker |
| --- | :---: | --- |
| **Master Regression Suites (`18/18` post-fix)** | **PASS** | `18/18` passed (`0` failed) in `215.8s` after all fixes: `run_senior_qa_tests.js` (49/49), `run_playwright_qa.js` (82/82), `test_auth_payment_security_audit.js`, `test_firebase_integration.js` (44/44), `test_courses_coupons_admin.js` (50/50), `test_phonepe_checkout.js`, `test_otg_keyboard.js`, etc. |
| **Deep Interactive E2E (`412x915` Chromium)** | **PASS** | `17/17` passed (`e2e_deep_qa.js`): Tamil99/Typewriter/English drills, English & Tamil full flows, real `2,010,013`-byte `%PDF-` scorecard download, History persistence, COA 50M exam, all 3 games (`bubble`, `falling`, `word_typing`), Gov Jobs, Courses Hub, and `/admin/login` (`0` page errors). |
| **Real Android Device Flows (`ZD222M4BQ7`)** | **PASS (Debug APK)** | Launched cleanly (`TotalTime: 79ms`, `0` crashes, `TOTAL PSS: 98,433 KB`). Verified Home, Drills, Games (`Bubble Challenge` live canvas), Analytics, History, Academy, Profile, live English test (`26` chars, `100%` acc → Result → History), and live Tamil99 transliteration (`hhf hq` → `க்க் கா`). |
| **Defects Fixed in This Cycle (`5` UI/Android + `1` Dep)** | **FIXED** | Fixed: (1) `MainActivity.java` Android 16 light status/nav bar contrast; (2) `#btnPracKeyMap` width clipping; (3) `#practiceInput` soft-keyboard scroll; (4) Skill Drills `.panelhead` badge clipping; (5) Dual Split `.panelhead` header collision; (6) `npm update websocket-driver`. Re-synced via `npx cap sync android` (`0.412s`). |
| **Dependency Audit (`npm audit --omit=dev`)** | **MITIGATED (5 High, 0 Critical)** | Updated `websocket-driver` (`6 -> 5` high). Remaining 5 (`@capacitor-firebase/authentication` v6, `firebase` v11 / `@firebase/firestore` / `@grpc/grpc-js`) require breaking major upgrades (`v5.4.1` downgrade or `firebase@13.5.0`); documented exceptions (`backend/server.js` uses `firebase-admin ^14.5.1`). |
| **Manifest, WebView & Live Backend Security** | **PASS** | `allowBackup="false"`, `webContentsDebuggingEnabled: false`, `androidScheme: "https"`. Live Render `GET /api/health` (`200`), `GET /api/courses` (`200`), `GET /api/admin/students` (`401`), `POST /api/payments/phonepe/initiate` unauth (`401`). Secret scan clean. |
| **Google Authentication Audit & Fixes (`AUTH-01`..`AUTH-03`)** | **FIXED IN CODE / BLOCKED ON FIREBASE JSON EXPORT** | Root-caused via cold-start Logcat on `ZD222M4BQ7`: missing `google-services.json` → `WILL_BE_OVERRIDDEN` & `FirebaseApp` init failure → `PluginLoadException` → broken Web `signInWithPopup` Chrome redirect (`missing initial state`). Fixed native popup guard (`firebase_service.js`), wired native `FirebaseService.signOut()` on logout + `401` token cleanup (`student_portal.js`), and added CI Debug SHA-1 (`29:A4:88:D5:...`) to Firebase Console (5 total SHAs registered). Live Google Sign-In on phone awaits exporting the new `2.0 kB` `google-services.json` into GitHub Secret `GOOGLE_SERVICES_JSON`. |
| **Firebase `google-services.json` & `GOOGLE_SERVICES_JSON` Secret** | **BLOCKED** | Firebase Console initiated `2.0 kB` download after all 5 SHAs were registered, but browser sandbox did not save it to local disk (`D:\Users\Nishanth\Downloads\google-services.json` is still `26-11-2026`, `1,346` bytes). Save the updated `google-services.json` via your desktop browser into `GOOGLE_SERVICES_JSON` GitHub Secret. |
| **Signed Firebase Release AAB & APK (`buildRelease=true`)** | **BLOCKED** | Waiting for updated `google-services.json` in `GOOGLE_SERVICES_JSON` GitHub Secret before triggering `build-apk.yml` with `buildRelease=true`. *(Previous Run `#71` / `303f37d` AAB lacked Firebase JSON and is superseded.)* |
| **Google Play Billing Compliance (India)** | **BLOCKED** | Business decision required (`GOOGLE_PLAY_BILLING_COMPLIANCE.md`): External Web-only checkout vs. User Choice Billing (India) vs. Play Billing. |
| **Render Backend Production Deploy (`7e87892` → latest `main`)** | **BLOCKED** | Runbooks ready; awaiting your explicit production deployment approval. |
| **Play Store Listing Assets & Closed Testing Gate** | **BLOCKED** | Needs `512x512` icon, `1024x500` feature graphic, store screenshots, hosted Privacy Policy URL, reviewer demo credentials (`PLAY_LISTING.md`), and 12 testers × 14 days Closed Testing (`PLAY_STORE_INTERNAL_TESTING_GUIDE.md`). |

---

## 2. Three Separate Final Readiness Decisions

- **READY FOR INTERNAL TESTING:** **NO (BLOCKED)**  
  *Remaining blockers:* (1) Download the updated `google-services.json` from Firebase Console and save it in GitHub Repository Secret `GOOGLE_SERVICES_JSON`; (2) run `.github/workflows/build-apk.yml` (`buildRelease=true`) on the latest `main` commit; (3) verify and install `TypingThalaiva-Signed-Release-AAB` / `TypingThalaiva-Signed-Release-APK` on Motorola Edge 50 Pro (`ZD222M4BQ7`) to confirm Android 16 status-bar contrast and native Google Sign-In.

- **READY FOR PLAY STORE SUBMISSION:** **NO (BLOCKED)**  
  *Remaining blockers:* Internal Testing readiness above, plus (1) India Play Billing compliance implementation/decision (`GOOGLE_PLAY_BILLING_COMPLIANCE.md`), (2) Play Console visual assets (`512x512` icon, `1024x500` feature graphic, screenshots), hosted Privacy Policy URL, and reviewer login instructions (`PLAY_LISTING.md`).

- **READY FOR PUBLIC PRODUCTION RELEASE:** **NO (BLOCKED)**  
  *Remaining blockers:* Play Store Submission readiness above, plus (1) completing the mandatory Google Play personal developer **12-tester / 14-continuous-day Closed Testing** requirement (`PLAY_STORE_INTERNAL_TESTING_GUIDE.md`), and (2) explicit approval to deploy the Render backend from `7e87892` to latest `main`.

---

## 3. Immediate Action Checklist for You

1. **Firebase Console (`typingthalaiva`):** Confirm upload SHA-1 (`73:F6:1D:56:11:19:4D:76:E9:8D:34:A0:89:9D:70:1A:BF:CC:8E:33`) & SHA-256 (`72:22:4B:BC:0F:9C:22:2D:5C:84:51:58:EB:29:92:31:A2:BF:39:E8:F7:4D:AF:B2:F7:D5:42:8F:AF:6B:E7:ED`), Google Sign-In enabled, and click **Download `google-services.json`**.
2. **GitHub Repository Secret:** Paste the new `google-services.json` raw JSON into `GOOGLE_SERVICES_JSON` at `https://github.com/nishanthkv-dev/Typing-App/settings/secrets/actions`.
3. **Trigger Release Build (`buildRelease=true`) & Re-test Phone:** Once the secret is set, run `build-apk.yml` (`buildRelease=true`) to produce the final signed AAB + APK and verify Google Sign-In on `ZD222M4BQ7`.
4. **Confirm Business & Deploy Decisions:** Confirm India billing choice (`GOOGLE_PLAY_BILLING_COMPLIANCE.md`) and approve Render deploy when ready.
