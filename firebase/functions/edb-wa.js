'use strict';
// דף אכיל בווצאפ (27.12.2026, בקשת בעל העסק): אותה זרימה כמו דף אכיל מהמייל (edb-mail.js) – שאלה איך להדפיס, טיוטה, אישור הלקוח, והדפסה לבד בחנות
//   (אין דפים – התחנה שומרת "ממתין לאיסוף"). כאן רק הערוץ: איסוף התמונות וההוראות בשיחה, והתאמה של ווצאפ ל"תיבת מייל" (box 'wa').
//   sec_wo/{מספר}.eb { st:'col', at, files:[{ id, mime, fn }], txt, asked, no }  – איסוף לפני השליחה לעיבוד. im:[{ id, mime, fn, t }] – קבצים אחרונים בלי הקשר (30 דקות)
//   edbwa/{w+40 hex} – "מייל" לעיבוד (שרת בלבד, נמחק אחרי 14 יום): השדות ש-edb-mail.js קורא מ-sec_in, ובנוסף files, wa, pnid
//   edbm – box 'wa', from <מספר>@wa.invalid (כתובת פנימית; לא נשלח אליה מייל), wa, pn, wsn { mid, at } – הטיוטה האחרונה שיצאה בפועל
// אישור: כפתור עם מספר הטיוטה, או "מאשר" שנכתב אחרי שהטיוטה האחרונה יצאה. שום דבר לא מודפס בלי אישור.
const crypto = require('node:crypto');
const logger = require('firebase-functions/logger');
const { FieldValue } = require('firebase-admin/firestore');
const W = require('./lib/sec-wa');
const WT = require('./lib/wa-tok');
const { OK_RE } = require('./lib/wa-ord');
const EM = require('./lib/edb-mail');
const M = () => require('./edb-mail')._core;
const WA = () => require('./secretary-wa')._core;
const sv = (p) => { try { return String(p.value() || '').trim(); } catch (e) { return ''; } };

