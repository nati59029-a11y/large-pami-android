'use strict';
// "מייל" ו"וואטסאפ" באפליקציה (22.12.2026, בקשת בעל העסק): כל ההתכתבויות של העסק במסך אחד, לקריאה ולמענה, למנהל ולעובדים שנבחרו.
//   mbxState  – מה מותר למשתמש המחובר + מונה "לא נקראו" (כל עובד; בלי הרשאה – תשובה ריקה)
//   mbxCfg    – מנהל העסק: מי רואה ומי עונה, ברירת המחדל לשיחות וואטסאפ, רשימת החסומות, משיכת היסטוריה
//   mbxMail   – Gmail של העסק: רשימה, חיפוש, שרשור, קובץ, שליחה, סימון. נקרא ישירות מ-Gmail – שום מייל לא נשמר כאן
//               קטגוריות (27.12.2026): list עם cat, ו-cats / catSet / catRm / sort / rule / catScan / catTrash / catBlk – למנהל בלבד. הכללים: lib/mbx-cat.js
//   mbxWa     – וואטסאפ של העסק: שיחות, הודעות, חיפוש, קובץ, שליחה, חסימת שיחה. הנתונים: lib/mbx-wa.js
//   mbxWork   – טריגר: היסטוריה גדולה, הורדת קבצים (Meta מוחקת אותם אחרי זמן), ומילוי ראשוני מההודעות שהמזכירה כבר קיבלה
// הגדרות: sec_cfg/mbx { mail:{uid:'r'|'w'}, mb:{uid:[box]}, wa:{uid:'r'|'w'}, waDef:'show'|'hide', hs:{at,n,prog,st} }
// שיחה חסומה: vis:'hide' + vby – רואה אותה רק מי שחסם (ומנהל־על שהוא מנהל בעסק). waDef:'hide' – שיחה שלא סומנה נראית רק למנהלים.
// מנהל־על שאינו מנהל של העסק – לא רואה תוכן. הכול נבדק כאן בכל קריאה; האוספים סגורים בחוקים.
const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { onCall, NEW_REGION } = require('./lib/region');
const { inputObject, requireStaff } = require('./lib/roles');
const T = require('./lib/tenant');
const G = require('./lib/sec-google');
const W = require('./lib/sec-wa');
const WE = require('./lib/wa-es');
const WT = require('./lib/wa-tok');
const M = require('./lib/mbx-mail');
const K = require('./lib/mbx-cat');
const S = require('./lib/mbx-wa');
const C = require('./secretary')._core;
const { bad, deny, pre, wrap, dayKey } = C;
const GG = () => require('./secretary-google')._core;
const WAC = () => require('./secretary-wa')._core;

const WA_ACCESS_TOKEN = defineSecret('WA_ACCESS_TOKEN');
const sv = (s) => { try { return s.value() || ''; } catch (e) { return ''; } };
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const UID = /^[A-Za-z0-9_-]{1,128}$/, SID = /^[A-Za-z0-9_-]{8,64}$/, GID = /^[A-Za-z0-9_-]{1,64}$/, BOX = /^gm[0-9a-f]{16}$/, HID = /^m[0-9a-f]{40}$/;
const FILE_MAX = 20 * 1024 * 1024, WA_UP = 15 * 1024 * 1024, MAIL_DAY = 450, WA_DAY = 2000, WA_IMG = 5 * 1024 * 1024;
const lvl = (v) => (v === 'w' || v === 'r' ? v : '');

function cfgOf(s) {
  const d = s && s.exists ? s.data() || {} : {}, pick = (o) => Object.fromEntries(Object.entries(obj(o)).filter(([k, v]) => UID.test(k) && lvl(v)));
  return { mail: pick(d.mail), wa: pick(d.wa), mb: obj(d.mb), waDef: d.waDef === 'hide' ? 'hide' : 'show', hs: obj(d.hs) };
}
const nameOf = (d, uid) => String(d.nm || d.name || String(d.email || '').split('@')[0] || uid).replace(/\s+/g, ' ').trim().slice(0, 60);
// מי הקורא ומה מותר לו. mgr = מנהל של העסק עצמו (מסמך admins) – ולא מנהל־על שנכנס לעסק
async function me(request) {
  const who = await requireStaff(request, { feature: 'secretary' });
  if (who.biz.status !== 'active') throw deny('biz-suspended', 'החשבון מושהה – פנה לספק');
  const db = T.tdb(), cfg = cfgOf(await db.doc('sec_cfg/mbx').get());
  const mgr = who.admin.exists, doc = mgr ? who.admin : who.staff;
  const wk = !mgr && who.role === 'employee';
  const name = nameOf(Object.assign({ email: (request.auth.token || {}).email }, doc.exists ? doc.data() : {}), who.uid);
  const boxes = mgr || !Array.isArray(cfg.mb[who.uid]) ? null : cfg.mb[who.uid];
  return { who, db, cfg, mgr, uid: who.uid, name, sa: mgr && !!who.superadmin, mail: mgr ? 'w' : wk ? lvl(cfg.mail[who.uid]) : '', wa: mgr ? 'w' : wk ? lvl(cfg.wa[who.uid]) : '', boxes };
}
const log = (db, x, act, extra) => db.collection('sec_log').doc().set(Object.assign(C.logData(x.uid, x.mgr ? 'mgr' : 'staff', act, extra), { ch: act.startsWith('mbxW') ? 'wa' : 'mail' })).catch(() => {});
async function take(db, k, max) {
  const ref = db.doc('sec_cfg/mbx_use'), d = dayKey(Date.now());
  await db.runTransaction(async (tx) => {
    const v = obj((await tx.get(ref)).get(k)), n = v.d === d ? v.n || 0 : 0;
    if (n >= max) throw new HttpsError('resource-exhausted', 'הגעתם למספר ההודעות היוצאות המרבי להיום (' + max + ').', { reason: 'out-limit' });
    tx.set(ref, { [k]: { d, n: n + 1 } }, { merge: true });
  });
}
// שליחה חד־פעמית: לחיצה כפולה או ניתוק באמצע לא שולחים פעמיים. fn נכשלה בוודאות – אפשר לנסות שוב; תוצאה לא ידועה – לא נשלח שוב לבד
async function once(db, x, id, fn) {
  if (typeof id !== 'string' || !SID.test(id)) throw bad('bad-send-id', 'מזהה שליחה לא תקין');
  const ref = db.doc('mbxs/' + x.uid.slice(0, 60) + '_' + id), now = Date.now();
  const old = await db.runTransaction(async (tx) => { const s = await tx.get(ref); if (s.exists) return s.data(); tx.set(ref, { st: 'go', t: now, by: x.uid }); return null; });
  if (old && old.st === 'ok') return Object.assign({ already: true }, old.r);
  if (old) throw pre('maybe-sent', 'לא ברור אם ההודעה כבר נשלחה. בדקו בשיחה לפני ששולחים שוב.');
  let r;
  try { r = await fn(); } catch (e) {
    const w = String((e && e.details && e.details.reason) || '');
    if (/timeout|network/.test(w)) { await ref.set({ st: 'unk' }, { merge: true }).catch(() => {}); throw pre('maybe-sent', 'החיבור נקטע באמצע השליחה. בדקו בשיחה אם ההודעה יצאה לפני ששולחים שוב.'); }
    await ref.delete().catch(() => {}); throw e;
  }
  await ref.set({ st: 'ok', r }, { merge: true }).catch(() => {});
  return r;
}

