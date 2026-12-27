'use strict';
// מסך "וואטסאפ" באפליקציה (22.12.2026): שמירת כל השיחות האישיות של מספר העסק, לתצוגה ולמענה של מנהל ושל עובדים שנבחרו (mbx.js).
// נפרד לגמרי מתיבת המזכירה (sec_in / sec_draft): כאן נשמרת השיחה המלאה לשני הכיוונים, בלי AI ובלי מענה אוטומטי.
//   wac/{wa}   שיחה:  { wa, name, cn (שם מאנשי הקשר בטלפון), lt, lx (תקציר), ld:'i'|'o', un (לא נקראו), lastIn, vis?:'show'|'hide', vby?, u }
//   wam/{id}   הודעה: { wa, wamid, d:'i'|'o', t, u (עדכון אחרון), ty, x (טקסט), md?:{id,mime,fn,p}, st?, q? (מזהה ההודעה שעליה ענו), rx?:{i,o}, del?, ed?, by?, byN?, src:'live'|'phone'|'hist'|'api'|'app', k[] (מילות חיפוש) }
// המזהה = W.msgId(wamid), ולכן הודעה שמגיעה שוב (Meta שולחת שוב, או היסטוריה) לא נשמרת פעמיים.
// מקורות: messages (נכנסות + סטטוסים), smb_message_echoes (נשלחו מהטלפון), history (עד חצי שנה, פעם אחת אחרי החיבור), smb_app_state_sync (אנשי קשר).
// מבנה האירועים לפי התיעוד הציבורי של Meta – (לא מאומת מול השירות האמיתי). כל האוספים סגורים לאפליקציה בחוקים; הקריאה רק דרך mbx.js.
const { FieldValue } = require('firebase-admin/firestore');
const W = require('./sec-wa');

// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;
const cl = (v, n) => (typeof v === 'string' ? v.replace(CTRL, '').replace(/\r\n?/g, '\n').trim().slice(0, n) : '');
const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const MID = /^[A-Za-z0-9_-]{1,100}$/;
const TEXT = 4096;
const MEDIA = ['image', 'video', 'audio', 'document', 'sticker'];
const TYL = Object.freeze({ image: 'תמונה', video: 'סרטון', audio: 'הודעה קולית', document: 'קובץ', sticker: 'מדבקה', loc: 'מיקום', contact: 'איש קשר', ph: 'קובץ מההיסטוריה', other: 'הודעה שלא נתמכת כאן – אפשר לראות אותה בטלפון' });

// תוכן הודעה אחת, בכל מבנה (נכנסת / הד מהטלפון / היסטוריה)
function contentOf(m) {
  const t = String(m.type || '');
  const q = obj(m.context).id;
  const o = { ty: 'other', x: '' };
  if (typeof q === 'string' && q) o.q = q.slice(0, 300);
  if (t === 'text') { o.ty = 'text'; o.x = cl(obj(m.text).body, TEXT); } else if (MEDIA.includes(t)) {
    const d = obj(m[t]);
    o.ty = t; o.x = cl(d.caption, 1024);
    if (typeof d.id === 'string' && MID.test(d.id)) o.md = { id: d.id, mime: cl(d.mime_type, 80).split(';')[0].toLowerCase(), fn: cl(d.filename, 120) };
  } else if (t === 'location') {
    const l = obj(m.location); o.ty = 'loc'; o.x = [cl(l.name, 200), cl(l.address, 300)].filter(Boolean).join(', ');
    if (Number.isFinite(Number(l.latitude)) && Number.isFinite(Number(l.longitude))) o.loc = { a: Number(l.latitude), o: Number(l.longitude) };
  } else if (t === 'contacts') {
    o.ty = 'contact';
    o.x = arr(m.contacts).slice(0, 10).map((c) => [cl(obj(obj(c).name).formatted_name, 100)].concat(arr(obj(c).phones).slice(0, 3).map((p) => cl(obj(p).phone, 40))).filter(Boolean).join(' ')).join('\n');
  } else if (t === 'order') { o.ty = 'text'; const n = arr(obj(m.order).product_items).length; o.x = cl('סל מהקטלוג (' + n + ' מוצרים)' + (obj(m.order).text ? ': ' + obj(m.order).text : ''), 1000); // 27.12.2026
  } else if (t === 'button') { o.ty = 'text'; o.x = cl(obj(m.button).text, 1000); } else if (t === 'interactive') {
    const i = obj(m.interactive); o.ty = 'text'; o.x = cl(obj(i.button_reply || i.list_reply).title || obj(i.body).text, 1000);
  } else if (t === 'template') { o.ty = 'text'; o.x = '[הודעת תבנית]'; } else if (t === 'reaction') { const r = obj(m.reaction); return { ty: 'reaction', to: String(r.message_id || '').slice(0, 300), em: cl(r.emoji, 16) }; } else if (t === 'revoke') return { ty: 'revoke', to: String(obj(m.revoke).original_message_id || '').slice(0, 300) };
  else if (t === 'edit') { const e = obj(m.edit), im = obj(e.message); return { ty: 'edit', to: String(e.original_message_id || '').slice(0, 300), x: cl(obj(im.text).body || obj(im[im.type]).caption, TEXT) }; } else if (t === 'media_placeholder') o.ty = 'ph';
  return o;
}
const prev = (c) => (c.x ? (c.ty === 'text' ? '' : (TYL[c.ty] || '') + ': ') + c.x : TYL[c.ty] || '').replace(/\s+/g, ' ').slice(0, 120);

