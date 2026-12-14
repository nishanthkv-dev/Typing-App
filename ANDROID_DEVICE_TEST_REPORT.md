# Android Device Inspection & Test Report — Typing Thalaiva

**Date:** 2026-12-13 / 2026-12-14  
**Package ID:** `in.srikalaimagal.typingthalaiva` (`versionName: 1.0.0`, `versionCode: 1`, `minSdk: 24`, `compileSdk: 36`, `targetSdk: 36`)  
**Latest Verified Release Commit & CI Run:** `eb9c73e` (`eb9c73e120d9bb8b01001dbeec8598af5d1ea124`) · GitHub Actions **Run `#87`** (`49183369065`, `workflow_dispatch` `buildRelease=true` — **Success**, `2m 45s`) *(builds on full interactive Run `#83` / `67f67b5` verification)*  
**Primary Live Android 16 Environment:** Android 16 / SDK 36 Google Play Store AVD `medium_phone` (`emulator-5554`, `1080x2400`, `420dpi`, `x86_64`, `-gpu host`, Google Play `PrebuiltGmsCore` + `Phonesky`) driven interactively via Google Android CLI (`1.1.17205650`) + `adb`  
**Secondary Physical Device Baseline:** Motorola Edge 50 Pro (`ZD222M4BQ7`, Android 16 / SDK 36, `1220x2712`, `arm64-v8a`) *(physically disconnected during Run `#81`/`#83` checks)*

---

## 1. Live Android Testing Environment Evaluation (7 Options Compared)

| Option | Interactive UI / Keyboard | WebView DOM (`android layout --full`) | Play Services / GMS | Availability & Selected Decision |
| --- | --- | --- | --- | --- |
| **1. Android CLI + Google Play Android 16 AVD (`medium_phone`)** | Yes | Yes (full Chromium WebView node tree) | Yes (`PrebuiltGmsCore`, `Phonesky`) | **CHOSEN PRIMARY** — Installed Google Android CLI `1.1.17205650` + SDK 36 + Play Store AVD (`emulator-5554`); repeatable, zero-disconnect, full APK install & Logcat control |
| **2. Android Emulator + raw `uiautomator dump`** | Partial | Poor (omits WebView children & conflicts with `UiAutomationManager`) | Yes | **REJECTED** — Replaced by `android layout --full --flat --no-idle` |
| **3. Appium** | Yes | Yes | Depends on target | **NOT INSTALLED** |
| **4. Maestro** | Yes | Partial on WebView | Depends on target | **NOT INSTALLED** |
| **5. Physical Motorola Edge 50 Pro (`ZD222M4BQ7`)** | Yes | Yes | Yes (signed-in Google account) | **BACKUP / PENDING RECONNECT** — Baseline inspected on Run `#77`; unplugged during Run `#81`/`#83` |
| **6. Antigravity Browser Subagent** | Web only | Web DOM | No Android / Capacitor runtime | **COMPANION** — Used for GitHub Actions CI triggers & artifact downloads |
| **7. Playwright Mobile Emulation (`412x915`)** | Web + mocked bridges | Full DOM | Mocked Capacitor bridge | **REGRESSION BACKUP** — Retained for fast 18-suite & 21-check CI regression |

---

## 2. How the Agent Connects To & Controls the Live Android App

1. **Emulator & ADB Connection:** `emulator.exe -avd medium_phone -gpu host -no-boot-anim -no-snapshot-load -no-snapshot-save` binds `emulator-5554` (`platform-tools` `adb.exe`). Screen stays awake during automated journeys via `adb shell svc power stayon true`.
2. **UI Tree Inspection Inside WebView:** `android.exe layout --device emulator-5554 --full --flat --no-idle` dumps live bounds, `resource-id`, `text`, focus state, and system windows (`com.android.systemui`, `com.google.android.inputmethod.latin` IME, `com.google.android.gms`, and `in.srikalaimagal.typingthalaiva`).
3. **Interactive Control & Lifecycle:** `emu_helper.js` computes element center coordinates from live bounds and issues `adb shell input tap`, `input text`, `input swipe`, `input keyevent`, and `am force-stop` / `am start -W -n in.srikalaimagal.typingthalaiva/.MainActivity`.
4. **Evidence Capture:** Screen frames are captured directly via `adb shell screencap -p` (`>= 114 KB` verified non-blank PNGs) and filtered runtime diagnostics via `adb shell logcat -d`.

---

## 2B. Verified Play-Compliant Release Build & Live Verification — GitHub Actions Run `#87` (`eb9c73e`)

