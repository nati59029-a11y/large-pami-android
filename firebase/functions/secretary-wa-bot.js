'use strict';
// הבוט בווצאפ (28.12.2026): מרכז ההגדרות ומענה לפי קטגוריות. לוגיקה טהורה: lib/wa-bot.js. המסך: www/wa-bot.js.
//
// קליטה: secretary-wa.js doSec → gate (פעיל לשולח? שבת/חג → 'hold'), first (באמצע שיחה עם הבוט – לפני ההזמנות) ו-turn (אחרי ההזמנות).
//   turn מחזיר null = לא טופל, { pass } = הלקוח קיבל הודעה והפנייה ממשיכה לטיוטה למנהל, { order } = הזמנה, { bot } = טופל.
// כבוי כברירת מחדל (sec_cfg/bot.on). who 'test' = רק מספרי הניסיון. "עצור הכל" עוצר (sendAuto). הזמנות ודף אכיל לא תלויים בבוט.
//
// אוספים (שרת בלבד – הכלל הסוגר בחוקים; ב-SEC_COLLS וב-migrate):
//   sec_cfg/bot    { on, who, nums, bg, gen:{…}, qa:[כלליות] }        sec_cfg/botq { G:[קבוצות של שאלות בלי מענה], at, hT (עד איזו הודעה נסרקה ההיסטוריה) }
//   sec_bcat/{id}  קטגוריה (lib catOf) + iv (הראיון)
//   sec_bs/{wa}    שיחה: { s (מצב), q[], seen[], lk, man, manBy, manAt, ak, lq:{id,at} }
//   sec_bq/{hash}  שאלה בלי מענה, בלי פרטים מזהים: { q, a, cat, t, st:'new'|'grp'|'skip', g }
//   sec_bcard/{id} פרטים שפונה מסר: { cat, catN, wa, name, f:[{l,v}], uid, t, st:'new'|'ok'|'no' }. נמחק 6 חודשים אחרי שהקטגוריה נסגרה
const crypto = require('node:crypto');
const logger = require('firebase-functions/logger');
const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue } = require('firebase-admin/firestore');
const { onCall } = require('./lib/region');
const { requireStaff, inputObject } = require('./lib/roles');
const T = require('./lib/tenant');
const W = require('./lib/sec-wa');
const B = require('./lib/wa-bot');
const WO = require('./lib/wa-ord');
const K = require('./lib/sec-know');
const TKT = require('./lib/tk-time');
const AI = require('./lib/sec-ai');
const WA = () => require('./secretary-wa')._core;
const err = (code, reason, msg) => new HttpsError(code, msg, { reason });
const bad = (r, m) => err('invalid-argument', r, m), pre = (r, m) => err('failed-precondition', r, m);
const ID_RE = /^[A-Za-z0-9_-]{1,60}$/, LK_MS = 90000, WAIT_MS = 1500, KEEP_M = 6;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nid = () => crypto.randomBytes(8).toString('hex');
const qid = (m) => 'q' + crypto.createHash('sha256').update('bq|' + m, 'utf8').digest('hex').slice(0, 32);
const reasonOf = (e) => String((e && e.details && e.details.reason) || (e && e.code) || 'error').slice(0, 40);
const wlog = (by, who, act, extra) => Object.assign(require('./secretary')._core.logData(by, who, act, extra), { ch: 'wa' });
const slog = (db, by, act, extra) => db.collection('sec_log').doc().set(wlog(by, by ? 'mgr' : 'sec', act, extra)).catch(() => {});
const cfgRef = (db) => db.doc('sec_cfg/bot'), qRef = (db) => db.doc('sec_cfg/botq'), bs = (db, wa) => db.doc('sec_bs/' + wa);
const feat = (k) => { const b = (T.scope() || {}).biz; return !!(b && b.features && b.features[k] === true); };
async function cats(db) { const s = await db.collection('sec_bcat').limit(200).get(); return s.docs.map((d) => B.catOf(d.id, d.data())).sort((a, b) => a.at - b.at); }