// ===================================================================================== מייל
const atc = new Map(); // אסימון גישה בזיכרון עד 4 דקות (לא נשמר במסד)
async function gm(x, box) {
  const ms = GG().mailCfgOf(await x.db.doc('sec_cfg/mail').get());
  const mine = Object.entries(ms.boxes).filter(([id]) => !x.boxes || x.boxes.includes(id));
  if (!mine.length) throw pre('not-connected', 'עוד לא חוברה תיבת מייל לעסק');
  const id = box === undefined ? mine[0][0] : typeof box === 'string' && BOX.test(box) ? box : null, b = (mine.find(([k]) => k === id) || [])[1];
  if (!b) throw deny('no-box', 'אין לך גישה לתיבה הזו');
  if (b.st !== 'ok') throw pre('google-expired', 'החיבור לתיבה ' + b.addr + ' פג. מנהל העסק צריך לחבר אותה מחדש.');
  const k = x.who.bizId + '|' + id + '|' + b.at, h = atc.get(k);
  if (h && h.exp > Date.now()) return { c: h.c, id, b };
  const { c } = await GG().access(x.db, x.who.bizId, 'mail', id);
  if (atc.size > 200) atc.clear();
  atc.set(k, { c, exp: Date.now() + 4 * 60000 });
  return { c, id, b };
}
async function pmap(L, n, fn) { const out = new Array(L.length); let i = 0; await Promise.all(Array.from({ length: Math.min(n, L.length) }, async () => { while (i < L.length) { const k = i++; out[k] = await fn(L[k]); } })); return out; }
const boxOut = (x, ms) => Object.entries(ms.boxes).filter(([id]) => !x.boxes || x.boxes.includes(id)).map(([id, b]) => ({ id, addr: b.addr, st: b.st, mod: b.clean }));

