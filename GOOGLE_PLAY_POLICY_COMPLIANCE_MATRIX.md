# Google Play Policy Compliance Matrix — Typing Thalaiva

| Policy Area | Official Requirement (2026) | Evidence & Inspection | Status |
| :--- | :--- | :--- | :--- |
| **Target API Level** | New apps must target **Android 16 (API 36)**+ (Aug 31, 2026 deadline) | Verified in `android/variables.gradle` & `aapt2`: `targetSdkVersion 36`, `compileSdkVersion 36` | **PASS** |
| **Payments / Consumption-Only** | Consumption-only reader apps cannot sell digital items inside the app; must provide reviewer demo login | Verified by source & Playwright (`TT_CONSUMPTION_ONLY`): no `₹`, Buy, PhonePe, or checkout URLs on Android; `403 CONSUMPTION_ONLY_PLATFORM` on backend; demo account needed in Play Console | **PASS** (Demo creds required in Console) |
| **Exact Alarm Permission** | `SCHEDULE_EXACT_ALARM` restricted to alarm/calendar apps | Discovered via merged manifest (`@capacitor/local-notifications`); removed via `tools:node="remove"` | **PASS** (Fixed) |
| **User Data & Account Deletion** | Discoverable in-app + external web account deletion URL | Verified `/api/student/account` + Firebase deletion in E2E (`Play-Del`) and `https://typing-thalaiva-backend.onrender.com/delete-account` | **PASS** |
| **Privacy Policy** | Accessible in-app and via Play Console URL | Verified in-app modal on `emulator-5554` and `https://typing-thalaiva-backend.onrender.com/privacy-policy` | **PASS** |
| **Personal Account Closed Testing** | Post-Nov 13, 2023 personal accounts require **12 testers opted in for 14 continuous days** on Closed Testing | Play Console account `K V N TECHNO LABS` (Personal, ID `6765905045208899026`) — Closed Testing not yet completed | **BLOCKED** (Owner action) |
