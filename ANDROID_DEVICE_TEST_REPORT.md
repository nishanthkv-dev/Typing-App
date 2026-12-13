# Android Device Inspection & Test Report — Typing Thalaiva

**Date:** 2026-12-13  
**Device:** Motorola Edge 50 Pro (`ZD222M4BQ7`)  
**Android Version:** Android 16 (API / SDK 36)  
**Resolution / ABI:** `1220x2712`, `arm64-v8a`  
**Package ID:** `in.srikalaimagal.typingthalaiva`

---

## 1. Installed Run #77 APK Inspection (`pm path`, `dumpsys`, APK v2 Signature, Resources)

- **Artifact Source Verified on Phone:** `/sdcard/Download/TypingThalaiva-Mobile-Builds (3).zip` (`12,958,691` bytes, `2026-12-13 18:55`) → GitHub Actions **Run `#77` (`afeb5ad`)**.

| Property | Observed Value |
| --- | --- |
| **Package Name** | `in.srikalaimagal.typingthalaiva` |
| **Version Name / Code** | `1.0.0` (`versionCode=1`) |
| **SDK Range** | `minSdk=24`, `targetSdk=36` |
| **Installed Path** | `/data/app/~~6UK1S1iOjIOmPoxErShS7A==/in.srikalaimagal.typingthalaiva-epMNEvwl8pmB66VNvBasdA==/base.apk` |
| **APK Size** | `7,247,656` bytes |
| **Installer / Install Time** | `com.google.android.apps.nbu.files` (`2026-12-13 18:57:38`) |
| **Signing Scheme** | APK Signature Scheme v2 (`signatures:[e738f1ce]`) |
| **Signing Certificate Subject** | `CN=Android Debug, O=Android, C=US` (**Debug Keystore**, NOT Release Upload Keystore) |
| **Signing SHA-1** | `A3:17:F5:BE:EE:5D:C3:6A:05:D1:87:B1:70:F3:BC:33:F7:E7:33:82` *(ephemeral GitHub Ubuntu debug keystore)* |
| **Signing SHA-256** | `BB:CD:A2:AE:F7:34:61:CB:90:7C:0A:D9:24:92:FA:30:BB:DC:BF:C5:B5:BE:88:E0:15:E2:31:79:0C:C3:CC:F1` |
| **Embedded Web Fixes (`afeb5ad`)** | `Native Google Sign-In Guard: True`, `logout signOut fix: True` |
| **Firebase `resources.arsc` Check** | `WILL_BE_OVERRIDDEN: True`, `gcm_defaultSenderId: False`, `google_app_id: False`, `googleWebClientId (1063058977311): False` |

### Key Conclusion from Run #77 Inspection
Run `#77` (`afeb5ad`) contains all UI/Android 16/Google-guard fixes, **but was built as a Debug APK without `google-services.json`** because GitHub Secret `GOOGLE_SERVICES_JSON` is not set yet (verified live on GitHub Secrets: only `ANDROID_KEY*` secrets exist) and `D:\Users\Nishanth\Downloads\google-services.json` is still the `26-11-2026` (`1,346`-byte) file. Note also that ephemeral CI debug keystores change SHA-1 per runner, so real Firebase Google Sign-In should be tested on a **`buildRelease=true` Release APK** signed with `ANDROID_KEYSTORE_BASE64` (`SHA-1: 73:F6:1D:56:...`).

---

## 2. Live Motorola Verification on Run #77 (`ZD222M4BQ7`)

