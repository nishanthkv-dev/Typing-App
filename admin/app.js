let currentSection = 'overview';
let cachedCourses = [];
let cachedCoupons = [];

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return esc(iso);
  return d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
}

function statusPill(status) {
  const map = {
    verified: ['Verified', 'pill-success'],
    free_enrollment: ['Free Coupon (₹0)', 'pill-purple'],
    payment_verified: ['Payment Verified', 'pill-success'],
    active: ['Active', 'pill-primary'],
    exam_date_pending: ['Exam Date Pending', 'pill-warning'],
    scheduled: ['Exam Scheduled', 'pill-primary'],
    completed: ['Completed', 'pill-success'],
    rebooking_eligible: ['Rebooking Eligible', 'pill-purple'],
    payment_pending: ['Payment Pending', 'pill-warning'],
    pending: ['Pending', 'pill-warning'],
    failed: ['Failed', 'pill-danger'],
    cancelled: ['Cancelled', 'pill-danger']
  };
  const [label, cls] = map[status] || [status || 'Unknown', 'pill-muted'];
  return `<span class="pill ${cls}">${esc(label)}</span>`;
}

function showGlobalAlert(msg, type = 'success') {
  const box = document.getElementById('globalAlert');
  box.textContent = msg;
  box.className = `alert show alert-${type === 'error' ? 'error' : 'success'}`;
  setTimeout(() => box.classList.remove('show'), 4500);
}

async function apiFetch(url, opts = {}) {
  const res = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts
  });
  if (res.status === 401) {
    window.location.replace('/admin/login');
    throw new Error('Unauthorized');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function toggleSidebar(open) {
  document.getElementById('sidebar').classList.toggle('open', open);
  document.getElementById('sidebarOverlay').classList.toggle('open', open);
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

function switchSection(section) {
  currentSection = section;
  document.querySelectorAll('.section-view').forEach(el => el.classList.remove('active'));
  document.getElementById(`sec-${section}`).classList.add('active');
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.section === section);
  });
  const titles = {
    overview: 'Overview',
    enrollments: 'Enrollments & Exam Scheduling',
    coupons: 'Coupons & Discounts',
    purchases: 'Purchases & Payment Verification',
    students: 'Registered Students',
    courses: 'Course Catalog',
    audit: 'Security & Audit Logs',
    coa: 'COA App — Students & Payments'
  };
  document.getElementById('pageTitle').textContent = titles[section] || 'Admin Dashboard';
  toggleSidebar(false);
  refreshCurrentSection();
}

function refreshCurrentSection() {
  if (currentSection === 'overview') return loadOverview();
  if (currentSection === 'enrollments') return loadEnrollments();
  if (currentSection === 'coupons') return loadCoupons();
  if (currentSection === 'purchases') return loadPurchases();
  if (currentSection === 'students') return loadStudents();
  if (currentSection === 'courses') return loadCourses();
  if (currentSection === 'audit') return loadAuditLogs();
  if (currentSection === 'coa') return loadCoaSection();
}

