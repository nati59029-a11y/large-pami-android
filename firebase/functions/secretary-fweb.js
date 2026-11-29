'use strict';
// המזכירה ממלאת טפסים – טופס באתר (W1 + W2, 29.11.2026). נקרא מתוך secretary-form.js / secretary-th.js (אחרי gate של secMail, מנהל בלי הגבלת סניפים).
// החלטת המשתמש: המזכירה ממלאת ושולחת בעצמה – רק אחרי "כן", אישור הדומיין, צילום של הטופס הממולא ואישור המנהל ("לבצע").
//   urlsOf / pickUrl – הקישור נבחר בקוד מתוך גוף המייל (לא המודל), רק https ציבורי (lib/sec-web-guard.js).
//   prep   – בזמן התכנון: sec_form במצב 'dom' – המנהל מאשר את האתר (ואפשר "לשמור לפעם הבאה" ב-sec_fcard/main.doms). בלי דפדפן בשלב הזה.
//   go     – fOpt { web:'go', ver, save }: מכסה יומית (10), "עצור הכל", טעינה (scan) בדפדפן שבקבוצה הנפרדת (secFormWeb, codebase forms),
//            מיפוי בלבד במודל (רשימת שדות, בלי ערכים ובלי טקסט העמוד), מיזוג מקורות (lib/sec-form.js resolve), צילום של הטופס הממולא (shot) – בלי שליחה.
//            עצירה (סיסמה / captcha / תשלום / קובץ / כמה טפסים / שלבים / אתר אחר) → מצב 'no' עם התשובות המוכנות להעתקה. הדפדפן לא זמין → W1: קריאת ה-HTML
//            בלי דפדפן (Google Forms – גם קישור "ממולא מראש"), תשובות בלבד, בלי שליחה.
//   render – מילוי מחדש אחרי תשובות / מתג בנק (fSet / fOpt): צילום חדש, אותה טביעת מבנה.
//   send   – הצעד web ב-thGo: רק הגרסה שאושרה (sha של הצילום + sha של הערכים), "עצור הכל", sid קבוע (לחיצה כפולה = שליחה אחת), ready → sending → sent.
//            הדפדפן טוען מחדש, בודק שהטביעה זהה, ממלא ולוחץ שליחה של אותו טופס בלבד, ומצלם את עמוד התוצאה → התראה למנהל. אין מייל ללקוח.
//            ספק אם נשלח (נפל באמצע) → לא שולחים שוב לבד ("ייתכן שנשלח – לבדוק").
// תוכן האתר והמייל הוא מידע בלבד. חתימה – לא בטופס אתר. פרטי בנק – רק עם המתג לטופס הזה.
const dns = require('node:dns');
const W = require('./lib/sec-web-guard');
const FS = require('./lib/sec-form-safe');
const FC = require('./lib/sec-fcard');
const C = require('./secretary')._core;
const WA = require('./secretary-wa')._core;
const SG = () => require('./secretary-google')._core;
const FM = () => require('./secretary-form');
const { bad, pre } = C;

const DAY_MAX = 10; // טפסי אתר ביום לעסק (הנחה בתוכנית, שאלה 7)
const SCAN_MS = 40000, SHOT_MS = 40000, SUBMIT_MS = 75000, HTML_MAX = 1024 * 1024, ASK_N = 10, GO_MS = 100000, MIN_MS = 15000; // GO_MS – מועד אחרון כולל לבקשה אחת של secMail (120 שניות)
const FORM_HOST = /^(docs\.google\.com|forms\.gle|forms\.office\.com|forms\.microsoft\.com|tally\.so|([a-z0-9-]+\.)?(typeform|jotform|wufoo|surveymonkey|formstack|cognitoforms)\.com)$/;
const FORM_WORD = /(טופס|טפסים|שאלון|הרשמה|למלא|מילוי|form|survey|register|apply)/i;
// בדיקות בלבד: browser(op, body) במקום הקריאה ל-secFormWeb; fetch – במקום fetch של W1; lookup – במקום DNS
const _t = { browser: null, fetch: null, lookup: null };

