/* קנבס קבוצתי – קוד משותף: הגדרות ברירת מחדל, גאומטריה, אזורים, תקשורת עם השרת. */
(function () {
  var Q = new URLSearchParams(location.search);
  var API = (window.GC_CONFIG || {}).apiUrl || '';
  var LOCAL = !API || Q.has('local');

  var DEFAULT_Q = 'כיצד נוכל לייצר מסלולי כניסה חדשים להייטק עבור ג\'וניורים מהחברה הערבית, בעידן שבו ה-AI משנה ומצמצם את משרות ההתחלה המסורתיות?';

  var DEFAULTS = {
    title: 'קנבס מעגלי שותפות ורעיונאות',
    eventKicker: 'IF WE WERE STARTING TODAY',
    eventTitle: 'Arab Talent. Tech. What Comes Next?',
    hmwLabel: 'שאלת HMW (כיצד נוכל...)',
    session: '',
    locked: false,
    showNames: true,
    groups: [1, 2, 3, 4, 5].map(function (n) { return { name: 'קבוצה ' + n, question: DEFAULT_Q }; }),
    circles: [
      { label: 'מגזר ציבורי', sub: '' },
      { label: 'מעסיקים', sub: 'הייטק ומעסיקים נוספים' },
      { label: 'מגזר שלישי', sub: 'חברה אזרחית, פילנתרופיה' }
    ],
    boxes: ['יוזמות / פיתוח פתרונות', 'מחשבות נוספות']
  };

  function merge(s) {
    var o = JSON.parse(JSON.stringify(DEFAULTS));
    if (!s) return o;
    Object.keys(s).forEach(function (k) { o[k] = s[k]; });
    return o;
  }

  /* ---- גאומטריה של הלוח (יחידות וירטואליות 1600×900) ---- */
  var W = 1600, H = 900;
  var NOTE_W = 172;
  var GEO = {
    top: 100,
    inbox: { x: 20, y: 100, w: 262, h: 780 },
    venn: { x: 300, y: 100, w: 864, h: 780 },
    circles: [
      { cx: 732, cy: 332, r: 222 },  // מגזר ציבורי – למעלה
      { cx: 590, cy: 600, r: 222 },  // מעסיקים – שמאל
      { cx: 874, cy: 600, r: 222 }   // מגזר שלישי – ימין
    ],
    hmw: { x: 1182, y: 100, w: 398, h: 236 },
    boxes: [
      { x: 1182, y: 352, w: 398, h: 262 },
      { x: 1182, y: 630, w: 398, h: 250 }
    ]
  };

  function inRect(px, py, r) { return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h; }

  /** קוד אזור לפי נקודת מרכז הפתק */
  function zoneAt(px, py) {
    if (inRect(px, py, GEO.inbox)) return 'inbox';
    for (var b = 0; b < GEO.boxes.length; b++) if (inRect(px, py, GEO.boxes[b])) return 'box' + b;
    var hit = '';
    GEO.circles.forEach(function (c, i) {
      var dx = px - c.cx, dy = py - c.cy;
      if (dx * dx + dy * dy <= c.r * c.r) hit += i;
    });
    return hit ? 'c' + hit : 'free';
  }

  /** שם האזור לתצוגה, לפי ההגדרות הנוכחיות */
  function zoneName(code, S) {
    S = S || DEFAULTS;
    if (!code || code === 'inbox') return 'ממתין למיקום';
    if (code === 'free') return 'על הקנבס, מחוץ למעגלים';
    if (code.charAt(0) === 'b') return S.boxes[Number(code.slice(3))] || code;
    var idx = code.slice(1).split('').map(Number);
    if (idx.length === 3) return 'מפגש שלושת המגזרים';
    var names = idx.map(function (i) { return S.circles[i].label; });
    return idx.length === 2 ? 'מפגש: ' + names.join(' + ') : names[0];
  }

  /** סדר קבוע של אזורים לסיכום */
  var ZONE_ORDER = ['c012', 'c01', 'c02', 'c12', 'c0', 'c1', 'c2', 'box0', 'box1', 'free', 'inbox'];

  /* צבע לכל משתתף: הראשון בקבוצה מקבל את הצבע הראשון, השני את השני וכן הלאה */
  var PALETTE = [
    { bg: '#fff1a8', edge: '#e2c437' },  // צהוב
    { bg: '#ffd3df', edge: '#e98aa6' },  // ורוד
    { bg: '#cfe6ff', edge: '#6fa7e3' },  // תכלת
    { bg: '#d3f1c6', edge: '#79c260' },  // ירוק
    { bg: '#ffdcb3', edge: '#ee9b47' },  // כתום
    { bg: '#e4d9ff', edge: '#9f86e3' },  // סגול
    { bg: '#c8efe9', edge: '#4fb8a8' },  // טורקיז
    { bg: '#ffcfc8', edge: '#e57b6c' },  // אלמוג
    { bg: '#e9f4b4', edge: '#a9c63a' },  // ליים
    { bg: '#f1dcc8', edge: '#bf8f63' },  // חום בהיר
    { bg: '#d9e1ee', edge: '#7c8ea8' },  // אפור-כחול
    { bg: '#fbd7f5', edge: '#d47cc5' }   // לילך
  ];
  var COLORS = { y: PALETTE[0] };
  function personKey(o) {
    var k = (String(o.name || '') + '|' + String(o.org || '')).trim().toLowerCase().replace(/\s+/g, ' ');
    return k === '|' ? 'id:' + o.id : k;
  }
  /** מפה: מזהה רעיון -> צבע, לפי סדר ההצטרפות של המשתתפים בכל קבוצה */
  function colorMap(list) {
    var order = {}, count = {}, out = {};
    list.slice().sort(function (a, b) { return a.created - b.created; }).forEach(function (o) {
      var g = o.group, k = g + '#' + personKey(o);
      if (order[k] == null) { count[g] = count[g] || 0; order[k] = count[g]++; }
      out[o.id] = PALETTE[order[k] % PALETTE.length];
    });
    return out;
  }

  /* ---- מצב הדגמה מקומי ---- */
  var LKEY = 'gc_local_db';
  function ldb() {
    try { return JSON.parse(localStorage.getItem(LKEY)) || { v: 1, settings: null, ideas: [], archive: [], key: '' }; }
    catch (e) { return { v: 1, settings: null, ideas: [], archive: [], key: '' }; }
  }
  function lsave(d) { d.v++; localStorage.setItem(LKEY, JSON.stringify(d)); return String(d.v); }

  function localGet(p) {
    var d = ldb();
    if (p.v && p.v === String(d.v)) return { v: String(d.v), same: true };
    var g = Number(p.g || 0);
    return {
      v: String(d.v), settings: d.settings, hasKey: !!d.key,
      ideas: d.ideas.filter(function (o) { return (!g || o.group === g) && (p.all === '1' || o.status !== 'deleted'); })
    };
  }
  function localPost(b) {
    var d = ldb(), now = Date.now();
    function find(id) { return d.ideas.filter(function (o) { return o.id === id; })[0]; }
    switch (b.action) {
      case 'add':
        if (!String(b.text || '').trim()) return { error: 'empty' };
        if (d.settings && d.settings.locked) return { error: 'locked' };
        var id = Math.random().toString(36).slice(2, 10);
        d.ideas.push({ id: id, group: Number(b.g), name: b.name || '', org: b.org || '', text: String(b.text).trim().slice(0, 300), color: b.color || 'y', status: 'inbox', x: null, y: null, zone: 'inbox', created: now, updated: now });
        return { ok: true, id: id, v: lsave(d) };
      case 'addMany':
        if (d.settings && d.settings.locked) return { error: 'locked' };
        var list = (b.texts || []).map(function (t) { return String(t).trim().slice(0, 300); }).filter(Boolean);
        if (!list.length) return { error: 'empty' };
        list.forEach(function (t, i) {
          d.ideas.push({ id: Math.random().toString(36).slice(2, 10), group: Number(b.g), name: b.name || '', org: b.org || '', text: t, color: 'y', status: 'inbox', x: null, y: null, zone: 'inbox', created: now + i, updated: now + i });
        });
        return { ok: true, count: list.length, v: lsave(d) };
      case 'setKey':
        if (d.key) return { error: 'exists' };
        d.key = b.key; lsave(d); return { ok: true, sheetUrl: '' };
      case 'checkKey':
        return (!d.key || d.key === b.key) ? { ok: true, sheetUrl: '' } : { error: 'key' };
    }
    if (d.key && d.key !== b.key) return { error: 'key' };
    var o = b.id ? find(b.id) : null;
    switch (b.action) {
      case 'move':
        if (!o) return { error: 'notfound' };
        o.status = b.status === 'inbox' ? 'inbox' : 'placed';
        o.x = o.status === 'inbox' ? null : Math.round(b.x);
        o.y = o.status === 'inbox' ? null : Math.round(b.y);
        o.zone = b.zone; o.updated = now; break;
      case 'edit':
        if (!o) return { error: 'notfound' };
        ['text', 'name', 'org', 'color'].forEach(function (k) { if (b[k] != null) o[k] = b[k]; });
        if (b.group != null) { o.group = Number(b.group); o.status = 'inbox'; o.x = o.y = null; o.zone = 'inbox'; }
        o.updated = now; break;
      case 'delete': if (o) o.status = 'deleted'; break;
      case 'restore': if (o) { o.status = 'inbox'; o.x = o.y = null; o.zone = 'inbox'; } break;
      case 'purge': d.ideas = d.ideas.filter(function (x) { return x.status !== 'deleted'; }); break;
      case 'settings': d.settings = b.settings; break;
      case 'snapshot': return { ok: true, url: '' };
      case 'summary': return { ok: true, sheetUrl: '' };
      case 'reset':
        var label = b.label || new Date().toLocaleString('he-IL');
        d.ideas.forEach(function (x) { x.session = label; d.archive.push(x); });
        d.ideas = []; break;
      case 'import':
        d.ideas = b.ideas || [];
        if (b.settings) d.settings = b.settings; break;
      default: return { error: 'action' };
    }
    return { ok: true, v: lsave(d) };
  }

  /* ---- תקשורת ---- */
  function get(params) {
    if (LOCAL) return Promise.resolve(localGet(params));
    var u = API + '?' + new URLSearchParams(Object.assign({ action: 'state', t: Date.now() }, params)).toString();
    return fetch(u).then(function (r) { return r.json(); });
  }
  function post(body) {
    if (LOCAL) return Promise.resolve(localPost(body));
    return fetch(API, { method: 'POST', body: JSON.stringify(body) }).then(function (r) { return r.json(); });
  }

  /* ---- מפתח מנהל ---- */
  function getKey() { return localStorage.getItem('gc_key') || ''; }
  function setKey(k) { localStorage.setItem('gc_key', k); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function baseUrl() { return location.href.replace(/[^/]*([?#].*)?$/, ''); }
  function joinUrl(g) { return baseUrl() + 'join.html?g=' + g + (LOCAL && Q.has('local') ? '&local' : ''); }

  /** QR כ-SVG (ספריית qrcode-generator) */
  function qrSvg(text, cell) {
    if (!window.qrcode) return '';
    var q = window.qrcode(0, 'M');
    q.addData(text); q.make();
    return q.createSvgTag({ cellSize: cell || 4, margin: 2, scalable: true });
  }

  window.GC = {
    LOCAL: LOCAL, API: API, Q: Q, DEFAULTS: DEFAULTS, merge: merge,
    W: W, H: H, NOTE_W: NOTE_W, GEO: GEO, zoneAt: zoneAt, zoneName: zoneName, ZONE_ORDER: ZONE_ORDER,
    COLORS: COLORS, PALETTE: PALETTE, colorMap: colorMap, get: get, post: post, getKey: getKey, setKey: setKey, esc: esc,
    baseUrl: baseUrl, joinUrl: joinUrl, qrSvg: qrSvg
  };
})();
