# Firebase Configuration Checklist — Typing Thalaiva

**Firebase Project:** `typingthalaiva`  
**Android Package:** `in.srikalaimagal.typingthalaiva`  
**Web Client ID:** `1063058977311-rdj90sp2641te7errsq6shncpvql3fth.apps.googleusercontent.com`

| Item | Status | Details / Action |
| :--- | :---: | :--- |
| Local `android/app/google-services.json` | **PASS** | Valid package ID + `type: 1` & `type: 3` OAuth clients. |
| `firestore.rules` security rules | **PASS** | Default deny; server-only writes to `purchases`, `enrollments`, `coupons`. |
| Upload SHA-1 (`73:F6:1D:56:11:19:4D:76:E9:8D:34:A0:89:9D:70:1A:BF:CC:8E:33`) | **PASS** | Registered in Firebase Console → Project Settings → Android App (`in.srikalaimagal.typingthalaiva`). |
| Upload SHA-256 (`72:22:4B:BC:0F:9C:22:2D:5C:84:51:58:EB:29:92:31:A2:BF:39:E8:F7:4D:AF:B2:F7:D5:42:8F:AF:6B:E7:ED`) | **PASS** | Registered in Firebase Console → Project Settings → Android App (`in.srikalaimagal.typingthalaiva`). |
| Play App Signing SHA-1 / SHA-256 | **PENDING UPLOAD** | Available in Play Console → Setup → App signing after uploading Run #87 `app-release.aab`. Register those Play App Signing certificates in Firebase Console before promoting beyond Internal Testing. |
| Google Sign-In Provider & Authorized Domains | **PASS** | Verified in Firebase Console: Google **Enabled**; Authorized domains: `localhost`, `typingthalaiva.firebaseapp.com`, `typingthalaiva.web.app`, `typing-thalaiva-backend.onrender.com`. |
| Updated `google-services.json` & GitHub Secret `GOOGLE_SERVICES_JSON` | **PASS** | Configured in GitHub Actions Secrets; verified inside Run #87 (`eb9c73e`) signed `.aab` & `.apk` (`google_app_id`: `1:1063058977311:android:6f2660b27b0422bacc5b2a`, zero `WILL_BE_OVERRIDDEN` placeholders). |