// =====================================================================================
// מענה ללקוח
// =====================================================================================
async function gate(db, x, o, stop) {
  if (stop || !feat('secretary')) return null;
  const s = await cfgRef(db).get();
  if (!s.exists) return null;
  const cfg = B.cfgOf(s.data());
  if (!B.inBot(cfg, x.from)) return null;
  o.bot = { cfg };
  return TKT.quietAt(o.now) ? 'hold' : 'on';
}
// הסביבה של השיחה: הקטגוריות והתשובות שהלקוח הזה רשאי לקבל. sim – במסך הניסיון (cat: גם קטגוריה שעוד טיוטה, והתשובות שעוד לא אושרו לא נכנסות)
async function envOf(db, wa, o, sim) {
  const now = o.now || Date.now(), cfg = (o.bot && o.bot.cfg) || B.cfgOf((await cfgRef(db).get()).data());
  const [L, pub, names, ws, os] = await Promise.all([cats(db), WA().pubInfo(db), WA().staffNames(db), db.doc('sec_cfg/wa').get(), db.doc('sec_cfg/wo').get()]);
  const wc = WA().waCfgOf(ws), oc = WO.cfgOf(os.data(), (T.scope() || {}).bizId === T.BIZ0);
  const C = sim ? L.filter((c) => !c.del && (c.id === sim.cat || c.st === 'on' || c.st === 'test')).map((c) => Object.assign({}, c, { shut: c.id !== sim.cat && B.catShut(c, now) })).filter((c) => !c.shut || c.offT) : B.liveCats(cfg, L, wa, now);
  const ord = feat('orders') && (sim ? oc.on === true : !!(o.wo && o.wo.ord)), edb = feat('orders') && (sim ? oc.edb === true : !!(o.wo && o.wo.edb));
  const facts = pub.facts.concat(ord ? [WO.shipInfo({ cfg: oc, ws: false })] : []);
  if (!cfg.gen.hello && wc.open.on && wc.open.text) cfg.gen.hello = wc.open.text; // הודעת הפתיחה שכבר נכתבה במזכירה
  return { cfg, C, facts, names, now, ord, edb, off: W.outsideHours(now, wc.ackH, K.bizDay, K.dayOf).ok };
}
async function think(db, env, s, text, btn, o, h) {
  const at = (s1) => { env.Q = B.qaList(env.cfg, env.C, s1.cat); env.info = B.allowText(env.cfg, env.C, env.Q, env.facts); };
  at(s || {});
  env.noOrd = !!(h && h.noOrder);
  const p = B.pre(env, s, text, btn);
  if (!p.think) return p;
  at(p.s);
  const turn = B.userTurn(B.infoText(env.cfg, env.C, env.Q, env.facts, p.s.cat), p.s, env.C, WO.maskCard(p.think).text, p.force);
  const r = await WA().withCost(db, o, () => (o.ai || AI.chat)({ system: B.SYS, tools: B.DECL, tier: 'fast', timeoutMs: 20000, turns: [{ role: 'u', text: turn }] }));
  if (r.saving) return { saving: true, s: p.s };
  const k = (r.calls || []).find((x) => x && x.name === 'botTurn');
  const d = B.decide(env, p.s, k && k.args, p.think, p.force);
  if (d.order) d.s = s || {};
  return d;
}
// הבוט באמצע משהו עם הלקוח (איסוף פרטים, שאלת הבהרה, נושא מלפני רגע, לחיצה על כפתור שלו) – ההודעה מגיעה אליו לפני ההזמנות
async function first(db, x, now, text, o) {
  if (B.parseBtn(x.btn)) return true;
  if (x.ord || x.btn) return false;
  const wr = db.doc('sec_wo/' + x.from), [d, w] = await Promise.all([bs(db, x.from).get(), wr.get()]), wd = w.exists ? w.data() : {};
  const v = d.exists ? d.data() : null, s = v && v.s;
  if (!s || v.man || (!s.col && wd.cart) || !(s.col || ((s.cat || s.clar) && now - (s.at || 0) < B.FIRST_MS))) return false;
  // קובץ באמצע מסירת פרטים (קורות חיים) שייך לפנייה, אלא אם הלקוח התחיל אחר כך דף אכיל
  if (s.col && x.type === 'other') return !(o && o.wo && o.wo.edb && wd.eb && wd.eb.st === 'col' && (wd.eb.at || 0) > (s.at || 0));
  // "דף אכיל", או תשובה על טיוטה של דף אכיל שמחכה לאישור – לשם
  if (o && o.wo && o.wo.edb && !wd.man && await require('./edb-wa').want(db, wd, Object.assign({}, x, { t: x.t || now }), text || '', wr)) return false;
  return true;
}
// השיחה אצל עובד: בהזמנות (sec_wo.man) או כאן
const manOn = (d, now) => d.man === true && now - (d.manAt || 0) < (d.manBy === 'staff' ? B.STAFF_MS : B.MAN_MS);
const Q_MS = 10 * 60e3; // הודעה שנשארה בתור מעיבוד שנכשל לא מצטרפת להודעה מאוחרת
const uniq = (L) => [...new Set(L)];
async function turn(db, id, x, o, text0, tr, lang, flags, h) {
  const wa = x.from, now = o.now, ref = bs(db, wa), wr = db.doc('sec_wo/' + wa), mk = WO.maskCard(text0 || ''), text = mk.text, file = x.type === 'other', solo = !!x.btn || file;
  const [cs, ws] = await Promise.all([ref.get(), wr.get()]), d0 = cs.exists ? cs.data() : {};
  if (mk.hit) await require('./secretary-wa-ord')._core.maskIn(db, id, x, text, tr);
  if ((d0.seen || []).includes(id)) { // עיבוד חוזר: תשובה שנשמרה ואולי לא יצאה (נפילה באמצע) – נשלחת עכשיו. לא יצאה – הפנייה ממשיכה לטיוטה למנהל
    let ok = true;
    if (d0.owe && d0.owe.id === id) { ok = !manStaff(d0, now) && (await WA().sendAuto(db, { pnid: x.pnid, in: id }, wa, d0.owe.msg, 'bot', o, d0.owe.wi, true)).sent === true; await ref.update({ owe: FieldValue.delete() }); }
    if (!ok || (d0.passed || []).includes(id)) return { pass: true };
    await db.doc('sec_in/' + id).update({ st: 'done', cls: 'other', lang, bot: true });
    return { bot: 'seen' };
  }
  if (file && !(d0.s && d0.s.col && !d0.man)) return null; // קובץ – רק באמצע מסירת פרטים (למשל קורות חיים)
  if (!file && !text.trim() && !x.btn) return null;
  if (ws.exists && ws.get('man') === true) return null; // עובד מטפל בהזמנה – הבוט שותק
  const back = x.btn === 'bc:x:back' || WO.BOT_RE.test(text);
  const quiet = (v) => manOn(v, now) && (v.manBy === 'staff' || !(back || (B.parseBtn(x.btn) && x.btn !== 'bc:x:agent')));
  const waits = async (v) => { // הלקוח כותב שוב בזמן שהוא מחכה לעובד – הודעה אחת, ואחריה שתיקה
    if (v.manBy === 'staff' || v.ak || /^\s*(תודה|אוקי|בסדר)/.test(text)) return null;
    const env = await envOf(db, wa, o), r = await WA().sendAuto(db, { pnid: x.pnid }, wa, B.genOf(env.cfg, 'wait'), 'bot', o, WO.btns([['bc:x:back', WO.BOT_T]]), true);
    if (r.sent) { x.wAck = true; await ref.set({ ak: true }, { merge: true }); }
    return null;
  };
  if (quiet(d0)) return waits(d0);
  if (!W.inWindow(x.t || now, Date.now())) return null;
  // הודעות טקסט קצרות ברצף נאספות לתשובה אחת, והודעות של אותו לקוח מעובדות בזו אחר זו. כפתור או קובץ – תור משלו, אחרי הטקסט שלפניו
  if (!solo) { await ref.set({ wa, upd: now, q: FieldValue.arrayUnion({ id, t: x.t || now, a: Date.now(), text: text.slice(0, 2000) }) }, { merge: true }); await sleep(o.waitMs !== undefined ? o.waitMs : WAIT_MS); } else await ref.set({ wa, upd: now }, { merge: true });
  let d = null;
  for (let i = 0; i < 40 && !d; i++) {
    d = await db.runTransaction(async (tx) => { const s = await tx.get(ref), v = s.data() || {}; if ((v.seen || []).includes(id)) return { merged: true, v }; if (v.lk && v.lk.id !== id && Date.now() - v.lk.t < LK_MS) return null; tx.update(ref, { lk: { id, t: Date.now() } }); return v; });
    if (!d) await sleep(1000);
  }
  if (!d) throw pre('busy', 'השיחה עוד בעיבוד');
  const finIn = (up) => db.doc('sec_in/' + id).update(Object.assign({ st: 'done', cls: 'other', lang, flags: flags.concat(mk.hit ? ['card'] : []), bot: true }, tr ? { tr: text } : {}, up || {}));
  if (d.merged) { if ((d.v.passed || []).includes(id)) return { pass: true }; await finIn(); return { bot: 'merged' }; }
  let ids = [id];
  try {
    if (quiet(d)) return await waits(d); // עובד נכנס, או שהשיחה הועברה לעובד, בזמן ההמתנה
    const Q = (d.q || []).filter((q) => q.id === id || (Date.now() - (q.a || 0) < Q_MS && (!solo || q.t <= (x.t || now))));
    if (!solo && !Q.some((q) => q.id === id)) Q.push({ id, t: x.t || now, text });
    const before = Q.sort((a, b) => a.t - b.t).map((q) => q.text).join('\n').trim();
    const env = await envOf(db, wa, o), sn = await db.doc('sec_snd/' + wa).get(), s0 = Object.assign({}, d.s);
    if (sn.exists && sn.get('openAt') > (s0.h0 || 0)) s0.h0 = sn.get('openAt'); // הודעת הפתיחה של המזכירה כבר יצאה
    env.names = env.names.concat(String(x.name || '').split(/\s+/));
    const saves = [], cardsL = [], keep = (v) => { if (v.save) saves.push(v.save); if (v.card) cardsL.push(v.card); };
    const fileStep = (s) => B.decide(Object.assign({}, env, { Q: [], info: '' }), s, { intent: 'detail', cat: -1, qa: -1, ok: false, vals: [] }, 'נשלח קובץ (נמצא בשיחה)');
    let r;
    if (back) r = { s: Object.assign(s0, { at: now }), reply: { text: 'אפשר להמשיך כאן. במה אפשר לעזור?' }, src: 'back' };
    else if (!solo) { ids = uniq(Q.map((q) => q.id).concat(id)); r = await think(db, env, s0, before || text, '', o, h); } else {
      const b = B.parseBtn(x.btn), hum = x.btn === 'bc:x:agent';
      let s1 = s0, a = null;
      if (before && !hum) { // טקסט שנשלח ממש לפני הלחיצה או הקובץ
        const c = b && b.k !== 'x' && env.C.find((y) => y.id === b.v && !y.shut);
        if (c && b.k === 'c') s1 = Object.assign({}, s0, { clarQ: before }); // הבחירה עונה על "באיזה נושא"
        else { if (c) s1 = Object.assign({}, s0, { cat: c.id, at: now }); a = await think(db, Object.assign({}, env), s1, before, '', o, { noOrder: true }); }
        if (a && a.saving) return null;
        ids = uniq(Q.map((q) => q.id).concat(id));
        if (a) { keep(a); s1 = a.s; }
        if (a && ['none', 'miss'].includes(a.src)) { saves.push({ q: before, cat: c ? c.id : '' }); a = null; }
      }
      if (a && (a.hand || (file && !a.s.col))) r = a; else {
        r = file ? fileStep(s1) : await think(db, env, s1, text, x.btn, o, h);
        if (a && a.reply && r.reply && !file && a.src !== 'ask') r.reply.text = a.reply.text + '\n\n' + r.reply.text;
      }
      if (r === a) r = Object.assign({}, r, { save: null, card: null });
    }
    if (r.order) return { order: true };
    if (r.saving) return null;
    keep(r);
    const wi = !r.reply ? null : r.reply.btn ? { btn: r.reply.btn, ask: 'איך להמשיך?' } : r.reply.list ? { list: r.reply.list, ask: 'לבחירת נושא:' } : null;
    let msg = r.reply ? r.reply.text : ''; if (mk.hit && msg) msg = 'לביטחונכם – לא שולחים מספר כרטיס בווצאפ. המספר הוסתר.\n\n' + msg;
    // השאלה והכרטיס נשמרים לפני השליחה: תקלה בשליחה לא מאבדת פנייה
    const hc = env.C.find((c) => c.id === r.cat) || null, up = { s: r.s, name: B.line(x.name, 60) };
    if (saves.length) up.lq = await saveQ(db, id, saves[saves.length - 1], env.names, now);
    let card = '';
    for (const c of cardsL) card = await saveCard(db, env, c, x, now);
    // רגע לפני השליחה: עובד נכנס לשיחה, או שהבוט כובה / השתנו מספרי הניסיון, בזמן שהמודל חשב → לא שולחים
    const go = await db.runTransaction(async (tx) => {
      const [s, c, w] = await Promise.all([tx.get(ref), tx.get(cfgRef(db)), tx.get(wr)]), v = s.data() || {}, seen = uniq((v.seen || []).concat(ids)).slice(-60), pass = uniq((v.passed || []).concat(ids)).slice(-60);
      if (manStaff(v, now) || (w.exists && w.get('man') === true) || !B.inBot(B.cfgOf(c.data()), wa)) { tx.update(ref, Object.assign({ seen, passed: pass }, cardsL.length ? { s: Object.assign({}, r.s, { col: null }) } : {})); return false; }
      const hd = !!r.hand;
      tx.update(ref, Object.assign(up, r.quiet ? { seen } : { seen, passed: hd ? pass : v.passed || [], man: hd, ak: false, owe: { id, msg, wi } }, hd ? { wait: true, manBy: '', manAt: now, why: r.hand, wuid: hc ? hc.uid : '', wcat: hc ? hc.name : '' } : back ? { wait: false } : {}));
      return true;
    });
    if (!go) return { pass: true, why: 'staff' };
    if (r.quiet) { await finIn(); return { bot: 'quiet' }; }
    const sent = await WA().sendAuto(db, { pnid: x.pnid, in: id }, wa, msg, 'bot', o, wi, true);
    if (sent.sent && r.s && r.s.h0 === now) await db.doc('sec_snd/' + wa).set({ openAt: now }, { merge: true }); // הודעת הפתיחה של המזכירה לא תישלח שוב
    await slog(db, '', 'waBot', { tgt: id, note: (r.src || '') + (r.hand ? ':' + r.hand : '') + (card ? ':card' : '') });
    if (r.hand || saves.length) await tell(db, hc, r.hand ? 'ווצאפ: לקוח מחכה לעובד' : 'ווצאפ: שאלה בלי תשובה', B.WHY[r.hand || 'q'] || '', 'bot', qid(wa), r.hand ? await handTo(db, hc) : null);
    const ok = sent.sent === true;
    await ref.set(Object.assign({ owe: FieldValue.delete() }, ok ? {} : { passed: FieldValue.arrayUnion(...ids) }), { merge: true });
    if (!ok) return { pass: true, why: 'send' }; // לא יצאה תשובה – הפנייה ממשיכה לטיוטה למנהל
    if (r.hand) return { pass: true, why: r.hand };
    await finIn({ st: 'replied' });
    return { bot: r.src || 'ok', card, sent: true };
  } finally { // רק ההודעות שטופלו יוצאות מהתור: מה שהגיע בינתיים נשאר לתור שלו
    await db.runTransaction(async (tx) => { const s = await tx.get(ref); if (!s.exists) return; const v = s.data(); tx.update(ref, Object.assign({ q: (v.q || []).filter((q) => !ids.includes(q.id) && Date.now() - (q.a || 0) < Q_MS) }, v.lk && v.lk.id === id ? { lk: FieldValue.delete() } : {})); }).catch(() => {});
  }
}
const manStaff = (v, now) => v.manBy === 'staff' && manOn(v, now);
async function saveQ(db, id, sv, names, now) {
  const q = B.strip(sv.q, names);
  if (q.length < 4) return null;
  const k = qid(id);
  await db.doc('sec_bq/' + k).set({ q, a: '', cat: sv.cat || '', t: now, st: 'new' });
  return { id: k, at: now };
}
// למי שנבחר בקטגוריה; לא נבחר (או כבר לא עובד) – למנהלים
async function owners(db, c) {
  if (c && c.uid) { const [a, s] = await Promise.all([db.doc('admins/' + c.uid).get(), db.doc('staff/' + c.uid).get()]); if (a.exists || (s.exists && s.get('active') === true)) return [{ uid: c.uid, name: String((s.exists && s.get('name')) || (a.exists && a.get('name')) || 'מנהל').slice(0, 100) }]; }
  const L = await db.collection('admins').limit(30).get();
  return L.docs.map((d) => ({ uid: d.id, name: String(d.get('name') || String(d.get('email') || '').split('@')[0] || 'מנהל').slice(0, 100) }));
}
// לקוח שמחכה לעובד: גם האחראי וגם המנהלים, כדי שלא יישאר בלי מענה
const handTo = async (db, c) => uniq((await owners(db, c)).concat(c && c.uid ? await owners(db, null) : []).map((y) => y.uid));
async function tell(db, c, title, body, k, id, to0) {
  try { const to = to0 || (await owners(db, c)).map((x) => x.uid); await require('./daily-rep')._core.pushTo(db, to, { k, id, title, body: (c ? c.name + ' · ' : '') + body }, {}, (T.scope() || {}).bizId); } catch (e) { logger.warn('wa-bot: push failed', { reason: reasonOf(e) }); }
}
// כרטיס + משימה + התראה. שם, טלפון ופרטים נשמרים רק בכרטיס (שנמחק בזמן), ולא במשימה או בהתראה
async function saveCard(db, env, card, x, now) {
  const c = env.C.find((y) => y.id === card.cat), to = await owners(db, c), ref = db.doc('sec_bcard/c' + qid(x.wamid || x.t + x.from).slice(1)), task = c.task && feat('tasks') && to.length ? 'wb-' + ref.id : '';
  const b = db.batch(), one = to.length === 1;
  b.set(ref, { cat: c.id, catN: c.name, wa: x.from, name: B.line(x.name, 60), f: card.f, uid: c.uid && to[0] && to[0].uid === c.uid ? c.uid : '', t: now, st: 'new', task });
  if (task) b.set(db.doc('tasks/' + task), { owner: '', by: 'המזכירה', role: 'a', txt: 'פנייה חדשה בווצאפ: ' + c.name + '. הפרטים: הגדרות הבוט בווצאפ ← פניות שנרשמו', cr: now, due: TKT.tkDue(now), st: 'open', open: '1', pr: '', img: '', sub: 0, doneBy: '', note: '', ok: 0, late: '', to: to.map((y) => y.uid), toN: to.map((y) => y.name), ow: one ? to[0].uid : '', owN: one ? to[0].name : '', clt: one ? now : 0, np: 0, wp: 0, mi: 0 });
  await b.commit();
  await tell(db, c, 'ווצאפ: פנייה חדשה', 'הפרטים נרשמו ומחכים לטיפול', 'botc', ref.id, to.map((y) => y.uid));
  return ref.id;
}
// עובד כתב ללקוח (מהאפליקציה או מהטלפון): הבוט שותק 12 שעות, והתשובה נשמרת לשאלה הפתוחה – כהצעה לאפיון הבא בלבד
// מסך השיחות: האם הבוט שותק עכשיו בשיחה הזו; "החזרה לעוזרת" משחררת גם אותו
async function paused(db, wa, now) { const [s, c] = await db.getAll(bs(db, wa), cfgRef(db)); return s.exists && B.inBot(B.cfgOf(c.data()), wa) && manOn(s.data(), now); }
const release = (db, wa) => db.runTransaction(async (tx) => { const r = bs(db, wa), s = await tx.get(r); if (s.exists && (s.get('man') || s.get('wait'))) tx.update(r, { man: false, wait: false, manBy: '', manAt: 0, ak: false }); });
async function staffSpoke(db, wa, text) {
  const cs = await cfgRef(db).get();
  if (!cs.exists || cs.get('on') !== true) return;
  const ref = bs(db, wa), now = Date.now(), s = await ref.get(), lq = s.exists ? s.get('lq') : null;
  await ref.set({ wa, upd: now, man: true, wait: false, manBy: 'staff', manAt: now }, { merge: true });
  const t = String(text || '').trim();
  if (!lq || !t || lq.at < now - 3 * 864e5) return;
  const q = db.doc('sec_bq/' + lq.id), c = await q.get();
  if (c.exists && !c.get('a')) await q.update({ a: B.strip(t, (await WA().staffNames(db)).concat(String(s.get('name') || '').split(/\s+/))) });
  await ref.set({ lq: FieldValue.delete() }, { merge: true });
}
// להזמנות (secretary-wa-ord.js): התשובות המאושרות לשאלה באמצע הזמנה, והנוסחים הכלליים
async function forOrders(db, wa, now) {
  const s = await cfgRef(db).get();
  if (!s.exists) return { on: false, faq: [], gen: {} };
  const cfg = B.cfgOf(s.data()), on = B.inBot(cfg, wa);
  return { on, gen: on ? cfg.gen : {}, faq: on ? B.qaList(cfg, B.liveCats(cfg, await cats(db), wa, now), '').slice(0, 60).map((q) => Object.assign({ id: q.id, q: [q.q].concat(q.alt.slice(0, 2)).join(' / ').slice(0, 300), a: q.a }, q.ag ? { ag: true } : {})) : [] };
}

