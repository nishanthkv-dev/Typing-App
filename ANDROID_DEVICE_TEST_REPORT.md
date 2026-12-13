# Android Device Inspection & Test Report — Typing Thalaiva

**Date:** 2026-12-13 / 2026-12-14  
**Package ID:** `in.srikalaimagal.typingthalaiva` (`versionName: 1.0.0`, `versionCode: 1`, `minSdk: 24`, `compileSdk: 36`, `targetSdk: 36`)  
**Verified Release Commit & CI Run:** `67f67b5` (`67f67b5687dad4de48d666bafeeb64200680752d`) · GitHub Actions **Run `#83`** (`49146226699`, `workflow_dispatch` `buildRelease=true` — **Success**)  
**Primary Live Android 16 Environment:** Android 16 / SDK 36 Google Play Store AVD `medium_phone` (`emulator-5554`, `1080x2400`, `420dpi`, `x86_64`, `-gpu host`, Google Play `PrebuiltGmsCore` + `Phonesky`) driven interactively via Android CLI (`1.1.17205650`) + `adb`  
**Secondary Physical Device Baseline:** Motorola Edge 50 Pro (`ZD222M4BQ7`, Android 16 / SDK 36, `1220x2712`, `arm64-v8a`) *(disconnected during Run `#81`/`#83` checks)*

---

## 1. Live Android Testing Environment Evaluation (7 Options Compared)

| Option | Interactive UI / Keyboard | WebView DOM (`android layout --full`) | Play Services / GMS | Availability & Final Decision |
| --- | --- | --- | --- | --- |
| **1. Android CLI + Google Play Android 16 AVD (`medium_phone`)** | Yes | Yes (full accessibility tree inside Chromium WebView) | Yes (`PrebuiltGmsCore`, `Phonesky`) | **CHOSEN PRIMARY** — Installed Google Android CLI `1.1.17205650` + SDK 36 + Play Store AVD (`emulator-5554`); reliable, repeatable, always online |
| **2. Android Emulator + raw `uiautomator dump`** | Partial | Poor (WebView child nodes omitted/conflicting `UiAutomationManager`) | Yes | **REJECTED** — `android layout --full --flat --no-idle` supersedes `uiautomator dump` |
| **3. Appium** | Yes | Yes | Depends on target | **NOT INSTALLED** — Unnecessary overhead when native `android layout` + `adb` works directly |
| **4. Maestro** | Yes | Partial on WebView | Depends on target | **NOT INSTALLED** |
| **5. Physical Motorola Edge 50 Pro (`ZD222M4BQ7`)** | Yes | Yes | Yes (signed-in personal Google account) | **BACKUP / PENDING RECONNECT** — Tested live on Run `#77`; physically unplugged during Run `#81`/`#83` verification |
| **6. Antigravity Browser Subagent** | Web only | Web DOM | No native Android / Capacitor runtime | **COMPANION** — Used for GitHub Actions triggers & artifact downloads |
| **7. Playwright Mobile Emulation (`412x915`)** | Web + mocked bridges | Full DOM | Mocked Capacitor bridge | **REGRESSION BACKUP** — Retained for fast 18-suite & 21-check CI regression |

---

## 2. Verified Signed Release Artifacts — GitHub Actions Run `#83` (`67f67b5`)

- **Workflow URL:** `https://github.com/nishanthkv-dev/Typing-App/actions/runs/49146226699` (`Assemble & Publish Mobile APK`: **2m 56s**, `Playwright Layout & Master Prompt Gate`: **51s**)
- **Firebase Gradle Step:** `:app:processReleaseGoogleServices` **PASS** (real `google-services.json` via `GOOGLE_SERVICES_JSON` GitHub Secret)
- **`TypingThalaiva-Signed-Release-APK` (`app-release.apk`):**
  - Size: `3,954,310` bytes
  - File `SHA-256`: `23880482AD75C7117BFC135E86E7F953ED1E8B088A2DFBBEFA11A7F9B26E037B`
  - `aapt2 dump badging`: `package='in.srikalaimagal.typingthalaiva' versionCode='1' versionName='1.0.0' compileSdkVersion='36' targetSdkVersion='36' minSdkVersion:'24'`
  - `aapt2 dump strings`: Real Firebase `google_app_id` (`1:1063058977311:android:6f2660b27b0422bacc5b2a`), `WILL_BE_OVERRIDDEN`: **absent (`False`)**
  - `apksigner verify --verbose --print-certs`: `Verifies` (`APK Signature Scheme v2: true`), `CN=Typing Thalaiva, OU=K V N Techno Labs, O=Sri Kalaimagal Technical Institute, L=Gummidipoondi, ST=Tamil Nadu, C=IN`
    - Upload `SHA-1`: `73:f6:1d:56:11:19:4d:76:e9:8d:34:a0:89:9d:70:1a:bf:cc:8e:33`
    - Upload `SHA-256`: `72:22:4b:bc:0f:9c:22:2d:5c:84:51:58:eb:29:92:31:a2:bf:39:e8:f7:4d:af:b2:f7:d5:42:8f:af:6b:e7:ed`
