'use strict';
// קטגוריות במסך "מייל" (27.12.2026, בקשת בעל העסק). לוגיקה טהורה – בלי מסד נתונים ובלי רשת.
// ההגדרות: sec_cfg/mbx_cat { L:[{ id, n (שם), s ('inv' | 'promo' – זיהוי לבד; אין = לפי שולחים בלבד) }], R:[{ a ('x@y.com' או '@y.com'), c:[מזהי קטגוריות], ni (בלי זיהוי חשבונית לבד) }] }.
// שינוי של מייל אחד בלבד: mbxco/{box_thread} { c:[…], x (ריק בכוונה – "למיון"), k:['box|cat'] }.
// הסדר: שינוי ידני למייל ← ספאם ← כלל לשולח (כתובת מדויקת, ואז דומיין) + "חשבונית" לפי הנושא (מופיע בשתיהן) ← פרסומת לפי Gmail ← "למיון".
// החיפוש ב-Gmail (queries) מביא מועמדים בלבד – הקובע הוא catsOf, כך שמייל אף פעם לא "נופל" בין הקטגוריות.
const G = require('./sec-google');

const MAX_CATS = 60, MAX_RULES = 3000, NAME_MAX = 40, UNS = '_';
const CID = /^[a-z][a-z0-9]{1,20}$/;
const DEF = Object.freeze({ L: [{ id: 'inv', n: 'חשבוניות וקבלות', s: 'inv' }, { id: 'promo', n: 'פרסומות וספאם', s: 'promo' }, { id: 'ali', n: 'אלי אקספרס' }], R: [{ a: '@aliexpress.com', c: ['ali'] }] });
const HE = ['חשבונית', 'חשבוניות', 'קבלה', 'קבלות'].flatMap((w) => ['', 'ה', 'ו'].map((p) => p + w)).concat(['לחשבונית', 'בחשבונית']);
const WORDS = HE.concat(['invoice', 'invoices', 'receipt', 'receipts']), PHR = ['חשבון עסקה', 'תעודת זיכוי'];
const WSET = new Set(WORDS);
// ספקי מייל ציבוריים: אי אפשר לקבוע כלל ל"כל המיילים מהחברה"
const PUB = new Set(('gmail.com googlemail.com hotmail.com hotmail.co.il outlook.com outlook.co.il live.com msn.com yahoo.com yahoo.co.il ymail.com walla.com walla.co.il icloud.com me.com mac.com aol.com proton.me protonmail.com ' +
  'gmx.com mail.com mail.ru yandex.com yandex.ru zoho.com qq.com 163.com 126.com 012.net.il 013.net 013.net.il netvision.net.il bezeqint.net zahav.net.il barak.net.il inter.net.il smile.net.il neto.net.il okmail.co.il nana10.co.il 017.net.il').split(' '));

