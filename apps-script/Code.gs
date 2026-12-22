/**
 * Rajrappa Mandir — Cab registration backend (Google Apps Script)
 *
 * Paste this file into the Apps Script editor of a Google Sheet
 * (Extensions → Apps Script). See apps-script/README.md for setup.
 *
 *   POST  <web-app-url>                         → register a cab (saved as NOT approved) + WhatsApp alert
 *   GET   <web-app-url>                         → JSON list of APPROVED cabs (used by cab-booking.html)
 *   GET   <web-app-url>?action=approve&id=…&key=…  → approve a cab (link sent in the WhatsApp alert)
 *   GET   <web-app-url>?action=reject&id=…&key=…   → reject (delete) a cab
 *
 * Secrets live in Project Settings → Script Properties, never in this file:
 *   CALLMEBOT_PHONE   your WhatsApp number with country code, e.g. 91XXXXXXXXXX
 *   CALLMEBOT_APIKEY  the API key CallMeBot sent you
 *   ADMIN_KEY         any long random text; protects the approve/reject links
 */

const SHEET_NAME = 'Cabs';
const HEADERS = ['Id', 'Submitted', 'Approved', 'Type', 'Model', 'Seats', 'AC', 'Owner', 'Phone', 'WhatsApp', 'Area'];
const CAR_TYPES = ['Hatchback', 'Sedan', 'SUV', 'Tempo Traveller'];
const MAX_TEXT = 60;

/* ---------- One-time setup: run this once from the editor ---------- */
function setup() {
  const sheet = getSheet_();
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  // Approved column as tick boxes, so you can also approve by ticking in the sheet.
  sheet.getRange(2, col_('Approved'), sheet.getMaxRows() - 1, 1).insertCheckboxes();
  // Keep phone numbers as text (no number formatting / lost leading digits).
  sheet.getRange(2, col_('Phone'), sheet.getMaxRows() - 1, 1).setNumberFormat('@');

  const props = PropertiesService.getScriptProperties().getProperties();
  const missing = ['CALLMEBOT_PHONE', 'CALLMEBOT_APIKEY', 'ADMIN_KEY'].filter(function (k) { return !props[k]; });
  Logger.log(missing.length ? 'Setup done. Still missing Script Properties: ' + missing.join(', ') : 'Setup done.');
}

/* ---------- Register a cab ---------- */
function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    // Honeypot: real users never fill the hidden "website" field.
    if (data.website) return json_({ ok: true });

    const cab = validate_(data);
    if (cab.error) return json_({ ok: false, error: cab.error });

    // Basic rate limit: one submission per phone number every 10 minutes.
    const cache = CacheService.getScriptCache();
    if (cache.get('reg_' + cab.phone)) {
      return json_({ ok: false, error: 'This number was submitted a few minutes ago. Please wait before trying again.' });
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    let id;
    try {
      const sheet = getSheet_();
      if (isDuplicate_(sheet, cab)) {
        return json_({ ok: false, error: 'This cab is already registered with this number.' });
      }
      id = Utilities.getUuid().slice(0, 8);
      sheet.appendRow([
        id, new Date(), false, cab.type, cab.model, cab.seats, cab.ac ? 'AC' : 'Non-AC',
        cab.owner, cab.phone, cab.whatsapp ? 'Yes' : 'No', cab.area
      ]);
      sheet.getRange(sheet.getLastRow(), col_('Approved')).insertCheckboxes().setValue(false);
    } finally {
      lock.releaseLock();
    }

    cache.put('reg_' + cab.phone, '1', 600);
    sendWhatsApp_(cab, id);
    return json_({ ok: true });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'Something went wrong. Please try again later.' });
  }
}

/* ---------- List approved cabs / approve / reject ---------- */
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action === 'approve' || p.action === 'reject') return moderate_(p);

  const rows = getSheet_().getDataRange().getValues().slice(1);
  const cabs = rows
    .filter(function (r) { return r[col_('Approved') - 1] === true; })
    .map(function (r) {
      const get = function (name) { return r[col_(name) - 1]; };
      return {
        type: String(get('Type')),
        model: String(get('Model')),
        seats: Number(get('Seats')) || 0,
        ac: get('AC') === 'AC',
        owner: String(get('Owner')),
        phone: String(get('Phone')),
        whatsapp: get('WhatsApp') === 'Yes',
        area: String(get('Area'))
      };
    });
  return json_({ cabs: cabs });
}

