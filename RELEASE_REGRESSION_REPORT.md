# Release Regression Report — Typing Thalaiva

**Date:** 2026-12-13  
**Commit:** `303f37d` (`main`)  
**Runner:** `node run_master_regression.js` (Sequential execution)

| # | Suite | Status | Duration | Notes |
| :---: | :--- | :---: | :---: | :--- |
| 1 | `run_senior_qa_tests.js` | **PASS** | 5.9s | 49/49 assertions |
| 2 | `test_academics_drills_layout.js` | **PASS** | 5.2s | Direct row drills & Reverse removal |
| 3 | `test_auth_and_access.js` | **PASS** | 4.7s | 39/39 guest, Google auth & session revocation |
| 4 | `test_bubble_and_bottom_nav_fixes.js` | **PASS** | 5.5s | UI & nav regression |
| 5 | `test_courses_coupons_admin.js` | **PASS** | 7.8s | 50/50 E2E courses, coupons & admin |
| 6 | `test_firebase_integration.js` | **PASS** | 6.6s | 44/44 Firestore & rules security |
| 7 | `test_games_and_drills_overhaul.js` | **PASS** | 5.2s | Games & drills overhaul |
| 8 | `test_games_module.js` | **PASS** | 4.6s | Game engine |
| 9 | `test_game_enhancements_suite.js` | **PASS** | 4.6s | Game enhancements |
| 10 | `test_latest_features.js` | **PASS** | 4.8s | Gold theme, Profile cleanup & hotline |
| 11 | `test_master_prompt_gate.js` | **PASS** | 4.7s | Playwright gate (cross-platform URL) |
| 12 | `test_new_enhancements.js` | **PASS** | 4.6s | Enhancements suite |
| 13 | `test_new_features.js` | **PASS** | 0.5s | KeyMap & Gov Jobs |
| 14 | `test_notification_module.js` | **PASS** | 5.0s | NotificationService API |
| 15 | `test_otg_keyboard.js` | **PASS** | 4.5s | OTG & Soft KB override |
| 16 | `test_phonepe_checkout.js` | **PASS** | 5.5s | PhonePe checkout & polling |
| 17 | `test_auth_payment_security_audit.js` | **PASS** | 7.2s | Firebase token, PhonePe v2 webhook/amount & Resend email BCC |
| 18 | `run_playwright_qa.js` (`npm run qa`) | **PASS** | ~70s | 82/82 Playwright layout, fonts, contrast & Android checks |

**Physical Android Device Tests:** **NOT TESTED** on Motorola (`ZD222M4BQ7`) for `eb9c73e` (`adb devices -l` empty for physical phone; live Android 16 SDK 36 verification performed on `emulator-5554`).

---

## Latest Verification Run (`2026-12-14`, Commit `eb9c73e` / CI Run `#87`)

- **Master Regression (`run_master_regression.js`):** **18/18 PASS** (`TOTAL_SUITES_PASS: 18/18`, including `82/82` Playwright QA & Play Policy checks in `test_auth_payment_security_audit.js`)
- **Deep E2E QA (`e2e_deep_qa.js`):** **22/22 PASS**
- **Capacitor Sync (`npx cap sync android`):** **PASS** (exit `0`, `0.806s`)
- **CI Workflow Run `#87`:** **PASS** (`49183369065`, `2m 45s`, signed Release APK & AAB verified)
