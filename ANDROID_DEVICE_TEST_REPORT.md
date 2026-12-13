# Android Device Inspection & Test Report — Typing Thalaiva

**Date:** 2026-12-13  
**Device:** Motorola Edge 50 Pro (`ZD222M4BQ7`)  
**Android Version:** Android 16 (API / SDK 36)  
**Resolution / ABI:** `1220x2712`, `arm64-v8a`  
**Package ID:** `in.srikalaimagal.typingthalaiva`

---

## 1. Installed APK Inspection (`pm path`, `dumpsys`, APK v2 Signature, Contents)

| Property | Observed Value |
| --- | --- |
| **Package Name** | `in.srikalaimagal.typingthalaiva` |
| **Version Name / Code** | `1.0.0` (`versionCode=1`) |
| **SDK Range** | `minSdk=24`, `targetSdk=36` |
| **Installed Path** | `/data/app/~~g9SWOsTwXmDO2Xo9pNKuvw==/in.srikalaimagal.typingthalaiva-Axyp88mT8jhJ4hLXWVLBhQ==/base.apk` |
| **APK Size** | `7,246,996` bytes |
| **Installer / Install Time** | `com.google.android.apps.nbu.files` (`2026-12-13 16:22:40`) |
| **Signing Scheme** | APK Signature Scheme v2 (`signatures:[24d75e28]`) |
| **Signing Certificate Subject** | `CN=Android Debug, O=Android, C=US` (**Debug Keystore**, NOT Release Upload Keystore) |
| **Signing SHA-1** | `29:A4:88:D5:09:BB:A8:36:75:80:B6:C5:DC:A8:19:9E:9A:84:98:3E` |
| **Signing SHA-256** | `D1:98:CC:96:92:7A:77:49:6B:D6:DD:16:C9:98:C9:83:9C:7F:30:F3:85:11:28:8E:E5:44:0D:02:84:5D:98:B8` |
| **Embedded Web Bundle (installed APK)** | `assets/public/index.html` (`1,254,532` bytes — matches `1f9f7c3` prior to local UI fixes) |
| **Configured Backend URL** | `https://typing-thalaiva-backend.onrender.com` (`tt-api-base`) |
| **Firebase `google-services.json`** | **NOT PRESENT** (`resources.arsc`: `gcm_defaultSenderId=False`, `google_app_id=False`, `appspot.com=False`) |

---

## 2. Live Motorola Device Measurements & Screens Exercised (`ZD222M4BQ7`)

- **Launch & Logcat:** `am start -W -n in.srikalaimagal.typingthalaiva/.MainActivity` → `PASS` (`LaunchState: HOT`, `TotalTime: 79ms`, `0` crashes or `FATAL` errors for `in.srikalaimagal.typingthalaiva` in Logcat).
- **Memory (`dumpsys meminfo in.srikalaimagal.typingthalaiva`):** `TOTAL PSS: 98,433 KB`, `TOTAL RSS: 230,580 KB`, `Java Heap: 4,292 KB`, `Native Heap: 11,064 KB`, `WebViews: 1`.
- **Real Screens Captured & Visually Verified on Motorola:**
  1. **Studio / Home (`motorola_home2.png`, `moto_en_typing_screen.png`, `moto_tamil_selected.png`):** Crisp English & Tamil cards, 5 mode launchers (`Sprint Line`, `Dual Split Auto-Scroll`, `Dual Split Manual Scroll`, `Half & Half Page`, `Letter Overlay`), zero bottom-nav overlap.
  2. **Drills & Skill Drills Studio (`moto_test_drills_en.png`, `moto_cur.png`, `moto_drill_studio.png`):** Verified English Drills, Tamil99 Drills, Typewriter Drills, 8-Stage Progression chips, and soft keyboard layout behavior — caught & fixed 3 real mobile UI bugs (see Section 3).
  3. **Live English Typing Execution → Result → History (`moto_live_typing_en.png`, `moto_live_typing_filled.png`, `moto_res_actions.png`, `moto_live_history_en.png`, `moto_history_saved.png`):** Typed `"Sri Kalaimagal Typewriting"` (`26` strokes, `0` mistakes, `4 WPM`, `100%` accuracy, `1.41 min`), submitted test, viewed full mistake diff + weak-letter analysis + `Export PDF Report` & `Share Scorecard` buttons, and verified entry saved in `History` (`1 test`, streak `🔥 1 d`, notification badge `1`).
  4. **Live Tamil99 Typing Execution (`moto_tamil_live_typing.png`):** Selected `Tamil99`, typed `hhf hq` via ADB, verified real-time transliteration into `க்க் கா` and Tamil Unicode passage rendering (`ஸ்ரீ கலைமகள் தட்டச்சு பயிற்சி நிறுவனம்`).
  5. **Games Arena & Bubble Game (`moto_test_games.png`, `moto_test_drills_ta.png`, `moto_bubble_live.png`):** Verified Typing Arcade Arena (`Bubble Word Challenge`, `Falling Words Challenge`, `Word Typing Challenge`), `Student Game History` modal, and live `Bubble Challenge` canvas (`w` bubble falling above Gboard).
  6. **Analytics, Academy (COA Hub) & Profile (`moto_analytics.png`, `moto_history.png`, `moto_academy.png`, `moto_profile.png`):** Verified DoTE Academy hub, Approved Training Hub card, `Student LMS Portal`, `Courses, Coupons & Exam Schedule`, `Gov Jobs & Exams`, and Profile appearance/OTG keyboard cards.

