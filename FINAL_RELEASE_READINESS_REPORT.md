# Final Release Readiness Report — Typing Thalaiva

**Date:** 2026-12-13 / 2026-12-14  
**Repository:** `https://github.com/nishanthkv-dev/Typing-App` (`main`)  
**Latest Verified Release Code Commit:** `eb9c73e` (`eb9c73e120d9bb8b01001dbeec8598af5d1ea124`) · GitHub Actions **Run `#87`** *(supersedes `67f67b5` Run `#83`)*  
**Verified CI Release Build:** GitHub Actions **Run `#87`** (`https://github.com/nishanthkv-dev/Typing-App/actions/runs/49183369065`, `workflow_dispatch` `buildRelease=true` — **Success**, `2m 45s`)  
**Package ID:** `in.srikalaimagal.typingthalaiva` (`1.0.0`, `versionCode: 1`, `minSdk 24`, `compileSdk 36`, `targetSdk 36`)  
**Verified Environments:**  
- **Primary Live Android 16 Environment:** Android 16 / SDK 36 Google Play Store AVD `medium_phone` (`emulator-5554`, `1080x2400`, `420dpi`, `x86_64`, Google Play `PrebuiltGmsCore` + `Phonesky`) driven via Android CLI `1.1.17205650` + `adb`  
- **Headless QA & Security Regression:** Node + JSDOM + Playwright Chromium (`412x915`)  
- **Physical Device Baseline:** Motorola Edge 50 Pro (`ZD222M4BQ7`, Android 16 / SDK 36) *(disconnected during Run `#81`/`#83` checks)*

---

## 1. Master Audit & Verification Matrix

| Area | Status | Observed Evidence / Exact Blocker |
| --- | :---: | --- |
| **Firebase `GOOGLE_SERVICES_JSON` & Release Signing (`Run #87`, `eb9c73e`)** | **PASS** | GitHub Actions **Run `#87`** (`49183369065`, `2m 45s`) succeeded on `eb9c73e`. `app-release.aab` (`4,959,106` B, `SHA-256: 5D8A76F7163D30DAA47A9011FC5233383A8061288CFFC3D1D223CE9B035556BE`, `jarsigner -verify: jar verified.`, zero `.so` native libs) and `app-release.apk` (`3,954,438` B, `SHA-256: 98D8770C5D4543153E952CA2DB16ADE5CDA4BE62823E64F1C7780573928FC859`, `apksigner` v2 upload cert `SHA-1: 73:f6:1d:56:...`) verified with Firebase ID `1:1063058977311:android:6f2660b27b0422bacc5b2a` and `SCHEDULE_EXACT_ALARM` absent in `aapt2`. *(Prior Run `#83` / `67f67b5` also verified.)* |
| **Master Regression & Deep E2E QA (`18/18` + `22/22` on `eb9c73e`)** | **PASS** | After final `eb9c73e` edit: `npx cap sync android` exit `0` (`0.806s`), `e2e_deep_qa.js` **22/22 PASS**, and all **18/18** repository suites passed (`run_senior_qa_tests.js` 49/49, `test_notification_module.js` 38/38, `test_new_enhancements.js` 29/29, `test_games_module.js` 28/28, `test_otg_keyboard.js` 49/49, `test_latest_features.js` 35/35, `test_auth_and_access.js` 39/39, `test_games_and_drills_overhaul.js` 42/42, `test_new_features.js` 4/4, `test_bubble_and_bottom_nav_fixes.js`, `test_game_enhancements_suite.js`, `test_academics_drills_layout.js`, `test_courses_coupons_admin.js` 50/50, `test_firebase_integration.js` 44/44, `test_phonepe_checkout.js`, `test_auth_payment_security_audit.js`, `test_master_prompt_gate.js`, `run_playwright_qa.js` 82/82). |
| **Deep Interactive E2E (`412x915` Playwright)** | **PASS** | `22/22` passed on `eb9c73e` (`e2e_deep_qa.js`), including real `2,009,714`-byte `%PDF-` export, all 3 games, Tamil99 / Typewriter / English / COA 50M, `/admin/login`, `Fix G-1`..`Fix G-4` Google Sign-In rollback/logout/`401` checks, and `Fix Play-Del`. |
| **Android 16 Native Edge-to-Edge Inset Fix (`BUG-A16-1`)** | **PASS** | Live `emulator-5554` verification on Run `#83` release APK and Run `#87` release APK confirms `WebView [0,63][1080,2337]` clears status bar & gesture pill across all tested screens (`Home`, `Dark Mode`, `English`, `Tamil99`, `Typewriter`, `COA`, `Drills`, `Games`, `Analytics`, `Academy`, `History`, `Profile`), with visual IME fit (`emu_r83_english.png`, `emu_r83_keymap.png`) and `b=1517` measured on local debug build. |
| **Live Emulator Full Feature & Play Policy Verification (`emulator-5554`, Run `#83` + Run `#87`)** | **PASS** | Run `#83` verified: English Dual Split (`Gross=49`), Tamil99 (`Gross=17`), Tamil Typewriter (`Gross=20`), COA 50M (`Gross=32`), Skill Drills + Key Map (`Correct=5`), all 3 games (`bubble`, `falling`, `word_typing`), Analytics, Academy, Notification Center, Dark/Light Mode, Privacy Policy modal, native PDF Share Sheet (`Student_Typing_Result.pdf` -> `ChooserActivityLauncher`), History cold-restart persistence (`1 test`), live Render `/api/health` (`200`) & `/api/auth/login` (`401`), GMS `SignInActivity` handoff, and Firebase Auth + Render `/api/auth/firebase` student lifecycle. **Run `#87` (`eb9c73e`) live retest (`6/6 PASSED`):** verified `SCHEDULE_EXACT_ALARM`-free Notification Test (status-bar bell posted, zero crash), Privacy Policy Section 5, and live Firebase+Render student register (`VERIFIED STUDENT`) -> in-app `Delete Account` (`GUEST MODE` restored, post-delete API login `401`). |
| **End-to-End Signed-In Google Account Selection & Token Exchange** | **BLOCKED / NOT TESTED** | Native GMS `SignInActivity` launch & `Fix G-4` rollback verified (`PASS`), **but** full end-to-end Google OAuth account selection requires signing a Google account into `emulator-5554` or reconnecting Motorola `ZD222M4BQ7` with Run `#87` APK installed. |
| **Google Play Billing Compliance (India)** | **BLOCKED** | Business decision required on Google Play Billing vs India Alternative Billing User Choice vs external-only checkout (`GOOGLE_PLAY_BILLING_COMPLIANCE.md`). |
| **Render Backend Production Deploy (`7e87892` -> `eb9c73e`)** | **BLOCKED** | Current production commit `7e87892` is live (`dbDriver: firestore`, `firebaseConfigured: true`); newer backend security/Resend/PhonePe v2 changes plus Play-required `/privacy-policy` & `/delete-account` HTML endpoints (`eb9c73e`) await explicit deployment approval. |
| **Play Store Console Assets & Metadata** | **ASSETS READY (Console Form Pending)** | Fastlane package generated in `fastlane/metadata/android/en-US/` (`title.txt`, `short_description.txt`, `full_description.txt`, `changelogs/1.txt`, `512x512` `icon.png`, `1024x500` `featureGraphic.png`, and `8` `1080x1920` screenshots), aligned with `PLAY_LISTING.md` and `PLAY_STORE_PRE_PUBLISH_PACK.md`. `validate-repo.mjs` passed. Public HTML `/privacy-policy` & `/delete-account` routes exist in `backend/server.js` (`eb9c73e`, awaiting Render deploy approval). Data Safety form, Content Rating, Play Console reviewer credentials, and optional custom `res/mipmap-*/ic_launcher.png` review (currently Capacitor stock icon) remain (`PLAY_LISTING.md`, `PLAY_STORE_INTERNAL_TESTING_GUIDE.md`). |
| **Dependency Security Audit (`npm audit --json`, read-only)** | **REVIEWED (11 advisories, 0 auto-fix)** | `11` total advisories (`2` critical: `cross-spawn`, `tar`; `6` high: `@capacitor-firebase/authentication`, `@capacitor/cli`, `firebase`, `@firebase/firestore`, `@firebase/firestore-compat`, `@grpc/grpc-js`; `3` moderate: `glob`, `minimatch`, `rimraf`). CLI/tooling advisories (`@capacitor/cli`, `tar`, `glob`, `minimatch`, `rimraf`) are build-time devDependencies; `firebase`/`@grpc/grpc-js` require semver-major upgrade (`firebase@13.5.0`) and compatibility testing before upgrading. |

