/**
 * Lalitha Naturals – Staff Salary Book
 * Google Apps Script backend: keeps the app's data in this Google Sheet and
 * staff documents (Aadhaar, passbook, photo) in a private Google Drive folder.
 *
 * ------------------------------------------------------------------------
 * HOW TO INSTALL (about 5 minutes)
 * ------------------------------------------------------------------------
 * 1. Go to sheets.google.com and create a new blank spreadsheet,
 *    e.g. "LN Salary Book".
 * 2. Extensions > Apps Script. Delete what is in Code.gs and paste in
 *    EVERYTHING in this file.
 * 3. Leave ADMIN_PIN and MANAGER_PIN below as they are: the first time you
 *    open the app it asks you to choose both PINs (4–12 digits). You can
 *    change them later from the app's Setup screen.
 * 4. Click Deploy > New deployment.
 *      - Gear icon next to "Select type" > Web app.
 *      - Execute as: Me.
 *      - Who has access: Anyone.
 *      - Deploy, and allow the permissions Google asks for (your own script
 *        using your own sheet and Drive).
 * 5. Copy the Web app URL (it ends in /exec) and send it to Claude, or paste
 *    it into the app the first time you open it.
 *
 * Updating the script later: Deploy > Manage deployments > pencil icon >
 * Version: New version > Deploy. The URL stays the same.
 *
 * SECURITY
 *  - Every request must carry the admin or manager PIN; the script decides
 *    what that PIN may see and change.
 *  - Salaries, payments and incentives (paths starting with p/admin) are never
 *    sent to the manager PIN.
 *  - The manager switches in the app's Setup screen are checked here too.
 *  - 10 wrong PINs in 10 minutes locks logins for 10 minutes.
 * ------------------------------------------------------------------------
 */

const SCRIPT_VERSION = '1.7.1';
const ADMIN_PIN   = 'change-me-admin';
const MANAGER_PIN = 'change-me-manager';
const DOCS_FOLDER = 'LN Salary Book – Staff Documents';
const TZ = 'Asia/Kolkata';

const DPERM = {att:1,f_present:1,f_absent:1,f_wo:1,f_otDays:1,f_woWorked:1,f_advance:1,f_bills:1,f_note:1,submit:1,pastMonths:0,
  staffView:1,addEmp:1,editEmp:0,markLeft:0,seeBank:0,viewDocs:1,up_photo:1,up_aadhaar:1,up_passbook:1,up_other:1,rmDocs:0};
const FIELDS = ['present','absent','wo','otDays','woWorked','advance','bills'];
const EMP_FIELDS = ['name','mobile','doj','storeId','designation','dob','altMobile','aadhaarNo','bankName','accNo','ifsc','upi','address'];
const BANK = ['aadhaarNo','bankName','accNo','ifsc','upi'];
const KINDS = ['photo','aadhaar','passbook','other'];
const PATH_RE = /^[A-Za-z0-9_\-.~:@+]+(\/[A-Za-z0-9_\-.~:@+]+)*$/;

