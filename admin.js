import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  signOut,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  getFirestore,
  collection,
  query,
  orderBy,
  onSnapshot,
  doc,
  updateDoc,
  deleteDoc,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js?v=3';

// Keep in sync with `isStaff()` inside firestore.rules.
// Security is enforced server-side by Firestore Rules, not this client list.
const ALLOWED_STAFF_EMAILS = new Set([
  'aramclinic92@gmail.com',
]);

const STATUSES = ['pending', 'confirmed', 'completed', 'cancelled'];
const SERVICES = ['General Consultation', 'Health Checkup', 'Laboratory Test', 'Other'];
const TIMEZONE = 'Asia/Kolkata';

const els = {
  loadingView: document.getElementById('loadingView'),
  loginView: document.getElementById('loginView'),
  dashboardView: document.getElementById('dashboardView'),
  loginError: document.getElementById('loginError'),
  googleSignInBtn: document.getElementById('googleSignInBtn'),
  signOutBtn: document.getElementById('signOutBtn'),
  userAvatar: document.getElementById('userAvatar'),
  userName: document.getElementById('userName'),
  userEmail: document.getElementById('userEmail'),
  welcomeName: document.getElementById('welcomeName'),
  todayDate: document.getElementById('todayDate'),
  bannerSummary: document.getElementById('bannerSummary'),
  liveBadge: document.getElementById('liveBadge'),
  kpiTotal: document.getElementById('kpiTotal'),
  kpiPending: document.getElementById('kpiPending'),
  kpiConfirmed: document.getElementById('kpiConfirmed'),
  kpiCompleted: document.getElementById('kpiCompleted'),
  kpiCancelled: document.getElementById('kpiCancelled'),
  kpiToday: document.getElementById('kpiToday'),
  chartCenterTotal: document.getElementById('chartCenterTotal'),
  filteredCount: document.getElementById('filteredCount'),
  searchInput: document.getElementById('searchInput'),
  serviceFilter: document.getElementById('serviceFilter'),
  sortSelect: document.getElementById('sortSelect'),
  appointmentsBody: document.getElementById('appointmentsBody'),
  emptyState: document.getElementById('emptyState'),
  tableError: document.getElementById('tableError'),
  exportXlsxBtn: document.getElementById('exportXlsxBtn'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  deleteModal: document.getElementById('deleteModal'),
  deleteModalText: document.getElementById('deleteModalText'),
  cancelDeleteBtn: document.getElementById('cancelDeleteBtn'),
  confirmDeleteBtn: document.getElementById('confirmDeleteBtn'),
  toastStack: document.getElementById('toastStack'),
};

let allAppointments = [];
let activeStatus = 'all';
let unsubscribeSnapshot = null;
let pendingDeleteId = null;
let statusChart = null;
let serviceChart = null;
let trendChart = null;

function showToast(text, type = '') {
  const toast = document.createElement('div');
  toast.className = 'toast' + (type ? ` is-${type}` : '');
  toast.textContent = text;
  els.toastStack.appendChild(toast);
  setTimeout(() => toast.remove(), 3200);
}

function showError(el, text) {
  el.textContent = text;
  el.hidden = !text;
}

function formatDateIST(timestamp) {
  if (!timestamp || typeof timestamp.toDate !== 'function') return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(timestamp.toDate());
}

function formatExportDateIST(timestamp) {
  if (!timestamp || typeof timestamp.toDate !== 'function') return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(timestamp.toDate());
  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second}`;
}

function getDateKeyIST(dateObj) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(dateObj);
  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function safeSpreadsheetText(value) {
  const str = String(value ?? '');
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

function escapeCsvCell(value) {
  const safe = safeSpreadsheetText(value);
  return `"${safe.replaceAll('"', '""')}"`;
}

function makeRefCode(id) {
  return `#${String(id || '').slice(0, 6).toUpperCase()}`;
}

function setView(viewName) {
  els.loadingView.hidden = viewName !== 'loading';
  els.loginView.hidden = viewName !== 'login';
  els.dashboardView.hidden = viewName !== 'dashboard';
}