// ---------- הקישור מהמייל (בקוד) ----------
function urlsOf(text) {
  const out = [];
  for (const u of String(text || '').slice(0, 50000).match(/https:\/\/[^\s<>"'()[\]{}]{3,1900}/gi) || []) {
    const c = W.urlCheck(u.replace(/[.,;:!?]+$/, ''));
    if (c.ok && !out.includes(c.url)) out.push(c.url);
    if (out.length >= 10) break;
  }
  return out;
}
// קישור טופס: אתר טפסים מוכר / Google Forms, או קישור שמופיע ליד מילה כמו "טופס" / "למלא". אחרת – הראשון (המנהל אמר "למלא" ומאשר את האתר)
function pickUrl(text) {
  const L = urlsOf(text);
  if (!L.length) return '';
  const hit = L.find((u) => { const h = new URL(u).hostname; return FORM_HOST.test(h) && (h !== 'docs.google.com' || /^\/forms\//.test(new URL(u).pathname)); });
  if (hit) return hit;
  const t = String(text || '');
  const near = L.find((u) => { const i = t.indexOf(u.replace(/\/$/, '')); return i >= 0 && FORM_WORD.test(t.slice(Math.max(0, i - 120), i)); });
  return near || L[0];
}

// ---------- עזר ----------
const fRef = (db, id) => db.doc('sec_form/' + id);
async function stopOn(db) { const s = await db.doc('sec_cfg/wa').get(); const st = s.exists ? s.get('stop') : null; return !!(st && typeof st === 'object' && st.on === true); }
async function dayTake(db, now) {
  const ref = db.doc('sec_cfg/fweb_day'), d = C.dayKey(now);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const n = s.exists && s.get('d') === d ? s.get('n') || 0 : 0;
    if (n >= DAY_MAX) return false;
    tx.set(ref, { d, n: n + 1 });
    return true;
  });
}
const whyTxt = (w) => W.WHY[w] || 'האתר לא נתמך';

// ---------- הקריאה לדפדפן (secFormWeb בקבוצה forms) ----------
// אימות: אסימון זהות מהמטא־דאטה של Google עם audience = כתובת הפונקציה. בצד השני: Cloud Run מתיר רק את FORMS_CALLER_SA (invoker), והקוד בודק שוב שזה החשבון הזה. בלי סוד משותף.
// לא פרוס / לא זמין (404, אין מטא־דאטה – למשל באמולטור) → { stop:'no-browser' } – לא נשלח כלום. תקלה אחרת → { err }
const AUD = () => process.env.SEC_FORMS_URL || 'https://europe-west1-' + (process.env.GCLOUD_PROJECT || '') + '.cloudfunctions.net/secFormWeb';
async function browser(op, body, ms) {
  if (_t.browser) return _t.browser(op, body, ms);
  const url = AUD();
  let tok;
  try {
    const r = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=' + encodeURIComponent(url) + '&format=full', { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(4000) });
    if (!r.ok) return { ok: false, stop: 'no-browser' };
    tok = (await r.text()).trim();
  } catch (e) { return { ok: false, stop: 'no-browser' }; }
  let r;
  try {
    r = await fetch(url, { method: 'POST', redirect: 'error', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ op, ms }, body)), signal: AbortSignal.timeout(ms + 8000) }); // ms – זמן הריצה בדפדפן; +8 שניות לעלייה ולתשובה
  } catch (e) {
    const sent = !(e && e.cause && /ENOTFOUND|ECONNREFUSED|EAI_AGAIN/.test(String(e.cause.code || ''))); // לא הגיע בכלל → בטוח שלא נשלח
    return { ok: false, err: sent ? 'net' : 'no-browser', stop: sent ? '' : 'no-browser', clicked: sent ? undefined : false };
  }
  if (r.status === 404) return { ok: false, stop: 'no-browser', clicked: false };
  if (r.status === 401 || r.status === 403 || r.status === 429) return { ok: false, err: 'auth', clicked: false };
  if (!r.ok) return { ok: false, err: 'http' + r.status };
  try { return await r.json(); } catch (e) { return { ok: false, err: 'json' }; }
}

