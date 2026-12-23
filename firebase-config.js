// Public Firebase web app config (safe to ship in frontend code — access is
// enforced by Firestore Security Rules, API key referrer restrictions, and
// optional App Check). Never put a service account private key here.
export const firebaseConfig = {
  apiKey: "AIzaSyDmdj1LQoX1xJeT1kdwM1k1-7TRxqibPbA",
  authDomain: "aram-clinic-86afe.firebaseapp.com",
  projectId: "aram-clinic-86afe",
  storageBucket: "aram-clinic-86afe.firebasestorage.app",
  messagingSenderId: "110627939112",
  appId: "1:110627939112:web:ad711973eef4110e8ce61d"
};

// Optional: Google Apps Script Web App URL (ends in /exec) from google-sheets-script.gs
// When set, every appointment is mirrored live to your Google Sheet in addition to Firestore.
export const googleSheetsWebhookUrl = "https://script.google.com/macros/s/AKfycbzSnAzRjSj-Ef6X8xTIIRpomIHhCfRo2RNaqkkCjH0phlH_4fxinYAJG2AnzkonZ1Jjbg/exec";

export function isFirebaseConfigured() {
  return (
    Boolean(firebaseConfig.apiKey) &&
    Boolean(firebaseConfig.projectId) &&
    Boolean(firebaseConfig.appId) &&
    !firebaseConfig.apiKey.startsWith("YOUR_") &&
    !firebaseConfig.projectId.startsWith("YOUR_") &&
    !firebaseConfig.appId.startsWith("YOUR_")
  );
}

export function isGoogleSheetsConfigured() {
  return (
    Boolean(googleSheetsWebhookUrl) &&
    googleSheetsWebhookUrl.startsWith("https://script.google.com/") &&
    !googleSheetsWebhookUrl.startsWith("YOUR_")
  );
}
