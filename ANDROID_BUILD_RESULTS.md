# Android Build Results — Typing Thalaiva

**Package:** `in.srikalaimagal.typingthalaiva`  
**Config:** `android/app/build.gradle`, `android/app/src/main/AndroidManifest.xml`, `android/app/proguard-rules.pro`, `capacitor.config.json`

| Check / Command | Actual Output / Exit Code | Status |
| :--- | :--- | :--- |
| `npx cap sync android` | Exit `0` (`Sync finished in 2.201s`; 6 plugins synced including `@capacitor-firebase/authentication@6.3.1`) | **PASS** |
| `android/app/google-services.json` package & OAuth clients | Verified `in.srikalaimagal.typingthalaiva` + `type: 1` & `type: 3` OAuth clients | **PASS** |
| ProGuard / R8 keep rules (`proguard-rules.pro`) | Preserves Capacitor, Firebase Auth, Google Play Auth, `NativeKeyboardBridge` | **PASS** |
| `.\gradlew.bat assembleDebug --no-daemon` | Exit `1` — `SDK location not found. Define a valid SDK location with an ANDROID_HOME environment variable or ... android\local.properties` | **BLOCKED** |
| Release APK / Signed AAB (`bundleRelease`) | Blocked locally by missing Android SDK; configured in `.github/workflows/build-apk.yml` (`buildRelease: true`) with `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | **BLOCKED** |
