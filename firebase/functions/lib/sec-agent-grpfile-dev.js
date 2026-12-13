'use strict';
// 10.12.2026 – גיטי: כשכל המקורות חסמו את השרת (sendWebFile החזיר retry:false עם open – lib/sec-agent-grpfile-alt.js), ההורדה עוברת לטלפון של המבקש
//   (שלב 3), או – במכשיר שלא יודע להוריד – כפתור "פתח והורד" (שלב 4).
// החלטות בעל העסק: הורדה דרך הטלפון לכל מי שמבקש מגיטי (גם עובדים), באותן הרשאות יעד של sendWebFile (allowed – נבדקות שוב כאן, בקריאה טרייה);
//   תקרה 7MB; אתר לא רשמי – רק אחרי שאלה ו"כן" (אותה הצעה ב-sec_stq/f{uid} ואותו confirmPending), גם כשהטלפון הוריד.
// כרטיסים בתשובת secChat (ctx.cards):
//   { k:'dl', id, url, auto:true } – רק כשהמכשיר הצהיר שהוא יודע להוריד (secChat d.dl = 1 → ctx.dl) ויש יעד מדויק אחד שכבר עבר allowed.
//   { k:'open', url } – בכל מקרה אחר (מכשיר ישן, יעד לא מדויק, כשל ביצירת המשימה): הכתובת המקורית, לפתיחה בדפדפן.
// המשימה: sec_stq/d{id} { uid, url, gid, name, dm, staff, ud, t, until } – אוסף שרת בלבד (אין לו כלל בחוקים → סגור ללקוח),
//   מפתח חדש (d + 24 ספרות הקס) שלא מתנגש עם c{uid}, a{id}, f{uid}, o{uid}, w…, m…. 10 דקות, חד-פעמית. שום רשומה קיימת לא משתנה.
// secDevFile (secretary.js) → devFile: המכשיר שולח רק בתים (base64) ושם מ-Content-Disposition. מה שנקבע בשרת: המשתמש = ticket.uid, צריכה בטרנזקציה
//   (נמחקת לפני כל דבר אחר), תוקף, ≤ 7MB אחרי פענוח, FS.sniff, allowed() טרי (בתוך deliver), הכתובת בהודעה – מהמשימה (לא מהמכשיר), יומן via:'phone'.
//   הכתובת הסופית שהמכשיר מדווח (fu, אחרי הפניות) – חובה (סבב בדיקה 1): חסרה / לא תקינה / ארוכה מ-2000 / IP / פורט וכו' → לא נשלח ('unknown-site', "פתח והורד");
//   אותו אתר כמו המשימה או אתר רשמי → נשלח; אתר אחר לא רשמי → שאלה (כמו בשלב 1), ולא נשלח. הכתובת בהודעה – תמיד מהמשימה.
const crypto = require('node:crypto');
const G = require('./sec-web-guard');
const FS = require('./sec-file-sniff');
const ALT = require('./sec-agent-grpfile-alt');

const DEV_MAX = 7 * 1024 * 1024, DL_MS = 10 * 60e3;
const B64_MAX = Math.ceil(DEV_MAX / 3) * 4 + 64;
const ID_RE = /^[0-9a-f]{24}$/;
const SAY_DL = 'האתר חוסם הורדה מהשרת – אני מורידה דרך הטלפון שלך…';
const OPEN_NOTE = ' מתחת לתשובה מוצג למשתמש כפתור "פתח והורד" עם הכתובת המקורית: הסבירי בקצרה שאפשר להוריד בדפדפן, ואז לשתף את הקובץ לאפליקציה ולבחור קבוצה.';
const devRef = (db, id) => db.doc('sec_stq/d' + id);
const GF = () => require('./sec-agent-grpfile'); // מחזורי – נטען בזמן ריצה

