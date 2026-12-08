'use strict';
// דף הזמנה בקישור ללקוחות (7.12.2026, חלק א): ordWeb – דף ציבורי לכל עסק עם תוספת ההזמנות, בלי התחברות.
//   GET  ?b=<bizId>                    → דף HTML (עברית, RTL, לוגו וצבעים של העסק – publicBrand), מותאם לטלפון.
//   POST ?b=<bizId> { op:'cat' }       → { items:[{ id, n, p, op?, pn?, c?, out, img? }], cats:[{ id, n }] }
//          p = מחיר ללקוח רגיל (bp של הסניף ← price, כולל מע"מ), op = המחיר בלי מבצע כשיש מבצע (אותו מנוע – OPR.calc), out = "אזל" (בלי כמויות).
//   POST ?b=<bizId> { op:'send', reqId, cart:[{ id, q }], name, phone, ship, addr?, note?, hp? }
//          → { ok, no, total, pay? } – הזמנה דרך createCore של orders.js (אותה טרנזקציה: מספור, מלאי שמור, מבצעים), status 'new', src 'web-link'.
//          המחיר – לעולם לא מהדפדפן: רק מזהה מוצר וכמות. ord.web = { ship:'pick'|'ship', cid? } (cid – לקוח קיים לפי טלפון, רמז בלבד לעובד).
// הדף פעיל רק כש-ordcfg/main.web.on === true (מנהל, setOrderCfg { web:{ on } }), העסק פעיל ותוספת ההזמנות מופעלת. לא בעסק עם ספיישל פרינט (features.sp).
// לקוח עסקי: אין בפרויקט מנגנון קוד אימות (OTP) ללקוחות – לכן בדף כולם מקבלים מחיר לקוח רגיל, ולא מקושרים לכרטיס (custId) בלי אימות.
// אבטחה: הגבלת קצב בזיכרון לכל IP (כל הבקשות), ובמסד (owr/{sha256}) לשליחה – לכל IP ולכל טלפון; גוף עד 16KB; שדה מלכודת (hp) לרובוטים.
// אחרי שליחה: התראה לעובדים עם הרשאת הזמנות ולמנהלים (pushTo הקיים, k:'ox'). קישור סליקה (private/pay, mode 'link') – מוחזר לכפתור תשלום.
const crypto = require('node:crypto');
const { onRequest, HttpsError } = require('firebase-functions/v2/https');
const { defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const { LEGACY_REGION } = require('./lib/region');
const T = require('./lib/tenant');
const OPR = require('./lib/ord-promo');
const { hasPerm } = require('./lib/roles');

const PAGE_URL = defineString('ORD_WEB_URL', { default: '', description: 'הכתובת המלאה של ordWeb (בלי ?b=). ריק = נגזרת משם הפרויקט (us-central1)' });
const SRC = 'web-link';
const BY = { uid: 'web', name: 'הזמנה מהקישור' };
const CAT_MAX = 500, CART_MAX = 50, QTY_MAX = 999, BODY_MAX = 16 * 1024;
const RATE = { ip: 60, win: 60000 };                                    // כל בקשה – לכל IP, בזיכרון המופע
const SEND_LIM = [{ k: 'ip', max: 10, win: 3600e3 }, { k: 'ph', max: 5, win: 3600e3 }]; // שליחה – במסד (בין מופעים)
const RID_RE = /^[A-Za-z0-9_-]{12,32}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const hits = new Map();

function pageUrl(bizId) {
  let u = '';
  try { u = String(PAGE_URL.value() || '').trim(); } catch (e) { u = ''; }
  if (!u) {
    const proj = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || '';
    if (!proj) return '';
    u = process.env.FUNCTIONS_EMULATOR === 'true' ? 'http://127.0.0.1:5001/' + proj + '/' + LEGACY_REGION + '/ordWeb' : 'https://' + LEGACY_REGION + '-' + proj + '.cloudfunctions.net/ordWeb';
  }
  return u + '?b=' + encodeURIComponent(bizId);
}
function limited(ip, now) {
  if (hits.size > 5000) hits.clear();
  const h = hits.get(ip);
  if (!h || now - h.t > RATE.win) { hits.set(ip, { t: now, n: 1 }); return false; }
  h.n++;
  return h.n > RATE.ip;
}
const sha = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
// מונה במסד: owr/{sha(k:biz:val)} { t, n } – חלון קבוע. מחזיר true כשעבר את התקרה (ואז לא מגדיל)
async function overLimit(bizId, k, val, now) {
  const L = SEND_LIM.find((x) => x.k === k);
  const ref = getFirestore().doc('owr/' + sha(k + ':' + bizId + ':' + val));
  return getFirestore().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const t = s.exists ? Number(s.get('t')) || 0 : 0, n = s.exists ? Number(s.get('n')) || 0 : 0;
    if (now - t > L.win) { tx.set(ref, { t: now, n: 1 }); return false; }
    if (n >= L.max) return true;
    tx.set(ref, { t, n: n + 1 });
    return false;
  });
}