// ---------- W1: בלי דפדפן (קריאת ה-HTML בלבד; תשובות + קישור ממולא ל-Google Forms) ----------
async function hostBad(h) {
  if (W.isIp(h)) return W.ipBad(h);
  try { const a = await (_t.lookup || ((x) => dns.promises.lookup(x, { all: true, verbatim: true })))(h); return !a.length || a.some((x) => W.ipBad(x.address)); } catch (e) { return true; }
}
async function getHtml(url, host) {
  let u = url;
  for (let i = 0; i < 4; i++) {
    const c = W.urlCheck(u);
    if (!c.ok) return { stop: c.why };
    if (!W.hostAllowed(c.host, [host])) return { stop: 'redir' };
    if (await hostBad(c.host)) return { stop: 'internal' };
    const r = await (_t.fetch || fetch)(c.url, { redirect: 'manual', headers: { 'accept': 'text/html', 'accept-language': 'he,en' }, signal: AbortSignal.timeout(15000) });
    if (r.status >= 300 && r.status < 400) { const l = r.headers.get('location'); if (!l) return { stop: 'load' }; u = new URL(l, c.url).href; continue; }
    if (!r.ok) return { stop: 'load' };
    const len = Number(r.headers.get('content-length') || 0);
    if (len > HTML_MAX) return { stop: 'big' };
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > HTML_MAX) return { stop: 'big' };
    return { html: buf.toString('utf8'), url: c.url, host: c.host };
  }
  return { stop: 'redir' };
}
const unent = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n) % 65536));
const attr = (tag, a) => { const m = new RegExp('\\s' + a + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag); return m ? unent(m[2] != null ? m[2] : m[3] != null ? m[3] : m[4]) : null; };
// Google Forms: הנתונים של הטופס (FB_PUBLIC_LOAD_DATA_) → שדות + מזהי entry (לקישור ממולא מראש בלבד)
function gForm(html, url) {
  const m = /FB_PUBLIC_LOAD_DATA_\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/.exec(html);
  if (!m) return null;
  let d;
  try { d = JSON.parse(m[1]); } catch (e) { return null; }
  const items = Array.isArray(d) && Array.isArray(d[1]) && Array.isArray(d[1][1]) ? d[1][1] : [];
  const fields = [], ent = {};
  for (const it of items.slice(0, W.FIELDS_MAX)) {
    if (!Array.isArray(it) || !Array.isArray(it[4]) || !Array.isArray(it[4][0])) continue;
    const ty = it[3], q = it[4][0];
    const t = ty === 0 || ty === 1 ? 'txt' : ty === 2 ? 'rad' : ty === 3 ? 'sel' : ty === 9 ? 'date' : '';
    if (!t || !Number.isInteger(q[0])) continue;
    const id = 'w' + (fields.length + 1);
    fields.push({ id, t, lab: String(it[1] || ''), name: 'entry.' + q[0], req: q[2] === 1, opts: Array.isArray(q[1]) ? q[1].map((o) => String((o && o[0]) || '')) : undefined });
    ent[id] = q[0];
  }
  const base = url.replace(/\/(viewform|formResponse)[^/]*$/, '') + '/viewform';
  return { fields: W.cleanFields(fields), ent, base };
}
function staticForm(html) {
  const cap = /g-recaptcha|h-captcha|cf-turnstile|data-sitekey|recaptcha\/api|hcaptcha\.com|challenges\.cloudflare\.com/i.test(html);
  const forms = html.match(/<form[\s>][\s\S]*?<\/form>/gi) || [];
  const f = forms[0] || '';
  const labs = {};
  for (const m of f.matchAll(/<label[^>]*\sfor\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/label>/gi)) labs[m[1]] = unent(m[2]);
  const fields = [];
  let pw = false, file = false, pay = false;
  const radios = {};
  for (const m of f.matchAll(/<(input|select|textarea)\b[^>]*>/gi)) {
    const tag = m[0], kind = m[1].toLowerCase(), ty = (attr(tag, 'type') || 'text').toLowerCase();
    if (ty === 'password') pw = true;
    if (ty === 'file') file = true;
    if (/^cc-/.test(attr(tag, 'autocomplete') || '')) pay = true;
    if (kind === 'input' && ['hidden', 'submit', 'button', 'reset', 'image', 'password', 'file'].includes(ty)) continue;
    const name = attr(tag, 'name') || '', idA = attr(tag, 'id') || '';
    const lab = (idA && labs[idA]) || attr(tag, 'aria-label') || attr(tag, 'placeholder') || name;
    const req = /\srequired(\s|>|=|\/)/i.test(tag);
    if (ty === 'radio') { if (radios[name]) { radios[name].opts.push(attr(tag, 'value') || ''); continue; } const o = { id: 'w' + (fields.length + 1), t: 'rad', name, lab: name, req, opts: [attr(tag, 'value') || ''] }; radios[name] = o; fields.push(o); continue; }
    if (kind === 'select') { const end = f.indexOf('</select>', m.index); const opts = [...f.slice(m.index, end > 0 ? end : m.index + 4000).matchAll(/<option[^>]*>([\s\S]*?)<\/option>/gi)].map((o) => unent(o[1]).trim()).filter(Boolean); fields.push({ id: 'w' + (fields.length + 1), t: 'sel', name, lab, req, opts }); continue; }
    fields.push({ id: 'w' + (fields.length + 1), t: ty === 'checkbox' ? 'chk' : ty === 'date' ? 'date' : 'txt', name, lab, req });
  }
  const stop = pw ? 'pw' : cap ? 'captcha' : pay ? 'pay' : !forms.length ? 'no-form' : file ? 'file' : forms.length > 1 ? 'multi' : '';
  return { fields: W.cleanFields(fields), stop };
}
async function staticScan(url, host) {
  let g;
  try { g = await getHtml(url, host); } catch (e) { return { stop: 'load', fields: [] }; }
  if (g.stop) return { stop: g.stop, fields: [] };
  if (g.host === 'docs.google.com' && /\/forms\//.test(new URL(g.url).pathname)) {
    const gf = gForm(g.html, g.url.split('?')[0]);
    if (gf && gf.fields.length) return { fields: gf.fields, ent: gf.ent, base: gf.base, stop: 'no-browser' };
  }
  const s = staticForm(g.html);
  return { fields: s.fields, stop: s.stop || 'no-browser' };
}
// קישור "ממולא מראש" של Google Forms (רק ערכים ודאיים; בלי בנק)
function prefill(base, ent, fields) {
  if (!base || !ent) return '';
  const q = ['usp=pp_url'];
  for (const f of fields) if (f.ok && f.val && ent[f.id] && f.sens !== 'bank') q.push('entry.' + ent[f.id] + '=' + encodeURIComponent(f.val));
  const u = base + '?' + q.join('&');
  return u.length <= 2000 ? u : '';
}

