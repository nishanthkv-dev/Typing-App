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

## Latest Verification Run (`2026-12-14`, Commit `eb9c73e` / CI Run `#87` + Area 5 QA Port)

- **Master Regression (`npm run regression` / `node run_master_regression.js`):** **18/18 PASS** (`__dirname`-relative runner ported to repo root; includes `test_master_prompt_gate.js` using `os.tmpdir()` and `run_playwright_qa.js` `82/82` with `msedge` fallback)
- **Deep E2E QA (`node e2e_deep_qa.js`):** **22/22 PASS** (`__dirname`-relative runner ported to repo root)
- **Emulator Live Script (`test_emu_run87_live.js` + `emu_helper.js`):** Ported to repo root with `os.tmpdir()` output (`--out-dir` override) and `--local-only` / `--skip-remote-mutation` safety flag
- **Play Listing Repo Validator (`validate-repo.mjs`):** **PASS** (22 required files, 20 references, 6 fixtures, 48 fixture files scanned for secret material)
- **Read-Only `npm audit --json`:** **11 vulnerabilities** (2 critical: `cross-spawn`, `tar`; 6 high: `@capacitor-firebase/authentication`, `@capacitor/cli`, `firebase`, `@firebase/firestore`, `@firebase/firestore-compat`, `@grpc/grpc-js`; 3 moderate: `glob`, `minimatch`, `rimraf`). No `npm audit fix` applied (`@capacitor/cli` & `firebase` fixes are semver-major; `tar`/`glob`/`minimatch`/`rimraf` are CLI devDependencies).
- **Local `backend/data/` Hygiene Note:** `git ls-files backend/data/` is clean (0 tracked files). An untracked, gitignored `test_gate_1795701743706.json` (`4,602` B) exists in the primary workspace `backend/data/` from an earlier run and can be removed locally if desired; `test_master_prompt_gate.js` now writes to `os.tmpdir()`.
- **Capacitor Sync (`npx cap sync android`):** **PASS** (exit `0`, `0.806s` on `eb9c73e`)
- **CI Workflow Run `#87`:** **PASS** (`49183369065`, `2m 45s`, signed Release APK & AAB verified)
