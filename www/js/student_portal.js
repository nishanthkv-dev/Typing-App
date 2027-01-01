/**
 * Typing Thalaiva — Student Authentication, Course Catalog, Coupon Checkout,
 * Enrollments, Exam Schedule, Rebooking & Notifications Sync Client.
 * Note: Student-only client. Zero admin UI or credentials exist here.
 */
(function (global) {
  'use strict';

  const TOKEN_KEY = 'tt_student_jwt_v1';
  const PENDING_INTENT_KEY = 'tt_pending_checkout_v1';
  const PENDING_PHONEPE_KEY = 'tt_pending_phonepe_v1';

  const FALLBACK_COURSES = [
    {
      id: 'combo_speed',
      code: 'COMBO-DOTE',
      title: 'Combo Speed Pass (Tamil + English)',
      description: 'Full access to 50+ Tamil & 50+ English DoTE Junior & Senior examination model papers.',
      language: 'both',
      level: 'combo',
      durationDays: 365,
      priceInr: 299,
      badge: 'MOST POPULAR',
      features: ['50+ Tamil Model Exam Papers', '50+ English Model Exam Papers', 'DoTE Junior & Senior Speed Grading']
    },
    {
      id: 'english_senior',
      code: 'ENG-SR-45',
      title: 'English Senior Typewriting',
      description: 'Complete DoTE English Senior (45 WPM) speed passages & exam prep.',
      language: 'en',
      level: 'senior',
      durationDays: 365,
      priceInr: 199,
      badge: '45 WPM SENIOR',
      features: ['50 Official English Senior Model Papers', '10-Minute DoTE Stroke Deduction Scoring']
    },
    {
      id: 'tamil_senior',
      code: 'TAM-SR-30',
      title: 'Tamil Senior Typewriting',
      description: 'Complete DoTE Tamil Senior (30 WPM) passages (Tamil99 & Typewriter).',
      language: 'ta',
      level: 'senior',
      durationDays: 365,
      priceInr: 199,
      badge: 'TAMIL SENIOR',
      features: ['50 Official Tamil Senior Model Papers', 'Tamil99 & Typewriter Support']
    },
    {
      id: 'english_junior',
      code: 'ENG-JR-30',
      title: 'English Junior Typewriting',
      description: 'DoTE English Junior (30 WPM) speed training & exam readiness.',
      language: 'en',
      level: 'junior',
      durationDays: 365,
      priceInr: 149,
      badge: '30 WPM JUNIOR',
      features: ['30 WPM Junior Speed Training Passages', 'Keyboard Row & Accuracy Drills']
    },
    {
      id: 'tamil_junior',
      code: 'TAM-JR-25',
      title: 'Tamil Junior Typewriting',
      description: 'DoTE Tamil Junior (25 WPM) foundational-to-exam preparation.',
      language: 'ta',
      level: 'junior',
      durationDays: 365,
      priceInr: 149,
      badge: 'TAMIL JUNIOR',
      features: ['25 WPM Tamil Junior Passages', 'Uyir, Mei & Uyirmei Drills']
    },
    {
      id: 'coa_exam',
      code: 'COA-DOTE',
      title: 'COA (Computer on Office Automation)',
      description: 'Bilingual speed typing & practical documentation drill track for DoTE COA.',
      language: 'both',
      level: 'coa',
      durationDays: 365,
      priceInr: 249,
      badge: 'GOVT COA PREP',
      features: ['Bilingual English & Tamil Practice', 'All Arcade Drills & Analytics Unlocked']
    }
  ];

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isCapacitorWebViewOrigin(loc) {
    if (!loc) return false;
    const isNative = Boolean(
      global.Capacitor &&
      typeof global.Capacitor.isNativePlatform === 'function' &&
      global.Capacitor.isNativePlatform()
    );
    if (isNative) return true;
    const host = String(loc.hostname || '').toLowerCase();
    const port = String(loc.port || '');
    // Capacitor serves WebView assets on https://localhost, http://localhost (default ports), or capacitor://localhost
    if (String(loc.protocol || '').startsWith('capacitor:')) return true;
    if ((host === 'localhost' || host === '127.0.0.1') && (!port || port === '80' || port === '443')) {
      return true;
    }
    return false;
  }

  function getApiBase() {
    if (global.TYPING_API_BASE) {
      return String(global.TYPING_API_BASE).trim().replace(/\/$/, '');
    }
    try {
      const saved = global.localStorage && global.localStorage.getItem('tt_api_base');
      if (saved) return String(saved).trim().replace(/\/$/, '');
    } catch (_) {}
    if (global.location && global.location.origin && global.location.origin.startsWith('http') && !isCapacitorWebViewOrigin(global.location)) {
      return global.location.origin.replace(/\/$/, '');
    }
    return '';
  }

  function notifyToast(msg) {
    if (typeof global.toast === 'function') global.toast(msg);
  }

  function isSafePhonePeRedirect(url) {
    try {
      return new URL(String(url)).protocol === 'https:';
    } catch (_) {
      return false;
    }
  }

  const StudentPortal = {
    token: null,
    courses: FALLBACK_COURSES.slice(),
    dashboard: null,
    checkoutState: null,
    pendingIntent: null,
    isSubmittingCheckout: false,
    pollTimer: null,
    isCheckingPhonePeStatus: false,
    phonepePollAttempts: 0,
    isSigningInGoogle: false,

    init() {
      try {
        this.token = global.localStorage ? global.localStorage.getItem(TOKEN_KEY) : null;
        const rawIntent = global.localStorage ? global.localStorage.getItem(PENDING_INTENT_KEY) : null;
        if (rawIntent) this.pendingIntent = JSON.parse(rawIntent);
      } catch (_) {}

      this.restorePendingPhonePePayment();
      this.loadPublicConfig().catch(() => {});
      this.fetchCourses().catch(() => {});
      if (this.token && getApiBase()) {
        this.syncDashboard({ silent: true }).catch(() => {});
      }
      if (typeof document !== 'undefined' && !this._visListenerAttached) {
        this._visListenerAttached = true;
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            if (this.pendingPhonePePayment && !['PAID', 'FAILED'].includes(this.pendingPhonePePayment.status)) {
              this.checkPhonePeStatus().catch(() => {});
            } else if (this.token && getApiBase()) {
              this.refreshCourses({ silent: true }).catch(() => {});
            }
          }
        });
      }
      if (global.Capacitor && global.Capacitor.Plugins && global.Capacitor.Plugins.App && !this._capAppListenerAttached) {
        this._capAppListenerAttached = true;
        try {
          global.Capacitor.Plugins.App.addListener('appStateChange', (state) => {
            if (state && state.isActive && this.token && getApiBase()) {
              this.refreshCourses({ silent: true }).catch(() => {});
            }
          });
        } catch (_) {}
      }
      if (typeof global.addEventListener === 'function' && !this._focusListenerAttached) {
        this._focusListenerAttached = true;
        global.addEventListener('focus', () => {
          if (this.token && getApiBase()) {
            this.refreshCourses({ silent: true }).catch(() => {});
          }
        });
      }
      this.renderInlineCards();
    },

    isConsumptionOnly() {
      if (typeof global.isConsumptionOnlyAndroid === 'function') return global.isConsumptionOnlyAndroid();
      if (global.TT_CONSUMPTION_ONLY === true) return true;
      if (global.Capacitor && typeof global.Capacitor.isNativePlatform === 'function' && global.Capacitor.isNativePlatform()) return true;
      return isCapacitorWebViewOrigin(global.location);
    },

    async refreshCourses({ silent = false, force = false } = {}) {
      const now = Date.now();
      if (!force && silent && this._lastCourseSyncAt && (now - this._lastCourseSyncAt) < 10000) {
        return this.dashboard;
      }
      if (this._syncPromise) {
        if (!force || this._syncIsForced) return this._syncPromise;
        await this._syncPromise.catch(() => {});
      }
      this._syncIsForced = Boolean(force);
      const run = (async () => {
        if (!getApiBase()) {
          if (!silent) notifyToast('⚠️ Course sync is unavailable offline.');
          return null;
        }
        if (!silent) notifyToast('🔄 Refreshing course access...');
        try {
          if (global.FirebaseService && global.FirebaseService.isFirebaseAppReady() && global.firebase && global.firebase.auth && global.firebase.auth().currentUser) {
            const idToken = await global.firebase.auth().currentUser.getIdToken(true);
            if (idToken && !this.token) {
              const authRes = await this.api('/api/auth/firebase', { method: 'POST', body: JSON.stringify({ idToken }) });
              if (authRes && authRes.token) {
                this.setToken(authRes.token);
                this.syncFirebaseServiceState(authRes.user, authRes.entitlement, authRes.sessionId);
              }
            }
          }
          if (!this.token) {
            if (!silent) notifyToast('Sign in with your student account to view or refresh your courses.');
            return null;
          }
          const dash = await this.syncDashboard({ silent });
          this._lastCourseSyncAt = Date.now();
          if (!silent) {
            const count = dash && Array.isArray(dash.activeEnrollments) ? dash.activeEnrollments.length : 0;
            notifyToast(`✅ Course access updated (${count} active).`);
          }
          return dash;
        } catch (err) {
          if (!silent) notifyToast('⚠️ ' + (err.message || 'Could not refresh course access.'));
          return null;
        }
      })();
      this._syncPromise = run;
      try {
        return await run;
      } finally {
        if (this._syncPromise === run) {
          this._syncPromise = null;
          this._syncIsForced = false;
        }
      }
    },

    getApiBase() {
      return getApiBase();
    },

    setApiBase(url) {
      const clean = String(url || '').trim().replace(/\/$/, '');
      if (clean && !/^https?:\/\/.+/.test(clean)) {
        this.showAuthError('Backend URL must start with https:// or http:// (do not use localhost on mobile).');
        return false;
      }
      global.TYPING_API_BASE = clean;
      try {
        if (global.localStorage) {
          if (clean) global.localStorage.setItem('tt_api_base', clean);
          else global.localStorage.removeItem('tt_api_base');
        }
      } catch (_) {}
      this.clearAuthError();
      this.loadPublicConfig().catch(() => {});
      this.fetchCourses().catch(() => {});
      return true;
    },

    async loadPublicConfig() {
      if (!getApiBase()) return null;
      try {
        const cfg = await this.api('/api/public-config', { method: 'GET' });
        this.publicConfig = cfg;
        this.api('/api/exams/upcoming', { method: 'GET' }).then(exData => {
          const el = document.getElementById('premiumExamLabel');
          if (el && exData && exData.nextExam && exData.nextExam.name) {
            el.textContent = `/ ${exData.nextExam.name}`;
          }
        }).catch(() => {});
        if (cfg && cfg.firebaseWebConfig && global.FirebaseService && typeof global.FirebaseService.configure === 'function') {
          global.FirebaseService.configure(cfg.firebaseWebConfig);
        }
        return cfg;
      } catch (_) {
        return null;
      }
    },

    setToken(jwt) {
      this.token = jwt || null;
      try {
        if (global.localStorage) {
          if (jwt) global.localStorage.setItem(TOKEN_KEY, jwt);
          else global.localStorage.removeItem(TOKEN_KEY);
        }
      } catch (_) {}
    },

    setPendingIntent(intent) {
      this.pendingIntent = intent || null;
      try {
        if (global.localStorage) {
          if (intent) global.localStorage.setItem(PENDING_INTENT_KEY, JSON.stringify(intent));
          else global.localStorage.removeItem(PENDING_INTENT_KEY);
        }
      } catch (_) {}
    },

    async api(path, opts = {}) {
      const base = getApiBase();
      if (!base) {
        const err = new Error('Backend API URL is not configured for offline mode.');
        err.isOffline = true;
        throw err;
      }
      const headers = {
        'Content-Type': 'application/json',
        ...(this.isConsumptionOnly() ? { 'X-TT-Platform': 'android' } : {}),
        ...(opts.headers || {})
      };
      if (this.token) {
        headers.Authorization = `Bearer ${this.token}`;
      }
      let res;
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 25000) : null;
      try {
        res = await fetch(`${base}${path}`, {
          ...opts,
          headers,
          ...(ctrl && !opts.signal ? { signal: ctrl.signal } : {})
        });
      } catch (netErr) {
        const isAbort = netErr && netErr.name === 'AbortError';
        const err = new Error(
          isAbort
            ? 'Request timed out. The server may be waking up — please try again.'
            : `Cannot reach backend server (${base}). Verify your internet connection or Backend Server URL.`
        );
        err.isNetworkError = true;
        err.isTimeout = Boolean(isAbort);
        err.cause = netErr;
        throw err;
      } finally {
        if (timer) clearTimeout(timer);
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && data.code === 'SESSION_REVOKED') {
        this.setToken(null);
        this.dashboard = null;
        if (global.FirebaseService && typeof global.FirebaseService.handleRemoteRevocation === 'function') {
          global.FirebaseService.handleRemoteRevocation(true);
        }
        throw new Error(data.error || 'Session revoked on another device.');
      }
      if (!res.ok) {
        const err = new Error(data.error || `Request failed (${res.status})`);
        err.code = data.code;
        err.status = res.status;
        throw err;
      }
      return data;
    },

    syncFirebaseServiceState(user, entitlement, sessionId) {
      const fs = global.FirebaseService;
      if (!fs) return;
      if (user) {
        fs.isGuest = false;
        fs.currentUser = {
          uid: user.id || user.uid,
          name: user.name,
          email: user.email,
          phone: user.phone || '',
          city: user.city || '',
          provider: (user.authProviders && user.authProviders.includes('google')) ? 'google.com' : 'password'
        };
        if (sessionId) fs.activeSessionId = sessionId;
        if (entitlement) {
          fs.entitlement = {
            ...fs.entitlement,
            ...entitlement
          };
        }
        if (typeof fs.persistLocalSession === 'function') fs.persistLocalSession();
        if (typeof global.syncStudentProfileWithAuth === 'function') {
          global.syncStudentProfileWithAuth(fs.currentUser);
        }
      } else {
        if (typeof fs.setGuestState === 'function') fs.setGuestState();
      }
      if (typeof global.renderAccountAccessCard === 'function') global.renderAccountAccessCard();
      if (typeof global.renderUpgradeAuthSection === 'function') global.renderUpgradeAuthSection();
      if (typeof global.populatePassageDropdown === 'function') global.populatePassageDropdown();
    },

    async fetchCourses() {
      try {
        const data = await this.api('/api/courses', { method: 'GET' });
        if (Array.isArray(data.courses) && data.courses.length) {
          this.courses = data.courses;
        }
      } catch (_) {
        // Keep FALLBACK_COURSES when offline
      }
      this.renderInlineCards();
      return this.courses;
    },

    async syncDashboard({ silent = false } = {}) {
      if (!this.token) {
        this.dashboard = null;
        this.renderInlineCards();
        return null;
      }
      try {
        const data = await this.api('/api/student/dashboard', { method: 'GET' });
        this.dashboard = data;
        this.syncFirebaseServiceState(data.user, data.entitlement);
        this.renderInlineCards();
        this.renderCoursesModalContent();
        return data;
      } catch (err) {
        if (err && err.status === 401) {
          this.setToken(null);
          this.dashboard = null;
          this.syncFirebaseServiceState(null, null);
          this.renderInlineCards();
        }
        if (!silent) notifyToast('⚠️ ' + err.message);
        return null;
      }
    },

    async syncProgressResult() {
      // Typing reports and practice history are strictly local-only (Decision 1).
      return false;
    },

    async syncCloudProgress() {
      // Typing reports and practice history are strictly local-only (Decision 1).
      return null;
    },

    isAuthenticated() {
      if (this.token && this.dashboard && this.dashboard.user) return true;
      return Boolean(global.FirebaseService && !global.FirebaseService.isGuest && global.FirebaseService.currentUser);
    },

    // =========================================================================
    // AUTHENTICATION UI & FLOWS (Login / Register / Google / Forgot Password)
    // =========================================================================
    openAuthModal(mode = 'login', intent = null) {
      if (intent) this.setPendingIntent(intent);
      const modal = document.getElementById('studentAuthModal');
      if (!modal) return;
      this.switchAuthTab(mode);
      const intentBanner = document.getElementById('stuAuthIntentBanner');
      if (intentBanner) {
        if (this.pendingIntent && this.pendingIntent.courseId) {
          const crs = this.courses.find(c => c.id === this.pendingIntent.courseId);
          intentBanner.style.display = 'block';
          intentBanner.innerHTML = `🔒 Sign in to continue enrolling in <b>${esc(crs ? crs.title : this.pendingIntent.courseId)}</b>${this.pendingIntent.couponCode ? ` with coupon <b>${esc(this.pendingIntent.couponCode)}</b>` : ''}. Your selection is saved.`;
        } else {
          intentBanner.style.display = 'none';
        }
      }
      this.clearAuthError();
      const apiInput = document.getElementById('stuApiBaseInput');
      if (apiInput) apiInput.value = getApiBase();
      modal.style.display = 'flex';
    },

    closeAuthModal() {
      const modal = document.getElementById('studentAuthModal');
      if (modal) modal.style.display = 'none';
    },

    switchAuthTab(tab) {
      ['login', 'register', 'forgot'].forEach(t => {
        const pane = document.getElementById(`stuAuthPane_${t}`);
        const btn = document.getElementById(`stuAuthTab_${t}`);
        if (pane) pane.style.display = (t === tab) ? 'block' : 'none';
        if (btn) btn.classList.toggle('active', t === tab);
      });
      this.clearAuthError();
    },

    showAuthError(msg) {
      const box = document.getElementById('stuAuthAlert');
      if (!box) return;
      box.textContent = msg;
      box.style.display = 'block';
    },

    clearAuthError() {
      const box = document.getElementById('stuAuthAlert');
      if (box) box.style.display = 'none';
    },

    async completeAuthAndResume(res) {
      this.setToken(res.token);
      this.syncFirebaseServiceState(res.user, res.entitlement, res.sessionId);
      // Close auth & upgrade modals immediately so the user sees the signed-in Profile without pressing Back
      this.closeAuthModal();
      if (typeof global.closeBiryaniUpgradeModal === 'function') global.closeBiryaniUpgradeModal();
      notifyToast(`✅ Signed in as ${(res.user && res.user.name) || 'Student'}`);
      if (typeof global.renderAccountAccessCard === 'function') global.renderAccountAccessCard();
      this.renderInlineCards();

      // Sync Name, Mobile & City into local profile fields automatically
      try {
        const pn = document.getElementById('profName');
        const pm = document.getElementById('profMobile');
        const pc = document.getElementById('profCity');
        if (pn && res.user && res.user.name) pn.value = res.user.name;
        if (pm && res.user && res.user.phone) pm.value = res.user.phone;
        if (pc && res.user && res.user.city) pc.value = res.user.city;
        if (typeof global.saveProfile === 'function') global.saveProfile();
      } catch (_) {}

      const needsDetails = res.user && (!String(res.user.phone || '').trim() || !String(res.user.city || '').trim());
      if (needsDetails && !this.pendingIntent && typeof global.openGoogleOnboardingModal === 'function') {
        global.openGoogleOnboardingModal(res.user);
      }

      // Sync dashboard & progress in the background so the onboarding popup is instant
      this.syncDashboard({ silent: true }).catch(() => {});
      this.syncCloudProgress().catch(() => {});

      if (this.pendingIntent && this.pendingIntent.courseId) {
        const intent = this.pendingIntent;
        this.setPendingIntent(null);
        await this.openCheckout(intent.courseId, {
          couponCode: intent.couponCode || '',
          attemptType: intent.attemptType || 'initial'
        });
      }
    },

    async submitLogin(e) {
      if (e) e.preventDefault();
      this.clearAuthError();
      const email = document.getElementById('stuLoginEmail')?.value.trim();
      const password = document.getElementById('stuLoginPassword')?.value;
      try {
        if (global.FirebaseService && global.FirebaseService.isFirebaseAppReady() && global.firebase && global.firebase.auth) {
          try {
            const fbCred = await global.firebase.auth().signInWithEmailAndPassword(email, password);
            if (fbCred && fbCred.user) {
              const idToken = await fbCred.user.getIdToken(true);
              const res = await this.api('/api/auth/firebase', {
                method: 'POST',
                body: JSON.stringify({ idToken })
              });
              await this.completeAuthAndResume(res);
              return;
            }
          } catch (fbErr) {
            if (!fbErr || (fbErr.code !== 'auth/user-not-found' && fbErr.code !== 'auth/invalid-credential')) {
              throw fbErr;
            }
          }
        }
        const res = await this.api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password })
        });
        await this.completeAuthAndResume(res);
      } catch (err) {
        this.showAuthError(err.message);
      }
    },

    async submitRegister(e) {
      if (e) e.preventDefault();
      this.clearAuthError();
      const payload = {
        name: document.getElementById('stuRegName')?.value.trim(),
        email: document.getElementById('stuRegEmail')?.value.trim(),
        password: document.getElementById('stuRegPassword')?.value,
        phone: document.getElementById('stuRegPhone')?.value.trim(),
        regNumber: document.getElementById('stuRegNo')?.value.trim(),
        institute: document.getElementById('stuRegInstitute')?.value.trim()
      };
      try {
        if (global.FirebaseService && global.FirebaseService.isFirebaseAppReady() && global.firebase && global.firebase.auth) {
          const fbCred = await global.firebase.auth().createUserWithEmailAndPassword(payload.email, payload.password);
          if (fbCred && fbCred.user) {
            await fbCred.user.updateProfile({ displayName: payload.name }).catch(() => {});
            const idToken = await fbCred.user.getIdToken(true);
            const res = await this.api('/api/auth/firebase', {
              method: 'POST',
              body: JSON.stringify({
                idToken,
                name: payload.name,
                phone: payload.phone,
                regNumber: payload.regNumber,
                institute: payload.institute
              })
            });
            await this.completeAuthAndResume(res);
            return;
          }
        }
        const res = await this.api('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        await this.completeAuthAndResume(res);
      } catch (err) {
        this.showAuthError(err.message);
      }
    },

    async handleGoogleAuth(idTokenOverride = null) {
      if (this.isSigningInGoogle) return;
      this.isSigningInGoogle = true;
      const gBtn = typeof document !== 'undefined' ? document.getElementById('btnStuGoogleAuth') : null;
      const origHtml = gBtn ? gBtn.innerHTML : '';
      if (gBtn) {
        gBtn.disabled = true;
        gBtn.innerHTML = '<span>⏳</span> Signing in with Google...';
      }
      this.clearAuthError();
      const wasGuestBeforeGoogle = !this.token && (!global.FirebaseService || global.FirebaseService.isGuest !== false);
      let gRes = null;
      try {
        if (idTokenOverride) {
          const res = await this.api('/api/auth/google', {
            method: 'POST',
            body: JSON.stringify({ idToken: idTokenOverride })
          });
          await this.completeAuthAndResume(res);
          return res;
        }
        if (!getApiBase()) {
          throw new Error('Backend API URL is not configured yet. Connect your deployed backend server first.');
        }
        const isNativeGoogle = Boolean(global.FirebaseService && typeof global.FirebaseService.hasNativeCapacitorGoogleAuth === 'function' && global.FirebaseService.hasNativeCapacitorGoogleAuth());
        if (isNativeGoogle) {
          // Warm backend /api/public-config in parallel so native Google account picker opens immediately without waiting on cold start
          this.loadPublicConfig().catch(() => null);
        } else {
          await this.loadPublicConfig();
        }
        if (!global.FirebaseService || typeof global.FirebaseService.signInWithGoogle !== 'function') {
          throw new Error('Authentication service is not ready.');
        }
        gRes = await global.FirebaseService.signInWithGoogle();
        const fbToken = gRes && gRes.idToken ? gRes.idToken : null;
        const googleToken = gRes && gRes.user && gRes.user._googleIdToken ? gRes.user._googleIdToken : null;
        if (!fbToken && !googleToken) {
          throw new Error('Verified Google/Firebase ID token was not returned.');
        }
        const res = await this.api(fbToken ? '/api/auth/firebase' : '/api/auth/google', {
          method: 'POST',
          body: JSON.stringify({ idToken: fbToken || googleToken })
        });
        await this.completeAuthAndResume(res);
        return res;
      } catch (err) {
        const mutatedFirebaseState = Boolean(gRes) || (wasGuestBeforeGoogle && global.FirebaseService && global.FirebaseService.isGuest === false);
        if (mutatedFirebaseState) {
          if (global.FirebaseService && typeof global.FirebaseService.signOut === 'function') {
            await global.FirebaseService.signOut({ silent: true }).catch(() => {});
          }
          if (typeof this.syncFirebaseServiceState === 'function') {
            this.syncFirebaseServiceState(this.student || null, null);
          }
        }
        this.showAuthError(err.message || 'Google Sign-In could not be completed.');
        throw err;
      } finally {
        this.isSigningInGoogle = false;
        if (gBtn) {
          gBtn.disabled = false;
          gBtn.innerHTML = origHtml || '<span>🔑</span> Continue with Google';
        }
      }
    },

    async submitForgotPassword(e) {
      if (e) e.preventDefault();
      this.clearAuthError();
      const email = document.getElementById('stuForgotEmail')?.value.trim();
      try {
        if (global.FirebaseService && global.FirebaseService.isFirebaseAppReady() && global.firebase && global.firebase.auth) {
          await global.firebase.auth().sendPasswordResetEmail(email);
          const msgBox = document.getElementById('stuForgotStatus');
          if (msgBox) {
            msgBox.style.display = 'block';
            msgBox.textContent = 'Password reset email sent via Firebase Authentication. Check your inbox.';
          }
          return;
        }
        const res = await this.api('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email })
        });
        const msgBox = document.getElementById('stuForgotStatus');
        if (msgBox) {
          msgBox.style.display = 'block';
          msgBox.textContent = res.message || 'Reset instructions sent if account exists.';
        }
        const resetForm = document.getElementById('stuResetTokenGroup');
        if (resetForm) resetForm.style.display = 'block';
      } catch (err) {
        this.showAuthError(err.message);
      }
    },

    async submitResetPassword() {
      this.clearAuthError();
      const token = document.getElementById('stuResetToken')?.value.trim();
      const newPassword = document.getElementById('stuResetNewPassword')?.value;
      try {
        await this.api('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token, newPassword })
        });
        notifyToast('✅ Password reset successful. Please sign in.');
        this.switchAuthTab('login');
      } catch (err) {
        this.showAuthError(err.message);
      }
    },

    async logout() {
      try {
        if (this.token && getApiBase()) {
          await this.api('/api/auth/logout', { method: 'POST', body: '{}' });
        }
      } catch (_) {}
      this.setToken(null);
      this.dashboard = null;
      this.setPendingIntent(null);
      if (global.FirebaseService && typeof global.FirebaseService.signOut === 'function') {
        await global.FirebaseService.signOut().catch(() => {});
      }
      this.syncFirebaseServiceState(null, null);
      this.renderInlineCards();
      this.renderCoursesModalContent();
      notifyToast('Signed out cleanly.');
    },

    async deleteAccount() {
      if (this.token && getApiBase()) {
        try {
          await this.api('/api/student/account', { method: 'DELETE' });
        } catch (err) {
          console.warn('[StudentPortal] Backend account delete note:', err?.message || err);
        }
      }
      this.setToken(null);
      this.dashboard = null;
      this.setPendingIntent(null);
      if (global.FirebaseService && typeof global.FirebaseService.deleteAccount === 'function') {
        await global.FirebaseService.deleteAccount();
      }
      this.syncFirebaseServiceState(null, null);
      this.renderInlineCards();
      this.renderCoursesModalContent();
    },

    // =========================================================================
    // COURSE CATALOG, COUPON CHECKOUT & ENROLLMENT
    // =========================================================================
    openCoursesHub(tab = 'catalog') {
      const modal = document.getElementById('studentCoursesModal');
      if (!modal) return;
      modal.style.display = 'flex';
      this.switchCoursesHubTab(tab);
      this.fetchCourses().catch(() => {});
      if (this.token) this.refreshCourses({ silent: true }).catch(() => {});
    },

    closeCoursesHub() {
      const modal = document.getElementById('studentCoursesModal');
      if (modal) modal.style.display = 'none';
    },

    switchCoursesHubTab(tab) {
      this.activeHubTab = tab;
      ['catalog', 'enrollments', 'history', 'notifications'].forEach(t => {
        const btn = document.getElementById(`stuHubTab_${t}`);
        if (btn) btn.classList.toggle('active', t === tab);
      });
      this.renderCoursesModalContent();
    },

    async openCheckout(courseId, { couponCode = '', attemptType = 'initial' } = {}) {
      if (this.isConsumptionOnly()) {
        notifyToast('Unlock this course on our website to access all model papers. Access refreshes automatically once purchased.');
        await this.refreshCourses({ silent: true });
        return;
      }
      // Preserve intent if user is not signed in yet!
      if (!this.isAuthenticated()) {
        this.openAuthModal('login', { courseId, couponCode, attemptType });
        return;
      }

      const course = this.courses.find(c => c.id === courseId) || FALLBACK_COURSES[0];
      this.checkoutState = {
        courseId: course.id,
        course,
        couponCode: couponCode || '',
        attemptType,
        quote: {
          course,
          couponApplied: false,
          couponCode: null,
          originalPrice: course.priceInr,
          discountAmount: 0,
          finalPrice: course.priceInr,
          isFreeEnrollment: course.priceInr === 0,
          breakdownLabel: 'Standard Course Fee'
        },
        couponError: '',
        pendingPaymentOrder: null,
        idempotencyKey: `chk_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
      };

      const modal = document.getElementById('courseCheckoutModal');
      if (modal) modal.style.display = 'flex';
      this.renderCheckoutModal();

      if (couponCode) {
        await this.applyCouponCode(couponCode);
      } else if (getApiBase()) {
        await this.refreshQuote();
      }
    },

    closeCheckoutModal() {
      const modal = document.getElementById('courseCheckoutModal');
      if (modal) modal.style.display = 'none';
      this.isSubmittingCheckout = false;
    },

    persistPendingPhonePePayment(payment = this.pendingPhonePePayment) {
      try {
        if (global.localStorage) {
          if (payment) {
            global.localStorage.setItem(PENDING_PHONEPE_KEY, JSON.stringify(payment));
          } else {
            global.localStorage.removeItem(PENDING_PHONEPE_KEY);
          }
        }
      } catch (_) {}
    },

    restorePendingPhonePePayment() {
      try {
        const raw = global.localStorage && global.localStorage.getItem(PENDING_PHONEPE_KEY);
        if (!raw || !this.token) return;
        const pending = JSON.parse(raw);
        if (!pending || !pending.merchantOrderId) return;
        this.pendingPhonePePayment = pending;
        const course = pending.course || this.courses.find(c => c.id === pending.courseId) || {
          id: pending.courseId,
          title: 'Course enrollment'
        };
        this.checkoutState = {
          courseId: course.id,
          course,
          quote: {},
          pendingPhonePePayment: pending
        };
        const modal = document.getElementById('courseCheckoutModal');
        if (modal) modal.style.display = 'flex';
        this.renderCheckoutModal();
        this.startPhonePeStatusPolling();
      } catch (err) {
        notifyToast('Could not restore the pending PhonePe payment status.');
      }
    },

    async checkPhonePeStatus() {
      const pending = this.pendingPhonePePayment;
      if (!pending || !pending.merchantOrderId || this.isCheckingPhonePeStatus) return null;
      this.isCheckingPhonePeStatus = true;
      try {
        const status = await this.api(
          `/api/payments/phonepe/status/${encodeURIComponent(pending.merchantOrderId)}`,
          { method: 'GET' }
        );
        pending.status = status.status;
        pending.statusMessage = status.status === 'PAID'
          ? 'Payment verified. Your course access is now active.'
          : status.status === 'FAILED'
            ? 'PhonePe reported that this payment failed.'
            : 'Waiting for PhonePe to confirm your payment.';
        if (status.status === 'PAID') {
          this.stopPhonePeStatusPolling();
          this.persistPendingPhonePePayment(null);
          await this.syncDashboard({ silent: true });
          notifyToast('✅ PhonePe payment verified. Your course is unlocked.');
        } else if (status.status === 'FAILED') {
          this.stopPhonePeStatusPolling();
          this.persistPendingPhonePePayment(null);
          notifyToast('PhonePe payment failed. You can start checkout again.');
        }
        this.renderCheckoutModal();
        return status;
      } finally {
        this.isCheckingPhonePeStatus = false;
      }
    },

    startPhonePeStatusPolling() {
      if (this.pollTimer) return;
      this.phonepePollAttempts = 0;
      this.checkPhonePeStatus().catch((err) => {
        if (this.pendingPhonePePayment) this.pendingPhonePePayment.statusMessage = err.message;
        this.renderCheckoutModal();
      });
      this.pollTimer = global.setInterval(() => {
        if (!this.pendingPhonePePayment || ['PAID', 'FAILED'].includes(this.pendingPhonePePayment.status)) {
          this.stopPhonePeStatusPolling();
          return;
        }
        if (this.phonepePollAttempts >= 18) {
          this.stopPhonePeStatusPolling();
          this.pendingPhonePePayment.statusMessage = 'Automatic checks paused. Use “Check Payment Status” to try again.';
          this.renderCheckoutModal();
          return;
        }
        this.phonepePollAttempts++;
        this.checkPhonePeStatus().catch((err) => {
          if (this.pendingPhonePePayment) this.pendingPhonePePayment.statusMessage = err.message;
          this.renderCheckoutModal();
        });
      }, 10000);
    },

    stopPhonePeStatusPolling() {
      if (!this.pollTimer) return;
      global.clearInterval(this.pollTimer);
      this.pollTimer = null;
    },

    async refreshQuote() {
      if (!this.checkoutState) return;
      try {
        const q = await this.api('/api/checkout/quote', {
          method: 'POST',
          body: JSON.stringify({
            courseId: this.checkoutState.courseId,
            couponCode: this.checkoutState.couponCode
          })
        });
        this.checkoutState.quote = q;
        this.checkoutState.couponError = '';
      } catch (err) {
        if (this.checkoutState.couponCode) {
          this.checkoutState.couponError = err.message;
          this.checkoutState.couponCode = '';
          // Re-fetch base course quote cleanly
          const crs = this.checkoutState.course;
          this.checkoutState.quote = {
            course: crs,
            couponApplied: false,
            couponCode: null,
            originalPrice: crs.priceInr,
            discountAmount: 0,
            finalPrice: crs.priceInr,
            isFreeEnrollment: crs.priceInr === 0,
            breakdownLabel: 'Standard Course Fee'
          };
        }
      }
      this.renderCheckoutModal();
    },

    toggleCouponBox(open) {
      if (!this.checkoutState) return;
      this.checkoutState.couponBoxOpen = Boolean(open);
      this.renderCheckoutModal();
      if (open) {
        setTimeout(() => {
          const el = document.getElementById('chkCouponInput');
          if (el) el.focus();
        }, 40);
      }
    },

    async applyCouponCode(codeOverride = null) {
      if (!this.checkoutState) return;
      const input = document.getElementById('chkCouponInput');
      const code = (codeOverride !== null ? codeOverride : (input ? input.value : '')).trim().toUpperCase();
      if (!code) {
        this.checkoutState.couponError = 'Enter a coupon code to apply.';
        this.renderCheckoutModal();
        return;
      }
      this.checkoutState.couponCode = code;
      await this.refreshQuote();
    },

    async removeCouponCode() {
      if (!this.checkoutState) return;
      this.checkoutState.couponCode = '';
      this.checkoutState.couponError = '';
      const input = document.getElementById('chkCouponInput');
      if (input) input.value = '';
      await this.refreshQuote();
    },

    async completeCheckout() {
      if (!this.checkoutState || this.isSubmittingCheckout) return;
      this.isSubmittingCheckout = true;
      this.renderCheckoutModal();

      try {
        const returnUrl = global.location && !isCapacitorWebViewOrigin(global.location)
          ? `${global.location.origin}${global.location.pathname}${global.location.search}`
          : undefined;
        const res = await this.api('/api/payments/phonepe/initiate', {
          method: 'POST',
          headers: { 'X-Idempotency-Key': this.checkoutState.idempotencyKey },
          body: JSON.stringify({
            courseId: this.checkoutState.courseId,
            couponCode: this.checkoutState.quote.couponApplied ? this.checkoutState.quote.couponCode : '',
            attemptType: this.checkoutState.attemptType,
            idempotencyKey: this.checkoutState.idempotencyKey,
            redirectUrl: returnUrl
          })
        });

        if (res.nextStep === 'enrolled_free') {
          this.syncFirebaseServiceState(this.dashboard ? this.dashboard.user : global.FirebaseService?.currentUser, res.entitlement);
          await this.syncDashboard({ silent: true });
          this.closeCheckoutModal();
          notifyToast('🎉 Free Enrollment Confirmed (₹0)! Course Unlocked.');
          this.openCoursesHub('enrollments');
        } else {
          if (!res.phonepe || !res.phonepe.redirectUrl) {
            throw new Error(res.phonepe && res.phonepe.error
              ? res.phonepe.error
              : 'PhonePe did not provide a checkout link. Please try again or contact the institute.');
          }
          this.pendingPhonePePayment = {
            courseId: this.checkoutState.courseId,
            course: { id: this.checkoutState.course.id, title: this.checkoutState.course.title },
            merchantOrderId: res.merchantOrderId,
            orderId: res.paymentOrder && res.paymentOrder.orderId,
            amount: res.paymentOrder && res.paymentOrder.amount,
            redirectUrl: res.phonepe.redirectUrl,
            status: 'PENDING',
            statusMessage: 'Waiting for PhonePe to confirm your payment.'
          };
          this.checkoutState.pendingPhonePePayment = this.pendingPhonePePayment;
          this.persistPendingPhonePePayment();
          this.startPhonePeStatusPolling();
          this.renderCheckoutModal();
          notifyToast('PhonePe checkout is ready. Complete payment to unlock the course.');
        }
      } catch (err) {
        this.checkoutState.couponError = err.message;
        notifyToast('⚠️ ' + err.message);
      } finally {
        this.isSubmittingCheckout = false;
        this.renderCheckoutModal();
      }
    },

    async retryPhonePeCheckout() {
      const pending = this.pendingPhonePePayment;
      const savedCourseId = (this.checkoutState && this.checkoutState.courseId) || (pending && pending.courseId);
      const savedCoupon = (this.checkoutState && this.checkoutState.quote && this.checkoutState.quote.couponApplied)
        ? this.checkoutState.quote.couponCode
        : '';
      this.stopPhonePeStatusPolling();
      if (pending && pending.merchantOrderId && pending.status !== 'PAID') {
        try {
          const cancelRes = await this.api(`/api/payments/phonepe/cancel/${encodeURIComponent(pending.merchantOrderId)}`, {
            method: 'POST',
            body: '{}'
          });
          if (cancelRes && cancelRes.status === 'PAID') {
            this.persistPendingPhonePePayment(null);
            await this.syncDashboard({ silent: true });
            notifyToast('✅ Payment was already confirmed by PhonePe! Course unlocked.');
            this.closeCheckoutModal();
            this.openCoursesHub('enrollments');
            return;
          }
        } catch (_) {}
      }
      this.persistPendingPhonePePayment(null);
      if (this.checkoutState) this.checkoutState.pendingPhonePePayment = null;
      if (savedCourseId) {
        await this.openCheckout(savedCourseId, { couponCode: savedCoupon });
      }
    },

    renderCheckoutModal() {
      const body = document.getElementById('courseCheckoutBody');
      if (!body || !this.checkoutState) return;
      const { course, quote, couponError } = this.checkoutState;
      const pendingPhonePePayment = this.checkoutState.pendingPhonePePayment;

      if (pendingPhonePePayment) {
        const isTerminalFail = ['FAILED', 'CANCELLED'].includes(pendingPhonePePayment.status);
        const isPaid = pendingPhonePePayment.status === 'PAID';
        body.innerHTML = `
          <div style="background:var(--bg-main);border:1px solid var(--card-border);border-radius:14px;padding:14px;margin-bottom:12px;">
            <div style="font-size:12px;font-weight:800;color:${isTerminalFail ? '#dc2626' : isPaid ? '#10b981' : 'var(--primary)'};text-transform:uppercase;">PhonePe Payment ${esc(pendingPhonePePayment.status || 'Pending')}</div>
            <h4 style="margin:6px 0;font-size:15px;font-weight:900;color:var(--ink);">${esc(course.title)}</h4>
            <div style="font-size:12px;color:var(--muted);">Order ID: <b>${esc(pendingPhonePePayment.orderId || pendingPhonePePayment.merchantOrderId)}</b></div>
            <div style="font-size:18px;font-weight:900;color:var(--ink);margin-top:8px;">Payable: ₹${esc(pendingPhonePePayment.amount)}</div>
          </div>
          <div style="font-size:12px;color:var(--muted);line-height:1.5;margin-bottom:12px;">
            ${esc(pendingPhonePePayment.statusMessage || 'Complete payment in PhonePe. We will check the status automatically.')}
          </div>
          ${isSafePhonePeRedirect(pendingPhonePePayment.redirectUrl) && !isPaid && !isTerminalFail
            ? `<a class="solidbtn" href="${esc(pendingPhonePePayment.redirectUrl)}" target="_blank" rel="noopener noreferrer" style="display:block;text-align:center;text-decoration:none;width:100%;box-sizing:border-box;margin-bottom:8px;">Open PhonePe Checkout</a>`
            : ''}
          ${!isPaid && !isTerminalFail
            ? `<button type="button" class="ghostbtn" style="width:100%;margin-bottom:8px;" onclick="StudentPortal.checkPhonePeStatus()">Check Payment Status</button>`
            : ''}
          ${!isPaid
            ? `<button type="button" class="${isTerminalFail ? 'solidbtn' : 'ghostbtn'}" style="width:100%;margin-bottom:8px;" onclick="StudentPortal.retryPhonePeCheckout()">🔄 ${isTerminalFail ? 'Retry Payment' : 'Cancel & Retry Payment'}</button>`
            : ''}
          <button type="button" class="${isPaid ? 'solidbtn' : 'ghostbtn'}" style="width:100%;" onclick="StudentPortal.closeCheckoutModal(); StudentPortal.openCoursesHub('enrollments');">📋 View My Enrollments</button>
        `;
        return;
      }

      body.innerHTML = `
        <div style="background:var(--bg-main);border:1px solid var(--card-border);border-radius:14px;padding:14px;margin-bottom:14px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
            <div>
              <span style="font-size:10px;font-weight:800;padding:2px 8px;border-radius:9999px;background:var(--primary-light);color:var(--primary);">${esc(course.badge || course.code)}</span>
              <h4 style="margin:6px 0 4px;font-size:15px;font-weight:900;color:var(--ink);">${esc(course.title)}</h4>
              <div style="font-size:11.5px;color:var(--muted);">${esc(course.description || '')}</div>
            </div>
            <div style="font-size:18px;font-weight:900;color:var(--ink);white-space:nowrap;">₹${esc(quote.originalPrice)}</div>
          </div>
          ${this.checkoutState.attemptType === 'rebooking' ? `<div style="margin-top:8px;font-size:11.5px;font-weight:800;color:#7c3aed;">🔁 Rebooking New Examination Attempt</div>` : ''}
        </div>

        <div style="margin-bottom:14px;">
          ${(!this.checkoutState.couponBoxOpen && !quote.couponApplied && !couponError)
            ? `<button type="button" id="btnToggleCouponBox" class="ghostbtn" style="width:100%;padding:9px 12px;font-size:12.5px;font-weight:800;display:flex;align-items:center;justify-content:space-between;border-style:dashed;" onclick="StudentPortal.toggleCouponBox(true)">
                 <span>🎟️ Have a Coupon Code?</span>
                 <span style="color:var(--primary);">Tap to enter ▾</span>
               </button>`
            : `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                 <div style="font-size:12px;font-weight:800;color:var(--ink);">🎟️ Have a Coupon Code?</div>
                 ${!quote.couponApplied ? `<button type="button" style="background:none;border:none;font-size:11px;font-weight:700;color:var(--muted);cursor:pointer;" onclick="StudentPortal.toggleCouponBox(false)">Hide ▴</button>` : ''}
               </div>
               <div style="display:flex;gap:8px;">
                 <input id="chkCouponInput" type="text" value="${esc(this.checkoutState.couponCode || '')}" placeholder="e.g. WELCOME100 or TYPE25"
                   style="flex:1;padding:10px 12px;border:1.5px solid var(--card-border);border-radius:10px;font-size:13px;font-weight:700;text-transform:uppercase;background:var(--card-bg);color:var(--ink);" />
                 ${quote.couponApplied
                   ? `<button type="button" class="ghostbtn" onclick="StudentPortal.removeCouponCode()">Remove</button>`
                   : `<button type="button" class="solidbtn" onclick="StudentPortal.applyCouponCode()">Apply</button>`}
               </div>
               ${couponError ? `<div id="chkCouponError" style="margin-top:6px;font-size:11.5px;font-weight:700;color:#dc2626;">⚠️ ${esc(couponError)}</div>` : ''}
               ${quote.couponApplied ? `<div id="chkCouponSuccess" style="margin-top:6px;font-size:11.5px;font-weight:700;color:#059669;">✅ Coupon <b>${esc(quote.couponCode)}</b> applied: ${esc(quote.breakdownLabel)}</div>` : ''}`
          }
        </div>

        <div style="background:var(--bg-main);border:1px dashed var(--card-border);border-radius:12px;padding:12px;margin-bottom:14px;font-size:12.5px;">
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
            <span style="color:var(--muted);">Course Fee</span>
            <b>₹${esc(quote.originalPrice)}</b>
          </div>
          <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
            <span style="color:var(--muted);">Coupon Discount ${quote.couponCode ? `(${esc(quote.couponCode)})` : ''}</span>
            <b style="color:${quote.discountAmount > 0 ? '#059669' : 'var(--muted)'};">- ₹${esc(quote.discountAmount)}</b>
          </div>
          <div style="display:flex;justify-content:space-between;padding-top:8px;border-top:1px solid var(--card-border);font-size:15px;font-weight:900;color:var(--ink);">
            <span>Final Payable Amount</span>
            <span style="color:${quote.isFreeEnrollment ? '#059669' : 'var(--primary)'};">₹${esc(quote.finalPrice)} ${quote.isFreeEnrollment ? '(FREE)' : ''}</span>
          </div>
        </div>

        <button type="button" id="btnCompleteCheckout" class="solidbtn" ${this.isSubmittingCheckout ? 'disabled' : ''}
          style="width:100%;padding:13px;font-size:14px;font-weight:900;border-radius:12px;background:${quote.isFreeEnrollment ? 'linear-gradient(135deg,#059669,#10b981)' : 'linear-gradient(135deg,var(--primary),#4f46e5)'};"
          onclick="StudentPortal.completeCheckout()">
          ${this.isSubmittingCheckout
            ? 'Processing...'
            : quote.isFreeEnrollment
              ? '🎉 Complete Free Enrollment (₹0)'
              : `💳 Proceed to Pay ₹${esc(quote.finalPrice)}`}
        </button>
      `;
    },

    // =========================================================================
    // RENDER STUDENT HUB MODAL & INLINE PROFILE / ACADEMY CARDS
    // =========================================================================
    statusBadgeHtml(status) {
      const map = {
        free_enrollment: ['Free Enrollment', '#7c3aed', 'rgba(124,58,237,0.12)'],
        payment_verified: ['Verified', '#059669', 'rgba(5,150,105,0.12)'],
        payment_pending: ['Payment Pending', '#d97706', 'rgba(217,119,6,0.12)'],
        exam_date_pending: ['Exam Date Pending', '#d97706', 'rgba(217,119,6,0.12)'],
        scheduled: ['Exam Scheduled', '#2563eb', 'rgba(37,99,235,0.12)'],
        completed: ['Completed', '#059669', 'rgba(5,150,105,0.12)'],
        rebooking_eligible: ['Rebooking Eligible', '#7c3aed', 'rgba(124,58,237,0.12)'],
        cancelled: ['Cancelled', '#dc2626', 'rgba(220,38,38,0.12)']
      };
      const [label, color, bg] = map[status] || [status || 'Active', '#475569', 'rgba(100,116,139,0.15)'];
      return `<span style="font-size:10px;font-weight:800;padding:3px 8px;border-radius:9999px;color:${color};background:${bg};white-space:nowrap;">${esc(label)}</span>`;
    },

    renderCoursesModalContent() {
      const container = document.getElementById('studentCoursesModalBody');
      if (!container) return;
      const tab = this.activeHubTab || 'catalog';
      const d = this.dashboard;

      if (tab === 'catalog') {
        const allEnr = d ? d.allEnrollments : [];
        const consumptionOnly = this.isConsumptionOnly();
        if (consumptionOnly) {
          const isSignedIn = this.isAuthenticated();
          container.innerHTML = `
            <div style="margin-bottom:12px;">
              <div style="font-size:12px;color:var(--muted);">Browse courses &amp; unlock full model papers on our website. Access refreshes automatically.</div>
            </div>
          ` + this.courses.map(c => {
            const matching = allEnr.filter(e => e.courseId === c.id && e.status !== 'cancelled');
            const activeEnr = matching.find(e => !['completed', 'rebooking_eligible'].includes(e.status));
            const langArg = c.language === 'ta' ? 'ta' : 'en';
            const statusHtml = activeEnr
              ? this.statusBadgeHtml(activeEnr.status)
              : `<span style="font-size:11px;font-weight:700;color:var(--muted);">Not Enrolled</span>`;
            const buyAction = isSignedIn
              ? `openCourseWebsite('${esc(c.id)}');`
              : `openBiryaniUpgradeModal('${langArg}', 0, '${esc(c.id)}');`;
            return `
              <div style="background:var(--bg-main);border:1px solid var(--card-border);border-radius:14px;padding:14px;margin-bottom:10px;">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
                  <div>
                    <span style="font-size:9.5px;font-weight:800;background:var(--primary-light);color:var(--primary);padding:2px 8px;border-radius:9999px;">${esc(c.badge || c.code)}</span>
                    <h4 style="margin:6px 0 4px;font-size:14.5px;font-weight:900;color:var(--ink);">${esc(c.title)}</h4>
                    <p style="margin:0;font-size:11.5px;color:var(--muted);line-height:1.45;">${esc(c.description)}</p>
                  </div>
                  <div>${statusHtml}</div>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;padding-top:10px;border-top:1px dashed var(--card-border);gap:8px;">
                  <span style="font-size:11px;color:var(--muted);">${activeEnr ? '✅ Enrolled &amp; Active' : 'Unlock all model papers &amp; exams'}</span>
                  <button type="button" class="solidbtn" style="padding:6px 12px;font-size:11.5px;min-height:36px;white-space:nowrap;" onclick="${activeEnr ? `StudentPortal.closeCoursesHub(); if(typeof quickSelectLanguage==='function') quickSelectLanguage('${langArg}');` : buyAction}">
                    ${activeEnr ? '▶ Start Practice' : '🛒 Buy Course'}
                  </button>
                </div>
              </div>
            `;
          }).join('');
          return;
        }
        container.innerHTML = this.courses.map(c => {
          const matching = allEnr.filter(e => e.courseId === c.id && e.status !== 'cancelled');
          const activeEnr = matching.find(e => !['completed', 'rebooking_eligible'].includes(e.status));
          const rebookEnr = matching.find(e => e.status === 'rebooking_eligible' || e.rebookingAllowed);
          let actionBtn = `<button type="button" class="solidbtn" style="padding:8px 14px;font-size:12px;" onclick="StudentPortal.openCheckout('${esc(c.id)}')">Enroll / Buy • ₹${esc(c.priceInr)}</button>`;
          if (activeEnr) {
            actionBtn = this.statusBadgeHtml(activeEnr.status);
          } else if (rebookEnr) {
            actionBtn = `<button type="button" class="solidbtn" style="padding:8px 14px;font-size:12px;background:#7c3aed;" onclick="StudentPortal.openCheckout('${esc(c.id)}',{attemptType:'rebooking'})">🔁 Rebook Attempt #${esc(rebookEnr.attemptNumber + 1)}</button>`;
          }
          return `
            <div style="background:var(--bg-main);border:1px solid var(--card-border);border-radius:14px;padding:14px;margin-bottom:10px;">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
                <div>
                  <span style="font-size:9.5px;font-weight:800;background:var(--primary-light);color:var(--primary);padding:2px 8px;border-radius:9999px;">${esc(c.badge || c.code)}</span>
                  <h4 style="margin:6px 0 4px;font-size:14.5px;font-weight:900;color:var(--ink);">${esc(c.title)}</h4>
                  <p style="margin:0;font-size:11.5px;color:var(--muted);line-height:1.45;">${esc(c.description)}</p>
                </div>
                <div style="text-align:right;white-space:nowrap;">
                  <div style="font-size:17px;font-weight:900;color:var(--primary);">₹${esc(c.priceInr)}</div>
                  <div style="font-size:10px;color:var(--muted);">${esc(c.durationDays)} days</div>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;padding-top:10px;border-top:1px dashed var(--card-border);">
                <span style="font-size:11px;color:var(--muted);font-weight:700;">🎟️ Coupon codes supported</span>
                ${actionBtn}
              </div>
            </div>
          `;
        }).join('');
        return;
      }

      if (!this.isAuthenticated() || !d) {
        const guestDesc = this.isConsumptionOnly()
          ? 'View active enrollments, upcoming DoTE exam dates, completed attempts, and exam schedules.'
          : 'View active enrollments, applied coupons, upcoming DoTE exam dates, completed attempts, and rebooking eligibility.';
        container.innerHTML = `
          <div style="text-align:center;padding:24px 12px;">
            <div style="font-size:34px;margin-bottom:8px;">🎓</div>
            <h4 style="margin:0 0 6px;font-size:15px;font-weight:800;color:var(--ink);">Sign In to Sync Your Courses &amp; Exam Schedule</h4>
            <p style="font-size:12px;color:var(--muted);margin:0 0 14px;">${guestDesc}</p>
            <button type="button" class="solidbtn" onclick="StudentPortal.openAuthModal('login')">🔐 Student Sign In / Register</button>
          </div>
        `;
        return;
      }

      if (tab === 'enrollments') {
        const list = d.allEnrollments.filter(e => !['completed'].includes(e.status));
        if (!list.length) {
          const emptyEnrollMsg = this.isConsumptionOnly()
            ? 'No active course yet. Unlock a course on our website to access all model papers — access refreshes automatically once confirmed.'
            : 'You have no active course enrollments yet. Browse the Course Catalog or apply a coupon to enroll!';
          container.innerHTML = `<div style="text-align:center;padding:20px;color:var(--muted);font-size:12.5px;">${emptyEnrollMsg}</div>`;
          return;
        }
        container.innerHTML = list.map(e => `
          <div style="background:var(--bg-main);border:1px solid var(--card-border);border-radius:14px;padding:14px;margin-bottom:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
              <b style="font-size:14px;color:var(--ink);">${esc(e.courseTitle)}</b>
              ${this.statusBadgeHtml(e.status)}
            </div>
            <div style="font-size:11.5px;color:var(--muted);margin-bottom:6px;">
              Attempt <b>#${esc(e.attemptNumber)}</b> • ID: <b>${esc(e.id)}</b>
              ${e.purchase && e.purchase.couponCode ? ` • Coupon: <b>${esc(e.purchase.couponCode)}</b> (Paid ₹${esc(e.purchase.finalAmount)})` : ''}
            </div>
            <div style="background:var(--card-bg);border:1px dashed var(--card-border);border-radius:10px;padding:9px 11px;font-size:12px;">
              <div>📅 <b>Exam Schedule:</b> ${esc(e.examDisplayStatus)}</div>
              ${e.examCenter && e.examDate ? `<div style="color:var(--muted);margin-top:3px;">📍 Center: ${esc(e.examCenter)}</div>` : ''}
            </div>
            ${e.status === 'payment_pending' ? `
              <div style="margin-top:10px;">
                ${this.isConsumptionOnly() ? `
                  <div style="font-size:11.5px;color:var(--muted);">Payment confirmation is still pending. Access unlocks automatically as soon as it is confirmed.</div>
                ` : `
                  <button type="button" class="solidbtn" style="width:100%;" onclick="StudentPortal.retryPendingEnrollment('${esc(e.courseId)}', '${esc((e.purchase && e.purchase.merchantOrderId) || '')}')">
                    🔄 Retry Payment
                  </button>
                `}
              </div>
            ` : ''}
            ${!this.isConsumptionOnly() && (e.rebookingAllowed || e.status === 'rebooking_eligible') ? `
              <div style="margin-top:10px;">
                <button type="button" class="solidbtn" style="width:100%;background:#7c3aed;" onclick="StudentPortal.openCheckout('${esc(e.courseId)}',{attemptType:'rebooking'})">
                  🔁 Enroll / Rebook Next Attempt (#${esc(e.attemptNumber + 1)})
                </button>
              </div>
            ` : ''}
          </div>
        `).join('');
        return;
      }

      if (tab === 'history') {
        if (!d.completedHistory.length) {
          container.innerHTML = `<div style="text-align:center;padding:20px;color:var(--muted);font-size:12.5px;">No completed examination attempts yet.</div>`;
          return;
        }
        container.innerHTML = d.completedHistory.map(e => `
          <div style="background:var(--bg-main);border:1px solid var(--card-border);border-radius:14px;padding:14px;margin-bottom:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <b style="font-size:14px;color:var(--ink);">${esc(e.courseTitle)} — Attempt #${esc(e.attemptNumber)}</b>
              ${this.statusBadgeHtml(e.status)}
            </div>
            <div style="font-size:12px;color:var(--ink);margin-top:6px;">🏆 Result: <b>${esc(e.scoreSummary || 'Completed')}</b></div>
            <div style="font-size:11px;color:var(--muted);margin-top:4px;">Exam Date: ${esc(e.examDate || 'N/A')} • Enrollment ID: ${esc(e.id)}</div>
            ${!this.isConsumptionOnly() && (e.rebookingAllowed || e.status === 'rebooking_eligible') ? `
              <button type="button" class="solidbtn" style="margin-top:10px;width:100%;background:#7c3aed;" onclick="StudentPortal.openCheckout('${esc(e.courseId)}',{attemptType:'rebooking'})">
                🔁 Rebook Another Examination Attempt
              </button>
            ` : ''}
          </div>
        `).join('');
        return;
      }

      if (tab === 'notifications') {
        if (!d.notifications.length) {
          container.innerHTML = `<div style="text-align:center;padding:20px;color:var(--muted);font-size:12.5px;">No institute updates yet.</div>`;
          return;
        }
        container.innerHTML = d.notifications.map(n => `
          <div style="background:var(--bg-main);border:1px solid var(--card-border);border-radius:12px;padding:12px;margin-bottom:8px;">
            <div style="font-size:13px;font-weight:800;color:var(--ink);">${esc(n.title)}</div>
            <div style="font-size:12px;color:var(--muted);margin-top:4px;line-height:1.45;">${esc(n.message)}</div>
          </div>
        `).join('');
      }
    },

    async retryPendingEnrollment(courseId, merchantOrderId) {
      if (this.isConsumptionOnly()) return this.refreshCourses();
      if (merchantOrderId && this.token) {
        await this.api(`/api/payments/phonepe/cancel/${encodeURIComponent(merchantOrderId)}`, {
          method: 'POST',
          body: '{}'
        }).catch(() => {});
      }
      await this.syncDashboard({ silent: true }).catch(() => {});
      await this.openCheckout(courseId);
    },

    renderInlineCards() {
      const box = document.getElementById('studentCoursesSummaryCard');
      if (!box) return;
      const d = this.dashboard;
      if (!this.isAuthenticated() || !d) {
        box.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
            <span style="font-size:12px;color:var(--muted);">Browse courses &amp; exam syllabus</span>
            <button type="button" class="ghostbtn" style="padding:8px 12px;font-size:12px;font-weight:700;" onclick="StudentPortal.openCoursesHub('catalog')">📚 View Courses</button>
          </div>
        `;
        this.renderProfilePaymentHistory();
        return;
      }

      const activeList = Array.isArray(d.activeEnrollments) ? d.activeEnrollments : [];
      const completedList = Array.isArray(d.completedHistory) ? d.completedHistory : [];
      const upcomingList = Array.isArray(d.upcomingExams) ? d.upcomingExams : [];
      const activeCount = activeList.length;
      const completedCount = completedList.length;
      const nextExam = upcomingList[0];
      const latestPendingDate = activeList.find(e => !e.examDate);

      box.innerHTML = `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
          <div style="background:var(--bg-main);padding:10px;border-radius:10px;border:1px solid var(--card-border);">
            <div style="font-size:10px;font-weight:800;color:var(--muted);text-transform:uppercase;">Active Courses</div>
            <div style="font-size:18px;font-weight:900;color:var(--primary);">${activeCount}</div>
          </div>
          <div style="background:var(--bg-main);padding:10px;border-radius:10px;border:1px solid var(--card-border);">
            <div style="font-size:10px;font-weight:800;color:var(--muted);text-transform:uppercase;">Completed Exams</div>
            <div style="font-size:18px;font-weight:900;color:#059669;">${completedCount}</div>
          </div>
        </div>
        <div style="background:var(--bg-main);border:1px dashed var(--card-border);border-radius:10px;padding:10px;font-size:12px;margin-bottom:10px;">
          ${nextExam
            ? `📅 <b>Upcoming Exam:</b> ${esc(nextExam.courseTitle)} on <b>${esc(nextExam.examDate)}</b> (${esc(nextExam.examSlot || '')})`
            : latestPendingDate
              ? `⏳ <b>${esc(latestPendingDate.courseTitle)}:</b> ${esc(latestPendingDate.examDisplayStatus)}`
              : 'No active course yet. Unlock a course on our website to access all model papers.'}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${activeCount === 0
            ? `<button type="button" class="solidbtn" style="flex:1;min-width:140px;font-size:12px;" onclick="if(typeof openCourseWebsite==='function') openCourseWebsite(); else StudentPortal.openCoursesHub('catalog');">🛒 Buy / Unlock Courses</button>`
            : `<button type="button" class="solidbtn" style="flex:1;min-width:130px;font-size:12px;" onclick="StudentPortal.openCoursesHub('enrollments')">🎓 My Courses (${activeCount})</button>`}
          <button type="button" class="ghostbtn" style="flex:1;min-width:120px;font-size:12px;" onclick="StudentPortal.openCoursesHub('catalog')">📚 All Courses</button>
        </div>
      `;
      this.renderProfilePaymentHistory();
    },

    renderProfilePaymentHistory() {
      const cardEl = document.getElementById('studentPaymentHistoryCard');
      const bodyEl = document.getElementById('studentPaymentHistoryBody');
      const countEl = document.getElementById('lblPayHistCount');
      if (!bodyEl) return;
      const d = this.dashboard;
      if (!this.isAuthenticated() || !d) {
        if (cardEl) cardEl.style.display = 'none';
        if (countEl) countEl.textContent = '0 payments';
        bodyEl.innerHTML = '';
        return;
      }
      if (cardEl) cardEl.style.display = '';
      const list = Array.isArray(d.purchases) ? d.purchases : [];
      if (countEl) countEl.textContent = `${list.length} payment${list.length === 1 ? '' : 's'}`;
      if (!list.length) {
        bodyEl.innerHTML = '<div style="font-size:12px;color:var(--muted);padding:6px 0;">No payments recorded yet.</div>';
        return;
      }
      const badgeFor = (st) => {
        const s = String(st || '').trim().toLowerCase();
        if (s === 'paid' || s === 'verified' || s === 'payment_verified' || s === 'free_enrollment' || s === 'success' || s === 'completed') {
          return { key: 'paid', lbl: 'Paid', bg: 'rgba(16,185,129,0.14)', fg: '#047857' };
        }
        if (s === 'pending' || s === 'payment_pending' || s === 'initiated' || s === 'created') {
          return { key: 'pending', lbl: 'Pending', bg: 'rgba(245,158,11,0.16)', fg: '#b45309' };
        }
        if (s === 'refunded' || s === 'refund') {
          return { key: 'refunded', lbl: 'Refunded', bg: 'rgba(59,130,246,0.14)', fg: '#1d4ed8' };
        }
        if (s === 'expired' || s === 'timeout' || s === 'timed_out') {
          return { key: 'expired', lbl: 'Expired', bg: 'rgba(100,116,139,0.15)', fg: '#475569' };
        }
        if (s === 'cancelled' || s === 'canceled') {
          return { key: 'cancelled', lbl: 'Cancelled', bg: 'rgba(100,116,139,0.15)', fg: '#475569' };
        }
        if (s === 'failed' || s === 'error' || s === 'declined') {
          return { key: 'failed', lbl: 'Failed', bg: 'rgba(239,68,68,0.14)', fg: '#b91c1c' };
        }
        const label = s ? s.replace(/_/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase()) : 'Unknown';
        return { key: 'other', lbl: label, bg: 'rgba(100,116,139,0.15)', fg: '#475569' };
      };
      const renderRow = (p, b) => {
        const ref = p.transactionRef || p.gatewayPaymentId || p.orderId || p.gatewayOrderId || p.id || '';
        const maskedRef = ref ? ('••••' + String(ref).slice(-6)) : '—';
        const dt = p.createdAt ? new Date(p.createdAt).toLocaleDateString() : '—';
        const amt = (p.finalAmount !== undefined ? p.finalAmount : p.amount) || 0;
        const gw = String(p.paymentMethod || 'gateway').toUpperCase();
        return `
          <div style="border:1px solid var(--card-border);border-radius:10px;padding:10px;margin-bottom:8px;background:var(--bg-main);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
              <b style="font-size:12.5px;color:var(--ink);">${esc(p.courseTitle || p.courseId || 'Course Pass')}</b>
              <span style="padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:800;background:${b.bg};color:${b.fg};">${esc(b.lbl)}</span>
            </div>
            <div style="font-size:11.5px;color:var(--muted);line-height:1.5;">
              Amount: <b style="color:var(--ink);">₹${esc(amt)}</b> · ${esc(gw)} · Ref: <code>${esc(maskedRef)}</code> · ${esc(dt)}
              ${p.couponCode ? ` · Coupon: <b>${esc(p.couponCode)}</b>` : ''}
            </div>
          </div>
        `;
      };
      const counts = { paid: 0, pending: 0, refunded: 0, failed: 0, expired: 0, cancelled: 0, other: 0 };
      const primaryRows = [];
      const collapsedRows = [];
      list.forEach(p => {
        const b = badgeFor(p.paymentStatus || p.status);
        counts[b.key] = (counts[b.key] || 0) + 1;
        const htmlRow = renderRow(p, b);
        if (b.key === 'paid' || b.key === 'pending' || b.key === 'refunded') {
          primaryRows.push(htmlRow);
        } else {
          collapsedRows.push(htmlRow);
        }
      });
      const summaryParts = [`${counts.paid} Paid`];
      if (counts.pending) summaryParts.push(`${counts.pending} Pending`);
      if (counts.refunded) summaryParts.push(`${counts.refunded} Refunded`);
      if (counts.failed) summaryParts.push(`${counts.failed} Failed`);
      if (counts.expired) summaryParts.push(`${counts.expired} Expired`);
      if (counts.cancelled) summaryParts.push(`${counts.cancelled} Cancelled`);
      if (counts.other) summaryParts.push(`${counts.other} Other`);
      const summaryBar = `<div style="font-size:11.5px;font-weight:700;color:var(--muted);margin-bottom:8px;">${esc(summaryParts.join(' · '))}</div>`;
      const otherHtml = collapsedRows.length >= 2
        ? `<details style="margin-top:4px;"><summary style="font-size:12px;font-weight:700;color:var(--muted);cursor:pointer;padding:6px 0;">Show ${collapsedRows.length} unsuccessful / past attempts</summary><div style="margin-top:6px;">${collapsedRows.join('')}</div></details>`
        : collapsedRows.join('');
      bodyEl.innerHTML = summaryBar + primaryRows.join('') + otherHtml;
    }
  };

  global.StudentPortal = StudentPortal;
})(typeof window !== 'undefined' ? window : globalThis);
