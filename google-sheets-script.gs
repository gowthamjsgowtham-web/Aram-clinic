/**
 * Aram Clinic — Google Sheets Live Appointment Webhook
 *
 * SETUP (one-time, ~2 minutes):
 * 1. Create a new Google Sheet (e.g. "Aram Clinic Appointments").
 * 2. Open Extensions -> Apps Script.
 * 3. Delete any default code, paste this entire file, and click Save.
 * 4. Click Deploy -> New deployment.
 *    - Select type: Web app
 *    - Description: "Aram Clinic Appointment Webhook"
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Click Deploy, authorize access, and copy the Web app URL (ends in /exec).
 * 6. Paste that URL into `googleSheetsWebhookUrl` in `firebase-config.js`.
 */

const SHEET_NAME = 'Appointments';
const TIMEZONE = 'Asia/Kolkata';
const ALLOWED_SERVICES = [
  'General Consultation',
  'Health Checkup',
  'Laboratory Test',
  'Other',
];
const PHONE_PATTERN = /^[0-9+() -]{7,25}$/;
const DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;

function safeCell(value) {
  const str = String(value == null ? '' : value).trim();
  // Prevent formula injection in Google Sheets / Excel (and keep +91 phone numbers as text)
  return /^[=+\-@\t\r]/.test(str) ? "'" + str : str;
}

function getAppointmentsSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    const headers = [
      'Reference ID',
      'Submitted At',
      'Name',
      'Phone',
      'Service',
      'Preferred Date',
      'Status',
    ];
    sheet.appendRow(headers);
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setFontWeight('bold');
    headerRange.setBackground('#09233b');
    headerRange.setFontColor('#ffffff');
    sheet.setFrozenRows(1);
    sheet.getRange('D:D').setNumberFormat('@'); // Phone as plain text
    sheet.getRange('F:F').setNumberFormat('@'); // Preferred date as plain text
    sheet.setColumnWidths(1, headers.length, 150);
  }
  return sheet;
}

function parsePayload(e) {
  if (e && e.parameter && Object.keys(e.parameter).length > 0) {
    return e.parameter;
  }
  if (e && e.postData && e.postData.contents) {
    return JSON.parse(e.postData.contents);
  }
  return {};
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonResponse({ ok: true, message: 'Aram Clinic Appointments webhook is running.' });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);

    const data = parsePayload(e);
    const refCode = String(data.refCode || '').trim().slice(0, 20);
    const name = String(data.name || '').trim();
    const phone = String(data.phone || '').trim();
    const service = String(data.service || '').trim();
    const preferredDate = String(data.preferredDate || '').trim();

    if (name.length < 2 || name.length > 100) {
      return jsonResponse({ ok: false, error: 'Invalid name' });
    }
    if (!PHONE_PATTERN.test(phone) || !/[0-9]/.test(phone)) {
      return jsonResponse({ ok: false, error: 'Invalid phone' });
    }
    if (ALLOWED_SERVICES.indexOf(service) === -1) {
      return jsonResponse({ ok: false, error: 'Invalid service' });
    }
    if (preferredDate !== '' && !DATE_PATTERN.test(preferredDate)) {
      return jsonResponse({ ok: false, error: 'Invalid date' });
    }

    const sheet = getAppointmentsSheet();
    const submittedAt = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss');

    sheet.appendRow([
      safeCell(refCode ? '#' + refCode.replace(/^#/, '') : ''),
      submittedAt,
      safeCell(name),
      safeCell(phone),
      safeCell(service),
      safeCell(preferredDate),
      'pending',
    ]);

    return jsonResponse({ ok: true });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  } finally {
    try {
      lock.releaseLock();
    } catch (_) {}
  }
}