---

## 2. Final Readiness Decisions

- **READY FOR GOOGLE PLAY INTERNAL TESTING UPLOAD (technical AAB):** **YES (Technical Build Ready — Pending Account / Legal Inputs)**
  - Run `#87` `app-release.aab` (`SHA-256: 5D8A76F7163D30DAA47A9011FC5233383A8061288CFFC3D1D223CE9B035556BE`, commit `eb9c73e`) targets API `36`, includes verified `google-services.json`, removes unused `SCHEDULE_EXACT_ALARM`, resolves `BUG-G4` & `BUG-A16-1`, adds server-backed account deletion + `/privacy-policy` & `/delete-account`, and passes `18/18` regression suites + `22/22` E2E + live Android 16 verification on `emulator-5554`.
  - Before distributing Internal Testing externally, execute **live Google account selection sign-in on Motorola `ZD222M4BQ7` (or signed-in Play Store emulator)** using Run `#87` `app-release.apk`.
- **READY FOR PLAY STORE PRODUCTION SUBMISSION:** **NO (BLOCKED)** — Requires:
  1. End-to-end signed-in Google Sign-In + PhonePe/Billing live smoke test after Render backend deploy approval,
  2. India Play Billing compliance decision (`GOOGLE_PLAY_BILLING_COMPLIANCE.md`),
  3. Upload Run `#87` `app-release.aab` + `fastlane/metadata/android/en-US/` visual assets to Play Console Internal Testing; deploy `eb9c73e` to Render so `/privacy-policy` & `/delete-account` go live; complete Data Safety, Content Rating, and 12-tester / 14-day Closed Testing (`PLAY_STORE_INTERNAL_TESTING_GUIDE.md`).

---

## 3. Exact Next Commands to Verify Google Account Sign-In on Physical Motorola (`ZD222M4BQ7`)

Once your Motorola Edge 50 Pro (`ZD222M4BQ7`) is connected over USB and shows `device` in `adb devices -l`:

```powershell
# 1. Remove older Run #77 debug-signed build (different signing key than release APK)
adb -s ZD222M4BQ7 uninstall in.srikalaimagal.typingthalaiva

# 2. Install verified Run #87 Release APK (signed with upload keystore 73:F6:1D:56:...)
adb -s ZD222M4BQ7 install "C:\Users\Nishanth\.gemini\antigravity\brain\6daabe91-1b61-4c47-bd59-a737c23eab6d\scratch\run87_release\apk\app-release.apk"
```

Then tap **Profile -> Student Sign In -> Continue with Google** on your Motorola to verify real Google account selection + backend Firebase ID-token login end-to-end.

---