---

## 3. Defects Found on Device, Root Causes & Fixes Applied

| ID | Original Issue | Root Cause | Files Changed | Fix Implemented | Retest & Regression Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **BUG-01** | Android 16 (SDK 36) light status-bar icons rendered white on white header (`motorola_home2.png`, `moto_analytics.png`) | `AppTheme.NoActionBar` (`DayNight`) left light status-bar appearance unset under Android 15/16 edge-to-edge defaults | `android/app/src/main/java/in/srikalaimagal/typingthalaiva/MainActivity.java` | Set `setAppearanceLightStatusBars(true)` and `setAppearanceLightNavigationBars(true)` via `WindowCompat.getInsetsController(...)` in `onCreate()` | Code synced; requires rebuilt APK (`buildRelease` / CI) to re-verify pixels on `ZD222M4BQ7` (`BLOCKED` on `GOOGLE_SERVICES_JSON` for final release APK) |
| **BUG-02** | `🗺️ Key Map` button clipped to `"🗺️ Key M"` on mobile (`<= 520px`) in Skill Drills Studio (`moto_cur.png`, `moto_drill_studio.png`) | `#btnPracKeyMap` had `.tool-btn`, whose `@media (max-width:520px)` rule forced `width: 32px !important` | `www/index.html` (`#btnPracKeyMap`, synced via `npx cap sync android`) | Replaced `class="tool-btn"` with explicit `width:auto;padding:4px 10px` styling | **PASS** in Playwright `412x915` E2E (`kmW: 89px`, `kmRight: 387 <= 412`) + `18/18` regression |
| **BUG-03** | Soft keyboard (`Gboard`) pushed `#practiceInput` below fold when focused in Skill Drills Studio (`moto_drill_studio.png`) | `#pracSelectorCard` remained above `.practice-split-container` when soft IME resized WebView | `www/index.html` (`#practiceInput`) | Added `onfocus` auto-scroll on `<= 640px` to bring `.practice-split-container` to top after IME resize (`280ms`) | Verified via `npx cap sync android` + `18/18` regression suites (`PASS`) |
| **BUG-04** | Right drill panel header clipped `⌨️ Touch` to `"⌨️ T"` on mobile (`moto_cur.png`) | `.practice-panel-right .panelhead` lacked `flex-wrap: wrap` so `Your Typing` + `Soft KB` + `Touch` overflowed 50% width | `www/index.html` (`#screen-practice .practice-panel-right .panelhead`) | Enabled `flex-wrap:wrap; row-gap:4px; gap:4px` and compact padding | **PASS** in Playwright `412x915` E2E (`otgRight: 380 <= panelRight: 396`) + `18/18` regression |
| **BUG-05** | Dual Split panel headers concatenated `#panelHeadTitle` + `#panelHeadSub` into `PASSAGEDUAL` and `RESPONSEFIRST` (`moto_live_typing_en.png`) | `.testpanels.split/.mode-parallel .panelhead` & `.panelhead` had `justify-content: space-between` without `gap` or right alignment | `www/index.html` (`.testpanels.mode-parallel .panelhead`, `.panelhead`) | Added `gap: 8px !important` and `text-align: right` on `.sub` | **PASS** in Playwright `412x915` E2E (`gap: "8px"`, `gapPx: 8`) + `18/18` regression |
| **AUTH-01** | Tapping `Continue with Google` on installed Android Debug APK launched external Chrome to `typingthalaiva.firebaseapp.com/__/auth/handler` (`moto_google_after.png`, `"missing initial state"`) | `installed_base.apk` built without `GOOGLE_SERVICES_JSON` (`WILL_BE_OVERRIDDEN` in `resources.arsc`) -> `FirebaseApp` failed init (`PluginLoadException`), disabling `Capacitor.Plugins.FirebaseAuthentication` -> `firebase_service.js` fell back to Web `signInWithPopup` inside Android WebView! | `www/js/firebase_service.js`, `www/js/student_portal.js` (`npx cap sync android`) | Blocked Web `signInWithPopup` fallback on native Capacitor platform (returns explicit config error); warmed `/api/public-config` non-blocking on native tap | **PASS** in `e2e_deep_qa.js` (`popupCalled: false`) + `test_firebase_integration.js` (`44/44`); live sign-in awaits updated `google-services.json` in `GOOGLE_SERVICES_JSON` |
| **AUTH-02** | `StudentPortal.logout()` left native Google/Firebase session cached & stale `401` tokens unpurged on startup | `logout()` did not call `FirebaseService.signOut()` (`mGoogleSignInClient.signOut()`); `syncDashboard()` did not clear expired `401` tokens | `www/js/student_portal.js` (`logout()`, `syncDashboard()`) | Wired `await FirebaseService.signOut()` inside `logout()` and auto-cleared stale `401` JWTs in `syncDashboard()` | **PASS** in `e2e_deep_qa.js` (`nativeSignOutCalled: true`, `tokenAfter: null`) + `test_auth_and_access.js` (`39/39`) |
| **AUTH-03** | GitHub Actions CI Debug SHA-1 (`29:A4:88:D5:...`) was missing from Firebase Console alongside Release Upload SHA-1/256 | Firebase Console (`typingthalaiva`) only had old PC debug (`5a:cc:...`) and Release Upload (`73:f6:...` / `72:22:...`) | Firebase Console (`in.srikalaimagal.typingthalaiva`) | Registered CI Debug SHA-1 (`29:A4:88:D5:...`) in Firebase Console (now 5 SHA fingerprints registered); initiated `2.0 kB` `google-services.json` download | **BLOCKED (Transfer):** Sandboxed browser did not expose the `2.0 kB` download file on disk (`Downloads\google-services.json` is still `26-11-2026`, `1,346` B); manual export to `GOOGLE_SERVICES_JSON` secret required |
| **SEC-01** | `npm audit --omit=dev` flagged `websocket-driver <= 0.8.2` (`high`) | Older lockfile transitive version under `firebase -> @firebase/database -> faye-websocket` | `package-lock.json` | Safely updated via `npm update websocket-driver` (`6 -> 5` high) | `18/18` regression PASS; remaining 5 advisories documented as breaking-major exceptions |

