const { execFileSync } = require('child_process');
const path = require('path');

const ROOT = __dirname;

const suites = [
  'run_senior_qa_tests.js',
  'test_academics_drills_layout.js',
  'test_auth_and_access.js',
  'test_bubble_and_bottom_nav_fixes.js',
  'test_courses_coupons_admin.js',
  'test_firebase_integration.js',
  'test_games_and_drills_overhaul.js',
  'test_games_module.js',
  'test_game_enhancements_suite.js',
  'test_latest_features.js',
  'test_master_prompt_gate.js',
  'test_new_enhancements.js',
  'test_new_features.js',
  'test_notification_module.js',
  'test_otg_keyboard.js',
  'test_phonepe_checkout.js',
  'test_auth_payment_security_audit.js',
  'run_playwright_qa.js'
];

let passed = 0;
let failed = 0;
const tAll = Date.now();
for (const s of suites) {
  const t0 = Date.now();
  try {
    execFileSync(process.execPath, [path.join(ROOT, s)], { cwd: ROOT, stdio: 'pipe' });
    passed++;
    console.log(`PASS | ${s} | ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  } catch (e) {
    failed++;
    console.log(`FAIL | ${s} | ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    console.error(e.stdout?.toString() || '');
    console.error(e.stderr?.toString() || '');
  }
}
console.log(`\nTOTAL: ${passed}/${suites.length} passed, ${failed} failed in ${((Date.now() - tAll) / 1000).toFixed(1)}s`);
process.exit(failed ? 1 : 0);
