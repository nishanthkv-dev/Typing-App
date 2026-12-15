# Final AAB & Signing Verification — Typing Thalaiva

- **Verified CI Artifact (Run #99, commit `4cd0440`):**
  - **File:** `app-release.aab` (`5,393,402` bytes)
  - **SHA-256:** `80B69EFFFE83E9390A8DAD3E617741B091B2E594D06790B3D5546936300CF59C`
  - **Package / Version / SDK:** `in.srikalaimagal.typingthalaiva`, `versionCode 1`, `versionName "1.0.0"`, `minSdkVersion 24`, `targetSdkVersion 36`, `compileSdkVersion 36`.
  - **`jarsigner` Certificate:** `CN=Typing Thalaiva, OU=K V N Techno Labs, O=Sri Kalaimagal Technical Institute, L=Gummidipoondi, ST=Tamil Nadu, C=IN` (Upload key SHA-1 `73:F6:1D:56:11:19:4D:76:E9:8D:34:A0:89:9D:70:1A:BF:CC:8E:33`).
- **Action Required Before Play Console Upload:** Push the new `AndroidManifest.xml` (`SCHEDULE_EXACT_ALARM` removal) to `main` and trigger CI `buildRelease=true` so the uploaded `.aab` excludes `SCHEDULE_EXACT_ALARM`.
- **Play App Signing Note:** Google Play re-signs the `.aab` with a separate **Play App Signing** certificate; copy its `SHA-1` & `SHA-256` into Firebase Console after uploading to Play Console.