// ============================================================================
// Entry points
// ============================================================================
function doGet() { return json_({ ok: true, app: 'ln-salary-book' }); }

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, error: 'Bad request' }); }
  const unset = /^change-me/.test(pin_('ADMIN')) || /^change-me/.test(pin_('MANAGER'));
  if (req.action === 'status') return json_({ ok: true, needsSetup: unset, scriptVersion: SCRIPT_VERSION });
  if (unset) {
    // First run: the owner chooses both PINs from the app; nobody else ever sees them.
    if (req.action === 'init') {
      const lock = LockService.getScriptLock(); lock.waitLock(10000);
      try {
        if (!/^change-me/.test(pin_('ADMIN'))) return json_({ ok: false, error: 'PINs are already set' });
        const a = String(req.adminPin || ''), m = String(req.managerPin || '');
        if (!/^\d{4,12}$/.test(a) || !/^\d{4,12}$/.test(m)) return json_({ ok: false, error: 'Use 4 to 12 digits for each PIN' });
        if (a === m) return json_({ ok: false, error: 'Admin and manager PINs must be different' });
        const p = PropertiesService.getScriptProperties();
        p.setProperty('ADMIN_PIN', a); p.setProperty('MANAGER_PIN', m);
        return json_({ ok: true });
      } finally { lock.releaseLock(); }
    }
    return json_({ ok: false, code: 'setup', error: 'Choose your PINs to finish setting up.' });
  }
  // Forgotten admin PIN: a one-time code goes to the Google account that owns this script
  if (req.action === 'forgot') return json_(forgot_());
  if (req.action === 'resetAdmin') return json_(resetAdmin_(req));
  // Managers: each has their own name and PIN (like Vendor Payments)
  if (req.action === 'staffList') return json_(staffPublic_());
  if (req.action === 'login') return json_(login_(req));
  const cache = CacheService.getScriptCache();
  let me = null;
  if (req.tok) {
    me = tokUser_(String(req.tok));
    if (!me) return json_({ ok: false, code: 'pin', error: 'Signed out. Please sign in again.' });
  } else {
    const fails = Number(cache.get('fails') || 0);
    if (fails >= 10) return json_({ ok: false, code: 'locked', error: 'Too many wrong PINs. Try again in 10 minutes.' });
    const pin = String(req.pin || '');
    if (pin && pin === pin_('ADMIN')) me = { role: 'admin', who: 'Admin' };
    else if (pin && pin === pin_('MANAGER') && !staff_().length) me = { role: 'manager', who: 'Manager' };
    if (!me) {
      cache.put('fails', String(fails + 1), 600);
      Utilities.sleep(700);
      return json_({ ok: false, code: 'pin', error: staff_().length && pin === pin_('MANAGER') ? 'Managers now sign in with their own name and PIN.' : 'Wrong PIN' });
    }
  }
  const role = me.role, who = me.who;
  try {
    switch (req.action) {
      case 'pull':        return json_(Object.assign(pull_(role, req.since), { who: who }));
      case 'write':       return json_(Object.assign(write_(role, req.ops || [], who), { who: who }));
      case 'upload':      return json_(upload_(role, req));
      case 'file':        return json_(file_(role, String(req.id || '')));
      case 'logout':      if (req.tok) cache.remove('tok_' + req.tok); return json_({ ok: true });
      case 'restore':     admin_(role); return json_(restore_(req.docs));
      case 'setPin':      admin_(role); return json_(setPin_(req.which, String(req.newPin || '')));
      case 'staffAll':    admin_(role); return json_(staffAll_());
      case 'staffAdd':    admin_(role); return json_(staffAdd_(req));
      case 'staffPin':    admin_(role); return json_(staffPin_(req));
      case 'staffRemove': admin_(role); return json_(staffRemove_(req));
      default:            return json_({ ok: false, error: 'Unknown action' });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

// ============================================================================
// Storage: one row per document in the "Data" tab -> path | json | updated | by
// ============================================================================
function sheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('Data');
  if (!sh) {
    sh = ss.insertSheet('Data');
    sh.getRange(1, 1, 1, 4).setValues([['path', 'json', 'updated', 'by']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.setColumnWidth(1, 220); sh.setColumnWidth(2, 600);
  }
  return sh;
}
function readAll_() {
  const sh = sheet_(), n = sh.getLastRow(), docs = {}, rows = {};
  if (n < 2) return { docs, rows };
  sh.getRange(2, 1, n - 1, 2).getValues().forEach((r, i) => {
    if (!r[0]) return;
    try { docs[r[0]] = JSON.parse(r[1]); rows[r[0]] = i + 2; } catch (x) {}
  });
  return { docs, rows };
}
function version_() { return Number(PropertiesService.getScriptProperties().getProperty('VER') || 0); }
function bump_() { const v = version_() + 1; PropertiesService.getScriptProperties().setProperty('VER', String(v)); return v; }
function pin_(which) { return PropertiesService.getScriptProperties().getProperty(which + '_PIN') || (which === 'ADMIN' ? ADMIN_PIN : MANAGER_PIN); }
function admin_(role) { if (role !== 'admin') throw new Error('Only the admin can do this'); }
function perms_(docs) { const c = docs['p/config'] || {}; return Object.assign({}, DPERM, c.perms || {}); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function defMonth_() {
  const d = new Date(), day = Number(Utilities.formatDate(d, TZ, 'd'));
  let y = Number(Utilities.formatDate(d, TZ, 'yyyy')), m = Number(Utilities.formatDate(d, TZ, 'M'));
  if (day <= 10) { m--; if (m < 1) { m = 12; y--; } }
  return y + '-' + ('0' + m).slice(-2);
}

// What a PIN may read
function filter_(role, docs) {
  if (role === 'admin') return docs;
  const P = perms_(docs), out = {};
  Object.keys(docs).forEach(k => {
    if (k.indexOf('p/admin') === 0) return;                 // salaries, payments, incentives
    let d = docs[k];
    if (k.indexOf('employees/') === 0) {
      d = Object.assign({}, d);
      if (!P.seeBank) BANK.forEach(f => { if (d[f]) d[f] = '•hidden'; });
      if (!P.viewDocs && d.docs) {
        const dd = {};
        Object.keys(d.docs).forEach(kind => {
          dd[kind] = kind === 'photo' ? d.docs[kind] : (d.docs[kind] || []).map(x => ({ hidden: true, type: x.type || '' }));
        });
        d.docs = dd;
      }
    }
    out[k] = d;
  });
  return out;
}

function pull_(role, since) {
  const ver = version_();
  if (since && Number(since) === ver) return { ok: true, same: true, ver, role, scriptVersion: SCRIPT_VERSION };
  return { ok: true, ver, role, scriptVersion: SCRIPT_VERSION, docs: filter_(role, readAll_().docs) };
}

function write_(role, ops, who) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const all = readAll_(), docs = all.docs, rows = all.rows, sh = sheet_();
    const P = perms_(docs), stamp = new Date();
    ops.forEach(op => {
      const path = String(op.path || '');
      if (!PATH_RE.test(path) || path.length > 400) throw new Error('Bad path');
      let data = op.op === 'delete' ? null : op.data;
      if (data !== null && (typeof data !== 'object' || Array.isArray(data))) throw new Error('Bad data');
      if (role !== 'admin') data = guard_(path, op.op, data, docs[path], P, docs, who || 'Manager');
      if (data === null) {
        if (rows[path]) sh.getRange(rows[path], 1, 1, 4).clearContent();
        delete docs[path]; delete rows[path];
      } else {
        const s = JSON.stringify(data);
        if (s.length > 45000) throw new Error('Record too large');
        const row = [path, s, stamp, who || role];
        if (rows[path]) sh.getRange(rows[path], 1, 1, 4).setValues([row]);
        else { sh.appendRow(row); rows[path] = sh.getLastRow(); }
        docs[path] = data;
      }
    });
    const ver = bump_();
    return { ok: true, ver, role, docs: filter_(role, docs) };
  } finally { lock.releaseLock(); }
}

// What the manager PIN may change – mirrors the switches in Setup > Manager access
function guard_(path, op, data, old, P, docs, who) {
  const seg = path.split('/');
  if (op === 'delete') throw new Error('Only the admin can delete');
  if (seg.length !== 2) throw new Error('Not allowed');
  if (seg[0] === 'entries') {
    if (!P.att) throw new Error('Attendance is turned off for you');
    const m = seg[1].slice(0, 7), locks = (docs['p/locks'] || {}).months || {};
    if (locks[m]) throw new Error('This month is locked by the admin');
    if (!P.pastMonths && m < defMonth_()) throw new Error('Earlier months can only be changed by the admin');
    const res = Object.assign({}, old || {});
    FIELDS.forEach(f => { if (P['f_' + f] && f in data) res[f] = data[f] === null ? null : Math.max(0, Number(data[f]) || 0); });
    if (P.f_note && 'note' in data) res.note = String(data.note || '').slice(0, 200);
    res.month = m; res.empId = seg[1].slice(8); res.storeId = String(data.storeId || res.storeId || '');
    res.updatedAt = Date.now(); res.by = who;
    return res;
  }
  if (seg[0] === 'months') {
    if (!P.submit) throw new Error('Sending the month is turned off for you');
    return { submitted: true, at: Date.now(), by: who };
  }
  if (seg[0] === 'employees') {
    if (!old) {
      if (!P.addEmp) throw new Error('Adding employees is turned off for you');
      const res = { createdAt: Date.now(), status: 'active' };
      EMP_FIELDS.forEach(f => { if (f in data) res[f] = String(data[f] || '').slice(0, 300); });
      res.docs = mergeDocs_({}, data.docs || {}, P);
      if (P.up_photo && validThumb_(data.thumb)) res.thumb = data.thumb;
      res.updatedAt = Date.now(); res.by = who;
      return res;
    }
    const res = Object.assign({}, old);
    if (P.editEmp) EMP_FIELDS.forEach(f => { if (f in data && !(BANK.indexOf(f) >= 0 && (!P.seeBank || data[f] === '•hidden'))) res[f] = String(data[f] || '').slice(0, 300); });
    if (P.markLeft) { if ('status' in data) res.status = data.status === 'left' ? 'left' : 'active'; if ('leftOn' in data) res.leftOn = String(data.leftOn || ''); }
    res.docs = mergeDocs_(old.docs || {}, data.docs || {}, P);
    if (P.up_photo && 'thumb' in data && (validThumb_(data.thumb) || (data.thumb === '' && P.rmDocs))) res.thumb = data.thumb;
    res.updatedAt = Date.now(); res.by = who;
    return res;
  }
  throw new Error('Not allowed');
}
function validThumb_(t) { return typeof t === 'string' && t.length < 40000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(t); }
function mergeDocs_(oldD, newD, P) {
  const out = {};
  KINDS.forEach(k => {
    const o = (oldD[k] || []).filter(d => d && d.id), n = (newD[k] || []).filter(d => d && d.id);
    const oIds = o.map(d => d.id);
    const added = P['up_' + k] ? n.filter(d => oIds.indexOf(d.id) < 0 && inFolder_(d.id)).map(cleanDoc_) : [];
    const canRemove = P.rmDocs && (P.viewDocs || k === 'photo');
    const keep = canRemove ? o.filter(d => n.some(x => x.id === d.id)) : o;
    let list;
    if (k === 'photo') list = added.length && (canRemove || !o.length) ? added.slice(-1) : keep;
    else list = keep.concat(added);
    if (list.length) out[k] = list;
  });
  return out;
}
function cleanDoc_(d) { return { id: String(d.id), type: String(d.type || ''), name: String(d.name || '').slice(0, 60), at: Number(d.at) || Date.now() }; }

// ============================================================================
// Documents in Google Drive (private folder)
// ============================================================================
function folder_() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (x) {} }
  const f = DriveApp.createFolder(DOCS_FOLDER);
  p.setProperty('FOLDER_ID', f.getId());
  return f;
}
function inFolder_(id) {
  try { const ps = DriveApp.getFileById(id).getParents(); const fid = folder_().getId(); while (ps.hasNext()) if (ps.next().getId() === fid) return true; } catch (x) {}
  return false;
}
function upload_(role, req) {
  const kind = String(req.kind || '');
  if (KINDS.indexOf(kind) < 0) throw new Error('Unknown document type');
  if (role !== 'admin' && !perms_(readAll_().docs)['up_' + kind]) throw new Error('Uploading this document is turned off for you');
  const type = String(req.type || 'application/octet-stream');
  if (!/^(image\/(jpeg|png|webp|heic|heif|gif)|application\/pdf)$/.test(type)) throw new Error('Only photos and PDFs can be uploaded');
  const bytes = Utilities.base64Decode(String(req.data || ''));
  if (bytes.length > 15 * 1024 * 1024) throw new Error('File is larger than 15 MB');
  const name = (String(req.name || kind).replace(/[^\w .()-]/g, '').slice(0, 60) || kind);
  const file = folder_().createFile(Utilities.newBlob(bytes, type, Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd') + ' ' + kind + ' ' + name));
  return { ok: true, id: file.getId(), contentType: type };
}
function file_(role, id) {
  const docs = readAll_().docs, P = perms_(docs);
  let kind = null;
  Object.keys(docs).forEach(k => {
    if (k.indexOf('employees/') !== 0 || kind) return;
    const dd = docs[k].docs || {};
    KINDS.forEach(t => { if ((dd[t] || []).some(x => x.id === id)) kind = t; });
  });
  if (!kind) throw new Error('Document not found');
  if (role !== 'admin' && kind !== 'photo' && !P.viewDocs) throw new Error('Viewing documents is turned off for you');
  const blob = DriveApp.getFileById(id).getBlob();
  return { ok: true, type: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) };
}

// ============================================================================
// Admin tools
// ============================================================================
function restore_(docs) {
  if (!docs || typeof docs !== 'object') throw new Error('Not a Salary Book backup');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = sheet_(), n = sh.getLastRow();
    if (n > 1) sh.getRange(2, 1, n - 1, 4).clearContent();
    const stamp = new Date();
    const rows = Object.keys(docs).filter(p => PATH_RE.test(p)).map(p => [p, JSON.stringify(docs[p]), stamp, 'restore']);
    if (rows.length) sh.getRange(2, 1, rows.length, 4).setValues(rows);
    const ver = bump_();
    return { ok: true, ver, role: 'admin', docs: readAll_().docs };
  } finally { lock.releaseLock(); }
}
function setPin_(which, newPin) {
  if (which !== 'ADMIN' && which !== 'MANAGER') throw new Error('Unknown PIN');
  if (!/^\d{4,12}$/.test(newPin)) throw new Error('Use 4 to 12 digits');
  const other = pin_(which === 'ADMIN' ? 'MANAGER' : 'ADMIN');
  if (newPin === other) throw new Error('Admin and manager PINs must be different');
  const st = staff_().find(x => hash_(newPin, x.salt) === x.hash); if (st) throw new Error('That PIN is already ' + st.name + '’s PIN. Choose another.');
  PropertiesService.getScriptProperties().setProperty(which + '_PIN', newPin);
  return { ok: true };
}