// יצירת המשימה. o: { uid, url, tg: { gid, name, dm }, staff, userText (או ud – מהצעה שמורה), now }
async function ticket(db, o) {
  const id = crypto.randomBytes(12).toString('hex');
  await devRef(db, id).create({ uid: o.uid, url: o.url, gid: o.tg.gid, name: String(o.tg.name || '').slice(0, 100), dm: o.tg.dm === true, staff: !!o.staff,
    ud: (Array.isArray(o.ud) ? o.ud.filter((x) => typeof x === 'string').map((x) => x.slice(0, 253)) : [...ALT.userDomains(o.userText)]).slice(0, 10), t: o.now, until: o.now + DL_MS });
  return id;
}

// 10.12.2026 (יעד לא מדויק + כל המקורות חסמו): שאלה "להוריד דרך הטלפון ולשלוח ל…?" – הצעה מסוג dl באותו מקום ובאותו סגנון (sec_stq/f{uid}, 10 דקות),
//   { uid, k:'dl', url (הכתובת המקורית), c: [{ gid, name, dm }], ud, t, until }. "כן" → confirmPending: allowed טרי, משימה d{id} וכרטיס dl (רק כשהבקשה של ה"כן" עם dl:1), אחרת כרטיס open.
const ASK_DL = 'האתר חוסם הורדה מהשרת.';
function askDl(C) {
  if (C.length === 1) return ASK_DL + ' להוריד דרך הטלפון ולשלוח ' + GF().toWhere(C[0]) + '? (כן / לא)';
  return ASK_DL + ' להוריד דרך הטלפון ולשלוח – לאן?\n' + C.map((x, i) => (i + 1) + '. ' + (x.dm ? 'שיחה פרטית עם ' : 'קבוצה ') + '"' + x.name + '"').join('\n') + '\nכתבו את המספר, או "לא" לביטול.';
}

// אחרי כשל סופי של sendWebFile (retry:false עם open) – כרטיס אחד לתור. o: { db, uid, staff, tg (יעד מדויק שעבר allowed, או null), C (מועמדים שעברו allowed, כשאין יעד מדויק), now }
async function card(out, ctx, o) {
  if (!out || out.retry !== false || !out.open || !Array.isArray(ctx.cards)) return out;
  const st = ctx._web || {};
  if (st.devCard) return out;
  const c = G.urlCheck(String(out.open.url || ''));
  if (!c.ok) return out;
  st.devCard = true;
  // יעד לא מדויק במכשיר שיודע להוריד – שאלה (בלי כרטיס); במכשיר ישן – "פתח והורד" כמו קודם
  if (ctx.dl === true && !o.tg && Array.isArray(o.C) && o.C.length && o.uid) {
    try {
      const doc = { uid: o.uid, k: 'dl', url: c.url, c: o.C.slice(0, 5).map((x) => ({ gid: x.gid, name: x.name, dm: x.dm === true })),
        ud: [...ALT.userDomains(ctx.userText)].slice(0, 10), t: o.now, until: o.now + GF().PROP_MS };
      if (ctx.gfDefer === true) st.prop = doc; else await GF().propRef(o.db, o.uid).set(doc); // כמו הצעה רגילה – ב-secChat נשמרת רק עם התשובה
      st.asked = askDl(doc.c);
      return { asked: true, say: st.asked, tried: out.tried, rule: 'הקובץ עוד לא נשלח. עני למשתמש בדיוק בנוסח say, בלי להוסיף ובלי קישורים. אם המשתמש יאשר בהודעה הבאה – הטלפון יוריד את הקובץ והשרת יבדוק וישלח.' };
    } catch (e) { /* בלי הצעה – כפתור "פתח והורד" */ }
  }
  if (ctx.dl === true && o.tg && o.tg.gid) {
    try {
      const id = await ticket(o.db, { uid: o.uid, url: c.url, tg: o.tg, staff: o.staff, userText: ctx.userText, now: o.now });
      ctx.cards.push({ k: 'dl', id, url: c.url, auto: true });
      return Object.assign(out, { pending: 'phone', say: SAY_DL, note: 'הקובץ עוד לא נשלח: הטלפון של המשתמש מוריד אותו עכשיו, והשרת יבדוק וישלח. עני למשתמש בדיוק בנוסח say, בלי להוסיף.' });
    } catch (e) { /* בלי משימה – כפתור "פתח והורד" */ }
  }
  ctx.cards.push({ k: 'open', url: c.url });
  out.note = String(out.note || '') + OPEN_NOTE;
  return out;
}