- **Workflow Run:** `#87` (`49183369065`, `Success`, `2m 45s`) — https://github.com/nishanthkv-dev/Typing-App/actions/runs/49183369065
- **Signed Release AAB:** `app-release.aab` (`4,959,106` B) · `SHA-256: 5D8A76F7163D30DAA47A9011FC5233383A8061288CFFC3D1D223CE9B035556BE` · `jarsigner -verify: jar verified.` · zero `.so` native libraries
- **Signed Release APK:** `app-release.apk` (`3,954,438` B) · `SHA-256: 98D8770C5D4543153E952CA2DB16ADE5CDA4BE62823E64F1C7780573928FC859` · `apksigner` v2 upload cert (`SHA-1: 73f61d5611194d76e98d34a0899d701abfcc8e33`, `SHA-256: 72224bbc0f9c222d5c845158eb299231a2bf39e8f74dafb2f7d5428faf6be7ed`)
- **`aapt2` Manifest & Resources:** `in.srikalaimagal.typingthalaiva`, `versionCode=1`, `versionName=1.0.0`, `compileSdk 36`, `targetSdk 36`, `minSdk 24`, **`SCHEDULE_EXACT_ALARM` ABSENT**, Firebase `google_app_id=1:1063058977311:android:6f2660b27b0422bacc5b2a` (zero `WILL_BE_OVERRIDDEN`).
- **Live Emulator (`emulator-5554`, Android 16 / SDK 36, installed SHA-256 verified matching `98D877...FC859`) — `6/6 PASSED`:**
  1. Clean Boot & Home Launch (`emu_r87_home.png`, edge-to-edge WindowInsets intact) — **PASS**
  2. Notification Center -> `Send Test Notification` (`emu_r87_notif_test.png`, Android notification bell posted, zero `SCHEDULE_EXACT_ALARM` / zero crashes) — **PASS**
  3. Privacy Policy & Data Safety Modal Section 5 (`emu_r87_privacy_policy.png`, in-app & `/delete-account` URL disclosure) — **PASS**
  4. Live Student Register -> Firebase + Render (`emu_r87_registered.png`, `VERIFIED STUDENT` badge) — **PASS**
  5. Profile -> `Delete Account` (`StudentPortal.deleteAccount()`, reverted to `GUEST MODE` in `emu_r87_deleted_guest.png`, post-delete `POST /api/auth/login` returned `401`) — **PASS**
  6. Logcat Check (`run87_logcat.txt`: `FirebaseApp` init ok, `0` `FATAL EXCEPTION` / `SecurityException`) — **PASS**
- **Physical Device (`ZD222M4BQ7`):** **NOT TESTED** on `eb9c73e` (`adb devices -l` empty for physical phone; real Google account picker flow remains unverified on hardware).

## 3. Verified Signed Release Artifacts — GitHub Actions Run `#83` (`67f67b5`) *(Historical Baseline)*

- **Workflow URL:** `https://github.com/nishanthkv-dev/Typing-App/actions/runs/49146226699` (`Assemble & Publish Mobile APK`: **2m 56s**, `Playwright Layout & Master Prompt Gate`: **51s**)
- **Firebase Gradle Step:** `:app:processReleaseGoogleServices` **PASS** (`GOOGLE_SERVICES_JSON` GitHub Secret)
- **`TypingThalaiva-Signed-Release-APK` (`app-release.apk`):** `3,954,310` bytes · `SHA-256: 23880482AD75C7117BFC135E86E7F953ED1E8B088A2DFBBEFA11A7F9B26E037B`
  - `aapt2 dump badging`: `package='in.srikalaimagal.typingthalaiva' versionCode='1' versionName='1.0.0' compileSdkVersion='36' targetSdkVersion='36' minSdkVersion:'24'`
  - `aapt2 dump strings`: Real Firebase `google_app_id` (`1:1063058977311:android:6f2660b27b0422bacc5b2a`), `WILL_BE_OVERRIDDEN`: **absent (`False`)**
  - `apksigner verify --verbose --print-certs`: `Verifies` (`APK Signature Scheme v2: true`), `CN=Typing Thalaiva, OU=K V N Techno Labs, O=Sri Kalaimagal Technical Institute, L=Gummidipoondi, ST=Tamil Nadu, C=IN` · Upload `SHA-1: 73:f6:1d:56:11:19:4d:76:e9:8d:34:a0:89:9d:70:1a:bf:cc:8e:33`, `SHA-256: 72:22:4b:bc:0f:9c:22:2d:5c:84:51:58:eb:29:92:31:a2:bf:39:e8:f7:4d:af:b2:f7:d5:42:8f:af:6b:e7:ed`