// ---------- קטגוריות ----------
const catRef = (db) => db.doc('sec_cfg/mbx_cat');
const HP = { addrs: M.addrs, hdr: M.hOf, dec: M.dec };
const catsPub = (cfg, x) => ({ cats: cfg.L, rules: x.mgr ? cfg.R : undefined });
async function catEdit(x, fn) { // שינוי בטרנזקציה: שני מנהלים שממיינים יחד לא דורסים זה את זה
  const cfg = await x.db.runTransaction(async (tx) => {
    const c = K.cfgOf(await tx.get(catRef(x.db))), n = fn(c);
    if (n.L.length > K.MAX_CATS) throw pre('cat-full', 'אפשר עד ' + K.MAX_CATS + ' קטגוריות');
    if (n.R.length > K.MAX_RULES) throw pre('cat-full', 'יש יותר מדי שולחים ברשימה');
    const d = { L: n.L, R: n.R, upd: Date.now() }; tx.set(catRef(x.db), d);
    return K.cfgOf({ exists: true, data: () => d });
  });
  return Object.assign({ ok: true }, catsPub(cfg, x));
}
const ovId = (box, thr) => box + '_' + thr;
// שרשורים (metadata) → שורות עם הקטגוריות שלהם
async function rowsOf(x, box, b, ths, cfg) {
  const L = ths.filter((t) => t && Array.isArray(t.messages) && t.messages.length && GID.test(t.id));
  const ov = L.length ? await x.db.getAll(...L.map((t) => x.db.doc('mbxco/' + ovId(box, t.id)))) : [];
  return L.map((t, i) => { const r = M.rowOf(t, b.addr); if (!r) return null; const f = K.factsOf(t, b.addr, HP), k = K.catsOf(f, cfg, ov[i].exists ? ov[i].data() : null); return { r: Object.assign(r, { c: k.c, fr: f.fr }, k.m ? { cm: true } : {}, f.spam ? { sp: true } : {}, f.inv ? { iv: true } : {}), f }; }).filter(Boolean);
}
const metas = (c, ids) => pmap(ids, 8, (id) => c.threadMeta(id));
// עמוד אחד של קטגוריה (או "למיון"). ממשיך לעמוד הבא של Gmail עד שיש מספיק שורות, עד rounds סבבים. next – סמן לכל שאילתה
async function catPage(x, g, cfg, cat, o) {
  const uns = cat === K.UNS, Q = uns ? [{ q: 'in:inbox', spam: false }] : K.queries(cfg, cat);
  let P = Q.map(() => '');
  if (o.page) { try { const v = JSON.parse(Buffer.from(o.page, 'base64url').toString('utf8')); if (Array.isArray(v) && v.length === Q.length && v.every((t) => t === null || (typeof t === 'string' && /^[A-Za-z0-9_=-]{0,200}$/.test(t)))) P = v; else throw 0; } catch (e) { throw bad('bad-page', 'הרשימה השתנתה. רעננו את המסך.'); } }
  const seen = new Set(), out = [], per = Q.length > 1 ? Math.max(8, Math.floor(o.per / Q.length)) : o.per;
  const add = async (ids) => {
    const N = ids.filter((id) => GID.test(id) && !seen.has(id)); N.forEach((id) => seen.add(id));
    for (const { r, f } of await rowsOf(x, g.id, g.b, await metas(g.c, N), cfg)) if (f.n && (uns ? f.inbox && !r.c.length : r.c.includes(cat))) out.push(r);
  };
  if (!o.page && !uns && !o.q) { const s = await x.db.collection('mbxco').where('k', 'array-contains', g.id + '|' + cat).limit(200).get(); await add(s.docs.map((d) => String(d.get('thr') || ''))); } // מיילים שהוכנסו לכאן ידנית
  for (let i = 0; i < o.rounds && out.length < o.want && P.some((t) => t !== null); i++) {
    const ids = [];
    const got = await Promise.all(Q.map((q, j) => (P[j] === null ? null : g.c.threads({ q: q.q + (o.q ? ' ' + o.q : ''), page: P[j], spam: q.spam, max: per }))));
    got.forEach((r, j) => { if (!r) return; for (const t of Array.isArray(r.threads) ? r.threads : []) ids.push(String(t.id)); P[j] = typeof r.nextPageToken === 'string' && r.nextPageToken ? r.nextPageToken : null; });
    await add(ids);
  }
  return { L: out.sort((p, q) => q.t - p.t), next: P.some((t) => t !== null) ? Buffer.from(JSON.stringify(P)).toString('base64url') : '' };
}
const CAT_OPS = ['catSet', 'catRm', 'sort', 'rule', 'catScan', 'catTrash', 'catBlk'];
async function catOp(x, input, op) {
  const { db } = x;
  if (!x.mgr) throw deny('not-manager', 'רק מנהל יכול לשנות קטגוריות');
  const catIn = (c, id) => { const v = c.L.find((y) => y.id === id); if (!v) throw pre('not-found', 'הקטגוריה כבר לא קיימת'); return v; };
  if (op === 'catSet') {
    const n = K.nm(input.n); if (!n) throw bad('bad-name', 'צריך לכתוב שם לקטגוריה');
    const id = input.id === undefined ? 'c' + crypto.randomBytes(6).toString('hex') : input.id;
    const r = await catEdit(x, (c) => {
      if (c.L.some((v) => v.id !== id && v.n === n)) throw pre('cat-dup', 'כבר יש קטגוריה בשם הזה');
      if (input.id !== undefined) catIn(c, id);
      return { L: input.id === undefined ? c.L.concat({ id, n }) : c.L.map((v) => (v.id === id ? Object.assign({}, v, { n }) : v)), R: c.R };
    });
    await log(db, x, 'mbxCat', { tgt: id, note: input.id === undefined ? 'new' : 'name' }); return Object.assign(r, { id });
  }
  if (op === 'catRm') { // הקטגוריה יורדת מהרשימה; המיילים לא נמחקים
    const r = await catEdit(x, (c) => { catIn(c, input.id); return { L: c.L.filter((v) => v.id !== input.id), R: c.R.map((v) => Object.assign({}, v, { c: v.c.filter((i) => i !== input.id) })).filter((v) => v.c.length || v.ni) }; });
    await log(db, x, 'mbxCat', { tgt: String(input.id), note: 'rm' }); return r;
  }
  if (op === 'rule') { // הוספה / הסרה של שולח בהגדרות הקטגוריה
    const a = K.keyOf(input.a); if (!a) throw bad('bad-addr', 'הכתובת לא תקינה. כותבים כתובת מלאה, או @ ושם האתר של החברה');
    return catEdit(x, (c) => {
      catIn(c, input.cat); const o = c.m.get(a), L = (o ? o.c : []).filter((i) => i !== input.cat).concat(input.v === 'rm' ? [] : [input.cat]);
      return { L: c.L, R: c.R.filter((v) => v.a !== a).concat(L.length || (o && o.ni) ? [Object.assign({ a, c: L }, o && o.ni && !L.includes(c.inv) ? { ni: true } : {})] : []) };
    });
  }
  if (op === 'catBlk') { // המיילים הבאים מהשולחים האלה יעברו לאשפה בקליטה (secretary-google.js saveMail). מיילים קיימים מטופלים רק דרך catTrash
    if (Array.isArray(x.who.admin.get('br'))) throw deny('br-limited', 'חסימת שולחים – למנהל בלי הגבלת סניפים');
    const A = [...new Set((Array.isArray(input.L) ? input.L.slice(0, 500) : []).map((v) => G.addrOf(v)).filter(Boolean))];
    const [ad, ms] = await Promise.all([db.collection('admins').get(), db.doc('sec_cfg/mail').get()]);
    const own = new Set(ad.docs.map((d) => G.addrOf(d.get('email'))).concat(Object.values(GG().mailCfgOf(ms).boxes).map((v) => v.addr)));
    const T0 = A.filter((a) => !own.has(a)), ref = db.doc('sec_cfg/mail_blk'), now = Date.now();
    const n = await db.runTransaction(async (tx) => {
      const s = await tx.get(ref), L = s.exists && Array.isArray(s.get('L')) ? s.get('L') : [], has = new Set(L.map((v) => v && v.a)), add = T0.filter((a) => !has.has(a));
      if (L.length + add.length > 500) throw pre('blk-full', 'רשימת החסומים מלאה (500). אפשר לבטל חסימות ישנות בהגדרות המזכירה.');
      if (add.length) tx.set(ref, { L: L.concat(add.map((a) => ({ a, t: now, by: x.uid, n: 0 }))) }, { merge: true });
      return add.length;
    });
    await log(db, x, 'mbxCatBlk', { note: 'n ' + n });
    return { ok: true, n, own: A.length - T0.length };
  }
  const g = await gm(x, input.box);
  if (op === 'sort') {
    const tid = typeof input.id === 'string' && GID.test(input.id) ? input.id : '', sc = ['one', 'snd', 'dom'].includes(input.sc) ? input.sc : '';
    if (!tid || !sc || !Array.isArray(input.c) || input.c.length > K.MAX_CATS) throw bad('bad-input', 'קלט לא תקין');
    const oref = db.doc('mbxco/' + ovId(g.id, tid));
    if (sc === 'one') {
      const cfg = K.cfgOf(await catRef(db).get()), c = cfg.L.map((v) => v.id).filter((i) => input.c.includes(i));
      if (c.length !== input.c.length) throw pre('not-found', 'הקטגוריה כבר לא קיימת');
      await oref.set({ thr: tid, box: g.id, c, x: !c.length, k: c.map((i) => g.id + '|' + i), t: Date.now(), by: x.uid });
      return Object.assign({ ok: true, c, cm: true }, catsPub(cfg, x));
    }
    const th = await g.c.threadMeta(tid), f = K.factsOf(th, g.b.addr, HP), a = G.addrOf(input.a);
    if (!a || !f.fr.includes(a)) throw bad('bad-addr', 'השולח לא נמצא במייל הזה');
    const key = sc === 'dom' ? K.keyOf('@' + K.domOf(a)) : a;
    if (!key) throw pre('pub-dom', 'זו כתובת אצל ספק מייל כללי. אפשר לקבוע רק לשולח הזה.');
    const r = await catEdit(x, (c) => {
      if (input.c.some((i) => !c.ids.has(i))) throw pre('not-found', 'הקטגוריה כבר לא קיימת');
      const R0 = K.setRule(c, key, input.c, f.inv);
      return { L: c.L, R: sc === 'dom' ? R0.filter((v) => v.a !== a) : R0 };
    });
    await oref.delete();
    await log(db, x, 'mbxCat', { tgt: key.slice(0, 200), note: 'sort' });
    return Object.assign(r, K.catsOf(f, K.cfgOf({ exists: true, data: () => ({ L: r.cats, R: r.rules }) }), null), { key });
  }
  const need = () => { if (!g.b.clean) throw pre('google-scope', 'כדי למחוק, צריך לחבר את התיבה מחדש עם הרשאת ניהול (בהגדרות מסך המייל).'); };
  if (op === 'catScan') { // לפני מחיקה: בדיוק אילו מיילים נמצאים עכשיו בקטגוריה, וממי
    need(); const cfg = K.cfgOf(await catRef(db).get()); catIn(cfg, input.cat);
    const r = await catPage(x, g, cfg, input.cat, { page: typeof input.page === 'string' ? input.page.slice(0, 20000) : '', per: 100, want: 1, rounds: 1 });
    return { ok: true, L: r.L.map((t) => ({ id: t.id, fr: t.fr, w: t.who.filter((v) => v !== 'אני')[0] || '' })), next: r.next };
  }
  need(); // catTrash
  const ids = Array.isArray(input.ids) ? [...new Set(input.ids)] : [];
  if (!ids.length || ids.length > 50 || !ids.every((i) => typeof i === 'string' && GID.test(i))) throw bad('bad-id', 'קלט לא תקין');
  let n = 0; const left = [];
  await pmap(ids, 8, async (i) => { try { await g.c.threadTrash(i); n++; } catch (e) { if (e.details && e.details.status === 404) n++; else left.push(i); } });
  await log(db, x, 'mbxCatDel', { tgt: String(input.cat || '').slice(0, 30), note: 'trash ' + n + (left.length ? ' fail ' + left.length : '') });
  return { ok: true, n, left };
}

