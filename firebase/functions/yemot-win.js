'use strict';
// מעקב "זוכה השבוע" (27.12.2026, בקשת בעל העסק): מי זכה בכל שבוע, אם קיבלו הודעה, ואם כבר לקחו את הזיכוי.
//   lineWinners { op }:
//     me     – מה מותר למשתמש (לכפתור בבית העובד)       list  – הרשימה. מעדכן לבד "קיבלו הודעה" כשהמשימה "יש להתקשר לעדכן" נסגרה
//     mark   – { id, s:'told'|'paid', v }: סימון / ביטול. עובד מבטל רק סימון של עצמו
//     save   – מנהל: זוכה חדש / עדכון { fid | id, wk, pr, fam, name, phone, amt, inv, tid }     del – מנהל: הסרה מהמעקב
//     imp    – מנהל, פעם אחת: הזוכים מההודעות שכבר עלו לקו { L:[{ itm, wk, … }] }                  staff – מנהל: מי מהעובדים רואה ומסמן
// נתונים: yemot_winners/{id} (סגור בחוקים; רק השרת), sec: yemot_state/winners { staff:{uid:true}, imp }.
// שם פרטי, טלפון וסכום נשארים באפליקציה בלבד – לקו יוצא רק שם המשפחה (yemot-line.js).
const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { FieldValue } = require('firebase-admin/firestore');
const { onCall } = require('./lib/region');
const { inputObject, requireStaff } = require('./lib/roles');
const T = require('./lib/tenant');