- **`TypingThalaiva-Signed-Release-AAB` (`app-release.aab`):** `4,958,927` bytes · `SHA-256: 3E053DEC4815AFFE66A53FF1F39F13DAD45DF7EBC86FAB2B81DFC848D708B789` · `jarsigner -verify`: **`jar verified.`**

---

## 4. Defects Found Live & Remediated (`afeb5ad` -> `67f67b5`)

| ID | Original Issue | Root Cause | Files Changed | Fix & Retest Verification |
| :--- | :--- | :--- | :--- | :--- |
| **BUG-01..05** | Status-bar icon contrast, `Key Map` clipping, Gboard overlap in Drills, badge wrap, `PASSAGEDUAL` collision | Earlier Android 16 theme + CSS layout bugs (`afeb5ad`) | `MainActivity.java`, `www/index.html` | **PASS** — Re-verified on Run `#83` (`emu_r83_keymap.png`, `emu_r83_english.png`, `21/21` E2E) |
| **BUG-G4** | Rejected backend `/api/auth/firebase` after native Google Sign-In left Play Services cached or popped misleading toast | Partial rollback without silent native sign-out | `www/js/firebase_service.js`, `www/js/student_portal.js` | **PASS** — `signOut({ silent: true })` rollback; `21/21` E2E (`Fix G-4`) + `18/18` suites (`29ef774`) |
| **BUG-A16-1** | **Discovered live on Android 16 (`emulator-5554` Run `#81`):** Game `#gameTopBar` overlapped Wi-Fi/Battery, `< Exit` overlapped clock, scrolled Results bled under status bar, gesture pill cut bottom nav | Android 16 (`targetSdk 36`) enforces edge-to-edge layout while Android WebView resolves `env(safe-area-inset-*)` to `0px`; `MainActivity` did not apply `WindowInsetsCompat` padding | `android/app/src/main/java/in/srikalaimagal/typingthalaiva/MainActivity.java` | **PASS (`67f67b5` Run `#83`)** — `ViewCompat.setOnApplyWindowInsetsListener` pads `android.R.id.content` (`[0,63][1080,2337]` normal; IME resize `[0,63][1080,1517]` on local debug & visual IME fit confirmed on Run `#83`) over `#F8FAFC` |

*(Non-blocking observations: `.streak-flame` infinite CSS `flamePulse` redraws WebView frames when Studio hero is visible; dynamically revealed `#stuAuthAlert` renders visually before Chromium updates the Android Accessibility cache; slow emulator cold boots occasionally display a system `System UI isn't responding` dialog outside the app process; the earlier `Run #83` `handleDeleteAccountConfirmation()` gap — calling `FirebaseService.deleteAccount()` without Render `DELETE /api/student/account` — was resolved in `eb9c73e` via `StudentPortal.deleteAccount()` and verified in Run `#87` with post-delete `POST /api/auth/login` returning `401`.)*

---

## 5. Complete Interactive Run `#83` (`67f67b5`) Verification Matrix, Screenshots & Logcat