// =====================================================================================
// שמירה ומחיקה – secretary-remind.js dailyBiz
// =====================================================================================
async function daily(db, now) {
  const L = await cats(db), out = { cards: 0, cats: 0, q: 0 }, lim = new Date(now); lim.setUTCMonth(lim.getUTCMonth() - KEEP_M);
  const del = async (q) => { let n = 0; for (;;) { const s = await q.limit(300).get(); if (s.empty) return n; const b = db.batch(); s.docs.forEach((d) => b.delete(d.ref)); await b.commit(); n += s.size; if (s.size < 300) return n; } };
  for (const c of L) {
    if (c.st !== 'off' && c.endAt && K.dayOf(now) > c.endAt) { c.offAt = now; await db.doc('sec_bcat/' + c.id).update({ st: 'off', offAt: now }); }
    if (!c.offAt || c.offAt > lim.getTime()) continue;
    out.cards += await del(db.collection('sec_bcard').where('cat', '==', c.id));
    if (c.del) { await db.doc('sec_bcat/' + c.id).delete(); out.cats++; }
  }
  const y = now - 365 * 864e5;
  out.q = await del(db.collection('sec_bq').where('t', '<', y));
  await del(db.collection('sec_bs').where('upd', '<', y));
  for (const d of (await db.collection('sec_bs').where('wait', '==', true).limit(500).get()).docs) if ((d.get('manAt') || 0) < now - 7 * 864e5) await d.ref.update({ wait: false });
  // פרטים שנמסרו בשיחה ועוד לא הפכו לכרטיס – לא נשארים בשיחות ישנות
  const st = await db.collection('sec_bs').where('upd', '<', now - 3 * 864e5).limit(500).get();
  for (const d of st.docs) if (d.get('s') && d.get('s').col) await d.ref.update({ 's.col': null });
  if (out.cards || out.cats) await slog(db, '', 'waBotClean', { note: 'cards=' + out.cards + ',cats=' + out.cats });
  return out;
}

