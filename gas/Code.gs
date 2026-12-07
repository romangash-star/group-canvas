/**
 * קנבס קבוצתי – שרת (Google Apps Script, צמוד לגיליון).
 * הגיליון הוא גם מסד הנתונים וגם הגיבוי: כל רעיון הוא שורה בלשונית "ideas".
 */
var HEAD = ['id', 'group', 'name', 'org', 'text', 'color', 'status', 'x', 'y', 'zone', 'created', 'updated'];
var IDEAS = 'ideas', ARCHIVE = 'archive', SUMMARY = 'סיכום', VOTES = 'votes', CONFIG = 'config';
var MAX_TEXT = 300;

function props_() { return PropertiesService.getScriptProperties(); }
function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

function sheet_(name) {
  var ss = ss_(), sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    var head = name === ARCHIVE ? ['session', 'archived'].concat(HEAD)
      : name === VOTES ? ['voter', 'group', 'ids', 'time']
      : name === CONFIG ? ['key', 'value'] : HEAD;
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.setRightToLeft(true);
  }
  return sh;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function ver_() { return props_().getProperty('VER') || '1'; }
function bump_() { var v = String(Number(ver_()) + 1); props_().setProperty('VER', v); return v; }

function rows_() {
  var sh = sheet_(IDEAS), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, HEAD.length).getValues().map(function (r) {
    var o = {};
    HEAD.forEach(function (h, i) { o[h] = r[i]; });
    o.group = Number(o.group);
    o.x = o.x === '' ? null : Number(o.x);
    o.y = o.y === '' ? null : Number(o.y);
    o.created = o.created instanceof Date ? o.created.getTime() : Number(o.created) || 0;
    o.updated = o.updated instanceof Date ? o.updated.getTime() : Number(o.updated) || 0;
    o.id = String(o.id);
    o.text = String(o.text);
    o.name = String(o.name);
    o.org = String(o.org);
    return o;
  });
}