// העסק והדף. null = לא זמין (404 אחיד)
async function bizOf(bizId) {
  const biz = await T.loadBiz(bizId);
  if (!biz || biz.status !== 'active' || !biz.features || biz.features.orders !== true || biz.features.sp === true) return null;
  const prefix = T.bizPrefix(biz);
  const c = await getFirestore().doc(prefix + 'ordcfg/main').get();
  const web = c.exists && c.get('web') && typeof c.get('web') === 'object' ? c.get('web') : {};
  if (web.on !== true) return null;
  return { biz, prefix, cfg: c };
}
const inBiz = (b, fn) => T.runInBiz({ bizId: b.biz.bizId, prefix: b.prefix, biz: b.biz }, fn);
async function brsOf(biz) {
  const bd = biz.exists ? await getFirestore().doc('b/' + biz.bizId).get() : null;
  const org = bd && bd.exists && bd.get('org') && typeof bd.get('org') === 'object' ? bd.get('org') : {};
  return (Array.isArray(org.branches) ? org.branches : []).filter((x) => x && typeof x.id === 'string' && x.id);
}
// סניף ההזמנה – כמו ההזמנה מהמזכירה (ordDraft): הסניף הפעיל הראשון, ובעסק בלי סניפים '_'
function brPick(brs) { const b0 = brs.find((x) => x.on !== false); return !brs.length ? '_' : b0 ? b0.id : ''; }
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const brPrice = (p, br) => (p.bp && typeof p.bp === 'object' && typeof p.bp[br] === 'number' ? p.bp[br] : num(p.price));
// "אזל" לפי הזמין (q − r). סניף מקור קבוע – רק בו; "לפי המלאי" – בכל הסניפים הפעילים. מוצר בלי q – לא מנוהל במלאי = במלאי
function outOf(p, stockBrs) {
  if (!p.q || typeof p.q !== 'object') return false;
  const r = p.r && typeof p.r === 'object' ? p.r : {};
  return !stockBrs.some((b) => num(p.q[b]) - num(r[b]) > 0);
}
function stockBrs(brs, br, cfg) {
  if (!brs.length) return ['_'];
  const act = brs.filter((x) => x.on !== false).map((x) => x.id);
  const src = cfg.exists && cfg.get('src') && typeof cfg.get('src') === 'object' ? cfg.get('src')[br] : null;
  return src && src !== 'stock' && act.includes(src) ? [src] : act;
}
const imgOk = (v) => typeof v === 'string' && v.length <= 2000 && /^https:\/\/[^\s"'<>]+$/.test(v);

async function catalog(b) {
  const db = T.tdb();
  const brs = await brsOf(b.biz);
  const br = brPick(brs);
  const sb = stockBrs(brs, br, b.cfg);
  const [ps, cs, pr] = await Promise.all([
    db.collection('prod').select('name', 'price', 'bp', 'on', 'q', 'r', 'cat', 'img').limit(CAT_MAX).get(),
    db.collection('cat').limit(300).get().catch(() => ({ docs: [] })),
    db.collection('promo').limit(500).get().catch(() => ({ docs: [] })),
  ]);
  const now = Date.now();
  const promos = OPR.live(pr.docs.map((d) => Object.assign({}, d.data(), { id: d.id })), { at: now, br }).filter((p) => p.clubOnly !== true && !p.custGrp);
  const L = ps.docs.map((d) => Object.assign({ id: d.id }, d.data())).filter((p) => p.on !== false && typeof p.name === 'string' && p.name.trim() && brPrice(p, br) > 0);
  const R = OPR.calc(L.map((p) => ({ pid: p.id, cat: p.cat, qty: 1, base: brPrice(p, br), def: brPrice(p, br), elig: true })), promos, { at: now, br });
  const items = L.map((p, i) => {
    const o = { id: p.id, n: String(p.name).slice(0, 80), p: brPrice(p, br), out: outOf(p, sb) };
    if (R[i]) { o.op = o.p; o.p = R[i].unit; o.pn = R[i].n; }
    if (typeof p.cat === 'string' && p.cat) o.c = p.cat;
    if (imgOk(p.img)) o.img = p.img;
    return o;
  }).sort((a, z) => a.n.localeCompare(z.n, 'he'));
  const used = new Set(items.map((x) => x.c).filter(Boolean));
  const cats = cs.docs.filter((d) => !d.get('parent') && used.has(d.id) && typeof d.get('name') === 'string')
    .map((d) => ({ id: d.id, n: String(d.get('name')).slice(0, 40), o: num(d.get('ord')) })).sort((a, z) => a.o - z.o || a.n.localeCompare(z.n, 'he')).map((x) => ({ id: x.id, n: x.n }));
  return { items, cats };
}

class Bad extends Error { constructor(msg, code) { super(msg); this.code = code || 400; } }
const s = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max + 1) : '');
function cleanSend(x) {
  const keys = ['op', 'reqId', 'cart', 'name', 'phone', 'ship', 'addr', 'note', 'hp'];
  for (const k of Object.keys(x)) if (!keys.includes(k)) throw new Bad('שדה לא מוכר');
  if (typeof x.reqId !== 'string' || !RID_RE.test(x.reqId)) throw new Bad('בקשה לא תקינה. רעננו את הדף.');
  if (!Array.isArray(x.cart) || !x.cart.length || x.cart.length > CART_MAX) throw new Bad('הסל ריק או גדול מדי');
  const seen = new Map();
  for (const l of x.cart) {
    if (!l || typeof l !== 'object' || Array.isArray(l) || Object.keys(l).some((k) => k !== 'id' && k !== 'q')) throw new Bad('פריט לא תקין');
    if (typeof l.id !== 'string' || !ID_RE.test(l.id) || !Number.isInteger(l.q) || l.q < 1 || l.q > QTY_MAX) throw new Bad('פריט לא תקין');
    seen.set(l.id, Math.min(QTY_MAX, (seen.get(l.id) || 0) + l.q));
  }
  const name = s(x.name, 60), addr = s(x.addr, 150), note = s(x.note, 250);
  if (!name) throw new Bad('נא למלא שם');
  if (name.length > 60 || addr.length > 150 || note.length > 250) throw new Bad('אחד השדות ארוך מדי');
  if (x.ship !== 'pick' && x.ship !== 'ship') throw new Bad('נא לבחור משלוח או איסוף עצמי');
  if (x.ship === 'ship' && !addr) throw new Bad('נא למלא כתובת למשלוח');
  if (require('./orders')._core.digRun(note) >= 8) throw new Bad('הערה: אסור להקליד מספר כרטיס אשראי או מספר ארוך');
  return { cart: [...seen].map(([id, q]) => ({ id, q })), name, phone: x.phone, ship: x.ship, addr: x.ship === 'ship' ? addr : '', note };
}

