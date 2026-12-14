# Typing Thalaiva — Google Play Store Pre-Publishing Pack

Generated from codebase audit (`in.srikalaimagal.typingthalaiva`, Render live `200 OK`, `82/82` Playwright QA, `18/18` local regression suites, `22/22` deep E2E).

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

- **App Name (15 / 30 chars):** `Typing Thalaiva`
- **Category:** Education
- **Short Description (75 / 80 chars, matches `fastlane/metadata/android/en-US/short_description.txt`):**
  `Practice Tamil & English typing with Tamil99, Typewriter, OTG & COA drills.`
- **Full Description (741 / 4,000 chars, matches `fastlane/metadata/android/en-US/full_description.txt`):**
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
