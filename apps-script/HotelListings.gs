/**
 * Rajrappa Mandir — Free hotel listings backend (Google Apps Script)
 *
 * Use a SEPARATE Google Sheet and Apps Script project from the cab one
 * (each web app can only have one doGet/doPost). Setup steps are the same as
 * in apps-script/README.md — see the "Hotel listings" section there.
 *
 *   POST  <web-app-url>                            → submit a listing (saved as NOT approved) + WhatsApp alert
 *   GET   <web-app-url>                            → JSON list of APPROVED listings (used by hotel-listings.html)
 *   GET   <web-app-url>?action=approve&id=…&key=…  → approve a listing (link sent in the WhatsApp alert)
 *   GET   <web-app-url>?action=reject&id=…&key=…   → reject (delete) a listing
 *
 * Secrets live in Project Settings → Script Properties, never in this file:
 *   CALLMEBOT_PHONE   your WhatsApp number with country code, e.g. 91XXXXXXXXXX
 *   CALLMEBOT_APIKEY  the API key CallMeBot sent you
 *   ADMIN_KEY         any long random text; protects the approve/reject links
 */

const SHEET_NAME = 'Hotels';
const HEADERS = ['Id', 'Submitted', 'Approved', 'Name', 'Type', 'Area', 'Distance', 'PriceFrom', 'Amenities', 'Contact', 'Phone', 'WhatsApp'];
const PROPERTY_TYPES = ['Hotel', 'Lodge', 'Guest House', 'Dharamshala', 'Homestay'];
const AMENITIES = ['AC', 'Parking', 'Food', 'Wi-Fi', 'Hot Water', 'Family Rooms'];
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

/* ---------- Submit a listing ---------- */
function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    // Honeypot: real users never fill the hidden "website" field.
    if (data.website) return json_({ ok: true });

    const hotel = validate_(data);
    if (hotel.error) return json_({ ok: false, error: hotel.error });

    // Basic rate limit: one submission per phone number every 10 minutes.
    const cache = CacheService.getScriptCache();
    if (cache.get('hotel_' + hotel.phone)) {
      return json_({ ok: false, error: 'This number was submitted a few minutes ago. Please wait before trying again.' });
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    let id;
    try {
      const sheet = getSheet_();
      if (isDuplicate_(sheet, hotel)) {
        return json_({ ok: false, error: 'This property is already listed with this number.' });
      }
      id = Utilities.getUuid().slice(0, 8);
      sheet.appendRow([
        id, new Date(), false, hotel.name, hotel.type, hotel.area, hotel.distance, hotel.priceFrom,
        hotel.amenities.join(', '), hotel.contact, hotel.phone, hotel.whatsapp ? 'Yes' : 'No'
      ]);
      sheet.getRange(sheet.getLastRow(), col_('Approved')).insertCheckboxes().setValue(false);
    } finally {
      lock.releaseLock();
    }

    cache.put('hotel_' + hotel.phone, '1', 600);
    sendWhatsApp_(hotel, id);
    return json_({ ok: true });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'Something went wrong. Please try again later.' });
  }
}

/* ---------- List approved listings / approve / reject ---------- */
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action === 'approve' || p.action === 'reject') return moderate_(p);

  const rows = getSheet_().getDataRange().getValues().slice(1);
  const hotels = rows
    .filter(function (r) { return r[col_('Approved') - 1] === true; })
    .map(function (r) {
      const get = function (name) { return r[col_(name) - 1]; };
      return {
        name: String(get('Name')),
        type: String(get('Type')),
        area: String(get('Area')),
        distance: get('Distance') === '' ? '' : Number(get('Distance')),
        priceFrom: get('PriceFrom') === '' ? '' : Number(get('PriceFrom')),
        amenities: String(get('Amenities')).split(',').map(function (s) { return s.trim(); }).filter(String),
        contact: String(get('Contact')),
        phone: String(get('Phone')),
        whatsapp: get('WhatsApp') === 'Yes'
      };
    });
  return json_({ hotels: hotels });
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
        return html_('Listing approved', 'The property is now visible on rajrappamandir.in/hotel-listings.html.');
      }
      sheet.deleteRow(rowNum);
      return html_('Listing rejected', 'The listing has been removed.');
    }
  }
  return html_('Not found', 'This listing no longer exists. It may already have been removed.');
}

/* ---------- Helpers ---------- */
function validate_(d) {
  const clean = function (v) {
    let s = String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_TEXT);
    // Stop spreadsheet formula injection (=, +, -, @ at the start).
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return s;
  };
  const optionalNumber = function (v, max) {
    if (v === '' || v == null) return '';
    const n = Number(v);
    return n >= 0 && n <= max ? n : NaN;
  };
  const phone = String(d.phone || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  const hotel = {
    name: clean(d.name),
    type: String(d.type || ''),
    area: clean(d.area),
    distance: optionalNumber(d.distance, 200),
    priceFrom: optionalNumber(d.priceFrom, 100000),
    amenities: (Array.isArray(d.amenities) ? d.amenities : []).filter(function (a) { return AMENITIES.indexOf(a) !== -1; }),
    contact: clean(d.contact),
    phone: phone,
    whatsapp: d.whatsapp !== 'No' && d.whatsapp !== false
  };
  if (!hotel.name || !hotel.area || !hotel.contact) return { error: 'Please fill in all the required fields.' };
  if (!/^[6-9]\d{9}$/.test(hotel.phone)) return { error: 'Please enter a valid 10-digit mobile number.' };
  if (PROPERTY_TYPES.indexOf(hotel.type) === -1) return { error: 'Please choose a property type.' };
  if (Number.isNaN(hotel.distance)) return { error: 'Please enter the distance in km (0–200), or leave it blank.' };
  if (Number.isNaN(hotel.priceFrom)) return { error: 'Please enter a room rate in rupees, or leave it blank.' };
  if (hotel.priceFrom !== '') hotel.priceFrom = Math.round(hotel.priceFrom);
  return hotel;
}

function isDuplicate_(sheet, hotel) {
  const rows = sheet.getDataRange().getValues().slice(1);
  return rows.some(function (r) {
    return String(r[col_('Phone') - 1]) === hotel.phone &&
           String(r[col_('Name') - 1]).toLowerCase() === hotel.name.toLowerCase();
  });
}

function sendWhatsApp_(hotel, id) {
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
    '🏨 New free hotel listing (rajrappamandir.in)',
    '',
    'Property: ' + hotel.name + ' (' + hotel.type + ')',
    'Area: ' + hotel.area + (hotel.distance !== '' ? ' – ' + hotel.distance + ' km from temple' : ''),
    'Rooms from: ' + (hotel.priceFrom !== '' ? 'Rs ' + hotel.priceFrom + '/night' : '-'),
    'Facilities: ' + (hotel.amenities.length ? hotel.amenities.join(', ') : '-'),
    'Contact: ' + hotel.contact,
    'Phone: +91 ' + hotel.phone + (hotel.whatsapp ? ' (WhatsApp)' : ''),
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
    // The listing is already saved; a failed alert should not fail the request.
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