async function notifyStaff(db, bizId, r, name, title) {
  try {
    const [st, ad] = await Promise.all([db.collection('staff').where('active', '==', true).limit(300).get(), db.collection('admins').limit(100).get()]);
    const to = st.docs.filter((d) => hasPerm({ role: d.get('role') === 'manager' ? 'manager' : 'employee', staff: d }, 'ord')).map((d) => d.id).concat(ad.docs.map((d) => d.id));
    const DR = require('./daily-rep')._core;
    return await DR.pushTo(db, to, { k: 'ox', id: r.id, title: title || 'הזמנה חדשה מהקישור', body: '#' + r.no + ' · ' + name + ' · ₪' + (r.gross != null ? r.gross : r.total) }, {}, bizId);
  } catch (e) { logger.warn('ordWeb: push failed', { bizId, name: e && e.name }); return 0; }
}

async function send(b, x, ip, now) {
  const ORD = require('./orders')._core;
  const v = cleanSend(x);
  let cust;
  try { cust = ORD.cleanCust(Object.assign({ name: v.name, phone: v.phone }, v.addr ? { addr: v.addr } : {})); } catch (e) { throw new Bad((e && e.message) || 'פרטים לא תקינים'); }
  const bizId = b.biz.bizId;
  if (await overLimit(bizId, 'ip', ip, now)) throw new Bad('יותר מדי הזמנות מהרשת הזו. נסו שוב בעוד שעה.', 429);
  if (await overLimit(bizId, 'ph', cust.phone, now)) throw new Bad('יותר מדי הזמנות מהטלפון הזה. נסו שוב בעוד שעה.', 429);
  const db = T.tdb();
  const brs = await brsOf(b.biz);
  const br = brPick(brs);
  if (!br) throw new Bad('אי אפשר להזמין כרגע. נא לפנות לעסק.', 409);
  // לקוח קיים לפי טלפון – רמז לעובד בלבד (בלי אימות לא מקשרים כרטיס ולא נותנים מחירון). לקוח חסום – לא דרך הדף
  const cq = await db.collection('cust').where('phone', '==', cust.phone).limit(3).get();
  const live = cq.docs.filter((d) => !d.get('mv'));
  if (live.some((d) => d.get('blk') === true)) throw new Bad('אי אפשר לשלוח הזמנה מהדף. נא לפנות לעסק.', 403);
  // מוצר שאזל / כבוי / לא קיים – לא דרך הדף (העובד יכול להוסיף ידנית)
  const pds = await db.getAll(...v.cart.map((l) => db.doc('prod/' + l.id)));
  const sb = stockBrs(brs, br, b.cfg);
  const gone = pds.find((d) => !d.exists || d.get('on') === false || brPrice(d.data(), br) <= 0);
  if (gone) throw new Bad('אחד המוצרים כבר לא זמין. רעננו את הדף ונסו שוב.', 409);
  const out = pds.find((d) => outOf(d.data(), sb));
  if (out) throw new Bad('"' + String(out.get('name') || '').slice(0, 60) + '" אזל. הסירו אותו מהסל ונסו שוב.', 409);
  const w = Object.assign({}, BY, { biz: b.biz, bizId, branches: brs, activeBr: brs.filter((y) => y.on !== false).map((y) => y.id), mine: null });
  const note = [v.ship === 'pick' ? 'איסוף עצמי' : 'משלוח', v.note].filter(Boolean).join(' · ');
  let r;
  try {
    const raw = ORD.rawItems(v.cart.map((l) => ({ pid: l.id, qty: l.q }))); // בלי מחיר – השרת מחשב (מחירון, מבצעים)
    const web = Object.assign({ ship: v.ship }, live.length === 1 ? { cid: live[0].id } : {});
    r = await ORD.createCore(db, w, { reqId: 'w' + x.reqId, br, cust, raw, note: ORD_NOTE(note), custId: '', input: {}, src: SRC, web, floorOk: true });
  } catch (e) {
    if (e instanceof HttpsError) {
      const rs = e.details && e.details.reason;
      if (rs === 'prod-off' || rs === 'no-prod' || rs === 'bad-id') throw new Bad('אחד המוצרים כבר לא זמין. רעננו את הדף ונסו שוב.', 409);
      throw new Bad(e.message || 'ההזמנה לא נשלחה', 400);
    }
    throw e;
  }
  if (!r.dup) await notifyStaff(db, bizId, r, cust.name);
  const p = await db.doc('private/pay').get();
  const pay = p.exists && p.get('mode') === 'link' && typeof p.get('link') === 'string' && /^https:\/\//.test(p.get('link')) ? p.get('link') : '';
  return Object.assign({ ok: true, no: r.no, total: r.gross != null ? r.gross : r.total, dup: !!r.dup }, pay ? { pay } : {});
}
const ORD_NOTE = (n) => String(n).slice(0, 300);