async function mbxMail(request) {
  const input = inputObject(request), x = await me(request), { db } = x, op = input.op;
  if (!x.mail) throw deny('no-mail', 'אין לך גישה למייל של העסק. פנו למנהל.');
  if (op === 'boxes') return { ok: true, boxes: boxOut(x, GG().mailCfgOf(await db.doc('sec_cfg/mail').get())), w: x.mail === 'w', mgr: x.mgr, ...catsPub(K.cfgOf(await catRef(db).get()), x) };
  if (CAT_OPS.includes(op)) return catOp(x, input, op);
  const WR = ['send', 'act'];
  if (!['list', 'thread', 'att'].concat(WR).includes(op)) throw bad('bad-op', 'פעולה לא מוכרת');
  if (WR.includes(op) && x.mail !== 'w') throw deny('read-only', 'יש לך הרשאת צפייה בלבד');
  const { c, id: box, b } = await gm(x, input.box);
  if (op === 'list') {
    const f = Object.hasOwn(M.FOLD, String(input.f)) ? input.f : 'inbox', q = S.cl(input.q, 200).replace(/\n/g, ' ');
    const cfg = K.cfgOf(await catRef(db).get());
    if (input.cat !== undefined) {
      if (input.cat !== K.UNS && !cfg.ids.has(input.cat)) throw pre('not-found', 'הקטגוריה כבר לא קיימת');
      const r = await catPage(x, { c, id: box, b }, cfg, input.cat, { q: q + (input.att === true ? ' has:attachment' : ''), page: typeof input.page === 'string' ? input.page.slice(0, 20000) : '', per: input.cat === K.UNS ? 40 : 25, want: 15, rounds: 4 });
      return Object.assign({ ok: true, box }, r, catsPub(cfg, x));
    }
    const page = typeof input.page === 'string' && /^[A-Za-z0-9_=-]{1,200}$/.test(input.page) ? input.page : '';
    const r = await c.threads({ labels: M.FOLD[f], q: q + (input.att === true ? ' has:attachment' : ''), page, spam: f === 'spam' || f === 'trash', max: 25 });
    const L = await pmap(Array.isArray(r.threads) ? r.threads.filter((t) => t && GID.test(t.id)) : [], 8, (t) => c.threadMeta(t.id).catch((e) => { if (e.details && e.details.reason === 'google-quota') return null; throw e; }));
    return { ok: true, box, L: (await rowsOf(x, box, b, L, cfg)).map((v) => v.r), next: typeof r.nextPageToken === 'string' ? r.nextPageToken : '', ...catsPub(cfg, x) };
  }
  if (op === 'att') {
    if (typeof input.mid !== 'string' || !GID.test(input.mid) || typeof input.aid !== 'string' || !/^[A-Za-z0-9_-]{1,1500}$/.test(input.aid)) throw bad('bad-id', 'קובץ לא תקין');
    const r = await c.att(input.mid, input.aid, 60000, FILE_MAX * 1.4);
    if (typeof r.data !== 'string' || !r.data) throw pre('not-found', 'הקובץ לא נמצא');
    return { ok: true, b64: r.data.replace(/-/g, '+').replace(/_/g, '/') };
  }
  const tid = typeof input.id === 'string' && GID.test(input.id) ? input.id : '';
  if (op === 'thread') {
    if (!tid) throw bad('bad-id', 'שיחה לא תקינה');
    const [th, sent] = await Promise.all([c.threadFull(tid), db.collection('mbxlog').where('thr', '==', tid).limit(200).get()]);
    const by = Object.fromEntries(sent.docs.map((d) => [d.get('gmid'), d.get('byN')]));
    const L = (Array.isArray(th.messages) ? th.messages : []).map(M.msgOf).filter((m) => !m.draft);
    let left = 12, room = 6 * 1024 * 1024; // תמונות שבתוך גוף המייל (לוגו, חתימה, צילום)
    const jobs = [];
    for (const m of L.slice().reverse()) for (const a of m.att) if (a.cid && m.html.includes('cid:' + a.cid) && /^image\/(png|jpe?g|gif|webp|bmp)$/.test(a.mime) && (a.id || a.data) && left > 0 && a.size < 2 * 1024 * 1024 && a.size < room) { left--; room -= a.size; jobs.push([m, a]); }
    await pmap(jobs, 6, async ([m, a]) => { const d = a.data || await c.att(m.id, a.id).then((r) => r.data, () => ''); if (d) { m.html = m.html.split('cid:' + a.cid).join('data:' + a.mime + ';base64,' + d.replace(/-/g, '+').replace(/_/g, '/')); a.emb = true; } });
    for (const m of L) { if (by[m.id]) m.byN = by[m.id]; m.att = m.att.filter((a) => !a.emb && a.id).map(({ id, fn, mime, size }) => ({ id, fn, mime, size })); }
    if (x.mail === 'w' && b.clean && L.some((m) => m.un)) { await c.threadModify(tid, [], ['UNREAD']).catch(() => {}); }
    const [k] = await rowsOf(x, box, b, [Object.assign({}, th, { id: tid })], K.cfgOf(await catRef(db).get()));
    return { ok: true, box, id: tid, L, k: k ? { c: k.r.c, cm: !!k.r.cm, fr: k.r.fr, iv: !!k.r.iv, sp: !!k.r.sp } : null };
  }
  if (op === 'act') {
    if (!tid) throw bad('bad-id', 'שיחה לא תקינה');
    if (!b.clean) throw pre('google-scope', 'כדי לסמן, להעביר לארכיון או לאשפה, מנהל העסק צריך לחבר את התיבה מחדש עם הרשאת ניהול (בהגדרות מסך המייל).');
    const A = { read: [[], ['UNREAD']], unread: [['UNREAD'], []], star: [['STARRED'], []], unstar: [[], ['STARRED']], arch: [[], ['INBOX']], inbox: [['INBOX'], ['SPAM']] }[input.v];
    if (A) await c.threadModify(tid, A[0], A[1]); else if (input.v === 'trash' || input.v === 'untrash') await c.threadTrash(tid, input.v === 'untrash'); else throw bad('bad-op', 'פעולה לא מוכרת');
    if (['trash', 'untrash', 'arch'].includes(input.v)) await log(db, x, 'mbxAct', { tgt: tid, note: input.v });
    return { ok: true };
  }
  // שליחה: מייל חדש, תשובה (thr + irt), או העברה (fwd = מזהה ההודעה המקורית – הטקסט והקבצים שלה נלקחים מ-Gmail)
  const att = M.files(input.att), thr = typeof input.thr === 'string' && GID.test(input.thr) ? input.thr : '';
  let quote = '', quoteText = '';
  if (input.fwd !== undefined) {
    if (typeof input.fwd !== 'string' || !GID.test(input.fwd)) throw bad('bad-id', 'הודעה לא תקינה');
    const m = M.msgOf(await c.full(input.fwd)), e = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const head = 'הודעה שהועברה\nמאת: ' + m.from.n + ' ' + m.from.a + '\nתאריך: ' + new Date(m.t).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' }) + '\nנושא: ' + m.subj;
    quote = '<div dir="rtl">' + e(head).replace(/\n/g, '<br>') + '</div><br>' + (m.html || '<div style="white-space:pre-wrap">' + e(m.text) + '</div>');
    quoteText = head + '\n\n' + (m.text || '');
    let tot = att.reduce((s, f) => s + f.buf.length, 0);
    for (const a of m.att.filter((f) => f.id)) {
      if (tot + a.size > M.ATT_TOT) throw pre('att-big', 'הקבצים במייל המקורי גדולים מדי להעברה (עד 18MB)');
      const buf = Buffer.from(String((await c.att(input.fwd, a.id, 60000, FILE_MAX * 1.4)).data || ''), 'base64url'); tot += buf.length;
      if (buf.length) att.push({ fn: M.fnOf(a.fn), mime: M.mimeOk(a.mime), buf });
      if (a.cid) quote = quote.split('cid:' + a.cid).join('');
    }
  }
  const raw = M.build({ to: input.to, cc: input.cc, bcc: input.bcc, subj: input.subj, text: input.text, irt: input.irt, refs: input.refs, att, quote, quoteText });
  return once(db, x, input.sendId, async () => {
    await take(db, 'm', MAIL_DAY);
    const r = await c.sendMime(raw, thr), gmid = String(r.id || '').slice(0, 64), th = String(r.threadId || thr).slice(0, 64);
    await db.collection('mbxlog').doc().set({ gmid, thr: th, by: x.uid, byN: x.name, t: Date.now(), box }).catch(() => {});
    await log(db, x, 'mbxSend', { tgt: gmid, note: (thr ? 're' : input.fwd ? 'fwd' : 'new') + (att.length ? ' att:' + att.length : '') });
    return { ok: true, id: gmid, thr: th };
  });
}