const COL = 'yemot_winners', CFG = 'yemot_state/winners', TASK_TXT = 'זוכה השבוע', DAY = 864e5;
const bad = (r, m) => new HttpsError('invalid-argument', m, { reason: r });
const deny = (r, m) => new HttpsError('permission-denied', m, { reason: r });
const pre = (r, m) => new HttpsError('failed-precondition', m, { reason: r });
const ID = /^[A-Za-z0-9_-]{1,80}$/, UID = /^[A-Za-z0-9_-]{1,128}$/;
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
// eslint-disable-next-line no-control-regex
const cl = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const dig = (v) => String(v || '').replace(/\D/g, '').replace(/^972/, '0');
const famOf = (v) => cl(v, 60).replace(/^(משפחת|משפ['׳]?|מש['׳])\s*/, '').replace(/["'׳״]/g, '');
function sunday(v) { // תחילת השבוע (ראשון) – מפתח השבוע
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return '';
  const d = new Date(v + 'T12:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === v && d.getUTCDay() === 0 && v >= '2026-01-01' ? v : '';
}
const amtOf = (v) => { if (v === '' || v == null) return null; const n = Math.round(Number(String(v).replace(/[₪,\s]/g, '')) * 100) / 100; if (!Number.isFinite(n) || n < 0 || n > 100000) throw bad('bad-amt', 'הסכום לא תקין'); return n; };
// "מזל טוב לזוכי השבוע, פרשת ויחי – משפחת קמחי! …" → { pr, fam }
function parseLine(t) { const m = /לזוכי השבוע,?\s*(.{2,40}?)\s*[–—-]\s*משפחת\s+(.{1,40}?)\s*[!.,]/.exec(cl(t, 600)); return m ? { pr: m[1], fam: famOf(m[2]) } : null; }
// משימה שנפתחה מהדף שהוגרל: "זוכה השבוע, יש להתקשר לעדכן\nשם: …\nטלפון: …"
function parseTask(t) { const s = String(t || ''); if (!s.trim().startsWith(TASK_TXT)) return null; const g = (k) => cl((new RegExp('^' + k + ':[ \\t]*(.+)$', 'm').exec(s) || [])[1], 60); return { name: g('שם'), phone: g('טלפון') }; }
const sameFam = (name, fam) => !!fam && !!name && (' ' + famOf(name) + ' ').includes(' ' + famOf(fam) + ' ');
const nameOf = (d, email, uid) => cl(d.nm || d.name || String(email || '').split('@')[0] || uid, 60);

async function me(request) {
  const who = await requireStaff(request, { feature: 'yemot' }), db = T.tdb(), mgr = who.role === 'manager';
  const c = await db.doc(CFG).get(), cfg = c.exists ? c.data() || {} : {}, doc = mgr ? who.admin : who.staff;
  return { who, db, cfg, mgr, uid: who.uid, ok: mgr || obj(cfg.staff)[who.uid] === true, name: nameOf(doc.exists ? doc.data() : {}, (request.auth.token || {}).email, who.uid) };
}
const out = (d) => { const w = d.data(), o = { id: d.id }; for (const k of ['wk', 'pr', 'fam', 'name', 'phone', 'amt', 'inv', 'fid', 'itm', 'at', 'told', 'paid', 'task']) if (w[k] !== undefined && w[k] !== null) o[k] = w[k]; return o; };
async function tasksSince(db, t) { const s = await db.collection('tasks').where('cr', '>', t).orderBy('cr', 'desc').limit(1500).select('cr', 'txt').get(); return s.docs.map((d) => ({ id: d.id, cr: d.get('cr'), p: parseTask(d.get('txt')) })).filter((x) => x.p); }
const taskFor = (L, w) => L.filter((x) => (dig(w.phone).length > 6 && dig(x.p.phone) === dig(w.phone)) || sameFam(x.p.name, w.fam));

// "קיבלו הודעה" לפי המשימות: משימה שנסגרה = סומן. ביטול ידני (noAuto) – לא מסומן שוב לבד
async function sync(x, docs) {
  const W = docs.filter((d) => !d.get('told') && !d.get('paid') && Array.isArray(d.get('tid')) && d.get('tid').length);
  const ids = [...new Set(W.flatMap((d) => d.get('tid')))].slice(0, 300); if (!ids.length) return docs;
  const S = new Map((await x.db.getAll(...ids.map((i) => x.db.doc('tasks/' + i)))).filter((s) => s.exists).map((s) => [s.id, s.data()])), ch = new Map();
  for (const d of W) {
    const Tk = d.get('tid').map((i) => S.get(i)).filter(Boolean), done = Tk.find((t) => t.st === 'done');
    if (done && !d.get('noAuto')) {
      const told = { t: Number(done.sub) || Number(done.ok) || Date.now(), byN: cl(done.doneBy || done.owN, 60), task: true };
      await x.db.runTransaction(async (tx) => { const s = await tx.get(d.ref); if (s.exists && !s.get('told') && !s.get('noAuto')) tx.update(d.ref, { told }); }); ch.set(d.id, 1);
    } else if (!done && Tk.length) d._task = { n: cl(Tk[Tk.length - 1].owN, 60), wait: Number(Tk[Tk.length - 1].sub) > 0 };
  }
  if (!ch.size) return docs;
  return Promise.all(docs.map(async (d) => (ch.has(d.id) ? d.ref.get() : d)));
}
async function candidates(db) { // ההודעות שכבר בקו → זוכים להכנסה חד־פעמית
  const [it, tk] = await Promise.all([db.collection('yemot_items').where('slot', '==', 'winners').get(), tasksSince(db, Date.now() - 120 * DAY)]);
  return it.docs.filter((d) => ['live', 'removed', 'replaced', 'remove-failed'].includes(d.get('status'))).map((d) => {
    const p = parseLine(d.get('text')), at = Date.parse(d.get('createdAt')) || 0; if (!p || !at) return null;
    const t = taskFor(tk.filter((x) => Math.abs(x.cr - at) < 8 * DAY), p);
    return { itm: d.id, at, pr: p.pr, fam: p.fam, name: t.length ? t[0].p.name : '', phone: t.length ? t[0].p.phone : '', tid: t.map((x) => x.id).slice(0, 5) };
  }).filter(Boolean).sort((a, b) => a.at - b.at);
}
const dupOf = async (db, wk, fam, not) => (await db.collection(COL).where('wk', '==', wk).get()).docs.find((d) => d.id !== not && famOf(d.get('fam')) === famOf(fam));

async function lineWinners(request) {
  const input = inputObject(request), op = input.op;
  if (op === 'me') { try { const x = await me(request); return { ok: true, can: x.ok, mgr: x.mgr }; } catch (e) { if (e.details && ['feature-off', 'not-staff', 'no-biz'].includes(e.details.reason)) return { ok: true, can: false }; throw e; } }
  const x = await me(request), { db } = x, now = Date.now();
  if (!x.ok) throw deny('no-perm', 'אין לך גישה למעקב הזוכים. פנו למנהל.');
  if (op === 'list') {
    const s = await db.collection(COL).orderBy('wk', 'desc').limit(300).get(), docs = await sync(x, s.docs), task = new Map(s.docs.map((d) => [d.id, d._task]));
    const r = { ok: true, mgr: x.mgr, uid: x.uid, L: docs.map((d) => Object.assign(out(d), task.get(d.id) && !d.get('told') ? { task: task.get(d.id) } : {})) };
    if (x.mgr) {
      const st = await db.collection('staff').limit(400).get();
      r.staff = st.docs.filter((d) => d.get('active') === true).map((d) => ({ uid: d.id, name: nameOf(d.data(), d.get('email'), d.id), on: obj(x.cfg.staff)[d.id] === true })).sort((a, b) => a.name.localeCompare(b.name, 'he'));
      if (!x.cfg.imp) r.imp = (await candidates(db)).map(({ tid, ...c }) => c); // eslint-disable-line no-unused-vars
    }
    return r;
  }
  if (op === 'mark') {
    const k = ['told', 'paid'].includes(input.s) ? input.s : '', ref = typeof input.id === 'string' && ID.test(input.id) ? db.doc(COL + '/' + input.id) : null;
    if (!k || !ref || typeof input.v !== 'boolean') throw bad('bad-input', 'קלט לא תקין');
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref); if (!s.exists) throw pre('not-found', 'הזוכה כבר לא במעקב');
      const old = s.get(k);
      if (input.v) { // לחיצה כפולה / שני עובדים: הסימון הראשון נשאר
        if (old) { if (k === 'paid' && old.by !== x.uid) throw pre('paid', 'הזיכוי כבר סומן כנלקח' + (old.byN ? ' על ידי ' + old.byN : '') + '.'); return; }
        tx.update(ref, { [k]: { t: now, by: x.uid, byN: x.name } });
      } else if (old) {
        if (!x.mgr && old.by !== x.uid) throw deny('not-yours', 'רק מנהל יכול לבטל סימון של מישהו אחר');
        tx.update(ref, Object.assign({ [k]: FieldValue.delete() }, k === 'told' ? { noAuto: true } : {}));
      }
    });
    logger.info('winners: mark', { k, v: input.v });
    return { ok: true, w: out(await ref.get()) };
  }
  if (!x.mgr) throw deny('not-manager', 'רק מנהל יכול לשנות את רשימת הזוכים');
  if (op === 'staff') {
    if (typeof input.uid !== 'string' || !UID.test(input.uid)) throw bad('bad-input', 'קלט לא תקין');
    if (input.v === true) { const s = await db.doc('staff/' + input.uid).get(); if (!s.exists || s.get('active') !== true) throw pre('not-found', 'העובד לא נמצא או לא פעיל'); }
    await db.doc(CFG).set({ staff: { [input.uid]: input.v === true ? true : FieldValue.delete() } }, { merge: true });
    return { ok: true };
  }
  if (op === 'del') { if (typeof input.id !== 'string' || !ID.test(input.id)) throw bad('bad-input', 'קלט לא תקין'); await db.doc(COL + '/' + input.id).delete(); return { ok: true }; }
  const fields = (v) => { // רק שדות שנשלחו
    const o = {}; if (v.pr !== undefined) o.pr = cl(v.pr, 60); if (v.name !== undefined) o.name = cl(v.name, 60); if (v.phone !== undefined) o.phone = cl(v.phone, 30); if (v.inv !== undefined) o.inv = cl(v.inv, 40); if (v.amt !== undefined) o.amt = amtOf(v.amt);
    if (v.fam !== undefined) { o.fam = famOf(v.fam); if (!o.fam) throw bad('bad-fam', 'חסר שם משפחה'); } return o;
  };
  if (op === 'save') {
    const edit = input.id !== undefined, key = edit ? input.id : input.fid;
    if (typeof key !== 'string' || !ID.test(key)) throw bad('bad-input', 'קלט לא תקין');
    const o = fields(input), tid = typeof input.tid === 'string' && ID.test(input.tid) ? [input.tid] : [];
    let id = edit ? key : 'f_' + key.slice(0, 70);
    if (!edit) {
      o.wk = sunday(input.wk); o.fid = key; if (!o.wk || !o.fam) throw bad('bad-input', 'חסרים שבוע או שם משפחה');
      const dup = await dupOf(db, o.wk, o.fam, id); if (dup && !(await db.doc(COL + '/' + id).get()).exists) id = dup.id; // אותה משפחה באותו שבוע (מההודעה שבקו) – רשומה אחת
      if (!tid.length) tid.push(...taskFor(await tasksSince(db, now - 14 * DAY), o).map((t) => t.id).slice(0, 5));
    }
    const ref = db.doc(COL + '/' + id);
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref); if (edit && !s.exists) throw pre('not-found', 'הזוכה כבר לא במעקב');
      const T0 = [...new Set((s.exists && Array.isArray(s.get('tid')) ? s.get('tid') : []).concat(tid))].slice(-10);
      if (s.exists && !edit) for (const k of ['name', 'phone', 'inv', 'amt']) if (o[k] === '' || o[k] === null || (k === 'amt' && s.get('amt') != null)) delete o[k]; // שמירה חוזרת מהדף לא מוחקת ולא דורסת סכום שתוקן
      tx.set(ref, Object.assign(o, { tid: T0 }, s.exists ? {} : { at: now, by: x.uid }), { merge: true });
    });
    return { ok: true, w: out(await ref.get()) };
  }
  if (op === 'imp') {
    if (!Array.isArray(input.L) || input.L.length > 200) throw bad('bad-input', 'קלט לא תקין');
    const C = new Map((await candidates(db)).map((c) => [c.itm, c])); let n = 0;
    for (const v of input.L) {
      const c = C.get(v && v.itm), wk = sunday(v && v.wk); if (!c || !wk) continue;
      const id = 'i_' + c.itm, dup = await dupOf(db, wk, c.fam, id); if (dup) continue;
      const e = fields({ name: c.name || v.name || '', phone: c.phone || v.phone || '', amt: v.amt, inv: v.inv });
      await db.doc(COL + '/' + id).set(Object.assign({ wk, pr: c.pr, fam: c.fam, itm: c.itm, at: c.at, by: x.uid, tid: c.tid }, e), { merge: true }); n++;
    }
    await db.doc(CFG).set({ imp: now }, { merge: true });
    return { ok: true, n };
  }
  throw bad('bad-op', 'פעולה לא מוכרת');
}
const wrap = T.scoped(async (r) => { try { return await lineWinners(r); } catch (e) { if (e instanceof HttpsError) throw e; logger.error('winners: failed', { name: e && e.name }); throw new HttpsError('internal', 'הפעולה נכשלה. נסו שוב.', { reason: 'internal' }); } });
exports.lineWinners = onCall(wrap);
Object.defineProperty(exports, '_core', { enumerable: false, value: { call: wrap, parseLine, parseTask, sameFam } });
