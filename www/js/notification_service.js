/**
 * Typing Thalaiva — Notification Engine & Smart Reminder Service
 * Powered by K V N Techno Labs | Sri Kalaimagal Institute
 *
 * Supports:
 *  - Native Android Local Notifications via @capacitor/local-notifications
 *  - High-priority notification channel (typing_thalaiva_alerts)
 *  - Clean Android 13+ POST_NOTIFICATIONS runtime permission handling
 *  - Web Notification API & in-app toast fallback for browsers/JSDOM
 *  - Duolingo-style smart schedules (max 1-2/day, English & Tanglish copy):
 *      * 1001: Daily Drill (default 18:30, repeating on { hour, minute })
 *      * 1002: Optional Morning Warm-Up (08:00, default OFF)
 *      * 1003: Streak Saver (21:15 one-shot, auto-canceled on completion today)
 *      * 1004: 48h Inactive Nudge (one-shot, reset on open/resume/practice)
 *      * 1005: 5d Inactive Nudge (one-shot, reset on open/resume/practice)
 *  - One-tap deep link routing to last used lang / layout / grade
 *  - In-App Notification Center & Floating Toast Alerts
 */

const NOTIF_IDS = {
  DAILY_DRILL: 1001,
  MORNING_WARMUP: 1002,
  STREAK_SAVER: 1003,
  INACTIVE_48H: 1004,
  INACTIVE_5D: 1005
};

const ALL_MANAGED_IDS = [
  NOTIF_IDS.DAILY_DRILL,
  NOTIF_IDS.MORNING_WARMUP,
  NOTIF_IDS.STREAK_SAVER,
  NOTIF_IDS.INACTIVE_48H,
  NOTIF_IDS.INACTIVE_5D
];

const DEFAULT_SMALL_ICON = 'ic_stat_typing_thalaiva';