// ===================================================================================== וואטסאפ
function canSee(c, x) {
  if (!x.wa) return false;
  if (c.vis === 'hide') return c.vby ? c.vby === x.uid || x.sa : x.mgr;
  return c.vis === 'show' || x.cfg.waDef === 'show' || x.mgr;
}
// 28.12.2026: מצב העוזרת בשיחה (הזמנות מווצאפ) – כדי להחזיר לה את השיחה או לקחת אותה ישר מהמסך הזה. null = לא מנהלת את הלקוח הזה
async function botOut(db, x, n) {
  if (obj(x.who.biz.features).orders !== true) return null;
  const WO = require('./lib/wa-ord'), [s, g] = await db.getAll(db.doc('sec_wo/' + n), db.doc('sec_cfg/wo'));
  if (!s.exists || !g.exists) return null;
  const d = s.data(), man = d.man === true || await require('./secretary-wa-bot')._core.paused(db, n, Date.now()).catch(() => false); if (!man && !WO.forWho(WO.cfgOf(g.data()), n)) return null;
  return { man, need: d.need ? WO.WHY[d.need] || '' : '', cart: !!(d.cart && d.cart.items && d.cart.items.length) };
}
const chatOut = (c, x) => Object.assign({ wa: c.wa, show: W.waShow(c.wa), name: c.cn || c.name || '', t: c.lt || 0, x: c.lx || '', d: c.ld || '', un: c.un || 0, open: W.inWindow(c.lastIn, Date.now()) }, x.mgr ? { vis: c.vis === 'hide' || c.vis === 'show' ? c.vis : '', staff: c.vis === 'show' || (c.vis !== 'hide' && x.cfg.waDef === 'show') } : {});
const msgOut = (id, m) => { const o = { id, d: m.d, t: m.t, ty: m.ty, x: m.x || '' }; if (m.md) o.f = { fn: m.md.fn || '', mime: m.md.mime || '' }; for (const k of ['st', 'byN', 'loc', 'rx', 'del', 'ed', 'src', 'err']) if (m[k] !== undefined) o[k] = m[k]; if (m.q) o.q = W.msgId(m.q); return o; };
async function chatOf(x, wa) {
  const n = typeof wa === 'string' ? W.waNum(wa) : null;
  if (!n) throw bad('bad-num', 'מספר טלפון לא תקין');
  const s = await x.db.doc('wac/' + n).get();
  if (s.exists && !canSee(s.data(), x)) throw deny('hidden', 'השיחה לא זמינה לך');
  return { n, s, c: s.exists ? s.data() : null };
}
const waPath = (biz, id) => `wam/${biz}/${id}`;
const bucket = () => getStorage().bucket();
const token = (db) => WT.tokHere(db, sv(WA_ACCESS_TOKEN));
async function pull(db, bizId, id, m) { // הורדת קובץ מ-Meta ושמירה אצלנו (סגור לכולם; רק השרת קורא)
  const f = await W.media(await token(db), m.md.id, FILE_MAX);
  const p = waPath(bizId, id);
  await bucket().file(p).save(f.buf, { resumable: false, contentType: 'application/octet-stream', metadata: { cacheControl: 'private, no-store' } });
  await db.doc('wam/' + id).update({ 'md.p': p, 'md.z': f.buf.length });
  return f.buf;
}
async function graph(method, path, o) {
  const r = await WE.gcall(method, path, o);
  if (r.ok) return r.j || {};
  if (!r.status) throw new HttpsError('unavailable', 'אין תשובה מוואטסאפ.', { reason: 'wa-timeout' });
  const code = Number(r.j && r.j.error && r.j.error.code) || 0;
  if ([131047, 131026].includes(code)) throw pre('window-closed', code === 131047 ? 'עברו 24 שעות מההודעה האחרונה של הצד השני. אפשר לשלוח מכאן רק תבנית מאושרת, או לכתוב מהטלפון.' : 'ההודעה לא נמסרה: ייתכן שאין וואטסאפ במספר הזה.');
  logger.warn('mbx: graph rejected', { status: r.status, code });
  throw new HttpsError('unavailable', 'וואטסאפ דחה את ההודעה' + (code ? ' (קוד ' + code + ')' : '') + '.', { reason: 'wa-rejected', code });
}
async function mbxWa(request) {
  const input = inputObject(request), x = await me(request), { db } = x, op = input.op, now = Date.now();
  if (!x.wa) throw deny('no-wa', 'אין לך גישה לוואטסאפ של העסק. פנו למנהל.');
  if (op === 'chats') {
    const L = [], q = S.cl(input.q, 60).toLowerCase(), dg = q.replace(/\D/g, '').replace(/^0/, '');
    let before = Number(input.before) > 0 ? Number(input.before) : Infinity, more = false;
    for (let i = 0; i < (q ? 12 : 6); i++) {
      let r = db.collection('wac').orderBy('lt', 'desc'); if (before !== Infinity) r = r.where('lt', '<', before);
      const s = await r.limit(q ? 400 : 60).get();
      for (const d of s.docs) { const c = d.data(); before = c.lt; if (canSee(c, x) && (!q || [c.cn, c.name].some((n) => String(n || '').toLowerCase().includes(q)) || (dg.length > 2 && c.wa.includes(dg)))) L.push(chatOut(c, x)); if (L.length >= 50) break; }
      more = L.length >= 50 || s.size >= (q ? 400 : 60);
      if (!more || L.length >= 50) break;
    }
    const cs = WAC().waCfgOf(await db.doc('sec_cfg/wa').get());
    return { ok: true, L, next: more ? before : 0, on: !!cs.pnid, num: W.waShow(cs.num), w: x.wa === 'w', mgr: x.mgr, def: x.cfg.waDef };
  }
  if (op === 'search') {
    const w = S.words(input.q).filter((v) => v.length > 1);
    if (!w.length) return { ok: true, L: [] };
    const s = await db.collection('wam').where('k', 'array-contains', w.sort((a, b) => b.length - a.length)[0]).orderBy('t', 'desc').limit(200).get();
    const hit = s.docs.filter((d) => w.every((v) => (d.get('k') || []).includes(v)));
    const was = [...new Set(hit.map((d) => d.get('wa')))], cs = was.length ? await db.getAll(...was.map((n) => db.doc('wac/' + n))) : [];
    const ok = Object.fromEntries(cs.filter((c) => c.exists && canSee(c.data(), x)).map((c) => [c.id, c.data()]));
    return { ok: true, L: hit.filter((d) => ok[d.get('wa')]).slice(0, 60).map((d) => Object.assign(msgOut(d.id, d.data()), { wa: d.get('wa'), name: ok[d.get('wa')].cn || ok[d.get('wa')].name || '', show: W.waShow(d.get('wa')) })) };
  }
  if (op === 'media') {
    const id = typeof input.id === 'string' && HID.test(input.id) ? input.id : '', s = id ? await db.doc('wam/' + id).get() : null;
    if (!s || !s.exists || !obj(s.get('md')).id && !obj(s.get('md')).p) throw pre('not-found', 'הקובץ לא נמצא');
    const m = s.data(); await chatOf(x, m.wa);
    let buf = null;
    if (m.md.p) buf = (await bucket().file(m.md.p).download())[0];
    else try { buf = await pull(db, x.who.bizId, id, m); } catch (e) { throw pre('media-gone', e.details && e.details.reason === 'wa-media-big' ? 'הקובץ גדול מדי לפתיחה כאן (מעל 20MB). אפשר לראות אותו בטלפון.' : 'הקובץ כבר לא זמין אצל וואטסאפ. אפשר לראות אותו בטלפון.'); }
    return { ok: true, b64: buf.toString('base64'), fn: m.md.fn || '', mime: m.md.mime || '' };
  }
  if (!['msgs', 'read', 'vis', 'send', 'file', 'tpl', 'react'].includes(op)) throw bad('bad-op', 'פעולה לא מוכרת');
  const { n, s: cs, c } = await chatOf(x, input.wa), cref = db.doc('wac/' + n);
  if (op === 'msgs') {
    let q = db.collection('wam').where('wa', '==', n);
    const since = Number(input.since) || 0;
    if (since) q = q.where('u', '>', since).orderBy('u', 'desc').limit(100);
    else { q = q.orderBy('t', 'desc'); if (Number(input.before) > 0) q = q.where('t', '<', Number(input.before)); q = q.limit(60); }
    const s = await q.get();
    const L = s.docs.map((d) => msgOut(d.id, d.data())).sort((a, b) => a.t - b.t);
    if (!since && c && c.un && x.wa === 'w' && input.peek !== true) await readMark(x, n, cref, c);
    const tp = !c || !W.inWindow(c.lastIn, now) ? WAC().waCfgOf(await db.doc('sec_cfg/wa').get()).tpls.map((t) => ({ name: t.name, label: t.label || t.name })) : [];
    return { ok: true, L, more: !since && s.size >= 60, u: s.docs.reduce((a, d) => Math.max(a, d.get('u') || 0), since || now - 5000), chat: c ? chatOut(c, x) : { wa: n, show: W.waShow(n), name: '', open: false, un: 0 }, tpls: tp, bot: await botOut(db, x, n).catch(() => null), w: x.wa === 'w', mgr: x.mgr };
  }
  if (op === 'vis') {
    if (!x.mgr) throw deny('not-manager', 'רק מנהל העסק יכול לחסום או לפתוח שיחה');
    const v = ['show', 'hide'].includes(input.v) ? input.v : null;
    if (!v) throw bad('bad-op', 'פעולה לא מוכרת');
    await cref.set(Object.assign({ wa: n, vis: v, vby: v === 'hide' ? x.uid : FieldValue.delete() }, cs.exists ? {} : { lt: now, u: now }), { merge: true });
    await log(db, x, 'mbxWVis', { tgt: n, note: v });
    return { ok: true };
  }
  if (x.wa !== 'w') throw deny('read-only', 'יש לך הרשאת צפייה בלבד');
  if (op === 'read') { if (c && c.un) await readMark(x, n, cref, c); return { ok: true }; }
  const wc = WAC().waCfgOf(await db.doc('sec_cfg/wa').get());
  if (!wc.pnid) throw pre('not-connected', 'וואטסאפ עוד לא מחובר לעסק');
  const open = c && W.inWindow(c.lastIn, now);
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to: n };
  if (typeof input.q === 'string' && HID.test(input.q)) { const qs = await db.doc('wam/' + input.q).get(); if (qs.exists && qs.get('wa') === n) base.context = { message_id: qs.get('wamid') }; }
  if (op === 'react') {
    const ms = typeof input.id === 'string' && HID.test(input.id) ? await db.doc('wam/' + input.id).get() : null;
    if (!ms || !ms.exists || ms.get('wa') !== n) throw pre('not-found', 'ההודעה לא נמצאה');
    const em = S.cl(input.em, 16); if (em && !/^\p{Extended_Pictographic}/u.test(em)) throw bad('bad-emoji', 'סימון לא תקין');
    if (!open) throw pre('window-closed', 'עברו 24 שעות מההודעה האחרונה של הצד השני.');
    await graph('POST', wc.pnid + '/messages', { token: await token(db), json: Object.assign({}, base, { type: 'reaction', reaction: { message_id: ms.get('wamid'), emoji: em } }) });
    await ms.ref.update({ 'rx.o': em || FieldValue.delete(), u: Date.now() });
    return { ok: true };
  }
  let content, up = null;
  if (op === 'tpl') {
    const t = wc.tpls.find((v) => v.name === input.name); if (!t) throw bad('bad-tpl', 'התבנית לא נמצאה');
    Object.assign(base, { type: 'template', template: { name: t.name, language: { code: t.lang || 'he' } } }); content = { ty: 'text', x: '[תבנית] ' + (t.label || t.name) };
  } else {
    if (!open) throw pre('window-closed', 'עברו 24 שעות מההודעה האחרונה של הצד השני. אפשר לשלוח מכאן רק תבנית מאושרת, או לכתוב מהטלפון.');
    const text = S.cl(input.text, 4096);
    if (op === 'send') { if (!text) throw bad('bad-text', 'ההודעה ריקה'); Object.assign(base, { type: 'text', text: { body: text, preview_url: true } }); content = { ty: 'text', x: text }; } else {
      const [f] = M.files([input.f]);
      if (f.buf.length > WA_UP) throw bad('att-big', 'הקובץ גדול מדי (עד 15MB)');
      const ty = /^image\/(jpeg|png)$/.test(f.mime) && f.buf.length <= WA_IMG ? 'image' : /^video\/(mp4|3gpp)$/.test(f.mime) ? 'video' : /^audio\/(aac|amr|mpeg|mp4|ogg)$/.test(f.mime) ? 'audio' : 'document';
      up = { f, ty, cap: ty === 'audio' ? '' : text.slice(0, 1024) }; content = { ty, x: up.cap, md: { id: '', mime: f.mime, fn: f.fn } };
    }
  }
  return once(db, x, input.sendId, async () => {
    await take(db, 'w', WA_DAY);
    const tok = await token(db);
    if (up) {
      const fd = new FormData(); fd.append('messaging_product', 'whatsapp'); fd.append('type', up.f.mime); fd.append('file', new Blob([up.f.buf], { type: up.f.mime }), up.f.fn);
      const r = await graph('POST', wc.pnid + '/media', { token: tok, raw: fd, ms: 60000 }).catch((e) => { throw e.details && e.details.reason === 'wa-timeout' ? new HttpsError('unavailable', 'העלאת הקובץ נכשלה. נסו שוב.', { reason: 'wa-upload' }) : e; });
      if (!r.id) throw new HttpsError('unavailable', 'העלאת הקובץ נכשלה. נסו שוב.', { reason: 'wa-upload' });
      base.type = up.ty; base[up.ty] = Object.assign({ id: String(r.id) }, up.cap ? { caption: up.cap } : {}, up.ty === 'document' ? { filename: up.f.fn } : {});
    }
    const r = await graph('POST', wc.pnid + '/messages', { token: tok, json: base });
    const wamid = String(obj((r.messages || [])[0]).id || '').slice(0, 300) || 'local.' + input.sendId, id = W.msgId(wamid);
    if (up) try { const p = waPath(x.who.bizId, id); await bucket().file(p).save(up.f.buf, { resumable: false, contentType: 'application/octet-stream' }); content.md.p = p; } catch (e) { logger.warn('mbx: keep file failed', { reason: 'storage' }); }
    if (base.context) content.q = base.context.message_id;
    const t = Date.now(), m = { wa: n, wamid, d: 'o', t, src: 'app', st: 'sent', by: x.uid, byN: x.name, c: content };
    await S.putLive(db, m, t).catch(() => {});
    await log(db, x, 'mbxWSend', { tgt: n, note: content.ty });
    await require('./secretary-wa-ord')._core.human(db, n, x.uid, t).catch(() => {}); if (content.ty === 'text' && op === 'send') await require('./secretary-wa-ord')._core.answered(db, n, content.x).catch(() => {}); // עובד ענה בעצמו – המזכירה עוצרת בשיחת ההזמנה הזו
    return { ok: true, m: msgOut(id, S.docOf(m, t)), bot: await botOut(db, x, n).catch(() => null) };
  });
}
async function readMark(x, n, cref, c) {
  await cref.update({ un: 0 }).catch(() => {});
  try { // סימון "נקרא" גם אצל הצד השני – best-effort
    const s = c.lid ? await x.db.collection('wam').where('wa', '==', n).orderBy('t', 'desc').limit(10).get() : null, last = s && s.docs.find((d) => d.get('d') === 'i' && d.get('src') === 'live');
    const wc = WAC().waCfgOf(await x.db.doc('sec_cfg/wa').get());
    if (last && wc.pnid) await WE.gcall('POST', wc.pnid + '/messages', { token: await token(x.db), json: { messaging_product: 'whatsapp', status: 'read', message_id: last.get('wamid') }, ms: 6000 });
  } catch (e) { /* */ }
}

