'use strict';
// הקטלוג של העסק בווצאפ (27.12.2026): מה נשלח ל-Meta ואיך. בלי Firestore – נבדק ב-tests/wa-cat.unit.test.js. ההגדרות, הסנכרון והתזמון – secretary-wa-cat.js
// Catalog API לפי התיעוד הציבורי (items_batch, product_sets, product_catalogs, whatsapp_commerce_settings) – (לא מאומת מול החשבון האמיתי).
// פריט: id = 'lp_' + מזהה המוצר. נוגעים רק בפריטים ובקטגוריות שנוצרו מכאן: פריט שמישהו הוסיף ידנית אצל Meta לא משתנה ולא נמחק.
const crypto = require('crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const WE = require('./wa-es');
const P = require('./wa-prof');
const PI = require('./prod-img');
const SO = require('./sec-ord');

const PRE = 'lp_', ID_RE = /^\d{5,25}$/, BATCH = 1000, ITEMS_MAX = 5000;
const idOf = (pid) => PRE + pid, pidOf = (rid) => { const m = /^lp_([A-Za-z0-9_-]{1,96})$/.exec(String(rid || '')); return m ? m[1] : ''; };
const pre = (reason, message) => new HttpsError('failed-precondition', message, { reason });
const cl = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const lab = (cat) => 'lpc_' + String(cat || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);

// פריט לקטלוג, או null. מחיר: לצרכן, כולל מע"מ, של הסניף הראשון – כמו באתר. בלי הערות פנימיות, עלות, ספק או כמות.
// x = { bizId, br, brs, src, num, brand, cats: Map(id → שם), hide: Set }
function itemOf(p, x) {
  const im = PI.imgs(p), price = SO.priceOf(p, null, x.br), name = cl(p.name, 100);
  if (!im.length || !name || p.on === false || !(price > 0) || x.hide.has(p.id)) return null;
  const cn = p.cat ? cl(x.cats.get(p.cat), 100) : '', out = x.stk !== false && x.brs.every((b) => SO.isOut(p, x.src[b] && x.src[b] !== 'stock' && x.brs.includes(x.src[b]) ? x.src[b] : b));
  return Object.assign({ id: idOf(p.id), title: name, description: name + (cn ? ' · ' + cn : '') + '\nלהזמנה או לשאלה – כתבו לנו כאן בווצאפ.', availability: out ? 'out of stock' : 'in stock', condition: 'new',
    price: (price / 100).toFixed(2) + ' ILS', link: 'https://wa.me/' + x.num + '?text=' + encodeURIComponent('שלום, רציתי להזמין: ' + name), image: im.map((i) => ({ url: PI.url(x.bizId, p.id, i) })), brand: cl(x.brand, 100) || 'העסק' },
  cn ? { product_type: cn, custom_label_0: lab(p.cat) } : { product_type: '', custom_label_0: '' });
}
const sigOf = (it) => crypto.createHash('sha1').update(JSON.stringify(it)).digest('base64url').slice(0, 12);
// have = { מזהה מוצר: חתימה } ממה שנשלח בפעם הקודמת → { reqs, next }
function diff(items, have) {
  const next = {}, reqs = [];
  for (const it of items) { const pid = pidOf(it.id), s = sigOf(it); next[pid] = s; if (have[pid] !== s) reqs.push({ method: 'UPDATE', data: it }); }
  for (const pid of Object.keys(have)) if (!next[pid]) reqs.push({ method: 'DELETE', data: { id: idOf(pid) } });
  return { reqs, next };
}

const PERM = 'Meta עוד לא נתנה לאפליקציה הרשאה לקטלוג. ב-Meta Business: משתמשי מערכת ← המשתמש של האפליקציה ← יצירת מפתח חדש, ולסמן גם את ההרשאה catalog_management (בנוסף לשתי ההרשאות של ווצאפ). את המפתח החדש שומרים במקום הקודם.';
function fail(step, r) {
  const e = r && r.j && r.j.error && typeof r.j.error === 'object' ? r.j.error : {}, code = Number(e.code) || 0, st = r ? r.status : 0;
  if (code === 3 || code === 10 || (code >= 200 && code <= 299) || st === 403 || (code === 100 && Number(e.error_subcode) === 33) || /catalog_management|missing permission/i.test(String(e.message || ''))) { logger.warn('wa-cat: no permission', { step, code }); return pre('cat-perm', PERM); }
  return P.metaFail('cat_' + step, r);
}
const go = async (step, method, path, o) => { const r = await WE.gcall(method, path, Object.assign({ ms: 30000 }, o)); if (!r.ok || !r.j || r.j.success === false) throw fail(step, r); return r.j; };
const rows = (j) => (j && Array.isArray(j.data) ? j.data : []);

// הקטלוג שמחובר לחשבון הווצאפ, או null
async function linked(token, waba) { const d = rows(await go('list', 'GET', waba + '/product_catalogs', { token, query: { fields: 'id,name', limit: 10 } })).find((x) => x && ID_RE.test(String(x.id))); return d ? { id: String(d.id), name: cl(d.name, 100) } : null; }
async function create(token, waba, name) {
  const w = await go('biz', 'GET', waba, { token, query: { fields: 'owner_business_info' } }), b = String((w.owner_business_info && w.owner_business_info.id) || '');
  if (!ID_RE.test(b)) throw pre('cat-biz', 'לא נמצא חשבון העסק אצל Meta. פנו למנהל המערכת.');
  const c = await go('create', 'POST', b + '/owned_product_catalogs', { token, json: { name, vertical: 'commerce' } });
  if (!ID_RE.test(String(c.id))) throw pre('cat-create', 'Meta לא יצרה את הקטלוג. נסו שוב.');
  return { id: String(c.id), name };
}
const link = (token, waba, id) => go('link', 'POST', waba + '/product_catalogs', { token, json: { catalog_id: id } });
async function settings(token, pnid) { const d = rows(await go('settings', 'GET', pnid + '/whatsapp_commerce_settings', { token }))[0] || {}; return { vis: d.is_catalog_visible === true, cart: d.is_cart_enabled !== false }; }
const setSettings = (token, pnid, v) => go('settings_set', 'POST', pnid + '/whatsapp_commerce_settings', { token, query: { is_catalog_visible: v.vis === true, is_cart_enabled: v.cart === true } });
// עד 1,000 פריטים בקריאה. done(מנה, handle, bad) נקרא אחרי כל מנה. לפי התיעוד: בלי handle – שום דבר מהמנה לא נקלט (גם פריטים תקינים)
async function push(token, cat, reqs, done) {
  for (let i = 0; i < reqs.length; i += BATCH) {
    const j = await go('items', 'POST', cat + '/items_batch', { token, json: { item_type: 'PRODUCT_ITEM', allow_upsert: true, requests: reqs.slice(i, i + BATCH) }, ms: 60000 });
    const h = Array.isArray(j.handles) && typeof j.handles[0] === 'string' ? j.handles[0].slice(0, 500) : '', bad = [];
    for (const v of Array.isArray(j.validation_status) ? j.validation_status : []) if (v && Array.isArray(v.errors) && v.errors.length) bad.push({ id: pidOf(v.retailer_id), m: P.cleanMsg(v.errors[0].message, 160) });
    await done(reqs.slice(i, i + BATCH), h, bad);
  }
}
async function status(token, cat, handle) {
  const d = rows(await go('status', 'GET', cat + '/check_batch_request_status', { token, query: { handle, load_ids_of_invalid_requests: true, fields: 'status,errors_total_count,errors,ids_of_invalid_requests' } }))[0] || {};
  const E = (Array.isArray(d.errors) ? d.errors : []).filter((e) => e && pidOf(e.id)), ids = Array.isArray(d.ids_of_invalid_requests) ? d.ids_of_invalid_requests.map(pidOf).filter(Boolean) : [];
  return { done: d.status === 'finished', n: Number(d.errors_total_count) || 0, ids: [...new Set(ids.concat(E.map((e) => pidOf(e.id))))], bad: E.slice(0, 20).map((e) => ({ id: pidOf(e.id), m: P.cleanMsg(e.message, 160) })) };
}
// קטגוריות: "סט" לכל קטגוריה שיש בה פריטים, לפי תווית קבועה. sets = { קטגוריה: { id, n } }
async function sets(token, cat, want, have, saved) {
  const next = Object.assign({}, have); let k = 0;
  for (const [c, n] of want) {
    let h = next[c];
    if (h && h.n === n) continue;
    if (h) { const r = await WE.gcall('POST', h.id, { token, json: { name: n } }), e = (r.j && r.j.error) || {}; if (r.ok) { next[c] = { id: h.id, n }; continue; } if (Number(e.code) !== 100) throw fail('set_name', r); h = null; delete next[c]; } // 100: הקטגוריה נמחקה אצל Meta – יוצרים מחדש
    const r = await WE.gcall('POST', cat + '/product_sets', { token, json: { name: n, retailer_id: lab(c), filter: { custom_label_0: { eq: lab(c) } } }, ms: 30000 });
    let id = r.ok && r.j ? String(r.j.id || '') : '';
    if (!id && Number(r.j && r.j.error && r.j.error.code) === 10803) { const f = rows(await go('sets', 'GET', cat + '/product_sets', { token, query: { fields: 'id,retailer_id', retailer_id: lab(c), limit: 5 } })).find((x) => x && x.retailer_id === lab(c)); id = f ? String(f.id) : ''; if (!id) continue; } // נוצר בעבר והתשובה אבדה
    if (!ID_RE.test(id)) throw fail('set', r);
    next[c] = { id, n }; if (saved && ++k % 10 === 0) await saved(next); // חיבור ראשון עם הרבה קטגוריות: ההתקדמות נשמרת
  }
  for (const c of Object.keys(next)) if (!want.has(c)) { const r = await WE.gcall('DELETE', next[c].id, { token }); if (r.ok || (r.j && r.j.error && Number(r.j.error.code) === 100)) delete next[c]; }
  return next;
}
module.exports = { PRE, ID_RE, ITEMS_MAX, BATCH, idOf, pidOf, lab, itemOf, sigOf, diff, fail, linked, create, link, settings, setSettings, push, status, sets, PERM };
