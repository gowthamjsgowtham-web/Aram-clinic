# Aram Clinic — Website & Appointment Backend

Responsive single-page website for Aram Clinic (No. 1 Tollgate, Trichy) with
serverless appointment storage in Firebase Cloud Firestore and live mirroring
to Google Sheets (exportable to Excel `.xlsx`).

## Links
- Live site (Vercel): https://aram-clinic.vercel.app/
- GitHub repo (auto-deploys to Vercel `main`): https://github.com/gowthamjsgowtham-web/Aram-clinic
- Firebase project: `aram-clinic-86afe` (Cloud Firestore, Standard edition)
- Google Sheet tab: `Appointments` (File -> Download -> Microsoft Excel `.xlsx`)

## Project Files

### 1. Live Website Files (upload these to GitHub / Vercel)
- `index.html`               — Page structure and appointment form (`script.js?v=3`, Staff Login link in footer)
- `styles.css`               — Layout, theme, responsive breakpoints, form states
- `script.js`                — UI interactions, validation, Firestore save, Sheets mirror
- `admin.html`               — Protected Staff Portal (Google Sign-In, live analytics, status updates, Excel/CSV export)
- `admin.css`                — Staff Portal login graphics & dashboard styles
- `admin.js`                 — Firebase Auth, live Firestore table, Chart.js graphs & SheetJS `.xlsx` export
- `firebase-config.js`       — Public Firebase config & Google Sheets webhook URL
- `assets/aram-clinic-logo.png`
- `assets/doctor-1.png`      — Dr. D. Nandhini Devi (M.B.B.S., MEM)
- `assets/doctor-2.png`      — Dr. P. Prabakar (M.B.B.S., M.S.)

### 2. Backend & Setup Reference Files (do NOT need to be uploaded to Vercel)
- `firestore.rules`          — Published write-only Security Rules protecting patient data
- `firebase.json`            — Points Firebase CLI to `firestore.rules`
- `google-sheets-script.gs`  — Code deployed as Google Apps Script Web App
- `README.txt`               — This summary

## How Appointments Flow
1. Patient submits the form (Name, Phone, Service, Preferred Date).
2. `script.js` validates inputs on the client (`date` min set to today).
3. Saved to Firestore `appointments` collection with:
   `name`, `phone`, `service`, `preferredDate`, `status: "pending"`, `createdAt` (serverTimestamp).
4. A 6-character Reference ID (`#XXXXXX`) is generated from the Firestore document ID.
5. Mirrored live via CORS POST to the Google Apps Script Web App, which validates
   fields, locks the sheet (`LockService`), escapes formula injection, and appends
   a row to the `Appointments` tab (`Asia/Kolkata` time).
6. Patient sees a confirmation message with their Reference ID and the form resets.

## Security Model
- Firestore Rules allow strictly validated `create` only; all public `read`,
  `update`, and `delete` are denied to protect patient PII.
- Clinic staff view appointments in Firebase Console and Google Sheets.
- Firebase web config is a public project identifier (never put a service-account
  private key in frontend code).

## Local Preview
ES modules require HTTP (not `file://`):
  python3 -m http.server 8000
Then open http://127.0.0.1:8000/

## Note on Remaining Placeholders
Clinic opening hours, exact full street address, detailed services, and lab test
lists remain marked as placeholders for verification before final public launch.
