# Google Play Master Release Audit — Typing Thalaiva

- **App / Package:** `Typing Thalaiva` (`in.srikalaimagal.typingthalaiva`)
- **Repository / Branch:** `nishanthkv-dev/Typing-App` (`main`)
- **Baseline Commit:** `1e1898b` (+ `AndroidManifest.xml` `SCHEDULE_EXACT_ALARM` removal)
- **SDK & Build:** `compileSdkVersion 36`, `targetSdkVersion 36`, `minSdkVersion 24`, `versionCode 1`, `versionName "1.0.0"`, Gradle `8.11.1`, AGP `8.9.1`, `google-services:4.4.0`
- **P0 Issue Discovered & Fixed:** Merged manifest included `<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />` from `@capacitor/local-notifications@6.1.3`. Removed via `tools:node="remove"` in `android/app/src/main/AndroidManifest.xml` to eliminate Play Console Exact Alarm policy rejection risk.
- **Final Gate Status:** `<CONDITIONALLY READY>` — Technical, security, consumption-only, and manifest checks pass; remaining external owner actions are Play Console **Closed Testing (12 testers / 14 continuous days)**, **Play App Signing SHA-1/SHA-256** registration in Firebase Console, **Demo Reviewer Credentials** in App Access, and generating a fresh CI `.aab` after pushing the manifest fix.
