'use strict';
// פרופיל העסק בווצאפ (27.12.2026): בדיקת קלט + קריאות Graph API. ספרייה בלבד, בלי Firestore – נבדקת ב-tests/wa-prof.unit.test.js.
// השער, המספר, האסימון והיומן – secretary-wa-prof.js. כללי Meta (שדות, אורכים, קטגוריות) לפי התיעוד הציבורי – (לא מאומת מול השירות האמיתי).
// כלל: אסימון לא נרשם ולא מוחזר. הסבר של Meta עובר ניקוי (cleanMsg) לפני שהוא מגיע ללקוח.

const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const WE = require('./wa-es');

const LIM = { about: 139, address: 256, description: 512, email: 128, site: 256, sites: 2, prompt: 80, prompts: 4 };
const PHOTO_MAX = 5 * 1024 * 1024;
const NAME_URL = 'https://business.facebook.com/wa/manage/phone-numbers/';
const VERT = [['RETAIL', 'קמעונאות וחנויות'], ['GROCERY', 'מזון ומכולת'], ['RESTAURANT', 'מסעדה'], ['APPAREL', 'ביגוד ואופנה'], ['BEAUTY', 'יופי, קוסמטיקה וטיפוח'], ['AUTO', 'רכב'],
  ['EDU', 'חינוך'], ['ENTERTAIN', 'בידור'], ['EVENT_PLAN', 'תכנון והפקת אירועים'], ['FINANCE', 'פיננסים ובנקאות'], ['GOVT', 'שירות ציבורי וממשל'], ['HOTEL', 'מלונאות ואירוח'],
  ['HEALTH', 'רפואה ובריאות'], ['NONPROFIT', 'עמותה ללא מטרת רווח'], ['PROF_SERVICES', 'שירותים מקצועיים'], ['TRAVEL', 'נסיעות ותחבורה'], ['OTHER', 'אחר']];
const VERT_BY = new Map(VERT);
const NAME_ST = { APPROVED: 'אושר', AVAILABLE_WITHOUT_REVIEW: 'פעיל', PENDING_REVIEW: 'ממתין לאישור Meta', DECLINED: 'נדחה על ידי Meta', EXPIRED: 'פג תוקף', NONE: 'לא הוגש לאישור' };
const PF = 'about,address,description,email,profile_picture_url,websites,vertical';
const NF = 'verified_name,name_status,display_phone_number,quality_rating';

const bad = (reason, message) => new HttpsError('invalid-argument', message, { reason });
const pre = (reason, message) => new HttpsError('failed-precondition', message, { reason });
const isStr = (v) => typeof v === 'string';

