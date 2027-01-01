/**
 * TYPING THALAIVA — Gen-Z Trending Streak & Stats Share Card (1080×1920 9:16 PNG)
 * Renders completely offline via HTML5 <canvas>, previews inside a mobile-safe modal,
 * and shares via @capacitor/share + @capacitor/filesystem (or Web Share / Save PNG).
 */
(function (window) {
  'use strict';

  const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=in.srikalaimagal.typingthalaiva';
  const SHARE_HASHTAGS = '#TypingThalaiva #DailyStreak #100PercentResult #DoTE #COA';
  const CARD_W = 1080;
  const CARD_H = 1920;

  let _lastDataUrl = '';
  let _lastBlob = null;

  function collectRealStats() {
    let results = (typeof RECENT_RESULTS_CACHE !== 'undefined' && Array.isArray(RECENT_RESULTS_CACHE))
      ? RECENT_RESULTS_CACHE
      : (Array.isArray(window.RECENT_RESULTS_CACHE) ? window.RECENT_RESULTS_CACHE : []);
    if (!results.length) {
      try {
        const raw = localStorage.getItem('recent-results');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) results = parsed;
        }
      } catch (_) {}
    }

    let streak = 0;
    try {
      if (typeof calculateDailyStreak === 'function') {
        streak = Number(calculateDailyStreak(results)) || 0;
      } else {
        const hdr = document.getElementById('hdrStreakVal');
        streak = hdr ? (parseInt(hdr.textContent, 10) || 0) : 0;
      }
    } catch (_) { streak = 0; }

    let totalSecs = 0;
    try { totalSecs = parseInt(localStorage.getItem('app_usage_total_secs') || '0', 10) || 0; } catch (_) {}
    let timeText = '0 MIN';
    if (totalSecs >= 3600) {
      const hrs = Math.floor(totalSecs / 3600);
      const mins = Math.floor((totalSecs % 3600) / 60);
      timeText = mins > 0 ? `${hrs}H ${mins}M` : `${hrs} HR${hrs === 1 ? '' : 'S'}`;
    } else if (totalSecs >= 60) {
      timeText = `${Math.floor(totalSecs / 60)} MIN`;
    } else if (totalSecs > 0) {
      timeText = '< 1 MIN';
    }

    let topWpm = 0;
    let accSum = 0;
    let accCount = 0;
    let totalWords = 0;
    for (const r of results) {
      const wpm = Number(r && (r.netWpm != null ? r.netWpm : r.wpm)) || 0;
      if (wpm > topWpm) topWpm = wpm;
      const acc = Number(r && r.accuracy);
      if (Number.isFinite(acc) && acc > 0) { accSum += acc; accCount++; }
      const words = Number(r && r.words);
      if (Number.isFinite(words) && words > 0) {
        totalWords += Math.round(words);
      } else if (r && typeof r.typedText === 'string' && r.typedText.trim()) {
        totalWords += r.typedText.trim().split(/\s+/).length;
      }
    }
    const avgAcc = accCount > 0 ? Math.round(accSum / accCount) : 0;

    return {
      streak,
      timeText,
      topWpm: Math.round(topWpm),
      accuracy: avgAcc,
      totalWords
    };
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function drawKeycap(ctx, label, x, y, size, angle, borderColor) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalAlpha = 0.24;
    const w = label.length > 2 ? size * 1.65 : size;
    const h = size;
    roundRect(ctx, -w / 2, -h / 2, w, h, 18);
    const kg = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    kg.addColorStop(0, 'rgba(30,41,59,0.95)');
    kg.addColorStop(1, 'rgba(15,23,42,0.95)');
    ctx.fillStyle = kg;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = borderColor;
    ctx.stroke();
    ctx.globalAlpha = 0.42;
    ctx.fillStyle = '#f8fafc';
    ctx.font = `900 ${label.length > 2 ? 26 : 36}px Inter, Roboto, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 2);
    ctx.restore();
  }

  function drawSparkle(ctx, x, y, r, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.lineTo(Math.cos(a + Math.PI / 4) * (r * 0.28), Math.sin(a + Math.PI / 4) * (r * 0.28));
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function loadImg(src) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (val) => { if (!done) { done = true; resolve(val); } };
      const timer = setTimeout(() => finish(null), 1500);
      try {
        const img = new Image();
        img.onload = () => { clearTimeout(timer); finish(img); };
        img.onerror = () => { clearTimeout(timer); finish(null); };
        img.src = src;
      } catch (_) {
        clearTimeout(timer);
        finish(null);
      }
    });
  }

  async function renderCardCanvas(stats) {
    const canvas = document.createElement('canvas');
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    // 1. Deep royal-navy-to-violet gradient backdrop
    const bg = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
    bg.addColorStop(0, '#070b1f');
    bg.addColorStop(0.38, '#101844');
    bg.addColorStop(0.72, '#241456');
    bg.addColorStop(1, '#090b20');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    // Ambient neon radial glows
    const g1 = ctx.createRadialGradient(220, 320, 40, 220, 320, 520);
    g1.addColorStop(0, 'rgba(34,211,238,0.22)');
    g1.addColorStop(1, 'rgba(34,211,238,0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    const g2 = ctx.createRadialGradient(860, 740, 40, 860, 740, 520);
    g2.addColorStop(0, 'rgba(168,85,247,0.28)');
    g2.addColorStop(1, 'rgba(168,85,247,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    const g3 = ctx.createRadialGradient(540, 1460, 60, 540, 1460, 540);
    g3.addColorStop(0, 'rgba(251,191,36,0.2)');
    g3.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = g3;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    // Subtle floating keycaps (positioned cleanly outside text & card bounds)
    drawKeycap(ctx, 'A', 110, 222, 92, -0.22, '#22d3ee');
    drawKeycap(ctx, 'S', 972, 232, 90, 0.2, '#a855f7');
    drawKeycap(ctx, 'D', 72, 916, 76, 0.16, '#fbbf24');
    drawKeycap(ctx, 'F', 1006, 918, 76, -0.16, '#22d3ee');
    drawKeycap(ctx, 'Ctrl', 118, 1682, 74, -0.14, '#a855f7');
    drawKeycap(ctx, 'Enter', 944, 1680, 74, 0.14, '#fbbf24');

    // Sparkles (clear of headline glyphs)
    drawSparkle(ctx, 128, 492, 18, '#fde68a');
    drawSparkle(ctx, 952, 412, 20, '#67e8f9');
    drawSparkle(ctx, 148, 1408, 15, '#d8b4fe');
    drawSparkle(ctx, 932, 1408, 16, '#fde68a');
    drawSparkle(ctx, 540, 174, 14, '#fbbf24');

    // Outer neon-gold frame
    const frameGrad = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
    frameGrad.addColorStop(0, '#22d3ee');
    frameGrad.addColorStop(0.5, '#fbbf24');
    frameGrad.addColorStop(1, '#a855f7');
    roundRect(ctx, 36, 36, CARD_W - 72, CARD_H - 72, 48);
    ctx.lineWidth = 5;
    ctx.strokeStyle = frameGrad;
    ctx.stroke();

    // 2. Top Authority Header
    roundRect(ctx, 195, 98, 690, 62, 31);
    ctx.fillStyle = 'rgba(15,23,42,0.88)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#fbbf24';
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.font = '900 28px Inter, Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText("🏆 TAMIL NADU'S #1 TYPING APP", CARD_W / 2, 130);

    // Logo icon
    const logo = await loadImg('img/logo-dark.png');
    if (logo) {
      ctx.save();
      roundRect(ctx, CARD_W / 2 - 74, 192, 148, 148, 34);
      ctx.fillStyle = 'rgba(15,23,42,0.75)';
      ctx.fill();
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#fbbf24';
      ctx.stroke();
      ctx.clip();
      ctx.drawImage(logo, CARD_W / 2 - 66, 200, 132, 132);
      ctx.restore();
    }

    // Bold gradient title
    const titleGrad = ctx.createLinearGradient(200, 380, 880, 440);
    titleGrad.addColorStop(0, '#67e8f9');
    titleGrad.addColorStop(0.5, '#fde68a');
    titleGrad.addColorStop(1, '#ffffff');
    ctx.fillStyle = titleGrad;
    ctx.font = '900 78px Inter, Roboto, sans-serif';
    ctx.fillText('TYPING THALAIVA', CARD_W / 2, 412);

    // Gold 100% Result Target pill
    roundRect(ctx, 260, 466, 560, 58, 29);
    const pillGrad = ctx.createLinearGradient(260, 466, 820, 524);
    pillGrad.addColorStop(0, '#f59e0b');
    pillGrad.addColorStop(0.5, '#fde68a');
    pillGrad.addColorStop(1, '#f59e0b');
    ctx.fillStyle = pillGrad;
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 28px Inter, Roboto, sans-serif';
    ctx.fillText('🌟 100% RESULT TARGET', CARD_W / 2, 496);

    // 3. Hero Streak Block
    roundRect(ctx, 92, 566, CARD_W - 184, 300, 38);
    const streakBg = ctx.createLinearGradient(92, 566, CARD_W - 92, 866);
    streakBg.addColorStop(0, 'rgba(15,23,42,0.88)');
    streakBg.addColorStop(1, 'rgba(46,16,101,0.82)');
    ctx.fillStyle = streakBg;
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(251,191,36,0.85)';
    ctx.stroke();

    ctx.font = '900 100px Inter, Roboto, sans-serif';
    ctx.fillStyle = '#fde68a';
    const streakLabel = `${stats.streak} DAY${stats.streak === 1 ? '' : 'S'}`;
    ctx.fillText(`🔥 ${streakLabel}`, CARD_W / 2, 680);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 56px Inter, Roboto, sans-serif';
    ctx.fillText('STREAK!', CARD_W / 2, 760);

    ctx.fillStyle = '#67e8f9';
    ctx.font = '800 24px Inter, Roboto, sans-serif';
    ctx.fillText('DAILY GRIND UNLOCKED • KEYBOARD MASTER', CARD_W / 2, 824);

    // 4. 2x2 Stats Grid
    ctx.fillStyle = '#fde68a';
    ctx.font = '900 28px Inter, Roboto, sans-serif';
    ctx.fillText('MY DAILY PRACTICE STATS', CARD_W / 2, 932);

    const gridCards = [
      { label: 'TOTAL TIME SPENT', value: stats.timeText, sub: 'Tracked Across Sessions', accent: '#22d3ee' },
      { label: 'TOP SPEED', value: `${stats.topWpm} WPM`, sub: 'Best Verified Run', accent: '#fbbf24' },
      { label: 'ACCURACY', value: `${stats.accuracy}%`, sub: 'DoTE Standard', accent: '#34d399' },
      { label: 'WORDS TYPED', value: `${stats.totalWords.toLocaleString()}`, sub: 'WORDS COMPLETED', accent: '#c084fc' }
    ];
    const startX = 92;
    const startY = 972;
    const gap = 28;
    const cw = (CARD_W - 184 - gap) / 2;
    const ch = 198;

    gridCards.forEach((item, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = startX + col * (cw + gap);
      const y = startY + row * (ch + gap);
      roundRect(ctx, x, y, cw, ch, 28);
      ctx.fillStyle = 'rgba(15,23,42,0.82)';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = item.accent;
      ctx.stroke();

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '800 20px Inter, Roboto, sans-serif';
      ctx.fillText(item.label, x + cw / 2, y + 48);

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 54px Inter, Roboto, sans-serif';
      ctx.fillText(item.value, x + cw / 2, y + 112);

      ctx.fillStyle = item.accent;
      ctx.font = '800 20px Inter, Roboto, sans-serif';
      ctx.fillText(item.sub, x + cw / 2, y + 162);
    });

    // 5. Motivational Footer
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 44px Inter, Roboto, sans-serif';
    ctx.fillText('EXAM READY. NO EXCUSES. 🚀', CARD_W / 2, 1468);

    ctx.fillStyle = '#fde68a';
    ctx.font = '900 32px Inter, Roboto, sans-serif';
    ctx.fillText('DoTE & COA TYPING CHAMPION', CARD_W / 2, 1528);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 24px Inter, Roboto, sans-serif';
    ctx.fillText('PRACTICE EVERY DAY • GET 100% RESULTS', CARD_W / 2, 1578);

    // 6. Google Play CTA Footer
    roundRect(ctx, 290, 1624, 500, 108, 22);
    ctx.fillStyle = '#020617';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#94a3b8';
    ctx.stroke();

    // Play triangle icon
    ctx.save();
    ctx.translate(344, 1678);
    ctx.beginPath();
    ctx.moveTo(-14, -26);
    ctx.lineTo(28, 0);
    ctx.lineTo(-14, 26);
    ctx.closePath();
    const pg = ctx.createLinearGradient(-14, -26, 28, 26);
    pg.addColorStop(0, '#34d399');
    pg.addColorStop(0.5, '#38bdf8');
    pg.addColorStop(1, '#fbbf24');
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 18px Inter, Roboto, sans-serif';
    ctx.fillText('GET IT ON', 392, 1656);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 40px Inter, Roboto, sans-serif';
    ctx.fillText('Google Play', 392, 1696);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 24px Inter, Roboto, sans-serif';
    ctx.fillText('Available on Google Play Store', CARD_W / 2, 1770);

    ctx.fillStyle = '#fde68a';
    ctx.font = '800 23px Inter, Roboto, sans-serif';
    ctx.fillText("Tamil Nadu's Top 1 Typing App", CARD_W / 2, 1808);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 20px Inter, Roboto, sans-serif';
    ctx.fillText(SHARE_HASHTAGS, CARD_W / 2, 1852);

    return canvas;
  }

  function ensureModal() {
    let modal = document.getElementById('streakShareModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'streakShareModal';
    modal.className = 'modalbg';
    modal.style.cssText = 'display:none;align-items:center;justify-content:center;background:rgba(2,6,23,0.88);z-index:10030;overflow-y:auto;padding:14px;';
    modal.innerHTML = `
      <div class="modalcard" style="max-width:420px;width:100%;border-radius:22px;padding:16px;background:var(--card-bg,#fff);border:1.5px solid rgba(251,191,36,0.65);box-shadow:0 24px 60px rgba(0,0,0,0.55);display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <div>
            <div style="font-size:10px;font-weight:900;letter-spacing:0.6px;color:#b45309;text-transform:uppercase;">🔥 Story Ready • 9:16 PNG</div>
            <h3 style="margin:2px 0 0;font-size:16.5px;font-weight:900;color:var(--ink);">Share My Streak Card</h3>
          </div>
          <button type="button" class="ghostbtn" style="padding:5px 10px;font-size:12px;min-height:36px;" onclick="StreakShareCard.close()">✕ Close</button>
        </div>
        <div id="streakSharePreviewWrap" style="width:100%;border-radius:16px;overflow:hidden;background:transparent;display:flex;align-items:center;justify-content:center;min-height:280px;max-height:62vh;">
          <img id="streakSharePreviewImg" alt="" style="width:auto;height:auto;max-width:100%;max-height:62vh;display:none;object-fit:contain;border-radius:14px;box-shadow:0 12px 32px rgba(2,6,23,0.45);">
          <span id="streakShareLoading" style="color:#fde68a;background:#070b1f;padding:18px 24px;border-radius:14px;font-size:13px;font-weight:800;">Generating your 9:16 card…</span>
        </div>
        <div style="display:flex;gap:10px;">
          <button type="button" id="btnShareStreakNow" class="solidbtn" style="flex:1.4;min-height:48px;font-size:14px;font-weight:900;border-radius:12px;background:linear-gradient(135deg,#0f172a,#4c1d95);border:1.5px solid #fbbf24;color:#fff;" onclick="StreakShareCard.share()">
            🚀 Share Now
          </button>
          <button type="button" id="btnSaveStreakImg" class="ghostbtn" style="flex:1;min-height:48px;font-size:13px;font-weight:800;border-radius:12px;" onclick="StreakShareCard.save()">
            💾 Save Image
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    return modal;
  }

  async function open() {
    const modal = ensureModal();
    const imgEl = document.getElementById('streakSharePreviewImg');
    const loadEl = document.getElementById('streakShareLoading');
    const wrapEl = document.getElementById('streakSharePreviewWrap');
    modal.style.display = 'flex';
    if (loadEl) { loadEl.style.display = 'inline'; loadEl.textContent = 'Generating your 9:16 card…'; }
    if (imgEl) imgEl.style.display = 'none';
    try {
      const stats = collectRealStats();
      const canvas = await renderCardCanvas(stats);
      try {
        _lastDataUrl = canvas.toDataURL('image/png');
        _lastBlob = null;
      } catch (taintErr) {
        _lastDataUrl = '';
        _lastBlob = null;
        if (wrapEl) {
          canvas.style.cssText = 'max-width:100%;max-height:60vh;width:auto;height:auto;display:block;';
          wrapEl.innerHTML = '';
          wrapEl.appendChild(canvas);
          return;
        }
      }
      if (imgEl && _lastDataUrl) {
        imgEl.onload = () => {
          imgEl.style.display = 'block';
          if (loadEl) loadEl.style.display = 'none';
        };
        imgEl.src = _lastDataUrl;
      }
    } catch (e) {
      if (loadEl) loadEl.textContent = 'Could not generate card. Please retry.';
      if (typeof toast === 'function') toast('⚠️ Could not generate share card.');
    }
  }

  function close() {
    const modal = document.getElementById('streakShareModal');
    if (modal) modal.style.display = 'none';
  }

  function getShareCaption() {
    const stats = collectRealStats();
    return `🔥 ${stats.streak} Day Streak on Typing Thalaiva! Top Speed: ${stats.topWpm} WPM | Accuracy: ${stats.accuracy}% (DoTE Standard). Practice with Tamil Nadu's Top 1 Typing App: ${PLAY_STORE_URL} ${SHARE_HASHTAGS}`;
  }

  async function share() {
    const caption = getShareCaption();
    try {
      const cap = window.Capacitor && window.Capacitor.Plugins;
      if (cap && cap.Filesystem && cap.Share && _lastDataUrl) {
        const b64 = _lastDataUrl.split(',')[1];
        const fileName = `typing-thalaiva-streak-${Date.now()}.png`;
        const written = await cap.Filesystem.writeFile({
          path: fileName,
          data: b64,
          directory: 'CACHE'
        });
        await cap.Share.share({
          title: 'Typing Thalaiva — My Daily Streak!',
          text: caption,
          url: written.uri,
          dialogTitle: 'Share your streak card'
        });
        return;
      }
      if (navigator.share && _lastDataUrl && typeof File === 'function') {
        if (!_lastBlob && typeof fetch === 'function') {
          try { _lastBlob = await (await fetch(_lastDataUrl)).blob(); } catch (_) {}
        }
        if (_lastBlob) {
          const file = new File([_lastBlob], 'typing-thalaiva-streak.png', { type: 'image/png' });
          if (!navigator.canShare || navigator.canShare({ files: [file] })) {
            await navigator.share({ title: 'Typing Thalaiva — My Daily Streak!', text: caption, files: [file] });
            return;
          }
        }
      }
      save();
      if (typeof toast === 'function') toast('💾 Saved image! Share it on Instagram/WhatsApp Status.');
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      save();
    }
  }

  function save() {
    if (!_lastDataUrl) return;
    try {
      const a = document.createElement('a');
      a.href = _lastDataUrl;
      a.download = 'typing-thalaiva-streak-card.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (typeof toast === 'function') toast('💾 Streak card saved!');
    } catch (_) {
      if (typeof toast === 'function') toast('⚠️ Could not save image.');
    }
  }

  window.StreakShareCard = { open, close, share, save, collectRealStats, renderCardCanvas, getShareCaption };
})(window);
