'use strict';
// קופה (POS), ש5 – עובדים ו-PIN, ואישור אחראי. posAuth({ op, … }). אוסף pospin/{uid} = { h, s, fails, lockUntil, upd, setAt, setBy } – אף אחד לא קורא מהאפליקציה.
//
//   op 'list'                       → { staff: [{ uid, name, role, hasPin, locked, wait }] } – מנהל: עובדי הקופה ומצב הקוד.
//   op 'leads'                      → { staff: [{ uid, name, role, locked }] } – POS:W2, כל מי שבקופה: מי יכול לאשר (אחראי / מנהל עם קוד).
//   op 'set',    { pin, old? }      → { ok } – העובד קובע את הקוד שלו. כבר יש קוד – חייב old (ניסיון שגוי נספר לנעילה).
//   op 'reset',  { uid }            → { ok } – איפוס קוד (ושחרור נעילה) – רק לבעלים (מנהל העסק / מנהל־על). נרשם ב-poslog.
//   op 'verify', { uid?, pin, dev? } → { ok, uid, name, role } – כניסה / החלפת קופאי במסך הקופה. ברירת מחדל: הקוד של המתחבר.
//   op 'approve',{ by, pin, act, pct?, amt?, ref?, dev?, need? }   (need:'manager' – POS:W2: הקופה דורשת מנהל; רק מעלה)
//                                   → { ok, ap, by, name, role, need } – אישור אחראי. by = מי שמאשר (ה-PIN שלו).
//     act 'disc' – הנחה באחוזים (pct): עד discMax.cashier – בלי אישור; אחראי משמרת – עד 10% (ולא יותר מ-discMax.lead); מעל זה – מנהל.
//     act 'void' | 'ret' | 'price' | 'drawer' – אחראי משמרת או מנהל.
//     האישור נרשם ב-poslog/{ap} (k:'appr'); ש2 מצרף את ap למכירה.
//   15.12.2026 – קוד שעון אישי לכל כרטיס עובד (lib/pos-ecode.js; ההחתמה עצמה – posClock op 'code'). מנהל־על בלבד:
//   op 'ecList'                     → { cards: [{ id, name, has, setAt, gone? }] } – כרטיסי העובדים מ-cfg/main והאם יש קוד (אף פעם לא הקוד).
//                                     gone = יש קוד לכרטיס שכבר לא ברשימה שפורסמה.
//   op 'ecSet',  { card, code }     → { ok } – קביעה / החלפה. 4 ספרות, ייחודי בעסק (code-taken), כרטיס שלא ב-cfg/main – no-card.
//   op 'ecDel',  { card }           → { ok } – הסרת הקוד. נרשם ב-poslog (ecode-set / ecode-del).
//   27.12.2026 (הכרעת בעל העסק): ecList / ecSet / ecDel – כל מנהל בעסק שלו (לא רק מנהל־על). כל 4 ספרות מותרות.
//   op 'empAdd', { name, code, card? } → { ok, card } – מנהל: עובד חדש עם קוד שעון, יחד. card – מזהה מהמכשיר של המנהל; בלי – השרת יוצר.
//                                     נשמר ב-empnew/{card} עד שמכשיר המנהל קולט אותו לכרטיסי המשכורות ומפרסם (empPend → empGot).
//   op 'empLink', { card, uid }     → { ok } – מנהל־על: קישור כרטיס עובד למשתמש באפליקציה (אחרי addStaff).
//   op 'empPend'                    → { list: [{ id, name, uid }] } · op 'empGot', { ids } → { ok, n } – מנהל. נמחק רק מה שכבר פורסם ב-cfg/main.
//   16.12.2026 – קופה נעולה ומוכר בקוד (כל מי שבקופה):
//   op 'seller', { code, dev? }     → { ok, card, name, tok, exp } – העובד (בלי חשבון) מקליד את קוד השעון שלו; tok = אסימון חתום (lib/pos-ecode.js)
//                                     ש-posSale / posReturn רושמים ממנו ec / ecn. אותם מונים ונעילות כמו השעון בקוד (poseclk/u_, biz).
//   op 'owner',  { pin?, dev? }     → בלי pin: { ok, has } – האם יש בעל עסק עם קוד (אפשר לנעול את הקופה). עם pin: { ok } – קוד הבעלים
//                                     (pos-pin.verifyOwner) לפתיחת קופה נעולה. מונה נפרד (poseclk/own_u_, own_biz), נעילה והתראה. נרשם ב-poslog (pos-unlock).
//   15.12.2026 – משתמש קופה למחשב בלי מייל (lib/pos-acct.js), מנהל־על בלבד:
//   op 'acList'                     → { accts: [{ uid, user, name, at }] }
//   op 'acAdd', { user?, name?, pass? } → { ok, uid, user, email, pass } – הסיסמה חוזרת פעם אחת בלבד
//   op 'acPass', { uid, pass? }     → { ok, uid, user, pass } · op 'acDel', { uid } → { ok } (השבתה, לא מחיקה)
// אחרי 5 קודים שגויים ברצף – נעילה ל-30 שניות והתראה למנהל (poslog k:'pin-lock' + הודעה לטלפון).
// שגיאות (details.reason): bad-op, bad-input, bad-pin, weak-pin, no-pin, pin-locked, not-owner, not-manager, not-pos, no-user, bad-act,
//   bad-disc, need-manager, need-lead, legacy, feature-off; קוד שעון: not-superadmin, bad-code, weak-code, no-card, code-taken, no-card-key;
//   מוכר / בעלים (16.12.2026): code-locked. משתמש קופה: bad-user, weak-pass, user-taken, no-acct.