// ---------- בדיקת קלט ----------
// טקסט: בלי תווי בקרה ותווי כיוון נסתרים; multi – ירידת שורה מותרת
function text(v, k, max, label, multi) {
  if (!isStr(v)) throw bad('bad-' + k, label + ': ערך לא תקין');
  let s = v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '');
  if (!multi) s = s.replace(/\n+/g, ' ');
  s = s.trim();
  if (s.length > max) throw bad('bad-' + k, label + ': עד ' + max + ' תווים');
  return s;
}
function site(v) {
  const s = text(v, 'websites', LIM.site, 'כתובת אתר');
  if (!s) return '';
  let u = null; try { u = new URL(s); } catch (e) { u = null; }
  if (!u || !/^https?:\/\//i.test(s) || /\s/.test(s) || u.username || u.password || !/^[^.]+(\.[^.]+)+$/.test(u.hostname)) throw bad('bad-websites', 'כתובת אתר לא תקינה. דוגמה: https://example.co.il');
  return s;
}
// רק השדות שנשלחו. שדה לא מוכר – שגיאה (לא מתעלמים בשקט)
function profBody(f) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) throw bad('bad-input', 'לא נשלח שום שינוי');
  const out = {};
  for (const k of Object.keys(f)) {
    const v = f[k];
    if (k === 'about') { out.about = text(v, k, LIM.about, 'שורת "אודות"'); if (!out.about) throw bad('bad-about', 'שורת "אודות" לא יכולה להיות ריקה'); }
    else if (k === 'address') out.address = text(v, k, LIM.address, 'כתובת');
    else if (k === 'description') out.description = text(v, k, LIM.description, 'תיאור העסק', true);
    else if (k === 'email') {
      out.email = text(v, k, LIM.email, 'מייל');
      if (out.email && !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(out.email)) throw bad('bad-email', 'כתובת המייל לא תקינה');
    } else if (k === 'websites') {
      if (!Array.isArray(v) || v.length > LIM.sites) throw bad('bad-websites', 'עד ' + LIM.sites + ' אתרים');
      out.websites = [...new Set(v.map(site).filter(Boolean))];
    } else if (k === 'vertical') { if (!isStr(v) || !VERT_BY.has(v)) throw bad('bad-vertical', 'צריך לבחור קטגוריה מהרשימה'); out.vertical = v; }
    else throw bad('bad-field', 'שדה לא מוכר');
  }
  if (!Object.keys(out).length) throw bad('bad-input', 'לא נשלח שום שינוי');
  return out;
}
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3\ufe0f\u200d]/u;
function promptsOf(a) {
  if (!Array.isArray(a) || a.length > LIM.prompts) throw bad('bad-prompts', 'עד ' + LIM.prompts + ' שאלות מהירות');
  const out = a.map((x) => text(x, 'prompts', LIM.prompt, 'שאלה מהירה')).filter(Boolean);
  if (out.some((x) => EMOJI.test(x))) throw bad('bad-prompts', 'בשאלות המהירות אי אפשר לשים סמלים (אימוג\'י)');
  if (new Set(out).size !== out.length) throw bad('bad-prompts', 'יש שתי שאלות מהירות זהות');
  return out;
}
// תמונה: base64 → { buf, mime } לפי הבתים הראשונים בלבד
function photoOf(b64) {
  if (!isStr(b64) || !b64) throw bad('bad-photo', 'לא נבחרה תמונה');
  if (b64.length > Math.ceil(PHOTO_MAX / 3) * 4) throw bad('photo-big', 'התמונה גדולה מדי (עד 5MB)');
  if (b64.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw bad('bad-photo', 'התמונה לא תקינה');
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > PHOTO_MAX) throw bad('photo-big', 'התמונה גדולה מדי (עד 5MB)');
  const mime = buf.length > 100 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff ? 'image/jpeg'
    : buf.length > 100 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png' : '';
  if (!mime) throw bad('bad-photo', 'אפשר להעלות רק תמונת JPG או PNG');
  return { buf, mime };
}

// ---------- שגיאות Meta ----------
const cleanMsg = (v, n) => String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/https?:\/\/\S+/g, '').replace(/[A-Za-z0-9_|-]{25,}/g, '<x>').replace(/\s+/g, ' ').trim().slice(0, n);
function metaFail(step, r) {
  const e = r && r.j && r.j.error && typeof r.j.error === 'object' ? r.j.error : {};
  const code = Number(e.code) || 0, status = r ? r.status : 0;
  const msg = cleanMsg(e.error_user_msg || (e.error_data && e.error_data.details) || e.message, 200);
  logger.warn('secretary-wa-prof: meta error', { step, status, mcode: code, sub: Number(e.error_subcode) || 0, msg });
  const tail = msg ? ' (Meta: ' + msg + ')' : '';
  if (code === 190 || status === 401) return pre('meta-token', 'החיבור לווצאפ פג או בוטל. צריך לחבר שוב בכרטיס "חיבור ווצאפ".');
  if (code === 3 || code === 10 || (code >= 200 && code <= 299) || status === 403) return pre('meta-perm', 'Meta לא נתנה לאפליקציה הרשאה לשנות את פרופיל העסק. חברו שוב את הווצאפ, ואם זה חוזר – פנו למנהל המערכת.' + tail);
  if ([4, 17, 32, 613, 80007, 130429, 131056].includes(code) || status === 429) return new HttpsError('resource-exhausted', 'יותר מדי שינויים בזמן קצר אצל Meta. נסו שוב בעוד כמה דקות.', { reason: 'meta-rate' });
  if (!status || status >= 500 || code === 1 || code === 2) return new HttpsError('unavailable', 'הפנייה ל-Meta נכשלה. נסו שוב בעוד דקה.', { reason: 'wa-unavailable' });
  return pre('meta-rejected', 'Meta לא קיבלה את השינוי.' + (tail || ' בדקו את הפרטים ונסו שוב.'));
}
const okRes = (r) => !!(r && r.ok && r.j && r.j.success !== false);