// 13.12.2026: גיטי עצרה לפני כשל סופי (retry עדיין true), אחרי שאתר רשמי חסם את השרת, וכתבה טקסט משלה – בסוף התור השרת מפעיל
// את אותו כרטיס שהיה בכשל סופי: שאלה (יעד לא מדויק), משימת dl (יעד מדויק, מכשיר שיודע להוריד) או "פתח והורד". בלי תלות במודל.
// מחזירה null (אין מה לעשות) / { asked, say } / { say } (dl) / { open: true }
async function endTurn(ctx, now) {
  const st = ctx && ctx._web;
  if (!st || !st.fileOpen || !st.devO || st.devCard || st.fileSent || st.asked || st.fileBusy) return null;
  const out = await card({ retry: false, open: { url: st.fileOpen }, tried: (st.fileTried || []).slice() }, ctx, Object.assign({}, st.devO, { now }));
  if (out && out.asked) return { asked: true, say: out.say };
  if (out && out.pending === 'phone') return { say: out.say };
  return st.devCard ? { open: true } : null;
}

// ---------- secDevFile ----------
// o: { uid, staff, id, b64, cd, fu, now, who: { prefix, byN } }. מחזירה { ok, code, text, sent?, asked? } – text מוצג בצ'אט
const fail = (code, text) => ({ ok: false, code, text });
async function devFile(db, o) {
  const id = String(o.id || '');
  if (!ID_RE.test(id)) return fail('bad-id', 'הבקשה להורדה לא תקינה. אפשר לבקש שוב מגיטי.');
  const ref = devRef(db, id);
  // צריכה חד-פעמית – לפני כל בדיקה אחרת. של משתמש אחר – לא נמחקת ולא נחשפת
  const p = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return null;
    const d = s.data() || {};
    if (d.uid !== o.uid) return { other: true };
    tx.delete(ref);
    return d;
  });
  if (!p || p.other) return fail('gone', 'הבקשה להורדה כבר טופלה או פגה. אפשר לבקש שוב מגיטי.');
  if (!(Number(p.until) > o.now)) return fail('expired', 'עברו יותר מ-10 דקות, ולכן הקובץ לא נשלח. אפשר לבקש שוב מגיטי.');
  if (!!p.staff !== !!o.staff) return fail('not-allowed', 'אין הרשאה לשלוח לקבוצה הזו. לא נשלח.');
  // הבתים: ≤ 7MB אחרי פענוח
  const raw = typeof o.b64 === 'string' ? o.b64.replace(/^data:[^,]*,/, '').replace(/\s+/g, '') : '';
  if (raw.length > B64_MAX) return fail('too-big', 'הקובץ גדול מ-7MB, ולכן לא נשלח.');
  if (!raw || !/^[A-Za-z0-9+/]*={0,2}$/.test(raw)) return fail('empty', 'הקובץ ריק או פגום. לא נשלח.');
  const buf = Buffer.from(raw, 'base64');
  if (!buf.length) return fail('empty', 'הקובץ ריק או פגום. לא נשלח.');
  if (buf.length > DEV_MAX) return fail('too-big', 'הקובץ גדול מ-7MB, ולכן לא נשלח.');
  const sn = FS.sniff(buf);
  if (!sn.ok) return fail('bad-file', (GF().WHY_F[sn.why] || 'סוג הקובץ לא נתמך.') + ' לא נשלח.');
  // הכתובת – מהמשימה
  const c = G.urlCheck(String(p.url || ''));
  if (!c.ok) return fail('blocked-url', 'כתובת לא מותרת. לא נשלח.');
  const tg = { gid: String(p.gid || ''), name: String(p.name || 'קבוצה'), dm: p.dm === true };
  const cd = typeof o.cd === 'string' ? o.cd.slice(0, 500) : '';
  // הפניה לאתר אחר (לפי מה שהמכשיר מדווח) שאינו רשמי – לא שולחים; אותה הצעה ושאלה כמו בשלב 1 (sec_stq/f{uid}, "כן" → confirmPending)
  // סבב בדיקה 1: בלי כתובת סופית תקינה אין דרך לדעת מאיפה הבתים הגיעו (אולי הפניה לרשת הביתית או לאתר לא רשמי) – לא שולחים
  const fu = typeof o.fu === 'string' && o.fu.length <= 2000 ? G.urlCheck(o.fu) : { ok: false };
  if (!fu.ok) return fail('unknown-site', 'לא ידוע מאיזה אתר הקובץ הגיע (אולי הפניה לכתובת לא מותרת), ולכן הוא לא נשלח.');
  if (fu.host !== c.host && !ALT.official(fu.host, (Array.isArray(p.ud) ? p.ud : []).join(' '))) {
    const fn = FS.fileName(cd, fu.url, sn.ext);
    await GF().propRef(db, o.uid).set({ uid: o.uid, url: fu.url, sha: crypto.createHash('sha256').update(buf).digest('hex'), fs: buf.length, fn,
      c: [{ gid: tg.gid, name: tg.name, dm: tg.dm }], t: o.now, until: o.now + GF().PROP_MS });
    return { ok: true, asked: true, code: 'ask', text: ALT.askAlt({ fileOpen: c.url }, fu.host, GF().askText(fn, [tg])) };
  }
  const f = { buf, sn, fn: FS.fileName(cd, c.url, sn.ext), url: c.url, host: c.host, via: 'phone' };
  const r = await GF().deliver(db, tg, f, o.uid, !!o.staff, o.who || {});
  if (!r.ok) return fail(String(r.error || 'error').slice(0, 30), 'לא שלחתי ' + GF().toWhere(tg) + ': ' + GF().userNote(r));
  return { ok: true, sent: true, code: 'ok', text: 'נשלח ' + GF().toWhere(tg) + ' (הורד דרך הטלפון): ' + GF().fnShow(f.fn) + (r.url ? '\nמקור: ' + r.url : '') };
}