// =====================================================================================
// secWaBot – המסך. מנהל בלבד; עובד – רק הפניות של הקטגוריה שהוא אחראי עליה.
// =====================================================================================
const catOut = (c, now) => Object.assign({}, c, { shut: B.catShut(c, now) });
const waitsOut = (D, now) => D.map((d) => d.data()).filter((d) => now - (d.manAt || 0) < 7 * 864e5).sort((p, r) => r.manAt - p.manAt).slice(0, 50).map((d) => ({ wa: d.wa, show: W.waShow(d.wa), name: d.name || '', at: d.manAt, why: B.WHY[d.why] || '', cat: d.wcat || '' }));
async function state(db, now) {
  const [cs, L, qs, bq, bc, bm, wc, wo, st, ad, fq] = await Promise.all([cfgRef(db).get(), cats(db), qRef(db).get(), db.collection('sec_bq').where('st', '==', 'new').limit(500).get(), db.collection('sec_bcard').where('st', '==', 'new').limit(500).get(), db.collection('sec_bs').where('wait', '==', true).limit(500).get(), db.doc('sec_cfg/wa').get(), db.doc('sec_cfg/wo').get(), db.collection('staff').where('active', '==', true).limit(300).get(), db.collection('admins').limit(50).get(), db.doc('sec_cfg/wofaq').get()]);
  const cfg = B.cfgOf(cs.data()), a = WA().waCfgOf(wc), oc = WO.cfgOf(wo.data(), (T.scope() || {}).bizId === T.BIZ0), nc = {};
  bc.docs.forEach((d) => { nc[d.get('cat')] = (nc[d.get('cat')] || 0) + 1; });
  const ids = new Set(ad.docs.map((d) => d.id));
  return { ok: true, cfg: Object.assign({}, cfg, { nums: cfg.nums.map(W.waShow) }), gen: Object.fromEntries(Object.entries(B.GEN).map(([k, v]) => [k, Object.assign({}, v, k === 'hello' && a.open.on && a.open.text ? { d: a.open.text } : {})])),
    cats: L.filter((c) => !c.del).map((c) => Object.assign(catOut(c, now), { nCards: nc[c.id] || 0 })), groups: (qs.exists && qs.get('G')) || [], at: (qs.exists && qs.get('at')) || 0, nNew: bq.size,
    waits: waitsOut(bm.docs, now),
    connected: !!a.pnid, stop: a.stop.on, ord: feat('orders') ? { on: oc.on === true, edb: oc.edb === true, faq: fq.exists && Array.isArray(fq.get('L')) ? fq.get('L').length : 0 } : null, tasks: feat('tasks'), ordNums: oc.nums.map(W.waShow),
    people: ad.docs.map((d) => ({ id: d.id, name: String(d.get('name') || String(d.get('email') || '').split('@')[0] || 'מנהל').slice(0, 60) + ' (מנהל)' })).concat(st.docs.filter((d) => !ids.has(d.id)).map((d) => ({ id: d.id, name: String(d.get('name') || 'עובד').slice(0, 60) }))) };
}
async function edCat(db, id, fn) { // טרנזקציה: שני מנהלים לא דורסים זה את זה
  if (typeof id !== 'string' || !ID_RE.test(id)) throw bad('bad-id', 'קטגוריה לא תקינה');
  const ref = db.doc('sec_bcat/' + id);
  return db.runTransaction(async (tx) => { const s = await tx.get(ref); if (!s.exists || s.get('del') === true) throw err('not-found', 'not-found', 'הקטגוריה לא נמצאה'); const c = B.catOf(id, s.data()), up = fn(c, s.data()); tx.update(ref, up); return Object.assign(c, up); });
}
const qaIn = (v, uid, now) => {
  const q = B.line(v.q, 200), a = B.txt(v.a, 1000), ag = v.ag === true;
  if (q.length < 3) throw bad('bad-q', 'צריך לכתוב שאלה');
  if (v.ok === true && !ag && a.length < 2) throw bad('bad-a', 'כדי לאשר צריך לכתוב תשובה, או לסמן "תמיד לעובד"');
  return { id: ID_RE.test(v.id || '') ? v.id : nid(), q, alt: (Array.isArray(v.alt) ? v.alt : []).map((x) => B.line(x, 200)).filter(Boolean).slice(0, 8), a, ag, ok: v.ok === true, src: 'mgr', at: now, by: uid };
};
const putQa = (L, x) => { const i = L.findIndex((y) => y.id === x.id); if (i < 0 && L.length >= B.QA_MAX) throw bad('qa-max', 'אפשר לשמור עד ' + B.QA_MAX + ' תשובות בקטגוריה'); return i < 0 ? L.concat([x]) : L.map((y, j) => (j === i ? x : y)); };
async function edQa(db, cat, fn) { // 'gen' – תשובות כלליות, שלא שייכות לקטגוריה
  if (cat !== 'gen') return edCat(db, cat, (c) => ({ qa: fn(c.qa) }));
  return db.runTransaction(async (tx) => { const s = await tx.get(cfgRef(db)), c = B.cfgOf(s.data()); tx.set(cfgRef(db), { qa: fn(c.qa) }, { merge: true }); });
}
async function model(db, o, name, sys, decl, text, big) {
  const r = await WA().withCost(db, o, () => (o.ai || AI.chat)(Object.assign({ system: sys, tools: decl, tier: 'fast', timeoutMs: big ? 90000 : 40000, turns: [{ role: 'u', text }] }, big ? { think: 2048, out: 12000 } : { think: 512, out: 2048 })));
  if (r.saving) throw pre('saving', 'הגעתם לתקרת העלות החודשית של המזכירה, ולכן היא לא זמינה כרגע.');
  const k = (r.calls || []).find((x) => x && x.name === name);
  if (!k) throw err('unavailable', 'empty', 'המזכירה לא הצליחה להכין תשובה. נסו שוב.');
  return k.args;
}
const factsOf = async (db) => (await WA().pubInfo(db)).facts;
const openQs = (qs, cat) => ((qs.exists && qs.get('G')) || []).filter((g) => g.cat === cat).map((g) => g.q);
async function interview(db, w, input, now, o) {
  const id = input.cat, ref = typeof id === 'string' && ID_RE.test(id) ? db.doc('sec_bcat/' + id) : null, s = ref ? await ref.get() : null;
  if (!s || !s.exists || s.get('del')) throw err('not-found', 'not-found', 'הקטגוריה לא נמצאה');
  const c = B.catOf(id, s.data()), act = String(input.act || 'open'), [cs, facts, qs] = await Promise.all([cfgRef(db).get(), factsOf(db), qRef(db).get()]), cfg = B.cfgOf(cs.data());
  let iv = B.ivOf(s.get('iv'));
  const save = () => ref.update({ iv }), res = (x) => Object.assign({ ok: true, iv, max: B.IV_MAX }, x || {});
  if (!iv.T.length) iv.re = c.qa.length > 0;
  if (act === 'start') iv = { T: [], done: false, left: 0, re: c.qa.length > 0 };
  else if (act === 'ans' || act === 'skip') {
    const i = Number.isInteger(input.i) ? input.i : -1, t = iv.T[i];
    if (!t) throw pre('stale', 'הראיון התעדכן בינתיים. פתחו אותו מחדש.');
    const a = B.txt(input.a, 1500);
    if (act === 'ans' && !a) throw bad('empty', 'כתבו תשובה, או לחצו "דילוג"');
    t.a = act === 'ans' ? a : ''; t.sk = act === 'skip'; await save();
  } else if (act === 'back') { while (iv.T.length && !iv.T[iv.T.length - 1].a && !iv.T[iv.T.length - 1].sk) iv.T.pop(); iv.done = false; const l = iv.T[iv.T.length - 1]; if (l) { l.sk = false; } await save(); return res({ edit: true }); } else if (act === 'build') {
    const T1 = iv.T.filter((x) => x.a);
    if (!T1.length && !c.bg) throw bad('empty', 'צריך לענות לפחות על שאלה אחת, או לכתוב רקע לקטגוריה');
    const a = await model(db, o, 'botSpec', B.SP_SYS, B.SP_DECL, B.ivTurn(cfg, c, iv, facts, openQs(qs, id)), true);
    const allow = [cfg.bg, c.bg].concat(facts, T1.map((x) => x.a)).join('\n');
    const nc = await edCat(db, id, (v) => { const sp = B.specOf(a, v, allow, now, nid); return Object.assign({ qa: v.qa.concat(sp.qa).slice(0, B.QA_MAX), iv: Object.assign({}, iv, { done: true }), ivAt: now }, !v.hint && sp.hint ? { hint: sp.hint } : {}, sp.sug ? { sug: B.sugOf({ hi: v.hi ? '' : sp.sug.hi, end: v.end ? '' : sp.sug.end, ask: v.ask.length ? [] : sp.sug.ask }) } : {}); });
    await slog(db, w.uid, 'waBotSpec', { tgt: id });
    return res({ built: nc.qa.filter((x) => !x.ok).length });
  } else if (act !== 'open') throw bad('bad-act', 'פעולה לא מוכרת');
  const last = iv.T[iv.T.length - 1];
  if (iv.done || (last && !last.a && !last.sk)) return res(); // יש שאלה פתוחה / הראיון הסתיים
  if (iv.T.length >= B.IV_MAX) { iv.done = true; await save(); return res(); }
  const a = await model(db, o, 'ivNext', B.IV_SYS, B.IV_DECL, B.ivTurn(cfg, c, iv, facts, openQs(qs, id))), q = B.line(a && a.q, 300);
  if ((a && a.done === true && (iv.T.length > 0 || iv.re)) || q.length < 4) { if (!iv.T.length && !(iv.re && a && a.done === true)) throw err('unavailable', 'empty', 'המזכירה לא הצליחה להתחיל. נסו שוב.'); iv.done = true; } else { iv.T.push({ q, opts: (Array.isArray(a.opts) ? a.opts : []).map((x) => B.line(x, 60)).filter(Boolean).slice(0, 5), a: '', sk: false }); iv.left = Math.max(0, Math.min(B.IV_MAX - iv.T.length, Number(a.left) || 0)); }
  await save();
  return res();
}
// אפיון חדש: שאלות שהבוט לא ידע + שאלות מהשיחות השמורות (בלי שיחות שהוסתרו ובלי עובדים) → קבוצות של שאלות דומות
const HIST_MAX = 4000, HIST_DAYS = 365, BATCH = 150;
async function history(db, now) {
  const qs = await qRef(db).get(), from = Math.max((qs.exists && qs.get('hT')) || 0, now - HIST_DAYS * 864e5);
  const [ms, wc, st] = await Promise.all([db.collection('wam').where('t', '>', from).orderBy('t', 'desc').limit(HIST_MAX).select('wa', 'd', 't', 'x', 'ty', 'src', 'del', 'wamid').get(), db.collection('wac').limit(5000).select('vis', 'name', 'cn', 'wa').get(), db.collection('staff').select('phone').limit(500).get()]);
  const C = new Map(wc.docs.map((d) => [d.id, d.data()])), staff = new Set(st.docs.map((d) => W.waNum(String(d.get('phone') || ''))).filter(Boolean)), mg = (await db.doc('sec_cfg/wa').get()).data() || {};
  for (const n of Object.values(mg.mgr || {})) if (typeof n === 'string' && W.waNum(n)) staff.add(W.waNum(n)); // "מספר המנהל"
  const L = ms.docs.map((d) => d.data()).filter((m) => m.wa && !m.del && ['text', 'audio'].includes(m.ty) && m.x && (C.get(m.wa) || {}).vis !== 'hide' && !staff.has(m.wa)).map((m) => ({ id: W.msgId(m.wamid), wa: m.wa, d: m.d, t: m.t, x: m.x, man: m.src !== 'api' })).sort((a, b) => a.t - b.t);
  const P = B.pairs(L).slice(-600), names = await WA().staffNames(db); let n = 0;
  for (let i = 0; i < P.length; i += 200) {
    const part = P.slice(i, i + 200), refs = part.map((p) => db.doc('sec_bq/' + qid(p.id))), ex = await db.getAll(...refs), b = db.batch();
    part.forEach((p, j) => {
      const v = C.get(p.wa) || {}, nm = names.concat(String(v.name || '').split(/\s+/), String(v.cn || '').split(/\s+/)), a = p.a ? B.strip(p.a, nm) : '';
      if (ex[j].exists) { if (a && !ex[j].get('a')) b.update(refs[j], { a }); return; }
      const q = B.strip(p.q, nm); if (q.length < 6) return;
      b.set(refs[j], { q, a, cat: '', t: p.t, st: 'new', h: true }); n++;
    });
    await b.commit();
  }
  await qRef(db).set({ hT: now - 2 * 864e5 }, { merge: true }); // יומיים אחורה: אולי עובד עוד יענה
  return n;
}
async function scan(db, w, now, o) {
  const h = await history(db, now).catch((e) => { logger.warn('wa-bot: history failed', { reason: reasonOf(e) }); return -1; });
  const [s, L, cs, qs, fq, names] = await Promise.all([db.collection('sec_bq').where('st', '==', 'new').limit(BATCH).get(), cats(db), cfgRef(db).get(), qRef(db).get(), db.doc('sec_cfg/wofaq').get(), WA().staffNames(db)]);
  const items = s.docs.map((d) => ({ ref: d.ref, q: d.get('q'), a: d.get('a') || '' }));
  if (items.length && ((qs.exists && qs.get('G')) || []).length >= B.GR_MAX) throw pre('full', 'יש כבר ' + B.GR_MAX + ' שאלות שמחכות לתשובה. טפלו קודם בחלק מהן, ואז חפשו שוב.');
  if (!items.length) { await qRef(db).set({ at: now }, { merge: true }); return { ok: true, n: 0, left: 0, hist: h }; }
  const C = L.filter((c) => !c.del && c.st !== 'off'), cfg = B.cfgOf(cs.data()), have = C.flatMap((c) => c.qa.filter((x) => x.ok).map((x) => x.q)).concat(cfg.qa.map((x) => x.q), ((fq.exists && fq.get('L')) || []).map((x) => x.q));
  const G0 = (qs.exists && qs.get('G')) || [], a = await model(db, o, 'botGroups', B.GR_SYS, B.GR_DECL, B.grTurn(C, have, G0, items), true), m = B.mergeGroups(a, C, G0, items, names, now, nid);
  await db.runTransaction(async (tx) => { // קבוצה שטופלה בינתיים במכשיר אחר לא חוזרת
    const cur = ((await tx.get(qRef(db))).data() || {}).G || [], live = new Set(cur.map((g) => g.id)), old = new Set(G0.map((g) => g.id));
    tx.set(qRef(db), { G: m.G.filter((g) => !old.has(g.id) || live.has(g.id)), at: now }, { merge: true });
  });
  for (let i = 0; i < items.length; i += 300) { const b = db.batch(); items.slice(i, i + 300).forEach((x, j) => b.update(x.ref, { st: m.used.has(i + j) ? 'grp' : m.full.has(i + j) ? 'new' : 'skip' })); await b.commit(); }
  await slog(db, w.uid, 'waBotScan', { note: 'q=' + items.length + ',g=' + m.G.length });
  return { ok: true, n: items.length, more: items.length === BATCH, hist: h };
}
const dropG = (db, id) => db.runTransaction(async (tx) => { const s = await tx.get(qRef(db)), G = (s.exists && s.get('G')) || [], g = G.find((x) => x.id === id); if (!g) throw err('not-found', 'not-found', 'השאלה כבר טופלה'); tx.update(qRef(db), { G: G.filter((x) => x.id !== id) }); return g; });

