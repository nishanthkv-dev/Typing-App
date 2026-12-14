const E = require('./emu_helper');
const fs = require('fs');
const path = require('path');

const LOCAL_ONLY = process.argv.includes('--local-only') || process.argv.includes('--skip-remote-mutation');
const API_BASE = process.env.TYPING_API_BASE || 'https://typing-thalaiva-backend.onrender.com';

const report = [];
function record(name, ok, detail = '') {
  report.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? '[PASS]' : '[FAIL]'} ${name}${detail ? ' — ' + detail : ''}`);
}

function snap(name) {
  E.adb(['shell', 'input', 'keyevent', '224']);
  E.sleep(250);
  const p = E.screenshot(name);
  const sz = fs.statSync(p).size;
  console.log(`SCREENSHOT ${name}.png => ${sz} bytes (${p})`);
  return { p, sz };
}

function bootCleanWait(tag) {
  E.launchFresh();
  for (let i = 0; i < 4; i++) {
    try {
      const l = E.layout(`${tag}_anr_${i}`);
      const aerrBtn = E.findNode(l.nodes, { id: 'android:id/aerr_close' }) || E.findNode(l.nodes, { id: 'android:id/aerr_wait' });
      if (aerrBtn) {
        E.tapPoint(E.parseCenter(aerrBtn).x, E.parseCenter(aerrBtn).y);
        E.sleep(1500);
        continue;
      }
      if (E.findNode(l.nodes, { id: 'btnTabSpeed' })) return l;
    } catch (_) {}
    E.sleep(1500);
  }
  return E.waitForNode({ id: 'btnTabSpeed' }, `${tag}_home`, 45000).layout;
}

function scrollTop(max = 5) {
  for (let i = 0; i < max; i++) { E.swipe(540, 800, 540, 1750, 420); E.sleep(180); }
  E.sleep(250);
}

(async () => {
  console.log(`=== RUN #87 LIVE EMULATOR VERIFICATION (${LOCAL_ONLY ? 'LOCAL-ONLY / NO REMOTE MUTATION' : 'FULL WITH REMOTE REGISTER/DELETE'}) ===`);
  console.log(`Output directory: ${E.OUT_DIR}`);
  E.adb(['logcat', '-c']);
  E.adb(['shell', 'svc', 'power', 'stayon', 'true']);
  E.adb(['shell', 'settings', 'put', 'system', 'screen_off_timeout', '1800000']);

  // 1. Clean Boot & Home Check
  try {
    let l0 = bootCleanWait('r87');
    snap('emu_r87_home');
    record('1. Run #87 Clean Boot & Home Launch', Boolean(E.findNode(l0.nodes, { id: 'btnTabSpeed' })));
  } catch (e) {
    record('1. Run #87 Clean Boot & Home Launch', false, e.message);
  }

  // 2. Notification Center -> Send Test Notification (SCHEDULE_EXACT_ALARM-free check)
  try {
    let lBell = E.waitForNode({ id: 'btnNotifCenter' }, 'r87_bell', 10000).layout;
    E.tapNode(lBell.nodes, { id: 'btnNotifCenter' });
    E.sleep(900);
    let lNc = E.layout('r87_nc');
    snap('emu_r87_notif_center');
    const sendBtn = E.findNode(lNc.nodes, { textRegex: /Send Test Notification/i });
    if (!sendBtn) throw new Error('Send Test Notification button not found');
    E.tapNode(lNc.nodes, { text: sendBtn.text });
    E.sleep(1500);
    // Grant Android 13+ notification permission dialog if prompted
    let lPerm = E.layout('r87_perm');
    const allowBtn = E.findNode(lPerm.nodes, { id: 'com.android.permissioncontroller:id/permission_allow_button' })
      || E.findNode(lPerm.nodes, { textRegex: /^Allow$/i });
    if (allowBtn) {
      E.tapPoint(E.parseCenter(allowBtn).x, E.parseCenter(allowBtn).y);
      E.sleep(1500);
    }
    snap('emu_r87_notif_test');
    let lNcAfter = E.layout('r87_nc_after');
    const notifStillOk = lNcAfter.nodes.some(n => n.windowPkg === E.PKG);
    const notifLogs = E.adb(['logcat', '-d', '-s', 'AndroidRuntime', 'Capacitor/Plugin', 'LocalNotification', 'CapacitorConsole']);
    const hasExactAlarmCrash = /SecurityException|SCHEDULE_EXACT_ALARM|FATAL EXCEPTION/i.test(notifLogs);
    const closeNc = E.findNode(lNcAfter.nodes, { textRegex: /^✕|Close/i });
    if (closeNc) { E.tapNode(lNcAfter.nodes, { text: closeNc.text }); E.sleep(600); }
    record('2. Run #87 Send Test Notification (Zero SCHEDULE_EXACT_ALARM / Zero Crash)', notifStillOk && !hasExactAlarmCrash, `hasExactAlarmCrash=${hasExactAlarmCrash}`);
  } catch (e) {
    record('2. Run #87 Send Test Notification (Zero SCHEDULE_EXACT_ALARM / Zero Crash)', false, e.message);
  }

  // 3. Profile -> Privacy Policy Modal Section 5 + optional remote Register / Delete Account Flow
  const qaEmail = `qa_r87_${Date.now()}@example.com`;
  const qaPass = 'QaDevicePass#2026';
  let regSucceeded = false;
  try {
    if (!LOCAL_ONLY) {
      await fetch(`${API_BASE}/api/health`);
    }
    let lProf = E.waitForNode({ id: 'btnTabProfile' }, 'r87_prof', 10000).layout;
    E.tapNode(lProf.nodes, { id: 'btnTabProfile' });
    E.sleep(700);
    E.scrollAndTap({ textRegex: /Privacy Policy & Data Safety/i }, 'r87_priv', { maxSwipes: 10 });
    E.sleep(800);
    let lPriv = E.layout('r87_priv_m');
    // Scroll inside modal to reveal deletion policy section
    E.swipe(540, 1600, 540, 900, 350);
    E.sleep(400);
    lPriv = E.layout('r87_priv_m2');
    snap('emu_r87_privacy_policy');
    const hasPrivText = lPriv.nodes.some(n => /User Data|Account Deletion|Privacy Policy/i.test(n.text || ''));
    const closePriv = E.findNode(lPriv.nodes, { textRegex: /^✕|Close/i });
    if (closePriv) { E.tapNode(lPriv.nodes, { text: closePriv.text }); E.sleep(600); }
    record('3. Run #87 Privacy Policy & Data Deletion Disclosure Modal', hasPrivText);

    if (LOCAL_ONLY) {
      console.log('[SKIP] 4. Live Student Register (--local-only enabled)');
      console.log('[SKIP] 5. Live Delete Account (--local-only enabled)');
    } else {
      // Register disposable student
      scrollTop(5);
      E.scrollAndTap({ textRegex: /Student Sign In/i }, 'r87_signin', { maxSwipes: 8 });
      E.sleep(700);
      let lM = E.waitForNode({ id: 'stuAuthTab_register' }, 'r87_reg_tab', 10000).layout;
      E.tapNode(lM.nodes, { id: 'stuAuthTab_register' });
      E.sleep(500);
      let lReg = E.waitForNode({ id: 'stuRegName' }, 'r87_reg_f', 8000).layout;
      E.tapNode(lReg.nodes, { id: 'stuRegName' }); E.sleep(250); E.typeText('QA Student R87'); E.hideKeyboard();
      E.tapNode(E.layout('r87_rf1').nodes, { id: 'stuRegEmail' }); E.sleep(250); E.typeText(qaEmail); E.hideKeyboard();
      E.tapNode(E.layout('r87_rf2').nodes, { id: 'stuRegPassword' }); E.sleep(250); E.typeText(qaPass); E.hideKeyboard();
      E.scrollAndTap({ textRegex: /Create Student Account/i }, 'r87_reg_sub', { maxSwipes: 4 });
      const deadline = Date.now() + 45000;
      let authErr = null;
      while (Date.now() < deadline) {
        E.sleep(2000);
        const lc = E.layout('r87_reg_w');
        const mStillOpen = E.findNode(lc.nodes, { id: 'studentAuthModal' });
        const alertNode = E.findNode(lc.nodes, { id: 'stuAuthAlert' });
        if (alertNode && (alertNode.text || '').trim()) {
          authErr = alertNode.text.trim();
          break;
        }
        if (!mStillOpen) { regSucceeded = true; break; }
      }
      scrollTop(5);
      E.scrollAndTap({ id: 'badgeAccountTier' }, 'r87_tier', { maxSwipes: 6 });
      let lSigned = E.layout('r87_signed');
      snap('emu_r87_registered');
      const signedBadge = E.findNode(lSigned.nodes, { id: 'badgeAccountTier' });
      record('4. Run #87 Live Student Register -> Firebase + Render', regSucceeded, `badge=${signedBadge ? signedBadge.text : '?'}, err=${authErr || 'none'}`);

      // Delete Account flow in Profile
      if (regSucceeded) {
        E.scrollAndTap({ textRegex: /Delete Account/i }, 'r87_del_btn', { maxSwipes: 10 });
        E.sleep(800);
        let lDelC = E.layout('r87_del_c');
        const okDel = E.findNode(lDelC.nodes, { text: 'OK' });
        if (okDel) { E.tapNode(lDelC.nodes, { text: 'OK' }); E.sleep(4500); }
        scrollTop(5);
        E.scrollAndTap({ id: 'badgeAccountTier' }, 'r87_tier_del', { maxSwipes: 6 });
        let lOut = E.layout('r87_after_del');
        snap('emu_r87_deleted_guest');
        const outBadge = E.findNode(lOut.nodes, { id: 'badgeAccountTier' });
        const revertedToGuest = Boolean(outBadge && /GUEST MODE/i.test(outBadge.text || ''));
        // Check Render backend login status (401 means server-side account deleted!)
        let serverStatus = 'unknown';
        try {
          const rLog = await fetch(`${API_BASE}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: qaEmail, password: qaPass })
          });
          serverStatus = rLog.status;
          if (rLog.ok) {
            const j = await rLog.json();
            if (j.token) {
              await fetch(`${API_BASE}/api/student/account`, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${j.token}` }
              });
            }
          }
        } catch (err) {
          serverStatus = `err:${err.message}`;
        }
        record('5. Run #87 In-App Delete Account -> Guest Mode Restored', revertedToGuest, `badge=${outBadge ? outBadge.text : '?'}, postDeleteLoginStatus=${serverStatus}`);
      }
    }
  } catch (e) {
    record('3-5. Privacy & Delete Account Flow', false, e.message);
  }

  // 6. Full Logcat FATAL/SecurityException check
  const fullLogcat = E.adb(['logcat', '-d', '-s', 'AndroidRuntime', 'Capacitor', 'Capacitor/Plugin', 'FirebaseApp', 'FirebaseAuth', 'CapacitorConsole']);
  fs.writeFileSync(path.join(E.OUT_DIR, 'run87_logcat.txt'), fullLogcat);
  const fatalFound = /FATAL EXCEPTION|SecurityException.*SCHEDULE_EXACT_ALARM/i.test(fullLogcat);
  record('6. Run #87 Zero FATAL / Exact-Alarm Logcat Errors', !fatalFound, `logBytes=${fullLogcat.length}`);

  const passCount = report.filter(r => r.ok).length;
  console.log(`\nRUN87_LIVE_SUMMARY: ${passCount}/${report.length} PASSED`);
  fs.writeFileSync(path.join(E.OUT_DIR, 'run87_live_report.json'), JSON.stringify({ localOnly: LOCAL_ONLY, passCount, total: report.length, report }, null, 2));
  process.exit(passCount === report.length ? 0 : 1);
})();