const { onCall } = require('./lib/region');
const { inputObject } = require('./lib/roles');
const CF = require('./lib/pos-cfg');
const AG = require('./lib/pos-agg');
const G = require('./lib/pos-gate');
const EC = require('./lib/pos-ecode');
const PIN = require('./lib/pos-pin');
const ACCT = require('./lib/pos-acct');

const ACTS = ['disc', 'void', 'ret', 'price', 'drawer'];

async function auth(request) {
  const input = inputObject(request);
  const op = input.op;
  if (!['list', 'leads', 'set', 'reset', 'verify', 'approve', 'ecList', 'ecSet', 'ecDel', 'empAdd', 'empLink', 'empPend', 'empGot', 'seller', 'owner', 'acList', 'acAdd', 'acPass', 'acDel'].includes(op)) throw G.bad('bad-op', 'פעולה לא מוכרת');
  if (op === 'acList' || op === 'acAdd' || op === 'acPass' || op === 'acDel') return ACCT.acct(request, input);
  if (/^emp/.test(op)) return emp(request, input);
  if (op === 'ecList' || op === 'ecSet' || op === 'ecDel') return ecode(request, input);
  if (op === 'seller') return seller(request, input);
  if (op === 'owner') return owner(request, input);
  if (op === 'list') return list(request);
  if (op === 'leads') return leads(request);
  if (op === 'reset') return reset(request, input);
  if (op === 'set') return setPin(request, input);
  if (op === 'verify') return verify(request, input);
  return approve(request, input);
}