- **`TypingThalaiva-Signed-Release-AAB` (`app-release.aab`):**
  - Size: `4,958,927` bytes
  - File `SHA-256`: `3E053DEC4815AFFE66A53FF1F39F13DAD45DF7EBC86FAB2B81DFC848D708B789`
  - `jarsigner -verify`: **`jar verified.`**

*(Historical baseline on Motorola `ZD222M4BQ7` remains Run `#77` `afeb5ad`, `7,247,656`-byte debug APK before `GOOGLE_SERVICES_JSON`, `BUG-G4`, and `BUG-A16-1` fixes.)*

---

## 3. Defects Found Live & Remediated (`afeb5ad` -> `67f67b5`)

| ID | Original Issue | Root Cause | Files Changed | Fix & Retest Verification |
| :--- | :--- | :--- | :--- | :--- |
| **BUG-01..05** | Status-bar icon contrast, `Key Map` clipping, Gboard overlap in Drills, badge wrap, `PASSAGEDUAL` collision | Earlier Android 16 theme + CSS layout bugs (`afeb5ad`) | `MainActivity.java`, `www/index.html` | **PASS** — Preserved and re-verified (`21/21` E2E + Run `#83` emulator) |
| **BUG-G4** | Rejected backend `/api/auth/firebase` (e.g. admin 403 or revoked token) after native Google Sign-In left Firebase / Play Services cached or popped misleading toast | `StudentPortal.handleGoogleAuth()` only signed out partially without silent native rollback | `www/js/firebase_service.js`, `www/js/student_portal.js` | **PASS** — Added `signOut({ silent: true })` rollback; verified in `e2e_deep_qa.js` (`Fix G-4`) + `18/18` suites (`29ef774`) |
| **BUG-A16-1** | **Discovered live on Android 16 (`emulator-5554` Run `#81`):** Game `#gameTopBar` overlapped Wi-Fi/Battery icons, `< Exit` overlapped status clock, scrolled Results bled under status bar, and gesture pill cut across bottom nav labels | Android 16 (`targetSdk 36`) enforces edge-to-edge layout while Android WebView resolves `env(safe-area-inset-*)` to `0px`; `MainActivity` did not apply `WindowInsetsCompat` padding | `android/app/src/main/java/in/srikalaimagal/typingthalaiva/MainActivity.java` | **PASS (`67f67b5` Run `#83`)** — `ViewCompat.setOnApplyWindowInsetsListener` pads `android.R.id.content` (`[0,63][1080,2337]` measured on Run `#83`; IME resize `[0,63][1080,1517]` measured on identical-source local debug build & visually confirmed on Run `#83`) over `#F8FAFC`. Zero overlap verified on `Home`, `Dark Mode`, `Falling Words` (`t=84>=63`), `Sprint Line` (`t=99>=63`), `Results`, and `History` (`b=2325<=2337`) |

*(Non-blocking observation: `.streak-flame` infinite CSS `flamePulse` animation continuously redraws WebView frames when visible; dynamically shown `#stuAuthAlert` may also lag Chromium Android Accessibility cache updates briefly even though rendered visually on screen.)*

---

## 4. Interactive Android 16 Verification Matrix (Run `#83` `67f67b5` + Run `#81` `29ef774`)