// ---------- prep (בזמן התכנון) ----------
async function prep(db, id, x, src0, o) {
  const now = o.now;
  const c = W.urlCheck(src0 && src0.u);
  if (!c.ok) return { why: 'w:' + c.why };
  const prev = (await fRef(db, id).get()).data() || null;
  if (prev && ['sending', 'sent'].includes(prev.st)) throw pre('form-sent', 'הטופס כבר נשלח');
  const fc = await FC.read(db);
  const same = prev && prev.kind === 'web' && prev.src && prev.src.u === c.url;
  const doc = { in: id, thv: o.thv, ver: prev ? prev.ver || 0 : 0, kind: 'web', mode: 'web', st: 'dom', src: { u: c.url, host: c.host, fn: c.host }, domOk: (fc.doms || []).includes(c.host),
    raw: [], map: {}, qa: same ? prev.qa || {} : {}, skip: same ? prev.skip || [] : [], fields: [], ask: [], askN: 0, over: [], sig: false, bank: false, out: null, appr: null, web: null,
    by: o.by || '', at: prev ? prev.at || now : now, upd: now };
  if (prev && prev.bkx === true) doc.bkx = true; // שלב 7: צילומים קודמים עם בנק עדיין שמורים – נשארים במעקב הניקוי
  if (prev && prev.fx) doc.fx = prev.fx;
  await fRef(db, id).set(doc);
  await db.collection('sec_log').doc().set(SG().glog(o.by || '', o.by ? 'mgr' : 'sec', 'formPrep', { tgt: id, note: 'web:dom' + (doc.domOk ? ':saved' : '') }));
  return { ok: true, st: 'dom', mode: 'web' };
}

