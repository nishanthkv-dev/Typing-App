# Play Store Internal & Closed Testing Guide — Typing Thalaiva

**App Name:** Typing Thalaiva  
**Package ID:** `in.srikalaimagal.typingthalaiva`  
**Target SDK:** `36` | **Min SDK:** `24` | **Version:** `1.0.0` (`versionCode: 1`)

---

## 1. Truthful Store Listing Content

- **App Name (<=30 chars):** `Typing Thalaiva`
- **Category:** Education
- **Short Description (<=80 chars):**
  `Practice Tamil & English typing with Tamil99, Typewriter, OTG & COA drills.`
- **Full Description (Truthful, Non-Government Disclaimer Included):**
  > **Typing Thalaiva** is an independent educational typing practice application developed by K V N Techno Labs for Sri Kalaimagal Technical Institute students and learners preparing for Tamil & English typewriting skill tests and COA (Computer on Office Automation) practice.
  >
  > **Disclaimer:** Typing Thalaiva is an independent practice tool and is **not** an official application of DoTE or any government body.
  >
  > **Features Included in This Release:**
  > - **Tamil & English Typing Practice:** Supports Tamil99, Mechanical Typewriter, and English QWERTY layouts with speed (WPM) and accuracy calculation.
  > - **Interactive Keyboard Key Maps:** Visual Tamil99, Typewriter, and QWERTY references with Portrait Zoom (`+ / − / 100%`) and Landscape fit.
  > - **USB-OTG & Mobile Soft Keyboard:** Practice with a physical USB keyboard via OTG or toggle the mobile soft keyboard anytime.
  > - **COA Practice & Quizzes:** Model questions and score tracking.
  > - **Student Progress & Offline PDF Reports:** Local practice history and downloadable PDF scorecards.

---

## 2. Data Safety, Ads, Permissions & App Access (Grounded in Actual SDKs)

- **SDKs Inspected:** `@capacitor-firebase/authentication` (`6.3.1`), Firebase Auth & Cloud Firestore (`11.10.0`), Capacitor Core/App/Filesystem/Haptics/LocalNotifications/Share (`6.0.x`), Resend backend receipts, PhonePe checkout.
- **Ads Declaration:** **No, my app does not contain ads.**
- **Data Collected:**
  - **Personal Info:** Name, Email address (Google Sign-In / Student Registration) — *Account management, authentication, payment receipts*.
  - **Financial Info (if PhonePe in-app is retained):** Purchase history / order reference — *Course enrollment*.
  - **App Activity:** In-app course enrollments, quiz/exam status — *App functionality*.
  - **Account Deletion:** Supported in-app and via backend API.
- **Permissions Declared (`AndroidManifest.xml` / merged Run `#87`):** `INTERNET`, `POST_NOTIFICATIONS`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `ACCESS_NETWORK_STATE`, `READ_GSERVICES` *(restricted `SCHEDULE_EXACT_ALARM` removed)*.
- **App Access Instructions for Reviewers:** Provide a dedicated demo student email/password (or Google test account) in Play Console → App content → App access so reviewers can test authenticated Dashboard & Course screens.

---

## 3. Internal Testing & Closed Testing Plan (New Personal Developer Account)

Per Google Play Console requirements for **Personal developer accounts created on or after Nov 13, 2023**:
1. **Internal Testing:** Upload Run `#87` signed `app-release.aab` (`SHA-256: 5D8A76F7163D30DAA47A9011FC5233383A8061288CFFC3D1D223CE9B035556BE`, with `GOOGLE_SERVICES_JSON` included), create a tester list, and share the opt-in URL.
2. **Mandatory Closed Testing Gate Before Production:**
   - **Minimum Testers:** **12 opted-in testers** on the **Closed testing** track.
   - **Minimum Duration:** **14 continuous days** of active opt-in and real app usage/feedback.
3. **Tester Onboarding & Feedback Process:**
   - Share the Closed Testing opt-in link + test instructions (install, sign in with Google, test English & Tamil99 typing, test Key Map zoom, test COA quiz, export PDF).
   - Collect feedback via WhatsApp (`+91 93845 10098`) or Google Form: `[Device Model] | [Android Version] | [Screen Tested] | [Issue / Screenshot]`.