// ============================================================================
// Forgotten admin PIN – emailed one-time code
// ============================================================================
function owner_() { return Session.getEffectiveUser().getEmail(); }
function mask_(e) { const p = String(e || '').split('@'); return p.length < 2 ? '' : p[0].slice(0, 2) + '•••@' + p[1]; }
function forgot_() {
  const cache = CacheService.getScriptCache(), to = owner_();
  if (!to) throw new Error('Could not find the owner email');
  if (cache.get('resetSent')) return { ok: true, sent: true, again: true, to: mask_(to) };
  const code = String(100000 + Math.floor(Math.random() * 900000));
  cache.put('resetCode', code, 900); cache.put('resetTries', '0', 900); cache.put('resetSent', '1', 90);
  MailApp.sendEmail({
    to: to,
    subject: 'Salary Book – admin PIN reset code ' + code,
    body: 'Your code to set a new Salary Book admin PIN is: ' + code + '\n\n' +
          'Enter it in the app within 15 minutes.\n' +
          'If you did not ask for this, ignore this email – your PIN has not changed.\n\n' +
          'https://lalithanaturals.github.io/employee/'
  });
  return { ok: true, sent: true, to: mask_(to) };
}
function resetAdmin_(req) {
  const cache = CacheService.getScriptCache(), code = cache.get('resetCode');
  if (!code) return { ok: false, error: 'The code has expired. Ask for a new one.' };
  const tries = Number(cache.get('resetTries') || 0) + 1;
  cache.put('resetTries', String(tries), 900);
  if (tries > 5) { cache.remove('resetCode'); return { ok: false, error: 'Too many wrong codes. Ask for a new one.' }; }
  if (String(req.code || '').trim() !== code) return { ok: false, error: 'That code is not right.' };
  const pin = String(req.newPin || '');
  if (!/^\d{4,12}$/.test(pin)) return { ok: false, error: 'Use 4 to 12 digits for the new PIN' };
  if (pin === pin_('MANAGER')) return { ok: false, error: 'Admin and manager PINs must be different' };
  const st = staff_().find(x => hash_(pin, x.salt) === x.hash); if (st) return { ok: false, error: 'That PIN is already ' + st.name + '’s PIN. Choose another.' };
  PropertiesService.getScriptProperties().setProperty('ADMIN_PIN', pin);
  cache.remove('resetCode'); cache.remove('fails');
  return { ok: true };
}

