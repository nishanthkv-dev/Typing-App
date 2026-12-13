# Firebase Configuration Checklist — Typing Thalaiva

**Firebase Project:** `typingthalaiva`  
**Android Package:** `in.srikalaimagal.typingthalaiva`  
**Web Client ID:** `1063058977311-rdj90sp2641te7errsq6shncpvql3fth.apps.googleusercontent.com`

| Item | Status | Details / Action |
| :--- | :---: | :--- |
| Local `android/app/google-services.json` | **PASS** | Valid package ID + `type: 1` & `type: 3` OAuth clients. |
| `firestore.rules` security rules | **PASS** | Default deny; server-only writes to `purchases`, `enrollments`, `coupons`. |
| Upload SHA-1 (`73:F6:1D:56:11:19:4D:76:E9:8D:34:A0:89:9D:70:1A:BF:CC:8E:33`) | **BLOCKED** | Register in Firebase Console → Project Settings → Android App. |
| Upload SHA-256 (`72:22:4B:BC:0F:9C:22:2D:5C:84:51:58:EB:29:92:31:A2:BF:39:E8:F7:4D:AF:B2:F7:D5:42:8F:AF:6B:E7:ED`) | **BLOCKED** | Register in Firebase Console → Project Settings → Android App. |
| Play App Signing SHA-1 / SHA-256 | **BLOCKED** | Available in Play Console → Setup → App signing after uploading `.aab`. |
| Google Sign-In Provider & Authorized Domains | **BLOCKED** | Verify Google enabled & domains (`typingthalaiva.firebaseapp.com`, `localhost`) in Firebase Auth. |
| GitHub Secret `GOOGLE_SERVICES_JSON` | **FAIL (Missing)** | **CRITICAL:** CI Run `#71` built `app-release.aab` without `google-services.json`. Add Base64/JSON of updated `google-services.json` to GitHub Secrets and re-run `buildRelease=true`. |