const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[\u0591-\u05c7]/g, '').replace(/[^0-9a-z\u05d0-\u05ea]+/g, ' ').trim();
const isInv = (subj) => { const s = norm(subj); return s.split(' ').some((w) => WSET.has(w)) || PHR.some((p) => (' ' + s + ' ').includes(' ' + p + ' ')); };
// הדומיין של החברה: news.shop.co.il → shop.co.il
function domOf(a) {
  const p = String(a || '').split('@').pop().toLowerCase().split('.');
  const n = p.length > 2 && p[p.length - 1].length === 2 && /^(co|com|org|net|ac|gov|muni|edu|k12|idf)$/.test(p[p.length - 2]) ? 3 : 2;
  return p.slice(-n).join('.');
}
// 'x@y.com' / '@y.com' → מפתח כלל תקין, או ''
function keyOf(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase();
  if (s.length > 200 || /["'{}()\s\\]/.test(s)) return '';
  if (s.startsWith('@')) { const d = s.slice(1); return G.addrOf('a@' + d) && !PUB.has(d) && d === domOf(d) ? s : ''; }
  return G.addrOf(s);
}
const nm = (v) => G.clean(String(v == null ? '' : v), NAME_MAX).replace(/\s+/g, ' ').trim();

function cfgOf(s) {
  const d = s && s.exists ? s.data() || {} : DEF, seen = new Set(), L = [], R = [];
  for (const c of Array.isArray(d.L) ? d.L : []) if (c && CID.test(c.id) && nm(c.n) && !seen.has(c.id) && L.length < MAX_CATS) { seen.add(c.id); L.push(Object.assign({ id: c.id, n: nm(c.n) }, c.s === 'inv' || c.s === 'promo' ? { s: c.s } : {})); }
  const ks = new Set();
  for (const r of Array.isArray(d.R) ? d.R : []) { const a = keyOf(r && r.a), c = r && Array.isArray(r.c) ? r.c.filter((i) => seen.has(i)) : []; if (a && !ks.has(a) && (c.length || r.ni)) { ks.add(a); R.push(Object.assign({ a, c }, r.ni ? { ni: true } : {})); } }
  const m = new Map(R.map((r) => [r.a, r]));
  return { L, R, m, inv: (L.find((c) => c.s === 'inv') || {}).id || '', promo: (L.find((c) => c.s === 'promo') || {}).id || '', ids: seen };
}
function ruleOf(cfg, a) {
  if (cfg.m.has(a)) return cfg.m.get(a);
  const p = String(a).split('@').pop().split('.');
  for (let i = 0; i < p.length - 1; i++) { const r = cfg.m.get('@' + p.slice(i).join('.')); if (r) return r; }
  return null;
}
// שרשור Gmail (metadata / full) → מה שצריך למיון. dec – פענוח כותרת, addrs – פענוח כתובות (lib/mbx-mail.js)
function factsOf(th, me, h) {
  const M = (Array.isArray(th && th.messages) ? th.messages : []).filter((m) => m && !(m.labelIds || []).includes('DRAFT') && !(m.labelIds || []).includes('TRASH'));
  const fr = [], subj = []; let spam = false, promo = false, inbox = false;
  for (const m of M) {
    const lb = m.labelIds || [], a = (h.addrs(h.hdr(m.payload, 'from'))[0] || {}).a || '';
    if (lb.includes('SPAM')) spam = true; if (lb.includes('CATEGORY_PROMOTIONS')) promo = true; if (lb.includes('INBOX')) inbox = true;
    if (a && a !== me && !lb.includes('SENT') && !fr.includes(a)) fr.push(a);
    subj.push(h.dec(h.hdr(m.payload, 'subject')));
  }
  return { n: M.length, fr, inv: subj.some(isInv), spam, promo, inbox };
}
// → { c:[מזהי קטגוריות לפי הסדר], m (נקבע ידנית למייל הזה) }. ריק = "למיון"
function catsOf(f, cfg, ov) {
  if (ov) { const c = (Array.isArray(ov.c) ? ov.c : []).filter((i) => cfg.ids.has(i)); if (c.length || ov.x) return { c, m: true }; }
  if (f.spam) return { c: cfg.promo ? [cfg.promo] : [] };
  const s = new Set(); let ni = false;
  for (const a of f.fr) { const r = ruleOf(cfg, a); if (r) { r.c.forEach((i) => s.add(i)); if (r.ni) ni = true; } }
  if (f.inv && !ni && cfg.inv) s.add(cfg.inv);
  if (!s.size && f.promo && cfg.promo) s.add(cfg.promo);
  return { c: cfg.L.map((x) => x.id).filter((i) => s.has(i)) };
}
// שאילתות Gmail לקטגוריה: [{ q, spam }]. רשימה ארוכה של שולחים מתחלקת לכמה שאילתות
function queries(cfg, id) {
  const cat = cfg.L.find((c) => c.id === id); if (!cat) return [];
  const T = cfg.R.filter((r) => r.c.includes(id)).map((r) => 'from:' + r.a.replace(/^@/, ''));
  if (cat.s === 'inv') T.unshift(...WORDS.map((w) => 'subject:' + w), ...PHR.map((p) => 'subject:"' + p + '"'));
  if (cat.s === 'promo') T.unshift('category:promotions', 'in:spam');
  const out = []; let cur = [], n = 0;
  for (const t of T) { if (n + t.length > 1300) { out.push(cur); cur = []; n = 0; } cur.push(t); n += t.length + 1; }
  if (cur.length) out.push(cur);
  return out.map((L, i) => { const sp = cat.s === 'promo' && !i; return { q: '{' + L.join(' ') + '}' + (sp ? ' -in:trash' : ''), spam: sp }; });
}
// שינוי כלל לשולח / לחברה. auto – המייל הזה זוהה לבד כחשבונית: "חשבוניות" שסומנה לצד קטגוריה אחרת נשארת זיהוי לפי נושא, ולא הופכת לכלל לכל המיילים של השולח
function setRule(cfg, a, cats, auto) {
  const old = cfg.m.get(a) || ruleOf(cfg, a), c0 = cfg.L.map((x) => x.id).filter((i) => cats.includes(i)), inv = cfg.inv;
  const ni = !!(inv && auto && !c0.includes(inv)) || !!(old && old.ni && !c0.includes(inv));
  const c = auto && inv && c0.length > 1 && !(old && old.c.includes(inv)) ? c0.filter((i) => i !== inv) : c0;
  return cfg.R.filter((r) => r.a !== a).concat(c.length || ni ? [Object.assign({ a, c }, ni ? { ni: true } : {})] : []);
}

module.exports = { DEF, UNS, CID, MAX_CATS, MAX_RULES, PUB, cfgOf, ruleOf, factsOf, catsOf, queries, setRule, keyOf, domOf, isInv, nm };