async function list(request) {
  const { db } = await G.gate(request, { mgr: true });
  return { ok: true, staff: await staffOf(db) };
}
// POS:W2 – חלון האישור בקופה: מי יכול לאשר (אחראי משמרת / מנהל עם קוד). כל מי שבקופה – בלי פרטי הקוד, רק שם ותפקיד
async function leads(request) {
  const { db } = await G.gate(request, { sell: true });
  const all = await staffOf(db);
  return { ok: true, staff: all.filter((x) => (x.role === 'manager' || x.role === 'lead') && x.hasPin).map((x) => ({ uid: x.uid, name: x.name, role: x.role, locked: x.locked })) };
}
async function staffOf(db) {
  const [st, ad, pins] = await Promise.all([db.collection('staff').limit(500).get(), db.collection('admins').limit(100).get(), db.collection('pospin').limit(600).get()]);
  const pm = new Map(pins.docs.map((d) => [d.id, d.data()]));
  const now = Date.now();
  const adm = new Map(ad.docs.map((d) => [d.id, d])); // 18.11.2026: מנהל בקופה רק לפי admins/{uid}.perms (pos / posMgr, מנהל־על מדליק)
  const out = [];
  for (const d of st.docs) {
    if (d.get('active') !== true) continue;
    const role = adm.has(d.id) ? G.roleOf({ role: 'manager', admin: adm.get(d.id) }) : G.roleOf({ role: 'employee', staff: d });
    if (!role) continue;
    const p = pm.get(d.id), ls = AG.lockState(p, now);
    out.push({ uid: d.id, name: d.get('name') || '', role, hasPin: !!(p && p.h), locked: ls.locked, wait: ls.wait });
  }
  for (const [u, a] of adm) {
    if (out.some((x) => x.uid === u)) continue;
    const role = G.roleOf({ role: 'manager', admin: a });
    if (!role) continue;
    const p = pm.get(u), ls = AG.lockState(p, now);
    out.push({ uid: u, name: '', role, hasPin: !!(p && p.h), locked: ls.locked, wait: ls.wait });
  }
  out.sort((a, b) => String(a.name).localeCompare(String(b.name), 'he'));
  return out;
}

async function setPin(request, input) {
  // 18.11.2026: כל מנהל קובע לעצמו קוד גם בלי מתג קופה (קוד הבעלים משמש גם לאישור שינויי הגדרות – pos-pin.verifyOwner); עובד – רק עם pos / posMgr
  const { who, db, role } = await G.gate(request, {});
  if (!role && who.role !== 'manager') throw G.deny('not-pos', 'אין לך הרשאת קופה');
  try { AG.pinCheckNew(input.pin); } catch (e) { throw G.aggErr(e); }
  const now = Date.now();
  let r = null;
  await G.runTx(db, async (tx) => {
    r = null;
    const s = await tx.get(db.doc('pospin/' + who.uid));
    if (s.exists && s.get('h')) {
      if (typeof input.old !== 'string') throw G.bad('bad-input', 'כתבו את הקוד הנוכחי');
      r = await G.pinTx(tx, db, who.uid, input.old, now);
      G.pinWrite(tx, db, r, who, who.uid, now);
      if (!r.ok) return;
    }
    const h = AG.pinHash(input.pin);
    tx.set(db.doc('pospin/' + who.uid), { h: h.h, s: h.s, fails: 0, lockUntil: 0, upd: now, setAt: now, setBy: who.uid });
  });
  if (r && !r.ok) { await G.pinAlert(db, who, who.uid, r); G.pinThrow(r); }
  return { ok: true };
}

// איפוס – רק לבעלים: מנהל העסק (admins) או מנהל־על. אחראי משמרת – לא.
async function reset(request, input) {
  const { who, db } = await G.gate(request, {});
  if (who.role !== 'manager') throw G.deny('not-owner', 'איפוס קוד – רק לבעלים');
  if (typeof input.uid !== 'string' || !G.UID_RE.test(input.uid)) throw G.bad('bad-input', 'עובד לא תקין');
  const now = Date.now();
  await G.runTx(db, async (tx) => {
    tx.set(db.doc('pospin/' + input.uid), { h: null, s: null, fails: 0, lockUntil: 0, upd: now, resetAt: now, resetBy: who.uid });
    tx.set(db.collection('poslog').doc(), { k: 'pin-reset', uid: input.uid, by: who.uid, at: now });
  });
  return { ok: true };
}