function updateTodayLabel() {
  els.todayDate.textContent = new Intl.DateTimeFormat('en-IN', {
    timeZone: TIMEZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
}

if (!isFirebaseConfigured()) {
  setView('login');
  showError(els.loginError, 'Firebase is not configured yet. Please check firebase-config.js.');
  els.googleSignInBtn.disabled = true;
} else {
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  updateTodayLabel();

  els.googleSignInBtn.addEventListener('click', async () => {
    showError(els.loginError, '');
    els.googleSignInBtn.disabled = true;
    const labelSpan = els.googleSignInBtn.querySelector('span');
    const originalText = labelSpan.textContent;
    labelSpan.textContent = 'Opening Google Sign-In…';
    try {
      await signInWithPopup(auth, provider);
    } catch (err) {
      let msg = 'Could not sign in with Google. Please try again.';
      if (err?.code === 'auth/popup-closed-by-user') {
        msg = 'Sign-in popup was closed before completing login.';
      } else if (err?.code === 'auth/popup-blocked') {
        msg = 'Popup was blocked by your browser. Please allow popups for this site and try again.';
      } else if (err?.code === 'auth/unauthorized-domain') {
        msg = `This domain (${location.hostname}) is not authorized in Firebase Console → Authentication → Settings → Authorized domains.`;
      } else if (err?.code === 'auth/operation-not-allowed') {
        msg = 'Google Sign-In is not enabled yet in Firebase Console → Authentication → Sign-in method.';
      }
      showError(els.loginError, msg);
    } finally {
      els.googleSignInBtn.disabled = false;
      labelSpan.textContent = originalText;
    }
  });

  els.signOutBtn.addEventListener('click', async () => {
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
    await signOut(auth);
    showToast('Signed out safely.');
  });

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      if (unsubscribeSnapshot) {
        unsubscribeSnapshot();
        unsubscribeSnapshot = null;
      }
      allAppointments = [];
      setView('login');
      return;
    }

    const email = (user.email || '').toLowerCase();
    if (!user.emailVerified || !ALLOWED_STAFF_EMAILS.has(email)) {
      await signOut(auth);
      setView('login');
      showError(
        els.loginError,
        `Access denied for ${email || 'this account'}. Only authorized Aram Clinic staff accounts can access this portal.`
      );
      return;
    }

    // Populate user badge
    const displayName = user.displayName || 'Clinic Staff';
    els.userName.textContent = displayName;
    els.userEmail.textContent = email;
    els.welcomeName.textContent = displayName.split(' ')[0];
    if (user.photoURL) {
      els.userAvatar.src = user.photoURL;
    }

    setView('dashboard');
    subscribeToAppointments(db);
  });

  function subscribeToAppointments(dbInstance) {
    if (unsubscribeSnapshot) unsubscribeSnapshot();
    showError(els.tableError, '');

    const q = query(collection(dbInstance, 'appointments'), orderBy('createdAt', 'desc'));
    unsubscribeSnapshot = onSnapshot(
      q,
      (snapshot) => {
        els.liveBadge.classList.remove('is-offline');
        els.liveBadge.lastChild.textContent = ' Live Sync';

        allAppointments = snapshot.docs.map((snap) => ({
          id: snap.id,
          ...snap.data(),
        }));
        renderDashboard();
      },
      (error) => {
        console.error('Firestore listener error:', error);
        els.liveBadge.classList.add('is-offline');
        els.liveBadge.lastChild.textContent = ' Disconnected';
        const detail =
          error?.code === 'permission-denied'
            ? 'Permission denied by Firestore Rules. Make sure the updated firestore.rules is published in Firebase Console.'
            : 'Unable to load appointments right now. Check your internet connection and refresh.';
        showError(els.tableError, detail);
      }
    );
  }

  async function handleStatusChange(docId, newStatus, selectEl) {
    if (!STATUSES.includes(newStatus)) return;
    selectEl.disabled = true;
    try {
      await updateDoc(doc(db, 'appointments', docId), { status: newStatus });
      showToast(`Updated ${makeRefCode(docId)} to ${newStatus}.`, 'success');
    } catch (err) {
      console.error('Failed to update status:', err);
      showToast('Could not update status. Check Firestore rules.', 'error');
      renderTable();
    } finally {
      selectEl.disabled = false;
    }
  }

  function openDeleteModal(appt) {
    pendingDeleteId = appt.id;
    els.deleteModalText.textContent = `Permanently delete ${makeRefCode(appt.id)} (${appt.name || 'Patient'}) from Firestore? This cannot be undone.`;
    els.deleteModal.hidden = false;
  }

  function closeDeleteModal() {
    pendingDeleteId = null;
    els.deleteModal.hidden = true;
  }

  els.cancelDeleteBtn.addEventListener('click', closeDeleteModal);
  els.deleteModal.addEventListener('click', (e) => {
    if (e.target === els.deleteModal) closeDeleteModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.deleteModal.hidden) closeDeleteModal();
  });

  els.confirmDeleteBtn.addEventListener('click', async () => {
    if (!pendingDeleteId) return;
    const idToDelete = pendingDeleteId;
    els.confirmDeleteBtn.disabled = true;
    try {
      await deleteDoc(doc(db, 'appointments', idToDelete));
      showToast(`Deleted ${makeRefCode(idToDelete)}.`, 'success');
      closeDeleteModal();
    } catch (err) {
      console.error('Failed to delete appointment:', err);
      showToast('Could not delete record. Check Firestore rules.', 'error');
    } finally {
      els.confirmDeleteBtn.disabled = false;
    }
  });

  function getFilteredAppointments() {
    const q = els.searchInput.value.trim().toLowerCase();
    const svc = els.serviceFilter.value;
    const sortBy = els.sortSelect.value;

    const filtered = allAppointments.filter((a) => {
      const status = (a.status || 'pending').toLowerCase();
      if (activeStatus !== 'all' && status !== activeStatus) return false;
      if (svc !== 'all' && a.service !== svc) return false;
      if (q) {
        const hay = `${a.name || ''} ${a.phone || ''} ${makeRefCode(a.id)} ${a.id || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (sortBy === 'oldest') {
        return (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0);
      }
      if (sortBy === 'dateAsc') {
        const da = a.preferredDate || '9999-99-99';
        const dbDate = b.preferredDate || '9999-99-99';
        return da.localeCompare(dbDate);
      }
      if (sortBy === 'nameAsc') {
        return (a.name || '').localeCompare(b.name || '');
      }
      return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
    });

    return filtered;
  }

  function renderDashboard() {
    renderKPIs();
    renderCharts();
    renderTable();
  }

  function renderKPIs() {
    const counts = { pending: 0, confirmed: 0, completed: 0, cancelled: 0 };
    const todayKey = getDateKeyIST(new Date());
    let todayCount = 0;

    for (const a of allAppointments) {
      const st = STATUSES.includes(a.status) ? a.status : 'pending';
      counts[st]++;
      if (a.createdAt && typeof a.createdAt.toDate === 'function') {
        if (getDateKeyIST(a.createdAt.toDate()) === todayKey) todayCount++;
      }
    }

    const total = allAppointments.length;
    els.kpiTotal.textContent = String(total);
    els.kpiPending.textContent = String(counts.pending);
    els.kpiConfirmed.textContent = String(counts.confirmed);
    els.kpiCompleted.textContent = String(counts.completed);
    els.kpiCancelled.textContent = String(counts.cancelled);
    els.kpiToday.textContent = String(todayCount);
    els.chartCenterTotal.textContent = String(total);

    if (total === 0) {
      els.bannerSummary.textContent = 'No appointments yet. New bookings will appear here in real time.';
    } else if (counts.pending > 0) {
      els.bannerSummary.textContent = `${counts.pending} pending booking${counts.pending === 1 ? '' : 's'} waiting for confirmation · ${todayCount} received today.`;
    } else {
      els.bannerSummary.textContent = `All caught up! ${total} total appointment${total === 1 ? '' : 's'} tracked · ${todayCount} received today.`;
    }
  }

  function renderCharts() {
    if (typeof window.Chart === 'undefined') return;

    const statusCounts = STATUSES.map(
      (st) => allAppointments.filter((a) => (STATUSES.includes(a.status) ? a.status : 'pending') === st).length
    );
    const serviceCounts = SERVICES.map(
      (svc) => allAppointments.filter((a) => a.service === svc).length
    );

    // Last 7 days trend (IST)
    const dayKeys = [];
    const dayLabels = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      dayKeys.push(getDateKeyIST(d));
      dayLabels.push(
        new Intl.DateTimeFormat('en-IN', {
          timeZone: TIMEZONE,
          day: 'numeric',
          month: 'short',
        }).format(d)
      );
    }
    const dayCounts = new Map(dayKeys.map((k) => [k, 0]));
    for (const a of allAppointments) {
      if (a.createdAt && typeof a.createdAt.toDate === 'function') {
        const k = getDateKeyIST(a.createdAt.toDate());
        if (dayCounts.has(k)) dayCounts.set(k, dayCounts.get(k) + 1);
      }
    }
    const trendData = dayKeys.map((k) => dayCounts.get(k) || 0);

    const commonFont = { family: '"DM Sans", sans-serif' };

    if (!statusChart) {
      statusChart = new Chart(document.getElementById('statusChart'), {
        type: 'doughnut',
        data: {
          labels: ['Pending', 'Confirmed', 'Completed', 'Cancelled'],
          datasets: [{
            data: statusCounts,
            backgroundColor: ['#f59e0b', '#129c93', '#10b981', '#ef4444'],
            borderWidth: 2,
            borderColor: '#ffffff',
            hoverOffset: 6,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '66%',
          plugins: {
            legend: { position: 'bottom', labels: { boxWidth: 10, font: { ...commonFont, size: 11 }, padding: 12 } },
          },
        },
      });
    } else {
      statusChart.data.datasets[0].data = statusCounts;
      statusChart.update();
    }

    if (!serviceChart) {
      serviceChart = new Chart(document.getElementById('serviceChart'), {
        type: 'bar',
        data: {
          labels: ['General', 'Checkup', 'Lab Test', 'Other'],
          datasets: [{
            label: 'Bookings',
            data: serviceCounts,
            backgroundColor: ['#09233b', '#129c93', '#0284c7', '#64748b'],
            borderRadius: 8,
            maxBarThickness: 28,
          }],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { beginAtZero: true, ticks: { precision: 0, font: { ...commonFont, size: 11 } }, grid: { color: '#edf3f2' } },
            y: { ticks: { font: { ...commonFont, size: 11, weight: '600' } }, grid: { display: false } },
          },
        },
      });
    } else {
      serviceChart.data.datasets[0].data = serviceCounts;
      serviceChart.update();
    }

    if (!trendChart) {
      trendChart = new Chart(document.getElementById('trendChart'), {
        type: 'line',
        data: {
          labels: dayLabels,
          datasets: [{
            label: 'Appointments',
            data: trendData,
            borderColor: '#129c93',
            backgroundColor: 'rgba(18, 156, 147, 0.14)',
            borderWidth: 2.5,
            fill: true,
            tension: 0.35,
            pointRadius: 4,
            pointBackgroundColor: '#ffffff',
            pointBorderColor: '#129c93',
            pointBorderWidth: 2,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            y: { beginAtZero: true, ticks: { precision: 0, font: { ...commonFont, size: 11 } }, grid: { color: '#edf3f2' } },
            x: { ticks: { font: { ...commonFont, size: 11 } }, grid: { display: false } },
          },
        },
      });
    } else {
      trendChart.data.labels = dayLabels;
      trendChart.data.datasets[0].data = trendData;
      trendChart.update();
    }
  }

  function renderTable() {
    const rows = getFilteredAppointments();
    els.filteredCount.textContent = String(rows.length);
    els.appointmentsBody.textContent = '';

    if (rows.length === 0) {
      els.emptyState.hidden = false;
      return;
    }
    els.emptyState.hidden = true;

    const fragment = document.createDocumentFragment();
    for (const appt of rows) {
      const tr = document.createElement('tr');
      const status = STATUSES.includes(appt.status) ? appt.status : 'pending';

      // Ref ID
      const tdRef = document.createElement('td');
      const refChip = document.createElement('span');
      refChip.className = 'ref-chip';
      refChip.textContent = makeRefCode(appt.id);
      tdRef.appendChild(refChip);

      // Name
      const tdName = document.createElement('td');
      tdName.className = 'patient-name';
      tdName.textContent = appt.name || '—';

      // Phone
      const tdPhone = document.createElement('td');
      const phoneStr = String(appt.phone || '').trim();
      if (phoneStr) {
        const a = document.createElement('a');
        a.className = 'phone-link';
        a.href = `tel:${phoneStr.replace(/[^0-9+]/g, '')}`;
        a.textContent = phoneStr;
        tdPhone.appendChild(a);
      } else {
        tdPhone.textContent = '—';
      }

      // Service
      const tdService = document.createElement('td');
      const svcBadge = document.createElement('span');
      svcBadge.className = 'service-badge';
      svcBadge.textContent = appt.service || '—';
      tdService.appendChild(svcBadge);

      // Preferred Date
      const tdDate = document.createElement('td');
      tdDate.className = 'muted-cell';
      tdDate.textContent = appt.preferredDate || 'Not specified';

      // Submitted
      const tdCreated = document.createElement('td');
      tdCreated.className = 'muted-cell';
      tdCreated.textContent = formatDateIST(appt.createdAt);

      // Status select
      const tdStatus = document.createElement('td');
      const select = document.createElement('select');
      select.className = `status-select st-${status}`;
      select.setAttribute('aria-label', `Status for ${appt.name || 'patient'}`);
      for (const st of STATUSES) {
        const opt = document.createElement('option');
        opt.value = st;
        opt.textContent = st.charAt(0).toUpperCase() + st.slice(1);
        if (st === status) opt.selected = true;
        select.appendChild(opt);
      }
      select.addEventListener('change', () => handleStatusChange(appt.id, select.value, select));
      tdStatus.appendChild(select);

      // Action (delete)
      const tdAction = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-icon-del';
      delBtn.title = 'Delete appointment';
      delBtn.setAttribute('aria-label', `Delete appointment ${makeRefCode(appt.id)}`);
      delBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14"/></svg>';
      delBtn.addEventListener('click', () => openDeleteModal(appt));
      tdAction.appendChild(delBtn);

      tr.append(tdRef, tdName, tdPhone, tdService, tdDate, tdCreated, tdStatus, tdAction);
      fragment.appendChild(tr);
    }

    els.appointmentsBody.appendChild(fragment);
  }

  // Filters & search
  els.searchInput.addEventListener('input', renderTable);
  els.serviceFilter.addEventListener('change', renderTable);
  els.sortSelect.addEventListener('change', renderTable);
  document.querySelectorAll('.pill[data-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pill[data-status]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeStatus = btn.dataset.status;
      renderTable();
    });
  });

  // Export helpers
  function buildExportRows({ neutralizeFormulas }) {
    const rows = getFilteredAppointments();
    const wrap = neutralizeFormulas ? safeSpreadsheetText : (v) => String(v ?? '');
    return rows.map((a) => ({
      'Reference ID': makeRefCode(a.id),
      'Submitted At (IST)': formatExportDateIST(a.createdAt),
      'Patient Name': wrap(a.name || ''),
      'Phone': wrap(a.phone || ''),
      'Service': wrap(a.service || ''),
      'Preferred Date': wrap(a.preferredDate || ''),
      'Status': wrap(a.status || 'pending'),
    }));
  }

  function exportFilename(ext) {
    const stamp = getDateKeyIST(new Date());
    return `aram-clinic-appointments-${stamp}.${ext}`;
  }

  els.exportXlsxBtn.addEventListener('click', () => {
    // SheetJS stores cell values as literal string cells (t: 's'), so no leading apostrophe is needed.
    const data = buildExportRows({ neutralizeFormulas: false });
    if (data.length === 0) {
      showToast('No appointments to export.', 'error');
      return;
    }
    if (typeof window.XLSX === 'undefined') {
      showToast('Excel library failed to load — downloading CSV instead.', 'error');
      els.exportCsvBtn.click();
      return;
    }
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = [
      { wch: 14 },
      { wch: 21 },
      { wch: 24 },
      { wch: 18 },
      { wch: 22 },
      { wch: 15 },
      { wch: 13 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Appointments');
    XLSX.writeFile(wb, exportFilename('xlsx'));
    showToast(`Downloaded ${data.length} appointment${data.length === 1 ? '' : 's'} as Excel (.xlsx).`, 'success');
  });

  els.exportCsvBtn.addEventListener('click', () => {
    const data = buildExportRows({ neutralizeFormulas: true });
    if (data.length === 0) {
      showToast('No appointments to export.', 'error');
      return;
    }
    const headers = Object.keys(data[0]);
    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...data.map((row) => headers.map((h) => escapeCsvCell(row[h])).join(',')),
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFilename('csv');
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Exported ${data.length} appointment${data.length === 1 ? '' : 's'} as CSV.`, 'success');
  });
}