// מילות חיפוש: המילה, וגם בלי אות שימוש אחת בתחילתה (ה/ו/ב/ל/מ/ש/כ). "חשבונית" מוצאת גם "החשבונית"
function words(s) {
  const out = new Set();
  for (const w0 of String(s || '').toLowerCase().replace(/[\u0591-\u05c7"'׳״]/g, '').split(/[^\p{L}\p{N}]+/u)) {
    const w = w0.slice(0, 30);
    if (w.length < 2) continue;
    out.add(w);
    if (w.length > 3 && /^[הובלמשכ]/.test(w)) out.add(w.slice(1));
    if (out.size >= 80) break;
  }
  return [...out].slice(0, 80);
}
const tsOf = (v, now) => { const n = Number(v) * 1000; return Number.isFinite(n) && n > 0 ? Math.min(n, now) : now; };
const HST = { read: 'read', played: 'read', delivered: 'delivered', sent: 'sent', pending: 'sent', error: 'failed' };

// גוף ה-webhook → { pnid: { live[], st[], hist[], contacts[], declined } }
function parse(body, now) {
  const out = {};
  if (!body || body.object !== 'whatsapp_business_account') return out;
  for (const e of arr(body.entry).slice(0, 20)) for (const c of arr(obj(e).changes).slice(0, 50)) {
    const f = obj(c).field, v = obj(obj(c).value), pnid = String(obj(v.metadata).phone_number_id || '');
    if (!/^\d{5,25}$/.test(pnid) || !['messages', 'smb_message_echoes', 'history', 'smb_app_state_sync'].includes(f)) continue;
    const o = out[pnid] || (out[pnid] = { live: [], st: [], hist: [], contacts: [], declined: false, prog: 0 });
    const mine = W.waNum(obj(v.metadata).display_phone_number) || '';
    if (f === 'messages') {
      const nm = {};
      for (const k of arr(v.contacts)) if (obj(k).wa_id) nm[k.wa_id] = cl(obj(k.profile).name, 60);
      for (const m of arr(v.messages)) { const wa = W.waNum(obj(m).from); if (wa && typeof m.id === 'string') o.live.push({ wa, wamid: m.id.slice(0, 300), d: 'i', t: tsOf(m.timestamp, now), name: nm[m.from] || '', src: 'live', c: contentOf(m) }); }
      for (const s of arr(v.statuses)) if (typeof obj(s).id === 'string') o.st.push({ wamid: s.id.slice(0, 300), st: String(s.status || ''), err: Number(obj(arr(s.errors)[0]).code) || 0 });
    } else if (f === 'smb_message_echoes') {
      for (const m of arr(v.message_echoes)) { const wa = W.waNum(obj(m).to); if (wa && typeof m.id === 'string') o.live.push({ wa, wamid: m.id.slice(0, 300), d: 'o', t: tsOf(m.timestamp, now), src: 'phone', st: 'sent', c: contentOf(m) }); }
    } else if (f === 'smb_app_state_sync') {
      for (const s of arr(v.state_sync)) { const k = obj(obj(s).contact), wa = W.waNum(k.phone_number); if (s.type === 'contact' && wa) o.contacts.push({ wa, cn: s.action === 'remove' ? '' : cl(k.full_name || k.first_name, 80) }); }
    } else {
      const one = (m, th) => {
        if (!m || typeof m.id !== 'string') return;
        const from = W.waNum(m.from), out1 = !!(mine && from === mine) || (!!th && !!from && from !== th);
        const wa = th || (out1 ? W.waNum(m.to) : from);
        if (wa && wa !== mine) o.hist.push({ wa, wamid: m.id.slice(0, 300), d: out1 ? 'o' : 'i', t: tsOf(m.timestamp, now), src: 'hist', st: out1 ? HST[String(obj(m.history_context).status || '').toLowerCase()] || 'sent' : undefined, c: contentOf(m) });
      };
      for (const h of arr(v.history)) {
        if (arr(obj(h).errors).length) o.declined = true;
        o.prog = Math.max(o.prog, Number(obj(obj(h).metadata).progress) || 0);
        for (const t of arr(obj(h).threads)) { const th = W.waNum(obj(t.context).wa_id) || W.waNum(t.id); for (const m of arr(t.messages)) one(m, th); }
      }
      if (arr(v.errors).length) o.declined = true;
      for (const m of arr(v.messages)) one(m, null); // מזהי הקבצים של ההיסטוריה מגיעים בהודעת המשך
    }
  }
  return out;
}

const docOf = (m, now) => {
  const c = m.c, d = { wa: m.wa, wamid: m.wamid, d: m.d, t: m.t, u: now, ty: c.ty, x: c.x || '', src: m.src, k: words((c.x || '') + ' ' + ((c.md && c.md.fn) || '')) };
  if (c.md) d.md = c.md;
  if (c.loc) d.loc = c.loc;
  if (c.q) d.q = c.q;
  if (m.st) d.st = m.st;
  if (m.by) { d.by = m.by; d.byN = m.byN || ''; }
  return d;
};
// איתור הודעה לפי wamid: לפי המזהה הקבוע, ואם נשלחה מהאפליקציה – לפי השדה
async function find(db, wamid) {
  const s = await db.doc('wam/' + W.msgId(wamid)).get();
  if (s.exists) return s;
  const q = await db.collection('wam').where('wamid', '==', wamid).limit(1).get();
  return q.empty ? null : q.docs[0];
}

// הודעה חיה אחת. mgrUid – ההודעה מהמספר הפרטי של מנהל (שיחה שלו עם המזכירה): נחסמת מראש לכולם חוץ ממנו
async function putLive(db, m, now, mgrUid) {
  if (['reaction', 'revoke', 'edit'].includes(m.c.ty)) {
    const s = m.c.to ? await find(db, m.c.to) : null;
    if (!s || s.get('wa') !== m.wa) return { skip: true };
    if (m.c.ty === 'reaction') await s.ref.update({ ['rx.' + m.d]: m.c.em || FieldValue.delete(), u: now });
    else if (s.get('d') !== m.d) return { skip: true }; // מחיקה/עריכה – רק של מי שכתב
    else if (m.c.ty === 'revoke') await s.ref.update({ del: true, x: '', k: [], md: FieldValue.delete(), u: now });
    else await s.ref.update({ x: m.c.x, k: words(m.c.x), ed: true, u: now });
    const cr = db.doc('wac/' + m.wa), c = await cr.get();
    if (m.c.ty !== 'reaction' && c.exists && c.get('lid') === s.id) await cr.update({ lx: m.c.ty === 'revoke' ? 'ההודעה נמחקה' : prev({ ty: 'text', x: m.c.x }) });
    return { upd: true };
  }
  const id = W.msgId(m.wamid), ref = db.doc('wam/' + id), cr = db.doc('wac/' + m.wa);
  if (m.d === 'o') { const ex = await find(db, m.wamid); if (ex) return { dup: true }; }
  return db.runTransaction(async (tx) => {
    const [a, c] = await Promise.all([tx.get(ref), tx.get(cr)]);
    if (a.exists) return { dup: true };
    const v = c.exists ? c.data() : null;
    tx.set(ref, docOf(m, now));
    const up = { wa: m.wa, u: now };
    if (!v || !(v.lt > m.t)) Object.assign(up, { lt: m.t, lx: prev(m.c), ld: m.d, lid: id });
    if (m.d === 'i') { up.un = ((v && v.un) || 0) + 1; up.lastIn = Math.max(m.t, (v && v.lastIn) || 0); if (m.name) up.name = m.name; } else up.un = 0;
    if (!v && mgrUid) { up.vis = 'hide'; up.vby = mgrUid; }
    tx.set(cr, up, { merge: true });
    return { saved: true, id, media: !!m.c.md };
  });
}
const RANK = { sending: 0, sent: 1, delivered: 2, read: 3 };
async function putStatus(db, s, now) {
  const st = s.st === 'played' ? 'read' : s.st;
  if (!(st in RANK) && st !== 'failed') return;
  const d = await find(db, s.wamid);
  if (!d || d.get('d') !== 'o') return;
  const cur = d.get('st');
  if (st !== 'failed' && (RANK[cur] || 0) >= RANK[st] && cur !== 'failed') return;
  await d.ref.update(Object.assign({ st, u: now }, st === 'failed' && s.err ? { err: s.err } : {}));
}
async function putContacts(db, list, now) {
  for (let i = 0; i < list.length; i += 400) {
    const b = db.batch();
    for (const k of new Map(list.slice(i, i + 400).map((x) => [x.wa, x])).values()) b.set(db.doc('wac/' + k.wa), { wa: k.wa, cn: k.cn, u: now }, { merge: true });
    await b.commit();
  }
}
// היסטוריה (גם אלפי הודעות): בקבוצות, בלי לדרוס הודעה שכבר קיימת ובלי "לא נקראו"
async function putHist(db, list, now, mgr) {
  const L = [...new Map(list.filter((m) => !['reaction', 'revoke', 'edit'].includes(m.c.ty)).map((m) => [m.wamid, m])).values()];
  const top = {};
  let n = 0;
  for (let i = 0; i < L.length; i += 300) {
    const part = L.slice(i, i + 300), refs = part.map((m) => db.doc('wam/' + W.msgId(m.wamid)));
    const ss = await db.getAll(...refs);
    const b = db.batch();
    part.forEach((m, j) => {
      const ex = ss[j].exists ? ss[j].data() : null;
      if (ex) { if (ex.ty === 'ph' && m.c.md) b.update(refs[j], { ty: m.c.ty, md: m.c.md, x: m.c.x || '', u: now }); return; }
      if (m.d === 'o' && !m.wa) return;
      b.set(refs[j], docOf(m, now)); n++;
      const t = top[m.wa] || (top[m.wa] = { lt: 0, lastIn: 0 });
      if (m.t >= t.lt) Object.assign(t, { lt: m.t, lx: prev(m.c), ld: m.d, lid: refs[j].id });
      if (m.d === 'i') t.lastIn = Math.max(t.lastIn, m.t);
    });
    await b.commit();
  }
  for (const [wa, t] of Object.entries(top)) {
    const cr = db.doc('wac/' + wa);
    await db.runTransaction(async (tx) => {
      const c = await tx.get(cr), v = c.exists ? c.data() : {};
      const up = { wa, u: now, lastIn: Math.max(t.lastIn, v.lastIn || 0) };
      if (!(v.lt > t.lt)) Object.assign(up, { lt: t.lt, lx: t.lx, ld: t.ld, lid: t.lid });
      if (!c.exists && mgr && mgr[wa]) { up.vis = 'hide'; up.vby = mgr[wa]; }
      tx.set(cr, up, { merge: true });
    });
  }
  return n;
}
// הודעה שיצאה מהמערכת עצמה (מזכירה, מסמכים, הזמנות) – נרשמת בשיחה. תקלה כאן לא פוגעת בשליחה
async function out(db, to, wamid, payload, now) {
  const p = payload || {}, wa = W.waNum(to);
  if (!wa || !wamid) return;
  const c = p.img ? { ty: 'text', x: '[תמונה] ' + cl(p.img.caption, 200) } : p.wi && p.wi.img ? { ty: 'text', x: '[תמונה] ' + cl(String(p.text || ''), TEXT) } : p.tpl ? { ty: 'text', x: '[תבנית] ' + (cl(p.tpl.label, 100) || p.tpl.name) } : p.doc ? { ty: 'document', x: cl(p.doc.caption, 1000) || cl(p.doc.filename, 120) } : { ty: 'text', x: cl(String(p.text || ''), TEXT) };
  await putLive(db, { wa, wamid, d: 'o', t: now, src: 'api', st: 'sent', c }, now);
}

module.exports = { parse, contentOf, words, prev, putLive, putStatus, putContacts, putHist, out, find, docOf, TYL, cl };