// ---------- go: טעינה, מיפוי, צילום (fOpt { web:'go' }) ----------
async function addDom(db, who, host, now) {
  await db.runTransaction(async (tx) => {
    const cur = await tx.get(db.doc(FC.P_MAIN));
    const m = cur.exists ? cur.data() : {};
    const doms = Array.isArray(m.doms) ? m.doms.slice() : [];
    if (doms.includes(host)) return;
    doms.push(host);
    let v;
    try { v = FC.readMain({ f: m.f || {}, ext: Array.isArray(m.ext) ? m.ext : [], doms }); } catch (e) { throw bad(e.reason || 'bad-doms', e.message); }
    tx.set(db.doc(FC.P_MAIN), { f: v.f, ext: v.ext, doms: v.doms, by: who.uid, t: now, ver: (Number.isInteger(m.ver) ? m.ver : 0) + 1 });
    tx.set(db.collection('sec_log').doc(), SG().glog(who.uid, 'mgr', 'fcSet', { note: 'dom+' }));
  });
}
async function go(who, db, id, f, input, now) {
  const I = FM()._in;
  if (input.web !== 'go') throw bad('bad-web', 'פעולה לא מוכרת');
  if (f.kind !== 'web') throw pre('not-web', 'הטופס הזה אינו טופס באתר');
  if (['sending', 'sent'].includes(f.st)) throw pre('form-sent', 'הטופס כבר נשלח');
  if (input.ver !== (f.ver || 0)) throw pre('form-stale', 'הטופס השתנה בינתיים. פתחו אותו מחדש');
  if (input.save != null && typeof input.save !== 'boolean') throw bad('bad-opt', 'מתג לא תקין');
  await I.rate(db, who.uid, 'fm', I.OPS_HOUR);
  if (await stopOn(db)) throw pre('stop', '"עצור הכל" מופעל – המזכירה לא נכנסת לאתרים');
  const c = W.urlCheck(f.src && f.src.u);
  if (!c.ok || c.host !== f.src.host) throw pre('form-bad', 'הקישור לא תקין: ' + whyTxt(c.why));
  const dl = now + GO_MS; // סבב 2: מועד אחרון כולל – טעינה + מודל + צילום בתוך הבקשה של secMail
  const dc = await db.doc('sec_cfg/fweb_day').get(); // בדיקה מוקדמת; הספירה עצמה (בטרנזקציה) רק אחרי שהטעינה הצליחה להגיע לאתר
  if (dc.exists && dc.get('d') === C.dayKey(now) && (dc.get('n') || 0) >= DAY_MAX) throw pre('day-cap', 'הגעתם למכסה היומית של טפסים באתר (' + DAY_MAX + ' ביום)');
  if (input.save === true) await addDom(db, who, c.host, now);
  let sc = await browser('scan', { url: c.url, allow: [c.host] }, Math.min(SCAN_MS, dl - Date.now() - 50000));
  let nb = false;
  if (sc && sc.stop === 'no-browser') { nb = true; sc = await staticScan(c.url, c.host); }
  if (!sc || (!sc.fields && sc.err)) throw pre('busy', 'לא הצלחתי לטעון את האתר כרגע. נסו שוב בעוד דקה.');
  if (!(await dayTake(db, now))) throw pre('day-cap', 'הגעתם למכסה היומית של טפסים באתר (' + DAY_MAX + ' ביום)');
  const raw = W.cleanFields(sc.fields || []);
  const stop = sc.stop || (raw.length ? '' : 'no-form');
  const web = { fp: sc.fp || '', why: stop, nb, title: W.clean(sc.title || '', 120), link: '', base: sc.base || '', ent: sc.ent || null, by: who.uid, at: now };
  const xs = await db.doc('sec_in/' + id).get();
  let map = {};
  if (raw.length) {
    const src = await I.srcOf(db, now);
    const r = await I.aiMap(db, { dl, mode: 'acro', fields: raw, src, subj: xs.exists ? xs.get('subj') : '' });
    map = FS.cleanMap(r.map, raw);
  }
  const nf = Object.assign({}, f, { raw, map, web, domOk: true });
  const rr = await render(db, nf, now, dl);
  if (rr.link) web.link = rr.link;
  const doc = await I.saveVer(db, id, nf, rr, { raw, map, web, domOk: true, appr: null }, now);
  await db.collection('sec_log').doc().set(SG().glog(who.uid, 'mgr', 'formWeb', { tgt: id, note: 'go:' + (stop || 'ok') + (nb ? ':nb' : '') + ':n' + raw.length + ':ask' + doc.askN }));
  return { ok: true, form: FM()._in.formOut(id, doc, rr.has) };
}

