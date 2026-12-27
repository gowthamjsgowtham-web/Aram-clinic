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
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js?v=3';

// Clinic Owner email — matches `isClinicOwner()` in firestore.rules.
// Only this verified Google account sees the Staff Access & Approvals panel.
const OWNER_EMAIL = 'aramclinic92@gmail.com';

const STATUSES = ['pending', 'confirmed', 'completed', 'cancelled'];
const SERVICES = ['General Consultation', 'Health Checkup', 'Laboratory Test', 'Other'];
const STAFF_ROLES = ['Doctor', 'Receptionist', 'Nurse', 'Lab Staff', 'Admin Staff'];
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_PATTERN = /^[0-9+() -]{7,25}$/;
const TIMEZONE = 'Asia/Kolkata';

const els = {
  loadingView: document.getElementById('loadingView'),
  loginView: document.getElementById('loginView'),
  requestView: document.getElementById('requestView'),
  dashboardView: document.getElementById('dashboardView'),
  loginError: document.getElementById('loginError'),
  googleSignInBtn: document.getElementById('googleSignInBtn'),
  signOutBtn: document.getElementById('signOutBtn'),

  // Request view elements
  requestUserEmail: document.getElementById('requestUserEmail'),
  requestPendingBanner: document.getElementById('requestPendingBanner'),
  requestPendingText: document.getElementById('requestPendingText'),
  requestFormWrap: document.getElementById('requestFormWrap'),
  staffRequestForm: document.getElementById('staffRequestForm'),
  reqName: document.getElementById('reqName'),
  reqRole: document.getElementById('reqRole'),
  reqPhone: document.getElementById('reqPhone'),
  submitRequestBtn: document.getElementById('submitRequestBtn'),
  requestError: document.getElementById('requestError'),
  checkApprovalBtn: document.getElementById('checkApprovalBtn'),
  requestSignOutBtn: document.getElementById('requestSignOutBtn'),
  requestFormSignOutBtn: document.getElementById('requestFormSignOutBtn'),

  // Header & banner
  userAvatar: document.getElementById('userAvatar'),
  userName: document.getElementById('userName'),
  userEmail: document.getElementById('userEmail'),
  userRoleBadge: document.getElementById('userRoleBadge'),
  welcomeName: document.getElementById('welcomeName'),
  todayDate: document.getElementById('todayDate'),
  bannerSummary: document.getElementById('bannerSummary'),
  liveBadge: document.getElementById('liveBadge'),

  // KPIs & charts
  kpiTotal: document.getElementById('kpiTotal'),
  kpiPending: document.getElementById('kpiPending'),
  kpiConfirmed: document.getElementById('kpiConfirmed'),
  kpiCompleted: document.getElementById('kpiCompleted'),
  kpiCancelled: document.getElementById('kpiCancelled'),
  kpiToday: document.getElementById('kpiToday'),
  chartCenterTotal: document.getElementById('chartCenterTotal'),

  // Appointments table
  filteredCount: document.getElementById('filteredCount'),
  searchInput: document.getElementById('searchInput'),
  serviceFilter: document.getElementById('serviceFilter'),
  sortSelect: document.getElementById('sortSelect'),
  appointmentsBody: document.getElementById('appointmentsBody'),
  emptyState: document.getElementById('emptyState'),
  tableError: document.getElementById('tableError'),
  exportXlsxBtn: document.getElementById('exportXlsxBtn'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),

  // Owner-only Staff panel
  staffPanel: document.getElementById('staffPanel'),
  staffCount: document.getElementById('staffCount'),
  pendingReqBadge: document.getElementById('pendingReqBadge'),
  staffError: document.getElementById('staffError'),
  addStaffForm: document.getElementById('addStaffForm'),
  staffNameInput: document.getElementById('staffNameInput'),
  staffEmailInput: document.getElementById('staffEmailInput'),
  staffRoleInput: document.getElementById('staffRoleInput'),
  addStaffBtn: document.getElementById('addStaffBtn'),
  pendingRequestsWrap: document.getElementById('pendingRequestsWrap'),
  pendingRequestsList: document.getElementById('pendingRequestsList'),
  staffBody: document.getElementById('staffBody'),
  staffEmptyState: document.getElementById('staffEmptyState'),

  // Shared confirmation modal & toasts
  deleteModal: document.getElementById('deleteModal'),
  deleteModalTitle: document.getElementById('deleteModalTitle'),
  deleteModalText: document.getElementById('deleteModalText'),
  cancelDeleteBtn: document.getElementById('cancelDeleteBtn'),
  confirmDeleteBtn: document.getElementById('confirmDeleteBtn'),
  toastStack: document.getElementById('toastStack'),
};