const DOM = '@wa.invalid', DAY = 864e5, IM_MS = 30 * 60000, FILES_MAX = 20, MEDIA_MAX = 36 * 1024 * 1024;
const isWa = (a) => typeof a === 'string' && a.endsWith(DOM);
const addr = (wa) => wa + DOM;
const FILE_RE = /^(image\/(jpeg|png|webp)|application\/pdf)/;
const fileOf = (x) => (x && x.type === 'other' && x.media && x.media.id && FILE_RE.test(String(x.media.mime || '')) ? { id: x.media.id, mime: String(x.media.mime).split(';')[0], fn: x.media.fn || '' } : null);
const AG = 'eb:ag', T_AG = '👤 למעבר לנציג אנושי';
const HOW = 'איך להדפיס? אפשר לכתוב צורה, מידה וכמות. למשל: "2 עיגולים 18 ס"מ".\nאפשר גם לשלוח עוד תמונות לפני שכותבים.';
const bareOf = (t) => String(t || '').replace(/(?:^|(?<=[^א-ת]))[ולבמשכה]{0,3}(?:דף|דפי|דפים|תמונ(?:ה|ות)|הדפס(?:ה|ות))[\s\-–־]*ה?(?:אכיל(?:ה|ים|ות)?|סוכר)/g, ' ').replace(/(^|\s)(שלום|היי|בבקשה|תודה|אפשר|אני|רוצה|צריך|צריכה|להזמין|להדפיס|זה|זאת|הנה|את|על|עם|של|לי|מצורף|מצורפת|תמונה|התמונה)(?=\s|[.,!]|$)/g, ' ').replace(/[\s.,!:\-–"']+/g, ' ').trim();
const ASKQ = (t) => (EM.priceQ(t) || EM.timeQ(t) || /\?/.test(t)) && !/\d|עיגול|ריבוע|מלבן|לב(?![א-ת])|A4/i.test(t);

// ---------- "תיבת מייל" לקבצים שהגיעו בווצאפ ----------
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const tokOf = (db) => WT.tokHere(db, sv(WA().WA_ACCESS_TOKEN));
function client(db) {
  const get = async (gid) => { const s = await db.doc('edbwa/' + gid).get(); if (!s.exists) throw Object.assign(new Error('gone'), { details: { status: 404 } }); return s.data(); };
  const full = async (gid) => {
    const v = await get(gid), txt = v.text || '';
    return { id: gid, threadId: v.thr, labelIds: [], internalDate: String(v.t || 0), snippet: txt.slice(0, 200), payload: { headers: [{ name: 'From', value: v.from }, { name: 'Subject', value: v.subj || '' }],
      parts: [{ mimeType: 'text/plain', body: { data: b64u(Buffer.from(txt || ' ', 'utf8')) } }].concat((v.files || []).map((f, i) => ({ mimeType: f.mime, filename: f.fn || 'photo-' + (i + 1) + (f.mime === 'application/pdf' ? '.pdf' : f.mime === 'image/png' ? '.png' : f.mime === 'image/webp' ? '.webp' : '.jpg'), body: { attachmentId: 'f' + i, size: 0 } }))) } };
  };
  return { full, struct: full, att: async (gid, id) => { const f = ((await get(gid)).files || [])[Number(String(id).slice(1))]; if (!f) throw new Error('att'); const r = await H.media(await tokOf(db), f.id, MEDIA_MAX); return { data: b64u(r.buf) }; } };
}
// נוסחי המייל בשפה של ווצאפ: בלי "השיבו למייל הזה", ובלי החתימה (העוזרת מציגה את עצמה בתחילת השיחה)
const waText = (t, sig) => { let s = String(t || ''); if (sig && s.trimEnd().endsWith(sig.trim())) s = s.trimEnd().slice(0, -sig.trim().length); return s.replace(/השיבו למייל הזה/g, 'כתבו כאן').replace(/להשיב למייל הזה/g, 'לענות כאן').replace(/(ב|ל|מ|ה)?מייל הזה/g, 'הודעה הזו').replace(/\n{3,}/g, '\n\n').trim(); };
const H = { media: W.media, send: W.send, upload: W.upload }; // בבדיקות – מדומה
// שליחה ללקוח בפריט קיים. att – דפי הטיוטה (JPEG). מחזיר { sent, gmid, mid } או { no }
async function send(db, m, text, att, sig, ref) {
  const wa = m.wa, now = Date.now();
  if (!W.waNum(wa) || addr(wa) !== m.from) return { no: 'to' };
  const [sn, cf] = await Promise.all([db.doc('sec_snd/' + wa).get(), db.doc('sec_cfg/wa').get()]), pnid = m.pn || cf.get('pnid');
  if (!W.inWindow(sn.exists ? sn.get('lastIn') : 0, now)) return { no: 'window' };
  if (!pnid) return { no: 'box' };
  if (!(await WA().countOut(db, now))) return { no: 'out' };
  try {
    const tok = await tokOf(db), n = (Number(m.pv && m.pv.n) || 0) + 1, id = ref && ref.id;
    let body = waText(text, sig), wi = m.hu === true || !id ? null : { btn: [{ id: AG + ':' + id, t: T_AG }] };
    if (att && att.length) {
      const ims = [];
      for (const a of att) ims.push(await H.upload(tok, pnid, a.buf, a.mime, a.fn));
      if (id) wi = { btn: [{ id: 'eb:ok:' + id + ':' + n, t: '✅ אישור והדפסה' }, { id: 'eb:ch:' + id + ':' + n, t: '✏️ בקשת שינוי' }, { id: AG + ':' + id, t: T_AG }], ask: 'להדפיס לפי הטיוטה?' };
      if (ims.length === 1 && wi && body.length <= 1000) wi.img = ims[0];
      else for (let i = 0; i < ims.length; i++) await H.send(tok, pnid, wa, { img: { id: ims[i], caption: 'טיוטה' + (ims.length > 1 ? ' – דף ' + (i + 1) + ' מתוך ' + ims.length : '') } });
    }
    const r = await H.send(tok, pnid, wa, wi ? { text: body, wi } : { text: body, long: true }), mid = '<' + (r.wamid || crypto.randomBytes(8).toString('hex')) + '>';
    if (att && ref) await ref.update({ wsn: { mid, at: Date.now() } });
    return { sent: true, gmid: r.wamid || '', mid };
  } catch (e) { logger.warn('edb-wa: send failed', { reason: (e && e.details && e.details.reason) || (e && e.code) || 'error' }); return { no: 'wa' }; }
}

// ---------- השיחה ----------
async function itemOf(db, wa, now) { // הפריט האחרון של הלקוח שמחכה לתשובה שלו (ביממה האחרונה)
  const q = await db.collection('edbm').where('from', '==', addr(wa)).limit(50).get();
  const C = M(), L = q.docs.map((d) => ({ id: d.id, d: d.data() })).filter((v) => v.d.st === 'new').map((v) => { const a = v.d.ask || {}, p = v.d.pv || {}, k = v.d.tk || {}; return Object.assign(v, { act: Math.max(Number(p.at) || 0, Number(a.sentAt) || 0, Number(k.at) || 0), wait: a.st === 'sent' || C.PV_WAIT.includes(p.st) || C.TK_WAIT.includes(k.st) }); });
  return L.filter((v) => v.wait && now - v.act < DAY).sort((a, b) => b.act - a.act)[0] || null;
}
const colOn = (d, now) => !!d.eb && d.eb.st === 'col' && now - (d.eb.at || 0) < DAY;
// "מאשר" כשיש גם סיכום הזמנה פתוח וגם טיוטת דף אכיל: שייך להודעה האחרונה שיצאה ללקוח. '' – אין התלבטות
const okTo = (it, c) => { const w = it && (it.d.pv || {}).st === 'sent' ? Number((it.d.wsn || {}).at) || 0 : 0, s = c && c.ask && ['sum', 'qt'].includes(c.ask.k) && c.sentVer === c.ver ? Number(c.sentAt) || 0 : 0; return !it || !s ? '' : w > s ? 'edb' : 'ord'; };
const ORD_RE = /להזמין|הזמנה חדשה|הצעת מחיר/;
// לפני הנעילה: האם ההודעה שייכת לדף אכיל. קובץ בלי הקשר נשמר לחצי שעה – הלקוח אולי יכתוב מיד "דף אכיל"
async function want(db, d, x, text, ref) {
  if (/^eb:/.test(x.btn || '')) return true;
  if (x.btn) return false;
  if (x.ord) return false; // סל מהקטלוג – תמיד הזמנה
  const f = fileOf(x);
  if (x.type === 'other' && !f) return false;
  if (EM.hasEdb(text) || EM.hasEdb(x.cap) || colOn(d, x.t)) return true;
  if (OK_RE.test(text) && d.cart) { const k = okTo(await itemOf(db, x.from, x.t), d.cart); if (k) return k === 'edb'; }
  if (!(d.fo === 'ord' && d.cart) && !ORD_RE.test(text) && await itemOf(db, x.from, x.t)) return true;
  if (f && !d.cart) await ref.set({ im: FieldValue.arrayUnion(Object.assign({ t: x.t }, f)) }, { merge: true });
  return false;
}
const agent = (S) => { S.d.need = 'agent'; S.d.needAt = S.now; S.d.man = true; S.d.eb = null; S.reply = { eb: true, text: 'פנייתכם הועברה לנציג אנושי. נחזור אליכם בהקדם.' }; };
const say = (S, text, btn) => { S.reply = { eb: true, text, btn: (btn || []).concat([{ id: AG, t: T_AG }]).slice(0, 3) }; };
const askHow = (S, pre) => { S.d.eb.asked = true; say(S, (pre ? pre + '\n\n' : '') + HOW, [{ id: 'eb:a4', t: 'דף A4 מלא' }]); };
const route = (S, it, q, text, file, irt) => { const r = S.er && S.er.it.id === it.id ? S.er : (S.er = { it, txt: [], files: [], irt: '', id: q.id }); if (text) r.txt.push(text); if (file) r.files.push(file); if (irt) r.irt = irt; S.reply = null; };
// מחזיר true כשההודעה טופלה כאן
async function step(S, q) {
  const { db, wa, d } = S, text = [q.text, q.cap].filter(Boolean).join('\n').trim(), f = q.file || null;
  const b = /^eb:(ok|ch|ag|a4|cx)(?::(m[0-9a-f]{32}))?(?::(\d{1,4}))?$/.exec(q.btn || '');
  if ((q.btn && !b) || q.ord) { d.fo = 'ord'; return false; }
  if (b && b[2]) {
    const s = await db.doc('edbm/' + b[2]).get(), v = s.exists ? s.data() : null, pv = (v && v.pv) || {};
    d.fo = 'edb';
    if (!v || v.from !== addr(wa) || v.st !== 'new') { say(S, 'ההזמנה הזו כבר הסתיימה. לדף אכיל חדש – לשלוח תמונה ולכתוב "דף אכיל".'); return true; }
    const it = { id: b[2], d: v };
    if (b[1] === 'ag') { route(S, it, q, 'אני רוצה נציג אנושי'); return true; }
    if (['printed', 'done'].includes(pv.st)) { say(S, 'הטיוטה כבר אושרה ונשלחה להדפסה.'); return true; }
    if (Number(b[3]) !== Number(pv.n) || !['sent', 'img'].includes(pv.st)) { say(S, 'הטיוטה הזו כבר לא האחרונה. נא לאשר רק את הטיוטה האחרונה שנשלחה.'); return true; }
    if (b[1] === 'ch') { say(S, 'מה לשנות? לכתוב כאן במילים, למשל "להגדיל ל-20 ס"מ" או "להוסיף כיתוב מזל טוב". אפשר גם לשלוח תמונה אחרת.'); return true; }
    route(S, it, q, 'מאשר', null, pv.mid); return true;
  }
  const said = EM.hasEdb(text), on = colOn(d, S.now);
  if (!on && !said && !b) {
    const it0 = OK_RE.test(text) && S.c ? await itemOf(db, wa, S.now) : null, k = okTo(it0, S.c);
    const it = k === 'edb' ? it0 : k === 'ord' || (d.fo === 'ord' && S.c) || ORD_RE.test(text) ? null : await itemOf(db, wa, S.now);
    if (!it) { if (f && !S.c) S.im.push(Object.assign({ t: q.t }, f)); if (!f) d.fo = 'ord'; return false; }
    const pv = it.d.pv || {}, w = it.d.wsn || {};
    route(S, it, q, text, f, pv.st === 'sent' && w.mid === pv.mid && q.t > w.at ? pv.mid : '');
    return true;
  }
  d.fo = 'edb';
  if (b && b[1] === 'ag') { agent(S); return true; }
  if (/^\s*(נציג|נציגה|לנציג)\s*[.!]*$/.test(text)) { agent(S); return true; }
  if (on && ((b && b[1] === 'cx') || /^\s*(ביטול|לבטל|בטל|בטלי)\s*[.!]*$/.test(text))) { d.eb = null; say(S, 'ביטלתי. לדף אכיל חדש – לשלוח תמונה ולכתוב "דף אכיל".'); return true; }
  if (!on) {
    if (b) { say(S, 'לדף אכיל – לשלוח כאן את התמונה.'); return true; }
    if (!f && /איפה|מוכן|הגיע|מצב|לא קיבל|תלונה|שבור|נקרע/.test(text)) { agent(S); return true; }
    d.eb = { st: 'col', at: S.now, files: S.im.filter((v) => S.now - v.t < IM_MS).map(({ id, mime, fn }) => ({ id, mime, fn })).slice(-FILES_MAX), txt: '', asked: false };
    S.im = []; S.imDel = true;
  }
  const e = d.eb; e.at = S.now;
  if (f && !e.files.some((v) => v.id === f.id)) { if (e.files.length >= FILES_MAX) { say(S, 'אפשר לשלוח עד ' + FILES_MAX + ' תמונות בהזמנה אחת.'); return true; } e.files.push(f); }
  const t = b ? 'דף A4 מלא' : text, ins = bareOf(t);
  if (!b && !f && ASKQ(t)) { // שאלה לפני ההזמנה: מחיר ומועד – לפי ההגדרות של דף אכיל; אחרת לנציג
    const cfg = await M().gCfg(db), L = [];
    if (EM.priceQ(t) && EM.priceCan(cfg)) L.push(EM.priceBody(cfg, Math.max(1, e.files.length)));
    if (EM.timeQ(t)) L.push(EM.tplText(cfg, 'time', {}));
    if (!L.length) { S.d.ql = { t: t.slice(0, 300), at: S.now }; S.d.need = 'q'; S.d.needAt = S.now; L.push('את השאלה העברתי לנציג, והוא יחזור אליכם.'); }
    if (e.files.length) askHow(S, L.join('\n')); else say(S, L.join('\n') + '\n\nלהזמנה – לשלוח כאן את התמונה.');
    return true;
  }
  if (ins.length > 1) e.txt = (e.txt ? e.txt + '\n' : '') + t.slice(0, 1000);
  if (!e.files.length) { say(S, 'אשמח להכין דף אכיל. נא לשלוח כאן את התמונה' + (e.txt ? '.' : ', ולכתוב צורה, מידה וכמות.')); return true; }
  if (e.txt) { S.go = q.id; S.reply = null; return true; }
  if (!e.asked) askHow(S, 'קיבלתי.'); // עוד תמונות ברצף – בלי לחזור על השאלה
  return true;
}
const idOf = (s) => 'w' + crypto.createHash('sha256').update('edbwa|' + s).digest('hex').slice(0, 40);
const doc = (S, x, o) => Object.assign({ ch: 'mail', box: 'wa', from: addr(S.wa), wa: S.wa, pnid: x.pnid || '', name: x.name || S.d.name || '', auth: true, st: 'done', hw: '', t: S.now, edbAt: S.now, edbN: 0 }, o);
const put = (db, id, v) => db.doc('edbwa/' + id).create(v).catch((e) => { if (!e || e.code !== 6) throw e; });
// בסוף המעבר על ההודעות שנאספו: שליחה לעיבוד – פעם אחת (המזהה נגזר מההודעה)
async function flush(S, x) {
  const { db, d } = S;
  if (S.im0 && (S.imDel || S.im.length !== S.im0)) await db.doc('sec_wo/' + S.wa).update({ im: S.im.length ? S.im : FieldValue.delete() }); else if (!S.im0 && S.im.length) await db.doc('sec_wo/' + S.wa).update({ im: S.im.slice(-FILES_MAX) });
  if (S.er) {
    const r = S.er, id = idOf('r|' + r.id), text = r.txt.join('\n').slice(0, 4000);
    await put(db, id, doc(S, x, { gid: id, mid: '', thr: r.it.d.thr, subj: 'דף אכיל', text, files: r.files, flags: r.files.length ? ['file'] : [], edb: 'rq', edbR: r.it.id, edbRef: { irt: r.irt, refs: [] } }));
    await M().enqueue(id, S.now, 0, 'r');
  }
  if (S.go && d.eb && d.eb.files.length && d.eb.txt && !d.man) {
    if (!(await db.doc('edbs/main').get()).exists) { agent(S); return; }
    const id = idOf('n|' + S.go), e = d.eb;
    await put(db, id, doc(S, x, { gid: id, mid: '<' + id + '@wa>', thr: id, subj: 'דף אכיל', text: e.txt, files: e.files, flags: ['file'], edb: 'q' }));
    await M().enqueue(id, S.now, 0);
    d.eb = null;
    S.reply = { eb: true, text: 'תודה, קיבלתי ' + (e.files.length > 1 ? e.files.length + ' קבצים' : 'את התמונה') + '. אני מכינה טיוטה ושולחת לכם לאישור כאן. ההדפסה תצא רק אחרי האישור שלכם.' };
  }
}
// העיבוד נכשל לפני שנוצר פריט – הלקוח והצוות מקבלים הודעה, ולא שתיקה
async function fail(db, id, why, re) { // re – תשובה של לקוח על טיוטה קיימת
  const s = await db.doc('edbwa/' + id).get(), v = s.exists ? s.data() : null;
  if (!v) return;
  const ref = db.doc('sec_wo/' + v.wa), now = Date.now();
  await ref.set({ wa: v.wa, need: 'file', needAt: now, st: 'need', upd: now }, { merge: true });
  await WA().notifyMgrs(db, 'edbwa|' + id, re ? 'דף אכיל מהווצאפ – תשובת לקוח לא טופלה' : 'דף אכיל מהווצאפ – לא הוכנה טיוטה', re ? 'הלקוח ' + W.waShow(v.wa) + ' ענה על הטיוטה של דף אכיל, והייתה תקלה. שום דבר לא הודפס בגלל התשובה הזו. פתחו את הפריט ובדקו.' : 'הלקוח ' + W.waShow(v.wa) + ' שלח קובץ לדף אכיל, והמערכת לא הצליחה להכין טיוטה (' + String(why || 'תקלה').slice(0, 40) + '). פתחו את השיחה וטפלו ידנית.', now).catch(() => 0);
  if (WA().waCfgOf(await db.doc('sec_cfg/wa').get()).stop.on) return;
  await send(db, { wa: v.wa, from: v.from, pn: v.pnid, hu: true }, re ? 'הייתה תקלה בטיפול בתשובה שלך על הדף האכיל. העברתי לנציג, והוא יחזור אליכם.' : 'לא הצלחתי להכין טיוטה מהקובץ. העברתי לנציג, והוא יחזור אליכם. אפשר גם לשלוח תמונה ברורה יותר.', null, '', null);
}
module.exports = { isWa, addr, fileOf, client, send, want, step, flush, fail, itemOf, waText, bareOf, H, HOW, KEEP: 14 * DAY };
