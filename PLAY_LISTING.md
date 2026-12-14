# Google Play Store Listing & Policy Preparation — Typing Thalaiva

**Generated:** 2026-12-14 | **Repository:** `nishanthkv-dev/Typing-App` | **Commit:** `eb9c73e` (CI Run `#87`)  
**Skills Used:** `play-listing`, `google-play-policy-review`

---

## 1. Publishable Android Product (`VERIFIED`)

| Field | Value | Evidence |
| :--- | :--- | :--- |
| **Framework** | Capacitor 6 (`@capacitor/android` `^6.0.0`) + Vanilla HTML/CSS/JS | `package.json`, `capacitor.config.json` |
| **Application ID** | `in.srikalaimagal.typingthalaiva` | `android/app/build.gradle` (`defaultConfig.applicationId`) |
| **Version** | `1.0.0` (`versionCode: 1`) | `android/app/build.gradle` (`appVersionName`, `appVersionCode`) |
| **SDK Levels** | `minSdkVersion = 24`, `compileSdkVersion = 36`, `targetSdkVersion = 36` | `android/variables.gradle` |
| **Release Optimization** | `minifyEnabled true`, `shrinkResources true` | `android/app/build.gradle` |
| **Backup & Security** | `android:allowBackup="false"`, `webContentsDebuggingEnabled: false`, `androidScheme: "https"` | `AndroidManifest.xml`, `capacitor.config.json` |

---

## 2. Store Listing Copy (Character-Counted)

- **App Name (15 / 30 chars):** `Typing Thalaiva` (`VERIFIED`: `capacitor.config.json`)
- **Category:** `Education` (`STRONGLY INFERRED`: typing tutor & COA exam practice)
- **App vs. Game Classification:** `App` (`VERIFIED`: primary purpose is typing education & exam prep; arcade drills are secondary)
- **Short Description (75 / 80 chars):**
  `Practice Tamil & English typing with Tamil99, Typewriter, OTG & COA drills.`
- **Full Description (741 / 4,000 chars, LF-normalized; matches `fastlane/metadata/android/en-US/full_description.txt`):**
  > Typing Thalaiva is an independent educational typing practice application developed by K V N Techno Labs for learners practicing Tamil and English typewriting and COA (Computer on Office Automation) skills.
  >
  > Features included in this release:
  > - English QWERTY, Tamil99, and Mechanical Typewriter layouts with WPM and accuracy calculation
  > - Direct lesson and row drills (Home, Top, Bottom, Mixed) and Word Practice
  > - Interactive Keyboard Key Maps with Portrait Zoom and Landscape layout fit
  > - USB-OTG physical keyboard support and Mobile Soft Keyboard toggle
  > - COA practice quizzes, arcade drills, and offline PDF scorecard generation
  >
  > Disclaimer: Typing Thalaiva is an independent practice tool and is not an official government application.

---

## 3. Permissions & SDK Inventory (`VERIFIED`)

| Permission / SDK | Evidence | Justification |
| :--- | :--- | :--- |
| `android.permission.INTERNET` | `AndroidManifest.xml` | Firebase Auth, Cloud Firestore sync, backend API calls |
| `android.permission.POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED` | `AndroidManifest.xml` | Optional local practice reminders (`@capacitor/local-notifications`; `SCHEDULE_EXACT_ALARM` removed & verified absent in Run `#87`) |
| `android.permission.VIBRATE` | `AndroidManifest.xml` | Haptic keystroke feedback (`@capacitor/haptics`) |
| `@capacitor-firebase/authentication` (`6.3.1`), `firebase` (`11.10.0`) | `package.json`, `www/js/firebase_service.js` | Google Sign-In & Firebase Auth |
| PhonePe Checkout (`StudentPortal`) | `www/js/student_portal.js`, `backend/server.js` | Course checkout & order status polling |

---

## 4. Policy Review & 4-Tier Classification (`google-play-policy-review`)

| Area | Classification | Findings & Action |
| :--- | :--- | :--- |
| **In-App PhonePe Checkout for Digital Courses (India)** | **Policy risk** | Digital courses unlocked inside a Play-distributed Android app fall under Google Play Payments Policy. Must either enroll in **User Choice Billing (India)** + add Google Play Billing Library alongside PhonePe, or restrict PhonePe checkout to external web only (`GOOGLE_PLAY_BILLING_COMPLIANCE.md`). |
| **Ads & Ad SDKs** | **Not applicable** | Zero AdMob / ad SDKs in `package.json` or `www/`. Declare **No ads** in Play Console. |
| **Privacy Policy & Account Deletion** | **Needs Render deploy + Play Console verification** | In-app Privacy Policy modal (Section 5) & `Delete Account` (`StudentPortal.deleteAccount()`) + public HTML routes `GET /privacy-policy` and `GET /delete-account` are implemented on commit `eb9c73e`. **Pending Render deploy approval** to go live on `https://typing-thalaiva-backend.onrender.com/privacy-policy` and `/delete-account`. |
| **Data Safety & Content Rating** | **Needs Play Console verification** | Declare Name, Email (Google Sign-In / Auth), Purchase metadata (PhonePe), and App Activity (enrollments/quizzes). |
| **Reviewer Demo Account** | **Needs Play Console verification** | Provide `[REVIEWER TEST ACCOUNT EMAIL]` and `[REVIEWER TEST ACCOUNT PASSWORD]` in Play Console → App access. |

---

## 5. Visual Assets & Fastlane Store Package (`fastlane/metadata/android/en-US/`)

- [x] App Icon (`512 × 512 px`, PNG — `fastlane/metadata/android/en-US/images/icon.png`, `64,427` B) *(Note: Android launcher mipmap `res/mipmap-*/ic_launcher.png` still uses Capacitor's default stock icon; update before public launch if custom launcher branding is desired)*
- [x] Feature Graphic (`1024 × 500 px`, PNG — `fastlane/metadata/android/en-US/images/featureGraphic.png`, `286,855` B)
- [x] Phone Screenshots (`8 × 9:16` PNGs at `1080 × 1920`: `images/phoneScreenshots/1_studio_home.png` .. `8_academy_hub.png`, captured from live Android 16 emulator runs)
- [ ] Hosted Privacy Policy URL (`https://typing-thalaiva-backend.onrender.com/privacy-policy` — implemented in `backend/server.js` on `eb9c73e`; live deploy to Render pending operator approval)

---

## 6. Publishing Readiness Summary (Per `play-listing` Rules)

- **Android Manifest & Build Spec:** Ready (`compileSdk 36`, `targetSdk 36`, `minSdk 24`, `SCHEDULE_EXACT_ALARM` removed & verified absent in Run `#87`)
- **Store Listing Metadata & Fastlane Visual Package:** Ready (`fastlane/metadata/android/en-US/`, non-government disclaimer included, no unsupported claims)
- **Firebase Release AAB:** Ready (GitHub Actions Run **#87**, commit `eb9c73e`, `app-release.aab` `4,959,106` B, `SHA256: 5D8A76F7163D30DAA47A9011FC5233383A8061288CFFC3D1D223CE9B035556BE`, upload cert & `google_app_id` verified)
- **Monetization / Billing Compliance:** Not ready (awaiting human decision: Web-only vs User Choice Billing)
- **Render Deploy & Play Console Upload:** Pending operator Render deploy approval (to serve `/privacy-policy` & `/delete-account`) and Play Console Internal Testing upload (`PLAY_STORE_INTERNAL_TESTING_GUIDE.md`)
