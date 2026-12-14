const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;

(async () => {
  const server = http.createServer((req, res) => {
    let urlPath = req.url.split('?')[0];
    let filePath = path.join(ROOT, 'www', urlPath);
    if (urlPath === '/admin' || urlPath === '/admin/' || urlPath === '/admin/dashboard') filePath = path.join(ROOT, 'admin', 'dashboard.html');
    else if (urlPath === '/admin/login') filePath = path.join(ROOT, 'admin', 'login.html');
    else if (urlPath.startsWith('/admin/')) filePath = path.join(ROOT, 'admin', urlPath.replace(/^\/admin\//, ''));
    else if (filePath.endsWith(path.sep) || urlPath === '/') filePath = path.join(ROOT, 'www', 'index.html');
    if (!fs.existsSync(filePath)) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(filePath);
    const mimes = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
    res.writeHead(200, { 'Content-Type': mimes[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/index.html`;

  let browser;
  try { browser = await chromium.launch({ headless: true }); }
  catch (e) { browser = await chromium.launch({ headless: true, channel: 'msedge' }); }

  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, acceptDownloads: true });
  const page = await context.newPage();

  const errors = [];
  page.on('pageerror', err => errors.push(`PAGEERROR: ${err.message}`));

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);

  const results = [];
  const check = (name, ok, detail = '') => {
    results.push({ name, ok: !!ok, detail });
    console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + detail : ''}`);
  };

  // 1. Skill Drills Studio: Key Map + OTG badge clipping fixes + .panelhead gap fix
  await page.evaluate(() => openPractice());
  await page.waitForTimeout(350);
  await page.click('#plTa');
  await page.waitForTimeout(250);

  const uiCheck = await page.evaluate(() => {
    const km = document.getElementById('btnPracKeyMap').getBoundingClientRect();
    const otg = document.getElementById('otgDrillBadge').getBoundingClientRect();
    const skb = document.getElementById('btnToggleSoftKb').getBoundingClientRect();
    const panel = document.querySelector('.practice-panel-right').getBoundingClientRect();
    return { winW: window.innerWidth, kmW: Math.round(km.width), kmRight: Math.round(km.right), otgRight: Math.round(otg.right), panelRight: Math.round(panel.right), skbW: Math.round(skb.width) };
  });
  check('Fix #1: Skill Drills Key Map button fits without clipping', uiCheck.kmW >= 65 && uiCheck.kmRight <= uiCheck.winW, JSON.stringify(uiCheck));
  check('Fix #2: Skill Drills right panel SoftKB + Touch badge fit inside panel', uiCheck.otgRight <= uiCheck.panelRight + 2, JSON.stringify(uiCheck));

  // Open Key Map modal (#modalKeyMap)
  await page.click('#btnPracKeyMap');
  await page.waitForTimeout(250);
  const kmModalOk = await page.evaluate(() => {
    const m = document.getElementById('modalKeyMap');
    return m && getComputedStyle(m).display !== 'none';
  });
  check('Key Map modal (#modalKeyMap) opens from Skill Drills Studio', kmModalOk);
  await page.evaluate(() => closeKeyMapModal());
  await page.waitForTimeout(200);

  // Tamil99 & Typewriter & English drills
  await page.fill('#practiceInput', '');
  await page.type('#practiceInput', 'hhf hq ');
  await page.waitForTimeout(200);
  const taDrillVal = await page.$eval('#practiceInput', el => el.value);
  check('Tamil99 drill input transliterated & recorded', taDrillVal.length > 0 && /[\u0B80-\u0BFF]/.test(taDrillVal), `val=${taDrillVal}`);

  await page.selectOption('#pracLayoutSel', 'typewriter');
  await page.waitForTimeout(200);
  check('Tamil Typewriter drill layout loaded', await page.evaluate(() => document.getElementById('pracExText').innerText.length > 0));

  await page.click('#plEn');
  await page.waitForTimeout(200);
  await page.type('#practiceInput', 'asdf ');
  await page.waitForTimeout(150);
  const enDrillCount = await page.$eval('#pracCorrect', el => parseInt(el.textContent, 10) || 0);
  check('English drill typing updates Correct counter', enDrillCount > 0, `correct=${enDrillCount}`);
  await page.evaluate(() => closePractice());
  await page.waitForTimeout(250);

  // 2. Fix #3: Verify Dual Split .panelhead gap > 0 so text doesn't collide
  await page.evaluate(() => { setLanguage('en'); startTest('parallel'); });
  await page.waitForTimeout(350);
  const phGapOk = await page.evaluate(() => {
    const tRect = document.getElementById('panelHeadTitle').getBoundingClientRect();
    const sRect = document.getElementById('panelHeadSub').getBoundingClientRect();
    const phStyle = getComputedStyle(document.querySelector('.testpanels.mode-parallel .panelhead'));
    return { gap: phStyle.gap, gapPx: Math.round(sRect.left - tRect.right) };
  });
  check('Fix #3: Dual Split panelhead has clean gap (no PASSAGEDUAL collision)', phGapOk.gap === '8px' && phGapOk.gapPx >= 4, JSON.stringify(phGapOk));

  // Complete English Senior test -> Result -> PDF download
  const enTargetWords = await page.evaluate(() => (document.getElementById('passDisplay').innerText || '').trim().split(/\s+/).slice(0, 6).join(' '));
  await page.type('#typingArea', enTargetWords + ' ');
  await page.waitForTimeout(200);
  await page.evaluate(() => submitTest(false));
  await page.waitForTimeout(450);
  const enResultActive = await page.evaluate(() => document.getElementById('screen-results').classList.contains('active'));
  check('English Senior typing complete flow', enResultActive, `typed="${enTargetWords}"`);

  let pdfOk = false, pdfDetail = '';
  try {
    const dlPromise = page.waitForEvent('download', { timeout: 6000 }).catch(() => null);
    await page.evaluate(() => downloadResultPDF());
    const dl = await dlPromise;
    if (dl) {
      const savePath = await dl.path();
      const size = fs.existsSync(savePath) ? fs.statSync(savePath).size : 0;
      const head = size >= 4 ? fs.readFileSync(savePath).slice(0, 5).toString('ascii') : '';
      pdfOk = size > 1000 && head === '%PDF-';
      pdfDetail = `file=${dl.suggestedFilename()}, size=${size} bytes, header=${head}`;
    }
  } catch (e) { pdfDetail = e.message; }
  check('Real PDF scorecard download (%PDF header & non-empty)', pdfOk, pdfDetail);

  // 3. Complete Tamil99 test -> Result -> History populated
  await page.evaluate(() => { backToConfig(); setLanguage('ta'); startTest('parallel'); });
  await page.waitForTimeout(300);
  await page.type('#typingArea', 'hhf hq hh ');
  await page.evaluate(() => submitTest(false));
  await page.waitForTimeout(450);
  check('Tamil99 typing complete flow', await page.evaluate(() => document.getElementById('screen-results').classList.contains('active')));

  await page.evaluate(() => { backToConfig(); switchTab('history'); });
  await page.waitForTimeout(350);
  const histBadge = await page.$eval('#historyCountBadge', el => el.textContent.trim());
  const histRows = await page.evaluate(() => document.querySelectorAll('#historyListContainer .rr-row').length);
  check('History tab displays saved results', histRows >= 2, `badge="${histBadge}", rows=${histRows}`);

  // 4. COA 50-Mark Exam
  await page.evaluate(() => switchTab('speed'));
  await page.waitForTimeout(200);
  const coaSelId = await page.evaluate(() => Array.from(document.querySelectorAll('select option')).find(o => o.value === 'coa')?.parentElement.id);
  await page.selectOption(`#${coaSelId}`, 'coa');
  await page.evaluate(() => { setLanguage('en'); startTest('parallel'); });
  await page.waitForTimeout(250);
  await page.type('#typingArea', 'Computer office automation ');
  await page.evaluate(() => submitTest(false));
  await page.waitForTimeout(400);
  check('COA 50-Mark Typing Exam flow', await page.evaluate(() => document.getElementById('screen-results').innerText.includes('50')));
  await page.evaluate(() => backToConfig());
  await page.waitForTimeout(200);

  // 5. All 3 Games in Games Arena
  await page.evaluate(() => showScreen('screen-games-hub'));
  await page.waitForTimeout(250);
  for (const g of ['bubble', 'falling', 'word_typing']) {
    await page.evaluate((id) => launchGame(id), g);
    await page.waitForTimeout(500);
    const activeOk = await page.evaluate(() => document.getElementById('screen-games').classList.contains('active'));
    await page.keyboard.type('asdf ');
    await page.waitForTimeout(250);
    await page.click('#btnGameSubmit');
    await page.waitForTimeout(300);
    const overShown = await page.evaluate(() => {
      const m = document.getElementById('gameOverModal');
      return m && (m.classList.contains('show') || getComputedStyle(m).display !== 'none');
    });
    await page.evaluate(() => quitGame());
    await page.waitForTimeout(200);
    check(`Game '${g}' launch, keyboard input, submitGame & gameOverModal`, activeOk && overShown);
  }
  await page.evaluate(() => exitGames());
  await page.waitForTimeout(200);

  // 6. Web Admin Portal (/admin/login & /admin) smoke check in same browser
  const adminPage = await context.newPage();
  const adminErrors = [];
  adminPage.on('pageerror', err => adminErrors.push(err.message));
  await adminPage.goto(`http://127.0.0.1:${port}/admin/login`, { waitUntil: 'domcontentloaded' });
  await adminPage.waitForTimeout(400);
  const adminTitle = await adminPage.title();
  const adminHasLogin = await adminPage.evaluate(() => document.body.innerText.length > 50);
  check('Admin Web Portal (/admin/login) loads cleanly with zero page errors', adminHasLogin && adminErrors.length === 0, `title="${adminTitle}"`);
  await adminPage.close();

  // 7. Google Auth Fix Checks (Native fallback guard + Logout calls FirebaseService.signOut)
  const nativeGuardResult = await page.evaluate(async () => {
    window.TYPING_API_BASE = 'https://typing-thalaiva-backend.onrender.com';
    const origCap = window.Capacitor;
    window.Capacitor = { isNativePlatform: () => true, Plugins: {} };
    let popupCalled = false;
    window.firebase = { apps: [{}], auth: () => ({ signInWithPopup: () => { popupCalled = true; } }) };
    let errMsg = '';
    try { await window.FirebaseService.signInWithGoogle(); }
    catch (e) { errMsg = e.message; }
    window.Capacitor = origCap;
    return { popupCalled, errMsg };
  });
  check('Fix G-1: Native Android with missing plugin does NOT open Chrome signInWithPopup', !nativeGuardResult.popupCalled && /Native Google Sign-In is unavailable/i.test(nativeGuardResult.errMsg), JSON.stringify(nativeGuardResult));

  const logoutSignOutOk = await page.evaluate(async () => {
    let nativeSignOutCalled = false;
    const origCap = window.Capacitor;
    window.Capacitor = { isNativePlatform: () => true, Plugins: { FirebaseAuthentication: { signOut: async () => { nativeSignOutCalled = true; } } } };
    window.FirebaseService.currentUser = { uid: 'u1', name: 'Test', email: 't@example.com' };
    window.FirebaseService.isGuest = false;
    await window.StudentPortal.logout();
    window.Capacitor = origCap;
    return { nativeSignOutCalled, isGuestAfter: window.FirebaseService.isGuest };
  });
  check('Fix G-2: StudentPortal.logout() invokes FirebaseService & native signOut()', logoutSignOutOk.nativeSignOutCalled && logoutSignOutOk.isGuestAfter, JSON.stringify(logoutSignOutOk));

  const expired401Cleared = await page.evaluate(async () => {
    const origApi = window.StudentPortal.api;
    window.StudentPortal.setToken('expired_jwt_123');
    window.StudentPortal.api = async () => { const e = new Error('Expired'); e.status = 401; throw e; };
    await window.StudentPortal.syncDashboard({ silent: true });
    window.StudentPortal.api = origApi;
    return { tokenAfter: window.StudentPortal.token };
  });
  check('Fix G-3: syncDashboard() clears expired 401 token gracefully', expired401Cleared.tokenAfter === null, JSON.stringify(expired401Cleared));

  const bugG4Rollback = await page.evaluate(async () => {
    const origCap = window.Capacitor;
    const origSignIn = window.FirebaseService.signInWithGoogle;
    const origApi = window.StudentPortal.api;
    const origLoadCfg = window.StudentPortal.loadPublicConfig;
    let nativeSignOutCalled = false;
    let toastMsgs = [];
    const origToast = window.toast;
    window.toast = (m) => { toastMsgs.push(m); };
    window.TYPING_API_BASE = 'https://typing-thalaiva-backend.onrender.com';
    window.Capacitor = {
      isNativePlatform: () => true,
      Plugins: {
        FirebaseAuthentication: {
          signOut: async () => { nativeSignOutCalled = true; }
        }
      }
    };
    window.StudentPortal.setToken(null);
    window.StudentPortal.student = null;
    window.StudentPortal.loadPublicConfig = async () => ({});
    window.FirebaseService.signInWithGoogle = async () => {
      const prof = { uid: 'adm1', name: 'Nishanth', email: 'mail4kvnishanth@gmail.com', role: 'student' };
      window.FirebaseService.currentUser = prof;
      window.FirebaseService.isGuest = false;
      localStorage.setItem('thalaiva_user_profile', JSON.stringify(prof));
      if (typeof window.syncStudentProfileWithAuth === 'function') window.syncStudentProfileWithAuth(prof);
      return { success: true, idToken: 'fake_fb_token_admin', user: prof };
    };
    window.StudentPortal.api = async () => {
      const e = new Error('Administrator accounts cannot authenticate via student login.');
      e.status = 403;
      throw e;
    };
    let caughtErr = '';
    try {
      await window.StudentPortal.handleGoogleAuth();
    } catch (err) {
      caughtErr = err.message;
    }
    const profileText = (document.body.innerText || '').slice(0, 4000);
    const storedProfile = localStorage.getItem('thalaiva_user_profile');
    const isGuestAfter = window.FirebaseService.isGuest;
    const currentUserAfter = window.FirebaseService.currentUser;
    window.Capacitor = origCap;
    window.FirebaseService.signInWithGoogle = origSignIn;
    window.StudentPortal.api = origApi;
    window.StudentPortal.loadPublicConfig = origLoadCfg;
    window.toast = origToast;
    return {
      caughtErr,
      nativeSignOutCalled,
      isGuestAfter,
      currentUserAfter,
      storedProfile,
      hasVerifiedBadge: /VERIFIED STUDENT/i.test(profileText),
      loggedOutToastShown: toastMsgs.some(m => /Logged out/i.test(m))
    };
  });
  check(
    'Fix G-4: Backend 403 rejection after native Google Sign-In rolls back Firebase, native Play Services, localStorage & VERIFIED STUDENT UI silently',
    bugG4Rollback.nativeSignOutCalled && bugG4Rollback.isGuestAfter === true && bugG4Rollback.currentUserAfter === null && !bugG4Rollback.storedProfile && !bugG4Rollback.hasVerifiedBadge && !bugG4Rollback.loggedOutToastShown,
    JSON.stringify(bugG4Rollback)
  );

  // Fix Play-Del: StudentPortal.deleteAccount() calls DELETE /api/student/account AND FirebaseService.deleteAccount()
  const playDelCheck = await page.evaluate(async () => {
    const origApi = window.StudentPortal.api;
    const origFbDel = window.FirebaseService.deleteAccount;
    const origLoadCfg = window.StudentPortal.loadPublicConfig;
    let deletedApiCalled = false;
    let fbDeletedCalled = false;
    window.TYPING_API_BASE = 'https://typing-thalaiva-backend.onrender.com';
    window.StudentPortal.loadPublicConfig = async () => ({});
    window.StudentPortal.setToken('dummy_del_jwt');
    window.StudentPortal.api = async (path, opts) => {
      if (path === '/api/student/account' && opts && opts.method === 'DELETE') {
        deletedApiCalled = true;
        return { ok: true };
      }
      return {};
    };
    window.FirebaseService.deleteAccount = async () => {
      fbDeletedCalled = true;
      window.FirebaseService.setGuestState();
    };
    await window.StudentPortal.deleteAccount();
    const tokenAfter = window.StudentPortal.token;
    const isGuestAfter = window.FirebaseService.isGuest;
    window.StudentPortal.api = origApi;
    window.FirebaseService.deleteAccount = origFbDel;
    window.StudentPortal.loadPublicConfig = origLoadCfg;
    return { deletedApiCalled, fbDeletedCalled, tokenAfter, isGuestAfter };
  });
  check(
    'Fix Play-Del: StudentPortal.deleteAccount() deletes backend account (/api/student/account) + Firebase account & clears token',
    playDelCheck.deletedApiCalled && playDelCheck.fbDeletedCalled && !playDelCheck.tokenAfter && playDelCheck.isGuestAfter === true,
    JSON.stringify(playDelCheck)
  );

  check('Zero uncaught JS PageErrors across student flows', errors.length === 0, errors.join(' | '));

  await browser.close();
  server.close();
  const failed = results.filter(r => !r.ok);
  console.log(`\nDEEP_E2E_SUMMARY: ${results.length - failed.length}/${results.length} PASSED`);
  process.exit(failed.length ? 1 : 0);
})();
