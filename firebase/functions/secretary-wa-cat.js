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
  // החיבור הוחלף למספר אחר: המספר וחשבון הווצאפ השמורים כבר לא שייכים. חשבון אחר = קטלוג אחר, מתחילים חיבור מחדש (בקטלוג הישן לא נוגעים)
  const same = !cs.pn || cs.pn === cfg.pnid;
  let waba = [s.get('waba'), same ? cs.waba : ''].map((x) => String(x || '')).find((x) => C.ID_RE.test(x)) || '';
  if (!waba) for (const w of (await WE.wabaTargets(WE.cfgOf(), sv(WA_APP_SECRET), token)) || []) if (await WE.wabaHasPhone(token, w, cfg.pnid)) { waba = w; break; }
  if (!waba) throw pre('no-waba', 'לא נמצא חשבון הווצאפ של העסק אצל Meta. פנו למנהל המערכת.');
  if (cs.waba && cs.waba !== waba) { await db.doc('sec_cfg/wacat_s').set({ m: {}, at: 0 }); await db.doc('sec_cfg/wacat').set({ cat: null, mk: null, sets: {}, handles: [], bad: [], n: 0, at: 0, err: '' }, { mergeFields: ['cat', 'mk', 'sets', 'handles', 'bad', 'n', 'at', 'err'] }); }
  let num = same ? String(cs.num || '') : '';
  if (!num) { const r = await WE.gcall('GET', cfg.pnid, { token, query: { fields: 'display_phone_number' } }); num = String((r.j && r.j.display_phone_number) || '').replace(/\D/g, ''); if (!/^\d{8,15}$/.test(num)) throw pre('no-num', 'לא נמצא מספר הווצאפ של העסק. נסו שוב.'); }
  if (cs.waba !== waba || cs.num !== num || cs.pn !== cfg.pnid) await db.doc('sec_cfg/wacat').set({ waba, num, pn: cfg.pnid }, { merge: true });
  return { token, pnid: cfg.pnid, waba, num };
}
async function desired(db, bizId, biz, cs, num) {
  const [P, K, oc, brs] = await Promise.all([db.collection('prod').orderBy('im').limit(C.ITEMS_MAX).get(), db.collection('cat').limit(1000).get(), db.doc('ordcfg/main').get(), require('./secretary-google')._core.ordBrs(biz)]);
  const ids = brs.filter((b) => b.on !== false).map((b) => b.id), use = ids.length ? ids : ['_'], cats = new Map(K.docs.map((d) => [d.id, d.get('name')]));
  const x = { bizId, br: use[0], brs: use, src: (oc.exists && oc.get('src')) || {}, num, brand: biz.name || (biz.brand && biz.brand.name) || '', cats, hide: new Set(cs.hide || []), stk: (await db.doc('sec_cfg/wo').get()).get('stock') === true };
  const items = P.docs.map((d) => C.itemOf(Object.assign({}, d.data(), { id: d.id }), x)).filter(Boolean);
  const want = new Map(); for (const it of items) if (it.custom_label_0) { const d = P.docs.find((y) => y.id === C.pidOf(it.id)); want.set(d.get('cat'), it.product_type); }
  return { items, want, pics: P.docs.filter((d) => PI.imgs(d.data()).length).length, full: P.size >= C.ITEMS_MAX };
}
async function syncNow(db, bizId, biz, o) {
  const ref = db.doc('sec_cfg/wacat'), now = (o && o.now) || Date.now();
  const c = await conn(db, bizId, o), mref = db.doc('sec_cfg/wacat_s');
  await db.runTransaction(async (tx) => { const s = await tx.get(ref), d = s.data() || {}; if (!d.cat || !d.cat.id) throw pre('no-cat', 'הקטלוג עוד לא חובר'); if (d.lk > now) throw pre('busy', 'העדכון כבר רץ. נסו שוב בעוד דקה.'); tx.set(ref, { lk: now + LOCK, dirty: false }, { merge: true }); });
  try {
    await check(db, c.token, (await ref.get()).data()).catch((e) => { if (!(e instanceof HttpsError)) throw e; }); // מה ש-Meta דחתה מהשליחות הקודמות מסומן ונשלח שוב
    const cs = (await ref.get()).data(), m = Object.assign({}, ((await mref.get()).data() || {}).m), { items, want, pics, full } = await desired(db, bizId, biz, cs, c.num), d = C.diff(items, m);
    const H = (cs.handles || []).slice(), B = []; let miss = 0;
    if (d.reqs.length) {
      for (const r of d.reqs) m[C.pidOf(r.data.id)] = 'x'; // נרשם לפני השליחה: אם התשובה אבדה, הפריט עדיין ידוע לנו – יישלח שוב או יימחק
      await mref.set({ m, at: now });
      await C.push(c.token, cs.cat.id, d.reqs, async (part, h, bad) => {
        const no = new Set(bad.map((b) => b.id)); B.push(...bad);
        if (h) { H.push(h); for (const r of part) { const pid = C.pidOf(r.data.id); if (no.has(pid)) continue; if (r.method === 'DELETE') delete m[pid]; else m[pid] = d.next[pid]; } } else miss += part.length;
        await mref.set({ m, at: now }); await ref.set({ handles: H.slice(-60), bad: B.slice(0, 20) }, { mergeFields: ['handles', 'bad'] });
      });
    }
    const save = (st) => ref.set({ sets: st }, { mergeFields: ['sets'] });
    await save(await C.sets(c.token, cs.cat.id, want, cs.sets || {}, save)); // אחרי המוצרים – כדי שהקטגוריה לא תהיה ריקה
    await ref.set({ at: now, n: items.length, pics, full, err: miss ? 'Meta לא קלטה ' + miss + ' מוצרים, בגלל המוצרים שמופיעים כאן למטה. הם יישלחו שוב בעדכון הבא.' : '', chg: d.reqs.length }, { merge: true });
    return { n: items.length, chg: d.reqs.length };
  } catch (e) { await ref.set({ err: String((e instanceof HttpsError && e.message) || 'העדכון נכשל').slice(0, 400), errAt: now, dirty: true }, { merge: true }).catch(() => {}); throw e; } finally { await ref.set({ lk: 0 }, { merge: true }).catch(() => {}); }
}
// מצב השליחות אצל Meta: פריט שנדחה מסומן 'x' ויישלח שוב בעדכון הבא. שליחה שעוד נבדקת נשארת ברשימה
async function check(db, token, cs) {
  if (!cs || !Array.isArray(cs.handles) || !cs.handles.length || !cs.cat) return cs;
  const left = [], fin = [], ids = new Set(); let B = (cs.bad || []).slice();
  for (const h of cs.handles) { const r = await C.status(token, cs.cat.id, h); if (!r.done) { left.push(h); continue; } fin.push(h); r.ids.forEach((i) => ids.add(i)); B = B.concat(r.bad); }
  if (!fin.length) return Object.assign({}, cs, { wait: true });
  return db.runTransaction(async (tx) => {
    const ref = db.doc('sec_cfg/wacat'), mref = db.doc('sec_cfg/wacat_s'), a = (await tx.get(ref)).data() || {}, m = Object.assign({}, ((await tx.get(mref)).data() || {}).m);
    let n = 0; for (const i of ids) if (m[i] && m[i] !== 'x') { m[i] = 'x'; n++; }
    const up = { handles: (a.handles || []).filter((h) => !fin.includes(h)), bad: B.slice(0, 20) };
    if (n) tx.set(mref, { m, at: Date.now() }); tx.set(ref, up, { mergeFields: ['handles', 'bad'] });
    return Object.assign({}, a, up, left.length ? { wait: true } : {});
  });
}
async function view(db, c, cs0) {
  let cs = cs0, set = null, perm = '';
  if (c) try { set = await C.settings(c.token, c.pnid); if (!(cs.lk > Date.now())) cs = await check(db, c.token, cs); } catch (e) { if (!(e instanceof HttpsError)) throw e; perm = e.message; }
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
    if (input.seen !== true && (await C.settings(c.token, c.pnid)).vis) throw pre('vis-on', 'קטלוג כבר מוצג ללקוחות בחשבון הזה, ולכן המוצרים והמחירים ייראו להם מיד. צריך לאשר את זה.');
    const cs = (await ref.get()).data() || {};
    let cat = await C.linked(c.token, c.waba);
    if (!cat) { cat = cs.mk && C.ID_RE.test(String(cs.mk.id)) ? cs.mk : await C.create(c.token, c.waba, 'קטלוג ווצאפ' + (biz.name ? ' – ' + String(biz.name).slice(0, 60) : '')); await ref.set({ mk: cat }, { merge: true }); await C.link(c.token, c.waba, cat.id); } // נוצר ולא חובר – לא יוצרים שני
    if (cs.cat && cs.cat.id !== cat.id) { await db.doc('sec_cfg/wacat_s').set({ m: {}, at: 0 }); await ref.set({ sets: {}, handles: [], bad: [] }, { mergeFields: ['sets', 'handles', 'bad'] }); }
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
    if (((await ref.get()).data() || {}).cat) await syncNow(db, who.bizId, biz, o).catch(async (e) => { await ref.set({ dirty: true }, { merge: true }); if (!(e && e.details && e.details.reason === 'busy')) throw e; }); // עדכון אחר רץ עכשיו – יטופל בריצה הבאה, גם כשהעדכון האוטומטי כבוי
  }
  return view(db, c, (await ref.get()).data() || {});
}
async function tick(o) {
  const out = { ok: 0, chg: 0, err: 0 };
  for (const biz of await T.bizzesWith('secretary')) {
    if (biz.status !== 'active' || !biz.features || biz.features.secretary !== true) continue;
    await T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, async () => {
      const db = T.tdb(), cs = (await db.doc('sec_cfg/wacat').get()).data() || {};
      if (!cs.cat || (cs.auto === false && cs.dirty !== true)) return;
      try { const r = await syncNow(db, biz.bizId, biz, o); out.ok++; out.chg += r.chg; } catch (e) { out.err++; logger.warn('wa-cat: tick failed', { reason: (e && e.details && e.details.reason) || (e && e.name) }); }
    });
  }
  return out;
}
const call = wrap('secWaCat', async (request) => { const input = inputObject(request); return run(input, await PROF().authz(request)); });
const SECRETS = [WA.WA_ACCESS_TOKEN, WT.WA_TOK_KEY, WA_APP_SECRET];
exports.secWaCat = onCall({ secrets: SECRETS, timeoutSeconds: 300, memory: '512MiB' }, call);
exports.secWaCatTick = onSchedule({ region: LEGACY_REGION, schedule: 'every 60 minutes', timeZone: 'Asia/Jerusalem', timeoutSeconds: 540, memory: '512MiB', secrets: SECRETS }, async () => { const r = await tick(); if (r.ok || r.err) logger.info('secWaCatTick', r); });
Object.defineProperty(exports, '_core', { enumerable: false, value: { run, syncNow, tick, desired } });