let allAppointments = [];
let allStaff = [];
let allStaffRequests = [];
let activeStatus = 'all';
let unsubscribeAppointments = null;
let unsubscribeStaff = null;
let unsubscribeRequests = null;
let pendingDelete = null; // { type: 'appointment' | 'staff', id: string, label: string }
let currentUser = null;
let statusChart = null;
let serviceChart = null;
let trendChart = null;

function showToast(text, type = '') {
  const toast = document.createElement('div');
  toast.className = 'toast' + (type ? ` is-${type}` : '');
  toast.textContent = text;
  els.toastStack.appendChild(toast);
  setTimeout(() => toast.remove(), 3400);
}

function showError(el, text) {
  el.textContent = text;
  el.hidden = !text;
}

function clearSubscriptions() {
  if (unsubscribeAppointments) { unsubscribeAppointments(); unsubscribeAppointments = null; }
  if (unsubscribeStaff) { unsubscribeStaff(); unsubscribeStaff = null; }
  if (unsubscribeRequests) { unsubscribeRequests(); unsubscribeRequests = null; }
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
  els.requestView.hidden = viewName !== 'request';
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

  async function doSignOut() {
    clearSubscriptions();
    await signOut(auth);
    showToast('Signed out safely.');
  }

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

  els.signOutBtn.addEventListener('click', doSignOut);
  els.requestSignOutBtn.addEventListener('click', doSignOut);
  els.requestFormSignOutBtn.addEventListener('click', doSignOut);

  async function evaluateUserAccess(user) {
    const email = (user.email || '').toLowerCase();
    if (!user.emailVerified || !email) {
      await signOut(auth);
      setView('login');
      showError(els.loginError, 'Please sign in with a verified Google email address.');
      return;
    }

    const isOwner = email === OWNER_EMAIL;
    let roleLabel = isOwner ? 'Owner' : '';

    if (!isOwner) {
      try {
        const staffSnap = await getDoc(doc(db, 'staff', email));
        if (staffSnap.exists()) {
          roleLabel = staffSnap.data().role || 'Staff';
        }
      } catch (err) {
        console.error('Staff verification error:', err);
        setView('login');
        showError(
          els.loginError,
          'Could not verify staff access. Please make sure the latest firestore.rules is published in Firebase Console.'
        );
        return;
      }
    }

    if (!isOwner && !roleLabel) {
      // Signed-in Google user is not approved yet — show Request Staff Access view
      await showRequestAccessView(user, email);
      return;
    }

    // Authorized Owner or Staff!
    const displayName = user.displayName || 'Clinic Staff';
    els.userName.textContent = displayName;
    els.userEmail.textContent = email;
    els.welcomeName.textContent = displayName.split(' ')[0];
    els.userRoleBadge.textContent = roleLabel;
    els.userRoleBadge.classList.toggle('is-owner', isOwner);
    if (user.photoURL) {
      els.userAvatar.src = user.photoURL;
    }

    els.staffPanel.hidden = !isOwner;
    setView('dashboard');
    subscribeToAppointments();
    if (isOwner) {
      subscribeToStaffManagement();
    }
  }

  async function showRequestAccessView(user, email) {
    clearSubscriptions();
    setView('request');
    els.requestUserEmail.textContent = email;
    els.reqName.value = user.displayName || '';
    showError(els.requestError, '');
    els.requestPendingBanner.hidden = true;
    els.requestFormWrap.hidden = false;

    try {
      const reqSnap = await getDoc(doc(db, 'staffRequests', email));
      if (reqSnap.exists()) {
        const reqData = reqSnap.data();
        if (reqData.status === 'pending') {
          els.requestFormWrap.hidden = true;
          els.requestPendingBanner.hidden = false;
          els.requestPendingText.textContent = `Your request as ${reqData.role || 'Staff'} (${email}) is waiting for approval from ${OWNER_EMAIL}. Once approved, click "Check Approval Status" below.`;
        } else if (reqData.status === 'rejected') {
          showError(
            els.requestError,
            `Your previous request was declined by ${OWNER_EMAIL}. Please contact the clinic owner directly if you need access.`
          );
          els.submitRequestBtn.disabled = true;
        }
      }
    } catch (err) {
      console.warn('Could not check existing request:', err);
    }
  }

  els.checkApprovalBtn.addEventListener('click', async () => {
    if (!currentUser) return;
    els.checkApprovalBtn.disabled = true;
    els.checkApprovalBtn.textContent = 'Checking…';
    try {
      await evaluateUserAccess(currentUser);
    } finally {
      els.checkApprovalBtn.disabled = false;
      els.checkApprovalBtn.textContent = 'Check Approval Status';
    }
  });

  els.staffRequestForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentUser) return;
    showError(els.requestError, '');

    const email = (currentUser.email || '').toLowerCase();
    const name = els.reqName.value.trim();
    const role = els.reqRole.value;
    const phone = els.reqPhone.value.trim();

    if (name.length < 2 || name.length > 100) {
      showError(els.requestError, 'Please enter your full name (2–100 characters).');
      return;
    }
    if (!STAFF_ROLES.includes(role)) {
      showError(els.requestError, 'Please choose a valid role.');
      return;
    }
    if (phone !== '' && (!PHONE_PATTERN.test(phone) || !/[0-9]/.test(phone))) {
      showError(els.requestError, 'Please enter a valid phone number or leave it blank.');
      return;
    }

    els.submitRequestBtn.disabled = true;
    els.submitRequestBtn.textContent = 'Sending Request…';
    try {
      await setDoc(doc(db, 'staffRequests', email), {
        email,
        name,
        role,
        phone,
        status: 'pending',
        createdAt: serverTimestamp(),
      });
      els.requestFormWrap.hidden = true;
      els.requestPendingBanner.hidden = false;
      els.requestPendingText.textContent = `Your request as ${role} (${email}) has been sent to ${OWNER_EMAIL}. Once approved, click "Check Approval Status" below.`;
      showToast('Access request sent to clinic owner!', 'success');
    } catch (err) {
      console.error('Failed to send staff request:', err);
      const detail = err?.code === 'permission-denied'
        ? 'Permission denied — please ask the owner to publish the latest firestore.rules.'
        : 'Could not send request. Please try again.';
      showError(els.requestError, detail);
      els.submitRequestBtn.disabled = false;
      els.submitRequestBtn.textContent = 'Send Request to Owner →';
    }
  });

  onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    if (!user) {
      clearSubscriptions();
      allAppointments = [];
      allStaff = [];
      allStaffRequests = [];
      setView('login');
      return;
    }
    await evaluateUserAccess(user);
  });

  function subscribeToAppointments() {
    if (unsubscribeAppointments) unsubscribeAppointments();
    showError(els.tableError, '');

    const q = query(collection(db, 'appointments'), orderBy('createdAt', 'desc'));
    unsubscribeAppointments = onSnapshot(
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
            ? 'Permission denied by Firestore Rules. Make sure the latest firestore.rules is published in Firebase Console.'
            : 'Unable to load appointments right now. Check your internet connection and refresh.';
        showError(els.tableError, detail);
      }
    );
  }

  function subscribeToStaffManagement() {
    if (unsubscribeStaff) unsubscribeStaff();
    if (unsubscribeRequests) unsubscribeRequests();
    showError(els.staffError, '');

    const staffQ = query(collection(db, 'staff'), orderBy('createdAt', 'desc'));
    unsubscribeStaff = onSnapshot(
      staffQ,
      (snapshot) => {
        allStaff = snapshot.docs.map((snap) => ({ id: snap.id, ...snap.data() }));
        renderStaffPanel();
      },
      (err) => {
        console.error('Staff list error:', err);
        showError(els.staffError, 'Could not load staff list. Make sure the latest firestore.rules is published in Firebase Console.');
      }
    );

    const reqQ = query(collection(db, 'staffRequests'), orderBy('createdAt', 'desc'));
    unsubscribeRequests = onSnapshot(
      reqQ,
      (snapshot) => {
        allStaffRequests = snapshot.docs.map((snap) => ({ id: snap.id, ...snap.data() }));
        renderStaffPanel();
      },
      (err) => {
        console.warn('Staff requests error:', err);
      }
    );
  }

  els.addStaffForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showError(els.staffError, '');

    const name = els.staffNameInput.value.trim();
    const email = els.staffEmailInput.value.trim().toLowerCase();
    const role = els.staffRoleInput.value;

    if (name.length < 2 || name.length > 100) {
      showError(els.staffError, 'Please enter a valid staff name (2–100 characters).');
      return;
    }
    if (!EMAIL_PATTERN.test(email) || email.length > 120) {
      showError(els.staffError, 'Please enter a valid Gmail address.');
      return;
    }
    if (email === OWNER_EMAIL) {
      showError(els.staffError, `${OWNER_EMAIL} is already the permanent Clinic Owner.`);
      return;
    }
    if (!STAFF_ROLES.includes(role)) {
      showError(els.staffError, 'Please select a valid role.');
      return;
    }

    els.addStaffBtn.disabled = true;
    els.addStaffBtn.textContent = 'Adding…';
    try {
      await setDoc(doc(db, 'staff', email), {
        email,
        name,
        role,
        addedBy: OWNER_EMAIL,
        createdAt: serverTimestamp(),
      });
      els.addStaffForm.reset();
      showToast(`Authorized ${name} (${email}) as ${role}.`, 'success');
    } catch (err) {
      console.error('Failed to add staff:', err);
      const detail = err?.code === 'permission-denied'
        ? 'Permission denied — publish the updated firestore.rules in Firebase Console.'
        : 'Could not add staff account. Please try again.';
      showError(els.staffError, detail);
    } finally {
      els.addStaffBtn.disabled = false;
      els.addStaffBtn.textContent = '+ Add Staff';
    }
  });

  async function approveRequest(req) {
    try {
      await setDoc(doc(db, 'staff', req.email), {
        email: req.email,
        name: req.name,
        role: STAFF_ROLES.includes(req.role) ? req.role : 'Receptionist',
        addedBy: OWNER_EMAIL,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'staffRequests', req.id), { status: 'approved' });
      showToast(`Approved ${req.name} (${req.email}).`, 'success');
    } catch (err) {
      console.error('Failed to approve request:', err);
      showToast('Could not approve request. Check Firestore rules.', 'error');
    }
  }

  async function rejectRequest(req) {
    try {
      await updateDoc(doc(db, 'staffRequests', req.id), { status: 'rejected' });
      showToast(`Declined request from ${req.email}.`);
    } catch (err) {
      console.error('Failed to reject request:', err);
      showToast('Could not decline request.', 'error');
    }
  }

  function renderStaffPanel() {
    // 1. Pending access requests
    const pending = allStaffRequests.filter((r) => r.status === 'pending');
    els.pendingReqBadge.hidden = pending.length === 0;
    els.pendingReqBadge.textContent = `${pending.length} pending`;
    els.pendingRequestsWrap.hidden = pending.length === 0;
    els.pendingRequestsList.textContent = '';

    for (const req of pending) {
      const card = document.createElement('div');
      card.className = 'pending-item';

      const info = document.createElement('div');
      info.className = 'pending-info';
      const strong = document.createElement('strong');
      strong.textContent = `${req.name || 'Staff'} · ${req.role || 'Staff'}`;
      const small = document.createElement('small');
      small.textContent = req.phone ? `${req.email} · ${req.phone}` : req.email;
      info.append(strong, small);

      const btns = document.createElement('div');
      btns.className = 'pending-btns';
      const approveBtn = document.createElement('button');
      approveBtn.type = 'button';
      approveBtn.className = 'btn btn-approve';
      approveBtn.textContent = 'Approve';
      approveBtn.addEventListener('click', () => approveRequest(req));

      const rejectBtn = document.createElement('button');
      rejectBtn.type = 'button';
      rejectBtn.className = 'btn btn-reject';
      rejectBtn.textContent = 'Decline';
      rejectBtn.addEventListener('click', () => rejectRequest(req));

      btns.append(approveBtn, rejectBtn);
      card.append(info, btns);
      els.pendingRequestsList.appendChild(card);
    }

    // 2. Authorized staff table (+ permanent Owner row)
    els.staffCount.textContent = String(allStaff.length + 1);
    els.staffBody.textContent = '';

    const ownerTr = document.createElement('tr');
    const oName = document.createElement('td');
    oName.className = 'patient-name';
    oName.textContent = 'Clinic Owner';
    const oEmail = document.createElement('td');
    oEmail.textContent = OWNER_EMAIL;
    const oRole = document.createElement('td');
    const oPill = document.createElement('span');
    oPill.className = 'owner-pill';
    oPill.textContent = 'Owner';
    oRole.appendChild(oPill);
    const oAdded = document.createElement('td');
    oAdded.className = 'muted-cell';
    oAdded.textContent = 'Permanent';
    const oAction = document.createElement('td');
    oAction.className = 'muted-cell';
    oAction.textContent = '—';
    ownerTr.append(oName, oEmail, oRole, oAdded, oAction);
    els.staffBody.appendChild(ownerTr);

    els.staffEmptyState.hidden = allStaff.length > 0;

    for (const st of allStaff) {
      const tr = document.createElement('tr');
      const tdName = document.createElement('td');
      tdName.className = 'patient-name';
      tdName.textContent = st.name || '—';

      const tdEmail = document.createElement('td');
      tdEmail.textContent = st.email || st.id;

      const tdRole = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = 'service-badge';
      badge.textContent = st.role || 'Staff';
      tdRole.appendChild(badge);

      const tdAdded = document.createElement('td');
      tdAdded.className = 'muted-cell';
      tdAdded.textContent = formatDateIST(st.createdAt);

      const tdAct = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-icon-del';
      delBtn.title = 'Revoke staff access';
      delBtn.setAttribute('aria-label', `Revoke access for ${st.email}`);
      delBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14"/></svg>';
      delBtn.addEventListener('click', () => openDeleteModal({
        type: 'staff',
        id: st.id,
        label: `${st.name || st.email} (${st.email})`,
      }));
      tdAct.appendChild(delBtn);

      tr.append(tdName, tdEmail, tdRole, tdAdded, tdAct);
      els.staffBody.appendChild(tr);
    }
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

  function openDeleteModal(target) {
    pendingDelete = target;
    if (target.type === 'staff') {
      els.deleteModalTitle.textContent = 'Revoke staff access?';
      els.deleteModalText.textContent = `Remove ${target.label} from authorized staff? They will immediately lose access to patient appointments.`;
      els.confirmDeleteBtn.textContent = 'Revoke Access';
    } else {
      els.deleteModalTitle.textContent = 'Delete appointment?';
      els.deleteModalText.textContent = `Permanently delete ${target.label} from Firestore? This cannot be undone.`;
      els.confirmDeleteBtn.textContent = 'Delete Record';
    }
    els.deleteModal.hidden = false;
  }

  function closeDeleteModal() {
    pendingDelete = null;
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
    if (!pendingDelete) return;
    const target = pendingDelete;
    els.confirmDeleteBtn.disabled = true;
    try {
      if (target.type === 'staff') {
        await deleteDoc(doc(db, 'staff', target.id));
        showToast(`Revoked access for ${target.id}.`, 'success');
      } else {
        await deleteDoc(doc(db, 'appointments', target.id));
        showToast(`Deleted ${makeRefCode(target.id)}.`, 'success');
      }
      closeDeleteModal();
    } catch (err) {
      console.error('Delete failed:', err);
      showToast('Action failed. Check Firestore rules.', 'error');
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

      const tdRef = document.createElement('td');
      const refChip = document.createElement('span');
      refChip.className = 'ref-chip';
      refChip.textContent = makeRefCode(appt.id);
      tdRef.appendChild(refChip);

      const tdName = document.createElement('td');
      tdName.className = 'patient-name';
      tdName.textContent = appt.name || '—';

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

      const tdService = document.createElement('td');
      const svcBadge = document.createElement('span');
      svcBadge.className = 'service-badge';
      svcBadge.textContent = appt.service || '—';
      tdService.appendChild(svcBadge);

      const tdDate = document.createElement('td');
      tdDate.className = 'muted-cell';
      tdDate.textContent = appt.preferredDate || 'Not specified';

      const tdCreated = document.createElement('td');
      tdCreated.className = 'muted-cell';
      tdCreated.textContent = formatDateIST(appt.createdAt);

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

      const tdAction = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-icon-del';
      delBtn.title = 'Delete appointment';
      delBtn.setAttribute('aria-label', `Delete appointment ${makeRefCode(appt.id)}`);
      delBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14"/></svg>';
      delBtn.addEventListener('click', () => openDeleteModal({
        type: 'appointment',
        id: appt.id,
        label: `${makeRefCode(appt.id)} (${appt.name || 'Patient'})`,
      }));
      tdAction.appendChild(delBtn);

      tr.append(tdRef, tdName, tdPhone, tdService, tdDate, tdCreated, tdStatus, tdAction);
      fragment.appendChild(tr);
    }

    els.appointmentsBody.appendChild(fragment);
  }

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