// ===================================================================================== מצב והגדרות
async function mbxState(request) {
  inputObject(request);
  let x; try { x = await me(request); } catch (e) { if (e.details && ['feature-off', 'not-staff', 'no-biz'].includes(e.details.reason)) return { ok: true, mail: '', wa: '' }; throw e; }
  const out = { ok: true, mail: x.mail, wa: x.wa, mgr: x.mgr, waN: 0, mailN: 0 };
  const jobs = [];
  if (x.wa) jobs.push(x.db.collection('wac').where('un', '>', 0).limit(200).get().then((s) => { out.waN = s.docs.filter((d) => canSee(d.data(), x)).length; }));
  if (x.mail) jobs.push((async () => { const { c } = await gm(x); out.mailN = Number((await c.label('INBOX')).threadsUnread) || 0; })().catch(() => {}));
  await Promise.all(jobs);
  return out;
}
async function mbxCfg(request) {
  const input = inputObject(request), x = await me(request), { db } = x, op = input.op, ref = db.doc('sec_cfg/mbx');
  if (!x.mgr) throw deny('not-manager', 'ההגדרות זמינות למנהל העסק בלבד');
  if (op === 'get') {
    const [st, ad, ms, ws, hid] = await Promise.all([db.collection('staff').limit(400).get(), db.collection('admins').get(), db.doc('sec_cfg/mail').get(), db.doc('sec_cfg/wa').get(), db.collection('wac').where('vis', '==', 'hide').limit(500).get()]);
    const adm = new Set(ad.docs.map((d) => d.id)), wc = WAC().waCfgOf(ws), m = GG().mailCfgOf(ms);
    const staff = st.docs.filter((d) => d.get('active') === true && !adm.has(d.id)).map((d) => ({ uid: d.id, name: nameOf(d.data(), d.id), mail: x.cfg.mail[d.id] || '', wa: x.cfg.wa[d.id] || '', mb: Array.isArray(x.cfg.mb[d.id]) ? x.cfg.mb[d.id] : null })).sort((a, b) => a.name.localeCompare(b.name, 'he'));
    return { ok: true, staff, waDef: x.cfg.waDef, boxes: boxOut(x, m), max: m.max, num: W.waShow(wc.num), on: !!wc.pnid, coex: wc.link === 'coexist', hs: x.cfg.hs, hid: hid.docs.map((d) => d.data()).filter((c) => canSee(c, x)).map((c) => chatOut(c, x)), hidN: hid.size };
  }
  if (op === 'staff') {
    const uid = typeof input.uid === 'string' && UID.test(input.uid) ? input.uid : '', k = ['mail', 'wa'].includes(input.k) ? input.k : '', v = ['', 'r', 'w'].includes(input.v) ? input.v : null;
    if (!uid || !k || v === null) throw bad('bad-input', 'קלט לא תקין');
    const s = await db.doc('staff/' + uid).get();
    if (v && (!s.exists || s.get('active') !== true)) throw pre('not-found', 'העובד לא נמצא או לא פעיל');
    const up = { [k]: { [uid]: v || FieldValue.delete() } };
    if (k === 'mail' && input.mb !== undefined) { if (input.mb !== null && !(Array.isArray(input.mb) && input.mb.length <= 10 && input.mb.every((b) => BOX.test(b)))) throw bad('bad-box', 'תיבה לא תקינה'); up.mb = { [uid]: input.mb === null ? FieldValue.delete() : input.mb }; }
    await ref.set(up, { merge: true });
    await log(db, x, 'mbxAccess', { tgt: uid, note: k + ':' + (v || 'off') });
    return { ok: true };
  }
  if (op === 'waDef') { if (!['show', 'hide'].includes(input.v)) throw bad('bad-input', 'קלט לא תקין'); await ref.set({ waDef: input.v }, { merge: true }); await log(db, x, 'mbxWDef', { note: input.v }); return { ok: true }; }
  if (op === 'hist') { // 1. ההודעות שהמזכירה כבר קיבלה. 2. בקשה מ-Meta לאנשי הקשר ולהיסטוריה (מותרת רק ב-24 השעות שאחרי החיבור)
    const now = Date.now(); if (now - (Number(x.cfg.hs.at) || 0) < 60000) throw pre('busy', 'הייבוא כבר התחיל. נסו שוב בעוד דקה.');
    await ref.set({ hs: { at: now } }, { merge: true });
    await getFirestore().collection('mbxq').doc().create({ biz: x.who.bizId, k: 'fill', t: now });
    const wc = WAC().waCfgOf(await db.doc('sec_cfg/wa').get());
    const r = wc.pnid && wc.link === 'coexist' ? await syncAsk(await WT.tokHere(db, ''), wc.pnid) : false;
    await ref.set({ hs: { st: r ? 'ask' : 'no' } }, { merge: true });
    return { ok: true, asked: r };
  }
  throw bad('bad-op', 'פעולה לא מוכרת');
}
// בקשת סנכרון מ-Meta: אנשי קשר ואז היסטוריה. (לא מאומת מול השירות האמיתי)
async function syncAsk(tok, pnid) {
  if (!tok) return false;
  await WE.gcall('POST', pnid + '/smb_app_data', { token: tok, json: { messaging_product: 'whatsapp', sync_type: 'smb_app_state_sync' } });
  return (await WE.gcall('POST', pnid + '/smb_app_data', { token: tok, json: { messaging_product: 'whatsapp', sync_type: 'history' } })).ok;
}

