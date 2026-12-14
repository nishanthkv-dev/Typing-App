const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function getArgValue(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const hit = process.argv.find(a => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

const ADB = process.env.ADB_PATH
  || (process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe')
    : 'adb');
const ANDROID = process.env.ANDROID_CLI_PATH
  || (process.env.USERPROFILE
    ? path.join(process.env.USERPROFILE, 'AppData', 'AndroidCLI', 'android.exe')
    : 'android');
const SERIAL = process.env.ANDROID_SERIAL || 'emulator-5554';
const PKG = 'in.srikalaimagal.typingthalaiva';
const DEFAULT_OUT_DIR = path.join(os.tmpdir(), 'typing-thalaiva-emu');
const OUT_DIR = path.resolve(getArgValue('--out-dir') || process.env.EMU_OUT_DIR || DEFAULT_OUT_DIR);
fs.mkdirSync(OUT_DIR, { recursive: true });

function adb(args, opts = {}) {
  const res = execFileSync(ADB, ['-s', SERIAL, ...args], {
    encoding: 'utf8',
    timeout: opts.timeout || 20000,
    maxBuffer: 10 * 1024 * 1024
  });
  return res.trim();
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function layout(tag = 'tmp') {
  const out = path.join(OUT_DIR, `layout_${tag}.json`);
  const res = spawnSync(ANDROID, ['layout', '--device', SERIAL, '--full', '--flat', '--no-idle', '-o', out], {
    encoding: 'utf8',
    timeout: 25000
  });
  if (res.status !== 0 && !fs.existsSync(out)) {
    throw new Error(`android layout failed: ${res.stderr || res.stdout}`);
  }
  const windows = JSON.parse(fs.readFileSync(out, 'utf8'));
  const nodes = [];
  for (const w of windows) {
    for (const el of (w.content || [])) {
      nodes.push({ windowPkg: w.package, windowTitle: w['window-title'] || '', ...el });
    }
  }
  return { windows, nodes, out };
}

function parseCenter(el) {
  if (!el || !el.center) return null;
  const m = String(el.center).match(/\[(\d+),(\d+)\]/);
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
}

function findNode(nodes, { id, text, textRegex, cls, pkg, includeHidden = false }) {
  return nodes.find(n => {
    if (!includeHidden && (n.hidden || n['off-screen'])) return false;
    if (pkg && n.windowPkg !== pkg) return false;
    if (id && n['resource-id'] !== id) return false;
    if (cls && n.class !== cls) return false;
    if (text && (n.text || '') !== text) return false;
    if (textRegex && !textRegex.test(n.text || '')) return false;
    return true;
  });
}

function tapPoint(x, y) {
  adb(['shell', 'input', 'tap', String(Math.round(x)), String(Math.round(y))]);
}

function tapNode(nodes, query) {
  const n = findNode(nodes, query);
  if (!n) throw new Error(`Element not found for tap: ${JSON.stringify(query)}`);
  const c = parseCenter(n);
  if (!c) throw new Error(`Element missing center bounds: ${JSON.stringify(n)}`);
  tapPoint(c.x, c.y);
  return { node: n, center: c };
}

function waitForNode(query, tag = 'wait', timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const l = layout(tag);
      const n = findNode(l.nodes, query);
      if (n) return { node: n, layout: l };
    } catch (_) {}
    sleep(2200);
  }
  throw new Error(`Timed out waiting for element: ${JSON.stringify(query)}`);
}

function scrollAndTap(query, tag = 'scroll', { minY = 160, maxY = 2180, maxSwipes = 25 } = {}) {
  let prevY = null;
  for (let i = 0; i <= maxSwipes; i++) {
    const l = layout(`${tag}_${i}`);
    const hasBottomNav = Boolean(findNode(l.nodes, { id: 'btnTabSpeed' }));
    const effMaxY = hasBottomNav ? maxY : 2330;
    const n = findNode(l.nodes, query);
    if (n) {
      const c = parseCenter(n);
      if (c && c.y >= minY && (c.y <= effMaxY || prevY === c.y)) {
        tapPoint(c.x, c.y);
        return { node: n, center: c, layout: l };
      }
      prevY = c ? c.y : null;
      if (c && c.y > effMaxY) {
        swipe(540, 1750, 540, 1000, 550);
        sleep(400);
        continue;
      }
      if (c && c.y < minY) {
        swipe(540, 700, 540, 1550, 550);
        sleep(400);
        continue;
      }
    }
    swipe(540, 1750, 540, 1000, 550);
    sleep(400);
  }
  throw new Error(`Element not visible for scrollAndTap: ${JSON.stringify(query)}`);
}

function swipe(x1, y1, x2, y2, durationMs = 450) {
  adb(['shell', 'input', 'swipe', String(x1), String(y1), String(x2), String(y2), String(durationMs)]);
}

function typeText(str) {
  const encoded = String(str).replace(/ /g, '%s');
  adb(['shell', 'input', 'text', encoded]);
}

function keyEvent(code) {
  adb(['shell', 'input', 'keyevent', String(code)]);
}

function hideKeyboard() {
  const ime = adb(['shell', 'dumpsys', 'input_method']);
  if (/mInputShown=true|mShowRequested=true/.test(ime)) {
    keyEvent(4);
    sleep(650);
  }
}

function screenshot(name) {
  const remote = `/sdcard/tt_${name}.png`;
  const local = path.join(OUT_DIR, `${name}.png`);
  adb(['shell', 'screencap', '-p', remote]);
  adb(['pull', remote, local]);
  adb(['shell', 'rm', '-f', remote]);
  return local;
}

function launchFresh() {
  adb(['logcat', '-c']);
  adb(['shell', 'am', 'force-stop', PKG]);
  sleep(1000);
  const out = adb(['shell', 'am', 'start', '-W', '-n', `${PKG}/.MainActivity`], { timeout: 30000 });
  sleep(6000);
  return out;
}

function focusedWindow() {
  return adb(['shell', 'dumpsys', 'window']).split('\n').filter(l => /mCurrentFocus|mFocusedApp/.test(l)).join(' | ');
}

function logcatDump(lines = 120) {
  const raw = adb(['logcat', '-d', '-s', 'Capacitor', 'FirebaseApp', 'FirebaseAuth', 'GoogleApiManager', 'GoogleAuthProviderHandler', 'Chromium', 'chromium', 'AndroidRuntime', 'System.err', 'CapacitorConsole']);
  return raw.split('\n').slice(-lines).join('\n');
}

module.exports = {
  ADB, ANDROID, SERIAL, PKG, OUT_DIR,
  adb, sleep, layout, parseCenter, findNode, waitForNode, tapPoint, tapNode, scrollAndTap, swipe, typeText, keyEvent, hideKeyboard, screenshot, launchFresh, focusedWindow, logcatDump
};
