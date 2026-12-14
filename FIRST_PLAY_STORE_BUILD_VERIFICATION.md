# First Play Store Build Verification — Typing Thalaiva

**Package ID:** `in.srikalaimagal.typingthalaiva`  
**Firebase Project:** `typingthalaiva`  
**Verified Release Commit:** `eb9c73e` (`main`, GitHub Actions Run **#87**) *(superseded `303f37d` / Run #71 baseline)*  
**GitHub Actions Run:** `#71` (`49087498624`) — https://github.com/nishanthkv-dev/Typing-App/actions/runs/49087498624  

---

## 1. Signed Release AAB Verification (**PASS**)

Downloaded and inspected `TypingThalaiva-Signed-Release-AAB.zip` (`4,853,656` bytes) from Run `#71`:
- **File:** `app-release.aab` — **PASS**
- **AAB SHA-256 Checksum:** `F3812ED84E2276EB92FA86662C3F045AC04350480C62CD678695716BAE431CCA` — **PASS**
- **`jarsigner -verify -verbose -certs`:** `jar verified.` (`SHA384withRSA`, 2048-bit key, expires `2054-04-30`) — **PASS**
- **Signing Certificate Fingerprints (`keytool -printcert -jarfile app-release.aab`):**
  - **SHA-1:** `73:F6:1D:56:11:19:4D:76:E9:8D:34:A0:89:9D:70:1A:BF:CC:8E:33` — **PASS**
  - **SHA-256:** `72:22:4B:BC:0F:9C:22:2D:5C:84:51:58:EB:29:92:31:A2:BF:39:E8:F7:4D:AF:B2:F7:D5:42:8F:AF:6B:E7:ED` — **PASS**
- **Build Spec:** `versionName "1.0.0"`, `versionCode 1`, `minSdkVersion 24`, `compileSdkVersion 36`, `targetSdkVersion 36` — **PASS**

---

## 2. Firebase Configuration Checklist

| Check | Status | Action / Details |
| :--- | :--- | :--- |
| Android package ID (`in.srikalaimagal.typingthalaiva`) in local `google-services.json` | **PASS** | Verified locally (`type: 1` & `type: 3` OAuth clients present). |
| Upload SHA-1 (`73:F6:1D:56:11:19:4D:76:E9:8D:34:A0:89:9D:70:1A:BF:CC:8E:33`) in Firebase Console | **BLOCKED** | Register manually in Firebase Console → Project Settings → Android App. |
| Upload SHA-256 (`72:22:4B:BC:0F:9C:22:2D:5C:84:51:58:EB:29:92:31:A2:BF:39:E8:F7:4D:AF:B2:F7:D5:42:8F:AF:6B:E7:ED`) in Firebase Console | **BLOCKED** | Register manually in Firebase Console → Project Settings → Android App. |
| Google Sign-In provider enabled in Firebase Console | **BLOCKED** | Verify in Firebase Console → Authentication → Sign-in method → Google (`Enabled`). |
| Authorized domains (`typingthalaiva.firebaseapp.com`, `typing-thalaiva-backend.onrender.com`, `localhost`) | **BLOCKED** | Verify in Firebase Console → Authentication → Settings → Authorized domains. |
| Updated `google-services.json` after SHA registration | **BLOCKED** | Re-download `google-services.json` from Firebase Console after adding Upload SHA-1/SHA-256. |
| GitHub Secret `GOOGLE_SERVICES_JSON` configured | **PASS** | Configured in GitHub Actions Secrets and verified inside Run **#87** (`eb9c73e`) `.aab` & `.apk` (`google_app_id`: `1:1063058977311:android:6f2660b27b0422bacc5b2a`, zero `WILL_BE_OVERRIDDEN` placeholders). |

---

## 3. Android Device Testing Setup & Test Matrix (**NOT TESTED**)

**ADB Availability:** `adb` is **not** installed on this Windows host (`CommandNotFoundException`).

### Windows ADB Installation & Device Setup
1. **Install Android SDK Platform-Tools:**
   ```powershell
   winget install Google.PlatformTools
   ```
   *(Or download `platform-tools-latest-windows.zip` from developer.android.com, extract to `C:\platform-tools`, and add to PATH.)*
2. **Enable USB Debugging on Android Phone:**
   - Settings → About phone → tap **Build number** 7 times → Developer options → enable **USB debugging**.
   - Connect via USB, accept **"Allow USB debugging?"**, and run `adb devices` (must show `<serial> device`).
3. **Install Debug APK:**
   ```powershell
   adb install -r TypingThalaiva-OTG-Mobile.apk
   ```
4. **Install Signed Release Build (from `app-release.aab` via `bundletool`):**
   ```powershell
   java -jar bundletool-all.jar build-apks --bundle=app-release.aab --output=app.apks --ks="D:\Users\Nishanth\Music\TypingThalaiva_Release_Keystore\typing-thalaiva-upload.jks" --ks-key-alias=upload
   java -jar bundletool-all.jar install-apks --apks=app.apks
   ```

### Physical Device Test Matrix
| Test Case | Status |
| :--- | :--- |
| Fresh installation | **NOT TESTED** |
| Google Sign-In (release build) | **NOT TESTED** |
| Student login | **NOT TESTED** |
| Tamil typing | **NOT TESTED** |
| English typing | **NOT TESTED** |
| Tamil99 keyboard | **NOT TESTED** |
| CoA practice | **NOT TESTED** |
| Speed and accuracy calculation | **NOT TESTED** |
| Student history and PDF | **NOT TESTED** |
| Course access | **NOT TESTED** |
| PhonePe payment flow | **NOT TESTED** |
| App restart and session persistence | **NOT TESTED** |

---

## 4. Render Backend Deployment Preparation (`7e87892` → `eb9c73e`)

**Current Production DB:** Cloud Firestore (`dbDriver: firestore` — intentional; zero MongoDB dependencies).  
**Live Health:** `GET https://typing-thalaiva-backend.onrender.com/api/health` → `200 OK` (still on `7e87892`, awaiting your deploy approval).

### Deployment Checklist
1. Verify all environment variables in Render Dashboard → **Environment**:
   - `NODE_ENV=production`, `DB_DRIVER=firestore`, `FIREBASE_PROJECT_ID=typingthalaiva`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `GOOGLE_CLIENT_ID`, `JWT_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `PHONEPE_ENV`, `PHONEPE_CLIENT_ID`, `PHONEPE_CLIENT_SECRET`, `PHONEPE_CLIENT_VERSION`, `PHONEPE_WEBHOOK_USERNAME`, `PHONEPE_WEBHOOK_PASSWORD`, `RESEND_API_KEY`, `EMAIL_FROM`, `APP_PUBLIC_URL=https://typing-thalaiva-backend.onrender.com`, `ADMIN_ALLOWED_EMAILS`.
2. When approved, click **Manual Deploy → Deploy latest commit** (`eb9c73e`) on Render.
3. **Smoke-Test Procedure (after deploy):**
   - `GET /api/health` → `200 OK` (`dbDriver: "firestore"`, `firebaseConfigured: true`).
   - `GET /api/public-config` → `200 OK` (`googleClientId` matches).
   - `GET /api/courses` → `200 OK` (returns 6 courses).
   - `POST /api/payments/phonepe/initiate` (authenticated test student) → `201 Created` (`configured: true`, valid PhonePe checkout URL).
4. **Rollback Procedure:**
   - In Render Dashboard → **Deploys**, locate commit `7e87892` (`Deploy succeeded`) and click **Rollback** to restore the prior live version immediately.

---

## 5. Google Play Policy & Internal Testing Summary

- **India Payments Policy:** In-app digital course unlocks require **Google Play Billing** or enrollment in **User Choice Billing (India)** before Production submission.
- **Play Console Internal Testing:** Upload Run #87 `app-release.aab` (`SHA-256: 5D8A76F7163D30DAA47A9011FC5233383A8061288CFFC3D1D223CE9B035556BE`, commit `eb9c73e`) alongside generated `fastlane/metadata/android/en-US/` store assets, add tester emails, and share the opt-in link.