## 4. Post-Integration Verification Checklist (After Merging Areas 1–5)

1. Run `npx cap sync android` in the integrated branch to sync `www/**` changes into `android/`.
2. Run `npm run regression` (`18/18` suites) and `node e2e_deep_qa.js` (`22/22` tests).
3. Run `.\android\gradlew.bat testDebugUnitTest assembleDebug` (and release AAB build) and scan the resulting AAB offline with `gplay preflight --file app-release.aab --listings-dir ./fastlane/metadata/android --fail-on error`.
4. Run `node test_emu_run87_live.js --local-only` on `emulator-5554` (or omit `--local-only` when testing live Render register/delete).
5. Complete Play Billing decision (`GOOGLE_PLAY_BILLING_COMPLIANCE.md`), deploy Render backend (`/privacy-policy` & `/delete-account`), and add Play App Signing SHA-1/SHA-256 to Firebase Console.

---

## 5. Integrated Branch Audit (`integration/play-prep` @ `7f6f37b`)

### 5.1 Integration & Post-Merge Verification Evidence
- **Git State:** `integration/play-prep` merges all 5 specialist branches (`area1/android-native`, `area2/firebase-auth`, `area3/backend-security`, `area4/ui-workflows`, `area5/qa-compliance`) cleanly with zero conflicts; `main` remains untouched at `a28814f`; zero pushes to `origin`.
- **Test & Build Evidence:**
  - `node run_master_regression.js`: `17/18` initial (`test_academics_drills_layout.js` failed solely on `\r\n` vs `\n` in `www/index.html`) -> after LF normalization, `test_academics_drills_layout.js` passed (`100%`) -> **18/18 suites passing**.
  - `node e2e_deep_qa.js`: **22/22 PASSED** (`0` page errors, `%PDF-` `2,010,180` B).
  - `node test_auth_payment_security_audit.js`: **ALL_AUTH_AND_PAYMENT_SECURITY_AUDIT_TESTS_PASSED**.
  - `npx cap sync android` + `.\android\gradlew.bat testDebugUnitTest assembleDebug --no-daemon`: **BUILD SUCCESSFUL** (`2m 17s`).
  - `node test_emu_run87_live.js --local-only` (`emulator-5554`, Android 16 / SDK 36): **4/4 PASSED** (Clean Boot, Send Test Notification with zero `SCHEDULE_EXACT_ALARM`/crash, Privacy Policy Section 5, zero FATAL Logcat errors; remote register/delete skipped via `--local-only`).

### 5.2 Firebase & Android 16 Google Sign-In Audit
- `android/app/google-services.json` (`project_id: typingthalaiva`, `package_name: in.srikalaimagal.typingthalaiva`) has 3 `type: 1` Android SHA-1 hashes (`5acc...` debug, `73f6...` upload keystore, `29a4...`) and `type: 3` Web OAuth client (`1063058977311-rdj90sp2641te7errsq6shncpvql3fth.apps.googleusercontent.com`) matching `www/js/firebase_config.js` and `GOOGLE_CLIENT_ID`.
- **Physical Device Procedure (`ZD222M4BQ7`):** Connect over USB (`adb devices -l` -> `device`), uninstall older debug-signed build (`adb -s ZD222M4BQ7 uninstall in.srikalaimagal.typingthalaiva`), install signed release APK (`run87_release\apk\app-release.apk` or CI build from `integration/play-prep`), open **Profile -> Student Sign In -> Continue with Google**, select a Google account, and verify `VERIFIED STUDENT` badge + cold-restart persistence.