// Run this once from the editor (select "authorize" > Run) to give the script
// permission to email reset codes. It sends nothing.
function authorize() { return [owner_(), MailApp.getRemainingDailyQuota()]; }

// ============================================================================
// Managers – each signs in with their own name and PIN (stored hashed in Script Properties)
// ============================================================================
function staff_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('STAFF') || '[]'); } catch (e) { return []; } }
function saveStaff_(list) { PropertiesService.getScriptProperties().setProperty('STAFF', JSON.stringify(list)); }
function hash_(pin, salt) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin, Utilities.Charset.UTF_8)); }
function staffPublic_() { const l = staff_(); return { ok: true, staff: l.map(s => ({ id: s.id, name: s.name })), legacy: !l.length }; }
function staffAll_() { return { ok: true, staff: staff_().map(s => ({ id: s.id, name: s.name, added: s.added || 0, lastIn: s.lastIn || 0 })) }; }
function pinUsed_(pin, exceptId) { if (pin === pin_('ADMIN')) return 'the admin PIN'; const s = staff_().find(x => x.id !== exceptId && hash_(pin, x.salt) === x.hash); return s ? s.name + '’s PIN' : ''; }
function staffAdd_(req) {
  const name = String(req.name || '').trim().replace(/\s+/g, ' ').slice(0, 30), pin = String(req.newPin || '');
  if (!name) throw new Error('Enter the manager’s name');
  if (/^(admin|manager|owner)$/i.test(name)) throw new Error('Use the person’s real name');
  if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN must be 4 to 8 digits');
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const l = staff_();
    if (l.some(s => s.name.toLowerCase() === name.toLowerCase())) throw new Error(name + ' is already added');
    const used = pinUsed_(pin, ''); if (used) throw new Error('That PIN is already ' + used + '. Choose another.');
    const salt = Utilities.getUuid().slice(0, 8);
    l.push({ id: 's' + Date.now().toString(36), name: name, salt: salt, hash: hash_(pin, salt), gen: 1, added: Date.now() });
    saveStaff_(l);
  } finally { lock.releaseLock(); }
  return staffAll_();
}
function staffPin_(req) {
  const pin = String(req.newPin || ''), id = String(req.id || '');
  if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN must be 4 to 8 digits');
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const l = staff_(), s = l.find(x => x.id === id); if (!s) throw new Error('Manager not found');
    const used = pinUsed_(pin, id); if (used) throw new Error('That PIN is already ' + used + '. Choose another.');
    s.salt = Utilities.getUuid().slice(0, 8); s.hash = hash_(pin, s.salt); s.gen = (s.gen || 1) + 1;   // signs them out everywhere
    saveStaff_(l);
  } finally { lock.releaseLock(); }
  return staffAll_();
}
function staffRemove_(req) {
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try { saveStaff_(staff_().filter(s => s.id !== String(req.id || ''))); } finally { lock.releaseLock(); }
  return staffAll_();
}
function tokUser_(tok) {
  const v = CacheService.getScriptCache().get('tok_' + tok); if (!v) return null;
  const o = JSON.parse(v), s = staff_().find(x => x.id === o.sid);
  if (!s || (s.gen || 1) !== o.gen) return null;
  return { role: 'manager', who: s.name, sid: s.id };
}
function login_(req) {
  const cache = CacheService.getScriptCache(), sid = String(req.sid || ''), list = staff_(), s = list.find(x => x.id === sid);
  if (!s) return { ok: false, code: 'badpin', error: 'Pick your name again.' };
  const fk = 'sfail_' + sid, f = Number(cache.get(fk) || 0);
  if (f >= 5) return { ok: false, code: 'locked', error: 'Too many wrong tries. Wait 5 minutes, or ask the admin for a new PIN.' };
  if (hash_(String(req.pin || ''), s.salt) !== s.hash) {
    cache.put(fk, String(f + 1), 300); Utilities.sleep(500);
    return { ok: false, code: 'badpin', error: f + 1 >= 5 ? 'Too many wrong tries. Locked for 5 minutes.' : 'Wrong PIN (' + (4 - f) + ' tries left)' };
  }
  cache.remove(fk);
  const cfg = readAll_().docs['p/config'] || {};
  if (cfg.managerOtp) {
    const code = cache.get('otp_' + sid);
    if (!req.otp) {
      if (!cache.get('otps_' + sid)) {
        const c = String(100000 + Math.floor(Math.random() * 900000));
        cache.put('otp_' + sid, c, 600); cache.put('otpt_' + sid, '0', 600); cache.put('otps_' + sid, '1', 60);
        MailApp.sendEmail({ to: owner_(), subject: 'Salary Book – sign-in code for ' + s.name + ': ' + c,
          body: s.name + ' is signing in to the Salary Book.\n\nTheir code is: ' + c + '\n\nGive it to them only if you know about this. It works for 10 minutes.\n\nhttps://lalithanaturals.github.io/employee/' });
      }
      return { ok: false, code: 'otp', to: mask_(owner_()), name: s.name };
    }
    const t = Number(cache.get('otpt_' + sid) || 0) + 1; cache.put('otpt_' + sid, String(t), 600);
    if (!code || t > 5) return { ok: false, code: 'otp', error: 'The code has expired. Tap “Send a new code”.' };
    if (String(req.otp).trim() !== code) return { ok: false, code: 'otp', error: 'That code is not right.' };
    cache.remove('otp_' + sid);
  }
  const tok = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  cache.put('tok_' + tok, JSON.stringify({ sid: sid, gen: s.gen || 1 }), 21600);
  s.lastIn = Date.now(); saveStaff_(list);
  return Object.assign(pull_('manager', 0), { tok: tok, who: s.name });
}