// ---------- render: ערכים + צילום (או תשובות בלבד) ----------
// מחזיר את מה ש-saveVer מצפה לו: { fields, ask, over, has, shot?:Buffer | ans:true, vsha, link? }
async function render(db, f, now, dl) {
  const I = FM()._in;
  dl = dl || now + GO_MS;
  const src = await I.srcOf(db, now, { bank: f.bank === true });
  src.qa = f.qa || {};
  const r = FS.resolve(f.raw || [], f.map || {}, src, { bank: f.bank === true, sig: false });
  const vals = {};
  for (const x of r.fields) if (x.ok && x.sens !== 'sig' && (x.val !== '' || x.t === 'chk')) vals[x.id] = x.val;
  const skip = new Set(f.skip || []);
  const ask = r.ask.filter((i) => !skip.has(i) && !(r.fields.find((x) => x.id === i) || {}).sens);
  const base = { fields: r.fields.map(I.viewF), ask, over: [], has: src.has, vsha: W.valsSha(vals) };
  const w = f.web || {};
  if (w.why) return Object.assign(base, { ans: true, link: w.ent ? prefill(w.base, w.ent, r.fields) : '' });
  const left = dl - Date.now() - 8000;
  if (left < MIN_MS) throw pre('busy', 'הטעינה לקחה יותר מדי זמן. לחצו שוב "לטעון את הטופס".');
  const sh = await browser('shot', { url: f.src.u, allow: [f.src.host], fp: w.fp, vals }, Math.min(SHOT_MS, left));
  if (!sh || !sh.ok || !sh.shot) {
    if (sh && sh.stop === 'changed') throw pre('web-changed', 'הטופס באתר השתנה. טענו אותו מחדש');
    if (sh && sh.stop) throw pre('web-stop', 'לא הצלחתי למלא את הטופס באתר: ' + whyTxt(sh.stop));
    throw pre('busy', 'לא הצלחתי לצלם את הטופס כרגע. נסו שוב בעוד דקה.');
  }
  return Object.assign(base, { shot: Buffer.from(sh.shot, 'base64') });
}