// ===================================================================================== קליטה מ-Meta (נקרא מ-secWaHook, אחרי בדיקת החתימה) ותור
async function hook(body, now) {
  const P = S.parse(body, now), root = getFirestore();
  for (const [pnid, p] of Object.entries(P)) {
    const rs = await root.doc('sec_route/' + pnid).get(), biz = rs.exists && typeof rs.get('biz') === 'string' ? await T.loadBiz(rs.get('biz')) : null;
    if (!biz || biz.status !== 'active' || biz.features.secretary !== true) continue;
    const mgr = obj(rs.get('mgr'));
    await T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, async () => {
      const db = T.tdb();
      for (const m of p.live) { const r = await S.putLive(db, m, now, mgr[m.wa]); if (m.d === 'o' && m.src === 'phone') await require('./secretary-wa-ord')._core.phoned(db, m.wa, m.c && m.c.ty === 'text' ? m.c.x : '').catch(() => {}); /* עובד ענה מהטלפון – העוזרת לא מתערבת */ if (r.media) await root.collection('mbxq').doc().create({ biz: biz.bizId, k: 'med', id: r.id, t: now }); }
      for (const s of p.st) await S.putStatus(db, s, now);
      if (p.contacts.length) await S.putContacts(db, p.contacts, now);
      if (p.declined) await db.doc('sec_cfg/mbx').set({ hs: { st: 'declined' } }, { merge: true });
      if (p.hist.length) { // אלפי הודעות: הקובץ נשמר, והעיבוד בטריגר – כדי לענות ל-Meta מיד
        const f = 'mbxh/' + biz.bizId + '/' + crypto.randomUUID();
        await bucket().file(f).save(JSON.stringify(p.hist), { resumable: false, contentType: 'application/json' });
        await root.collection('mbxq').doc().create({ biz: biz.bizId, k: 'hist', f, prog: p.prog, t: now });
      }
    });
  }
}
async function fill(db, now, mgr) { // sec_in (נכנסות) ו-sec_draft (תשובות שנשלחו) → השיחות. בלי לדרוס
  let n = 0;
  for (const [col, w] of [['sec_in', ['ch', '==', 'wa']], ['sec_draft', ['st', '==', 'sent']]]) {
    let last = null;
    for (let i = 0; i < 40; i++) {
      let q = db.collection(col).where(...w).orderBy('__name__').limit(300); if (last) q = q.startAfter(last);
      const s = await q.get(); if (s.empty) break; last = s.docs[s.docs.length - 1];
      const L = [];
      for (const d of s.docs) {
        const v = d.data(), wa = W.waNum(col === 'sec_in' ? v.from : v.wa); if (!wa || !v.wamid || v.short || (col === 'sec_draft' && v.ch && v.ch !== 'wa')) continue;
        const md = v.media && v.media.id ? { id: String(v.media.id), mime: String(v.media.mime || '').split(';')[0], fn: String(v.media.fn || '') } : null;
        const ty = v.type === 'text' || col === 'sec_draft' ? 'text' : v.type === 'audio' ? 'audio' : ['image', 'video', 'document', 'sticker'].includes(v.sub) ? v.sub : 'other';
        L.push({ wa, wamid: v.wamid, d: col === 'sec_in' ? 'i' : 'o', t: Number(v.t || v.sentAt) || now, st: col === 'sec_in' ? undefined : 'sent', src: 'hist', c: Object.assign({ ty, x: String(v.text || '') }, md && ty !== 'text' ? { md } : {}) });
      }
      n += await S.putHist(db, L, now, mgr);
      if (s.size < 300) break;
    }
  }
  const names = await db.collection('sec_snd').limit(3000).get(), b = [];
  for (const d of names.docs) if (d.get('name')) b.push([d.id, d.get('name')]);
  for (let i = 0; i < b.length; i += 300) { const refs = b.slice(i, i + 300).map(([k]) => db.doc('wac/' + k)), ss = await db.getAll(...refs), bt = db.batch(); ss.forEach((s, j) => { if (s.exists && !s.get('name')) bt.update(refs[j], { name: S.cl(b[i + j][1], 60) }); }); await bt.commit(); }
  return n;
}
async function work(d) {
  const biz = await T.loadBiz(d.biz); if (!biz || biz.status !== 'active') return;
  await T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, async () => {
    const db = T.tdb(), now = Date.now(), ref = db.doc('sec_cfg/mbx');
    if (d.k === 'med') { const s = await db.doc('wam/' + d.id).get(); if (s.exists && obj(s.get('md')).id && !s.get('md').p) await pull(db, biz.bizId, d.id, s.data()); return; }
    const pn = (await db.doc('sec_cfg/wa').get()).get('pnid'), rs = pn ? await getFirestore().doc('sec_route/' + pn).get() : null, mgr = rs && rs.exists ? obj(rs.get('mgr')) : {};
    let n = 0;
    if (d.k === 'fill') n = await fill(db, now, mgr);
    if (d.k === 'hist') { const f = bucket().file(d.f), L = JSON.parse((await f.download())[0].toString('utf8')); n = await S.putHist(db, L, now, mgr); await f.delete().catch(() => {});
      for (const m of L.filter((v) => v.c && v.c.md && v.c.md.id).slice(0, 1000)) await getFirestore().collection('mbxq').doc().create({ biz: biz.bizId, k: 'med', id: W.msgId(m.wamid), t: now }); } // קבצים מההיסטוריה – מורידים לפני ש-Meta מוחקת
    await ref.set({ hs: Object.assign({ n: FieldValue.increment(n), upd: now }, d.prog ? { prog: d.prog, st: d.prog >= 100 ? 'done' : 'run' } : {}) }, { merge: true });
  });
}