// ---------- הדף ----------
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HDR = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
function deadPage(res, code, msg) {
  res.status(code).set(Object.assign({}, HDR, { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" }))
    .send('<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>הזמנה</title></head>'
      + '<body style="margin:0;font-family:system-ui,sans-serif;background:#f4f4f4;color:#222;padding:32px 18px;text-align:center"><p style="font-size:1.1rem">' + esc(msg) + '</p></body></html>');
}
const COL0 = { acc: '#c9a227', onacc: '#111111', bg: '#f5f5f5', card: '#ffffff', ink: '#1a1a1a', acc2: '#8a6d12' };
const CSS = `*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif;background:var(--bg);color:var(--ink);padding-bottom:84px}
header{display:flex;align-items:center;gap:10px;padding:12px 14px;background:var(--card);border-bottom:3px solid var(--acc);position:sticky;top:0;z-index:5}
header img{width:44px;height:44px;object-fit:contain;border-radius:8px}header h1{font-size:1.15rem;margin:0}
.wrap{max-width:720px;margin:auto;padding:10px 12px}input,textarea,select,button{font:inherit}
.in{width:100%;min-height:44px;border:1px solid #bbb;border-radius:10px;padding:8px 10px;background:#fff;color:#111}
.chips{display:flex;gap:6px;overflow-x:auto;padding:8px 0}.chip{border:1px solid var(--acc);background:var(--card);color:var(--ink);border-radius:18px;padding:6px 12px;white-space:nowrap;min-height:36px}
.chip.on{background:var(--acc);color:var(--onacc)}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.it{background:var(--card);border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:6px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
.ph{height:96px;border-radius:8px;background:#eee;display:flex;align-items:center;justify-content:center;font-size:2rem;color:#999;overflow:hidden}.ph img{width:100%;height:100%;object-fit:cover}
.nm{font-weight:600;min-height:2.4em}.pr{font-weight:700}.pr s{color:#888;font-weight:400;margin-inline-start:6px}.pn{font-size:.8rem;color:var(--acc2)}
.ok{color:#1b7f3b;font-size:.85rem}.no{color:#b3261e;font-size:.85rem}.btn{border:0;border-radius:10px;min-height:44px;padding:8px 12px;background:var(--acc);color:var(--onacc);font-weight:700;cursor:pointer}
.btn[disabled]{opacity:.45}.btn.g{background:transparent;border:1px solid var(--acc);color:var(--ink)}.qty{display:flex;align-items:center;gap:6px}.qty b{min-width:2em;text-align:center}
.qty button{width:40px;height:40px;border-radius:50%;border:1px solid var(--acc);background:var(--card);color:var(--ink);font-size:1.2rem}
.bar{position:fixed;bottom:0;left:0;right:0;background:var(--card);border-top:1px solid #ddd;padding:10px 14px;display:flex;gap:10px;align-items:center;justify-content:space-between;z-index:6}
.f{display:block;margin:10px 0}.f span{display:block;margin-bottom:4px;font-weight:600}.row{display:flex;gap:8px;align-items:center}.grow{flex:1}
.line{display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid #e5e5e5}.err{color:#b3261e;font-weight:600;margin:8px 0}.note{color:#666;font-size:.9rem}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}`;
// הסקריפט של הדף: קטלוג, חיפוש, קטגוריות, סל, פרטים ושליחה. כל טקסט מהשרת נכנס דרך textContent (בלי innerHTML לנתונים)
const JS = `
var C=JSON.parse(document.getElementById('cfg').textContent),S={items:[],cats:[],cat:'',q:'',cart:{},rid:'',step:'cat'};
var $=function(id){return document.getElementById(id)},main=$('main'),bar=$('bar');
function el(t,a,k){var e=document.createElement(t);if(a)for(var x in a){if(x==='text')e.textContent=a[x];else if(x==='cls')e.className=a[x];else e.setAttribute(x,a[x])}(k||[]).forEach(function(c){if(c)e.appendChild(c)});return e}
function ils(v){return '\\u20aa'+(Math.round(v*100)/100).toLocaleString('he-IL',{minimumFractionDigits:0,maximumFractionDigits:2})}
function rid(){var a=new Uint8Array(16);crypto.getRandomValues(a);return Array.from(a,function(b){return('0'+b.toString(16)).slice(-2)}).join('').slice(0,24)}
function api(body){return fetch(location.pathname+'?b='+encodeURIComponent(C.b),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){if(!r.ok)throw new Error(j.error||'שגיאה. נסו שוב.');return j})})}
function byId(id){for(var i=0;i<S.items.length;i++)if(S.items[i].id===id)return S.items[i];return null}
function cnt(){var n=0;for(var k in S.cart)n+=S.cart[k];return n}
function sum(){var t=0;for(var k in S.cart){var p=byId(k);if(p)t+=p.p*S.cart[k]}return Math.round(t*100)/100}
function add(id,d){var v=(S.cart[id]||0)+d;if(v<=0)delete S.cart[id];else S.cart[id]=Math.min(999,v);draw()}
function qtyBox(p){return el('div',{cls:'qty'},[el('button',{type:'button','aria-label':'פחות',text:'−'}),el('b',{text:String(S.cart[p.id]||0)}),el('button',{type:'button','aria-label':'עוד',text:'+'})])}
function card(p){var ph=el('div',{cls:'ph'});if(p.img)ph.appendChild(el('img',{src:p.img,alt:'',loading:'lazy'}));else ph.textContent=p.n.charAt(0);
 var pr=el('div',{cls:'pr',text:ils(p.p)});if(p.op)pr.appendChild(el('s',{text:ils(p.op)}));
 var b=el('div',{cls:'it'},[ph,el('div',{cls:'nm',text:p.n}),pr,p.pn?el('div',{cls:'pn',text:'מבצע: '+p.pn}):null,el('div',{cls:p.out?'no':'ok',text:p.out?'אזל':'במלאי'})]);
 if(!p.out){if(S.cart[p.id]){var q=qtyBox(p);q.children[0].onclick=function(){add(p.id,-1)};q.children[2].onclick=function(){add(p.id,1)};b.appendChild(q)}else{var a=el('button',{cls:'btn',type:'button',text:'הוספה לסל'});a.onclick=function(){add(p.id,1)};b.appendChild(a)}}
 return b}
function drawCat(){main.textContent='';var s=el('input',{cls:'in',type:'search',placeholder:'חיפוש מוצר','aria-label':'חיפוש מוצר'});s.value=S.q;s.oninput=function(){S.q=s.value;list()};main.appendChild(s);
 if(S.cats.length){var ch=el('div',{cls:'chips',role:'group','aria-label':'קטגוריות'});[{id:'',n:'הכול'}].concat(S.cats).forEach(function(c){var b=el('button',{cls:'chip'+(S.cat===c.id?' on':''),type:'button',text:c.n,'aria-pressed':String(S.cat===c.id)});b.onclick=function(){S.cat=c.id;drawCat()};ch.appendChild(b)});main.appendChild(ch)}
 main.appendChild(el('div',{id:'grid',cls:'grid'}));list()}
function list(){var g=$('grid');if(!g)return;g.textContent='';var q=S.q.trim().toLowerCase();var L=S.items.filter(function(p){return(!S.cat||p.c===S.cat)&&(!q||p.n.toLowerCase().indexOf(q)>=0)});
 if(!L.length)g.appendChild(el('p',{cls:'note',text:'לא נמצאו מוצרים'}));L.forEach(function(p){g.appendChild(card(p))})}
function drawBar(){bar.textContent='';if(S.step==='done'){bar.hidden=true;return}bar.hidden=false;var n=cnt();
 if(S.step==='cat'){bar.appendChild(el('div',{text:n?n+' פריטים · '+ils(sum()):'הסל ריק'}));var b=el('button',{cls:'btn',type:'button',text:'לסל ולפרטים'});b.disabled=!n;b.onclick=function(){S.step='cart';draw()};bar.appendChild(b)}
 else{var k=el('button',{cls:'btn g',type:'button',text:'חזרה לקטלוג'});k.onclick=function(){S.step='cat';draw()};bar.appendChild(k);bar.appendChild(el('b',{text:'סה"כ משוער '+ils(sum())}))}}
function fld(lbl,inp){return el('label',{cls:'f'},[el('span',{text:lbl}),inp])}
function drawCart(){main.textContent='';main.appendChild(el('h2',{text:'הסל שלי'}));
 Object.keys(S.cart).forEach(function(id){var p=byId(id);if(!p)return;var q=qtyBox(p);q.children[0].onclick=function(){add(id,-1)};q.children[2].onclick=function(){add(id,1)};
  main.appendChild(el('div',{cls:'line'},[el('div',{cls:'grow'},[el('div',{text:p.n}),el('div',{cls:'note',text:ils(p.p)+' ליחידה'})]),q]))});
 if(!cnt()){main.appendChild(el('p',{cls:'note',text:'הסל ריק'}));return}
 var f=el('form',{novalidate:''});var nm=el('input',{cls:'in',name:'name',maxlength:'60',autocomplete:'name',required:''}),ph=el('input',{cls:'in',name:'phone',type:'tel',inputmode:'tel',maxlength:'20',autocomplete:'tel',dir:'ltr',required:''});
 var sh=el('select',{cls:'in',name:'ship'},[el('option',{value:'pick',text:'איסוף עצמי'}),el('option',{value:'ship',text:'משלוח'})]);var ad=el('input',{cls:'in',name:'addr',maxlength:'150',autocomplete:'street-address'});
 var adl=fld('כתובת למשלוח',ad);adl.hidden=true;sh.onchange=function(){adl.hidden=sh.value!=='ship'};var nt=el('textarea',{cls:'in',name:'note',maxlength:'250',rows:'2'});
 var hp=el('div',{cls:'hp','aria-hidden':'true'},[el('input',{name:'hp',tabindex:'-1',autocomplete:'off'})]);var er=el('p',{cls:'err',role:'alert'});
 var go=el('button',{cls:'btn',type:'submit',text:'שליחת ההזמנה',style:'width:100%'});
 [fld('שם מלא',nm),fld('טלפון',ph),fld('איך לקבל את ההזמנה',sh),adl,fld('הערה (לא חובה)',nt),hp,er,el('p',{cls:'note',text:'המחיר הסופי נקבע בעסק לפי המחירון והמבצעים בזמן השליחה.'}),go].forEach(function(x){f.appendChild(x)});
 f.onsubmit=function(ev){ev.preventDefault();er.textContent='';if(!nm.value.trim())return er.textContent='נא למלא שם';if(!/^[0-9+\\-\\s]{9,16}$/.test(ph.value.trim()))return er.textContent='נא למלא טלפון תקין';if(sh.value==='ship'&&!ad.value.trim())return er.textContent='נא למלא כתובת';
  go.disabled=true;go.textContent='שולחים…';if(!S.rid)S.rid=rid();
  api({op:'send',reqId:S.rid,cart:Object.keys(S.cart).map(function(id){return{id:id,q:S.cart[id]}}),name:nm.value,phone:ph.value,ship:sh.value,addr:ad.value,note:nt.value,hp:f.hp.value})
  .then(function(r){S.step='done';S.res=r;S.cart={};draw()}).catch(function(e){er.textContent=e.message;go.disabled=false;go.textContent='שליחת ההזמנה'})};
 main.appendChild(f)}
function drawDone(){var r=S.res||{};main.textContent='';main.appendChild(el('h2',{text:'תודה! ההזמנה התקבלה'}));main.appendChild(el('p',{text:'מספר הזמנה: '+r.no}));main.appendChild(el('p',{text:'סכום: '+ils(r.total||0)}));
 main.appendChild(el('p',{cls:'note',text:'נציג מהעסק יחזור אליך לאישור.'}));if(r.pay){var a=el('a',{cls:'btn',href:r.pay,target:'_blank',rel:'noopener noreferrer',text:'לתשלום',style:'display:block;text-align:center;text-decoration:none;line-height:44px'});main.appendChild(a)}}
function draw(){if(S.step==='cat')drawCat();else if(S.step==='cart')drawCart();else drawDone();drawBar()}
main.textContent='טוען…';api({op:'cat'}).then(function(r){S.items=r.items||[];S.cats=r.cats||[];draw()}).catch(function(e){main.textContent=e.message});
`;
async function pageOf(res, bizId) {
  const br = await require('./public-brand')._core.brandOf(bizId);
  const col = Object.assign({}, COL0, (br && br.colors) || {});
  const nonce = crypto.randomBytes(16).toString('base64');
  const name = (br && br.name) || 'הזמנה';
  const cfg = JSON.stringify({ b: bizId }).replace(/</g, '\\u003c');
  const vars = Object.keys(COL0).map((k) => '--' + k + ':' + col[k]).join(';');
  res.status(200).set(Object.assign({}, HDR, { 'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data: https:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` }))
    .send('<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">'
      + '<title>' + esc(name) + ' – הזמנה</title><style>:root{' + vars + '}' + CSS + '</style></head><body>'
      + '<header>' + (br && br.logo ? '<img src="' + esc(br.logo) + '" alt="">' : '') + '<h1>' + esc(name) + '</h1></header>'
      + '<main id="main" class="wrap" aria-live="polite"></main><div id="bar" class="bar"></div>'
      + '<script type="application/json" id="cfg">' + cfg + '</script><script nonce="' + nonce + '">' + JS + '</script></body></html>');
}

async function handle(req, res, now) {
  res.set('X-Content-Type-Options', 'nosniff');
  const ip = String(req.ip || (req.headers && req.headers['x-forwarded-for']) || '?').split(',')[0].trim();
  const json = (code, o) => res.status(code).set({ 'Cache-Control': 'no-store' }).json(o);
  if (req.method !== 'GET' && req.method !== 'POST') return json(405, { error: 'method' });
  if (limited(ip, now)) return req.method === 'GET' ? deadPage(res, 429, 'יותר מדי בקשות. נסו שוב בעוד דקה.') : json(429, { error: 'יותר מדי בקשות. נסו שוב בעוד דקה.' });
  const bizId = String((req.query && req.query.b) || '');
  const b = T.BIZ_RE.test(bizId) ? await bizOf(bizId) : null;
  if (req.method === 'GET') return b ? pageOf(res, bizId) : deadPage(res, 404, 'דף ההזמנות לא פעיל כרגע.');
  if (!b) return json(404, { error: 'דף ההזמנות לא פעיל כרגע.' });
  if (req.rawBody && req.rawBody.length > BODY_MAX) return json(413, { error: 'הבקשה גדולה מדי' });
  const x = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
  if (!x) return json(400, { error: 'בקשה לא תקינה' });
  try {
    if (x.op === 'cat') return json(200, await inBiz(b, () => catalog(b)));
    if (x.op === 'send') {
      if (typeof x.hp === 'string' && x.hp) return json(200, { ok: true, no: 0, total: 0 }); // רובוט – לא נוצר כלום
      return json(200, await inBiz(b, () => send(b, x, ip, now)));
    }
    return json(400, { error: 'בקשה לא תקינה' });
  } catch (e) {
    if (e instanceof Bad) return json(e.code, { error: e.message });
    throw e;
  }
}

exports.ordWeb = onRequest({ region: LEGACY_REGION, maxInstances: 5, timeoutSeconds: 30, memory: '256MiB' }, async (req, res) => {
  try { await handle(req, res, Date.now()); } catch (e) {
    logger.error('ordWeb failed', { reason: 'internal', name: e && e.name, code: e && e.code });
    if (!res.headersSent) res.status(500).json({ error: 'שגיאה. נסו שוב.' });
  }
});
Object.defineProperty(exports, '_core', { enumerable: false, value: { handle, catalog, cleanSend, pageUrl, notifyStaff, hits, SRC, SEND_LIM, brsOf, brPick, brPrice, outOf, stockBrs } }); // brsOf/brPick/brPrice – גם למחיר האתר (web-price.js); outOf/stockBrs – גם לסנכרון קטלוג האתר (site-cat.js). ייצוא בלבד
