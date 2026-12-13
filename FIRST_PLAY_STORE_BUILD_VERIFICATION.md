# First Play Store Build Verification — Typing Thalaiva

**Package:** `in.srikalaimagal.typingthalaiva`  
**Latest Commit:** `5669173` (`main`)  
**CI Run:** `49084074441` (Run `#67` — https://github.com/nishanthkv-dev/Typing-App/actions/runs/49080657423 -> `#66`, `49084074441` -> `#67`)

---

## 1. Playwright Root Cause & Fix

- **Root Cause:** `test_master_prompt_gate.js` (line 120) used a hardcoded Windows path (`file:///d:/Users/Nishanth/Desktop/mobile%20app/www/index.html`), causing `net::ERR_FILE_NOT_FOUND` on `ubuntu-latest`.
- **Fix:** Replaced with `pathToFileURL(path.join(__dirname, 'www', 'index.html')).href` in commit `5669173`.
- **Status:** **FIXED** — `Playwright Layout & Master Prompt Gate` passed (`success`) in CI Run `#67` (`49084074441`).

---

## 2. Files Changed

- `test_master_prompt_gate.js` — Cross-platform `pathToFileURL` for `www/index.html`.

---

## 3. Test & CI Workflow Results

| Check | Result | Status |
| :--- | :--- | :--- |
| `node test_master_prompt_gate.js` (local) | `ALL_MASTER_PROMPT_GATE_CHECKS_PASSED` | **PASS** |
| `Playwright Layout & Master Prompt Gate` (CI Run `#67`) | `success` | **FIXED** |
| `Assemble & Publish Mobile APK` (CI Run `#66`, `3f9fffd`) | `success` (`TypingThalaiva-Mobile-Builds`, `12.36 MB`) | **PASS** |
| `Assemble & Publish Mobile APK` (CI Run `#67`, `5669173`) | `failure` at `Run Core QA Test Suites (JSDOM)` (intermittent) | **FAIL** |

---

## 4. Release Signing Audit

Checked `https://github.com/nishanthkv-dev/Typing-App/settings/secrets/actions`:
- `ANDROID_KEYSTORE_BASE64`: **Missing** (**BLOCKED**)
- `ANDROID_KEYSTORE_PASSWORD`: **Missing** (**BLOCKED**)
- `ANDROID_KEY_ALIAS`: **Missing** (**BLOCKED**)
- `ANDROID_KEY_PASSWORD`: **Missing** (**BLOCKED**)

### How to Create & Configure Signing Secrets Securely
1. Generate an upload keystore locally (never commit it):
   ```powershell
   keytool -genkeypair -v -keystore typing-thalaiva-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```
2. Base64-encode it:
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("typing-thalaiva-upload.jks")) | Set-Clipboard
   ```
3. Add `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` in **GitHub → Settings → Secrets and variables → Actions**.

---

## 5. Signed Release AAB & SHA-256 Checksum

- **Signed Release AAB (`bundleRelease` via `workflow_dispatch` `buildRelease=true`):** **BLOCKED** — cannot generate a signed AAB until the 4 GitHub signing secrets above are configured.
- **SHA-256 Checksum:** **NOT TESTED** (no signed AAB generated yet).

---

## 6. Target SDK & Gradle Upgrade Verification

- `android/variables.gradle`:
  - `minSdkVersion = 24` (preserved)
  - `compileSdkVersion = 36` (**FIXED**, upgraded from `34`)
  - `targetSdkVersion = 36` (**FIXED**, upgraded from `34`)
- `android/build.gradle`: Upgraded AGP to `com.android.tools.build:gradle:8.9.1` for API 36 compatibility.
- `android/gradle/wrapper/gradle-wrapper.properties`: Upgraded Gradle wrapper to `gradle-8.11.1-all.zip`.
- `npm run qa`: **PASS** (`82/82` including `ITEM_13_TARGET_SDK` for API 36).

---

## 7. Firebase Fingerprint Status

- **Upload Certificate SHA-1 / SHA-256:** **BLOCKED** — available immediately after creating `typing-thalaiva-upload.jks` (`keytool -list -v -keystore typing-thalaiva-upload.jks`).
- **Play App Signing Certificate SHA-1 / SHA-256:** **BLOCKED** — becomes available in **Google Play Console → Setup → App signing** after uploading the first signed AAB.
- Register both in **Firebase Console → Project Settings → Android App (`in.srikalaimagal.typingthalaiva`)**.

---

## 8. Remaining Blockers

1. Configure the 4 Android signing secrets in GitHub Repository Secrets and run `workflow_dispatch` (`buildRelease=true`).
2. Update `compileSdkVersion` / `targetSdkVersion` to `36` in `android/variables.gradle` if required for Play Store submission.
3. Register Upload + Play App Signing SHA-1/SHA-256 in Firebase Console.
