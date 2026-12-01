'use strict';
// ספיישל פרינט – אזור אישי ללקוח (משימה 2026-11-29, שלב 5). אותו דפוס כמו ar-file.js (arFile).
//
// spCard – דף ציבורי, בלי התחברות:  GET ?t=<אסימון>  →  דף HTML בעברית (RTL): שם הלקוח, כרטיסיות פעילות (יתרה, תוקף), 20 הפעולות האחרונות.
//   לא מוצגים: טלפון, אימייל, מחיר הכרטיסייה, עלות פעולה, הערות צוות, מי ביצע. רק שדות שנבחרו במפורש יוצאים מהמסד.
//   כל בעיה (אסימון שגוי/חסר, בוטל, עסק לא קיים/מושהה, תוספת sp כבויה, עסק legacy, לקוח נמחק) – 404 אחיד, אותו גוף, בלי פירוט.
//   כותרות: no-store, noindex, no-referrer, nosniff, CSP בלי סקריפטים בכלל, frame-ancestors 'none'. כל טקסט עובר escape.
//   הגבלת קצב: בזיכרון של המופע (30 בקשות לדקה לכל IP), maxInstances: 3 – תקרה לעלות. אזור אחד בלבד (כתובת קבועה מחוץ לקוד).
//
// spLink – מנהל בלבד (onCall, שני האזורים; אותו שער כמו sp.js: תוספת sp, מבנה b, עסק פעיל):
//   spLink({ op:'make',   c }) → { ok, url, n }   – קישור חדש ללקוח (קישורים קודמים נשארים בתוקף)
//   spLink({ op:'renew',  c }) → { ok, url, n }   – ביטול כל הקישורים של הלקוח + קישור חדש
//   spLink({ op:'void',   c }) → { ok, n:0, voided } – ביטול כל הקישורים של הלקוח
//   spLink({ op:'status', c }) → { ok, n, at }    – כמה קישורים פעילים, ומתי נוצר האחרון (0 = אין)
//   שגיאות (details.reason): bad-input, bad-op, bad-id, no-cust, not-manager + השער של sp.js.
//
// אסימון: 32 בתים אקראיים (base64url, 43 תווים). בטקסט גלוי לא נשמר בשום מקום – רק מוחזר למנהל בתוך url, ועותק מוצפן (box, לפי עסק) לצירוף למייל (lib/sp-mail.js); ביטול מוחק את ה-box.
//   splink/{sha256}  (בשורש, שרת בלבד – החוקים סוגרים כל אוסף שלא הוגדר)  { biz, c, at, by, void?, voidBy? }
//   תוקף: עד ביטול (00-בקשה.md, הנחה 8). לקוח שנמחק (off) / עסק מושהה / תוספת כבויה – הדף נסגר מיד (נבדק בכל בקשה).
// לשלב 4 (מייל עם קישור): _core.mkLink({ biz, c, by }) → { token, url, h } – קישור חדש בלי לבטל קודמים.