// "כן" להצעה מסוג dl (confirmPending, אחרי allowed טרי). o: { uid, staff, dl, now }; p – ההצעה; tg – היעד שנבחר; c – urlCheck של הכתובת
async function confirmDl(db, p, tg, c, o) {
  if (o.dl === true) {
    try {
      const id = await ticket(db, { uid: o.uid, url: c.url, tg, staff: !!o.staff, ud: Array.isArray(p.ud) ? p.ud : [], now: o.now });
      return { text: 'מורידה דרך הטלפון שלך ושולחת ' + GF().toWhere(tg) + '…', log: ['grpFileCf', 'dl', tg.gid], cards: [{ k: 'dl', id, url: c.url, auto: true }] };
    } catch (e) { /* בלי משימה – כפתור "פתח והורד" */ }
  }
  return { text: 'אי אפשר להוריד דרך הטלפון מהמכשיר הזה. אפשר לפתוח את הקובץ בדפדפן (כפתור "פתח והורד"), להוריד, ואז לשתף אותו לאפליקציה ולבחור ' + GF().toWhere(tg) + '.',
    log: ['grpFileCf', 'open', tg.gid], cards: [{ k: 'open', url: c.url }] };
}

module.exports = { DEV_MAX, DL_MS, SAY_DL, ID_RE, devRef, ticket, card, endTurn, devFile, askDl, confirmDl };