async function verify(request, input) {
  const { who, db } = await G.gate(request, { sell: true });
  const uid = input.uid == null ? who.uid : input.uid;
  if (typeof uid !== 'string' || !G.UID_RE.test(uid)) throw G.bad('bad-input', 'עובד לא תקין');
  if (typeof input.pin !== 'string') throw G.bad('bad-pin', 'כתבו קוד');
  const x = await G.roleOfUid(db, uid);
  if (!x.role) throw G.nf('no-user', 'העובד לא נמצא או שאין לו הרשאת קופה');
  const dev = G.K.isDev(input.dev) ? input.dev : null;
  const now = Date.now();
  let r;
  await G.runTx(db, async (tx) => { r = await G.pinTx(tx, db, uid, input.pin, now); G.pinWrite(tx, db, r, who, uid, now, dev); });
  await G.pinAlert(db, who, uid, r);
  G.pinThrow(r);
  return { ok: true, uid, name: x.name, role: x.role };
}

async function approve(request, input) {
  const { who, db } = await G.gate(request, { sell: true });
  if (!ACTS.includes(input.act)) throw G.bad('bad-act', 'סוג אישור לא מוכר');
  if (typeof input.by !== 'string' || !G.UID_RE.test(input.by)) throw G.bad('bad-input', 'בחרו מי מאשר');
  if (typeof input.pin !== 'string') throw G.bad('bad-pin', 'כתבו קוד');
  let need = 'lead';
  if (input.act === 'disc') {
    const cfg = await require('./lib/pos-cfg-read').cfgOf(db); // POS:W2: לפי הסכמה של ש4
    try { need = AG.discNeed(input.pct, cfg); } catch (e) { throw G.aggErr(e); }
    if (need === null && input.need !== 'manager') return { ok: true, ap: null, need: null };
  }
  // POS:W2: הקופה מבקשת אישור מנהל במפורש (מתחת למחיר מינימום, החזרה מעל retMgrAbove) – רק מעלה את הדרישה, אף פעם לא מורידה
  if (input.need === 'manager') need = 'manager';
  const x = await G.roleOfUid(db, input.by);
  if (!x.role) throw G.nf('no-user', 'העובד המאשר לא נמצא');
  if (!AG.canApprove(x.role, need)) throw G.deny(need === 'manager' ? 'need-manager' : 'need-lead', need === 'manager' ? 'נדרש אישור מנהל' : 'נדרש אישור אחראי משמרת');
  const dev = G.K.isDev(input.dev) ? input.dev : null;
  const now = Date.now();
  let r, ap = null;
  await G.runTx(db, async (tx) => {
    r = await G.pinTx(tx, db, input.by, input.pin, now);
    G.pinWrite(tx, db, r, who, input.by, now, dev);
    if (!r.ok) return;
    const ref = db.collection('poslog').doc();
    ap = ref.id;
    // POS:W2 (סבב 2): האישור קשור למה שאושר – pct (הנחה), amt (סכום החזרה באגורות) ו-ref (השורה / העגלה / המכירה). posSale / posReturn דוחים חריגה
    const amt = input.act === 'ret' && Number.isInteger(input.amt) && input.amt >= 0 && input.amt <= 1e9 ? input.amt : null;
    tx.set(ref, { k: 'appr', act: input.act, pct: input.act === 'disc' ? input.pct : null, amt, ref: G.str(input.ref, 80) || null, by: input.by, role: x.role, need, for: who.uid, dev, at: now, used: false });
  });
  await G.pinAlert(db, who, input.by, r);
  G.pinThrow(r);
  return { ok: true, ap, by: input.by, name: x.name, role: x.role, need };
}