const crypto = require('node:crypto');
const { onRequest, HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { onCall, LEGACY_REGION } = require('./lib/region');
const { inputObject } = require('./lib/roles');
const T = require('./lib/tenant');
const C = require('./lib/sp-calc');
const G = require('./lib/sec-google');

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const COLL = 'splink';
const LOGS = 20, PACKS = 50;
const RATE = 30, WIN = 60000;
const hits = new Map();

const hashOf = (tok) => crypto.createHash('sha256').update(String(tok), 'utf8').digest('hex');
const sp = () => require('./sp')._core;

function limited(ip, now) {
  if (hits.size > 5000) hits.clear();
  const h = hits.get(ip);
  if (!h || now - h.t > WIN) { hits.set(ip, { t: now, n: 1 }); return false; }
  h.n++;
  return h.n > RATE;
}

// כתובת הפונקציה. באמולטור – הכתובת המקומית
function urlOf(tok, o) {
  const project = (o && o.project) || process.env.GCLOUD_PROJECT || JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId || '';
  if (o && o.base) return o.base.replace(/\/+$/, '') + '?t=' + tok;
  if (process.env.FUNCTIONS_EMULATOR === 'true') return `http://${process.env.FUNCTIONS_EMULATOR_HOST || '127.0.0.1:5001'}/${project}/${LEGACY_REGION}/spCard?t=${tok}`;
  return `https://${LEGACY_REGION}-${project}.cloudfunctions.net/spCard?t=${tok}`;
}

// קישור חדש. { biz, c, by, now? } → { token, url, h }. האסימון עצמו לא נשמר – רק הגיבוב
async function mkLink(a) {
  if (!T.BIZ_RE.test(String(a.biz || '')) || !ID_RE.test(String(a.c || ''))) throw new Error('sp-card: bad link');
  const now = a.now || Date.now();
  const token = crypto.randomBytes(32).toString('base64url');
  const h = hashOf(token);
  // עותק מוצפן של האסימון (לפי עסק, AAD = נתיב המסמך) – כדי ש-sp-mail יוכל לצרף את הקישור למייל. בלי מפתח הצפנה – הקישור פועל, רק לא יצורף למייל
  let box;
  try { box = G.seal(G.sv(G.SEC_GOOGLE_KEY), a.biz, `${COLL}/${h}`, { t: token }); } catch (e) { box = undefined; }
  const doc = { biz: a.biz, c: a.c, at: now, by: String(a.by || '') };
  if (box) doc.box = box;
  await getFirestore().doc(`${COLL}/${h}`).create(doc);
  return { token, url: urlOf(token, a), h };
}
async function activeOf(biz, c) {
  const s = await getFirestore().collection(COLL).where('biz', '==', biz).where('c', '==', c).get();
  return s.docs.filter((d) => !d.get('void'));
}
async function revokeAll(biz, c, by, now) {
  const L = await activeOf(biz, c);
  for (let i = 0; i < L.length; i += 400) {
    const b = getFirestore().batch();
    for (const d of L.slice(i, i + 400)) b.update(d.ref, { void: now, voidBy: String(by || ''), box: FieldValue.delete() });
    await b.commit();
  }
  return L.length;
}

// =====================================================================================
// spCard – הדף הציבורי
// =====================================================================================
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const shekel = (ag) => '₪' + (Math.round(Number(ag) || 0) / 100).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (d) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '');
const atDay = (ts) => (typeof ts === 'number' && Number.isFinite(ts) ? dmy(C.ilDay(ts)) : '');
const SIZE = { A4: 'A4', A3: 'A3' }, MODE = { c: 'צבע', b: 'שחור־לבן' }, PAPER = { thin: 'נייר דק', thick: 'נייר עבה' };

// תיאור פעולה ללקוח – בלי עלות, בלי הערות ובלי מי ביצע
function what(l) {
  if (l.k === 'use') {
    let s;
    if (l.item) s = (l.itemName || 'פריט') + (Number.isInteger(l.iq) && l.iq > 1 ? ' × ' + l.iq : '');
    else if (l.act) s = (l.actName || 'פעילות') + ' – ' + (Number.isInteger(l.qty) ? l.qty : '') + ' דפים';
    else s = 'הדפסה – ' + (Number.isInteger(l.qty) ? l.qty : '') + ' דפים ' + (SIZE[l.size] || '') + ' ' + (MODE[l.mode] || '') + (l.pn || PAPER[l.paper] ? ', ' + (typeof l.pn === 'string' && l.pn ? l.pn : PAPER[l.paper]) : '')
      + (Array.isArray(l.items) && l.items.length ? ' + ' + l.items.map((y) => String((y && y.name) || 'פריט') + (y && Number.isInteger(y.iq) && y.iq > 1 ? ' × ' + y.iq : '')).join(', ') : '');
    return l.void ? s + ' (בוטלה)' : s;
  }
  if (l.k === 'void') return 'ביטול הדפסה';
  if (l.k === 'load') return 'רכישת כרטיסייה' + (l.tn ? ' – ' + l.tn : '');
  if (l.k === 'exp') return 'היתרה נמחקה בתום התוקף';
  if (l.k === 'adj') return l.to ? 'הכרטיסייה הועברה אליך' : l.start && !l.amt ? 'עדכון תאריך הרכישה' : 'עדכון יתרה';
  return '';
}