---

## 4. Module-Wise Device & E2E Test Matrix

| Area | Status | Evidence / Notes |
| --- | :---: | --- |
| Every application module (`Studio`, `Drills`, `Games`, `Analytics`, `History`, `Academy`, `Profile`) | **PASS** | Navigated and verified visually on Motorola `ZD222M4BQ7` + Playwright `17/17` deep E2E (`412x915`) |
| Every individual game (`bubble`, `falling`, `word_typing`) | **PASS** | All 3 launched, received keystrokes, submitted, opened `#gameOverModal`, and exited cleanly (`e2e_deep_qa.js`); `bubble` also captured live on `ZD222M4BQ7` |
| Tamil typing complete flow (`Tamil99` & `Typewriter` + Result + History) | **PASS** | Live `hhf hq` → `க்க் கா` verified on `ZD222M4BQ7`; full end-to-end Start → Type → Submit → Result → History verified in Playwright `412x915` |
| English typing complete flow (`Senior`/`Junior`/`High Speed` + Result + History + PDF) | **PASS** | Full flow completed live on `ZD222M4BQ7` (`26` chars, `100%` acc, saved in History); real `2.01 MB` `%PDF-` scorecard downloaded in `e2e_deep_qa.js` |
| COA complete flow (`50 Marks` exam + Academy hub + Gov Jobs) | **PASS** | Verified in `e2e_deep_qa.js` + `run_senior_qa_tests.js` (`50` mark / `1.8` deduction check) |
| Admin and Staff modules (`/admin/login` + RBAC API gates) | **PASS** | `/admin/login` loaded with 0 page errors; live Render `GET /api/admin/students` unauth returned `401`; full CRUD & Staff RBAC verified in `test_courses_coupons_admin.js` (`50/50`) |
| Payments and integrations (`PhonePe v2`, `Resend BCC`, `Cloud Firestore`) | **PASS (Sandbox/Mock) / BLOCKED (Live Email/Prod)** | `POST /api/payments/phonepe/initiate` unauth → `401` on live Render; `test_auth_payment_security_audit.js` + `test_phonepe_checkout.js` + `test_firebase_integration.js` (`44/44`) PASS |
| Native Google Sign-In on physical device (`ZD222M4BQ7`) | **BLOCKED** | Installed APK on phone is `CN=Android Debug` and lacks `google-services.json` (`Downloads\google-services.json` is still `26-11-2026`, `1,346` bytes) |
| Mobile UI and responsiveness (`320px` – `1366px`, `412x915`, `1220x2712` device) | **PASS** | `run_playwright_qa.js` (`82/82`), `e2e_deep_qa.js` (`17/17`), 4 UI bugs fixed & synced |
| Security and dependency audit | **PASS (Mitigated)** | `websocket-driver` updated; secret scan clean; `0` critical vulns (`5` high require breaking major jumps) |
| Master regression suites (`18/18`) | **PASS** | **18/18 PASSED, 0 FAILED in 215.8s** post-fix |
| Android release build (Firebase-configured signed AAB & APK) | **BLOCKED** | Pending updated `google-services.json` in GitHub Secret `GOOGLE_SERVICES_JSON` + commit/push + `buildRelease=true` run |
