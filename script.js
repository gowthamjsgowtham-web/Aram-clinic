import {
  firebaseConfig,
  googleSheetsWebhookUrl,
  isFirebaseConfigured,
  isGoogleSheetsConfigured,
} from './firebase-config.js?v=3';

const FIREBASE_SDK_VERSION = '13.5.1';
const ALLOWED_SERVICES = new Set([
  'General Consultation',
  'Health Checkup',
  'Laboratory Test',
  'Other',
]);
const PHONE_PATTERN = /^[0-9+() -]{7,25}$/;
const HAS_DIGIT_PATTERN = /[0-9]/;
const DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;

const menuToggle = document.querySelector('.menu-toggle');
const nav = document.querySelector('.nav');

menuToggle?.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
});

document.querySelectorAll('.nav a').forEach(link => {
  link.addEventListener('click', () => {
    nav.classList.remove('open');
    menuToggle?.setAttribute('aria-expanded', 'false');
  });
});

const observer = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('visible');
      observer.unobserve(entry.target);
    }
  });
}, { threshold: 0.12 });

document.querySelectorAll('.reveal').forEach(el => observer.observe(el));

const sections = [...document.querySelectorAll('main section[id]')];
const navLinks = [...document.querySelectorAll('.nav a')];

window.addEventListener('scroll', () => {
  const y = window.scrollY + 140;
  let current = 'home';
  sections.forEach(section => {
    if (y >= section.offsetTop) current = section.id;
  });
  navLinks.forEach(link => link.classList.toggle('active', link.getAttribute('href') === `#${current}`));
}, { passive: true });

const form = document.getElementById('appointmentForm');
const message = document.getElementById('formMessage');
const submitBtn = form?.querySelector('button[type="submit"]');
const dateInput = form?.querySelector('input[name="date"]');

if (dateInput) {
  const now = new Date();
  const localToday = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  dateInput.min = localToday;
}

let firestorePromise = null;

async function getFirestoreClient() {
  if (!firestorePromise) {
    firestorePromise = (async () => {
      const [{ initializeApp }, firestore] = await Promise.all([
        import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-app.js`),
        import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-firestore.js`),
      ]);
      const app = initializeApp(firebaseConfig);
      const db = firestore.getFirestore(app);
      return {
        db,
        collection: firestore.collection,
        addDoc: firestore.addDoc,
        serverTimestamp: firestore.serverTimestamp,
      };
    })();
  }
  return firestorePromise;
}

function setFormMessage(text, type = '') {
  if (!message) return;
  message.textContent = text;
  message.className = 'form-message' + (type ? ` is-${type}` : '');
}

async function mirrorAppointmentToSheet(payload) {
  if (!isGoogleSheetsConfigured()) return { ok: false, skipped: true };
  try {
    const response = await fetch(googleSheetsWebhookUrl, {
      method: 'POST',
      redirect: 'follow',
      body: new URLSearchParams(payload),
    });
    const result = await response.json();
    if (!response.ok || !result?.ok) {
      console.warn('Google Sheets mirror rejected:', result);
      return { ok: false, result };
    }
    console.info('Google Sheets mirror succeeded:', result);
    return { ok: true, result };
  } catch (err) {
    // Best-effort mirror: Firestore already stored the appointment safely.
    console.warn('Google Sheets mirror failed:', err);
    return { ok: false, error: err };
  }
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();

  const data = new FormData(form);
  const name = String(data.get('name') ?? '').trim();
  const phone = String(data.get('phone') ?? '').trim();
  const service = String(data.get('service') ?? '').trim();
  const preferredDate = String(data.get('date') ?? '').trim();

  if (name.length < 2 || name.length > 100) {
    setFormMessage('Please enter a valid name (2–100 characters).', 'error');
    return;
  }

  if (!PHONE_PATTERN.test(phone) || !HAS_DIGIT_PATTERN.test(phone)) {
    setFormMessage('Please enter a valid phone number.', 'error');
    return;
  }

  if (!ALLOWED_SERVICES.has(service)) {
    setFormMessage('Please select a valid service.', 'error');
    return;
  }

  if (preferredDate !== '' && !DATE_PATTERN.test(preferredDate)) {
    setFormMessage('Please select a valid preferred date.', 'error');
    return;
  }

  if (!isFirebaseConfigured()) {
    setFormMessage(
      'Firebase is not configured yet. Add your project config in firebase-config.js to save appointments.',
      'error'
    );
    return;
  }

  const originalBtnText = submitBtn ? submitBtn.textContent : '';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting...';
  }
  setFormMessage('Saving your appointment request...');

  try {
    const { db, collection, addDoc, serverTimestamp } = await getFirestoreClient();
    const docRef = await addDoc(collection(db, 'appointments'), {
      name,
      phone,
      service,
      preferredDate,
      status: 'pending',
      createdAt: serverTimestamp(),
    });

    const refCode = docRef.id.slice(0, 6).toUpperCase();
    await mirrorAppointmentToSheet({
      refCode,
      name,
      phone,
      service,
      preferredDate,
    });
    setFormMessage(
      `Thank you, ${name}. Your appointment request has been received (Ref: #${refCode}). We will contact you shortly to confirm.`,
      'success'
    );
    form.reset();
  } catch (error) {
    console.error('Failed to save appointment:', error);
    const errorDetail = error?.code === 'permission-denied'
      ? 'Permission denied by Firestore rules.'
      : 'Please check your connection and try again, or call 81488 61061.';
    setFormMessage(`Could not submit your request. ${errorDetail}`, 'error');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = originalBtnText;
    }
  }
});