// ---------- send: הצעד web ב-thGo ----------
const MAYBE = 'ייתכן שהטופס כבר נשלח באתר. בדקו באתר עצמו (או במייל אישור מהאתר) – המזכירה לא תשלח שוב לבד.';
async function send(who, db, ctx, sid, now) {
  const I = FM()._in;
  const id = ctx.id, ref = fRef(db, id);
  const f = (await ref.get()).data();
  if (!f || f.kind !== 'web') throw pre('no-form', 'אין טופס באתר למייל הזה');
  if (f.st === 'sent') { if (f.done && f.done.sid === sid) return { sent: true, already: true, res: f.done.res }; throw pre('form-sent', 'הטופס כבר נשלח'); }
  if (f.st === 'sending') throw pre(SG().maybeSent(f, now) ? 'maybe-sent' : 'in-progress', SG().maybeSent(f, now) ? MAYBE : 'השליחה כבר בדרך');
  let ap = f.appr;
  if ((!ap || ap.ver !== f.ver) && f.st === 'ready' && ctx.fver === f.ver) { // ניסיון חוזר אחרי עצירה: הצעד form כבר "בוצע" – נועלים כאן את הגרסה שהמנהל ראה עכשיו
    await FM().approve(who, db, id, { src: { t: 'url', u: f.src.u } }, ctx.fver, now);
    ap = ((await ref.get()).data() || {}).appr;
  }
  if (!ap || ap.ver !== f.ver || !f.out || f.out.sha !== ap.sha || !ap.vsha || !f.web || !f.web.fp || f.web.why) throw pre('form-changed', 'הטופס השתנה אחרי האישור – לא נשלח. אשרו שוב');
  if (await stopOn(db)) throw pre('stop', '"עצור הכל" מופעל – לא שולחים');
  // אותם ערכים בדיוק כמו בצילום שאושר (בנק נפתח רק אם המתג דולק לטופס הזה)
  const src = await I.srcOf(db, now, { bank: f.bank === true });
  src.qa = f.qa || {};
  const r = FS.resolve(f.raw || [], f.map || {}, src, { bank: f.bank === true, sig: false });
  const vals = {};
  for (const x of r.fields) if (x.ok && x.sens !== 'sig' && (x.val !== '' || x.t === 'chk')) vals[x.id] = x.val;
  if (W.valsSha(vals) !== ap.vsha) throw pre('form-changed', 'הפרטים השתנו מאז הצילום שאושר – לא נשלח. פתחו את הטופס מחדש');
  await db.runTransaction(async (tx) => {
    const v = (await tx.get(ref)).data() || {};
    if (v.st === 'sent') throw pre('form-sent', 'הטופס כבר נשלח');
    if (v.st === 'sending') throw pre('in-progress', 'השליחה כבר בדרך');
    if (v.st !== 'ready' || !v.appr || v.appr.sha !== ap.sha) throw pre('not-ready', 'הטופס עוד לא מוכן לשליחה');
    tx.update(ref, { st: 'sending', sid, sAt: now, sBy: who.uid });
  });
  const b = await browser('submit', { url: f.src.u, allow: [f.src.host], fp: f.web.fp, vals }, SUBMIT_MS);
  const log = (note) => db.collection('sec_log').doc().set(SG().glog(who.uid, 'mgr', 'formWeb', { tgt: id, note }));
  if (b && b.clicked !== true && (b.stop || b.clicked === false)) { // בטוח שלא נלחץ "שליחה" – אפשר לנסות שוב אחרי טעינה מחדש
    await ref.update({ st: 'fail', appr: null, sAt: 0, web: Object.assign({}, f.web, { last: b.stop || b.err || 'error' }) });
    await log('stop:' + String(b.stop || b.err || 'error').slice(0, 20));
    throw pre(b.stop === 'changed' ? 'web-changed' : 'web-stop', 'הטופס לא נשלח: ' + whyTxt(b.stop || 'load') + '. אפשר לטעון אותו מחדש ולאשר שוב.');
  }
  if (!b || b.ok !== true) { // ייתכן שנלחץ – נשאר "sending" (maybeSent אחרי זמן) ולא שולחים שוב לבד
    await log('maybe:' + String((b && (b.stop || b.err)) || 'error').slice(0, 20));
    throw pre('maybe-sent', MAYBE);
  }
  let shot = null;
  const bk = f.bkx === true || f.bank === true; // שלב 7 סבב 2: היו פרטי בנק – לא שומרים צילום / טקסט של עמוד התוצאה (ייתכן שהפרטים מוצגים בו)
  if (b.shot && !bk) { shot = I.pathOf(id, 'res-v' + f.ver + '.jpg'); await I.put(shot, Buffer.from(b.shot, 'base64'), 'image/jpeg').catch(() => { shot = null; }); }
  const res = b.res === 'sent' ? 'sent' : 'unsure';
  const done = { at: now, sid, by: who.uid, res, text: bk ? '' : W.clean(b.text || '', 300), host: W.clean(b.host || '', 120), shot: shot || '' };
  if (bk) done.bk = true;
  await SG().sentWrite(db, ref, 'web', now, () => { const bt = db.batch(); bt.update(ref, { st: 'sent', done }); bt.set(db.collection('sec_log').doc(), SG().glog(who.uid, 'mgr', 'formWeb', { tgt: id, note: 'sent:' + res })); return bt; });
  await FM().endBank(db, id); // שלב 7: צילומים עם פרטי בנק – נמחקים מיד אחרי השליחה (צילום התוצאה נשאר)
  await WA.notifyMgrs(db, 'th|' + id + '|w', res === 'sent' ? 'הטופס באתר נשלח' : 'הטופס באתר – לבדוק אם נשלח',
    (res === 'sent' ? 'המזכירה מילאה ושלחה את הטופס באתר ' : 'המזכירה לחצה "שליחה" בטופס באתר ') + f.src.host + '. ' + (res === 'sent' ? '' : 'לא ראיתי אישור ברור – בדקו באתר. ') + (bk ? 'צילום העמוד לא נשמר כי היו בטופס פרטי בנק.' : 'צילום של העמוד אחרי השליחה נמצא בכרטיס הטופס.'), now).catch(() => {});
  return { sent: true, res };
}

// ---------- תצוגה (fGet) ----------
async function out(f) {
  const I = FM()._in;
  const w = f.web || {}, d = f.done || {};
  const o = { u: (f.src || {}).u || '', host: (f.src || {}).host || '', domOk: f.domOk === true, why: w.why || '', whyT: w.why ? whyTxt(w.why) : '', nb: w.nb === true, link: w.link || '', last: w.last ? whyTxt(w.last) : '',
    res: f.st === 'sent' ? { st: d.res || 'sent', text: d.text || '', host: d.host || '', at: d.at || 0, bk: d.bk === true } : null, maybe: f.st === 'sending' && SG().maybeSent(f, Date.now()) };
  if (!f.gone && f.out && f.out.path && f.out.size <= 4 * 1024 * 1024 && f.st !== 'no') o.shot = (await I.loadFile(f.out.path).catch(() => Buffer.alloc(0))).toString('base64');
  if (d.shot && f.gone !== 'old') o.rshot = (await I.loadFile(d.shot).catch(() => Buffer.alloc(0))).toString('base64');
  return o;
}

module.exports = { DAY_MAX, urlsOf, pickUrl, prep, go, render, send, out, staticForm, gForm, prefill, staticScan, browser, whyTxt, _t };