// ---------- קוד שעון לכרטיס עובד (מנהל־על בלבד) ----------
async function ecode(request, input) {
  const { who, db } = await G.gate(request, { mgr: true });
  const cards = await EC.cardsOf(db);
  if (input.op === 'ecList') {
    const s = await db.collection('posecode').limit(1000).get();
    const has = new Map(s.docs.filter((d) => typeof d.get('k') === 'string').map((d) => [d.id, d]));
    const app = await appOf(db, s);
    const out = [...cards].map(([id, name]) => ({ id, name, has: has.has(id), setAt: has.has(id) ? has.get(id).get('setAt') || null : null, app: app.has(id) }));
    for (const [id, d] of has) if (!cards.has(id)) out.push({ id, name: d.get('n') || id, has: true, setAt: d.get('setAt') || null, gone: true });
    out.sort((a, b) => String(a.name).localeCompare(String(b.name), 'he'));
    return { ok: true, cards: out };
  }
  const card = input.card;
  if (typeof card !== 'string' || !EC.CARD_RE.test(card)) throw G.bad('bad-input', 'כרטיס עובד לא תקין');
  const now = Date.now();
  const cRef = db.doc('posecode/' + card);
  if (input.op === 'ecDel') {
    await G.runTx(db, async (tx) => {
      const c = await tx.get(cRef);
      const k = c.exists ? c.get('k') : null;
      const kRef = typeof k === 'string' ? db.doc('posecodek/' + k) : null;
      const ks = kRef ? await tx.get(kRef) : null;
      if (ks && ks.exists && ks.get('card') === card) tx.delete(kRef);
      if (c.exists) tx.delete(cRef);
      tx.set(db.collection('poslog').doc(), { k: 'ecode-del', card, by: who.uid, at: now });
    });
    return { ok: true };
  }
  if (!cards.has(card)) throw G.nf('no-card', 'העובד לא נמצא ברשימת העובדים שפורסמה. פרסמו את ההגדרות במכשיר המנהל ונסו שוב');
  try { EC.checkNew(input.code); } catch (e) { throw G.aggErr(e); }
  await setCode(db, who, card, cards.get(card), input.code, now);
  return { ok: true };
}
// כתיבת הקוד (ויחד איתו, בעובד חדש, הרישום ב-empnew)
async function setCode(db, who, card, name, code, now, isNew) {
  const cRef = db.doc('posecode/' + card);
  const k = EC.lookup(who.bizId, code); // לפני הטרנזקציה: סוד חסר → שום דבר לא נכתב
  await G.runTx(db, async (tx) => {
    const kRef = db.doc('posecodek/' + k);
    const [c, ks] = [await tx.get(cRef), await tx.get(kRef)];
    const other = ks.exists ? ks.get('card') : null;
    // הטביעה רשומה על כרטיס אחר – תפוס, אלא אם הרישום יתום (הכרטיס האחר כבר עם קוד אחר / בלי קוד)
    if (typeof other === 'string' && other !== card && EC.CARD_RE.test(other)) {
      const o = await tx.get(db.doc('posecode/' + other));
      if (o.exists && o.get('k') === k) throw G.pre('code-taken', 'הקוד הזה כבר שייך לעובד אחר. בחרו קוד אחר');
    }
    const old = c.exists ? c.get('k') : null;
    let oldRef = null;
    if (typeof old === 'string' && old !== k) {
      const os = await tx.get(db.doc('posecodek/' + old));
      if (os.exists && os.get('card') === card) oldRef = os.ref;
    }
    if (oldRef) tx.delete(oldRef);
    const u = c.exists ? c.get('uid') : null;
    tx.set(cRef, Object.assign({ k, n: name, setAt: now, setBy: who.uid }, typeof u === 'string' ? { uid: u } : {}));
    tx.set(kRef, { card, at: now });
    if (isNew) tx.set(db.doc('empnew/' + card), { name, at: now, by: who.uid });
    tx.set(db.collection('poslog').doc(), Object.assign({ k: 'ecode-set', card, by: who.uid, at: now }, isNew ? { emp: 1 } : {}));
  });
}
// לאילו כרטיסים יש כבר משתמש באפליקציה (posecode.uid, empnew.uid, או הקישורים מהמכשיר של המנהל – paycfg/clock)
async function appOf(db, codes) {
  const o = new Set(codes.docs.filter((d) => typeof d.get('uid') === 'string').map((d) => d.id));
  const [n, c] = await Promise.all([db.collection('empnew').limit(300).get(), db.doc('paycfg/clock').get()]);
  n.docs.forEach((d) => { if (typeof d.get('uid') === 'string') o.add(d.id); });
  for (const g of (c.exists && Array.isArray(c.get('g')) ? c.get('g') : [])) {
    const w = g && Array.isArray(g.w) ? g.w : [];
    if (w.some((x) => !String(x).startsWith(EC.WHO_PFX))) w.forEach((x) => { if (String(x).startsWith(EC.WHO_PFX)) o.add(String(x).slice(EC.WHO_PFX.length)); });
  }
  return o;
}
// ---------- עובד חדש עם קוד שעון (27.12.2026) ----------
async function emp(request, input) {
  const { who, db } = await G.gate(request, { mgr: true });
  const now = Date.now(), op = input.op;
  if (op === 'empPend') return { ok: true, list: (await db.collection('empnew').limit(300).get()).docs.map((d) => ({ id: d.id, name: d.get('name') || '', uid: d.get('uid') || null })) };
  if (op === 'empGot') {
    const ids = input.ids;
    if (!Array.isArray(ids) || ids.length > 300 || !ids.every((x) => typeof x === 'string' && EC.CARD_RE.test(x))) throw G.bad('bad-input', 'רשימה לא תקינה');
    const pub = await EC.cardsOf(db, { pub: true }), L = ids.filter((x) => pub.has(x));
    for (const x of L) await db.doc('empnew/' + x).delete();
    return { ok: true, n: L.length };
  }
  const cards = await EC.cardsOf(db);
  if (op === 'empLink') {
    if (!who.superadmin) throw G.deny('not-superadmin', 'כניסה לאפליקציה לעובד – רק מנהל־על');
    const { card, uid } = input;
    if (typeof card !== 'string' || !EC.CARD_RE.test(card) || typeof uid !== 'string' || !G.UID_RE.test(uid)) throw G.bad('bad-input', 'עובד לא תקין');
    if (!cards.has(card)) throw G.nf('no-card', 'העובד לא נמצא ברשימת העובדים');
    if (!(await db.doc('staff/' + uid).get()).exists) throw G.nf('no-user', 'המשתמש לא נמצא בעסק');
    await db.doc('posecode/' + card).set({ uid, n: cards.get(card) }, { merge: true });
    await db.doc('empnew/' + card).set({ name: cards.get(card), uid, at: now, by: who.uid }, { merge: true });
    return { ok: true };
  }
  const name = G.str(input.name, 60);
  if (!name) throw G.bad('bad-name', 'כתבו את שם העובד (עד 60 תווים)');
  try { EC.checkNew(input.code); } catch (e) { throw G.aggErr(e); }
  let card = input.card;
  if (card === undefined) {
    const nk = (v) => String(v).replace(/["'`׳״]/g, '').replace(/\s+/g, ' ').trim();
    if ([...cards.values()].some((n) => nk(n) === nk(name))) throw G.pre('name-taken', 'כבר יש עובד בשם הזה. את הקוד שלו קובעים ב"קודי שעון לעובדים"');
    card = 'n' + require('node:crypto').randomBytes(9).toString('hex');
  }
  if (typeof card !== 'string' || !EC.CARD_RE.test(card)) throw G.bad('bad-input', 'כרטיס עובד לא תקין');
  await setCode(db, who, card, name, input.code, now, !cards.has(card));
  return { ok: true, card };
}

// ---------- מוכר בקוד (16.12.2026): עובד בלי חשבון מוכר בקופה ----------
async function seller(request, input) {
  const { who, db } = await G.gate(request, { sell: true });
  if (typeof input.code !== 'string' || !EC.CODE_RE.test(input.code)) throw G.bad('bad-code', 'כתבו קוד בן 4 ספרות');
  const dev = G.K.isDev(input.dev) ? input.dev : null;
  const k = EC.lookup(who.bizId, input.code); // סוד חסר → שגיאה לפני כל ספירה
  const cards = await EC.cardsOf(db);
  const now = Date.now();
  let card = null, f = null;
  await G.runTx(db, async (tx) => {
    card = null; f = null;
    const g = await EC.guardTx(tx, db, who.uid, dev, now, async () => {
      const ks = await tx.get(db.doc('posecodek/' + k));
      card = ks.exists ? ks.get('card') : null;
      const cs = typeof card === 'string' && EC.CARD_RE.test(card) ? await tx.get(db.doc('posecode/' + card)) : null;
      return !!(cs && cs.exists && cs.get('k') === k);
    });
    if (!g.ok) f = g.f;
  });
  if (f) {
    await lockAlert(db, who, dev, f, 'קוד מוכר', 'הקוד למוכרים ולשעון');
    if (f.why === 'code-locked') throw G.pre('code-locked', `יותר מדי קודים שגויים. נסו שוב בעוד ${EC.minTxt(f.wait)} דקות${f.biz ? ' (נעול בכל העסק)' : ''}`);
    throw G.deny('bad-code', f.left > 0 ? `קוד שגוי. נותרו ${f.left} ניסיונות` : 'קוד שגוי');
  }
  if (!cards.has(card)) throw G.nf('no-card', 'העובד לא נמצא ברשימת העובדים. פנו למנהל');
  const name = cards.get(card), exp = now + EC.TOK_MS;
  const tok = EC.tokSign(who.bizId, { u: who.uid, c: card, n: name, d: dev, i: now, e: exp });
  return { ok: true, card, name, tok, exp };
}

// ---------- קוד הבעלים – פתיחת קופה נעולה (16.12.2026) ----------
async function owner(request, input) {
  const { who, db } = await G.gate(request, { sell: true });
  if (input.pin == null) {
    const ad = await db.collection('admins').where('own', '==', true).limit(20).get();
    const pins = await Promise.all(ad.docs.map((d) => db.doc('pospin/' + d.id).get()));
    return { ok: true, has: pins.some((s) => s.exists && !!s.get('h')) };
  }
  if (typeof input.pin !== 'string' || !/^[0-9]{4,8}$/.test(input.pin)) throw G.bad('bad-pin', 'כתבו את קוד הבעלים');
  const dev = G.K.isDev(input.dev) ? input.dev : null;
  const now = Date.now();
  let f = null, by = null;
  await G.runTx(db, async (tx) => {
    f = null; by = null;
    const g = await EC.guardTx(tx, db, who.uid, dev, now, async () => { by = await PIN.verifyOwner(db, input.pin); return !!by; }, { pfx: 'own_', logK: ['own-lock', 'own-biz-lock'] });
    if (!g.ok) { f = g.f; return; }
    tx.set(db.collection('poslog').doc(), { k: 'pos-unlock', by: who.uid, own: by, dev, at: now });
  });
  if (f) {
    await lockAlert(db, who, dev, f, 'קוד בעלים', 'פתיחת הקופה הנעולה');
    if (f.why === 'code-locked') throw G.pre('code-locked', `יותר מדי ניסיונות. נסו שוב בעוד ${EC.minTxt(f.wait)} דקות`);
    throw G.deny('bad-pin', f.left > 0 ? `קוד שגוי. נותרו ${f.left} ניסיונות` : 'קוד שגוי');
  }
  return { ok: true };
}
async function lockAlert(db, who, dev, f, what, scope) {
  if (!f.aU && !f.aB) return;
  const me = (who.staff && who.staff.exists && who.staff.get('name')) || '';
  const where = (dev ? 'קופה ' + dev : 'מכשיר') + (me ? ', ' + me : '');
  if (f.aU) await G.alertMgrs(db, who, 'קופה – נעילת ' + what, `5 קודים שגויים (${what}, ${where}). ${scope} ננעל במכשיר הזה ל-${EC.minTxt(f.uDur)} דקות.`, 'lk_' + who.uid + '_' + Date.now());
  if (f.aB) await G.alertMgrs(db, who, 'קופה – נעילת ' + what + ' בכל העסק', `יותר מדי קודים שגויים (${what}, אחרון: ${where}). ${scope} ננעל בכל הקופות ל-${EC.minTxt(f.bDur)} דקות.`, 'lkb_' + Date.now());
}

exports.posAuth = onCall({ secrets: [EC.KEY] }, G.wrap('posAuth', auth));
Object.defineProperty(exports, '_core', { enumerable: false, value: { auth, call: () => G.wrap('posAuth', auth) } });
