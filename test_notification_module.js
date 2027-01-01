/**
 * Typing Thalaiva — Notification System Automated Test Suite
 * Powered by K V N Techno Labs | Sri Kalaimagal Institute
 */

const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

let passedTests = 0;
let totalTests = 0;

function assert(cond, name) {
  totalTests++;
  if (cond) {
    passedTests++;
    console.log(`  [PASS] ${name}`);
  } else {
    console.error(`  [FAIL] ${name}`);
    process.exitCode = 1;
  }
}

async function runNotificationTests() {
  console.log('======================================================================');
  console.log('   TYPING THALAIVA — NOTIFICATION ENGINE AUTOMATED TEST SUITE        ');
  console.log('======================================================================\n');

  const html = fs.readFileSync(path.join(__dirname, 'www/index.html'), 'utf8');
  const notifJs = fs.readFileSync(path.join(__dirname, 'www/js/notification_service.js'), 'utf8');

  // Setup simulated Capacitor & LocalNotifications plugin
  let scheduledNativeCalls = [];
  let cancelledNativeCalls = [];
  let createdChannels = [];
  let registeredListeners = {};
  let permissionState = 'granted';
  let requestPermissionCalls = 0;

  const dom = new JSDOM(html, {
    url: 'https://localhost/',
    runScripts: 'dangerously',
    resources: 'usable'
  });

  const { window } = dom;
  global.window = window;
  global.document = window.document;

  // Mock Capacitor
  window.Capacitor = {
    isPluginAvailable(name) {
      return name === 'LocalNotifications' || name === 'App' || name === 'Haptics';
    },
    Plugins: {
      LocalNotifications: {
        async createChannel(channel) {
          createdChannels.push(channel);
          return channel;
        },
        async checkPermissions() {
          return { display: permissionState };
        },
        async requestPermissions() {
          requestPermissionCalls++;
          return { display: permissionState };
        },
        async schedule(options) {
          scheduledNativeCalls.push(options);
          return options;
        },
        async cancel(options) {
          cancelledNativeCalls.push(options);
          return options;
        },
        addListener(evt, cb) {
          registeredListeners[evt] = cb;
        }
      },
      App: {
        addListener(evt, cb) {}
      },
      Haptics: {
        async impact() {}
      }
    }
  };

  // Mock window.storage
  const mockStore = {};
  window.storage = {
    async get(k) { return mockStore[k] ? { key: k, value: mockStore[k] } : null; },
    async set(k, v) { mockStore[k] = v; return { key: k, value: v }; },
    async delete(k) { delete mockStore[k]; return { key: k, deleted: true }; }
  };

  // Capture toasts
  const toasts = [];
  window.toast = (msg) => toasts.push(msg);

  // Execute notification service in DOM context
  window.eval(notifJs);

  console.log('--- TEST SUITE 1: DOM ELEMENTS & FORBIDDEN LEGACY IDS ---');
  assert(typeof window.NotificationService !== 'undefined', 'NotificationService is defined and mounted on window');
  assert(!!window.document.getElementById('btnNotifCenter'), 'Notification Bell button (#btnNotifCenter) exists in header');
  assert(!!window.document.getElementById('hdrNotifBadge'), 'Header notification badge (#hdrNotifBadge) exists in DOM');
  assert(!!window.document.getElementById('notifCenterModal'), 'Notification Center modal (#notifCenterModal) exists in DOM');
  assert(!!window.document.getElementById('notifCenterList'), 'Notification list container (#notifCenterList) exists in modal');
  assert(!window.document.getElementById('chkDailyReminder'), 'Daily reminder checkbox (#chkDailyReminder) removed from Profile');
  assert(!window.document.getElementById('selReminderTime'), 'Reminder time selector (#selReminderTime) removed from Profile');
  assert(!window.document.getElementById('chkExamAlerts'), 'Exam alerts checkbox (#chkExamAlerts) removed from Profile');
  assert(!window.document.getElementById('chkWeakKeyAlerts'), 'Weak key alerts checkbox (#chkWeakKeyAlerts) removed from Profile');
  assert(!window.document.getElementById('lblNotifStatusBadge'), 'Notification status badge (#lblNotifStatusBadge) removed from Profile');

  console.log('\n--- TEST SUITE 2: NOTIFICATION ENGINE INITIALIZATION ---');
  await window.NotificationService.init();
  assert(window.NotificationService.isNative === true, 'Detected native Capacitor environment with LocalNotifications');
  assert(createdChannels.length >= 1, 'Native high-priority notification channel created');
  assert(createdChannels[0].id === 'typing_thalaiva_alerts', 'Channel ID is typing_thalaiva_alerts');
  assert(createdChannels[0].importance === 5, 'Channel importance is HIGH (5)');
  assert(window.NotificationService.items.length >= 3, 'Initial institute announcements seeded on install');
  assert(window.NotificationService.items[0].read === false, 'Seeded notifications are initially unread');
  assert(typeof registeredListeners.localNotificationActionPerformed === 'function', 'Tap listener registered once on init');
  assert(requestPermissionCalls === 0, 'init() checks permissions silently without prompting');

  console.log('\n--- TEST SUITE 3: BADGE & UNREAD COUNT TRACKING ---');
  const badgeEl = window.document.getElementById('hdrNotifBadge');
  assert(badgeEl.style.display !== 'none', 'Header badge visible for unread notifications');
  const unreadBefore = window.NotificationService.items.filter(i => !i.read).length;
  assert(parseInt(badgeEl.textContent, 10) === unreadBefore, `Badge count matches unread items count (${unreadBefore})`);

  console.log('\n--- TEST SUITE 4: CORE DISPATCH & NATIVE SCHEDULING ---');
  const initialScheduledCount = scheduledNativeCalls.length;
  await window.NotificationService.send({
    title: 'Test Exam Alert',
    body: 'DoTE Typewriting Senior Grade exam practice ready.',
    category: 'practice'
  });

  assert(scheduledNativeCalls.length === initialScheduledCount + 1, 'LocalNotifications.schedule called natively');
  const lastScheduled = scheduledNativeCalls[scheduledNativeCalls.length - 1].notifications[0];
  assert(lastScheduled.title === 'Test Exam Alert', 'Native notification title matches payload');
  assert(lastScheduled.channelId === 'typing_thalaiva_alerts', 'Native notification uses dedicated channel');
  assert(lastScheduled.smallIcon === 'ic_stat_typing_thalaiva', 'Native notification uses monochrome smallIcon');
  assert(window.NotificationService.items[0].title === 'Test Exam Alert', 'Item logged at head of in-app notification list');

  console.log('\n--- TEST SUITE 5: LIVE TEST NOTIFICATION & PERMISSION GUARD ---');
  const okTest = await window.NotificationService.sendTestNotification();
  assert(okTest === true, 'sendTestNotification() returns true when granted');
  assert(window.NotificationService.items[0].title.includes('Typing Thalaiva 🔔'), 'sendTestNotification() creates test item');

  const callsBeforeDelay = scheduledNativeCalls.length;
  await window.NotificationService.sendTestNotification({ delaySeconds: 5 });
  const delayedNotif = scheduledNativeCalls[scheduledNativeCalls.length - 1].notifications[0];
  assert(scheduledNativeCalls.length === callsBeforeDelay + 1, 'Delayed test notification scheduled natively');
  assert(delayedNotif.schedule && delayedNotif.schedule.at instanceof window.Date && delayedNotif.schedule.allowWhileIdle === true, 'Delayed test uses future Date + allowWhileIdle');

  // Denied permission honesty test
  permissionState = 'denied';
  window.NotificationService.hasPermission = false;
  const deniedCallsBefore = scheduledNativeCalls.length;
  const deniedResult = await window.NotificationService.sendTestNotification();
  assert(deniedResult === false, 'sendTestNotification() returns false when permission denied');
  assert(scheduledNativeCalls.length === deniedCallsBefore, 'No native schedule call attempted when permission denied');
  assert(toasts[toasts.length - 1].includes('blocked'), 'Honest warning toast emitted when permission denied');

  permissionState = 'granted';
  window.NotificationService.hasPermission = true;

  console.log('\n--- TEST SUITE 6: EXAM, STREAK, PB & WEAK KEY ALERTS ---');
  await window.NotificationService.notifyTestResult(97.5, 100, 48, 98);
  assert(window.NotificationService.items[0].title.includes('DoTE Exam Practice Passed'), 'notifyTestResult() generates passed alert');
  assert(window.NotificationService.items[0].body.includes('97.5/100 marks'), 'Result alert includes marks');

  const toastsBeforeSuppress = toasts.length;
  await window.NotificationService.notifyWeakKeys(['a', 's'], { suppressToast: true });
  assert(toasts.length === toastsBeforeSuppress, 'suppressToast prevents overlapping toast on Results screen');

  await window.NotificationService.notifyGamePB('Bubble Word Challenge', 320, 96);
  assert(window.NotificationService.items[0].title.includes('New Personal Best'), 'notifyGamePB() generates record alert');

  await window.NotificationService.notifyStreak(5);
  assert(window.NotificationService.items[0].title.includes('5-Day Practice Streak'), 'notifyStreak() generates streak alert');

  await window.NotificationService.notifyWeakKeys(['k', 'g', 'b']);
  assert(window.NotificationService.items[0].title.includes('Target Weak Keys'), 'notifyWeakKeys() generates weak key alert');
  assert(window.NotificationService.items[0].body.includes("'k', 'g', 'b'"), 'Weak key alert lists mistyped keys');

  console.log('\n--- TEST SUITE 7: DUOLINGO-STYLE SMART SCHEDULER (1001–1005) ---');
  // Test at 10:00 AM local time, not completed today, morning warm-up OFF (default)
  const tenAm = new Date(2027, 0, 15, 10, 0, 0, 0);
  const planDefault = await window.NotificationService.scheduleDailyReminder({ now: tenAm });
  assert(cancelledNativeCalls.length >= 1, 'Previous reminders cancelled before rescheduling');

  const n1001 = planDefault.find(n => n.id === 1001);
  const n1002 = planDefault.find(n => n.id === 1002);
  const n1003 = planDefault.find(n => n.id === 1003);
  const n1004 = planDefault.find(n => n.id === 1004);
  const n1005 = planDefault.find(n => n.id === 1005);

  assert(!!n1001 && n1001.schedule.repeats === true, '1001 Daily Drill scheduled repeating');
  assert(n1001.schedule.on.hour === 18 && n1001.schedule.on.minute === 30, '1001 defaults to 18:30 (6:30 PM)');
  assert(n1001.schedule.every === undefined, '1001 does NOT pass `every` alongside `on` (N1 fix)');
  assert(n1001.schedule.allowWhileIdle === true, '1001 sets allowWhileIdle: true (N4 fix)');
  assert(n1001.smallIcon === 'ic_stat_typing_thalaiva', '1001 uses ic_stat_typing_thalaiva (N3 fix)');
  assert(!n1002, '1002 Morning Warm-Up is OFF by default');
  assert(!!n1003 && n1003.schedule.at.getDate() === 15 && n1003.schedule.at.getHours() === 21 && n1003.schedule.at.getMinutes() === 15, '1003 Streak Saver set for today 21:15 when 0 completed');
  assert(n1003.title.includes('Start your streak tonight') && n1003.body.includes('Day 1'), '1003 uses Day 1 copy when streak is 0');
  assert(!!n1004 && Math.round((n1004.schedule.at - tenAm) / 3600000) === 48, '1004 Inactive nudge scheduled for +48h');
  assert(!!n1005 && Math.round((n1005.schedule.at - tenAm) / 3600000) === 120, '1005 Inactive nudge scheduled for +120h (5d)');
  assert(!JSON.stringify(planDefault).toLowerCase().includes('thinking about typing'), 'Legacy flirty copy removed');

  // Enable Morning Warm-Up + Tanglish copy + streak=5
  await window.NotificationService.updatePreferences({ morningWarmup: true, copyLanguage: 'tanglish' });
  const planTanglish = window.NotificationService.getSchedulePlan({ now: tenAm, streakDays: 5 });
  const t1001 = planTanglish.find(n => n.id === 1001);
  const t1002 = planTanglish.find(n => n.id === 1002);
  const t1003 = planTanglish.find(n => n.id === 1003);
  assert(!!t1002 && t1002.schedule.on.hour === 8 && t1002.schedule.on.minute === 0 && t1002.schedule.every === undefined, '1002 Morning Warm-Up scheduled at 08:00 without `every`');
  assert(t1001.body.includes('Tap panni'), 'Tanglish copy applied to 1001 Daily Drill');
  assert(t1003.title.includes('5-day streak safe-aa'), 'Tanglish streak copy uses active streak count');

  // Conflict rule: Daily Drill at 21:00 pushes Streak Saver to tomorrow
  await window.NotificationService.updatePreferences({ reminderTime: '21:00', copyLanguage: 'en', morningWarmup: false });
  const planConflict = window.NotificationService.getSchedulePlan({ now: tenAm });
  assert(planConflict.find(n => n.id === 1003).schedule.at.getDate() === 16, '1003 skipped tonight when daily drill >= 21:00');

  // Record practice complete today -> cancels 1003 tonight & schedules tomorrow 21:15 + resets 48h/5d
  await window.NotificationService.updatePreferences({ reminderTime: '18:30' });
  const cancelCountBeforeComplete = cancelledNativeCalls.length;
  const planAfterComplete = await window.NotificationService.recordPracticeComplete({ now: tenAm });
  assert(cancelledNativeCalls.length > cancelCountBeforeComplete, 'recordPracticeComplete() cancels tonight Streak Saver');
  assert(planAfterComplete.find(n => n.id === 1003).schedule.at.getDate() === 16, 'After completing today, 1003 moves to tomorrow 21:15');
  assert(window.NotificationService.settings.lastCompletedDate === '2027-01-15', 'lastCompletedDate uses local YYYY-MM-DD');

  // Record activity 2h later -> resets 48h/5d nudges
  const noon = new Date(2027, 0, 15, 12, 0, 0, 0);
  const planAfterOpen = await window.NotificationService.recordActivity({ now: noon });
  assert(Math.round((planAfterOpen.find(n => n.id === 1004).schedule.at - noon) / 3600000) === 48, 'recordActivity() resets 48h nudge timer');
  assert(Math.round((planAfterOpen.find(n => n.id === 1005).schedule.at - noon) / 3600000) === 120, 'recordActivity() resets 5d nudge timer');

  console.log('\n--- TEST SUITE 8: ONE-TAP DEEP LINK ROUTING ---');
  await window.NotificationService.recordLastRoute({ lang: 'ta', layout: 'typewriter', grade: 'junior' });
  assert(window.NotificationService.settings.lastRoute.lang === 'ta', 'recordLastRoute() stores lang');
  assert(window.NotificationService.settings.lastRoute.layout === 'typewriter', 'recordLastRoute() stores layout');
  assert(window.NotificationService.settings.lastRoute.grade === 'junior', 'recordLastRoute() stores grade');

  let routedScreen = null;
  let routedTab = null;
  let routedLang = null;
  window.showScreen = (s) => { routedScreen = s; };
  window.switchTab = (t) => { routedTab = t; };
  window.setLanguage = (l) => {
    routedLang = l;
    const sel = window.document.getElementById('selLang');
    if (sel) sel.value = l;
  };
  const routed = window.NotificationService.routeFromNotification({});
  assert(routedScreen === 'screen-config', 'Deep link calls showScreen("screen-config") (N2 fix)');
  assert(routedTab === 'speed', 'Deep link activates speed tab');
  assert(routedLang === 'ta' && routed.layout === 'typewriter' && routed.grade === 'junior', 'Deep link restores last used ta/typewriter/junior');
  assert(window.document.getElementById('selLayout').value === 'typewriter', 'Deep link updates #selLayout');
  assert(window.document.getElementById('selSpeedType').value === 'junior', 'Deep link updates #selSpeedType');

  console.log('\n--- TEST SUITE 9: READ STATE & CLEAR ACTIONS ---');
  const firstId = window.NotificationService.items[0].id;
  await window.NotificationService.markAsRead(firstId);
  assert(window.NotificationService.items[0].read === true, 'markAsRead() sets item.read = true');

  await window.NotificationService.markAllRead();
  assert(window.NotificationService.items.every(i => i.read === true), 'markAllRead() marks all items read');
  assert(badgeEl.style.display === 'none', 'Header badge hidden when all notifications are read');

  await window.NotificationService.clearAll();
  assert(window.NotificationService.items.length === 0, 'clearAll() empties notification list');

  console.log('\n--- TEST SUITE 10: NOTIFICATION CENTER MODAL & PREFERENCES ---');
  const notifModal = window.document.getElementById('notifCenterModal');
  window.NotificationService.openCenter();
  assert(notifModal.style.display === 'flex', 'openCenter() opens modal with display: flex');
  window.NotificationService.closeCenter();
  assert(notifModal.style.display === 'none', 'closeCenter() closes modal with display: none');

  await window.NotificationService.updatePreferences({ reminderTime: '18:00' });
  assert(window.NotificationService.settings.reminderTime === '18:00', 'updatePreferences() updates reminder time to 18:00');

  await window.NotificationService.updatePreferences({ enabled: false });
  assert(window.NotificationService.getSchedulePlan({ now: tenAm }).length === 0, 'Disabling reminders clears schedule plan');

  console.log('\n======================================================================');
  console.log(`   NOTIFICATION ACCEPTANCE RESULTS: ${passedTests}/${totalTests} PASSED`);
  console.log('======================================================================\n');

  if (passedTests === totalTests) {
    process.exit(0);
  } else {
    process.exit(1);
  }
}

runNotificationTests().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