// הנתונים של הדף. null = 404
async function cardOf(tok, now) {
  const db = getFirestore();
  const s = await db.doc(`${COLL}/${hashOf(tok)}`).get();
  const lk = s.exists ? s.data() || {} : null;
  if (!lk || lk.void || !T.BIZ_RE.test(String(lk.biz || '')) || !ID_RE.test(String(lk.c || ''))) return null;
  const biz = await T.loadBiz(lk.biz);
  if (!biz || !biz.exists || biz.status !== 'active' || biz.dataRoot !== 'b' || !biz.features || biz.features.sp !== true) return null;
  const pre = T.bizPrefix(biz);
  const [cs, cfg, ps] = await Promise.all([
    db.doc(pre + 'spc/' + lk.c).get(),
    db.doc(pre + 'spcfg/main').get(),
    db.collection(pre + 'spp').where('c', '==', lk.c).limit(PACKS).get(),
  ]);
  if (!cs.exists || cs.get('off') === true) return null;
  let ls;
  const q = db.collection(pre + 'spl').where('c', '==', lk.c);
  try { ls = (await q.orderBy('at', 'desc').limit(LOGS).get()).docs; } catch (e) {
    // בלי האינדקס (c, at desc) – נפילה לקריאה מוגבלת ומיון בזיכרון, כדי שהדף לא ייפול
    if (!(e && (e.code === 9 || e.code === 'failed-precondition'))) throw e;
    logger.warn('spCard: missing index spl(c,at)', { code: e.code });
    ls = (await q.limit(500).get()).docs.sort((a, b) => (b.get('at') || 0) - (a.get('at') || 0)).slice(0, LOGS);
  }
  const today = C.ilDay(now);
  const packs = [], wiped = [];
  for (const d of ps.docs) {
    const p = d.data() || {};
    const pk = { bal: Number(p.bal) || 0, price: Number(p.price) || 0, exp: String(p.exp || '') };
    if (C.validDay(pk.exp) && C.daysLeft(pk.exp, today) < 0 && Number.isInteger(p.wiped) && p.wiped > 0) { wiped.push({ tn: String(p.tn || ''), amt: p.wiped, exp: pk.exp }); continue; } // פג תוקף והיתרה נמחקה
    if (!C.validDay(pk.exp) || !C.live(pk, today)) continue; // רק כרטיסיות פעילות
    packs.push({ tn: String(p.tn || ''), bal: pk.bal, exp: pk.exp, days: C.daysLeft(pk.exp, today), st: C.pkStatus(pk, today) });
  }
  packs.sort((a, b) => (a.exp < b.exp ? -1 : a.exp > b.exp ? 1 : 0));
  const logs = [];
  for (const d of ls) {
    const l = d.data() || {};
    const w = what(l);
    if (w) logs.push({ at: l.at, w, bal: typeof l.bal === 'number' ? l.bal : null });
  }
  const bz = cfg.exists && cfg.get('biz') && typeof cfg.get('biz') === 'object' ? cfg.get('biz') : {};
  const bizName = (typeof bz.name === 'string' && bz.name.trim()) || biz.name || '';
  wiped.sort((a, b) => (a.exp < b.exp ? 1 : a.exp > b.exp ? -1 : 0));
  return { n: String(cs.get('n') || ''), bizName: String(bizName).slice(0, 60), packs, wiped: wiped.slice(0, 10), logs, today };
}