- **Cold Launch & Logcat (`am start -W`):** `LaunchState: COLD`, `TotalTime: 916ms`; Logcat shows `FirebaseApp initialization unsuccessful -> FirebaseAuthenticationPlugin failed to load (PluginLoadException)` (expected while `google-services.json` is missing), zero UI/App crashes.
- **Memory (`dumpsys meminfo`):** `TOTAL PSS: 98,433 KB`, `TOTAL RSS: 230,580 KB`, `Java Heap: 4,292 KB`, `Native Heap: 11,064 KB`.
- **Verified Live Screenshots on Run #77 (`ZD222M4BQ7`):**
  - `moto_run77_home.png`: **BUG-01 FIXED** — Dark Android 16 status-bar icons (`7:16`, `5G`, `81%`) render crisply on light header.
  - `moto_run77_drills.png`: **BUG-02 / BUG-03 / BUG-04 FIXED** — `🗺️ Key Map` fits completely (`bounds=[900,160][1150,250]`), `.practice-split-container` scrolls cleanly above `Gboard` when typing, and both `📱 SOFT KB` and `⌨️ TOUCH` render side-by-side without clipping.
  - `moto_run77_google_guard.png`: **AUTH-01 FIXED** — Tapping `Continue with Google` stays inside `MainActivity` and shows explicit message (`Native Google Sign-In is unavailable in this build. Install the Firebase-configured Android release build (with google-services.json) or sign in with email and password.`) instead of launching Chrome `firebaseapp.com`.

---

## 3. Defects Found & Remediation Table

| ID | Original Issue | Root Cause | Files Changed | Fix & Retest Status |
| :--- | :--- | :--- | :--- | :--- |
| **BUG-01** | White status-bar icons on white header (Android 16) | Missing light bar appearance flags | `MainActivity.java` | **PASS** — Verified live in `moto_run77_home.png` |
| **BUG-02** | `🗺️ Key Map` clipped to `🗺️ Key M` | `#btnPracKeyMap` had `32px` `.tool-btn` clamp | `www/index.html` | **PASS** — Verified live in `moto_run77_drills.png` |
| **BUG-03** | `#practiceInput` pushed behind Gboard | Selector card filled viewport on focus | `www/index.html` | **PASS** — Verified live in `moto_run77_drills.png` |
| **BUG-04** | `⌨️ Touch` badge clipped in drill header | `.panelhead` lacked `flex-wrap: wrap` | `www/index.html` | **PASS** — Verified live in `moto_run77_drills.png` |
| **BUG-05** | `PASSAGEDUAL` / `RESPONSEFIRST` collision | `.panelhead` missing `gap` & right align | `www/index.html` | **PASS** — Verified in `412x915` E2E (`gapPx: 8`) |
| **AUTH-01** | `Continue with Google` opened Chrome `missing initial state` | Missing `google-services.json` -> fell back to `signInWithPopup` on native Android | `www/js/firebase_service.js`, `www/js/student_portal.js` | **PASS** — Verified live in `moto_run77_google_guard.png`; full Google login still **BLOCKED** on Firebase JSON |
| **AUTH-02** | Logout left native Google session cached; expired `401` tokens persisted | Missing `FirebaseService.signOut()` in `logout()` & `401` cleanup in `syncDashboard()` | `www/js/student_portal.js` | **PASS** in `e2e_deep_qa.js` (`20/20`) + `18/18` regression |
| **SEC-01** | `npm audit --omit=dev` `websocket-driver` (`high`) | Older lockfile transitive version | `package-lock.json` | **PASS** (`6 -> 5` high; remaining 5 trace to client `@grpc/grpc-js@1.9.16`, while Render backend `firebase-admin@14.5.1` uses `@grpc/grpc-js@1.14.7`) |

---

## 4. Final Audit Status Check

- **Downloaded APK inspection (Run `#77` Debug APK):** **PASS** (accurately confirmed Debug build without `google-services.json`)
- **Firebase configuration (`GOOGLE_SERVICES_JSON` & `Downloads` JSON):** **FAIL / BLOCKED**
- **APK signing (Release Upload Certificate):** **FAIL / BLOCKED** (installed APK is `CN=Android Debug`, not Release Upload)
- **Real Google Sign-In:** **FAIL / BLOCKED** (requires `GOOGLE_SERVICES_JSON` + `buildRelease=true` Release APK)
- **Backend token validation:** **PASS** (automated security & Firebase integration tests) / **BLOCKED** (live device token after Google Sign-In)
- **Motorola device testing (UI, Drills, Typing, Games, History, Status Bar, Guard):** **PASS** *(Google Sign-In & Release AAB/APK pending)*
