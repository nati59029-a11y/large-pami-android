'use strict';
// "הקטלוג בווצאפ" (27.12.2026): הקטלוג שהלקוחות רואים בפרופיל העסק – תמונות, מחירים וקטגוריות מהמלאי. מנהל בלבד (אותו שער כמו secWaProf).
// secWaCat { op:'get' } מצב · { op:'start' } חיבור או יצירה · { op:'set', vis?, cart?, auto? } · { op:'sync' } עכשיו · { op:'hide', pid, on } מוצר מוסתר מהקטלוג
// sec_cfg/wacat { cat:{id,name}, auto, vis, cart, hide:[pid], sets, at, n, err, handles, bad } · sec_cfg/wacat_s { m: { pid: חתימה } } – שרת בלבד.
// secWaCatTick: פעם בשעה מעדכן מחיר, מלאי ותמונות (רק מה שהשתנה). הלוגיקה: lib/wa-cat.js
const { HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { onCall, LEGACY_REGION } = require('./lib/region');
const { inputObject } = require('./lib/roles');
const T = require('./lib/tenant');
const WE = require('./lib/wa-es');
const WT = require('./lib/wa-tok');
const C = require('./lib/wa-cat');
const PI = require('./lib/prod-img');
const S = require('./secretary')._core;
const WA = require('./secretary-wa')._core;
const PROF = () => require('./secretary-wa-prof')._core;
const WA_APP_SECRET = defineSecret('WA_APP_SECRET');
const sv = (s) => { try { return s.value() || ''; } catch (e) { return ''; } };
const { bad, pre, wrap } = S;
const LOCK = 5 * 60000;

async function conn(db, bizId, o) { // { token, pnid, waba, num }
  const s = await db.doc('sec_cfg/wa').get(), cfg = WA.waCfgOf(s);
  if (!cfg.pnid) throw pre('not-connected', 'אין מספר ווצאפ מחובר');
  const token = o && o.token !== undefined ? o.token : await WT.tokHere(db, sv(WA.WA_ACCESS_TOKEN), bizId);
  if (!token) throw pre('no-token', 'אין חיבור פעיל לווצאפ של העסק. אפשר לחבר מחדש.');
  const cs = (await db.doc('sec_cfg/wacat').get()).data() || {};
  let waba = [s.get('waba'), cs.waba].map((x) => String(x || '')).find((x) => C.ID_RE.test(x)) || '';
  if (!waba) for (const w of (await WE.wabaTargets(WE.cfgOf(), sv(WA_APP_SECRET), token)) || []) if (await WE.wabaHasPhone(token, w, cfg.pnid)) { waba = w; break; }
  if (!waba) throw pre('no-waba', 'לא נמצא חשבון הווצאפ של העסק אצל Meta. פנו למנהל המערכת.');
  if (cs.waba !== waba) await db.doc('sec_cfg/wacat').set({ waba }, { merge: true });
  let num = String(cs.num || '');
  if (!num) { const r = await WE.gcall('GET', cfg.pnid, { token, query: { fields: 'display_phone_number' } }); num = String((r.j && r.j.display_phone_number) || '').replace(/\D/g, ''); if (!/^\d{8,15}$/.test(num)) throw pre('no-num', 'לא נמצא מספר הווצאפ של העסק. נסו שוב.'); await db.doc('sec_cfg/wacat').set({ num }, { merge: true }); }
  return { token, pnid: cfg.pnid, waba, num };
}
async function desired(db, bizId, biz, cs, num) {
  const [P, K, oc, brs] = await Promise.all([db.collection('prod').orderBy('im').limit(C.ITEMS_MAX).get(), db.collection('cat').limit(1000).get(), db.doc('ordcfg/main').get(), require('./secretary-google')._core.ordBrs(biz)]);
  const ids = brs.filter((b) => b.on !== false).map((b) => b.id), use = ids.length ? ids : ['_'], cats = new Map(K.docs.map((d) => [d.id, d.get('name')]));
  const x = { bizId, br: use[0], brs: use, src: (oc.exists && oc.get('src')) || {}, num, brand: biz.name || (biz.brand && biz.brand.name) || '', cats, hide: new Set(cs.hide || []) };
  const items = P.docs.map((d) => C.itemOf(Object.assign({}, d.data(), { id: d.id }), x)).filter(Boolean);
  const want = new Map(); for (const it of items) if (it.custom_label_0) { const d = P.docs.find((y) => y.id === C.pidOf(it.id)); want.set(d.get('cat'), it.product_type); }
  return { items, want, pics: P.docs.filter((d) => PI.imgs(d.data()).length).length, full: P.size >= C.ITEMS_MAX };
}
async function syncNow(db, bizId, biz, o) {
  const ref = db.doc('sec_cfg/wacat'), now = (o && o.now) || Date.now();
  const cs = await db.runTransaction(async (tx) => { const s = await tx.get(ref), d = s.data() || {}; if (!d.cat || !d.cat.id) throw pre('no-cat', 'הקטלוג עוד לא חובר'); if (d.lk > now) throw pre('busy', 'העדכון כבר רץ. נסו שוב בעוד דקה.'); tx.set(ref, { lk: now + LOCK }, { merge: true }); return d; });
  try {
    const c = await conn(db, bizId, o), mref = db.doc('sec_cfg/wacat_s'), have = ((await mref.get()).data() || {}).m || {};
    // תוצאות של השליחה הקודמת: מה ש-Meta דחתה נשלח שוב
    let lost = [];
    if (cs.bads && cs.bads.length) lost = cs.bads;
    const h0 = Object.assign({}, have); for (const p of lost) if (h0[p]) h0[p] = 'x';
    const { items, want, pics, full } = await desired(db, bizId, biz, cs, c.num), d = C.diff(items, h0);
    let handles = [], rej = [];
    if (d.reqs.length) { const r = await C.push(c.token, cs.cat.id, d.reqs); handles = r.handles; rej = r.bad; }
    for (const b of rej) if (b.id && d.next[b.id]) d.next[b.id] = 'x';
    await mref.set({ m: d.next, at: now });
    const st = await C.sets(c.token, cs.cat.id, want, cs.sets || {}); // אחרי המוצרים – כדי שהקטגוריה לא תהיה ריקה
    await ref.set({ sets: st, at: now, n: items.length, pics, full, err: '', chg: d.reqs.length, bads: [] }, { mergeFields: ['sets', 'at', 'n', 'pics', 'full', 'err', 'chg', 'bads'] });
    if (d.reqs.length) await ref.set({ handles, bad: rej.slice(0, 20) }, { mergeFields: ['handles', 'bad'] });
    return { n: items.length, chg: d.reqs.length };
  } catch (e) { await ref.set({ err: String((e instanceof HttpsError && e.message) || 'העדכון נכשל').slice(0, 400), errAt: now }, { merge: true }).catch(() => {}); throw e; } finally { await ref.set({ lk: 0 }, { merge: true }).catch(() => {}); }
}
// מצב השליחה האחרונה אצל Meta: פריטים שנדחו נשמרים (bads) ויישלחו שוב בעדכון הבא
async function check(db, token, cs) {
  if (!Array.isArray(cs.handles) || !cs.handles.length || !cs.cat) return cs;
  let done = true, B = (cs.bad || []).slice(), ids = new Set(B.map((x) => x.id).filter(Boolean));
  for (const h of cs.handles) { const r = await C.status(token, cs.cat.id, h); if (!r.done) done = false; r.ids.forEach((i) => ids.add(i)); B = B.concat(r.bad); }
  if (!done) return Object.assign({}, cs, { wait: true });
  const up = { handles: [], bad: B.slice(0, 20), bads: [...ids].slice(0, 500) }; await db.doc('sec_cfg/wacat').set(up, { mergeFields: ['handles', 'bad', 'bads'] });
  return Object.assign({}, cs, up);
}
async function view(db, c, cs0) {
  let cs = cs0, set = null, perm = '';
  if (c) try { set = await C.settings(c.token, c.pnid); cs = await check(db, c.token, cs); } catch (e) { if (!(e instanceof HttpsError)) throw e; perm = e.message; }
  const names = new Map(), L = [...new Set((cs.bad || []).map((x) => x.id).concat(cs.hide || []))].filter(Boolean).slice(0, 300);
  if (L.length) (await db.getAll(...L.map((i) => db.doc('prod/' + i)))).forEach((d) => names.set(d.id, d.exists ? String(d.get('name') || '') : ''));
  return { ok: true, connected: !!c, cat: cs.cat ? { name: cs.cat.name } : null, vis: set ? set.vis : null, cart: set ? set.cart : null, auto: cs.auto !== false, at: cs.at || 0, n: cs.n || 0, pics: cs.pics || 0, full: cs.full === true, err: perm || cs.err || '', wait: cs.wait === true,
    cats: Object.values(cs.sets || {}).map((x) => x.n), bad: (cs.bad || []).map((x) => ({ n: names.get(x.id) || '', m: x.m })), hide: (cs.hide || []).map((id) => ({ id, n: names.get(id) || 'מוצר שנמחק' })), link: c ? 'https://wa.me/c/' + c.num : '' };
}
async function run(input, a, o) {
  const { who, db } = a, ref = db.doc('sec_cfg/wacat'), op = String(input.op || ''), biz = (T.scope() || {}).biz || who.biz || {};
  if (!['get', 'start', 'set', 'sync', 'hide'].includes(op)) throw bad('bad-op', 'פעולה לא מוכרת');
  let c = null;
  try { c = await conn(db, who.bizId, o); } catch (e) { if (op !== 'get' || !(e instanceof HttpsError)) throw e; return Object.assign(await view(db, null, (await ref.get()).data() || {}), { err: e.message, connected: e.details && e.details.reason !== 'not-connected' }); }
  const log = (act, note) => db.collection('sec_log').doc().set(Object.assign(S.logData(who.uid, a.sa ? 'sa' : 'mgr', act, { note: note || '' }), { ch: 'wa' }));
  if (op === 'start') {
    const cs = (await ref.get()).data() || {};
    let cat = await C.linked(c.token, c.waba);
    if (!cat) { cat = cs.mk && C.ID_RE.test(String(cs.mk.id)) ? cs.mk : await C.create(c.token, c.waba, 'קטלוג ווצאפ' + (biz.name ? ' – ' + String(biz.name).slice(0, 60) : '')); await ref.set({ mk: cat }, { merge: true }); await C.link(c.token, c.waba, cat.id); } // נוצר ולא חובר – לא יוצרים שני
    if (cs.cat && cs.cat.id !== cat.id) { await db.doc('sec_cfg/wacat_s').set({ m: {}, at: 0 }); await ref.set({ sets: {}, handles: [], bad: [], bads: [] }, { mergeFields: ['sets', 'handles', 'bad', 'bads'] }); }
    await ref.set({ cat, auto: cs.auto !== false }, { merge: true }); await log('waCat', 'start'); await syncNow(db, who.bizId, biz, o);
  } else if (op === 'sync') { await syncNow(db, who.bizId, biz, o); await log('waCat', 'sync'); } else if (op === 'set') {
    for (const k of ['vis', 'cart', 'auto']) if (input[k] !== undefined && typeof input[k] !== 'boolean') throw bad('bad-val', 'ערך לא תקין');
    if (input.auto !== undefined) await ref.set({ auto: input.auto }, { merge: true });
    if (input.vis !== undefined || input.cart !== undefined) {
      if (input.vis === true && !((await ref.get()).get('n') > 0)) throw pre('empty', 'עוד אין מוצרים בקטלוג. קודם מוסיפים תמונות למוצרים.');
      const s = await C.settings(c.token, c.pnid); await C.setSettings(c.token, c.pnid, { vis: input.vis !== undefined ? input.vis : s.vis, cart: input.cart !== undefined ? input.cart : s.cart });
    }
    await log('waCat', ['vis', 'cart', 'auto'].filter((k) => input[k] !== undefined).map((k) => k + '=' + input[k]).join(','));
  } else if (op === 'hide') {
    const pid = String(input.pid || ''); if (!/^[A-Za-z0-9_-]{1,96}$/.test(pid)) throw bad('bad-pid', 'מוצר לא מוכר');
    await db.runTransaction(async (tx) => { const s = await tx.get(ref), h = ((s.data() || {}).hide || []).filter((x) => x !== pid); if (input.on === true) { if (h.length >= 300) throw pre('max', 'אפשר להסתיר עד 300 מוצרים'); h.push(pid); } tx.set(ref, { hide: h }, { merge: true }); });
    if (((await ref.get()).data() || {}).cat) await syncNow(db, who.bizId, biz, o);
  }
  return view(db, c, (await ref.get()).data() || {});
}
async function tick(o) {
  const out = { ok: 0, chg: 0, err: 0 };
  for (const biz of await T.bizzesWith('secretary')) {
    if (biz.status !== 'active' || !biz.features || biz.features.secretary !== true) continue;
    await T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, async () => {
      const db = T.tdb(), cs = (await db.doc('sec_cfg/wacat').get()).data() || {};
      if (!cs.cat || cs.auto === false) return;
      try { try { const c = await conn(db, biz.bizId, o); await check(db, c.token, cs); } catch (e) { /* הבדיקה רשות */ } const r = await syncNow(db, biz.bizId, biz, o); out.ok++; out.chg += r.chg; } catch (e) { out.err++; logger.warn('wa-cat: tick failed', { reason: (e && e.details && e.details.reason) || (e && e.name) }); }
    });
  }
  return out;
}
const call = wrap('secWaCat', async (request) => { const input = inputObject(request); return run(input, await PROF().authz(request)); });
const SECRETS = [WA.WA_ACCESS_TOKEN, WT.WA_TOK_KEY, WA_APP_SECRET];
exports.secWaCat = onCall({ secrets: SECRETS, timeoutSeconds: 300, memory: '512MiB' }, call);
exports.secWaCatTick = onSchedule({ region: LEGACY_REGION, schedule: 'every 60 minutes', timeZone: 'Asia/Jerusalem', timeoutSeconds: 540, memory: '512MiB', secrets: SECRETS }, async () => { const r = await tick(); if (r.ok || r.err) logger.info('secWaCatTick', r); });
Object.defineProperty(exports, '_core', { enumerable: false, value: { run, syncNow, tick, desired } });
