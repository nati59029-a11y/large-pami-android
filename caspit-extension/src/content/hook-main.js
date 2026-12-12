// תוסף כספית – רץ בתוך הדף של כספית (MAIN world, מיד בטעינה). בלי הרשאת downloads:
// כשהתוסף "דורך" (arm עם nonce), קובץ שכספית מורידה (blob / קישור הורדה / תשובת fetch או XHR עם קובץ) נתפס,
// לא נשמר בתיקיית ההורדות, ונשלח ל-bridge.js עם ה-nonce. כשלא דרוך – הדף עובד רגיל לגמרי.
// מצב היכרות (discover): רושם מבנה של בקשות רשת בלבד – שיטה, נתיב עם מצייני מקום, סטטוס, סוג תוכן, גודל, מפתחות JSON (בלי ערכים),
// ושמות כותרות הבקשה (בלי ערכים); 0.1.33 – ערכי מבצע קיים (promoGet: GET בלבד, רק במצב היכרות; vals: גיבוי מטופס העריכה); 0.1.30 – מבנה (בלי ערכים) של מבצע קיים בטופס העריכה (grabSchema). כותרת הרשאה של הדף נשמרת רק בזיכרון של הדף, לקריאה לנקודות קצה של כספית מתוך הדף (call) – לא יוצאת החוצה.
(() => {
  'use strict';
  if (window.__cxHook) return;
  const MAX_FILE = 30 * 1024 * 1024, LOG_MAX = 300;
  let armed = null, disc = false, sent = 0;
  const log = [], blobs = new Map(), auth = new Map(), gh = new Map();
  const FILE_CT = /spreadsheet|excel|ms-excel|csv|octet-stream|vnd\.openxmlformats/i;
  const AUTH_H = /^(authorization|x-[\w-]*token[\w-]*|x-csrf-token|x-xsrf-token)$/i;
  // 0.1.33 (תיקון בודק 5): הכותרות של promoGet – רשימה סגורה, רק מבקשות GET של הדף עצמו לאותו מקור: Authorization, Accept, X-Requested-With, X-CSRF / XSRF-Token,
  // וכותרות x-* אחרות שהדף שלח ב-GET. אף פעם כותרת שמשנה שיטה (X-HTTP-Method-Override, X-Method-Override…). הערכים – רק בזיכרון של הדף, לא בדוח
  const GH = /^(authorization|accept|x-requested-with|x-csrf-token|x-xsrf-token|x-[\w-]{1,40})$/i, GH_BAD = /method|override|tunnel/i;
  const ghOk = (k) => GH.test(k) && !GH_BAD.test(k);
  const PV_MAX = 600 * 1024;
  const origin = location.origin;
  // הפניות "נקיות" שנלקחות מיד בטעינה (document_start, לפני כל סקריפט של הדף): סקריפט של הדף שיחליף אחר כך את
  // window.postMessage / btoa / Blob.arrayBuffer / addEventListener לא יראה את ה-nonce ולא יחליף את הקובץ
  const RA = Reflect.apply;
  const post = window.postMessage.bind(window), b64enc = window.btoa.bind(window), fromCC = String.fromCharCode;
  const blobBuf = Blob.prototype.arrayBuffer, addEv = EventTarget.prototype.addEventListener;
  const isBlob = (x) => x instanceof Blob;

  const tmplPath = (u) => {
    try {
      const x = new URL(u, location.href);
      const p = x.pathname.split('/').map((s) => (/^\d+$/.test(s) ? '{n}' : /^\d{4}-\d{2}-\d{2}/.test(s) ? '{date}' : /^[0-9a-f-]{16,}$/i.test(s) ? '{id}' : s.length > 40 || /[^\x20-\x7e]|%[89a-f]/i.test(s) ? '{s}' : s)).join('/');
      const q = [...x.searchParams.keys()].slice(0, 30).map((k) => {
        const v = x.searchParams.get(k) || '';
        const t = v === '' ? 'empty' : /^\d+$/.test(v) ? 'n' : /^\d{4}-\d{2}-\d{2}|^\d{1,2}[/.]\d{1,2}[/.]\d{2,4}/.test(v) ? 'date' : /^(true|false)$/i.test(v) ? 'bool' : 's';
        return k.slice(0, 40) + '={' + t + '}';
      });
      return { o: x.origin === origin ? 'same' : 'other', p, q };
    } catch (e) { return { o: '?', p: '?', q: [] }; }
  };
  const shape = (v, d) => {
    if (d > 5) return '…';
    if (Array.isArray(v)) return v.length ? [shape(v[0], d + 1)] : [];
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v).slice(0, 40)) o[k.slice(0, 40)] = shape(v[k], d + 1); return o; }
    return v === null ? 'null' : typeof v;
  };
  // 0.1.30: מבנה של מבצע קיים (רק במצב היכרות, רק GET מאותו מקור, רק /bo/promotions/{id} ו-/bo/promotions/{id}/get_barcodes) – בלי שום ערך:
  // שמות מפתחות (עד עומק 6, עד 400 מפתחות), סוג (str/num/bool/null/arr/obj), אורך מערך, ובמערך של אובייקטים – איחוד המפתחות של עד 5 האיברים הראשונים.
  // מפתח שהוא בעצמו נתון (מספר / ארוך / לא לטיני) → {n}. הגוף עצמו לא נשמר – רק הצורה, בזיכרון של הדף, עד שה-service worker קורא אותה
  const SCH_RE = [['promo', /^\/bo\/promotions\/\d+$/], ['barcodes', /^\/bo\/promotions\/\d+\/get_barcodes$/]];
  let schemas = {};
  const schKey = (k) => (/^[A-Za-z_$][\w$.-]{0,39}$/.test(k) && !/\d{5}/.test(k) ? k : '{n}');
  const schTy = (v) => (v === null ? 'null' : Array.isArray(v) ? 'arr' : typeof v === 'object' ? 'obj' : typeof v === 'string' ? 'str' : typeof v === 'number' ? 'num' : typeof v === 'boolean' ? 'bool' : '?');
  function schema(root) {
    let nk = 0, cut = false;
    const one = (v, d) => {
      const t = schTy(v);
      if (t === 'arr') {
        const o = { t: 'arr', n: v.length };
        if (d >= 6) { if (v.length) o.of = '…'; return o; }
        const E = v.slice(0, 5);
        if (E.length && E.every((x) => schTy(x) === 'obj')) { const k = {}; for (const x of E) obj(x, d + 1, k); o.of = { t: 'obj', k }; }
        else if (E.length) { const U = [], seen = new Set(); for (const x of E) { const q = one(x, d + 1), j = JSON.stringify(q); if (!seen.has(j)) { seen.add(j); U.push(q); } } o.of = U.length === 1 ? U[0] : U.slice(0, 4); }
        return o;
      }
      if (t === 'obj') { if (d >= 6) return { t: 'obj', k: '…' }; const k = {}; obj(v, d + 1, k); return { t: 'obj', k }; }
      return t;
    };
    const obj = (v, d, k) => {
      for (const key of Object.keys(v)) {
        if (nk >= 400) { cut = true; return; }
        const kk = schKey(key);
        if (kk === '{n}') { k['{n}#'] = (k['{n}#'] || 0) + 1; if (k[kk] !== undefined) continue; }
        else if (k[kk] !== undefined) continue; // איחוד: מפתח שכבר נרשם (מאיבר קודם) – הצורה הראשונה
        nk++;
        k[kk] = one(v[key], d);
      }
    };
    const s = one(root, 0);
    return { s, keys: nk, cut: cut || undefined };
  }
  const grabSchema = (url, method, st, j) => {
    try {
      if (!disc || method !== 'GET') return;
      const x = new URL(url, location.href);
      if (x.origin !== origin) return;
      const m = SCH_RE.find(([, re]) => re.test(x.pathname));
      if (m) schemas[m[0]] = Object.assign({ st }, schema(j));
    } catch (e) { /* לא מפריעים לדף */ }
  };
  // 0.1.33: ערכי מבצע קיים בטופס העריכה (גיבוי ל-promoGet): רק כשה-service worker הדליק (valsOn), רק GET מאותו מקור, רק שני הנתיבים של SCH_RE.
  // הגוף (JSON, עד PV_MAX) נשמר בזיכרון של הדף עד שה-service worker קורא אותו (vals) – שם הוא עובר רשימה לבנה (sanitize.js promoVal). גם בלי content-type של JSON
  let valsOn = false, valCap = {};
  const valsPath = (url, method) => { try { if (!disc || !valsOn || method !== 'GET') return null; const x = new URL(url, location.href); if (x.origin !== origin) return null; const m = SCH_RE.find(([, re]) => re.test(x.pathname)); return m ? { k: m[0], id: (/\/promotions\/(\d+)/.exec(x.pathname) || [])[1] } : null; } catch (e) { return null; } };
  const grabVals = (url, method, st, getText, j) => {
    const w = valsPath(url, method);
    if (!w) return;
    try {
      if (j !== undefined) { valCap[w.k] = { id: w.id, st, j }; return; }
      Promise.resolve(getText()).then((t) => { if (typeof t !== 'string' || t.length > PV_MAX) { valCap[w.k] = { id: w.id, st, err: 'size' }; return; } try { valCap[w.k] = { id: w.id, st, j: JSON.parse(t) }; } catch (e) { valCap[w.k] = { id: w.id, st, err: 'not-json' }; } }).catch(() => {});
    } catch (e) { /* לא מפריעים לדף */ }
  };
  let pv = false; // 0.1.11: מהדף הפרטי הראשון בהיכרות – הבקשות מסומנות, וה-service worker מסתיר בהן מקטעי נתיב עם ספרות
  let nrec = 0; // 0.1.29 (תיקון בודק): מונה כל הרשומות – היומן מוגבל ל-LOG_MAX, ובלי המונה אי אפשר לדעת מה נוסף אחרי סימון
  const rec = (e) => { if (!disc) return; if (pv) e.pv = 1; nrec++; log.push(e); if (log.length > LOG_MAX) log.shift(); };
  const fileName = (cd, url) => {
    const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd || '');
    if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
    try { return decodeURIComponent(new URL(url, location.href).pathname.split('/').pop() || 'file'); } catch (e) { return 'file'; }
  };
  const b64 = (buf) => {
    const u = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += RA(fromCC, null, u.subarray(i, i + 0x8000));
    return b64enc(s);
  };
  async function send(blobOrBuf, name, mime, via) {
    const n = armed;
    if (!n) return false;
    const buf = isBlob(blobOrBuf) ? await RA(blobBuf, blobOrBuf, []) : blobOrBuf;
    if (!buf || buf.byteLength > MAX_FILE) return false;
    sent++;
    post({ __cx: 'hook', nonce: n, kind: 'file', name: String(name || 'file').slice(0, 120), mime: String(mime || '').slice(0, 100), size: buf.byteLength, via, b64: b64(buf) }, origin);
    return true;
  }

  // 1) blob URLs – זוכרים את ה-Blob כדי שנוכל לקרוא אותו כשהדף "מוריד" אותו
  const oCreate = URL.createObjectURL;
  URL.createObjectURL = function (o) {
    const u = oCreate.apply(this, arguments);
    if (o instanceof Blob) { blobs.set(u, o); if (blobs.size > 20) blobs.delete(blobs.keys().next().value); }
    return u;
  };
  async function grab(a) {
    const href = a.href || '';
    const name = a.getAttribute('download') || fileName('', href);
    if (href.startsWith('blob:')) { const b = blobs.get(href); if (b) return send(b, name, b.type, 'blob'); return false; }
    if (href.startsWith('data:')) { const r = await fetch(href); return send(await r.arrayBuffer(), name, r.headers.get('content-type'), 'data'); }
    if (new URL(href, location.href).origin === origin) { const r = await oFetch(href, { credentials: 'include' }); return send(await r.arrayBuffer(), fileName(r.headers.get('content-disposition'), href) || name, r.headers.get('content-type'), 'link'); }
    return false;
  }
  const isDl = (a) => a && a.tagName === 'A' && (a.hasAttribute('download') || /^blob:|^data:/.test(a.href || ''));
  // 2) קישור הורדה – גם a.click() וגם לחיצה שנשלחת כאירוע
  const oClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (armed && isDl(this)) { grab(this); return; }
    return oClick.apply(this, arguments);
  };
  RA(addEv, window, ['click', (e) => {
    if (!armed) return;
    const a = e.target && e.target.closest ? e.target.closest('a') : null;
    if (isDl(a)) { e.preventDefault(); e.stopImmediatePropagation(); grab(a); }
  }, true]);
  // 3) window.open של קובץ
  const oOpen = window.open;
  window.open = function (u) {
    if (armed && typeof u === 'string' && /^blob:/.test(u) && blobs.has(u)) { send(blobs.get(u), 'file', blobs.get(u).type, 'open'); return null; }
    return oOpen.apply(this, arguments);
  };
  // 4) fetch
  const oFetch = window.fetch;
  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : input && input.url;
    const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    const hn = [];
    try {
      const h = new Headers((init && init.headers) || (input && input.headers) || {});
      h.forEach((v, k) => { hn.push(k); const same = new URL(url, location.href).origin === origin; if (AUTH_H.test(k) && same) auth.set(k, v); if (method === 'GET' && ghOk(k) && same) gh.set(k, v); });
    } catch (e) { /* כותרות לא תקינות – הדף יקבל את אותה שגיאה */ }
    const t0 = Date.now();
    const res = await oFetch.apply(this, arguments);
    try { inspect(res.clone(), url, method, hn, t0, 'fetch'); } catch (e) { /* לא מפריעים לדף */ }
    return res;
  };
  async function inspect(res, url, method, hn, t0, via) {
    const ct = res.headers.get('content-type') || '', cd = res.headers.get('content-disposition') || '';
    const isFile = /attachment/i.test(cd) || FILE_CT.test(ct);
    let sz = +res.headers.get('content-length') || null, keys;
    if (armed && isFile && res.ok) { const buf = await res.arrayBuffer(); sz = buf.byteLength; await send(buf, fileName(cd, url), ct, via); }
    else if (disc && /json/i.test(ct)) { try { const j = await res.json(); keys = shape(j, 0); grabSchema(url, method, res.status, j); grabVals(url, method, res.status, null, j); } catch (e) { /* לא JSON */ } }
    else if (valsPath(url, method)) grabVals(url, method, res.status, () => res.text());
    rec(Object.assign({ m: method, st: res.status, ct: ct.split(';')[0].slice(0, 60), sz, ms: Date.now() - t0, file: isFile || undefined, rh: hn.slice(0, 20), keys, via }, tmplPath(url)));
  }
  // 5) XHR
  const X = XMLHttpRequest.prototype, oOpenX = X.open, oSend = X.send, oSet = X.setRequestHeader;
  X.open = function (m, u) { this.__cx = { m: String(m || 'GET').toUpperCase(), u: String(u), hn: [] }; return oOpenX.apply(this, arguments); };
  X.setRequestHeader = function (k, v) {
    if (this.__cx) { this.__cx.hn.push(String(k).toLowerCase()); try { const same = new URL(this.__cx.u, location.href).origin === origin, kl = String(k).toLowerCase(); if (AUTH_H.test(k) && same) auth.set(kl, v); if (this.__cx.m === 'GET' && ghOk(kl) && same) gh.set(kl, v); } catch (e) { /* */ } }
    return oSet.apply(this, arguments);
  };
  X.send = function () {
    const x = this, c = x.__cx, t0 = Date.now();
    if (c) RA(addEv, x, ['loadend', () => {
      try {
        const ct = x.getResponseHeader('content-type') || '', cd = x.getResponseHeader('content-disposition') || '';
        const isFile = /attachment/i.test(cd) || FILE_CT.test(ct);
        let keys, sz = null;
        if (armed && isFile && x.status >= 200 && x.status < 300) {
          const r = x.response;
          if (r instanceof Blob || r instanceof ArrayBuffer) { sz = r.byteLength || r.size; send(r, fileName(cd, c.u), ct, 'xhr'); }
          else if (typeof r === 'string') { const b = new TextEncoder().encode(r); sz = b.byteLength; send(b.buffer, fileName(cd, c.u), ct, 'xhr'); }
        } else if (disc && /json/i.test(ct)) {
          try { const j = x.responseType === 'json' ? x.response : JSON.parse(x.responseText); keys = shape(j, 0); grabSchema(c.u, c.m, x.status, j); grabVals(c.u, c.m, x.status, null, j); } catch (e) { /* */ }
        } else if (valsPath(c.u, c.m)) {
          if (x.responseType === 'json') grabVals(c.u, c.m, x.status, null, x.response == null ? undefined : x.response);
          else if (x.responseType === '' || x.responseType === 'text') grabVals(c.u, c.m, x.status, () => x.responseText);
        }
        rec(Object.assign({ m: c.m, st: x.status, ct: ct.split(';')[0].slice(0, 60), sz, ms: Date.now() - t0, file: isFile || undefined, rh: c.hn.slice(0, 20), keys, via: 'xhr' }, tmplPath(c.u)));
      } catch (e) { /* */ }
    }]);
    return oSend.apply(this, arguments);
  };
  // נקודת קצה של כספית מתוך הדף (selectors.json → endpoints). רק אותו מקור, רק GET/POST, עם כותרת ההרשאה שהדף עצמו שלח
  async function call(ep, vars) {
    const fill = (s) => String(s || '').replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? encodeURIComponent(vars[k]) : m));
    const u = new URL(fill(ep.pathTemplate), location.href);
    if (u.origin !== origin) return { st: 0, err: 'origin' };
    for (const [k, v] of Object.entries(ep.params || {})) u.searchParams.set(k, fill(v));
    const m = ep.method === 'POST' ? 'POST' : 'GET';
    const h = new Headers(); auth.forEach((v, k) => h.set(k, v));
    if (m === 'POST') h.set('Content-Type', 'application/json');
    const r = await oFetch(u.href, { method: m, credentials: 'include', headers: h, body: m === 'POST' ? JSON.stringify(JSON.parse(fill(JSON.stringify(ep.body || {})))) : undefined });
    const ct = r.headers.get('content-type') || '';
    if (!r.ok) return { st: r.status, ct };
    const buf = await r.arrayBuffer();
    if (buf.byteLength > MAX_FILE) return { st: r.status, err: 'size' };
    return { st: r.status, ct, name: fileName(r.headers.get('content-disposition'), u.href), b64: b64(buf) };
  }
  // 0.1.33: ערכי מבצע קיים – קריאת GET בלבד מתוך הדף, עם ההרשאה והכותרות שהדף עצמו שלח. רק במצב היכרות, רק אותו מקור, רק
  // /bo/promotions/{id} או /bo/promotions/{id}/get_barcodes עם מזהה מספרי. אין כאן POST / PUT / DELETE בכלל. הגוף חוזר רק ל-service worker (רשימה לבנה שם)
  async function promoGet(id, which) {
    if (!disc) return { st: 0, err: 'off' };
    if (!/^\d{1,10}$/.test(String(id)) || (which !== 'promo' && which !== 'barcodes')) return { st: 0, err: 'arg' };
    const u = new URL('/bo/promotions/' + String(id) + (which === 'barcodes' ? '/get_barcodes' : ''), location.href);
    if (u.origin !== origin) return { st: 0, err: 'origin' };
    const h = new Headers();
    gh.forEach((v, k) => { if (ghOk(k)) { try { h.set(k, v); } catch (e) { /* */ } } });
    if (!h.has('accept')) h.set('Accept', 'application/json, text/plain, */*');
    if (!h.has('x-requested-with')) h.set('X-Requested-With', 'XMLHttpRequest');
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 15e3);
    try {
      const r = await oFetch(u.href, { method: 'GET', credentials: 'include', headers: h, cache: 'no-store', redirect: 'error', signal: ac.signal });
      const ct = (r.headers.get('content-type') || '').split(';')[0].slice(0, 60);
      const t = await r.text();
      if (t.length > PV_MAX) return { st: r.status, ct, err: 'size', sz: t.length };
      if (!r.ok) return { st: r.status, ct, err: 'status', sz: t.length };
      try { return { st: r.status, ct, sz: t.length, j: JSON.parse(t) }; } catch (e) { return { st: r.status, ct, err: 'not-json', sz: t.length }; }
    } catch (e) { return { st: 0, err: e && e.name === 'AbortError' ? 'timeout' : 'net' }; } finally { clearTimeout(tm); }
  }
  // ---------- 0.1.36: האזנה למסוף האשראי (pp) – גם בדף הקופה, הקשבה בלבד ----------
  // כבוי לגמרי עד שה-service worker מדליק (בעל העסק לחץ "האזנה למסוף אשראי" בחלון התוסף). גם כשדלוק: לא לוחצים, לא שולחים, לא משנים ולא מעכבים
  // שום הודעה של הדף – רק מסתכלים על ההודעות שהדף מחליף עם התוסף של כספית (window.postMessage, chrome.runtime.sendMessage / connect, CustomEvent)
  // ורושמים אותן אחרי ניקוי (lib/pp.js – נטען לפני הקובץ הזה, באותו עולם). ההעברה ל-bridge.js באירוע של document בשם שכולל את ה-nonce
  // (לא window.postMessage – כדי שהדף והתוסף של כספית לא יקבלו הודעה זרה).
  const PPX = window.CxPP || null;
  const oDispatch = EventTarget.prototype.dispatchEvent, CE = window.CustomEvent;
  const PP_MAX = 300, PP_OTHER = 15, PP_BUF = 50;
  let ppN = null, ppInst = false, ppLive = false, ppCnt = 0, ppOther = 0, ppSkip = 0;
  const ppBuf = [];
  const ppEmit = (r) => {
    if (!r) return;
    if (!ppN) { if (ppBuf.length < PP_BUF) ppBuf.push(r); return; } // לפני ההדלקה (ppEarly) – בזיכרון של הדף בלבד, אחרי ניקוי
    try { RA(oDispatch, document, [new CE('cxpp-' + ppN, { detail: JSON.stringify(r) })]); } catch (e) { /* */ }
  };
  const ppPush = (via, data) => {
    if (!ppLive || !PPX) return;
    try {
      if (data && typeof data === 'object' && data.__cx) return; // ההודעות של התוסף שלנו
      if (!PPX.rel(data)) { ppSkip++; if (ppOther >= PP_OTHER) return; ppOther++; ppEmit({ at: Date.now(), via: via + '-x', keys: PPX.keysOnly(data, 0) }); return; }
      if (ppCnt >= PP_MAX) return;
      ppCnt++;
      ppEmit(PPX.rec(via, data));
    } catch (e) { /* לא מפריעים לדף */ }
  };
  function ppInstall() {
    if (ppInst || !PPX) return ppInst;
    ppInst = true;
    // הודעות חלון (גם מהתוסף של כספית בחזרה לדף) – מאזין פסיבי בלבד
    RA(addEv, window, ['message', (e) => { ppPush(e.source === window ? 'msg' : 'msg-f', e.data); }, true]);
    const rt = window.chrome && window.chrome.runtime;
    try {
      if (rt && typeof rt.sendMessage === 'function') {
        const oSM = rt.sendMessage;
        rt.sendMessage = function () {
          const a = Array.prototype.slice.call(arguments);
          ppPush('rt', typeof a[0] === 'string' ? a[1] : a[0]);
          const li = a.length - 1;
          if (li >= 0 && typeof a[li] === 'function') { const cb = a[li]; a[li] = function (r) { ppPush('rt-re', r); return cb.apply(this, arguments); }; }
          const ret = oSM.apply(this, a);
          if (ret && typeof ret.then === 'function') { try { ret.then((r) => ppPush('rt-re', r), () => {}); } catch (e) { /* */ } }
          return ret;
        };
      }
      if (rt && typeof rt.connect === 'function') {
        const oC = rt.connect;
        rt.connect = function () {
          const p = oC.apply(this, arguments);
          try {
            if (p && typeof p.postMessage === 'function') { const oPM = p.postMessage; p.postMessage = function (m) { ppPush('port', m); return oPM.apply(this, arguments); }; }
            if (p && p.onMessage && typeof p.onMessage.addListener === 'function') p.onMessage.addListener((m) => ppPush('port-re', m));
          } catch (e) { /* */ }
          return p;
        };
      }
    } catch (e) { /* chrome.runtime לא ניתן להחלפה – נשארות הודעות החלון והאירועים */ }
    try {
      EventTarget.prototype.dispatchEvent = function (ev) {
        try { if (ev instanceof CE && ev.detail != null && !/^cxpp-/.test(ev.type)) ppPush('ev-' + String(ev.type).replace(/[^\w-]/g, '').slice(0, 16), ev.detail); } catch (e) { /* */ }
        return RA(oDispatch, this, arguments);
      };
    } catch (e) { /* */ }
    ppEmit({ at: Date.now(), via: 'info', d: { rt: !!rt, sm: !!(rt && rt.sendMessage), cn: !!(rt && rt.connect), path: String(location.pathname || '').slice(0, 40), early: ppN ? 0 : 1 } });
    return true;
  }
  // ppEarly – מ-content/pp-early.js (נרשם רק בזמן שההאזנה דלוקה): התקנה כבר בטעינה, כדי לא לפספס חיבור שהדף פותח מיד. בלי nonce – רק לזיכרון
  function ppEarly() { if (!PPX) return false; ppLive = true; return ppInstall(); }
  // pp(nonce) – הדלקה בלשונית (ה-service worker, אחרי שהדף נטען); pp(null) – כיבוי (המאזינים נשארים אבל לא רושמים כלום)
  function pp(n) {
    if (typeof n !== 'string' || n.length < 16) { ppN = null; ppLive = false; ppBuf.length = 0; return false; }
    if (!PPX) return false;
    ppN = n; ppLive = true;
    ppInstall();
    while (ppBuf.length) ppEmit(ppBuf.shift());
    return true;
  }
  const ppStat = () => ({ on: !!ppN, live: ppLive, inst: ppInst, n: ppCnt, other: ppOther, skip: ppSkip });

  const api = Object.freeze({
    pp, ppEarly, ppStat, // 0.1.36
    arm(n) { armed = typeof n === 'string' && n.length >= 16 ? n : null; sent = 0; return !!armed; },
    disarm() { armed = null; },
    discover(on) { disc = !!on; if (!disc) { log.length = 0; pv = false; schemas = {}; valsOn = false; valCap = {}; } return disc; },
    schemas() { return JSON.parse(JSON.stringify(schemas)); }, // 0.1.30: צורה בלבד (בלי ערכים)
    schemaReset() { schemas = {}; },
    promoGet, // 0.1.33
    valsOn(on) { valsOn = !!on && disc; valCap = {}; return valsOn; },
    vals() { const o = valCap; valCap = {}; return o; },
    privMark(on) { pv = !!on; return pv; },
    netLog() { return log.slice(); },
    netN() { return nrec; },
    sent() { return sent; },
    call,
  });
  Object.defineProperty(window, '__cxHook', { value: api, writable: false, configurable: false, enumerable: false });
})();