function findRow_(id) {
  var sh = sheet_(IDEAS), n = sh.getLastRow() - 1;
  if (n < 1) return -1;
  var ids = sh.getRange(2, 1, n, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function setCells_(row, obj) {
  var sh = sheet_(IDEAS);
  Object.keys(obj).forEach(function (k) {
    var c = HEAD.indexOf(k);
    if (c >= 0) sh.getRange(row, c + 1).setValue(obj[k] === null ? '' : obj[k]);
  });
  sh.getRange(row, HEAD.indexOf('updated') + 1).setValue(Date.now());
}

/* הגדרות, לוגו ושלבים נשמרים בלשונית config (תא מכיל עד 50,000 תווים, יותר ממאפייני הסקריפט) */
var CFG_ = null; // קריאה אחת של הלשונית בכל הרצה
function cfgGet_(k) {
  if (!CFG_) {
    CFG_ = {};
    var sh = sheet_(CONFIG), n = sh.getLastRow() - 1;
    if (n > 0) sh.getRange(2, 1, n, 2).getValues().forEach(function (r) { if (r[0] !== '') CFG_[r[0]] = String(r[1]); });
  }
  return k in CFG_ ? CFG_[k] : null;
}
function cfgSet_(k, v) {
  if (CFG_) CFG_[k] = String(v);
  var sh = sheet_(CONFIG), n = sh.getLastRow() - 1;
  if (n > 0) {
    var keys = sh.getRange(2, 1, n, 1).getValues();
    for (var i = 0; i < keys.length; i++) if (keys[i][0] === k) { sh.getRange(i + 2, 2).setValue(v); return; }
  }
  sh.getRange(sh.getLastRow() + 1, 1, 1, 2).setValues([[k, v]]);
}
function settings_() {
  var s = cfgGet_('settings') || props_().getProperty('SETTINGS');
  return s ? JSON.parse(s) : null;
}
function stages_() { var s = cfgGet_('stages'); return s ? JSON.parse(s) : {}; }
function ngroups_(s) { return s && s.groups ? s.groups.length : 5; }

function votesRows_() {
  var sh = sheet_(VOTES), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, 4).getValues().filter(function (r) { return r[0] !== ''; }).map(function (r) {
    var ids = []; try { ids = JSON.parse(r[2]); } catch (e) { }
    return { voter: String(r[0]), group: Number(r[1]), ids: ids };
  });
}
function voteCounts_() {
  var c = {}, voters = {};
  votesRows_().forEach(function (v) {
    if (v.ids.length) voters[v.group] = (voters[v.group] || 0) + 1;
    v.ids.forEach(function (id) { c[id] = (c[id] || 0) + 1; });
  });
  return { counts: c, voters: voters };
}

function isAdmin_(key) {
  var k = props_().getProperty('ADMIN_KEY');
  return !!k && key === k;
}

function clean_(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
}

/* ---------- GET ---------- */
function doGet(e) {
  try {
    var p = e.parameter || {};
    if (p.action === 'state') {
      var v = ver_();
      if (p.v && p.v === v) return json_({ v: v, same: true });
      var g = Number(p.g || 0);
      var all = p.all === '1';
      var ideas = rows_().filter(function (o) {
        return (!g || o.group === g) && (all || o.status !== 'deleted');
      });
      var vc = voteCounts_(), mine = null;
      if (p.voter) {
        votesRows_().forEach(function (r) { if (r.voter === p.voter && r.group === g) mine = r.ids; });
      }
      return json_({ v: v, settings: settings_(), ideas: ideas, stages: stages_(), votes: vc.counts, voters: vc.voters, mine: mine,
        logoVer: cfgGet_('logoVer') || '', hasKey: !!props_().getProperty('ADMIN_KEY') });
    }
    if (p.action === 'logo') return json_({ data: cfgGet_('logo') || '' });
    return json_({ ok: true, name: 'group-canvas' });
  } catch (err) {
    return json_({ error: String(err) });
  }
}

/* ---------- POST ---------- */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var b = JSON.parse(e.postData.contents);
    lock.waitLock(15000);
    var out = handle_(b);
    return json_(out);
  } catch (err) {
    return json_({ error: String(err && err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) { }
  }
}

function handle_(b) {
  var a = b.action;

  if (a === 'add') {
    var text = clean_(b.text, MAX_TEXT);
    var g = Number(b.g);
    var s = settings_();
    var ng = ngroups_(s);
    if (!text) return { error: 'empty' };
    if (!(g >= 1 && g <= ng)) return { error: 'group' };
    if (s && s.locked) return { error: 'locked' };
    var id = Utilities.getUuid().slice(0, 8);
    var now = Date.now();
    sheet_(IDEAS).appendRow([id, g, clean_(b.name, 40), clean_(b.org, 60), text, clean_(b.color, 12) || 'y', 'inbox', '', '', 'inbox', now, now]);
    return { ok: true, id: id, v: bump_() };
  }

  if (a === 'addMany') { // כמה רעיונות של אותו משתתף בשליחה אחת
    var g2 = Number(b.g), s2 = settings_();
    var ng2 = s2 && s2.groups ? s2.groups.length : 5;
    if (!(g2 >= 1 && g2 <= ng2)) return { error: 'group' };
    if (s2 && s2.locked) return { error: 'locked' };
    var texts = (b.texts || []).map(function (t) { return clean_(t, MAX_TEXT); }).filter(Boolean).slice(0, 40);
    if (!texts.length) return { error: 'empty' };
    var nm = clean_(b.name, 40), og = clean_(b.org, 60), t0 = Date.now();
    var rowsN = texts.map(function (t, i) {
      return [Utilities.getUuid().slice(0, 8), g2, nm, og, t, 'y', 'inbox', '', '', 'inbox', t0 + i, t0 + i];
    });
    var shA = sheet_(IDEAS);
    shA.getRange(shA.getLastRow() + 1, 1, rowsN.length, HEAD.length).setValues(rowsN);
    return { ok: true, count: rowsN.length, v: bump_() };
  }

  if (a === 'vote') { // הצבעה: עד maxVotes פתקים שנמצאים על העיגולים
    var gv = Number(b.g), sv = settings_() || {};
    if (!(gv >= 1 && gv <= ngroups_(sv))) return { error: 'group' };
    if (sv.voteClosed) return { error: 'closed' };
    var voter = clean_(b.voter, 40);
    if (voter.length < 6) return { error: 'voter' };
    var max = Number(sv.maxVotes) || 5;
    var allowed = {};
    rows_().forEach(function (o) {
      if (o.group === gv && o.status === 'placed' && String(o.zone).charAt(0) === 'c') allowed[o.id] = 1;
    });
    var ids = [];
    (b.ids || []).forEach(function (id) { id = String(id); if (allowed[id] && ids.indexOf(id) < 0) ids.push(id); });
    if (ids.length > max) return { error: 'max' };
    var shv = sheet_(VOTES), nv = shv.getLastRow() - 1, row = -1;
    if (nv > 0) {
      var vs = shv.getRange(2, 1, nv, 2).getValues();
      for (var i = 0; i < vs.length; i++) if (String(vs[i][0]) === voter && Number(vs[i][1]) === gv) { row = i + 2; break; }
    }
    var vals = [[voter, gv, JSON.stringify(ids), Date.now()]];
    if (row > 0) shv.getRange(row, 1, 1, 4).setValues(vals);
    else shv.getRange(shv.getLastRow() + 1, 1, 1, 4).setValues(vals);
    return { ok: true, count: ids.length, v: bump_() };
  }

  if (a === 'setKey') {
    if (props_().getProperty('ADMIN_KEY')) return { error: 'exists' };
    var k = clean_(b.key, 80);
    if (k.length < 4) return { error: 'short' };
    props_().setProperty('ADMIN_KEY', k);
    return { ok: true, sheetUrl: ss_().getUrl() };
  }

  if (a === 'checkKey') {
    return isAdmin_(b.key) ? { ok: true, sheetUrl: ss_().getUrl() } : { error: 'key' };
  }

  // מכאן והלאה – רק מנהל
  if (!isAdmin_(b.key)) return { error: 'key' };

  if (a === 'move') {
    var r = findRow_(b.id);
    if (r < 0) return { error: 'notfound' };
    setCells_(r, {
      status: b.status === 'inbox' ? 'inbox' : 'placed',
      x: b.status === 'inbox' ? null : Math.round(Number(b.x)),
      y: b.status === 'inbox' ? null : Math.round(Number(b.y)),
      zone: clean_(b.zone, 20)
    });
    return { ok: true, v: bump_() };
  }

  if (a === 'edit') {
    var r2 = findRow_(b.id);
    if (r2 < 0) return { error: 'notfound' };
    var o = {};
    if (b.text != null) o.text = clean_(b.text, MAX_TEXT);
    if (b.name != null) o.name = clean_(b.name, 40);
    if (b.org != null) o.org = clean_(b.org, 60);
    if (b.color != null) o.color = clean_(b.color, 12);
    if (b.group != null) { o.group = Number(b.group); o.status = 'inbox'; o.x = null; o.y = null; o.zone = 'inbox'; }
    setCells_(r2, o);
    return { ok: true, v: bump_() };
  }

  if (a === 'delete' || a === 'restore') {
    var r3 = findRow_(b.id);
    if (r3 < 0) return { error: 'notfound' };
    setCells_(r3, a === 'delete' ? { status: 'deleted' } : { status: 'inbox', x: null, y: null, zone: 'inbox' });
    return { ok: true, v: bump_() };
  }

  if (a === 'purge') { // מחיקה סופית של פתקים שכבר נמחקו
    var sh = sheet_(IDEAS);
    var all = rows_();
    for (var i = all.length - 1; i >= 0; i--) if (all[i].status === 'deleted') sh.deleteRow(i + 2);
    return { ok: true, v: bump_() };
  }

  if (a === 'settings') {
    cfgSet_('settings', JSON.stringify(b.settings));
    return { ok: true, v: bump_() };
  }

  if (a === 'stage') { // סימון שלב של קבוצה, למנחים בשאר הקבוצות
    var st = stages_(), gs = Number(b.g);
    if (b.stage == null || b.stage === '') delete st[gs];
    else st[gs] = { i: Number(b.stage), t: Date.now() };
    cfgSet_('stages', JSON.stringify(st));
    return { ok: true, v: bump_() };
  }

  if (a === 'logo') { // לוגו מותאם (data URL קטן); ריק = חזרה ללוגואים הקבועים
    var data = String(b.data || '');
    if (data && (data.indexOf('data:image/') !== 0 || data.length > 48000)) return { error: 'logo' };
    cfgSet_('logo', data);
    cfgSet_('logoVer', data ? String(Date.now()) : '');
    return { ok: true, v: bump_() };
  }

  if (a === 'clearVotes') {
    var shc = sheet_(VOTES), gc = Number(b.g || 0), rowsC = votesRows_();
    if (shc.getLastRow() > 1) shc.getRange(2, 1, shc.getLastRow() - 1, 4).clearContent();
    var keep = rowsC.filter(function (r) { return gc && r.group !== gc; });
    if (keep.length) shc.getRange(2, 1, keep.length, 4).setValues(keep.map(function (r) { return [r.voter, r.group, JSON.stringify(r.ids), '']; }));
    return { ok: true, v: bump_() };
  }

  if (a === 'snapshot') {
    return { ok: true, url: snapshot_(b.label) };
  }

  if (a === 'summary') { // כתיבת לשונית סיכום בגיליון
    writeSummary_(b.rows || []);
    return { ok: true, sheetUrl: ss_().getUrl() };
  }

  if (a === 'reset') { // סגירת סבב: גיבוי, העברה לארכיון, לוח נקי
    var url = snapshot_('לפני איפוס ' + (b.label || ''));
    var data = rows_();
    if (data.length) {
      var arch = sheet_(ARCHIVE), stamp = new Date();
      var label = clean_(b.label, 60) || Utilities.formatDate(stamp, 'Asia/Jerusalem', 'dd.MM.yyyy HH:mm');
      arch.getRange(arch.getLastRow() + 1, 1, data.length, HEAD.length + 2).setValues(data.map(function (o) {
        return [label, stamp].concat(HEAD.map(function (h) { return o[h] == null ? '' : o[h]; }));
      }));
      var shi = sheet_(IDEAS);
      shi.getRange(2, 1, shi.getLastRow() - 1, HEAD.length).clearContent();
    }
    var shvr = sheet_(VOTES);
    if (shvr.getLastRow() > 1) shvr.getRange(2, 1, shvr.getLastRow() - 1, 4).clearContent();
    cfgSet_('stages', '{}');
    return { ok: true, backup: url, v: bump_() };
  }

  if (a === 'import') { // שחזור מקובץ גיבוי JSON
    var list = b.ideas || [];
    var shm = sheet_(IDEAS);
    if (shm.getLastRow() > 1) shm.getRange(2, 1, shm.getLastRow() - 1, HEAD.length).clearContent();
    if (list.length) {
      shm.getRange(2, 1, list.length, HEAD.length).setValues(list.map(function (o) {
        return HEAD.map(function (h) { return o[h] == null ? '' : o[h]; });
      }));
    }
    if (b.settings) cfgSet_('settings', JSON.stringify(b.settings));
    return { ok: true, v: bump_() };
  }

  return { error: 'action' };
}

function snapshot_(label) {
  var name = 'גיבוי קנבס ' + Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd HH-mm') + (label ? ' ' + clean_(label, 60) : '');
  var file = DriveApp.getFileById(ss_().getId()).makeCopy(name);
  return file.getUrl();
}

function writeSummary_(rows) {
  var ss = ss_(), sh = ss.getSheetByName(SUMMARY);
  if (sh) sh.clear(); else { sh = ss.insertSheet(SUMMARY); sh.setRightToLeft(true); }
  var head = ['קבוצה', 'אזור', 'רעיון', 'שם', 'מאיפה', 'קולות'];
  var data = [head].concat(rows.map(function (r) { return [r.group, r.zone, r.text, r.name, r.org, r.votes || 0]; }));
  sh.getRange(1, 1, data.length, head.length).setValues(data);
  sh.getRange(1, 1, 1, head.length).setFontWeight('bold');
  sh.setFrozenRows(1);
  sh.setColumnWidth(3, 520);
  sh.getRange(1, 3, data.length, 1).setWrap(true);
}

/** להרצה פעם אחת מהעורך – מאשר הרשאות ויוצר את הלשוניות. */
function setup() {
  sheet_(IDEAS);
  sheet_(ARCHIVE);
  sheet_(VOTES);
  sheet_(CONFIG);
  DriveApp.getRootFolder();
  Logger.log('מוכן: ' + ss_().getUrl());
}

/** גיבוי אוטומטי כל שעה (אופציונלי): להריץ פעם אחת מהעורך. */
function installHourlyBackup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'hourlyBackup') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('hourlyBackup').timeBased().everyHours(1).create();
}
function hourlyBackup() {
  var v = ver_(), last = props_().getProperty('BACKUP_VER');
  if (v === last) return; // אין שינוי מאז הגיבוי הקודם
  snapshot_('אוטומטי');
  props_().setProperty('BACKUP_VER', v);
}
