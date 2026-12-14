# Android Build Results — Typing Thalaiva

**Package:** `in.srikalaimagal.typingthalaiva`  
**Config:** `android/app/build.gradle`, `android/app/src/main/AndroidManifest.xml`, `android/app/proguard-rules.pro`, `capacitor.config.json`

| Check / Command | Actual Output / Exit Code | Status |
| :--- | :--- | :--- |
| `npx cap sync android` (`eb9c73e`) | Exit `0` (`Sync finished in 0.806s`; 6 plugins synced including `@capacitor-firebase/authentication@6.3.1`) | **PASS** |
| `android/app/google-services.json` package & OAuth clients | Verified `in.srikalaimagal.typingthalaiva` + `type: 1` & `type: 3` OAuth clients (`GOOGLE_SERVICES_JSON` active in CI) | **PASS** |
| ProGuard / R8 keep rules (`proguard-rules.pro`) | Preserves Capacitor, Firebase Auth, Google Play Auth, `NativeKeyboardBridge` | **PASS** |
| CI Debug & Signed Release APK / AAB (`.github/workflows/build-apk.yml`) | **PASS** on GitHub Actions Run **#87** (`eb9c73e`, `49183369065`, `2m 45s`) using upload keystore + `GOOGLE_SERVICES_JSON` (`compileSdk 36`, `targetSdk 36`, `minSdk 24`). | **PASS** |
| Run #87 Signed Release AAB (`app-release.aab`) | `4,959,106` B, `SHA256: 5D8A76F7163D30DAA47A9011FC5233383A8061288CFFC3D1D223CE9B035556BE`, `jarsigner -verify` OK, `SCHEDULE_EXACT_ALARM` absent | **PASS** |
| Run #87 Signed Release APK (`app-release.apk`) | `3,954,438` B, `SHA256: 98D8770C5D4543153E952CA2DB16ADE5CDA4BE62823E64F1C7780573928FC859`, `apksigner` v2 upload cert verified | **PASS** |