function getLocalDateKey(dateObj) {
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj || Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseTimeHHMM(str, fallbackHour, fallbackMinute) {
  const raw = (typeof str === 'string' && /^\d{1,2}:\d{2}$/.test(str.trim())) ? str.trim() : null;
  if (!raw) return { hour: fallbackHour, minute: fallbackMinute };
  const parts = raw.split(':').map(Number);
  const hour = Number.isFinite(parts[0]) && parts[0] >= 0 && parts[0] <= 23 ? parts[0] : fallbackHour;
  const minute = Number.isFinite(parts[1]) && parts[1] >= 0 && parts[1] <= 59 ? parts[1] : fallbackMinute;
  return { hour, minute };
}

function formatTimeHHMM(hour, minute) {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

const NotificationService = {
  isNative: false,
  hasPermission: false,
  channelId: 'typing_thalaiva_alerts',
  smallIcon: DEFAULT_SMALL_ICON,
  actionListenerAttached: false,
  pendingDeepLink: null,
  ids: NOTIF_IDS,

  settings: {
    enabled: true,
    copyLanguage: 'en', // 'en' | 'tanglish'
    reminderTime: '18:30', // default 6:30 PM
    morningWarmup: false,
    morningTime: '08:00',
    streakSaverEnabled: true,
    streakSaverTime: '21:15',
    inactiveNudgesEnabled: true,
    lastActiveAt: null,
    lastCompletedDate: null,
    lastRoute: {
      lang: 'en',
      layout: 'standard',
      grade: 'senior'
    },
    examAlerts: true,
    streakAlerts: true,
    resultAlerts: true,
    weakKeyAlerts: true
  },

  items: [],
  activeFilter: 'all',

  /**
   * Build English / Tanglish copy for smart reminder slots
   */
  getCopy(slot, opts = {}) {
    const lang = (opts.copyLanguage || this.settings.copyLanguage) === 'tanglish' ? 'tanglish' : 'en';
    const streak = Math.max(0, parseInt(opts.streakDays !== undefined ? opts.streakDays : this.getCurrentStreak(), 10) || 0);

    if (slot === 'morning') {
      if (lang === 'tanglish') {
        return {
          title: 'Morning 3-min warm-up ready! ☀️',
          body: 'Day start panradhuku munnadi oru relaxed 3-min General Passage type panni fingers warm-up pannalam!'
        };
      }
      return {
        title: 'Quick 3-min morning warm-up? ☀️',
        body: 'Ease your fingers in with a relaxed 3-minute General Passage before your day starts.'
      };
    }

    if (slot === 'daily') {
      if (lang === 'tanglish') {
        return {
          title: 'Daily typing drill time! ⌨️',
          body: 'Konjam neram practice panna DoTE 45 WPM goal easy-aa varum. Tap panni ippo start pannunga!'
        };
      }
      return {
        title: 'Time for your daily typing drill ⌨️',
        body: 'A short practice brings your DoTE 45 WPM goal closer. Tap to jump right in!'
      };
    }

    if (slot === 'streakSaver') {
      if (streak <= 0) {
        if (lang === 'tanglish') {
          return {
            title: 'Innaiku Day 1 start pannalama? 🌱',
            body: 'Oru 3-min passage podhum Day 1 count aagum. Free-aa irundha tap panni try pannunga.'
          };
        }
        return {
          title: 'Start your streak tonight 🌱',
          body: "Even one 3-minute passage counts as Day 1. No pressure — tap when you're ready."
        };
      }
      if (lang === 'tanglish') {
        return {
          title: `${streak}-day streak safe-aa vechukonga 🔥`,
          body: 'Thoonguradhuku munnadi just 3 mins podhum. Oru quick passage type panni streak-a continue pannunga!'
        };
      }
      return {
        title: `Keep your ${streak}-day streak going 🔥`,
        body: 'Just 3 minutes before bed keeps your rhythm alive. One quick passage is all it takes!'
      };
    }

    if (slot === 'inactive48h') {
      if (lang === 'tanglish') {
        return {
          title: 'Finger rhythm miss aagudha? 👋',
          body: '3 mins practice podhum DoTE speed sharp-aa irukkum. Vittadhu la irundhu continue pannalam!'
        };
      }
      return {
        title: 'Your keyboard misses you 👋',
        body: 'Even 3 minutes keeps your muscle memory sharp for DoTE. Pick up right where you left off.'
      };
    }

    if (slot === 'inactive5d') {
      if (lang === 'tanglish') {
        return {
          title: 'Break edutha paravala, comeback pannalam! 🌱',
          body: 'Oru calm 3-min warm-up oda thirumba start pannunga. Ungaluku fit aagura pace-la poalam!'
        };
      }
      return {
        title: "Fresh start whenever you're ready 🌱",
        body: 'No worries about the break — a calm 3-minute warm-up gets your fingers flowing again.'
      };
    }

    return {
      title: 'Time for your daily typing drill ⌨️',
      body: 'Tap to continue your DoTE typing practice.'
    };
  },

  getCurrentStreak() {
    try {
      const el = typeof document !== 'undefined' ? document.getElementById('hdrStreakVal') : null;
      if (el && el.textContent) {
        const parsed = parseInt(el.textContent, 10);
        if (Number.isFinite(parsed) && parsed >= 0) return parsed;
      }
      if (typeof window !== 'undefined' && typeof window.calculateDailyStreak === 'function' && Array.isArray(window.RECENT_RESULTS_CACHE)) {
        const val = parseInt(window.calculateDailyStreak(window.RECENT_RESULTS_CACHE), 10);
        if (Number.isFinite(val) && val >= 0) return val;
      }
    } catch (e) {}
    return 0;
  },

  normalizeRoute(routeInput) {
    const fallback = (this.settings && this.settings.lastRoute) || {};
    const src = routeInput && typeof routeInput === 'object' ? routeInput : {};
    const rawLang = src.lang || fallback.lang || 'en';
    const lang = rawLang === 'ta' ? 'ta' : 'en';
    let layout = src.layout || fallback.layout || (lang === 'ta' ? 'tamil99' : 'standard');
    if (lang === 'ta') {
      layout = (layout === 'typewriter' || layout === 'tamil99') ? layout : 'tamil99';
    } else {
      layout = 'standard';
    }
    const rawGrade = src.grade || src.speedType || fallback.grade || 'senior';
    const grade = (rawGrade === 'junior' || rawGrade === 'senior') ? rawGrade : 'senior';
    return { lang, layout, grade };
  },

  /**
   * Initialize notification engine on app startup
   */
  async init() {
    try {
      // 1. Detect Capacitor environment
      this.isNative = !!(
        window.Capacitor &&
        window.Capacitor.isPluginAvailable &&
        window.Capacitor.isPluginAvailable('LocalNotifications')
      );

      // 2. Load stored settings & history
      await this.loadState();

      // 3. Setup Native Android Notification Channel & tap listener (silent permission check)
      if (this.isNative) {
        await this.setupNativeChannel();
        await this.checkNativePermission();
      } else if (typeof window !== 'undefined' && 'Notification' in window) {
        this.hasPermission = (Notification.permission === 'granted');
      }

      // 4. Seed initial institute announcements on fresh install
      if (!this.items || this.items.length === 0) {
        this.seedInitialNotifications();
        await this.saveState();
      }

      // 5. Update UI badges, list, and Settings UI if present
      this.updateBadge();
      this.renderList();
      this.loadPreferencesToUI();

      // 6. Track app open activity & refresh smart schedules
      await this.recordActivity({ silent: true });

      // 7. Flush any cold-start notification deep link captured before UI was ready
      if (this.pendingDeepLink) {
        const pending = this.pendingDeepLink;
        this.pendingDeepLink = null;
        this.routeFromNotification(pending);
      }

      console.log('[NotificationService] Initialized successfully. Native:', this.isNative, 'Permission:', this.hasPermission);
    } catch (err) {
      console.warn('[NotificationService] Init error (non-fatal):', err);
    }
  },

  /**
   * Load stored settings & notification history
   */
  async loadState() {
    try {
      let cfgStr = null;
      let listStr = null;
      if (window.storage) {
        const storedCfg = await window.storage.get('app_notifications_config');
        if (storedCfg && storedCfg.value) cfgStr = storedCfg.value;
        const storedList = await window.storage.get('app_notifications_list');
        if (storedList && storedList.value) listStr = storedList.value;
      } else if (typeof localStorage !== 'undefined') {
        cfgStr = localStorage.getItem('app_notifications_config');
        listStr = localStorage.getItem('app_notifications_list');
      }

      if (cfgStr) {
        try {
          const parsed = JSON.parse(cfgStr);
          if (parsed && typeof parsed === 'object') {
            this.settings = Object.assign({}, this.settings, parsed);
            this.settings.lastRoute = this.normalizeRoute(parsed.lastRoute);
            // Migrate legacy default '09:00' only when user never picked copyLanguage/morningWarmup
            if (parsed.copyLanguage !== 'en' && parsed.copyLanguage !== 'tanglish') {
              this.settings.copyLanguage = 'en';
            }
            if (typeof parsed.reminderTime !== 'string' || !/^\d{1,2}:\d{2}$/.test(parsed.reminderTime)) {
              this.settings.reminderTime = '18:30';
            }
            if (typeof parsed.morningWarmup !== 'boolean') {
              this.settings.morningWarmup = false;
            }
          }
        } catch (e) {}
      }

      if (listStr) {
        try {
          const parsedList = JSON.parse(listStr);
          if (Array.isArray(parsedList)) this.items = parsedList;
        } catch (e) {}
      }
    } catch (e) {
      console.warn('[NotificationService] Load state error:', e);
    }
  },

  /**
   * Save settings & notifications list to storage
   */
  async saveState() {
    try {
      const cfgStr = JSON.stringify(this.settings);
      const listStr = JSON.stringify(this.items.slice(0, 50)); // keep last 50
      if (window.storage) {
        await window.storage.set('app_notifications_config', cfgStr);
        await window.storage.set('app_notifications_list', listStr);
      } else if (typeof localStorage !== 'undefined') {
        localStorage.setItem('app_notifications_config', cfgStr);
        localStorage.setItem('app_notifications_list', listStr);
      }
    } catch (e) {
      console.warn('[NotificationService] Save state error:', e);
    }
  },

  /**
   * Setup Android Notification Channel & register action listener once
   */
  async setupNativeChannel() {
    try {
      const { LocalNotifications } = window.Capacitor.Plugins;
      if (!LocalNotifications) return;

      if (typeof LocalNotifications.createChannel === 'function') {
        await LocalNotifications.createChannel({
          id: this.channelId,
          name: 'Practice & Exam Alerts',
          description: 'Daily practice reminders, streak updates, and DoTE exam alerts',
          importance: 5, // IMPORTANCE_HIGH
          visibility: 1, // VISIBILITY_PUBLIC
          vibration: true,
          sound: 'default'
        });
      }

      if (!this.actionListenerAttached && typeof LocalNotifications.addListener === 'function') {
        this.actionListenerAttached = true;
        LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
          console.log('[NotificationService] Notification clicked:', event);
          this.handleNotificationTap(event);
        });
      }
    } catch (e) {
      console.warn('[NotificationService] setupNativeChannel error:', e);
    }
  },

  handleNotificationTap(event) {
    const notif = event && event.notification ? event.notification : event;
    const extra = (notif && notif.extra && typeof notif.extra === 'object') ? notif.extra : {};
    const ready = (
      typeof document !== 'undefined' &&
      document.getElementById('screen-config') &&
      typeof window.showScreen === 'function'
    );
    if (!ready) {
      this.pendingDeepLink = extra;
      return false;
    }
    return this.routeFromNotification(extra);
  },

  /**
   * One-tap deep link: routes directly to Studio with last used lang / layout / grade
   */
  routeFromNotification(extra = {}) {
    try {
      const hasDOM = typeof document !== 'undefined' && !!document.getElementById('screen-config');
      if (!hasDOM) {
        this.pendingDeepLink = extra || {};
        return false;
      }

      const route = this.normalizeRoute(extra && typeof extra === 'object' ? extra : {});

      if (typeof window.showScreen === 'function') {
        window.showScreen('screen-config');
      }
      if (typeof window.switchTab === 'function') {
        window.switchTab('speed');
      }

      if (typeof window.setLanguage === 'function') {
        window.setLanguage(route.lang);
      } else {
        const selLang = document.getElementById('selLang');
        if (selLang) selLang.value = route.lang;
      }

      const selLayout = document.getElementById('selLayout');
      if (selLayout && route.lang === 'ta') {
        selLayout.value = route.layout;
      }

      const selGrade = document.getElementById('selSpeedType');
      if (selGrade) {
        selGrade.value = route.grade;
        try { selGrade.dispatchEvent(new Event('change')); } catch (e) {}
      }

      if (typeof window.populatePassageDropdown === 'function') {
        window.populatePassageDropdown();
      }
      if (typeof window.readConfig === 'function') {
        window.readConfig();
      }
      if (typeof window.syncContinueCard === 'function') {
        window.syncContinueCard();
      }

      const deck = document.querySelector('.launch-card-deck');
      if (deck && typeof deck.scrollIntoView === 'function') {
        try { deck.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
      }

      return route;
    } catch (e) {
      console.warn('[NotificationService] routeFromNotification error:', e);
      return false;
    }
  },

  /**
   * Check native permission status silently (does NOT prompt)
   */
  async checkNativePermission() {
    try {
      const { LocalNotifications } = window.Capacitor.Plugins;
      if (LocalNotifications && LocalNotifications.checkPermissions) {
        const status = await LocalNotifications.checkPermissions();
        this.hasPermission = (status && status.display === 'granted');
      }
    } catch (e) {
      this.hasPermission = false;
    }
    this.updatePermissionStatusUI();
    return this.hasPermission;
  },

  /**
   * Request user permission for notifications (both Native Android 13+ & Web)
   */
  async requestPermission() {
    if (this.isNative) {
      try {
        const { LocalNotifications } = window.Capacitor.Plugins;
        if (!LocalNotifications || !LocalNotifications.requestPermissions) {
          this.hasPermission = false;
        } else {
          const res = await LocalNotifications.requestPermissions();
          this.hasPermission = (res && res.display === 'granted');
        }
      } catch (e) {
        console.warn('[NotificationService] Native permission request failed:', e);
        this.hasPermission = false;
      }
    } else if (typeof window !== 'undefined' && 'Notification' in window && typeof Notification.requestPermission === 'function') {
      try {
        const res = await Notification.requestPermission();
        this.hasPermission = (res === 'granted');
      } catch (e) {
        console.warn('[NotificationService] Web permission request failed:', e);
        this.hasPermission = false;
      }
    } else {
      this.hasPermission = false;
    }
    this.updatePermissionStatusUI();
    return this.hasPermission;
  },

  /**
   * Persist last used lang/layout/grade for one-tap notification deep linking
   */
  async recordLastRoute(route = {}) {
    try {
      const merged = {
        lang: route.lang !== undefined ? route.lang : this.settings.lastRoute.lang,
        layout: route.layout !== undefined ? route.layout : this.settings.lastRoute.layout,
        grade: (route.grade || route.speedType) !== undefined ? (route.grade || route.speedType) : this.settings.lastRoute.grade
      };
      this.settings.lastRoute = this.normalizeRoute(merged);
      await this.saveState();
      return this.settings.lastRoute;
    } catch (e) {
      console.warn('[NotificationService] recordLastRoute error:', e);
      return this.settings.lastRoute;
    }
  },

  /**
   * Record app open/resume activity; resets 48h & 5d inactive nudges and refreshes smart schedule
   */
  async recordActivity(opts = {}) {
    const now = opts.now ? new Date(opts.now) : new Date();
    this.settings.lastActiveAt = now.toISOString();
    await this.saveState();
    if (this.settings.enabled) {
      return await this.scheduleDailyReminder({ now });
    }
    return this.getSchedulePlan({ now });
  },

  /**
   * Record completion of a typing test/passage/drill today; cancels tonight's Streak Saver
   * and resets 48h & 5d inactive nudges.
   */
  async recordPracticeComplete(opts = {}) {
    const now = opts.now ? new Date(opts.now) : new Date();
    this.settings.lastActiveAt = now.toISOString();
    this.settings.lastCompletedDate = getLocalDateKey(now);
    await this.saveState();

    if (this.isNative) {
      try {
        const { LocalNotifications } = window.Capacitor.Plugins;
        if (LocalNotifications && LocalNotifications.cancel) {
          await LocalNotifications.cancel({
            notifications: [{ id: NOTIF_IDS.STREAK_SAVER }]
          });
        }
      } catch (e) {
        console.warn('[NotificationService] cancel Streak Saver error:', e);
      }
    }

    if (this.settings.enabled) {
      return await this.scheduleDailyReminder({ now });
    }
    return this.getSchedulePlan({ now });
  },

  /**
   * Deterministic planner returning exact native notification payloads for IDs 1001–1005.
   * Respects max 1–2/day cap, completed-today check, NO `every` field alongside `on`,
   * `allowWhileIdle: true`, and `smallIcon: 'ic_stat_typing_thalaiva'`.
   */
  getSchedulePlan(opts = {}) {
    const now = opts.now ? new Date(opts.now) : new Date();
    if (!this.settings.enabled) return [];

    const notifications = [];
    const route = this.normalizeRoute(this.settings.lastRoute);
    const todayKey = getLocalDateKey(now);
    const completedToday = (this.settings.lastCompletedDate === todayKey);

    const dailyTime = parseTimeHHMM(this.settings.reminderTime, 18, 30);
    const morningTime = parseTimeHHMM(this.settings.morningTime, 8, 0);
    const streakTime = parseTimeHHMM(this.settings.streakSaverTime, 21, 15);

    const baseNotification = (id, copy, slot, schedule) => ({
      id,
      title: copy.title,
      body: copy.body,
      channelId: this.channelId,
      smallIcon: this.smallIcon,
      sound: 'default',
      extra: {
        slot,
        lang: route.lang,
        layout: route.layout,
        grade: route.grade
      },
      schedule
    });

    // 1001: Daily Drill (default 18:30, repeating on { hour, minute } — NEVER pass `every`)
    notifications.push(
      baseNotification(
        NOTIF_IDS.DAILY_DRILL,
        this.getCopy('daily'),
        'daily',
        {
          on: { hour: dailyTime.hour, minute: dailyTime.minute },
          repeats: true,
          allowWhileIdle: true
        }
      )
    );

    // 1002: Optional Morning Warm-Up (08:00, default OFF — NEVER pass `every`)
    if (this.settings.morningWarmup) {
      notifications.push(
        baseNotification(
          NOTIF_IDS.MORNING_WARMUP,
          this.getCopy('morning'),
          'morning',
          {
            on: { hour: morningTime.hour, minute: morningTime.minute },
            repeats: true,
            allowWhileIdle: true
          }
        )
      );
    }

    // 1003: Streak Saver (21:15 one-shot `at`)
    // Auto-skipped tonight if completed today OR daily drill is after 21:00 or within 30 min of 21:15
    if (this.settings.streakSaverEnabled !== false) {
      const dailyTotalMin = dailyTime.hour * 60 + dailyTime.minute;
      const streakTotalMin = streakTime.hour * 60 + streakTime.minute;
      const dailyConflictsWithStreak = (dailyTotalMin >= 21 * 60) || (Math.abs(dailyTotalMin - streakTotalMin) <= 30);

      const streakAt = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        streakTime.hour,
        streakTime.minute,
        0,
        0
      );

      if (completedToday || streakAt.getTime() <= now.getTime() || dailyConflictsWithStreak) {
        streakAt.setDate(streakAt.getDate() + 1);
      }

      notifications.push(
        baseNotification(
          NOTIF_IDS.STREAK_SAVER,
          this.getCopy('streakSaver', { streakDays: opts.streakDays }),
          'streakSaver',
          {
            at: streakAt,
            allowWhileIdle: true
          }
        )
      );
    }

    // 1004 & 1005: Inactive nudges (48h & 5d from lastActiveAt/now)
    if (this.settings.inactiveNudgesEnabled !== false) {
      const at48h = new Date(now.getTime() + 48 * 60 * 60 * 1000);
      const at5d = new Date(now.getTime() + 120 * 60 * 60 * 1000);

      notifications.push(
        baseNotification(
          NOTIF_IDS.INACTIVE_48H,
          this.getCopy('inactive48h'),
          'inactive48h',
          {
            at: at48h,
            allowWhileIdle: true
          }
        )
      );

      notifications.push(
        baseNotification(
          NOTIF_IDS.INACTIVE_5D,
          this.getCopy('inactive5d'),
          'inactive5d',
          {
            at: at5d,
            allowWhileIdle: true
          }
        )
      );
    }

    return notifications;
  },

  /**
   * Cancel all managed smart reminder IDs (1001–1005)
   */
  async cancelAllReminders() {
    if (!this.isNative) return;
    try {
      const { LocalNotifications } = window.Capacitor.Plugins;
      if (LocalNotifications && LocalNotifications.cancel) {
        await LocalNotifications.cancel({
          notifications: ALL_MANAGED_IDS.map(id => ({ id }))
        });
      }
    } catch (e) {
      console.warn('[NotificationService] cancelAllReminders error:', e);
    }
  },

  /**
   * Schedule smart reminders (respects permission guard — never rejects silently when denied)
   */
  async scheduleDailyReminder(opts = {}) {
    const plan = this.getSchedulePlan(opts);
    if (!this.isNative) return plan;

    const { LocalNotifications } = window.Capacitor.Plugins;
    if (!LocalNotifications) return plan;

    try {
      await this.cancelAllReminders();

      if (!this.settings.enabled || plan.length === 0) {
        return [];
      }

      if (!this.hasPermission) {
        console.log('[NotificationService] Skipping native schedule: notification permission not granted.');
        return [];
      }

      await LocalNotifications.schedule({ notifications: plan });
      console.log(`[NotificationService] Scheduled ${plan.length} smart reminder(s) (daily ${this.settings.reminderTime}, lang=${this.settings.copyLanguage})`);
      return plan;
    } catch (e) {
      console.warn('[NotificationService] Daily reminder scheduling error:', e);
      return [];
    }
  },

  /**
   * Core dispatch function: logs to in-app center, sends native/web if permitted
   */
  async send({ id, title, body, category = 'practice', scheduleAt = null, extra = {}, suppressToast = false }) {
    const notifId = id || Math.floor(Date.now() % 1000000);
    const route = this.normalizeRoute(extra);
    const mergedExtra = Object.assign({ lang: route.lang, layout: route.layout, grade: route.grade }, extra);
    const item = {
      id: notifId,
      title: title,
      body: body,
      category: category,
      timestamp: new Date().toISOString(),
      read: false
    };

    // 1. Prepend to In-App Notification Center
    this.items.unshift(item);
    if (this.items.length > 50) this.items.pop();
    await this.saveState();
    this.updateBadge();
    this.renderList();

    // 2. Dispatch Native Android Notification
    let nativeSent = false;
    if (this.isNative) {
      try {
        const { LocalNotifications } = window.Capacitor.Plugins;
        if (!this.hasPermission) {
          console.log('[NotificationService] Native notification skipped: permission not granted.');
        } else {
          const payload = {
            id: notifId,
            title: title,
            body: body,
            channelId: this.channelId,
            smallIcon: this.smallIcon,
            sound: 'default',
            extra: mergedExtra
          };

          if (scheduleAt) {
            payload.schedule = { at: scheduleAt, allowWhileIdle: true };
          }

          await LocalNotifications.schedule({
            notifications: [payload]
          });
          nativeSent = true;
        }
      } catch (e) {
        console.warn('[NotificationService] Native schedule error:', e);
      }
    }

    // 3. Fallback to Web Notification API (Browser / Desktop)
    if (!nativeSent && !scheduleAt && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, {
          body: body,
          icon: 'data:image/svg+xml;utf8,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"%3E%3Crect width="64" height="64" rx="14" fill="%232563eb"/%3E%3Cpath d="M16 20h32M16 28h32M16 36h32M20 44h24" stroke="%23fff" stroke-width="4" stroke-linecap="round"/%3E%3C/svg%3E'
        });
      } catch (e) {}
    }

    // 4. In-App Floating Toast
    if (!scheduleAt && !suppressToast && typeof window.toast === 'function') {
      window.toast(`🔔 ${title}`);
    }

    return this.isNative ? nativeSent : true;
  },

  /**
   * Immediate or delayed Test Notification for live Moto verification
   */
  async sendTestNotification(opts = {}) {
    const delaySeconds = Math.max(0, parseInt(opts && opts.delaySeconds ? opts.delaySeconds : 0, 10) || 0);
    const granted = await this.requestPermission();
    const copyLang = (opts && opts.copyLanguage) || this.settings.copyLanguage;
    const isTanglish = copyLang === 'tanglish';
    const body = isTanglish
      ? 'Notifications active-aa iruku! Daily practice drill & streak alerts ready.'
      : 'Notifications are active! You are all set for daily practice reminders and DoTE exam alerts.';

    if (this.isNative && !granted) {
      if (typeof window.toast === 'function') {
        window.toast('⚠️ Notifications blocked. Enable them in Android App Settings.');
      }
      this.updatePermissionStatusUI();
      return false;
    }

    const scheduleAt = delaySeconds > 0 ? new Date(Date.now() + delaySeconds * 1000) : null;
    const route = this.normalizeRoute(this.settings.lastRoute);
    const sent = await this.send({
      title: 'Typing Thalaiva 🔔',
      body: body,
      category: 'system',
      scheduleAt: scheduleAt,
      extra: { slot: 'test', lang: route.lang, layout: route.layout, grade: route.grade }
    });

    if (delaySeconds > 0 && sent && typeof window.toast === 'function') {
      window.toast(`⏰ Test notification scheduled in ${delaySeconds}s — lock or switch apps!`);
    }
    return sent;
  },

  /**
   * Notify when a typing speed test is completed
   */
  async notifyTestResult(marks, maxMarks, netWpm, accuracy, opts = {}) {
    if (!this.settings.resultAlerts) return;
    const isPassing = marks >= +(maxMarks * 0.6).toFixed(1);
    const title = isPassing ? '🏆 DoTE Exam Practice Passed!' : '🎯 Practice Test Completed';
    const body = `Net Speed: ${netWpm} WPM | Accuracy: ${accuracy}% | Score: ${marks}/${maxMarks} marks.`;
    await this.send({
      title: title,
      body: body,
      category: 'results',
      suppressToast: !!opts.suppressToast
    });
  },

  /**
   * Notify when arcade game personal best record is broken
   */
  async notifyGamePB(gameName, score, accuracy) {
    if (!this.settings.resultAlerts) return;
    await this.send({
      title: '🚀 New Personal Best Record!',
      body: `You scored ${score} pts (${accuracy}% accuracy) in ${gameName}! Hall of Legends updated.`,
      category: 'games'
    });
  },

  /**
   * Notify when a practice streak increases
   */
  async notifyStreak(streakDays) {
    if (!this.settings.streakAlerts || streakDays < 1) return;
    await this.send({
      title: `🔥 ${streakDays}-Day Practice Streak!`,
      body: `Consistency builds champions! Complete a 10-minute speed test today to keep it burning.`,
      category: 'streak'
    });
  },

  /**
   * Notify student about their weak keys to target in drills
   */
  async notifyWeakKeys(weakKeysArray, opts = {}) {
    if (!this.settings.weakKeyAlerts || !weakKeysArray || weakKeysArray.length === 0) return;
    const topKeys = weakKeysArray.slice(0, 3).map(k => `'${k}'`).join(', ');
    await this.send({
      title: '🎯 Target Weak Keys in Skill Drills',
      body: `Your most frequent typing slips were on ${topKeys}. 5 minutes in Drills will fix your finger reach!`,
      category: 'practice',
      suppressToast: !!opts.suppressToast
    });
  },

  /**
   * Seed authentic welcome and syllabus announcements
   */
  seedInitialNotifications() {
    this.items = [
      {
        id: 1,
        title: '🏛️ Welcome to Typing Thalaiva!',
        body: 'Specially designed for students preparing for Tamil Nadu DoTE Government Technical Examinations (Typewriting & CoA).',
        category: 'announcement',
        timestamp: new Date().toISOString(),
        read: false
      },
      {
        id: 2,
        title: '📅 Examination Schedule & Syllabus Loaded',
        body: 'Official December 2026 / June 2027 timetable with stroke-deduction evaluation formula active.',
        category: 'announcement',
        timestamp: new Date(Date.now() - 3600000).toISOString(),
        read: false
      },
      {
        id: 3,
        title: '🎮 New Arcade Arena Available',
        body: 'Challenge yourself with Bubble Word and Falling Words games to sharpen your reaction speed and eliminate weak keys!',
        category: 'games',
        timestamp: new Date(Date.now() - 7200000).toISOString(),
        read: false
      }
    ];
  },

  /**
   * Update header notification badge count
   */
  updateBadge() {
    if (typeof document === 'undefined') return;
    const unreadCount = this.items.filter(i => !i.read).length;
    const badge = document.getElementById('hdrNotifBadge');
    if (badge) {
      if (unreadCount > 0) {
        badge.textContent = unreadCount > 9 ? '9+' : unreadCount;
        badge.style.display = 'flex';
      } else {
        badge.style.display = 'none';
      }
    }
  },

  /**
   * Render notification list inside Notification Center modal
   */
  renderList(filter) {
    if (filter) this.activeFilter = filter;
    if (typeof document === 'undefined') return;
    const container = document.getElementById('notifCenterList');
    if (!container) return;

    const filtered = (this.activeFilter === 'all')
      ? this.items
      : this.items.filter(i => i.category === this.activeFilter);

    if (filtered.length === 0) {
      container.innerHTML = `
        <div style="text-align:center;padding:36px 16px;color:var(--muted);">
          <div style="font-size:36px;margin-bottom:8px;">📭</div>
          <div style="font-size:14px;font-weight:700;">No notifications found</div>
          <div style="font-size:12px;margin-top:4px;">You're completely caught up!</div>
        </div>
      `;
      return;
    }

    const categoryIcons = {
      practice: '⏰',
      results: '🏆',
      games: '🎮',
      streak: '🔥',
      announcement: '📢',
      system: '🔔'
    };

    container.innerHTML = filtered.map(item => {
      const icon = categoryIcons[item.category] || '🔔';
      const timeStr = this.formatTimeAgo(item.timestamp);
      const unreadDot = !item.read
        ? `<span style="width:8px;height:8px;background:var(--primary);border-radius:50%;display:inline-block;flex-shrink:0;"></span>`
        : '';

      return `
        <div class="glass-card" style="padding:12px 14px;margin-bottom:10px;border-left:${item.read ? '3px solid transparent' : '3px solid var(--primary)'};display:flex;gap:12px;align-items:flex-start;" onclick="NotificationService.markAsRead(${item.id})">
          <div style="font-size:22px;flex-shrink:0;margin-top:2px;">${icon}</div>
          <div style="flex:1 1 auto;min-width:0;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <div style="font-size:13.5px;font-weight:800;color:var(--ink);">${this.escapeHTML(item.title)}</div>
              ${unreadDot}
            </div>
            <div style="font-size:12px;color:var(--muted);line-height:1.45;margin-top:3px;">${this.escapeHTML(item.body)}</div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px;font-size:10.5px;color:var(--muted);">
              <span style="text-transform:uppercase;font-weight:700;letter-spacing:0.5px;background:var(--card-bg-subtle, rgba(99,102,241,0.08));padding:2px 6px;border-radius:4px;">${this.escapeHTML(item.category)}</span>
              <span>${this.escapeHTML(timeStr)}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');
  },

  formatTimeAgo(isoString) {
    if (!isoString) return 'Just now';
    const diff = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
    if (diff < 60) return 'Just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  },

  escapeHTML(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, m => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[m]));
  },

  async markAsRead(id) {
    const item = this.items.find(i => i.id === id);
    if (item && !item.read) {
      item.read = true;
      await this.saveState();
      this.updateBadge();
      this.renderList();
    }
  },

  async markAllRead() {
    this.items.forEach(i => { i.read = true; });
    await this.saveState();
    this.updateBadge();
    this.renderList();
    if (typeof window.toast === 'function') {
      window.toast('All notifications marked as read');
    }
  },

  async clearAll() {
    this.items = [];
    await this.saveState();
    this.updateBadge();
    this.renderList();
    if (typeof window.toast === 'function') {
      window.toast('Notification history cleared');
    }
  },

  openCenter() {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('notifCenterModal');
    if (modal) {
      this.renderList();
      modal.style.display = 'flex';
      modal.classList.add('open');
    }
  },

  closeCenter() {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('notifCenterModal');
    if (modal) {
      modal.style.display = 'none';
      modal.classList.remove('open');
    }
  },

  /**
   * Update permission status badge inside new Profile Settings card (#lblNotifPermStatus)
   */
  updatePermissionStatusUI() {
    if (typeof document === 'undefined') return;
    const lbl = document.getElementById('lblNotifPermStatus');
    if (!lbl) return;
    if (!this.settings.enabled) {
      lbl.textContent = 'Off';
      lbl.style.background = 'rgba(100,116,139,0.15)';
      lbl.style.color = 'var(--muted)';
    } else if (this.hasPermission) {
      lbl.textContent = this.isNative ? 'Active' : 'Web Active';
      lbl.style.background = 'var(--emerald-light)';
      lbl.style.color = 'var(--emerald)';
    } else if (this.isNative) {
      lbl.textContent = 'Permission Needed';
      lbl.style.background = 'var(--coral-light)';
      lbl.style.color = 'var(--coral)';
    } else {
      lbl.textContent = 'In-App Only';
      lbl.style.background = 'rgba(99,102,241,0.12)';
      lbl.style.color = 'var(--primary)';
    }
  },

  /**
   * Save user preferences & reschedule smart reminders
   */
  async updatePreferences(newSettings = {}) {
    const turningOn = (newSettings.enabled === true && !this.settings.enabled);
    this.settings = Object.assign({}, this.settings, newSettings);
    if (newSettings.lastRoute) {
      this.settings.lastRoute = this.normalizeRoute(newSettings.lastRoute);
    }
    if (newSettings.copyLanguage !== undefined) {
      this.settings.copyLanguage = newSettings.copyLanguage === 'tanglish' ? 'tanglish' : 'en';
    }
    if (newSettings.reminderTime !== undefined) {
      const t = parseTimeHHMM(newSettings.reminderTime, 18, 30);
      this.settings.reminderTime = formatTimeHHMM(t.hour, t.minute);
    }
    if (newSettings.morningTime !== undefined) {
      const mt = parseTimeHHMM(newSettings.morningTime, 8, 0);
      this.settings.morningTime = formatTimeHHMM(mt.hour, mt.minute);
    }

    if (turningOn && this.isNative && !this.hasPermission) {
      await this.requestPermission();
    }

    await this.saveState();

    if (this.settings.enabled) {
      await this.scheduleDailyReminder();
    } else {
      await this.cancelAllReminders();
    }

    this.updatePermissionStatusUI();

    if (typeof window.toast === 'function') {
      if (this.settings.enabled && this.isNative && !this.hasPermission) {
        window.toast('⚠️ Enable notifications in Android settings to receive reminders.');
      } else {
        window.toast('Notification preferences saved');
      }
    }
  },

  /**
   * Read preferences from new compact Profile Settings card IDs:
   * #chkNotifReminders, #selNotifCopyLang, #inpNotifDailyTime, #chkNotifMorningWarmup
   */
  savePreferencesFromUI() {
    if (typeof document === 'undefined') return;
    const chkRem = document.getElementById('chkNotifReminders');
    const selLang = document.getElementById('selNotifCopyLang');
    const inpTime = document.getElementById('inpNotifDailyTime');
    const chkMorning = document.getElementById('chkNotifMorningWarmup');

    const enabled = chkRem ? chkRem.checked : this.settings.enabled;
    const copyLanguage = selLang ? (selLang.value === 'tanglish' ? 'tanglish' : 'en') : this.settings.copyLanguage;
    const t = parseTimeHHMM(inpTime ? inpTime.value : this.settings.reminderTime, 18, 30);
    const reminderTime = formatTimeHHMM(t.hour, t.minute);
    const morningWarmup = chkMorning ? chkMorning.checked : this.settings.morningWarmup;

    const detailsWrap = document.getElementById('wrapNotifScheduleControls');
    if (detailsWrap) detailsWrap.style.display = enabled ? 'block' : 'none';

    return this.updatePreferences({
      enabled,
      copyLanguage,
      reminderTime,
      morningWarmup
    });
  },

  /**
   * Populate new compact Profile Settings card IDs
   */
  loadPreferencesToUI() {
    if (typeof document === 'undefined') return;
    const s = this.settings;
    const chkRem = document.getElementById('chkNotifReminders');
    const selLang = document.getElementById('selNotifCopyLang');
    const inpTime = document.getElementById('inpNotifDailyTime');
    const chkMorning = document.getElementById('chkNotifMorningWarmup');

    if (chkRem) chkRem.checked = (s.enabled !== false);
    if (selLang) selLang.value = (s.copyLanguage === 'tanglish') ? 'tanglish' : 'en';
    if (inpTime) inpTime.value = s.reminderTime || '18:30';
    if (chkMorning) chkMorning.checked = !!s.morningWarmup;

    const detailsWrap = document.getElementById('wrapNotifScheduleControls');
    if (detailsWrap) detailsWrap.style.display = (s.enabled !== false) ? 'block' : 'none';

    this.updatePermissionStatusUI();
  }
};

// Export to window
window.NotificationService = NotificationService;
window.saveNotificationPreferencesFromUI = () => NotificationService.savePreferencesFromUI();
window.loadNotificationPreferencesToUI = () => NotificationService.loadPreferencesToUI();