const CARD_ST = ['new', 'ok', 'no'];
async function cards(db, w, input) {
  const mgr = w.role === 'manager', op = input.op;
  if (op === 'cards') {
    const [s, bw] = await Promise.all([mgr ? db.collection('sec_bcard').orderBy('t', 'desc').limit(2000).get() : db.collection('sec_bcard').where('uid', '==', w.uid).limit(2000).get(), mgr ? { docs: [] } : db.collection('sec_bs').where('wuid', '==', w.uid).limit(500).get()]);
    const L = s.docs.map((d) => Object.assign({ id: d.id }, d.data())).filter((x) => !input.cat || x.cat === input.cat).sort((a, b) => b.t - a.t).slice(0, 200);
    return { ok: true, mgr, waits: waitsOut(bw.docs.filter((d) => d.get('wait') === true), Date.now()), cards: L.map((x) => ({ id: x.id, cat: x.cat, catN: x.catN, name: x.name || '', show: W.waShow(x.wa), wa: x.wa, f: x.f || [], t: x.t, st: x.st })) };
  }
  const ref = typeof input.id === 'string' && ID_RE.test(input.id) ? db.doc('sec_bcard/' + input.id) : null, s = ref ? await ref.get() : null;
  if (!s || !s.exists || (!mgr && s.get('uid') !== w.uid)) throw err('not-found', 'not-found', 'הפנייה לא נמצאה');
  if (op === 'cardDel') { if (!mgr) throw err('permission-denied', 'manager-only', 'מחיקה מותרת למנהל בלבד'); await ref.delete(); await slog(db, w.uid, 'waBotCardDel', { tgt: input.id }); } else { if (!CARD_ST.includes(input.st)) throw bad('bad-st', 'מצב לא תקין'); await ref.update({ st: input.st, stBy: w.uid, stAt: Date.now() }); }
  return { ok: true };
}
async function secWaBot(request, o0) {
  const o = o0 || {}, w = await requireStaff(request, { feature: 'secretary' }), input = inputObject(request), db = T.tdb(), now = o.now || Date.now(), op = String(input.op || '');
  o.now = now;
  if (['cards', 'cardSt', 'cardDel'].includes(op)) return cards(db, w, input);
  if (op === 'waitOk') { // "טיפלתי" / "החזרה לבוט". עובד – רק לקוח שמחכה בקטגוריה שלו
    const wa = W.waNum(input.wa), s = wa ? await bs(db, wa).get() : null;
    if (!s || !s.exists || (w.role !== 'manager' && s.get('wuid') !== w.uid)) throw bad('bad-wa', 'לא נמצא');
    await s.ref.update({ man: input.back !== true, wait: false, manBy: input.back === true ? '' : 'staff', manAt: now });
    await slog(db, w.uid, 'waBot_waitOk', {});
    return w.role === 'manager' ? Object.assign(await state(db, now), {}) : { ok: true };
  }
  if (w.role !== 'manager') throw err('permission-denied', 'manager-only', 'הגדרות הבוט פתוחות למנהל בלבד');
  const done = async (act, x) => { if (act) await slog(db, w.uid, 'waBot_' + act, { tgt: String(input.id || input.cat || '').slice(0, 60) }); return Object.assign(await state(db, now), x || {}); };
  if (op === 'get') return done('');
  if (op === 'cfgSet') {
    const v = input.cfg, up = {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('bad-cfg', 'הגדרות לא תקינות');
    for (const k of Object.keys(v)) if (!['on', 'who', 'nums', 'bg', 'gen'].includes(k)) throw bad('bad-cfg', 'שדה לא מוכר');
    if (v.on !== undefined) { if (typeof v.on !== 'boolean') throw bad('bad-cfg', 'ערך לא תקין'); up.on = v.on; }
    if (v.who !== undefined) { if (!['test', 'all'].includes(v.who)) throw bad('bad-cfg', 'ערך לא תקין'); up.who = v.who; }
    if (v.nums !== undefined) { if (!Array.isArray(v.nums) || v.nums.length > B.NUMS_MAX) throw bad('bad-nums', 'עד ' + B.NUMS_MAX + ' מספרים'); up.nums = [...new Set(v.nums.map((x) => { const n = W.waNum(x); if (!n) throw bad('bad-num', 'מספר טלפון לא תקין: ' + String(x).slice(0, 20)); return n; }))]; }
    if (v.bg !== undefined) up.bg = B.txt(v.bg, B.BG_MAX);
    if (v.gen !== undefined) { up.gen = {}; for (const k of Object.keys(B.GEN)) { const t = B.txt((v.gen || {})[k], 600); up.gen[k] = t === B.GEN[k].d ? '' : t; } }
    await cfgRef(db).set(Object.assign(up, { by: w.uid, at: now }), { merge: true });
    return done('cfg');
  }
  if (op === 'catSet') {
    const v = input.v && typeof input.v === 'object' ? input.v : {}, up = {};
    if (v.name !== undefined) { up.name = B.line(v.name, 60); if (up.name.length < 2) throw bad('bad-name', 'צריך לכתוב שם לקטגוריה'); }
    for (const [k, n] of [['hint', 500], ['bg', B.BG_MAX], ['hi', 600], ['end', 600], ['offT', 600]]) if (v[k] !== undefined) up[k] = B.txt(v[k], n);
    if (v.ask !== undefined) { if (!Array.isArray(v.ask) || v.ask.length > B.ASK_MAX) throw bad('bad-ask', 'עד ' + B.ASK_MAX + ' פרטים'); up.ask = v.ask.map((x) => B.line(x, 120)).filter(Boolean); }
    if (v.uid !== undefined) { up.uid = ''; if (v.uid) { if (!ID_RE.test(v.uid)) throw bad('bad-uid', 'עובד לא תקין'); const [a, s] = await Promise.all([db.doc('admins/' + v.uid).get(), db.doc('staff/' + v.uid).get()]); if (!a.exists && !(s.exists && s.get('active') === true)) throw bad('bad-uid', 'העובד לא נמצא או לא פעיל'); up.uid = v.uid; } }
    if (v.task !== undefined) up.task = v.task === true;
    if (v.endAt !== undefined) { if (v.endAt && !K.validDay(String(v.endAt))) throw bad('bad-day', 'תאריך לא תקין'); up.endAt = v.endAt || ''; }
    const L = await cats(db), same = up.name && L.find((c) => !c.del && c.id !== input.id && c.name === up.name);
    if (same) throw bad('dup-name', 'כבר יש קטגוריה בשם הזה');
    if (input.id) await edCat(db, input.id, () => Object.assign(up, { by: w.uid, upd: now })); else {
      if (!up.name) throw bad('bad-name', 'צריך לכתוב שם לקטגוריה');
      if (L.filter((c) => !c.del).length >= B.CATS_MAX) throw bad('cat-max', 'אפשר לפתוח עד ' + B.CATS_MAX + ' קטגוריות');
      input.id = 'b' + nid(); await db.doc('sec_bcat/' + input.id).set(Object.assign({ st: 'draft', qa: [], by: w.uid, at: now }, up));
    }
    return done('cat', { id: input.id });
  }
  if (op === 'catSt') {
    if (!['draft', 'test', 'on', 'off'].includes(input.st)) throw bad('bad-st', 'מצב לא תקין');
    await edCat(db, input.id, (c) => { if (['test', 'on'].includes(input.st)) { if (c.endAt && K.dayOf(now) > c.endAt) throw pre('ended', 'תאריך הסיום של הקטגוריה כבר עבר. עדכנו אותו קודם.'); if (!c.qa.some((x) => x.ok) && !c.hi && !c.bg) throw pre('empty', 'צריך לאשר לפחות תשובה אחת לפני שמפעילים'); } return { st: input.st, offAt: input.st === 'off' ? now : 0, by: w.uid, upd: now }; });
    return done('catSt');
  }
  if (op === 'sugSet') { // הצעות המזכירה לפתיחה, לסיום ולפרטים: אישור או דחייה
    await edCat(db, input.id, (c) => { const g = c.sug || {}; return Object.assign({ sug: null, by: w.uid, upd: now }, input.ok === true ? Object.assign({}, g.hi ? { hi: g.hi } : {}, g.end ? { end: g.end } : {}, g.ask && g.ask.length ? { ask: g.ask } : {}) : {}); });
    return done('sug');
  }
  if (op === 'catDel') { await edCat(db, input.id, (c) => ({ del: true, st: 'off', offAt: c.st === 'off' && c.offAt ? c.offAt : now, by: w.uid, upd: now })); return done('catDel'); }
  if (op === 'qaSet') { const x = qaIn(input.v && typeof input.v === 'object' ? input.v : {}, w.uid, now); await edQa(db, input.cat, (L) => putQa(L, x)); return done('qa'); }
  if (op === 'qaDel') { await edQa(db, input.cat, (L) => L.filter((x) => x.id !== input.id)); return done('qaDel'); }
  if (op === 'qaOkAll') { let n = 0; await edQa(db, input.cat, (L) => { n = 0; return L.map((x) => (!x.ok && (x.ag || x.a) ? (n++, Object.assign({}, x, { ok: true, by: w.uid, at: now })) : x)); }); return done('qaOkAll', { n }); }
  if (op === 'iv') return interview(db, w, input, now, o);
  if (op === 'scan') { const r = await scan(db, w, now, o); return done('', { scan: r }); }
  if (op === 'gOk') { // אישור קבוצה: השאלה, ושאלות דומות שסומנו
    const V = [input.v].concat(Array.isArray(input.sim) ? input.sim.slice(0, 6) : []).map((v) => qaIn(Object.assign({}, v, { id: '', ok: true }), w.uid, now));
    if (input.cat === 'new') { // קטגוריה שהמזכירה הציעה – נפתחת כטיוטה
      const g = (((await qRef(db).get()).data() || {}).G || []).find((y) => y.id === input.id), nm = g && B.line(g.nw, 60); if (!nm || nm.length < 2) throw err('not-found', 'not-found', 'השאלה כבר טופלה');
      const L = (await cats(db)).filter((c) => !c.del), ex = L.find((c) => c.name === nm); if (!ex && L.length >= B.CATS_MAX) throw bad('cat-max', 'אפשר לפתוח עד ' + B.CATS_MAX + ' קטגוריות');
      input.cat = ex ? ex.id : 'b' + nid(); if (!ex) await db.doc('sec_bcat/' + input.cat).set({ name: nm, st: 'draft', qa: [], by: w.uid, at: now });
    }
    if (input.cat === 'ord') { // תשובות קבועות של ההזמנות
      if (V.some((v) => v.ag)) throw bad('bad-ag', 'לתשובה "תמיד לעובד" בחרו קטגוריה או "כללי"');
      await db.runTransaction(async (tx) => { const r = db.doc('sec_cfg/wofaq'), s = await tx.get(r), L = s.exists && Array.isArray(s.get('L')) ? s.get('L') : []; if (L.length + V.length > 100) throw bad('faq-max', 'אפשר לשמור עד 100 תשובות קבועות'); tx.set(r, { L: L.concat(V.map((v) => ({ id: v.id, q: v.q, a: v.a, by: w.uid, at: now }))), at: now }); });
    } else await edQa(db, input.cat, (L) => V.reduce(putQa, L));
    await dropG(db, input.id).catch(() => {});
    return done('gOk');
  }
  if (op === 'gNo') { await dropG(db, input.id); return done('gNo'); }
  if (op === 'sim') { // ניסיון: אותה לוגיקה, בלי לשלוח ובלי לשמור
    const t = B.txt(input.text, 1000), cat = typeof input.cat === 'string' && ID_RE.test(input.cat) ? input.cat : '', st = input.s && typeof input.s === 'object' && JSON.stringify(input.s).length < 20000 ? input.s : {};
    if (!t && !input.btn) throw bad('empty', 'כתבו הודעה');
    if (st.col && !(Array.isArray(st.col.v) && Number.isInteger(st.col.i))) st.col = null;
    const env = await envOf(db, '', o, { cat }), c = env.C.find((x) => x.id === st.cat);
    if (st.col && (!c || st.col.v.length !== c.ask.length || !(st.col.i >= 0 && st.col.i < c.ask.length))) st.col = null;
    const r = await think(db, env, st, t, typeof input.btn === 'string' ? input.btn : '', o, {});
    if (r.saving) throw pre('saving', 'הגעתם לתקרת העלות החודשית של המזכירה, ולכן אי אפשר לנסות כרגע.');
    if (r.order) return { ok: true, s: st, text: '', src: 'order', cat: '' };
    const n = (r.cat && env.C.find((x) => x.id === r.cat)) || null;
    return { ok: true, s: r.s, text: (r.reply && r.reply.text) || '', btns: r.reply ? (r.reply.btn || (r.reply.list && r.reply.list.rows) || []).map((b) => ({ id: b.id, t: b.t })) : [], src: r.src, hand: r.hand ? B.WHY[r.hand] || r.hand : '', cat: n ? n.name : '', save: r.save ? r.save.q : '', card: r.card ? r.card.f : null };
  }
  throw bad('bad-op', 'פעולה לא מוכרת');
}
const wrap = (fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('wa-bot: failed', { name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
exports.secWaBot = onCall({ secrets: [AI.GEMINI_API_KEY], timeoutSeconds: 180, memory: '512MiB' }, wrap((r) => secWaBot(r)));
Object.defineProperty(exports, '_core', { enumerable: false, value: { gate, first, turn, staffSpoke, paused, release, forOrders, daily, secWaBot, history, scan } });