async function loadOverview() {
  try {
    const data = await apiFetch('/api/admin/overview');
    const m = data.metrics;
    const cards = [
      ['Total Students', m.totalStudents, `Today: ${m.joinedToday || 0} · Week: ${m.joinedThisWeek || 0}`],
      ['Active Enrollments', m.activeEnrollments, `${m.expiredEnrollments || 0} expired · ${m.expiringSoonEnrollments || 0} expiring ≤7d`],
      ['Scheduled Exams', m.scheduledExams, `${m.upcomingCentralExams || 0} upcoming central exams`],
      ['Payments Summary', `₹${m.totalRevenueInr}`, `Today: ₹${m.todayRevenueInr || 0} · Avg: ₹${m.avgPaymentInr || 0}`],
      ['Payment States', `${m.verifiedPaymentsCount || 0} Paid`, `Pending: ${m.pendingPayments} · Failed: ${m.failedPayments || 0} · Cancelled: ${m.cancelledPayments || 0}`],
      ['Coupons & Discounts', m.activeCoupons, `${m.couponRedemptionsCount} redeemed · ₹${m.totalDiscountInr} off`]
    ];
    document.getElementById('overviewKpis').innerHTML = cards.map(([label, val, sub]) => `
      <div class="kpi-card">
        <div class="kpi-label">${esc(label)}</div>
        <div class="kpi-val">${esc(val)}</div>
        <div class="kpi-sub">${esc(sub)}</div>
      </div>
    `).join('');

    const tbody = document.getElementById('overviewRecentPurchases');
    if (!data.recentPurchases.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="color:var(--muted);text-align:center;">No purchases or enrollments recorded yet.</td></tr>';
      return;
    }
    tbody.innerHTML = data.recentPurchases.map(p => `
      <tr>
        <td><b>${esc(p.userName)}</b><br><span style="color:var(--muted);font-size:11px;">${esc(p.userEmail)}</span></td>
        <td>${esc(p.courseTitle)}</td>
        <td>${p.couponCode ? `<span class="pill pill-purple">${esc(p.couponCode)}</span>` : '—'}</td>
        <td>₹${esc(p.originalAmount)}</td>
        <td><b>₹${esc(p.finalAmount)}</b></td>
        <td>${statusPill(p.paymentStatus)}</td>
        <td>${fmtDate(p.createdAt)}</td>
      </tr>
    `).join('');
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function ensureCoursesLoaded() {
  const data = await apiFetch('/api/admin/courses');
  cachedCourses = data.courses || [];
  const filterSel = document.getElementById('enrCourseFilter');
  if (filterSel) {
    const prev = filterSel.value;
    filterSel.innerHTML = '<option value="">All Courses</option>' + cachedCourses.map(c =>
      `<option value="${esc(c.id)}">${esc(c.title)}</option>`
    ).join('');
    filterSel.value = prev;
  }
  return cachedCourses;
}

async function loadEnrollments() {
  try {
    loadCentralExams();
    await ensureCoursesLoaded();
    const q = encodeURIComponent(document.getElementById('enrSearch').value.trim());
    const status = encodeURIComponent(document.getElementById('enrStatusFilter').value);
    const courseId = encodeURIComponent(document.getElementById('enrCourseFilter').value);
    const data = await apiFetch(`/api/admin/enrollments?q=${q}&status=${status}&courseId=${courseId}`);
    const tbody = document.getElementById('enrollmentsTableBody');

    if (!data.enrollments.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="color:var(--muted);text-align:center;">No matching enrollments found.</td></tr>';
      return;
    }

    tbody.innerHTML = data.enrollments.map(e => `
      <tr>
        <td><b>${esc(e.id)}</b><br><span class="pill pill-muted">Attempt #${esc(e.attemptNumber)}</span></td>
        <td><b>${esc(e.studentName)}</b><br><span style="color:var(--muted);font-size:11px;">${esc(e.studentEmail)}</span></td>
        <td>${esc(e.courseTitle)}</td>
        <td>
          ${statusPill(e.paymentStatus)}
          ${e.purchase ? `<div style="font-size:11px;color:var(--muted);margin-top:4px;">₹${esc(e.purchase.finalAmount)}${e.purchase.couponCode ? ` (${esc(e.purchase.couponCode)})` : ''}</div>` : ''}
        </td>
        <td>${statusPill(e.status)}</td>
        <td>
          <div style="font-weight:700;">${esc(e.examDisplayStatus)}</div>
          <div style="font-size:11px;color:var(--muted);">${esc(e.examCenter || '')}</div>
          ${e.scoreSummary ? `<div style="font-size:11px;color:var(--success);font-weight:700;">Result: ${esc(e.scoreSummary)}</div>` : ''}
        </td>
        <td>
          <div class="actions-cell">
            ${e.status === 'payment_pending' ? `<button class="btn btn-success btn-sm" onclick="activateEnrollment('${esc(e.id)}')">Verify &amp; Activate</button>` : ''}
            ${e.status !== 'cancelled' && e.status !== 'completed' && e.status !== 'rebooking_eligible'
              ? `<button class="btn btn-primary btn-sm" onclick="openScheduleModal('${esc(e.id)}','${esc(e.examDate || '')}','${esc(e.examSlot || '10:00 AM Batch')}','${esc(e.examCenter || '')}','${esc(e.examRemarks || '')}')">📅 ${e.examDate ? 'Reschedule' : 'Assign Exam'}</button>`
              : ''}
            ${e.status === 'scheduled' || e.status === 'exam_date_pending' || e.status === 'active'
              ? `<button class="btn btn-success btn-sm" onclick="openCompleteModal('${esc(e.id)}')">🏁 Complete</button>`
              : ''}
            ${e.status === 'completed' && !e.rebookingAllowed
              ? `<button class="btn btn-warning btn-sm" onclick="enableRebooking('${esc(e.id)}')">🔁 Enable Rebooking</button>`
              : ''}
          </div>
        </td>
      </tr>
    `).join('');
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function activateEnrollment(id) {
  try {
    await apiFetch(`/api/admin/enrollments/${encodeURIComponent(id)}/activate`, { method: 'POST', body: '{}' });
    showGlobalAlert('Enrollment verified and activated.');
    loadEnrollments();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

function openScheduleModal(id, examDate, slot, center, remarks) {
  document.getElementById('schEnrollmentId').value = id;
  document.getElementById('schExamDate').value = examDate || '';
  document.getElementById('schExamSlot').value = slot || '10:00 AM Batch';
  document.getElementById('schExamCenter').value = center || 'Sri Kalaimagal Typewriting Institute, Gummidipoondi';
  document.getElementById('schExamRemarks').value = remarks || '';
  document.getElementById('scheduleModal').classList.add('open');
}

async function submitScheduleForm(e) {
  e.preventDefault();
  const id = document.getElementById('schEnrollmentId').value;
  try {
    await apiFetch(`/api/admin/enrollments/${encodeURIComponent(id)}/schedule-exam`, {
      method: 'POST',
      body: JSON.stringify({
        examDate: document.getElementById('schExamDate').value,
        examSlot: document.getElementById('schExamSlot').value,
        examCenter: document.getElementById('schExamCenter').value,
        examRemarks: document.getElementById('schExamRemarks').value
      })
    });
    closeModal('scheduleModal');
    showGlobalAlert('Exam date saved & student notified.');
    loadEnrollments();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

function openCompleteModal(id) {
  document.getElementById('cmpEnrollmentId').value = id;
  document.getElementById('cmpScoreSummary').value = '';
  document.getElementById('cmpRemarks').value = '';
  document.getElementById('cmpEnableRebooking').checked = false;
  document.getElementById('completeModal').classList.add('open');
}

async function submitCompleteForm(e) {
  e.preventDefault();
  const id = document.getElementById('cmpEnrollmentId').value;
  try {
    await apiFetch(`/api/admin/enrollments/${encodeURIComponent(id)}/complete-exam`, {
      method: 'POST',
      body: JSON.stringify({
        scoreSummary: document.getElementById('cmpScoreSummary').value,
        examRemarks: document.getElementById('cmpRemarks').value,
        enableRebooking: document.getElementById('cmpEnableRebooking').checked
      })
    });
    closeModal('completeModal');
    showGlobalAlert('Examination marked completed.');
    loadEnrollments();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function enableRebooking(id) {
  try {
    await apiFetch(`/api/admin/enrollments/${encodeURIComponent(id)}/enable-rebooking`, { method: 'POST', body: '{}' });
    showGlobalAlert('Rebooking enabled for student.');
    loadEnrollments();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function loadCoupons() {
  try {
    await ensureCoursesLoaded();
    const data = await apiFetch('/api/admin/coupons');
    cachedCoupons = data.coupons || [];
    const tbody = document.getElementById('couponsTableBody');
    if (!cachedCoupons.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="color:var(--muted);text-align:center;">No coupons created yet. Click "+ Create Coupon" to add one (e.g. WELCOME100, TYPE25).</td></tr>';
      return;
    }

    tbody.innerHTML = cachedCoupons.map(c => {
      const discLabel = c.discountType === 'free_100'
        ? '100% Free (₹0)'
        : c.discountType === 'percentage'
          ? `${c.discountValue}% Off`
          : `₹${c.discountValue} Flat Off`;
      const coursesLabel = (!c.applicableCourseIds || !c.applicableCourseIds.length)
        ? 'All Courses'
        : c.applicableCourseIds.map(id => {
          const found = cachedCourses.find(x => x.id === id);
          return found ? found.title : id;
        }).join(', ');
      const quotaLabel = c.maxRedemptions ? `${c.redemptionCount} / ${c.maxRedemptions}` : `${c.redemptionCount} / ∞`;
      return `
        <tr>
          <td><b>${esc(c.code)}</b><br><span style="font-size:11px;color:var(--muted);">${esc(c.description || '')}</span></td>
          <td><span class="pill ${c.discountType === 'free_100' ? 'pill-purple' : 'pill-primary'}">${esc(discLabel)}</span></td>
          <td style="font-size:11.5px;">${esc(coursesLabel)}</td>
          <td><b>${esc(quotaLabel)}</b><br><span style="font-size:11px;color:var(--muted);">Max ${esc(c.perStudentLimit)}/student</span></td>
          <td>${c.expiresAt ? fmtDate(c.expiresAt) : 'No expiry'}</td>
          <td>${c.active ? '<span class="pill pill-success">Active</span>' : '<span class="pill pill-muted">Inactive</span>'}</td>
          <td>
            <div class="actions-cell">
              <button class="btn btn-ghost btn-sm" onclick="viewCouponRedemptions('${esc(c.id)}','${esc(c.code)}')">👥 Redemptions</button>
              <button class="btn btn-ghost btn-sm" onclick="editCoupon('${esc(c.id)}')">✏️ Edit</button>
              <button class="btn ${c.active ? 'btn-warning' : 'btn-success'} btn-sm" onclick="toggleCoupon('${esc(c.id)}', ${!c.active})">
                ${c.active ? 'Disable' : 'Activate'}
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function openCouponModal(coupon = null) {
  await ensureCoursesLoaded();
  document.getElementById('cpnEditId').value = coupon ? coupon.id : '';
  document.getElementById('couponModalTitle').textContent = coupon ? `Edit Coupon: ${coupon.code}` : 'Create Coupon';
  document.getElementById('cpnCode').value = coupon ? coupon.code : '';
  document.getElementById('cpnCode').disabled = Boolean(coupon);
  document.getElementById('cpnType').value = coupon ? coupon.discountType : 'free_100';
  document.getElementById('cpnType').disabled = Boolean(coupon);
  document.getElementById('cpnValue').value = coupon ? coupon.discountValue : 100;
  document.getElementById('cpnValue').disabled = Boolean(coupon);
  document.getElementById('cpnMinPurchase').value = coupon ? (coupon.minPurchaseAmount || 0) : 0;
  document.getElementById('cpnMaxRedemptions').value = coupon && coupon.maxRedemptions ? coupon.maxRedemptions : '';
  document.getElementById('cpnPerStudentLimit').value = coupon ? (coupon.perStudentLimit || 1) : 1;
  document.getElementById('cpnExpiresAt').value = coupon && coupon.expiresAt ? coupon.expiresAt.slice(0, 10) : '';
  document.getElementById('cpnActive').value = coupon ? String(Boolean(coupon.active)) : 'true';
  document.getElementById('cpnDescription').value = coupon ? (coupon.description || '') : '';

  const selectedIds = coupon && Array.isArray(coupon.applicableCourseIds) ? coupon.applicableCourseIds : [];
  document.getElementById('cpnCourseCheckboxes').innerHTML = cachedCourses.map(c => `
    <label>
      <input type="checkbox" class="cpn-course-chk" value="${esc(c.id)}" ${selectedIds.includes(c.id) ? 'checked' : ''} />
      <span>${esc(c.title)} (₹${esc(c.priceInr)})</span>
    </label>
  `).join('');

  onCouponTypeChange();
  document.getElementById('couponModal').classList.add('open');
}

function onCouponTypeChange() {
  const type = document.getElementById('cpnType').value;
  const valInput = document.getElementById('cpnValue');
  if (type === 'free_100') {
    valInput.value = 100;
    valInput.readOnly = true;
  } else {
    valInput.readOnly = false;
  }
}

function editCoupon(id) {
  const found = cachedCoupons.find(c => c.id === id);
  if (found) openCouponModal(found);
}

async function submitCouponForm(e) {
  e.preventDefault();
  const editId = document.getElementById('cpnEditId').value;
  const applicableCourseIds = Array.from(document.querySelectorAll('.cpn-course-chk:checked')).map(el => el.value);
  const expiresRaw = document.getElementById('cpnExpiresAt').value;
  const payload = {
    description: document.getElementById('cpnDescription').value.trim(),
    applicableCourseIds,
    maxRedemptions: document.getElementById('cpnMaxRedemptions').value ? Number(document.getElementById('cpnMaxRedemptions').value) : null,
    perStudentLimit: Number(document.getElementById('cpnPerStudentLimit').value || 1),
    minPurchaseAmount: Number(document.getElementById('cpnMinPurchase').value || 0),
    expiresAt: expiresRaw ? new Date(`${expiresRaw}T23:59:59.999Z`).toISOString() : null,
    active: document.getElementById('cpnActive').value === 'true'
  };

  try {
    if (editId) {
      await apiFetch(`/api/admin/coupons/${encodeURIComponent(editId)}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      showGlobalAlert('Coupon updated.');
    } else {
      await apiFetch('/api/admin/coupons', {
        method: 'POST',
        body: JSON.stringify({
          ...payload,
          code: document.getElementById('cpnCode').value.trim().toUpperCase(),
          discountType: document.getElementById('cpnType').value,
          discountValue: Number(document.getElementById('cpnValue').value || 0)
        })
      });
      showGlobalAlert('Coupon created.');
    }
    closeModal('couponModal');
    loadCoupons();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function toggleCoupon(id, nextActive) {
  try {
    await apiFetch(`/api/admin/coupons/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ active: nextActive })
    });
    showGlobalAlert(`Coupon ${nextActive ? 'activated' : 'disabled'}.`);
    loadCoupons();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function viewCouponRedemptions(id, code) {
  try {
    const data = await apiFetch(`/api/admin/coupons/${encodeURIComponent(id)}/redemptions`);
    document.getElementById('redemptionsModalTitle').textContent = `Redemptions — ${code}`;
    const tbody = document.getElementById('redemptionsTableBody');
    if (!data.redemptions.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted);">No students have redeemed this coupon yet.</td></tr>';
    } else {
      tbody.innerHTML = data.redemptions.map(r => `
        <tr>
          <td><b>${esc(r.studentName)}</b><br><span style="font-size:11px;color:var(--muted);">${esc(r.studentEmail)}</span></td>
          <td>${esc(r.courseTitle)}</td>
          <td>₹${esc(r.originalPrice)} − ₹${esc(r.discountAmount)} = <b>₹${esc(r.finalPrice)}</b></td>
          <td>${statusPill(r.status)}</td>
          <td>${fmtDate(r.redeemedAt)}</td>
        </tr>
      `).join('');
    }
    document.getElementById('redemptionsModal').classList.add('open');
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function loadPurchases() {
  try {
    const q = encodeURIComponent(document.getElementById('purSearch').value.trim());
    const status = encodeURIComponent(document.getElementById('purStatusFilter').value);
    const data = await apiFetch(`/api/admin/purchases?q=${q}&status=${status}`);
    const tbody = document.getElementById('purchasesTableBody');
    if (!data.purchases.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="color:var(--muted);text-align:center;">No purchases found.</td></tr>';
      return;
    }
    tbody.innerHTML = data.purchases.map(p => `
      <tr>
        <td><b>${esc(p.id)}</b><br><span style="font-size:11px;color:var(--muted);">${esc(p.transactionRef || '')}</span></td>
        <td><b>${esc(p.studentName)}</b><br><span style="font-size:11px;color:var(--muted);">${esc(p.studentEmail)}</span></td>
        <td>${esc(p.courseTitle)} <span class="pill pill-muted">Attempt #${esc(p.attemptNumber || 1)}</span></td>
        <td>${p.couponCode ? `<span class="pill pill-purple">${esc(p.couponCode)}</span>` : '—'}</td>
        <td>₹${esc(p.originalAmount)} − ₹${esc(p.discountAmount)} = <b>₹${esc(p.finalAmount)}</b></td>
        <td>${esc(p.paymentMethod)}</td>
        <td>${statusPill(p.paymentStatus)}</td>
        <td>
          <div class="actions-cell">
            ${p.paymentStatus === 'pending' ? `
              <button class="btn btn-success btn-sm" onclick="verifyPurchase('${esc(p.id)}','verified')">✅ Verify Payment</button>
              <button class="btn btn-danger btn-sm" onclick="verifyPurchase('${esc(p.id)}','failed')">✕ Reject</button>
            ` : '—'}
          </div>
        </td>
      </tr>
    `).join('');
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function verifyPurchase(id, status) {
  try {
    await apiFetch(`/api/admin/purchases/${encodeURIComponent(id)}/verify`, {
      method: 'POST',
      body: JSON.stringify({ status })
    });
    showGlobalAlert(`Purchase marked ${status}.`);
    loadPurchases();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function loadCentralExams() {
  try {
    const data = await apiFetch('/api/admin/exams');
    const tbody = document.getElementById('centralExamsTableBody');
    if (!tbody) return;
    const list = data.exams || [];
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="color:var(--muted);text-align:center;">No central exams configured yet.</td></tr>';
      return;
    }
    tbody.innerHTML = list.map(ex => `
      <tr>
        <td><b>${esc(ex.name)}</b></td>
        <td>${esc(ex.date)}</td>
        <td>${esc(ex.registrationDeadline || '—')}</td>
        <td>${ex.archived ? '<span class="pill pill-muted">Archived</span>' : '<span class="pill pill-success">Active</span>'}</td>
        <td>${ex.archived ? '—' : `<button class="btn btn-ghost btn-sm" onclick="archiveCentralExam('${esc(ex.id)}')">🗄️ Archive</button>`}</td>
      </tr>
    `).join('');
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function createCentralExam() {
  const name = (document.getElementById('newExamName')?.value || '').trim();
  const date = (document.getElementById('newExamDate')?.value || '').trim();
  const registrationDeadline = (document.getElementById('newExamDeadline')?.value || '').trim();
  if (!name || !date) return showGlobalAlert('Exam name and date are required.', 'error');
  try {
    await apiFetch('/api/admin/exams', { method: 'POST', body: JSON.stringify({ name, date, registrationDeadline }) });
    document.getElementById('newExamName').value = '';
    loadCentralExams();
  } catch (err) { showGlobalAlert(err.message, 'error'); }
}

async function archiveCentralExam(id) {
  if (!confirm('Archive this exam?')) return;
  try {
    await apiFetch(`/api/admin/exams/${encodeURIComponent(id)}`, { method: 'DELETE' });
    loadCentralExams();
  } catch (err) { showGlobalAlert(err.message, 'error'); }
}

let cachedStudentsList = [];
const selectedStuIds = new Set();
let pendingStuExpiryIds = [];
let pendingStuDeleteIds = [];

function getEffectiveTypingExpiry(s) {
  if (s.accessExpiresAt || s.expiresAt) return s.accessExpiresAt || s.expiresAt;
  const dates = (s.enrollments || []).map(e => e.expiresAt).filter(Boolean).sort().reverse();
  return dates[0] || null;
}

function updateStuBulkBar() {
  const bar = document.getElementById('stuBulkBar');
  const countEl = document.getElementById('stuBulkCount');
  const selectAll = document.getElementById('stuSelectAll');
  const count = selectedStuIds.size;
  if (bar) bar.classList.toggle('show', count > 0);
  if (countEl) countEl.textContent = `${count} student${count === 1 ? '' : 's'} selected`;
  if (selectAll) {
    const visibleIds = cachedStudentsList.map(s => s.id);
    const checkedVisible = visibleIds.filter(id => selectedStuIds.has(id)).length;
    selectAll.checked = visibleIds.length > 0 && checkedVisible === visibleIds.length;
    selectAll.indeterminate = checkedVisible > 0 && checkedVisible < visibleIds.length;
  }
}

function toggleStuSelection(id, checked) {
  if (checked) selectedStuIds.add(id);
  else selectedStuIds.delete(id);
  updateStuBulkBar();
}

function toggleSelectAllStudents(checked) {
  if (checked) cachedStudentsList.forEach(s => selectedStuIds.add(s.id));
  else cachedStudentsList.forEach(s => selectedStuIds.delete(s.id));
  document.querySelectorAll('.stu-row-cb').forEach(cb => { cb.checked = checked; });
  updateStuBulkBar();
}

function clearStuSelection() {
  selectedStuIds.clear();
  document.querySelectorAll('.stu-row-cb').forEach(cb => { cb.checked = false; });
  updateStuBulkBar();
}

async function loadStudents() {
  try {
    const q = encodeURIComponent(document.getElementById('stuSearch').value.trim());
    const data = await apiFetch(`/api/admin/students?q=${q}`);
    cachedStudentsList = Array.isArray(data.students) ? data.students : [];
    const validIds = new Set(cachedStudentsList.map(s => s.id));
    [...selectedStuIds].forEach(id => { if (!validIds.has(id)) selectedStuIds.delete(id); });
    const tbody = document.getElementById('studentsTableBody');
    if (!cachedStudentsList.length) {
      tbody.innerHTML = '<tr><td colspan="9" style="color:var(--muted);text-align:center;padding:24px;">No students registered yet.</td></tr>';
      updateStuBulkBar();
      return;
    }
    tbody.innerHTML = cachedStudentsList.map(s => {
      const effExp = getEffectiveTypingExpiry(s);
      const isExpired = effExp && Date.parse(effExp) < Date.now();
      const expBadge = effExp
        ? (isExpired
            ? `<span class="pill pill-danger">Expired · ${fmtDate(effExp)}</span>`
            : `<span class="pill pill-success">${fmtDate(effExp)}</span>`)
        : '<span style="color:#94a3b8;font-size:12px;">No Expiry</span>';
      const expVal = effExp ? String(effExp).slice(0, 10) : '';
      const safeName = esc((s.name || 'Student').replace(/'/g, ''));
      const safeEmail = esc((s.email || '').replace(/'/g, ''));
      const checked = selectedStuIds.has(s.id) ? 'checked' : '';
      return `
      <tr>
        <td><input type="checkbox" class="bulk-cb stu-row-cb" ${checked} aria-label="Select ${safeName}" onchange="toggleStuSelection('${esc(s.id)}', this.checked)" /></td>
        <td><b>${esc(s.name)}</b><br><span style="font-size:11px;color:var(--muted);">${esc(s.email)} ${s.phone ? '• ' + esc(s.phone) : ''}</span></td>
        <td>${esc(s.city || '—')}</td>
        <td>${(s.authProviders || []).map(pr => `<span class="pill pill-primary">${esc(pr)}</span>`).join(' ')}</td>
        <td>
          ${s.enrollments.length
            ? s.enrollments.map(e => `<div style="margin-bottom:4px;"><b>${esc(e.courseTitle)}</b> (#${esc(e.attemptNumber)}) ${statusPill(e.status)}</div>`).join('')
            : '<span style="color:var(--muted);">No enrollments yet</span>'}
        </td>
        <td>${s.couponsUsed.length ? s.couponsUsed.map(c => `<span class="pill pill-purple">${esc(c)}</span>`).join(' ') : '—'}</td>
        <td>${expBadge}</td>
        <td>${fmtDate(s.createdAt)}</td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn btn-ghost btn-sm" onclick="openStuSingleExpiryModal('${esc(s.id)}', '${safeName}', '${safeEmail}', '${esc(expVal)}')">📅 Expiry</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="promptDeleteSingleTypingStudent('${esc(s.id)}', '${safeName}', '${safeEmail}')">🗑️ Delete</button>
        </td>
      </tr>`;
    }).join('');
    updateStuBulkBar();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

function openStuSingleExpiryModal(id, name, email, currentDate) {
  pendingStuExpiryIds = [id];
  document.getElementById('stuExpiryTitle').textContent = 'Set Student Expiry Date';
  document.getElementById('stuExpirySubtitle').textContent = `${name}${email ? ' (' + email + ')' : ''}`;
  document.getElementById('stuExpiryDateInput').value = currentDate || '';
  document.getElementById('stuExpiryModal').classList.add('open');
}

function openStuBulkExpiryModal() {
  if (!selectedStuIds.size) return;
  pendingStuExpiryIds = [...selectedStuIds];
  document.getElementById('stuExpiryTitle').textContent = `Bulk Set Expiry (${pendingStuExpiryIds.length} Students)`;
  document.getElementById('stuExpirySubtitle').textContent =
    `Applies this expiry date to all ${pendingStuExpiryIds.length} selected Typing App student${pendingStuExpiryIds.length === 1 ? '' : 's'} and their enrollments.`;
  document.getElementById('stuExpiryDateInput').value = '';
  document.getElementById('stuExpiryModal').classList.add('open');
}

async function saveStuExpiry(clear) {
  if (!pendingStuExpiryIds.length) return;
  const dateVal = document.getElementById('stuExpiryDateInput').value.trim();
  if (!clear && !dateVal) {
    showGlobalAlert('Please choose an expiry date or click Clear Expiry.', 'error');
    return;
  }
  try {
    const res = await apiFetch('/api/admin/students/bulk-expiry', {
      method: 'POST',
      body: JSON.stringify({
        studentIds: pendingStuExpiryIds,
        expiryDate: clear ? null : dateVal,
        clear: Boolean(clear)
      })
    });
    closeModal('stuExpiryModal');
    const n = res.updatedCount ?? pendingStuExpiryIds.length;
    pendingStuExpiryIds = [];
    clearStuSelection();
    showGlobalAlert(clear ? `Cleared expiry for ${n} student(s).` : `Set expiry date (${dateVal}) for ${n} student(s).`);
    loadStudents();
    if (currentSection === 'overview') loadOverview();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

function promptDeleteSingleTypingStudent(id, name, email) {
  pendingStuDeleteIds = [id];
  document.getElementById('stuDeleteTitle').textContent = 'Delete Typing App Student?';
  document.getElementById('stuDeleteText').innerHTML =
    `Permanently remove <strong>${esc(name)}</strong> (${esc(email || id)}) from the Typing App? This does not affect COA App accounts.`;
  const prev = document.getElementById('stuDeletePreview');
  prev.style.display = 'none';
  prev.innerHTML = '';
  document.getElementById('stuDeleteConfirmBtn').textContent = '🗑️ Delete Student';
  document.getElementById('stuDeleteModal').classList.add('open');
}

function promptStuBulkDelete() {
  if (!selectedStuIds.size) return;
  pendingStuDeleteIds = [...selectedStuIds];
  const victims = cachedStudentsList.filter(s => selectedStuIds.has(s.id));
  document.getElementById('stuDeleteTitle').textContent = `Delete ${pendingStuDeleteIds.length} Typing App Students?`;
  document.getElementById('stuDeleteText').innerHTML =
    `You are about to permanently delete <strong>${pendingStuDeleteIds.length} selected Typing App student${pendingStuDeleteIds.length === 1 ? '' : 's'}</strong>. This only removes Typing App accounts and will never touch COA App records.`;
  const prev = document.getElementById('stuDeletePreview');
  prev.style.display = 'block';
  prev.innerHTML = victims.map(v => `• <strong>${esc(v.name || 'Student')}</strong> (${esc(v.email || v.id)})`).join('<br>');
  document.getElementById('stuDeleteConfirmBtn').textContent = `🗑️ Delete ${pendingStuDeleteIds.length} Selected`;
  document.getElementById('stuDeleteModal').classList.add('open');
}

async function confirmDeleteTypingStudents() {
  if (!pendingStuDeleteIds.length) return;
  const ids = [...pendingStuDeleteIds];
  try {
    if (ids.length === 1) {
      await apiFetch(`/api/admin/students/${encodeURIComponent(ids[0])}`, { method: 'DELETE' });
      showGlobalAlert('Typing App student deleted successfully.');
    } else {
      const res = await apiFetch('/api/admin/students/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ studentIds: ids })
      });
      showGlobalAlert(`Deleted ${res.deletedCount ?? ids.length} Typing App students.`);
    }
    closeModal('stuDeleteModal');
    pendingStuDeleteIds = [];
    clearStuSelection();
    loadStudents();
    if (currentSection === 'overview') loadOverview();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function downloadStudentsPdf() {
  const btn = document.getElementById('btnDownloadStudentsPdf');
  const origText = btn ? btn.textContent : '';
  try {
    if (btn) { btn.disabled = true; btn.textContent = 'Generating PDF...'; }
    const q = encodeURIComponent((document.getElementById('stuSearch')?.value || '').trim());
    const data = await apiFetch(`/api/admin/students?q=${q}`);
    const list = Array.isArray(data.students) ? data.students : cachedStudentsList;
    if (!list.length) {
      showGlobalAlert('No student records to export.', 'error');
      return;
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 28;
    let y = 36;

    doc.setFillColor(30, 58, 138);
    doc.rect(0, 0, pageW, 56, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text('Typing Thalaiva — Registered Student Details', margin, 26);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text(`Generated: ${new Date().toLocaleString()}   |   Total Students: ${list.length}`, margin, 42);

    y = 74;
    const cols = [
      { label: '#', w: 28 },
      { label: 'Name', w: 120 },
      { label: 'Email', w: 165 },
      { label: 'Phone', w: 85 },
      { label: 'City', w: 75 },
      { label: 'Providers', w: 70 },
      { label: 'Enrollments', w: 165 },
      { label: 'Joined', w: 76 }
    ];

    const drawHeader = () => {
      doc.setFillColor(239, 246, 255);
      doc.rect(margin, y, cols.reduce((a, c) => a + c.w, 0), 22, 'F');
      doc.setTextColor(30, 58, 138);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      let x = margin + 4;
      cols.forEach(c => { doc.text(c.label, x, y + 14); x += c.w; });
      y += 22;
    };

    drawHeader();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);

    list.forEach((s, idx) => {
      const enrStr = (s.enrollments && s.enrollments.length)
        ? s.enrollments.map(e => `${e.courseTitle || e.courseId} (${e.status})`).join(', ')
        : 'None';
      const vals = [
        String(idx + 1),
        String(s.name || '—'),
        String(s.email || '—'),
        String(s.phone || '—'),
        String(s.city || '—'),
        (s.authProviders || []).join(', ') || '—',
        enrStr,
        fmtDate(s.createdAt)
      ];
      const wrapped = vals.map((v, i) => doc.splitTextToSize(v, cols[i].w - 8));
      const maxLines = Math.max(...wrapped.map(w => w.length), 1);
      const rowH = maxLines * 11 + 8;

      if (y + rowH > pageH - 28) {
        doc.addPage();
        y = 32;
        drawHeader();
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
      }

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, cols.reduce((a, c) => a + c.w, 0), rowH, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, cols.reduce((a, c) => a + c.w, 0), rowH, 'S');

      doc.setTextColor(15, 23, 42);
      let x = margin + 4;
      wrapped.forEach((lines, i) => {
        doc.text(lines, x, y + 12);
        x += cols[i].w;
      });
      y += rowH;
    });

    const fname = `TypingThalaiva_Students_${new Date().toISOString().slice(0, 10)}.pdf`;
    doc.save(fname);
  } catch (err) {
    showGlobalAlert(err.message || 'Could not generate Students PDF.', 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = origText; }
  }
}

async function loadCourses() {
  try {
    const courses = await ensureCoursesLoaded();
    const tbody = document.getElementById('coursesTableBody');
    tbody.innerHTML = courses.map(c => `
      <tr>
        <td><b>${esc(c.code)}</b></td>
        <td><b>${esc(c.title)}</b><br><span style="font-size:11px;color:var(--muted);">${esc(c.description)}</span></td>
        <td>${esc(c.language)} / ${esc(c.level)}</td>
        <td><b>₹${esc(c.priceInr)}</b></td>
        <td>${esc(c.durationDays)} days</td>
        <td>${c.active ? '<span class="pill pill-success">Active</span>' : '<span class="pill pill-muted">Inactive</span>'}</td>
        <td>
          <button class="btn btn-ghost btn-sm" onclick="editCourse('${esc(c.id)}')">✏️ Edit</button>
        </td>
      </tr>
    `).join('');
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

function openCourseModal(course = null) {
  document.getElementById('crsEditId').value = course ? course.id : '';
  document.getElementById('courseModalTitle').textContent = course ? `Edit Course: ${course.code}` : 'Add Course';
  document.getElementById('crsCode').value = course ? course.code : '';
  document.getElementById('crsCode').disabled = Boolean(course);
  document.getElementById('crsTitle').value = course ? course.title : '';
  document.getElementById('crsPrice').value = course ? course.priceInr : 199;
  document.getElementById('crsLang').value = course ? course.language : 'both';
  document.getElementById('crsLevel').value = course ? course.level : 'senior';
  document.getElementById('crsDuration').value = course ? course.durationDays : 365;
  document.getElementById('crsActive').value = course ? String(Boolean(course.active)) : 'true';
  document.getElementById('crsDesc').value = course ? course.description : '';
  document.getElementById('courseModal').classList.add('open');
}

function editCourse(id) {
  const c = cachedCourses.find(x => x.id === id);
  if (c) openCourseModal(c);
}

async function submitCourseForm(e) {
  e.preventDefault();
  const editId = document.getElementById('crsEditId').value;
  const payload = {
    code: document.getElementById('crsCode').value.trim(),
    title: document.getElementById('crsTitle').value.trim(),
    priceInr: Number(document.getElementById('crsPrice').value),
    language: document.getElementById('crsLang').value,
    level: document.getElementById('crsLevel').value,
    durationDays: Number(document.getElementById('crsDuration').value),
    active: document.getElementById('crsActive').value === 'true',
    description: document.getElementById('crsDesc').value.trim()
  };
  try {
    if (editId) {
      await apiFetch(`/api/admin/courses/${encodeURIComponent(editId)}`, { method: 'PUT', body: JSON.stringify(payload) });
      showGlobalAlert('Course updated.');
    } else {
      await apiFetch('/api/admin/courses', { method: 'POST', body: JSON.stringify(payload) });
      showGlobalAlert('Course created.');
    }
    closeModal('courseModal');
    loadCourses();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function loadAuditLogs() {
  try {
    const data = await apiFetch('/api/admin/audit-logs?limit=100');
    const tbody = document.getElementById('auditTableBody');
    if (!data.logs.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted);">No audit events recorded yet.</td></tr>';
      return;
    }
    tbody.innerHTML = data.logs.map(l => `
      <tr>
        <td style="white-space:nowrap;">${fmtDate(l.createdAt)}</td>
        <td><b>${esc(l.actorEmail || l.actorRole)}</b><br><span style="font-size:11px;color:var(--muted);">${esc(l.actorRole)}</span></td>
        <td><span class="pill pill-primary">${esc(l.action)}</span></td>
        <td>${esc(l.entityType)}:${esc(l.entityId)}</td>
        <td style="font-size:11px;color:var(--muted);max-width:340px;word-break:break-word;">${esc(JSON.stringify(l.details || {}))}</td>
      </tr>
    `).join('');
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function logoutAdmin() {
  try {
    await fetch('/api/admin/auth/logout', { method: 'POST', credentials: 'include' });
  } catch (_) {}
  window.location.replace('/admin/login');
}

// =========================================================================
// ISOLATED COA APP ADMIN SECTION (coa_students & coa_payments only)
// =========================================================================
let currentCoaSubTab = 'students';
let cachedCoaStudents = [];
const selectedCoaUids = new Set();
let pendingDeleteCoaUids = [];
let pendingExpiryCoaUids = [];

function updateCoaBulkBar() {
  const bar = document.getElementById('coaBulkBar');
  const countEl = document.getElementById('coaBulkCount');
  const selectAll = document.getElementById('coaSelectAll');
  const count = selectedCoaUids.size;
  if (bar) bar.classList.toggle('show', count > 0);
  if (countEl) countEl.textContent = `${count} student${count === 1 ? '' : 's'} selected`;
  if (selectAll) {
    const visibleIds = cachedCoaStudents.map(s => s.uid);
    const checkedVisible = visibleIds.filter(id => selectedCoaUids.has(id)).length;
    selectAll.checked = visibleIds.length > 0 && checkedVisible === visibleIds.length;
    selectAll.indeterminate = checkedVisible > 0 && checkedVisible < visibleIds.length;
  }
}

function toggleCoaSelection(uid, checked) {
  if (checked) selectedCoaUids.add(uid);
  else selectedCoaUids.delete(uid);
  updateCoaBulkBar();
}

function toggleSelectAllCoaStudents(checked) {
  if (checked) cachedCoaStudents.forEach(s => selectedCoaUids.add(s.uid));
  else cachedCoaStudents.forEach(s => selectedCoaUids.delete(s.uid));
  document.querySelectorAll('.coa-row-cb').forEach(cb => { cb.checked = checked; });
  updateCoaBulkBar();
}

function clearCoaSelection() {
  selectedCoaUids.clear();
  document.querySelectorAll('.coa-row-cb').forEach(cb => { cb.checked = false; });
  updateCoaBulkBar();
}

function switchCoaSubTab(subTab) {
  currentCoaSubTab = subTab;
  const stView = document.getElementById('coaViewStudents');
  const payView = document.getElementById('coaViewPayments');
  const priceView = document.getElementById('coaViewPricing');
  const stBtn = document.getElementById('coaSubTabStudents');
  const payBtn = document.getElementById('coaSubTabPayments');
  const priceBtn = document.getElementById('coaSubTabPricing');
  const isStudents = subTab === 'students';
  const isPayments = subTab === 'payments';
  const isPricing = subTab === 'pricing';
  stView.style.display = isStudents ? '' : 'none';
  payView.style.display = isPayments ? '' : 'none';
  if (priceView) priceView.style.display = isPricing ? '' : 'none';
  stBtn.className = `btn btn-sm ${isStudents ? 'btn-primary' : 'btn-ghost'}`;
  payBtn.className = `btn btn-sm ${isPayments ? 'btn-primary' : 'btn-ghost'}`;
  if (priceBtn) priceBtn.className = `btn btn-sm ${isPricing ? 'btn-primary' : 'btn-ghost'}`;
  if (isStudents) {
    loadCoaOverview();
    loadCoaStudents();
  } else if (isPayments) {
    loadCoaPayments();
  } else if (isPricing) {
    loadCoaPricing();
  }
}

async function sendSampleAlertEmails() {
  const btn = document.getElementById('coaTestEmailBtn');
  if (btn) btn.disabled = true;
  try {
    const data = await apiFetch('/api/admin/coa/email/test', { method: 'POST' });
    const t = data.results && data.results.typing;
    const c = data.results && data.results.coa;
    if (t && t.sent && c && c.sent) {
      showGlobalAlert(`Sample Typing & COA receipts sent to ${(data.recipients || []).join(', ')}!`);
    } else {
      const reason = (t && (t.error || t.reason)) || (c && (c.error || c.reason)) || 'Check RESEND_API_KEY on Render';
      showGlobalAlert(`Email test result: Typing=${t && t.sent ? 'sent' : 'failed'}, COA=${c && c.sent ? 'sent' : 'failed'} (${reason})`, 'error');
    }
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function loadCoaSection() {
  return switchCoaSubTab(currentCoaSubTab);
}

async function loadCoaOverview() {
  try {
    const data = await apiFetch('/api/admin/coa/overview');
    const o = data.overview || {};
    const pr = o.exam50PassRate || {};
    const cards = [
      ['Total COA Students', o.totalStudents ?? 0, `Active 7d: ${o.activeLast7Days ?? 0} · 30d: ${o.activeLast30Days ?? 0}`],
      ['Total Quiz Attempts', o.totalQuizAttempts ?? 0, 'Across all COA quizzes'],
      ['Average Score %', `${o.averageScorePct ?? 0}%`, 'Students with ≥1 quiz'],
      ['50-Mark Exam Pass Rate', `${pr.passRatePct ?? 0}%`, `${pr.passedCount ?? 0} / ${pr.attemptedCount ?? 0} passed (≥20/50)`]
    ];
    document.getElementById('coaOverviewKpis').innerHTML = cards.map(([label, val, sub]) => `
      <div class="kpi-card">
        <div class="kpi-label">${esc(label)}</div>
        <div class="kpi-val">${esc(val)}</div>
        <div class="kpi-sub">${esc(sub)}</div>
      </div>
    `).join('');

    const units = Array.isArray(o.mostAttemptedUnits) ? o.mostAttemptedUnits : [];
    const uCard = document.getElementById('coaUnitsCard');
    if (units.length) {
      uCard.style.display = '';
      document.getElementById('coaUnitsList').innerHTML = units.map(u => `
        <span class="pill pill-primary">${esc(u.unit)}: ${esc(u.attempts)} attempts · ${esc(u.accuracy)}%</span>
      `).join('');
    } else {
      uCard.style.display = 'none';
    }
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function loadCoaStudents() {
  try {
    const search = encodeURIComponent(document.getElementById('coaStudentSearch').value.trim());
    const sort = encodeURIComponent(document.getElementById('coaStudentSort').value);
    const data = await apiFetch(`/api/admin/coa/students?search=${search}&sort=${sort}&limit=100`);
    const rows = data.students || [];
    cachedCoaStudents = rows;
    const validUids = new Set(rows.map(s => s.uid));
    [...selectedCoaUids].forEach(uid => { if (!validUids.has(uid)) selectedCoaUids.delete(uid); });
    const tbody = document.getElementById('coaStudentsTableBody');
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="12" style="text-align:center;color:#64748b;padding:24px;">No COA students found yet.</td></tr>';
      updateCoaBulkBar();
      return;
    }
    tbody.innerHTML = rows.map(s => {
      const mods = s.unlockedModules || {};
      const modBadges = mods.complete_pass || (mods.practical && mods.theory && mods.quiz)
        ? '<span class="pill pill-success" style="background:#fef3c7;color:#92400e;border:1px solid #f59e0b;">★ Complete Pass</span>'
        : [
            mods.theory_quiz_combo
              ? '<span class="pill pill-purple">Theory+Quiz Combo</span>'
              : [
                  mods.theory ? '<span class="pill pill-primary">Theory</span>' : '',
                  mods.quiz ? '<span class="pill pill-purple">Quiz Only</span>' : ''
                ].filter(Boolean).join(' '),
            mods.practical ? '<span class="pill pill-success">Practical</span>' : ''
          ].filter(Boolean).join(' ');
      const payBadge = modBadges || (s.paymentStatus === 'paid'
        ? '<span class="pill pill-success">Paid</span>'
        : '<span class="pill pill-muted">Free</span>');
      const effExp = s.accessExpiresAt || s.expiresAt || null;
      const expBadge = effExp
        ? (s.isExpired
            ? `<span class="pill pill-danger">Expired · ${fmtDate(effExp)}</span>`
            : `<span class="pill pill-success">${fmtDate(effExp)}</span>`)
        : '<span style="color:#94a3b8;font-size:12px;">No Expiry</span>';
      const expInputVal = effExp ? String(effExp).slice(0, 10) : '';
      const safeName = esc((s.fullName || 'Student').replace(/'/g, ''));
      const safeEmail = esc((s.email || '').replace(/'/g, ''));
      const checked = selectedCoaUids.has(s.uid) ? 'checked' : '';
      return `
        <tr>
          <td><input type="checkbox" class="bulk-cb coa-row-cb" ${checked} aria-label="Select ${safeName}" onchange="toggleCoaSelection('${esc(s.uid)}', this.checked)" /></td>
          <td>
            <div style="font-weight:700;color:#0f172a;">${esc(s.fullName || 'Unnamed')}</div>
            <div style="font-size:12px;color:#64748b;">${esc(s.email || '—')}</div>
          </td>
          <td>
            <div>${esc(s.area || '—')}</div>
            <div style="font-size:12px;color:#64748b;">${esc(s.mobile || '—')}</div>
          </td>
          <td><strong>${esc(s.quizzesCompleted)}</strong></td>
          <td><strong>${esc(s.totalBestMarks)}</strong></td>
          <td>${esc(s.overallAccuracy)}%</td>
          <td style="font-size:12px;">
            <span style="color:#15803d;font-weight:700;">${esc(s.strongestUnit || '—')}</span> /
            <span style="color:#b45309;font-weight:700;">${esc(s.weakestUnit || '—')}</span>
          </td>
          <td>${esc(s.currentStreak)}d</td>
          <td>${fmtDate(s.lastActiveAt)}</td>
          <td>${payBadge}</td>
          <td>${expBadge}</td>
          <td style="white-space:nowrap;">
            <button type="button" class="btn btn-ghost btn-sm" onclick="openCoaStudentReport('${esc(s.uid)}')">📊 Report</button>
            <button type="button" class="btn btn-ghost btn-sm" onclick="openCoaExpiryModal('${esc(s.uid)}', '${safeName}', '${safeEmail}', '${esc(expInputVal)}')">📅 Expiry</button>
            <button type="button" class="btn btn-danger btn-sm" onclick="promptDeleteCoaStudent('${esc(s.uid)}', '${safeName}', '${safeEmail}')">🗑️ Remove</button>
          </td>
        </tr>
      `;
    }).join('');
    updateCoaBulkBar();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function openCoaStudentReport(uid) {
  try {
    const data = await apiFetch(`/api/admin/coa/students/${encodeURIComponent(uid)}`);
    const s = data.student || {};
    document.getElementById('coaReportTitle').textContent = `${s.fullName || 'COA Student'} — Performance Report`;
    const quizRows = (data.quizBreakdown || []).map(q => `
      <tr>
        <td><strong>${esc(q.quizId)}</strong></td>
        <td>${esc(q.bestScore)} / ${esc(q.maxMarks)}</td>
        <td>${esc(q.attempts)}</td>
        <td>${q.passed ? '<span class="pill pill-success">Pass</span>' : '<span class="pill pill-warning">Retry</span>'}</td>
        <td>${fmtDate(q.lastAttemptedAt)}</td>
      </tr>
    `).join('');
    const unitBadges = Object.entries(data.unitBreakdown || {}).map(([u, rec]) => `
      <span class="pill pill-primary">${esc(u)}: ${esc(rec.accuracy ?? 0)}% (${esc(rec.earned ?? 0)}/${esc(rec.total ?? 0)})</span>
    `).join(' ') || '<span style="color:#64748b;">No unit data yet.</span>';
    const mistakeItems = ((data.mistakeSummary && data.mistakeSummary.topMistakes) || []).slice(0, 10).map(m => `
      <span class="pill pill-danger">${esc(m.questionId)} (${esc(m.wrongCount)}×)</span>
    `).join(' ') || '<span style="color:#64748b;">No tracked mistakes.</span>';

    document.getElementById('coaReportBody').innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:14px;">
        <div class="kpi-card"><div class="kpi-label">Email</div><div style="font-size:13px;font-weight:700;word-break:break-all;">${esc(s.email || '—')}</div></div>
        <div class="kpi-card"><div class="kpi-label">Quizzes</div><div class="kpi-val">${esc(s.quizzesCompleted ?? 0)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Best Marks</div><div class="kpi-val">${esc(s.totalBestMarks ?? 0)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Accuracy</div><div class="kpi-val">${esc(s.overallAccuracy ?? 0)}%</div></div>
      </div>
      <h3 style="font-size:13px;margin:10px 0 6px;">Unit-Wise Accuracy</h3>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">${unitBadges}</div>
      <h3 style="font-size:13px;margin:10px 0 6px;">Top Mistakes (${esc((data.mistakeSummary && data.mistakeSummary.totalTracked) || 0)})</h3>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;">${mistakeItems}</div>
      <h3 style="font-size:13px;margin:10px 0 6px;">Quiz Attempts</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Quiz ID</th><th>Best Score</th><th>Attempts</th><th>Status</th><th>Last Attempt</th></tr></thead>
          <tbody>${quizRows || '<tr><td colspan="5" style="text-align:center;color:#64748b;padding:16px;">No quiz attempts recorded.</td></tr>'}</tbody>
        </table>
      </div>
    `;
    document.getElementById('coaReportModal').classList.add('open');
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

function openCoaExpiryModal(uid, name, email, currentDate) {
  pendingExpiryCoaUids = [uid];
  document.getElementById('coaExpiryTitle').textContent = 'Set COA Student Expiry Date';
  document.getElementById('coaExpirySubtitle').textContent = `${name}${email ? ' (' + email + ')' : ''}`;
  document.getElementById('coaExpiryDateInput').value = currentDate || '';
  document.getElementById('coaExpiryModal').classList.add('open');
}

function openCoaBulkExpiryModal() {
  if (!selectedCoaUids.size) return;
  pendingExpiryCoaUids = [...selectedCoaUids];
  document.getElementById('coaExpiryTitle').textContent = `Bulk Set COA Expiry (${pendingExpiryCoaUids.length} Students)`;
  document.getElementById('coaExpirySubtitle').textContent =
    `Applies this expiry date to all ${pendingExpiryCoaUids.length} selected COA App student${pendingExpiryCoaUids.length === 1 ? '' : 's'}. Click Clear Expiry for lifetime access.`;
  document.getElementById('coaExpiryDateInput').value = '';
  document.getElementById('coaExpiryModal').classList.add('open');
}

async function saveCoaExpiry(clear) {
  if (!pendingExpiryCoaUids.length) return;
  const uids = [...pendingExpiryCoaUids];
  const dateVal = document.getElementById('coaExpiryDateInput').value.trim();
  if (!clear && !dateVal) {
    showGlobalAlert('Please choose an expiry date or click Clear Expiry.', 'error');
    return;
  }
  try {
    if (uids.length === 1) {
      await apiFetch(`/api/admin/coa/students/${encodeURIComponent(uids[0])}/expiry`, {
        method: 'PATCH',
        body: JSON.stringify(clear ? { clear: true, expiresAt: null } : { expiresAt: dateVal })
      });
      showGlobalAlert(clear ? 'Expiry date cleared.' : `Expiry date set to ${dateVal}.`);
    } else {
      const res = await apiFetch('/api/admin/coa/students/bulk-expiry', {
        method: 'POST',
        body: JSON.stringify({ uids, expiryDate: clear ? null : dateVal, clear: Boolean(clear) })
      });
      showGlobalAlert(
        clear
          ? `Cleared expiry for ${res.updatedCount ?? uids.length} COA student(s).`
          : `Set expiry date (${dateVal}) for ${res.updatedCount ?? uids.length} COA student(s).`
      );
    }
    closeModal('coaExpiryModal');
    pendingExpiryCoaUids = [];
    clearCoaSelection();
    loadCoaStudents();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

function promptDeleteCoaStudent(uid, name, email) {
  pendingDeleteCoaUids = [uid];
  document.getElementById('coaDeleteTitle').textContent = 'Remove COA Student?';
  document.getElementById('coaDeleteText').innerHTML =
    `Are you sure you want to permanently remove <strong>${esc(name)}</strong> (${esc(email || uid)}) from the COA App? This only deletes their COA record and will not affect Typing App accounts.`;
  const prev = document.getElementById('coaDeletePreview');
  prev.style.display = 'none';
  prev.innerHTML = '';
  document.getElementById('coaDeleteConfirmBtn').textContent = '🗑️ Remove Student';
  document.getElementById('coaDeleteModal').classList.add('open');
}

function promptCoaBulkDelete() {
  if (!selectedCoaUids.size) return;
  pendingDeleteCoaUids = [...selectedCoaUids];
  const victims = cachedCoaStudents.filter(s => selectedCoaUids.has(s.uid));
  document.getElementById('coaDeleteTitle').textContent = `Remove ${pendingDeleteCoaUids.length} COA Students?`;
  document.getElementById('coaDeleteText').innerHTML =
    `Are you sure you want to permanently delete <strong>${pendingDeleteCoaUids.length} selected COA App student${pendingDeleteCoaUids.length === 1 ? '' : 's'}</strong>? This only removes COA App records and will never affect Typing App students.`;
  const prev = document.getElementById('coaDeletePreview');
  prev.style.display = 'block';
  prev.innerHTML = victims.map(v => `• <strong>${esc(v.fullName || 'Unnamed')}</strong> (${esc(v.email || v.uid)})`).join('<br>');
  document.getElementById('coaDeleteConfirmBtn').textContent = `🗑️ Remove ${pendingDeleteCoaUids.length} Selected`;
  document.getElementById('coaDeleteModal').classList.add('open');
}

async function confirmDeleteCoaStudent() {
  if (!pendingDeleteCoaUids.length) return;
  const uids = [...pendingDeleteCoaUids];
  try {
    if (uids.length === 1) {
      await apiFetch(`/api/admin/coa/students/${encodeURIComponent(uids[0])}`, { method: 'DELETE' });
      showGlobalAlert('COA student removed successfully.');
    } else {
      const res = await apiFetch('/api/admin/coa/students/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ uids })
      });
      showGlobalAlert(`Removed ${res.deletedCount ?? uids.length} COA students.`);
    }
    closeModal('coaDeleteModal');
    pendingDeleteCoaUids = [];
    clearCoaSelection();
    loadCoaOverview();
    loadCoaStudents();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

async function loadCoaPayments() {
  try {
    const search = encodeURIComponent(document.getElementById('coaPaySearch').value.trim());
    const status = encodeURIComponent(document.getElementById('coaPayStatusFilter').value);
    const data = await apiFetch(`/api/admin/coa/payments?search=${search}&status=${status}&limit=100`);
    const s = data.summary || {};
    const cards = [
      ['COA Total Revenue', `₹${s.totalRevenue ?? 0}`, 'Isolated from Typing App'],
      ['Paid', s.paidCount ?? 0, 'Verified COA transactions'],
      ['Pending', s.pendingCount ?? 0, 'Awaiting confirmation'],
      ['Failed', s.failedCount ?? 0, 'Cancelled or failed']
    ];
    document.getElementById('coaPaymentsKpis').innerHTML = cards.map(([label, val, sub]) => `
      <div class="kpi-card">
        <div class="kpi-label">${esc(label)}</div>
        <div class="kpi-val">${esc(val)}</div>
        <div class="kpi-sub">${esc(sub)}</div>
      </div>
    `).join('');

    const rows = data.payments || [];
    const tbody = document.getElementById('coaPaymentsTableBody');
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#64748b;padding:24px;">No COA payment transactions yet (all modules are currently free).</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(p => `
      <tr>
        <td><code style="font-size:12px;">${esc(p.txnId)}</code></td>
        <td>
          <div style="font-weight:700;">${esc(p.fullName || '—')}</div>
          <div style="font-size:12px;color:#64748b;">${esc(p.email || '—')} · ${esc(p.mobile || '—')}</div>
        </td>
        <td><strong>₹${esc(p.amount ?? 0)}</strong></td>
        <td>${statusPill(String(p.status || 'pending').toLowerCase())}</td>
        <td>${esc(p.moduleLabel || p.moduleKey || p.planId || 'coa_full_access')}</td>
        <td>${fmtDate(p.createdAt)}</td>
      </tr>
    `).join('');
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

// =========================================================================
// ISOLATED COA DYNAMIC PRICING MANAGER (coa_config/pricing only)
// =========================================================================
const COA_PRICE_KEYS = ['complete_pass', 'theory_quiz_combo', 'practical', 'quiz'];
const COA_PRICE_LABELS = {
  complete_pass: 'All-in-One Complete Pass',
  theory_quiz_combo: 'Theory + Quiz Combo',
  practical: 'Practical Workbook PDF',
  quiz: 'Quiz Only Starter Pack'
};
const COA_DEFAULT_PRICING = {
  complete_pass: { amount: 149, mrp: 299 },
  theory_quiz_combo: { amount: 99, mrp: 199 },
  practical: { amount: 99, mrp: 199 },
  quiz: { amount: 49, mrp: 99 }
};
let activeCoaPricingSnapshot = null;
let pendingCoaPricingAction = null; // 'save' | 'reset'
let pendingCoaPricingPayload = null;

function readCoaPricingForm() {
  const out = {};
  for (const k of COA_PRICE_KEYS) {
    const aEl = document.getElementById(`coaPrice_${k}_amount`);
    const mEl = document.getElementById(`coaPrice_${k}_mrp`);
    const rawA = aEl ? aEl.value.trim() : '';
    const rawM = mEl ? mEl.value.trim() : '';
    const amount = /^\d+$/.test(rawA) ? Number(rawA) : NaN;
    const mrp = /^\d+$/.test(rawM) ? Number(rawM) : NaN;
    out[k] = { amount, mrp };
  }
  return out;
}

function validateCoaPricingFormClient(p) {
  for (const k of COA_PRICE_KEYS) {
    const item = p[k];
    if (!Number.isInteger(item.amount) || item.amount < 1 || item.amount > 9999) {
      return `${COA_PRICE_LABELS[k]} payable price must be an integer between ₹1 and ₹9999.`;
    }
    if (!Number.isInteger(item.mrp) || item.mrp < 1 || item.mrp > 9999) {
      return `${COA_PRICE_LABELS[k]} MRP must be an integer between ₹1 and ₹9999.`;
    }
    if (item.mrp < item.amount) {
      return `${COA_PRICE_LABELS[k]} MRP (₹${item.mrp}) must be >= payable price (₹${item.amount}).`;
    }
  }
  if (p.complete_pass.amount < p.practical.amount) {
    return `Complete Pass (₹${p.complete_pass.amount}) must be >= Practical Workbook (₹${p.practical.amount}).`;
  }
  if (p.complete_pass.amount < p.theory_quiz_combo.amount) {
    return `Complete Pass (₹${p.complete_pass.amount}) must be >= Theory + Quiz Combo (₹${p.theory_quiz_combo.amount}).`;
  }
  if (p.practical.amount < p.quiz.amount) {
    return `Practical Workbook (₹${p.practical.amount}) must be >= Quiz Only (₹${p.quiz.amount}).`;
  }
  if (p.theory_quiz_combo.amount < p.quiz.amount) {
    return `Theory + Quiz Combo (₹${p.theory_quiz_combo.amount}) must be >= Quiz Only (₹${p.quiz.amount}).`;
  }
  return null;
}

function updateCoaPricingPreview() {
  const form = readCoaPricingForm();
  const errMsg = validateCoaPricingFormClient(form);
  const errBox = document.getElementById('coaPricingValidationError');
  const saveBtn = document.getElementById('coaSavePricingBtn');
  if (errBox) {
    if (errMsg) {
      errBox.className = 'alert show alert-error';
      errBox.textContent = errMsg;
    } else {
      errBox.className = 'alert';
      errBox.textContent = '';
    }
  }
  if (saveBtn) saveBtn.disabled = Boolean(errMsg);

  for (const k of COA_PRICE_KEYS) {
    const discEl = document.getElementById(`coaDisc_${k}`);
    if (!discEl) continue;
    const { amount, mrp } = form[k];
    if (Number.isFinite(amount) && Number.isFinite(mrp) && mrp >= amount && mrp > 0) {
      const pct = mrp > amount ? Math.round(((mrp - amount) / mrp) * 100) : 0;
      discEl.textContent = pct > 0 ? `SAVE ${pct}%` : '0% off';
      discEl.style.color = pct > 0 ? '#059669' : '#64748b';
    } else {
      discEl.textContent = 'Invalid';
      discEl.style.color = '#dc2626';
    }
  }

  const cp = Number.isFinite(form.complete_pass.amount) ? form.complete_pass.amount : 0;
  const tq = Number.isFinite(form.theory_quiz_combo.amount) ? form.theory_quiz_combo.amount : 0;
  const pr = Number.isFinite(form.practical.amount) ? form.practical.amount : 0;
  const qz = Number.isFinite(form.quiz.amount) ? form.quiz.amount : 0;
  const separateTotal = pr + tq;
  const bundleSavings = Math.max(0, separateTotal - cp);
  const upg = {
    practical_to_complete: Math.max(1, cp - pr),
    combo_to_complete: Math.max(1, cp - tq),
    quiz_to_complete: Math.max(1, cp - qz),
    quiz_to_combo: Math.max(1, tq - qz)
  };

  const kpisEl = document.getElementById('coaPricingPreviewKpis');
  if (kpisEl) {
    const cards = [
      ['Complete Pass', cp > 0 ? `₹${cp}` : '—', `Separate total: ₹${separateTotal}`],
      ['Bundle Savings', `₹${bundleSavings}`, bundleSavings > 0 ? 'Shown on hero card' : 'No extra bundle gap'],
      ['Starter Entry', qz > 0 ? `₹${qz}` : '—', 'Zero-risk upgrade anchor'],
      ['Config Status', activeCoaPricingSnapshot && activeCoaPricingSnapshot.isDefault ? 'Default' : 'Custom', activeCoaPricingSnapshot && activeCoaPricingSnapshot.updatedAt ? `Updated ${fmtDate(activeCoaPricingSnapshot.updatedAt)}` : 'Using safe defaults']
    ];
    kpisEl.innerHTML = cards.map(([label, val, sub]) => `
      <div class="kpi-card">
        <div class="kpi-label">${esc(label)}</div>
        <div class="kpi-val">${esc(val)}</div>
        <div class="kpi-sub">${esc(sub)}</div>
      </div>
    `).join('');
  }

  const upgEl = document.getElementById('coaPricingUpgradesPreview');
  if (upgEl) {
    const pills = [
      ['Practical → Complete', `₹${upg.practical_to_complete}`],
      ['Combo → Complete', `₹${upg.combo_to_complete}`],
      ['Quiz → Complete', `₹${upg.quiz_to_complete}`],
      ['Quiz → Combo', `₹${upg.quiz_to_combo}`]
    ];
    upgEl.innerHTML = pills.map(([lbl, val]) => `
      <span class="pill pill-primary" style="font-size:12.5px;padding:6px 10px;">${esc(lbl)}: <strong>${esc(val)}</strong></span>
    `).join('');
  }
}

function renderCoaPricingHistory(history) {
  const tbody = document.getElementById('coaPricingHistoryBody');
  if (!tbody) return;
  if (!Array.isArray(history) || !history.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#64748b;padding:20px;">No pricing changes logged yet (active defaults in use).</td></tr>';
    return;
  }
  tbody.innerHTML = history.map(entry => {
    const prev = entry.previous || {};
    const next = entry.next || {};
    const diffs = COA_PRICE_KEYS.map(k => {
      const p = prev[k];
      const n = next[k];
      if (!n) return null;
      if (p && p.amount === n.amount && p.mrp === n.mrp) return null;
      return `${k}: ₹${p ? p.amount : '?'}→₹${n.amount} (MRP ₹${n.mrp})`;
    }).filter(Boolean);
    return `
      <tr>
        <td>v${esc(entry.version ?? '—')}</td>
        <td>${entry.action === 'reset' ? '<span class="pill pill-warning">Reset</span>' : '<span class="pill pill-success">Update</span>'}</td>
        <td>${fmtDate(entry.at)}</td>
        <td>${esc(entry.by || 'admin')}</td>
        <td style="font-size:12px;">${esc(diffs.length ? diffs.join(' · ') : 'No price change')}</td>
        <td style="font-size:12px;color:#475569;">${esc(entry.note || '—')}</td>
      </tr>
    `;
  }).join('');
}

function applyCoaPricingSnapshotToForm(pricing, history) {
  activeCoaPricingSnapshot = pricing;
  for (const k of COA_PRICE_KEYS) {
    const prod = pricing.products && pricing.products[k];
    const aEl = document.getElementById(`coaPrice_${k}_amount`);
    const mEl = document.getElementById(`coaPrice_${k}_mrp`);
    if (aEl && prod) aEl.value = String(prod.amount);
    if (mEl && prod) mEl.value = String(prod.mrp);
  }
  const metaEl = document.getElementById('coaPricingMeta');
  if (metaEl) {
    const updatedText = pricing.updatedAt
      ? `Last updated ${fmtDate(pricing.updatedAt)} by ${pricing.updatedBy || 'admin'} (v${pricing.version || 1})`
      : 'Using safe default catalog (₹149 / ₹99 / ₹99 / ₹49)';
    metaEl.innerHTML = `${esc(updatedText)} · Stored in Firestore <code>coa_config/pricing</code>.`;
  }
  updateCoaPricingPreview();
  renderCoaPricingHistory(history);
}

async function loadCoaPricing() {
  try {
    const data = await apiFetch('/api/admin/coa/pricing');
    if (data && data.pricing) {
      applyCoaPricingSnapshotToForm(data.pricing, data.history || []);
    }
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

function renderCoaPricingDiffRows(oldMap, newMap) {
  const body = document.getElementById('coaPricingDiffBody');
  if (!body) return;
  body.innerHTML = COA_PRICE_KEYS.map(k => {
    const o = oldMap && oldMap[k] ? oldMap[k] : COA_DEFAULT_PRICING[k];
    const n = newMap && newMap[k] ? newMap[k] : COA_DEFAULT_PRICING[k];
    const changed = o.amount !== n.amount || o.mrp !== n.mrp;
    return `
      <tr style="${changed ? 'background:#fefce8;' : ''}">
        <td><strong>${esc(COA_PRICE_LABELS[k])}</strong></td>
        <td>₹${esc(o.amount)} <span style="color:#64748b;text-decoration:line-through;font-size:12px;">₹${esc(o.mrp)}</span></td>
        <td style="${changed ? 'font-weight:800;color:#05166E;' : 'color:#64748b;'}">₹${esc(n.amount)} <span style="color:#64748b;text-decoration:line-through;font-size:12px;">₹${esc(n.mrp)}</span>${changed ? ' • changed' : ''}</td>
      </tr>
    `;
  }).join('');
}

function openCoaPricingConfirmModal() {
  const form = readCoaPricingForm();
  const errMsg = validateCoaPricingFormClient(form);
  if (errMsg) {
    showGlobalAlert(errMsg, 'error');
    updateCoaPricingPreview();
    return;
  }
  pendingCoaPricingAction = 'save';
  pendingCoaPricingPayload = form;
  const oldMap = activeCoaPricingSnapshot && activeCoaPricingSnapshot.products ? activeCoaPricingSnapshot.products : COA_DEFAULT_PRICING;
  document.getElementById('coaPricingConfirmTitle').textContent = 'Confirm COA Pricing Update';
  document.getElementById('coaPricingConfirmText').textContent = 'New orders will immediately use these prices. In-flight checkouts and past receipts remain unaffected.';
  document.getElementById('coaPricingConfirmBtn').textContent = '✅ Confirm & Save Prices';
  renderCoaPricingDiffRows(oldMap, form);
  document.getElementById('coaPricingConfirmModal').classList.add('open');
}

function openCoaPricingResetModal() {
  pendingCoaPricingAction = 'reset';
  pendingCoaPricingPayload = null;
  const oldMap = activeCoaPricingSnapshot && activeCoaPricingSnapshot.products ? activeCoaPricingSnapshot.products : COA_DEFAULT_PRICING;
  document.getElementById('coaPricingConfirmTitle').textContent = 'Reset COA Pricing to Safe Defaults?';
  document.getElementById('coaPricingConfirmText').textContent = 'This restores ₹149 / ₹99 / ₹99 / ₹49 (MRPs ₹299 / ₹199 / ₹199 / ₹99) immediately.';
  document.getElementById('coaPricingConfirmBtn').textContent = '↩️ Confirm Reset';
  renderCoaPricingDiffRows(oldMap, COA_DEFAULT_PRICING);
  document.getElementById('coaPricingConfirmModal').classList.add('open');
}

async function confirmSaveCoaPricing() {
  const btn = document.getElementById('coaPricingConfirmBtn');
  if (btn) btn.disabled = true;
  try {
    let data;
    if (pendingCoaPricingAction === 'reset') {
      data = await apiFetch('/api/admin/coa/pricing/reset', { method: 'POST' });
      showGlobalAlert('COA pricing reset to safe defaults (₹149 / ₹99 / ₹99 / ₹49).');
    } else {
      const noteEl = document.getElementById('coaPricingNote');
      const note = noteEl ? noteEl.value.trim() : '';
      data = await apiFetch('/api/admin/coa/pricing', {
        method: 'PUT',
        body: JSON.stringify({ products: pendingCoaPricingPayload, note })
      });
      if (noteEl) noteEl.value = '';
      showGlobalAlert('COA pricing saved and live cache refreshed.');
    }
    closeModal('coaPricingConfirmModal');
    if (data && data.pricing) {
      applyCoaPricingSnapshotToForm(data.pricing, data.history || []);
    }
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

(async function initAdminDashboard() {
  try {
    const me = await apiFetch('/api/admin/auth/me');
    document.getElementById('adminProfileLabel').textContent = `${me.admin.name} (${me.admin.email})`;
    loadOverview();
  } catch (_) {}
})();
