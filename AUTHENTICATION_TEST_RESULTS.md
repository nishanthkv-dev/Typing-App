# Authentication Test Results — Typing Thalaiva

| Test Case | Method / Suite | Actual Result | Status |
| :--- | :--- | :--- | :--- |
| Guest startup & free 2+2 passages | `node test_auth_and_access.js` | 39/39 assertions passed | **PASS** |
| New user Google/Firebase sign-in | `node test_auth_payment_security_audit.js` | `POST /api/auth/firebase` -> `200`, student record created | **PASS** |
| Returning user Google/Firebase login (no duplicate) | `node test_auth_payment_security_audit.js` | Same `user.id` returned; zero duplicate accounts | **PASS** |
| Google Sign-In matching existing verified email | `node test_courses_coupons_admin.js` | Linked cleanly with zero duplicate user | **PASS** |
| Invalid / expired Firebase ID token | `node test_auth_payment_security_audit.js` | Rejected with `401 INVALID_FIREBASE_TOKEN` | **PASS** |
| Client body `uid`/`email` impersonation attempt | `node test_auth_payment_security_audit.js` | Ignored; mapped strictly to verified token UID | **PASS** |
| Double-tap "Continue with Google" guard | `node test_auth_payment_security_audit.js` | Concurrent taps trigger only 1 sign-in call | **FIXED** |
| Web `signInWithRedirect` missing initial state fix | `www/js/firebase_service.js` | Removed `signInWithRedirect` fallback | **FIXED** |
| Single-device enforcement & remote revocation | `node test_auth_and_access.js` | Prior device token revoked (`401`); `deviceRevokedModal` shown | **PASS** |
| Admin RBAC allowlist & student role isolation | `node test_firebase_integration.js` | Student rejected from `/api/admin/*` (`403`) | **PASS** |
| Rate limiting on auth endpoints | `node test_firebase_integration.js` | `429` enforced | **PASS** |
| Live Google account picker on physical Android device | Manual device test | Requires physical Android device + Firebase Console SHA-1/SHA-256 verification (Local Debug SHA-1: `5A:CC:69:2C:57:78:52:B8:CA:64:12:87:29:48:A3:57:D7:C0:32:EC`) | **BLOCKED** |
