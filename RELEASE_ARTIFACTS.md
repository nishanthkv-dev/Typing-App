# Release Artifacts — Typing Thalaiva

**Commit:** `eb9c73e` (`main`, `eb9c73e120d9bb8b01001dbeec8598af5d1ea124`)  
**GitHub Actions Run:** `#87` (`49183369065`, `Success`, `2m 45s`)  
**Run URL:** https://github.com/nishanthkv-dev/Typing-App/actions/runs/49183369065

- **Signed Release AAB (`TypingThalaiva-Signed-Release-AAB`):**
  - File: `app-release.aab` (`4,959,106` bytes)
  - `SHA-256`: `5D8A76F7163D30DAA47A9011FC5233383A8061288CFFC3D1D223CE9B035556BE`
  - Verification: `jarsigner -verify` (`jar verified.`), upload certificate `CN=Typing Thalaiva`, zero `.so` native libraries (16 KB ELF page-size check clean/N/A).
- **Signed Release APK (`TypingThalaiva-Signed-Release-APK`):**
  - File: `app-release.apk` (`3,954,438` bytes)
  - `SHA-256`: `98D8770C5D4543153E952CA2DB16ADE5CDA4BE62823E64F1C7780573928FC859`
  - Verification (`apksigner`): v2 verified (`SHA-1: 73f61d5611194d76e98d34a0899d701abfcc8e33`, `SHA-256: 72224bbc0f9c222d5c845158eb299231a2bf39e8f74dafb2f7d5428faf6be7ed`).
- **Build & Policy Metadata (`aapt2`):**
  - Package: `in.srikalaimagal.typingthalaiva` (`versionCode=1`, `versionName=1.0.0`, `compileSdk 36`, `targetSdk 36`, `minSdk 24`)
  - Firebase `google_app_id`: `1:1063058977311:android:6f2660b27b0422bacc5b2a` (`GOOGLE_SERVICES_JSON` active, zero `WILL_BE_OVERRIDDEN` placeholders)
  - Restricted Permission `SCHEDULE_EXACT_ALARM`: **Absent** (removed & verified in `aapt2 dump permissions`)
- **Play Store Fastlane Listing Package:** `fastlane/metadata/android/en-US/` (`title.txt`, `short_description.txt`, `full_description.txt`, `changelogs/1.txt`, `images/icon.png` `512x512`, `images/featureGraphic.png` `1024x500`, and `8` `1080x1920` phone screenshots)