// 1.12.2026: המראה לפי print-cards_17.html (האזור האישי שבקובץ): רקע בהיר / כהה לפי הטלפון, פס CMYK, לוגו, אריחי סיכום, כרטיסי חבילה. הנתונים והקישורים – כמו קודם
const CSS = `:root{--bg:#f2f4f8;--card:#fff;--tx:#1b1d22;--mu:#6b7280;--bd:#e5e7ec;--pr:#00a0e0;--pk:#e6007e;--yl:#ffd200;--ok:#15803d;--er:#c8102e;--sh:0 2px 10px #0000000d}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--card:#1a1d23;--tx:#f1f2f4;--mu:#9aa0ab;--bd:#2b2f37;--sh:none}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font-family:"Noto Sans Hebrew","Segoe UI",Arial,sans-serif;font-size:15px}
.cmyk{height:6px;background:linear-gradient(90deg,#1b1d22 25%,var(--yl) 25% 50%,var(--pk) 50% 75%,var(--pr) 75%)}
main{max-width:640px;margin:0 auto;padding:0 16px 40px}header{display:flex;align-items:center;gap:12px;padding:18px 0 12px}
.logo{width:42px;height:42px;flex:none;border-radius:12px;background:conic-gradient(var(--pr) 0 25%,var(--pk) 0 50%,var(--yl) 0 75%,#1b1d22 0);display:grid;place-items:center}.logo i{width:20px;height:20px;border-radius:50%;background:var(--card)}
h1{margin:0;font-size:20px}header small{color:var(--mu);display:block;font-size:13px}h2{margin:0 0 12px;font-size:17px}
.mu,.sub{color:var(--mu);font-size:13px}.sub{margin:0 0 12px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:14px}
.stt{background:var(--card);border-radius:14px;padding:12px 14px;box-shadow:var(--sh);border:1px solid var(--bd)}.stt span{color:var(--mu);font-size:13px}.stt b{display:block;font-size:22px;margin-top:2px}
.stt.ok{border-top:4px solid var(--ok)}.stt.ok b{color:var(--ok)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px;margin-bottom:14px}
.pc{background:var(--card);border:1px solid var(--bd);border-radius:16px;padding:16px;box-shadow:var(--sh);border-top:5px solid var(--pr)}.pc.x{border-top-color:var(--er)}
.card{background:var(--card);border:1px solid var(--bd);border-radius:16px;padding:16px;margin-bottom:14px;box-shadow:var(--sh)}
.row{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}.big{font-size:26px;font-weight:700}
.st{display:inline-block;padding:3px 10px;border-radius:20px;font-size:12px;font-weight:600;background:#15803d22;color:var(--ok)}.st.warn{background:#ffd20033;color:#a16207}.st.bad{background:#c8102e22;color:var(--er)}
.tw{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px}td,th{text-align:right;padding:9px 8px;border-bottom:1px solid var(--bd);vertical-align:top}th{color:var(--mu);font-size:13px;font-weight:400}td.n{white-space:nowrap}
.empty{text-align:center;color:var(--mu);padding:24px}footer{color:var(--mu);font-size:12px;margin-top:24px}`;