function moderate_(p) {
  const adminKey = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
  if (!adminKey || p.key !== adminKey) return html_('Not allowed', 'This link is not valid.');

  const sheet = getSheet_();
  const ids = sheet.getRange(2, col_('Id'), Math.max(sheet.getLastRow() - 1, 1), 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(p.id)) {
      const rowNum = i + 2;
      if (p.action === 'approve') {
        sheet.getRange(rowNum, col_('Approved')).setValue(true);
        return html_('Cab approved', 'The cab is now visible on rajrappamandir.in/cab-booking.html.');
      }
      sheet.deleteRow(rowNum);
      return html_('Cab rejected', 'The registration has been removed.');
    }
  }
  return html_('Not found', 'This registration no longer exists. It may already have been removed.');
}

/* ---------- Helpers ---------- */
function validate_(d) {
  const clean = function (v) {
    let s = String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_TEXT);
    // Stop spreadsheet formula injection (=, +, -, @ at the start).
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return s;
  };
  const phone = String(d.phone || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  const cab = {
    owner: clean(d.owner),
    phone: phone,
    type: String(d.type || ''),
    model: clean(d.model),
    seats: parseInt(d.seats, 10),
    ac: d.ac === 'AC' || d.ac === true,
    area: clean(d.area),
    whatsapp: d.whatsapp !== 'No' && d.whatsapp !== false
  };
  if (!cab.owner || !cab.model || !cab.area) return { error: 'Please fill in all the fields.' };
  if (!/^[6-9]\d{9}$/.test(cab.phone)) return { error: 'Please enter a valid 10-digit mobile number.' };
  if (CAR_TYPES.indexOf(cab.type) === -1) return { error: 'Please choose a car type.' };
  if (!(cab.seats >= 1 && cab.seats <= 20)) return { error: 'Please enter the number of seats (1–20).' };
  return cab;
}

function isDuplicate_(sheet, cab) {
  const rows = sheet.getDataRange().getValues().slice(1);
  return rows.some(function (r) {
    return String(r[col_('Phone') - 1]) === cab.phone &&
           String(r[col_('Model') - 1]).toLowerCase() === cab.model.toLowerCase();
  });
}

function sendWhatsApp_(cab, id) {
  const props = PropertiesService.getScriptProperties();
  const phone = props.getProperty('CALLMEBOT_PHONE');
  const apiKey = props.getProperty('CALLMEBOT_APIKEY');
  const adminKey = props.getProperty('ADMIN_KEY');
  if (!phone || !apiKey) {
    console.warn('CallMeBot is not configured; skipping WhatsApp alert.');
    return;
  }

  const base = ScriptApp.getService().getUrl();
  const link = function (action) {
    return base + '?action=' + action + '&id=' + encodeURIComponent(id) + '&key=' + encodeURIComponent(adminKey);
  };
  const text = [
    '🚕 New cab registration (rajrappamandir.in)',
    '',
    'Owner: ' + cab.owner,
    'Phone: +91 ' + cab.phone + (cab.whatsapp ? ' (WhatsApp)' : ''),
    'Car: ' + cab.type + ' – ' + cab.model,
    'Seats: ' + cab.seats + ' | ' + (cab.ac ? 'AC' : 'Non-AC'),
    'Area: ' + cab.area,
    '',
    'Approve: ' + link('approve'),
    'Reject: ' + link('reject')
  ].join('\n');

  const url = 'https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent(phone) +
              '&text=' + encodeURIComponent(text) + '&apikey=' + encodeURIComponent(apiKey);
  try {
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) console.warn('CallMeBot responded ' + res.getResponseCode());
  } catch (err) {
    // The registration is already saved; a failed alert should not fail the request.
    console.error('WhatsApp alert failed: ' + err);
  }
}

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
}

function col_(name) {
  return HEADERS.indexOf(name) + 1;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function html_(title, message) {
  return HtmlService.createHtmlOutput(
    '<div style="font-family:Arial,sans-serif;max-width:480px;margin:60px auto;text-align:center">' +
    '<h2 style="color:#3b1010">' + title + '</h2><p>' + message + '</p></div>'
  ).setTitle(title);
}