// ---------- קריאות. c = { token, pnid, appId } ----------
const s0 = (v, n) => (isStr(v) ? v.slice(0, n) : '');
// תמונה: רק כתובת https של Meta
function picUrl(v) { try { const u = new URL(v); return u.protocol === 'https:' && /(^|\.)(whatsapp\.net|fbcdn\.net|fbsbx\.com|facebook\.com)$/.test(u.hostname) ? u.href : ''; } catch (e) { return ''; } }
function profOut(j) {
  const d = j && Array.isArray(j.data) && j.data[0] && typeof j.data[0] === 'object' ? j.data[0] : {};
  return { about: s0(d.about, 500), address: s0(d.address, 500), description: s0(d.description, 1000), email: s0(d.email, 200), websites: (Array.isArray(d.websites) ? d.websites : []).filter(isStr).slice(0, LIM.sites).map((x) => x.slice(0, 500)),
    vertical: isStr(d.vertical) && /^[A-Z_]{2,40}$/.test(d.vertical) && d.vertical !== 'UNDEFINED' ? d.vertical : '', photo: picUrl(d.profile_picture_url) };
}
async function read(c) {
  const g = (path, fields) => WE.gcall('GET', path, { token: c.token, query: { fields }, ms: 15000 });
  const [p, n0] = await Promise.all([g(c.pnid + '/whatsapp_business_profile', PF), g(c.pnid, NF + ',conversational_automation')]);
  if (!p.ok) throw metaFail('get', p);
  const n = n0.ok ? n0 : await g(c.pnid, NF); // בלי השאלות המהירות – כדי ששם התצוגה עדיין יוצג
  const j = n.ok && n.j && typeof n.j === 'object' ? n.j : null;
  const st = j && isStr(j.name_status) && /^[A-Z_]{2,40}$/.test(j.name_status) ? j.name_status : '';
  const ca = j && j.conversational_automation;
  return { prof: profOut(p.j),
    name: j ? { cur: s0(j.verified_name, 200), st, stL: NAME_ST[st] || '', num: s0(j.display_phone_number, 40), quality: ['GREEN', 'YELLOW', 'RED'].includes(j.quality_rating) ? j.quality_rating : '' } : null,
    auto: n0.ok ? { prompts: (ca && Array.isArray(ca.prompts) ? ca.prompts : []).filter(isStr).slice(0, LIM.prompts) } : null }; // null = לא ידוע מה מוגדר היום
}
async function save(c, fields) {
  const body = profBody(fields);
  const r = await WE.gcall('POST', c.pnid + '/whatsapp_business_profile', { token: c.token, json: Object.assign({ messaging_product: 'whatsapp' }, body) });
  if (!okRes(r)) throw metaFail('save', r);
  return body;
}
async function photo(c, b64) {
  const { buf, mime } = photoOf(b64);
  if (!c.appId) throw pre('not-configured', 'העלאת תמונה עוד לא הוגדרה בשרת. פנו למנהל המערכת.');
  const a = await WE.gcall('POST', c.appId + '/uploads', { token: c.token, query: { file_length: buf.length, file_type: mime, file_name: mime === 'image/png' ? 'logo.png' : 'logo.jpg' } });
  const id = a.ok && a.j && isStr(a.j.id) && /^upload:[A-Za-z0-9_:=?&.%+/-]{1,1000}$/.test(a.j.id) && !a.j.id.includes('..') ? a.j.id : '';
  if (!id) throw metaFail('photo_start', a);
  const b = await WE.gcall('POST', id, { token: c.token, scheme: 'OAuth', headers: { file_offset: '0', 'Content-Type': mime }, raw: buf, ms: 45000 });
  const h = b.ok && b.j && isStr(b.j.h) ? b.j.h : '';
  if (!h) throw metaFail('photo_send', b);
  const r = await WE.gcall('POST', c.pnid + '/whatsapp_business_profile', { token: c.token, json: { messaging_product: 'whatsapp', profile_picture_handle: h } });
  if (!okRes(r)) throw metaFail('photo_set', r);
}
// שאלות מהירות (ice breakers): לחיצה של לקוח שולחת את הטקסט כהודעה רגילה, וה-webhook הקיים מטפל בה.
// enable_welcome_message ו-commands לא נשלחים: ה-webhook שלנו לא מטפל בהם
async function auto(c, list) {
  const prompts = promptsOf(list);
  const r = await WE.gcall('POST', c.pnid + '/conversational_automation', { token: c.token, json: { prompts } });
  if (!okRes(r)) throw metaFail('auto', r);
  return prompts;
}

module.exports = { LIM, PHOTO_MAX, NAME_URL, VERT, NAME_ST, profBody, promptsOf, photoOf, cleanMsg, metaFail, profOut, picUrl, read, save, photo, auto };