| Feature / Module Tested LIVE on Run `#83` | Status | Observed Evidence (Screenshots, Metrics & System State) |
| :--- | :---: | :--- |
| **Cold / Warm Launch & Zero App Fatals** | **PASS** | `emu_rel83_home.png` (`820,031` B); `I/ActivityTaskManager: Displayed in.srikalaimagal.typingthalaiva/.MainActivity for user 0: +779ms`; zero `FATAL EXCEPTION` in `in.srikalaimagal.typingthalaiva` |
| **Android 16 Insets (Status Bar / Gesture Pill / IME)** | **PASS** | `WebView [0,63][1080,2337]`, `btnNotifCenter t=105`, Game `✕ t=84`, Test `< Exit t=99`, Bottom Nav `b=2325`; IME open `WebView b=1517` (local debug) + visual fit (`emu_r83_english.png`, `emu_rel83_game.png`) |
| **English Dual Split + Scorecard** | **PASS** | `emu_r83_english.png` (`328,855` B), `emu_r83_english_res.png` (`388,782` B) — `badge=ENGLISH, Gross=49, Acc=100%` |
| **Tamil99 Typing Dual Split + Scorecard** | **PASS** | `emu_r83_tamil99.png` (`325,695` B), `emu_r83_tamil99_res.png` (`399,524` B) — `badge=TAMIL99, Gross=17` (live Tamil transliteration `அஇஉ ஃ ஆஈஊஐ`) |
| **Tamil Typewriter Layout + Scorecard** | **PASS** | `emu_r83_typewriter.png` (`322,616` B), `emu_r83_typewriter_res.png` (`402,887` B) — `badge=TYPEWRITER, Gross=20` |
| **COA 50-Mark Exam Flow** | **PASS** | `emu_r83_coa.png` (`323,548` B), `emu_r83_coa_res.png` (`392,370` B) — `has50Marks=true, Gross=32` |
| **Sprint Line -> Scorecard -> Native Android PDF Share** | **PASS** | `emu_rel83_test.png`, `emu_rel83_results.png`, `emu_rel83_pdf_share.png` (`253,420` B) — opens `com.android.intentresolver/.ChooserActivityLauncher` with `Student_Typing_Result.pdf` |
| **Skill Drills Studio + Key Map Modal + Live Input** | **PASS** | `emu_r83_drills.png` (`455,186` B), `emu_r83_keymap.png` (`280,509` B), `emu_r83_drills_typed.png` (`456,125` B) — `kmVisible=true, correct=5` |
| **All 3 Games (`Bubble`, `Falling Words`, `Word Typing`)** | **PASS** | `emu_r83_g_bubble.png` (`326,890` B), `emu_r83_g_falling.png` (`124,008` B), `emu_r83_g_word.png` (`114,184` B) + `*_over.png` (`gameOverModal` -> `btnGameResultBack`) |
| **Analytics, Academy Hub, Notification Center, Dark Mode, Privacy Modal** | **PASS** | `emu_r83_analytics.png` (`357,545` B), `emu_r83_academy.png` (`662,330` B), `emu_rel83_notif.png` (`326,106` B), `emu_rel83_dark.png` (`510,900` B), `emu_rel83_privacy.png` (`430,073` B) |
| **History & Cold-Restart Results Persistence** | **PASS** | `emu_rel83_persisted.png` (`378,002` B) — `"1 test"`, `32 WPM`, `100% Acc`, `PASS`, streak `🔥 1 d` retained across `am force-stop` |
| **Student Register -> Firebase Auth + Render `/api/auth/firebase` -> Cold-Restart Session -> Logout -> Re-Login -> Delete** | **PASS** | `emu_r83_register_result.png` (`509,186` B), `emu_r83_signed_in_persisted.png` (`493,263` B, `VERIFIED STUDENT`), `emu_r83_logged_out.png` (`526,729` B, `GUEST MODE`), `emu_r83_relogged_in.png` (`492,833` B); Logcat `D/FirebaseAuth: Notifying id token listeners about a sign-out event.` *(Disposable test account `qa_r83_1797188724263@example.com` had Firebase Auth deleted via `Delete Account` UI; no course enrollment created)* |
| **Live Render HTTPS `/api/auth/login` 401 Validation** | **PASS** | `/api/health` returned `200 {"ok":true,"dbDriver":"firestore","firebaseConfigured":true}`; `qanocheck@example.com` displayed `"Invalid email or password."` (`rel_401_chk.png`, `emu_rel83_auth_401.png`) |
| **Native Google Sign-In GMS Activity Launch** | **PASS** | `btnStuGoogleAuth` launches `com.google.android.gms/.signin.activity.SignInActivity` (`emu_rel83_google_picker.png`), Back returns cleanly |
| **End-to-End Signed-In Google Account Selection & Token Exchange** | **BLOCKED / NOT TESTED** | `emulator-5554` has no Google account signed in and `ZD222M4BQ7` is physically disconnected |
| **Real PhonePe Checkout / Physical `ZD222M4BQ7` Run `#83` Install** | **BLOCKED / NOT TESTED** | Real PhonePe payments prohibited; `ZD222M4BQ7` requires USB reconnect + uninstall old Run `#77` debug build first |

### Key Run `#83` Logcat Evidence (`run83_verified_logcat.txt` & `test_emu_run83_complete.js`)
```text
I/ActivityTaskManager(  711): Displayed in.srikalaimagal.typingthalaiva/.MainActivity for user 0: +779ms
I/GoogleInputMethodService( 2215): GoogleInputMethodService.onStartInput():1293 onStartInput(EditorInfo{packageName=in.srikalaimagal.typingthalaiva...})
D/ProfileInstaller( 9375): Installing profile for in.srikalaimagal.typingthalaiva
D/FirebaseAuth( 9375): Notifying id token listeners about a sign-out event.
D/FirebaseAuth( 9375): Notifying auth state listeners about a sign-out event.
# Fatal AndroidRuntime exceptions for in.srikalaimagal.typingthalaiva: 0
```
