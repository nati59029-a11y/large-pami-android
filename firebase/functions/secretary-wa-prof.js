'use strict';
// "פרופיל העסק בווצאפ" (27.12.2026): מה שהלקוחות רואים כשהם לוחצים על שם העסק בווצאפ – לוגו, "אודות", תיאור, כתובת, מייל, אתרים, קטגוריה ושאלות מהירות.
// secWaProf (מנהל העסק עם הסכמה, או מנהל־על לעסק שבחר – אותו שער כמו secWaEs):
//   { op:'get' }                    → { ok, connected, canPhoto, prof, name, auto, verts, lim, nameUrl }
//   { op:'save', f:{ רק מה ששונה } } → { ok, f }        about, address, description, email, websites[], vertical
//   { op:'photo', b64 }             → { ok }           JPEG / PNG עד 5MB
//   { op:'auto', prompts:[] }       → { ok, prompts }  עד 4, עד 80 תווים, בלי אימוג'י
// שם התצוגה: תצוגה בלבד (שם, מצב אישור וקישור ל-WhatsApp Manager). בקשת שם חדש דרך ה-API לא אומתה מול התיעוד של Meta, ולכן לא נבנתה.
// המספר: sec_cfg/wa.pnid בלבד (waba יכול להיות חסר בחיבור ידני). האסימון: WT.tokHere – לא נרשם ולא מוחזר. הלוגיקה: lib/wa-prof.js

const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region');
const { inputObject, requireStaff } = require('./lib/roles');
const T = require('./lib/tenant');
const WE = require('./lib/wa-es');
const WT = require('./lib/wa-tok');
const P = require('./lib/wa-prof');
const C = require('./secretary')._core;
const WA = require('./secretary-wa')._core;
const { gate, logData, bad, deny, pre, wrap, hourKey } = C;

const sv = (s) => { try { return s.value() || ''; } catch (e) { return ''; } };
const HOUR = 30; // שמירות לשעה לכל משתמש
const ACT = { save: 'waProf', photo: 'waProfPic', auto: 'waProfAuto' };

async function authz(request) {
  const w0 = await requireStaff(request, { feature: 'secretary' });
  if (w0.superadmin) {
    if (w0.biz.status !== 'active') throw deny('biz-suspended', 'החשבון מושהה – פנה לספק');
    return { who: w0, db: T.tdb(), sa: true };
  }
  const g = await gate(request, { consent: true });
  return { who: g.who, db: g.db, sa: false };
}
async function rate(db, uid, now) {
  const ref = db.doc('sec_cfg/waprof_use'), h = hourKey(now);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const c = s.exists && s.get('c') && typeof s.get('c') === 'object' && s.get('c')[uid] ? s.get('c')[uid] : {};
    const n = c.h === h ? c.n || 0 : 0;
    if (n >= HOUR) throw new HttpsError('resource-exhausted', 'יותר מדי שמירות. נסו שוב בעוד שעה.', { reason: 'rate-limit' });
    tx.set(ref, { c: { [uid]: { h, n: n + 1 } } }, { merge: true });
  });
}
// אחרי השער. a = { who:{uid,bizId}, db, sa }
async function run(input, a) {
  const op = ['get', 'save', 'photo', 'auto'].includes(input.op) ? input.op : null;
  if (!op) throw bad('bad-op', 'פעולה לא מוכרת');
  const { who, db, sa } = a, now = Date.now();
  const pnid = WA.waCfgOf(await db.doc('sec_cfg/wa').get()).pnid;
  if (!pnid) { if (op === 'get') return { ok: true, connected: false }; throw pre('not-connected', 'אין מספר ווצאפ מחובר'); }
  // קלט לא תקין נעצר לפני הספירה ולפני כל פנייה ל-Meta
  if (op === 'save') P.profBody(input.f); else if (op === 'photo') P.photoOf(input.b64); else if (op === 'auto') P.promptsOf(input.prompts);
  const c = { pnid, appId: WE.cfgOf().appId, token: await WT.tokHere(db, sv(WA.WA_ACCESS_TOKEN), who.bizId) };
  if (!c.token) throw pre('no-token', 'אין חיבור פעיל לווצאפ של העסק. אפשר לחבר מחדש.');
  if (op === 'get') return Object.assign({ ok: true, connected: true, canPhoto: !!c.appId, verts: P.VERT, lim: P.LIM, nameUrl: P.NAME_URL }, await P.read(c));
  await rate(db, who.uid, now);
  const log = (note) => db.collection('sec_log').doc().set(Object.assign(logData(who.uid, sa ? 'sa' : 'mgr', ACT[op], { note }), { ch: 'wa' })); // שמות השדות בלבד
  if (op === 'save') { const f = await P.save(c, input.f); await log(Object.keys(f).join(',')); return { ok: true, f }; }
  if (op === 'photo') { await P.photo(c, input.b64); await log('logo'); return { ok: true }; }
  const prompts = await P.auto(c, input.prompts); await log('prompts=' + prompts.length); return { ok: true, prompts };
}
async function secWaProf(request) { const input = inputObject(request); return run(input, await authz(request)); }

exports.secWaProf = onCall({ secrets: [WA.WA_ACCESS_TOKEN, WT.WA_TOK_KEY], timeoutSeconds: 120 }, wrap('secWaProf', secWaProf));
Object.defineProperty(exports, '_core', { enumerable: false, value: { run, authz, HOUR, call: { secWaProf: wrap('secWaProf', secWaProf) } } });