const WS = [WA_ACCESS_TOKEN, WT.WA_TOK_KEY], GS = [G.SEC_GOOGLE_KEY, G.GOOGLE_CLIENT_SECRET];
exports.mbxState = onCall({ secrets: GS }, wrap('mbxState', mbxState));
exports.mbxCfg = onCall({ secrets: WS }, wrap('mbxCfg', mbxCfg));
exports.mbxMail = onCall({ secrets: GS, timeoutSeconds: 120, memory: '1GiB' }, wrap('mbxMail', mbxMail));
exports.mbxWa = onCall({ secrets: WS, timeoutSeconds: 120, memory: '1GiB' }, wrap('mbxWa', mbxWa));
exports.mbxWork = onDocumentCreated({ document: 'mbxq/{id}', region: NEW_REGION, retry: false, timeoutSeconds: 540, memory: '1GiB', maxInstances: 3, secrets: WS }, async (ev) => {
  const s = ev.data, d = s && s.data ? s.data() : null; if (!d || typeof d.biz !== 'string') return;
  try { await work(d); } catch (e) { logger.error('mbx: work failed', { k: d.k, reason: String((e.details && e.details.reason) || e.code || e.name).slice(0, 40) }); } finally { await s.ref.delete().catch(() => {}); }
});
Object.defineProperty(exports, '_core', { enumerable: false, value: { hook, work, fill, canSee, cfgOf, syncAsk, atc, call: { mbxState: wrap('mbxState', mbxState), mbxCfg: wrap('mbxCfg', mbxCfg), mbxMail: wrap('mbxMail', mbxMail), mbxWa: wrap('mbxWa', mbxWa) } } });