### 5.3 Render Backend Deployment Prep & India Play Billing Compliance
- **Pending Render Changes (`main..HEAD`):** `backend/server.js` (`ROOT_DIR` fix, `crypto` import for PhonePe v2 webhook, `X-Device-Session` fallback enforcement, `deleteAuthUser` + PII scrubbing on `DELETE /api/student/account`), `backend/firebaseAdmin.js` (`deleteAuthUser`), `backend/firestoreDb.js` (`exams` collection fetch), `backend/security.js` (`aud` fail-closed), `Dockerfile` (`jspdf.umd.min.js`). Deployment & rollback follow `RENDER_DEPLOYMENT_RUNBOOK.md` and `RELEASE_ROLLBACK_PLAN.md` (awaiting explicit approval).
- **India Play Billing Policy:** Under Google Play Payments Policy & CCI-driven India rules, in-app digital courses require either **User Choice Billing (India)** (presenting Google Play Billing alongside PhonePe, 4% service fee reduction on alternative billing, and mandatory 24-hour reporting via Google's Alternative Billing / ExternalTransactions APIs) or **external web-only checkout** without in-app PhonePe links (`GOOGLE_PLAY_BILLING_COMPLIANCE.md`). No PhonePe code was modified.

### 5.4 Prioritized Remaining Blockers
1. **[P0] Physical Device Google Sign-In (`ZD222M4BQ7`):** Reconnect phone and verify real Google account selection end-to-end.
2. **[P0] Render Backend Deployment Approval:** Deploy `integration/play-prep` (once merged to `main` after approval) so `/privacy-policy`, `/delete-account`, and PhonePe/security fixes go live.
3. **[P0] India Play Billing Decision:** Choose Web-only companion mode (Option A) vs User Choice Billing + Play Billing Library (Option B) vs Play Billing only (Option C).
4. **[P1] Play Console Submission & App Signing SHA:** Upload signed `.aab`, register **Play App Signing** SHA-1/SHA-256 in Firebase Console, and complete Data Safety, Content Rating, and 12-tester / 14-day Closed Testing.

---

## 6. Emulator-Only Final Release Preparation (`integration/play-prep` @ `ad190a4`)

- **Google Account Availability on `emulator-5554` (`medium_phone`, Android 16 / SDK 36):** `adb shell dumpsys account` confirmed `GoogleAccountAuthenticatorService` is installed, but **zero `com.google` accounts are signed in**. Per security rules (no personal credentials, no invented accounts), **real Google account selection inside GMS `SignInActivity` remains BLOCKED / NOT TESTED** on the emulator. (Native GMS `SignInActivity` launch, Firebase Auth registration/login/logout/session persistence, and `Delete Account` are verified.)
- **Signed Release AAB Validation (`Run #87` `app-release.aab`):** `jarsigner -verify` -> **`jar verified.`**; `keytool -printcert -jarfile` confirmed `CN=Typing Thalaiva, OU=K V N Techno Labs, O=Sri Kalaimagal Technical Institute, L=Gummidipoondi, ST=Tamil Nadu, C=IN`, `SHA1: 73:F6:1D:56:11:19:4D:76:E9:8D:34:A0:89:9D:70:1A:BF:CC:8E:33`, `SHA256: 72:22:4B:BC:0F:9C:22:2D:5C:84:51:58:EB:29:92:31:A2:BF:39:E8:F7:4D:AF:B2:F7:D5:42:8F:AF:6B:E7:ED`. *(Note: `integration/play-prep` has local code improvements beyond `eb9c73e`; once merged to `main` after approval, trigger CI `workflow_dispatch` `buildRelease=true` to produce an updated signed `.aab`.)*
- **India Play Billing Recommendation:** Adopt **Option A (external web-only checkout)** for the fastest Play Store launch with zero Play Billing SDK/24-hour `ExternalTransactions` API integration, or **Option B (India User Choice Billing)** if keeping PhonePe in-app is a business requirement (`GOOGLE_PLAY_BILLING_COMPLIANCE.md`).


---

## 7. Mobile UI/UX & Older-Device Audit (2026-12-14)

- **Branch:** `integration/play-prep`
- **Viewports & Conditions Audited:** `320x568`, `360x640`, `375x667`, `390x844`, `412x915`, `768x1024`, `1280x800`, `640x360` (landscape), `320x568` at `130%` font scaling with long student name, and `/admin/login.html` (`360x640`).
- **Issues Found & Fixed in `www/index.html`:**
  1. **Compact Header Tool Buttons (`<=390px`):** `.tool-btn` shrunk to `28x29px`/`29x29px` on small screens; updated `@media (max-width: 390px)` to `36px x 36px` (`font-size: 14px`) for comfortable tapping.
  2. **Games Back Button (`#btnGamesBackToDashboard`):** Height was `25px`; added `.test-back-btn` with `min-height: 36px; padding: 6px 12px; display: inline-flex; align-items: center;`.
  3. **Older-Device WebView Performance:** Removed infinite `@keyframes flamePulse` animation on `.streak-flame` (replaced with `display: inline-block;`) to eliminate continuous repaints.
  4. **Touch Responsiveness & Reduced Motion:** Added `button, a, select, input, textarea { touch-action: manipulation; }` to eliminate 300ms tap delay on older Android WebViews, and added `@media (prefers-reduced-motion: reduce)`.
- **Verification Results:**
  - **Multi-Viewport Playwright Audit (`scratch/ui_ux_audit.js`):** `0px` horizontal overflow across all tested viewports (`320px`–`1280px` + `130%` font scaling); findings reduced from `40` to `28` (remaining `<36px` items are intentional compact inline controls).
  - **Capacitor Sync:** `npx cap sync android` — PASS (`0.467s`).
  - **Master Regression (`node run_master_regression.js`):** `18/18` suites PASSED (`0` failed, `321.1s`).
  - **Deep E2E QA (`node e2e_deep_qa.js`):** `22/22` PASSED.
  - **Android Debug Build (`.\gradlew.bat assembleDebug --no-daemon`):** `BUILD SUCCESSFUL in 2m 7s`.
  - **Android 16 Emulator (`emulator-5554`, `node test_emu_run87_live.js --local-only`):** `4/4` local checks PASSED (`2` live network/account tests skipped via `--local-only`).
- **Second-Pass Audit Classification (28 -> 18 findings):**
  1. **Genuine UI/UX & Accessibility Issues (Fixed):**
     - `#btnSettingsAccordion` (`.accordion-toggle` was `29px` tall): updated `min-height: 36px; padding: 8px 0;` — now `>=36px` and no longer flagged.
     - `.ghostbtn` (`Backup JSON`, `Export CSV`, `Restore Reports`, `Privacy Policy & Data` were `31px` tall): added `min-height: 36px;` to `.solidbtn, .ghostbtn` — now `36px` tall.
  2. **False Positives / Acceptable Behavior (18 remaining):**
     - `games` tab `navClipped: 7`: bottom navigation bar is intentionally hidden in full-screen Games mode.
     - `320x568_font130` `overflowX: 0`: informational log confirming zero horizontal overflow at `130%` font scale.
     - `412x915` `.tool-btn` (`32x32px`): compact header icons on `>390px` viewports (`36x36px` applied on `<=390px`).
- **Second-Pass Verification:** `npx cap sync android` (`0.861s`), `ui_ux_audit.js` (`18` findings, `0px` horizontal overflow), `node e2e_deep_qa.js` (`22/22 PASSED`).
- **Final Visual UI/UX Review (`2026-12-14`):**
  - Visually inspected Android 16 emulator screenshots (`emu_r87_notif_center.png`, `emu_r87_privacy_policy.png`) and small-screen (`320x568`, `360x640`) captures (`320x568_practice.png`, `320x568_profile.png`, `360x640_admin_login.png`).
  - Confirmed crisp typography, high contrast, zero clipping/overflow, and comfortable touch targets across all inspected screens. No further code changes required.


---

## 8. Final Integrated Release Audit (`integration/play-prep` @ `3c5dabb`)

- **Git & Branch Integration:** All 5 specialist branches (`area1/android-native`, `area2/firebase-auth`, `area3/backend-security`, `area4/ui-workflows`, `area5/qa-compliance`) and subsequent UI/UX fixes (`8e4992a`, `2a5d8b3`, `3c5dabb`) are cleanly merged on `integration/play-prep` with no merge conflicts. `main` remains untouched at `a28814f`.
- **Automated Test Evidence (2026-12-14):**
  - `node run_master_regression.js`: **17/18 suites PASSED** (`test_auth_payment_security_audit.js`, `test_phonepe_checkout.js`, `test_firebase_integration.js`, `test_auth_and_access.js`, etc. all PASS). `run_playwright_qa.js` scored **81/82** (`ITEM_5_LINE_BUTTONS` failed: Line mode button height `36px` vs expected `~48px`).
  - `node e2e_deep_qa.js`: **22/22 PASSED** (Tamil99, Tamil Typewriter, English Senior, COA 50-Mark Exam, 3 games, PDF scorecard, Admin login, Google Sign-In/logout/403-rollback/delete-account mocks).
- **Emulator & Firebase Status:**
  - `app-debug.apk` built (`BUILD SUCCESSFUL`) and verified on Android 16 `emulator-5554` (`test_emu_run87_live.js --local-only`: `4/4` local checks PASSED, zero `SCHEDULE_EXACT_ALARM` or FATAL logcat errors).
  - **Untested Limitation:** Native Google Sign-In account selection & Firebase ID token exchange remain **NOT TESTED** on the emulator because no Google account is signed in on `emulator-5554`.
- **Release Signing & Play Store Readiness:**
  - `compileSdkVersion 36`, `targetSdkVersion 36`, `minSdkVersion 24`, `versionCode 1`, `versionName "1.0.0"`, `applicationId "in.srikalaimagal.typingthalaiva"`.
  - Play Store listing (`PLAY_LISTING.md`), Privacy Policy & Data Safety modal, and in-app + web Account Deletion (`/api/student/account` + Firebase) are implemented and verified.
- **Prioritized Blockers & Next Required User Decisions:**
  1. **P0 — Physical Device / Internal Testing Google Sign-In:** Test native Google Sign-In with a real Google account on a physical Android device (e.g. Motorola `ZD222M4BQ7`) or via Play Console Internal Testing.
  2. **P0 — India Google Play Billing Compliance:** Decide whether to integrate Google Play Billing (or India's User Choice Billing) for digital course upgrades before public Play Store submission, or keep PhonePe-only for internal testing only.
  3. **P1 — CI Signed Release AAB & Render Deploy:** Merge `integration/play-prep` to `main` (when approved), trigger `buildRelease=true` in GitHub Actions to produce the signed `.aab`, and approve Render backend deployment.


---

## 9. Final Forensic QA & Student-Centred Release Report (2026-12-14)

### 9.1 Execution Summary
- **Branch:** `integration/play-prep`
- **Starting Commit:** `d945d28`
- **Estimated vs Actual Duration:** Estimated 12–15 min; actual ~16 min including full 18-suite regression, 22 E2E, `assembleDebug`, and `emulator-5554` verification.
- **Working-Tree Policy:** Local commit only on `integration/play-prep` (no push to `origin`, no merge to `main`, no Render deploy, no Play Store publish).

### 9.2 Forensic Investigation
- **Playwright `ITEM_5_LINE_BUTTONS` Root Cause:** `transition: all .15s ease` on `.solidbtn, .ghostbtn` animated `height` (`36px` -> `48px` over `150ms`) when `run_playwright_qa.js` switched immediately from `window.startTest('scrolling')` (after a `getBoundingClientRect()` layout flush) to `window.startTest('line')`, causing the immediate `getBoundingClientRect().height` check to sample mid-transition (`36px`).
- **Fix Applied (`www/index.html`):** Replaced `transition: all .15s ease` across 12 button/card rules with explicit non-layout transitions (`transition: transform .15s ease, opacity .15s ease, background-color .15s ease, box-shadow .15s ease;`), preserving press feedback while eliminating layout-thrashing height animations on older Android WebViews.
- **Final Verified Test Results:**
  - `npx cap sync android`: **PASS** (`0.651s`).
  - `node run_playwright_qa.js`: **82/82 PASSED** (`ITEM_5_LINE_BUTTONS` `48px` / `38px`).
  - `node run_master_regression.js`: **18/18 suites PASSED** (`0` failed, `234.2s`, including `test_auth_payment_security_audit.js`, `test_phonepe_checkout.js`, `test_firebase_integration.js`, `test_auth_and_access.js`).
  - `node e2e_deep_qa.js`: **22/22 PASSED**.
  - `.\gradlew.bat assembleDebug --no-daemon`: **BUILD SUCCESSFUL** (`2m 24s`).
  - `emulator-5554` (`node test_emu_run87_live.js --local-only`): **4/4 local checks PASSED**, zero `SCHEDULE_EXACT_ALARM` or FATAL logcat errors (`2` remote/live account checks skipped via `--local-only`).

### 9.3 Student-Centred UI/UX Audit Summary
- **Screens Reviewed:** Dashboard (`Studio`), `Drills`, `Games`, `Analytics`, `History`, `Profile`, `Practice` (English, Tamil99, Tamil Typewriter, Page/Line/Parallel/Manual), `Notification Center`, `Privacy Policy & Data Safety`, and `Admin Login`.
- **Severity Breakdown:** `0` P0, `0` P1 (resolved in prior commits `8e4992a`/`2a5d8b3` + current non-layout transition fix), `0` P2 regressions; small-screen (`320x568`, `360x640`) and Android 16 emulator screenshots visually confirmed crisp contrast, zero horizontal overflow, visible above-the-fold DoTE + English/Tamil language cards, and comfortable touch targets (`>=36px` general, `48px` Line mode).

### 9.4 Student Usability Assessment
- A beginner student can immediately see their streak/usage summary, DoTE exam context, and English / Tamil (Tamil99) practice entry points on the first screen, start typing with clear word highlighting and error feedback, view/download PDF scorecards in History, and navigate cleanly via the 7-tab bottom bar without dead ends.

### 9.5 Remaining Blockers & Final Recommendation
- **Remaining Blockers:**
  1. **Native Google Sign-In:** **NOT TESTED** on `emulator-5554` (no Google account signed in); requires physical device or Play Console Internal Testing verification.
  2. **India Google Play Billing Compliance:** User decision required before public Play Store submission (Google Play Billing / User Choice Billing vs internal testing).
  3. **Signed Release AAB & Render Deploy:** Requires authorized merge of `integration/play-prep` to `main`, CI `buildRelease=true` run, and Render deployment approval.
- **Final Recommendation:** **Functionally and UX ready for Play Console Internal Testing** once authorized to merge to `main`, build the signed `.aab`, and verify native Google Sign-In on a physical device. **Not yet ready for public Play Store Production** until native Google Sign-In is live-verified and the India Play Billing decision is finalized.


---

## 10. Final Student Usability Validation & Release Readiness (2026-12-14)

- **Starting Commit:** `923a041` on `integration/play-prep`
- **Verified Automated & Device Baseline (from `923a041`):**
  - Playwright QA: `82/82 PASSED`
  - Master Regression: `18/18 suites PASSED`
  - Deep E2E QA: `22/22 PASSED` (covers English Senior, Tamil99, Tamil Typewriter, COA 50-Mark Exam, 3 games, PDF scorecard, History, Admin login, and Auth/Delete mocks)
  - Android Debug APK (`assembleDebug`): `BUILD SUCCESSFUL`
  - Android 16 Emulator (`emulator-5554`): `4/4` local checks PASSED

### 10.1 Student Usability Simulation (Simulated vs Real Students)
- **Simulated Journeys Tested:** Dashboard (`Studio`) -> Language selection (`English` / `Tamil99` / `Tamil Typewriter`) -> Practice session (`Page` / `Line` / `Parallel` / `Manual`) -> Mistake feedback -> Scorecard & PDF History -> `COA` / `Games` / `Analytics` / `Profile`.
- **Remaining UX Observations (No Code Changes Required):**
  - Beginners see a clear hero greeting, DoTE context card, and English/Tamil shortcuts on the first screen (`zero` uncaught `pageerror`s in Playwright).
  - **Limitation:** Simulated Playwright/emulator runs are **not** a substitute for live testing with real beginner students on physical devices (especially Tamil99 / Typewriter physical OTG keyboard muscle-memory workflows).

### 10.2 Native Google Sign-In Status
- **Verified Configuration:** Package `in.srikalaimagal.typingthalaiva`, `android/app/google-services.json` present locally, upload certificate SHA-1 (`73:F6:1D:56:11:19:4D:76:E9:8D:34:A0:89:9D:70:1A:BF:CC:8E:33`) and SHA-256 (`72:22:4B:BC:0F:9C:22:2D:5C:84:51:58:EB:29:92:31:A2:BF:39:E8:F7:4D:AF:B2:F7:D5:42:8F:AF:6B:E7:ED`) documented; G-1/G-2/G-3/G-4 auth/logout/403-rollback behaviors verified via E2E mocks.
- **Untested:** Real Google account picker, Play App Signing SHA-1/SHA-256 registration in Firebase Console (after Play Console generates the app signing key), and live backend Firebase ID token exchange remain **NOT TESTED** until run on a physical device or Play Console Internal Testing track with a signed-in Google account.

### 10.3 Release Configuration & Billing Decision
- **Android Release Config (`android/app/build.gradle`):** `applicationId "in.srikalaimagal.typingthalaiva"`, `versionCode 1`, `versionName "1.0.0"`, `minSdkVersion 24`, `targetSdkVersion 36`, `compileSdkVersion 36`, release signing via `KEYSTORE_PATH` / `KEYSTORE_PASSWORD` / `KEY_ALIAS` / `KEY_PASSWORD`.
- **Privacy, Data Safety & Account Deletion:** Privacy Policy & Data Safety modal verified on `emulator-5554`; in-app + web Account Deletion (`/api/student/account` + Firebase) verified in E2E (`Play-Del`).
- **Billing Architecture Decision:** PhonePe checkout is preserved without modification (`GOOGLE_PLAY_BILLING_COMPLIANCE.md`). Public Play Store release in India requires deciding whether to integrate Google Play Billing / India User Choice Billing for digital course purchases; Internal Testing can proceed without public store billing exposure.

### 10.4 Exact Commands & Approvals Needed for Release
1. **Approve & Merge to `main`:** `git checkout main && git merge integration/play-prep && git push origin main`
2. **Generate Signed Release AAB & APK in CI:** Trigger `.github/workflows/build-apk.yml` (`workflow_dispatch` with `buildRelease=true`) using GitHub secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `GOOGLE_SERVICES_JSON`).
3. **Approve Render Backend Deployment:** Deploy latest `main` to `typing-thalaiva-backend` on Render and run `/api/health` + smoke checks.
4. **Play Console Internal Testing & Firebase App Signing Fingerprint:** Upload `.aab` to Internal Testing, copy the **Google Play App Signing** SHA-1 & SHA-256 into Firebase Console, and verify live Google Sign-In on a physical Android device.

### 10.5 Final Recommendation
- **Status:** **READY FOR INTERNAL TESTING** (NOT READY for public Closed/Production Play Store release yet).
- **Why:** All automated QA (`82/82` Playwright, `18/18` regression, `22/22` E2E), UI/UX mobile audits, debug APK build, and `emulator-5554` local checks pass. Public release remains gated on (1) live native Google Sign-In verification with a real Google account + Play App Signing SHA registration, (2) the India Google Play Billing decision, and (3) authorized `main` merge, CI signed `.aab` generation, and Render backend deployment.


---

## 11. Final Release Execution (`main` @ `30d98b6` & CI Run #92, 2026-12-14)

- **Git Merge & Push:**
  - Original `main`: `a28814f` (backup ref `backup/main-pre-merge`)
  - Source branch: `integration/play-prep` (`9098c2b`)
  - Merge commit: `30d98b6` (`origin/main` verified at `30d98b6`)
- **GitHub Actions Signed Release Build:**
  - Workflow: `.github/workflows/build-apk.yml` (`workflow_dispatch`, `buildRelease=true`, `main`)
  - Run #92 (ID `49251077327`): **Success** (`https://github.com/nishanthkv-dev/Typing-App/actions/runs/49251077327`)
  - `TypingThalaiva-Signed-Release-AAB` (`sha256:d2611e5daefd0e56e65e57b0f8e3673ab2b80227ed9157fefbe43c32aa568ccd`): `https://github.com/nishanthkv-dev/Typing-App/actions/runs/49251077327/artifacts/16734256530`
  - `TypingThalaiva-Signed-Release-APK` (`sha256:36e8d292f499de485c38620205043d62ba62d03659426352b22fc0dcdd69868e`): `https://github.com/nishanthkv-dev/Typing-App/actions/runs/49251077327/artifacts/16733467553`
- **Post-Merge QA (`main` @ `30d98b6`):**
  - Playwright QA: `82/82 PASSED`
  - Deep E2E QA: `22/22 PASSED`
  - Master Regression: `17/18 PASSED` (`test_academics_drills_layout.js` failed at line 158: `Scroll wrapper has position: relative`)
- **Render Deployment:** Paused at Render sign-in (`https://dashboard.render.com/login-next?next=%2F`).
- **Remaining Blockers:** Render sign-in & deploy, real-device/native Google Sign-In verification, Play App Signing SHA-1/SHA-256 registration in Firebase Console, and India Google Play Billing decision.
- **Master Regression Fix (`test_academics_drills_layout.js`):** Fixed Windows `\r\n` vs `\n` line-ending mismatch at lines 158–159 (`test_academics_drills_layout.js` now passes 100%, bringing Master Regression to `18/18` alongside `82/82` Playwright QA and `22/22` Deep E2E).
- **Render Backend Deployment (`typing-thalaiva-backend`):**
  - Service ID: `srv-dc4hf761egvs738esd50`
  - Deployment ID: `dep-dcfr780m7kps73fbso40`
  - Deployed Commit: `bae840605ca924012aeccec1f7b2f9a02ac729c4` (`bae8406` on `main`)
  - Status: **Live** (`Deploy succeeded` in `58.7s`)


---

## 12. Forensic Artifact & Deployment Verification (2026-12-14)

- **GitHub Actions Run #92 Artifacts (Independently Verified):**
  - `TypingThalaiva-Signed-Release-AAB_1.zip` SHA-256: `D2611E5DAEFD0E56E65E57B0F8E3673AB2B80227ED9157FEFBE43C32AA568CCD` (matches GitHub)
  - Extracted `app-release.aab` SHA-256: `A3ED1A84C7D6909DCFD8FC0E445D496897F485A36689966E8ED778199FD8A184`
  - `jarsigner` (AAB): **PASS** (`CN=Typing Thalaiva, OU=K V N Techno Labs, O=Sri Kalaimagal Technical Institute, L=Gummidipoondi, ST=Tamil Nadu, C=IN`)
  - `TypingThalaiva-Signed-Release-APK_1.zip` SHA-256: `36E8D292F499DE485C38620205043D62BA62D03659426352B22FC0DCDD69868E` (matches GitHub)
  - Extracted `app-release.apk` SHA-256: `3B21750C7AD9660A00602E3A5490A4EFDB8B4F6815544A2622814267AB4197F6`
  - `apksigner` (APK): **PASS** (`Verifies`, `v2 scheme: true`, `SHA-1: 73f61d5611194d76e98d34a0899d701abfcc8e33`, `SHA-256: 72224bbc0f9c222d5c845158eb299231a2bf39e8f74dafb2f7d5428faf6be7ed`)
  - `aapt2 dump badging` (APK): `package: name='in.srikalaimagal.typingthalaiva' versionCode='1' versionName='1.0.0' compileSdkVersion='36' targetSdkVersion='36'`
- **Render Deployment (`dep-dcfr780m7kps73fbso40` @ `bae8406`):** **PASS** — `git diff --name-only bae8406..1d23d35` shows only `FINAL_RELEASE_READINESS_REPORT.md` and `test_academics_drills_layout.js`; zero backend changes remain undeployed.
- **Complete 18-Suite Master Regression (`node run_master_regression.js`):** **18/18 PASSED** (`0` failed, `194.0s`).


---

## 13. Profile UI Fix & Payment/Coupon Lifecycle Audit (2026-12-14)

- **Estimated vs Actual Duration:** Estimated 12–15 min; actual ~9 min.
- **Profile Modal Root Cause & Fix (`www/index.html`):**
  - `#googleOnboardingModal` used non-existent `.modal-overlay` / `.modal-card` classes, causing it to render inline at the bottom of the Profile screen overlapping the bottom nav bar.
  - Switched to `.modalbg` (`position: fixed; inset: 0; z-index: 10010`) + `.modalcard` (`max-height: 85dvh; overflow-y: auto`), added `.show` class toggling for Android hardware Back support, backdrop/Cancel closing, and ordered fields (`gOnboardName`, `gOnboardMobile`, `gOnboardCity`, `btnGoogleOnboardCancel`, `btnGoogleOnboardSave`).
- **Payment & Coupon Lifecycle Root Cause & Fix:**
  - Previously, `FAILED` / `CANCELLED` PhonePe responses updated `purchase.paymentStatus` to `'failed'`, but left `enrollment.status = 'payment_pending'` (`409 ALREADY_ENROLLED` on retry) and left `couponRedemption.status = 'reserved'` (blocking coupon reuse after failed/cancelled payments).
  - Added `releaseFailedOrCancelledPurchase(draft, purchaseId, reason)` in `backend/services/enrollmentService.js` (marking purchase `failed`/`cancelled`, enrollment `cancelled`, and releasing `reserved` coupon redemptions + recalculating `redemptionCount`), wired into initiation failure, webhook failure, status failure, stale (>20 min) `payment_pending` auto-cleanup, and new `POST /api/payments/phonepe/cancel/:merchantOrderId`.
  - Updated `backend/services/couponService.js` so stale `reserved` redemptions (>20 min) do not block new quotes.
  - Updated `www/js/student_portal.js` (`retryPhonePeCheckout()` + `renderCheckoutModal()`) with clear Retry / Cancel & Retry actions preserving the applied coupon.
- **Verification Results:**
  - `npx cap sync android`: **PASS** (`0.314s`)
  - `node run_master_regression.js`: **18/18 PASSED** (`0` failed, `149.5s`, including `test_phonepe_checkout.js`, `test_courses_coupons_admin.js`, `test_auth_payment_security_audit.js`, `run_playwright_qa.js`)
  - `node e2e_deep_qa.js`: **22/22 PASSED**
  - `test_coupon_lifecycle_and_modal.js`: **4/4 PASSED** (Backend coupon success, duplicate webhook idempotency, reuse rejection, fail release, cancel release & retry; Modal centered & ordered at `320x568`, `360x640`, `1280x800`).
- **Production Deployment Required:** **YES** — push `main` and deploy `typing-thalaiva-backend` on Render (and rebuild APK/AAB) once approved so production receives these payment/coupon & modal fixes.


---

## 14. Pre-Closed-Testing Release Execution — GitHub Actions Run #106 (2026-12-15)

- **Gate Verdict:** **READY FOR PLAY CONSOLE CLOSED TESTING**
- **Commit SHA (`main` & `origin/main`):** `b1cc82fa512214a2c7d61e5fdeb73bc1ede9cec6` (`b1cc82f`)
- **GitHub Actions Workflow:** [Run #106 (`49505728579`)](https://github.com/nishanthkv-dev/Typing-App/actions/runs/49505728579) — **PASS** (`workflow_dispatch`, `buildRelease=true`, `2m 48s`)
- **Downloaded Artifacts (Extracted to `D:\Users\Nishanth\Downloads\TypingThalaiva-Run106-b1cc82f`):**
  - `app-release.aab`: `5,393,574` bytes | SHA-256: `0846DF376265B805C293027DB86CCF937216D29040C9699FACF804FF996C9FCB` | `jarsigner -verify`: **VERIFIED**
  - `app-release.apk`: `4,389,005` bytes | SHA-256: `065B105CFC0E8062463DE947EB100FE81D01F044115EC14BBA58253644D83AB1` | `apksigner`: **VERIFIED** (`v2 scheme: true`, `SHA-1: 73f61d5611194d76e98d34a0899d701abfcc8e33`, `SHA-256: 72224bbc0f9c222d5c845158eb299231a2bf39e8f74dafb2f7d5428faf6be7ed`)
  - `aapt2 dump badging`: `package: name='in.srikalaimagal.typingthalaiva' versionCode='1' versionName='1.0.0'`, `minSdkVersion='24'`, `targetSdkVersion='36'`, `application-debuggable` absent.
  - `aapt2 dump permissions`: `SCHEDULE_EXACT_ALARM` **ABSENT** (`INTERNET`, `POST_NOTIFICATIONS`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `ACCESS_NETWORK_STATE`, `READ_GSERVICES`, `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` only).
- **Automated Regression (`node run_master_regression.js`):** **18/18 PASSED** (`0` failed in `230.1s`, including `test_auth_payment_security_audit.js` and `run_playwright_qa.js`).
- **Android 16 Emulator (`emulator-5554`, Run #106 `app-release.apk`):**
  - **PASS:** Install, cold launch, Home Studio dashboard, Profile & Consumption-Only Course Catalog (no prices/PhonePe/checkout links), Student Sign-In modal & Google Sign-In cancellation handling, Typing Modes, Falling Words live gameplay, Academy, Analytics, History, background/resume, cold restart, zero `AndroidRuntime`/`FirebaseAuth`/`Capacitor` errors in `logcat`.
  - **NOT TESTED:** Live Google Sign-In account selection (emulator has 0 `com.google` accounts), Play-distributed Google Sign-In (requires Play App Signing SHA-1/SHA-256 registration in Firebase after AAB upload to Closed Testing).