| Flow / Screen Tested | Build Verified On | Status | Observed Evidence |
| :--- | :--- | :---: | :--- |
| **Cold Boot & Zero App Crashes** | **Run `#83`** (`67f67b5`) | **PASS** | `emu_rel83_home.png` (`820,031` B); Logcat zero `FATAL EXCEPTION` in `in.srikalaimagal.typingthalaiva` *(Note: Android emulator cold boot transiently showed a system `System UI isn't responding` dialog prior to user dismissal)* |
| **Android 16 Insets (Status Bar / Gesture Pill / IME Resize)** | **Run `#83`** (`67f67b5`) & local debug build | **PASS** | `WebView [0,63][1080,2337]` (`topClear=true`, `bottomClear=true`), `Notification` bell `t=105`, `Game Close ✕` `t=84`, `Test < Exit` `t=99`, `BottomNav` `b=2325`; IME open `b=1517` (local debug measurement) + visual confirmation in `emu_rel83_game.png` / `emu_rel83_test.png` |
| **Native Google Sign-In GMS Handoff (No Chrome Popup)** | **Run `#83`** (`67f67b5`) | **PASS** | Tapping `btnStuGoogleAuth` launches `com.google.android.gms/.signin.activity.SignInActivity` (`emu_rel83_google_picker.png`), Back returns cleanly to modal |
| **Real Signed-In Student Google Login & Backend Token Exchange** | `emulator-5554` / `ZD222M4BQ7` | **BLOCKED / NOT TESTED** | `emulator-5554` has no Google account signed in and `ZD222M4BQ7` was physically unplugged (`adb devices -l` empty for physical phone) |
| **Live Render HTTPS Backend `/api/auth/login` 401 Validation** | **Run `#83`** (`67f67b5`) | **PASS** | `/api/health` returned `200 {"ok":true,"dbDriver":"firestore","firebaseConfigured":true}`; `qanocheck@example.com` displayed `"Invalid email or password."` (`rel_401_chk.png`, `emu_rel83_auth_401.png`) |
| **Theme Switching (Dark Mode / Light Mode)** | **Run `#83`** (`67f67b5`) | **PASS** | `emu_rel83_dark.png` (`510,900` B) — readable status bar contrast `#F8FAFC` top/bottom strips preserved |
| **Privacy Policy & Data Safety Modal** | **Run `#83`** (`67f67b5`) | **PASS** | `emu_rel83_privacy.png` (`430,073` B) — Guest Mode, Google Sign-In, Single-Device Policy, Billing disclosure visible |
| **Notification Center Modal** | **Run `#83`** (`67f67b5`) | **PASS** | `emu_rel83_notif.png` (`326,106` B) — Practice/Results/Announcements tabs & actions render cleanly |
| **Falling Words Game & Soft Keyboard Above IME** | **Run `#83`** (`67f67b5`) | **PASS** | `emu_rel83_game.png` (`176,716` B); `Missed / Speed 1 / Submit` sits cleanly above IME |
| **English `Sprint Line` -> Results Scorecard -> PDF Share Sheet** | **Run `#83`** (`67f67b5`) | **PASS** | `emu_rel83_test.png`, `emu_rel83_results.png`, `emu_rel83_pdf_share.png` -> native `com.android.intentresolver/.ChooserActivityLauncher` sharing `Student_Typing_Result.pdf` |
| **History & Cold-Restart Persistence (`am force-stop -> am start`)** | **Run `#83`** (`67f67b5`) | **PASS** | `emu_rel83_persisted.png` (`378,002` B) — `"1 test"`, `32 WPM`, `100% Acc`, `PASS`, streak `🔥 1 d` persisted cleanly after cold force-stop |
| **English QWERTY Dual Split, Tamil99, Tamil Typewriter, COA 50M, Skill Drills + Key Map, All 3 Games (`bubble`, `falling`, `word_typing`), Analytics, Academy** | **Run `#81`** (`29ef774`) + **Web E2E `67f67b5`** | **PASS** | Verified interactively on `emulator-5554` Run `#81` (`www/` identical to `67f67b5`) + verified in `e2e_deep_qa.js` (`21/21`) and `18/18` regression suites after final `67f67b5` edit |
| **Real PhonePe Checkout / Paid Course Purchase** | Live backend | **BLOCKED (Prohibited)** | Intentionally NOT executed (no real financial transactions / no unapproved Render deploy) |
| **Physical Motorola (`ZD222M4BQ7`) Install of Run `#83`** | `ZD222M4BQ7` | **NOT TESTED** | Pending physical USB reconnection (`uninstall` old Run `#77` debug key first, then `adb install -r` Run `#83` release APK) |