function page(d) {
  const packs = d.packs.length ? '<div class="grid">' + d.packs.map((p) => `<div class="pc"><div class="row"><b>${esc(p.tn || 'כרטיסייה')}</b><span class="st ${esc(p.st[1])}">${esc(p.st[0])}</span></div>
<div class="big">${esc(shekel(p.bal))}</div><div class="mu">בתוקף עד ${esc(dmy(p.exp))}${p.days <= 60 ? ` (עוד ${esc(p.days)} ימים)` : ''}</div></div>`).join('\n') + '</div>'
    : '<div class="card empty">אין כרטיסיות פעילות כרגע.</div>';
  const wp = (d.wiped || []).length ? '<div class="grid">' + d.wiped.map((p) => `<div class="pc x"><div class="row"><b>${esc(p.tn || 'כרטיסייה')}</b><span class="st bad">פג תוקף</span></div>
<div class="mu" style="color:var(--er)">היתרה (${esc(shekel(p.amt))}) נמחקה בתום התוקף (${esc(dmy(p.exp))})</div></div>`).join('\n') + '</div>' : '';
  const logs = d.logs.length ? `<div class="tw"><table><thead><tr><th>תאריך</th><th>פעולה</th><th>יתרה אחרי</th></tr></thead><tbody>
${d.logs.map((l) => `<tr><td class="n">${esc(atDay(l.at))}</td><td>${esc(l.w)}</td><td class="n">${l.bal == null ? '' : esc(shekel(l.bal))}</td></tr>`).join('\n')}
</tbody></table></div>` : '<div class="empty">אין פעולות עדיין.</div>';
  const tot = d.packs.reduce((a, p) => a + (Number(p.bal) || 0), 0);
  const stats = `<div class="stats"><div class="stt ok"><span>יתרה בחבילות פעילות</span><b>${esc(shekel(tot))}</b></div><div class="stt"><span>חבילות פעילות</span><b>${esc(d.packs.length)}</b></div></div>`;
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>${esc(d.bizName || 'האזור האישי')}</title><style>${CSS}</style></head>
<body><div class="cmyk"></div><main><header><div class="logo"><i></i></div><div><h1>${esc(d.bizName || 'האזור האישי')}</h1><small>האזור האישי של ${esc(d.n)}</small></div></header>
<p class="sub">שלום ${esc(d.n)} – כאן אפשר לראות את הכרטיסיות שלך ואת הפעולות האחרונות.</p>${stats}
<h2>הכרטיסיות שלי</h2>${packs}${wp}
<div class="card"><h2>פעולות אחרונות</h2>${logs}</div>
<footer>מעודכן ל-${esc(dmy(d.today))}. הקישור אישי – אין להעביר אותו לאחרים. הסכומים לפני מע״מ.</footer></main></body></html>`;
}

const NF = 'not found';
function notFound(res) { res.status(404).set('Content-Type', 'text/plain; charset=utf-8').send(NF); }
async function handle(req, res, o) {
  const now = (o && o.now) || Date.now();
  res.set('Cache-Control', 'private, no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.set('X-Frame-Options', 'DENY');
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).set('Allow', 'GET, HEAD').send('');
  const ip = String(req.ip || (req.headers && req.headers['x-forwarded-for']) || '?').split(',')[0].trim();
  if (limited(ip, now)) return res.status(429).set('Content-Type', 'text/plain; charset=utf-8').set('Retry-After', '60').send('too many requests');
  const tok = typeof (req.query && req.query.t) === 'string' ? req.query.t : '';
  if (!TOKEN_RE.test(tok)) return notFound(res);
  const d = await cardOf(tok, now);
  if (!d) return notFound(res);
  const html = page(d);
  res.status(200).set('Content-Type', 'text/html; charset=utf-8');
  return req.method === 'HEAD' ? res.end() : res.send(html);
}

exports.spCard = onRequest({ region: LEGACY_REGION, maxInstances: 3, timeoutSeconds: 20, memory: '256MiB' }, async (req, res) => {
  try { await handle(req, res); } catch (e) {
    logger.error('spCard failed', { reason: 'internal', name: e && e.name });
    if (!res.headersSent) notFound(res);
  }
});

// =====================================================================================
// spLink – ניהול הקישורים (make/status: עובד עם sp; renew/void: מנהל)
// =====================================================================================
const bad = (reason, msg) => new HttpsError('invalid-argument', msg, { reason });
async function spLink(request, o) {
  const { who, db } = await sp().gate(request, {}); // 29.11: יצירה ובדיקה – גם לעובד עם sp; חידוש וביטול – מנהל בלבד
  const input = inputObject(request);
  for (const k of Object.keys(input)) if (k !== 'op' && k !== 'c') throw bad('bad-input', 'שדה לא מוכר: ' + String(k).slice(0, 20));
  const op = input.op;
  if (!['make', 'renew', 'void', 'status'].includes(op)) throw bad('bad-op', 'פעולה לא מוכרת');
  if (typeof input.c !== 'string' || !ID_RE.test(input.c)) throw bad('bad-id', 'מזהה לקוח לא תקין');
  if ((op === 'renew' || op === 'void') && who.role !== 'manager') throw new HttpsError('permission-denied', 'הפעולה זמינה למנהל בלבד', { reason: 'not-manager' });
  const c = input.c, biz = who.bizId, now = (o && o.now) || Date.now();
  const cs = await db.doc('spc/' + c).get();
  if (!cs.exists || cs.get('off') === true) throw new HttpsError('not-found', 'הלקוח לא נמצא', { reason: 'no-cust' });
  if (op === 'status') {
    const L = await activeOf(biz, c);
    return { ok: true, n: L.length, at: L.reduce((m, d) => Math.max(m, Number(d.get('at')) || 0), 0) };
  }
  if (op === 'void') return { ok: true, n: 0, voided: await revokeAll(biz, c, who.uid, now) };
  if (op === 'renew') await revokeAll(biz, c, who.uid, now);
  const l = await mkLink({ biz, c, by: who.uid, now, base: o && o.base });
  const n = (await activeOf(biz, c)).length;
  return { ok: true, url: l.url, n };
}

const wrap = (fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('sp: spLink failed', { name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
exports.spLink = onCall({ secrets: [G.SEC_GOOGLE_KEY] }, wrap((r) => spLink(r)));

// לבדיקות ולשלב 4
Object.defineProperty(exports, '_core', { enumerable: false, value: {
  handle, cardOf, page, esc, what, mkLink, revokeAll, activeOf, urlOf, hashOf, hits, TOKEN_RE, COLL,
  call: { spLink: (o) => wrap((r) => spLink(r, o)) },
} });
