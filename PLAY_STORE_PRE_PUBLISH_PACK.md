# Typing Thalaiva — Google Play Store Pre-Publishing Pack

Generated from codebase audit (`in.srikalaimagal.typingthalaiva`, Render live `200 OK`, `82/82` Playwright QA, `16/16` local suites).

---

## 1. App Identity & Technical Readiness

| Field | Value / Status |
| :--- | :--- |
| **Package Name / Application ID** | `in.srikalaimagal.typingthalaiva` |
| **App Name** | Typing Thalaiva |
| **Developer / Institute** | K V N Techno Labs / Sri Kalaimagal Technical Institute |
| **Backend API** | `https://typing-thalaiva-backend.onrender.com` (`200 OK` on `/api/health` & `/api/public-config`) |
| **Firebase Project** | `typingthalaiva` (Auth + Firestore) |
| **Release Optimization** | `minifyEnabled true`, `shrinkResources true` (`android/app/build.gradle`) |
| **Security & Backup** | `android:allowBackup="false"`, `androidScheme: "https"`, `webContentsDebuggingEnabled: false` |
| **Permissions Declared** | `INTERNET`, `POST_NOTIFICATIONS`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `ACCESS_NETWORK_STATE`, `READ_GSERVICES` *(no `SCHEDULE_EXACT_ALARM`)* |

---

## 2. Play Store Listing Copy (Ready to Paste)

- **App Name (30 chars max):** `Typing Thalaiva`
- **Category:** Education
- **Short Description (80 chars max):**
  `Master Tamil & English DoTE Typewriting with OTG Keyboard, Drills & Mock Exams.`
- **Full Description:**
  > **Typing Thalaiva** is a complete Tamil & English typewriting preparation app designed for **DoTE (Department of Technical Education) Junior & Senior Typewriting Examinations** and government skill tests.
  >
  > **Key Features:**
  > - **Tamil & English Exam Engine:** Supports Tamil99, Tamil Typewriter (Mechanical), and English QWERTY with DoTE-aligned accuracy, Net/Gross WPM, and mark calculation.
  > - **Skill Drills Studio:** Direct Row Drills (Home, Top, Bottom, Mixed) and Word Practice for both English and Tamil.
  > - **Interactive Keyboard Key Maps:** Full Tamil99, Typewriter, and QWERTY visual layouts with Portrait Zoom (`+ / − / 100%`) and Landscape full-width fit.
  > - **USB-OTG Physical Keyboard + Mobile Soft Keyboard:** Plug in a USB keyboard via OTG for real exam practice, or toggle Mobile Soft Keyboard anytime.
  > - **Arcade Typing Games & Analytics:** Bubble Words, Falling Words, personal best tracking, and offline PDF scorecard export.

---

## 3. Payment Gateway & Google Play Policy Note (CRITICAL)

- **PhonePe v2 OAuth Status:** Configured and live on Render (`PHONEPE_CLIENT_ID`, `PHONEPE_CLIENT_SECRET`, `PHONEPE_CLIENT_VERSION`, `PHONEPE_ENV`, `PAYMENT_WEBHOOK_SECRET`).
- **Google Play Payments Policy:**
  - If courses unlocked via PhonePe grant access to **in-app digital content/features** inside the Play Store Android app, Google Play Policy requires **Google Play Billing** (or **User Choice Billing** in India).
  - Using only an external gateway (PhonePe) for in-app digital unlocks can cause Play Console rejection unless enrolled in **Alternative/User Choice Billing** or unless purchases are completed outside the Play-distributed app (e.g., web portal).

---

## 4. Data Safety & Permissions Justification

- **Data Collected:** Name, Email Address, Profile Photo (via Google Sign-In / Firebase Auth), Payment/Order metadata (via PhonePe + Firestore), App Performance & Typing History (local + Firestore).
- **Account Deletion:** In-app account deletion & Privacy Policy modal are included.
- **Permissions Justification:**
  - `INTERNET`: Firebase Auth, Firestore sync, PhonePe checkout.
  - `POST_NOTIFICATIONS` / `RECEIVE_BOOT_COMPLETED`: Optional local study reminders (`SCHEDULE_EXACT_ALARM` removed in `eb9c73e` / Run `#87`).
  - `VIBRATE`: Haptic/keystroke feedback.

---

## 5. Final Pre-Publish Checklist

1. **Signed Release AAB:** Verified on Run **#87** (`eb9c73e`, `49183369065`, `2m 45s`): `app-release.aab` (`4,959,106` B, `SHA-256: 5D8A76F7163D30DAA47A9011FC5233383A8061288CFFC3D1D223CE9B035556BE`) built with all 5 GitHub Secrets including `GOOGLE_SERVICES_JSON`.
2. **Firebase SHA-1 / SHA-256:** Add the **Play App Signing** SHA-1 & SHA-256 (from Play Console → Setup → App signing) to Firebase Console → Project Settings → Android App.
3. **Physical Device Test:** Verify Google Sign-In, PhonePe v2 checkout, Portrait/Landscape KeyMap zoom, and OTG/Soft KB on an Android phone.
4. **Play Console Submission:** Upload `TypingThalaiva-Signed-Release-AAB` alongside `fastlane/metadata/android/en-US/` assets (icon, feature graphic, 8 screenshots), Privacy Policy URL (after Render deploy of `eb9c73e`), Data Safety, and Content Rating.
