'use strict';
// "תטפלי בזה" (29.11.2026, שלב 2): לוגיקה טהורה – בלי מסד ובלי רשת. המזכירה מטפלת בבקשת לקוח מהמייל לפי תוכנית צעדים.
//   cleanPlan(steps, ctx) – אימות תוכנית הצעדים מרשימה סגורה (STEPS). כל צעד לא מוכר / ארגומנט לא מוכר / כתובת יעד שלא מהכרטיס או מהשולח המאומת
//                           → התוכנית כולה נדחית (ok:false + errs). תוכן המייל הוא מידע בלבד – לא קובע צעדים, נמען או סוג מסמך.
//   docPick(facts, st)    – איזה מסמך: inv / ir / rc נקבע כאן בקוד (לא במודל), לפי העובדות שהמודל חילץ ולפי החשבוניות הפתוחות של הלקוח.
//                           st.force='rc' – המנהל כתב במפורש "קבלה" (docWant): שולם בלי חשבונית פתוחה → קבלה בלבד (only) ולא חשבונית מס קבלה.
//                           כל ספק → { ask } – שאלה למנהל. מסמך מעל סף מספר הקצאה – תמיד למנהל (alq), גם בלחיצה.
//   autoNo(x)             – למה לא לבצע לבד לפי כלל לקוח (רשימת סיבות; ריקה = מותר). החלטות סבב 2: בלי תקרת סכום; לבד רק במצב רשמי;
//                           מסמך שדורש מספר הקצאה – לא לבד.
//   ruleMatch / ruleFor   – התאמת כתובת השולח לכלל לקוח: לפי הכתובות שבכלל וגם לפי כרטיס הלקוח (mail, cts[].mail). לקוח שהועבר (mv) / חסום (blk) – לא.
// סכומים פנימיים באגורות (שלמים), כמו בספר המסמכים (lib/ar-doc.js).

const STEPS = Object.freeze(['reply', 'askCust', 'askMgr', 'cust', 'doc', 'send', 'done', 'form', 'fsend', 'web']); // form / fsend – מילוי טופס מצורף ושליחתו בשרשור (מילוי טפסים, שלב 4); web – שליחת טופס באתר (W2)
const FSEND_MAX = 2000;
const ATT_I_MAX = 19; // קובץ מצורף לפי מיקום ברשימת הקבצים של המייל (עד 20 – sec-google bodyOf)
const DOC_T = Object.freeze(['inv', 'ir', 'rc']);
const PAYM = Object.freeze(['cash', 'transfer', 'chq', 'card', 'other']); // = lib/ar-doc.js PAYM
const NEED = Object.freeze(['vat', 'name', 'addr', 'phone', 'mail', 'city', 'amt', 'other']);
const STEPS_MAX = 10; // בלי הקבלות הנוספות בתוכנית של כמה קבלות
const RC_MAX = 15; // כמה קבלות בתוכנית אחת (28.12.2026: קבלה לכל שורת תשלום במייל)
const TXT_MAX = 5000;
const ASK_MAX = 500;
const LINE_N = 80;
const LINES_MAX = 20;
const AMT_MAX = 100000000; // ₪1,000,000 באגורות – כמו ar.js
const DAY_MAX = 20; // מסמכים לבד ביום לעסק (הנחה בתוכנית)
const RULE_DAY_MAX = 3; // מסמכים לבד ביום לכלל (הנחה בתוכנית)
const EMAIL_RE = /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;
const LONG_NUM = /\d{8,}/;
const CTRL = /[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// ---------- עזר ----------
// טקסט נקי: בלי תווי בקרה וכיווניות, שורות אחידות, חיתוך רווחים. מחזיר null אם לא טקסט / ארוך מדי / (noNum) עם 8+ ספרות ברצף
function cleanTxt(v, max, o) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\r\n?/g, '\n').replace(CTRL, '').trim();
  if (s.length > max) return null;
  if (o && o.noNum && LONG_NUM.test(s)) return null;
  return s;
}
function mailNorm(v) {
  if (typeof v !== 'string') return '';
  const s = v.trim().toLowerCase();
  return s.length <= 254 && EMAIL_RE.test(s) ? s : '';
}
// ₪ → אגורות: חיובי, עד 2 ספרות אחרי הנקודה, עד ₪1,000,000. אחרת null
function agOf(v) {
  if (!isNum(v) || v <= 0) return null;
  const a = Math.round(v * 100);
  if (Math.abs(v * 100 - a) > 1e-6 || a > AMT_MAX) return null;
  return a;
}
const only = (o, keys) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => keys.includes(k));

// ---------- cleanPlan ----------
// ctx: { to:[כתובות מותרות לשליחה – מהכרטיס ומהשולח המאומת בלבד] }
// → { ok:true, steps } | { ok:false, errs:[{ i, why }] }
function cleanStep(s, ctx) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return { why: 'bad-step' };
  if (!only(s, ['k', 'a'])) return { why: 'bad-step' };
  if (!STEPS.includes(s.k)) return { why: 'bad-kind' };
  const a = s.a == null ? {} : s.a;
  if (typeof a !== 'object' || Array.isArray(a)) return { why: 'bad-args' };
  const k = s.k;
  if (k === 'reply' || k === 'askMgr') {
    if (!only(a, ['text'])) return { why: 'bad-args' };
    const text = cleanTxt(a.text, k === 'reply' ? TXT_MAX : ASK_MAX);
    if (!text) return { why: 'bad-text' };
    return { step: { k, a: { text } } };
  }
  if (k === 'askCust') {
    if (!only(a, ['text', 'need'])) return { why: 'bad-args' };
    const text = cleanTxt(a.text, TXT_MAX);
    if (!text) return { why: 'bad-text' };
    const need = a.need == null ? [] : a.need;
    if (!Array.isArray(need) || need.length > NEED.length || !need.every((x) => NEED.includes(x)) || new Set(need).size !== need.length) return { why: 'bad-need' };
    return { step: { k, a: { text, need: need.slice() } } };
  }
  if (k === 'cust') {
    if (!only(a, ['card', 'ws'])) return { why: 'bad-args' };
    const c = a.card;
    if (!only(c, ['bn', 'vat', 'ct', 'phone', 'mail', 'city', 'st'])) return { why: 'bad-card' };
    const card = {};
    const L = { bn: 120, ct: 60, city: 60, st: 120 };
    for (const [f, n] of Object.entries(L)) {
      if (c[f] == null || c[f] === '') continue;
      const t = cleanTxt(c[f], n, { noNum: true });
      if (t == null) return { why: 'bad-card' };
      if (t) card[f] = t;
    }
    if (c.vat != null && c.vat !== '') { if (typeof c.vat !== 'string' || !/^\d{5,9}$/.test(c.vat.trim())) return { why: 'bad-card' }; card.vat = c.vat.trim(); }
    if (c.phone != null && c.phone !== '') { const p = typeof c.phone === 'string' ? c.phone.replace(/[\s-]/g, '') : ''; if (!/^\+?\d{9,15}$/.test(p)) return { why: 'bad-card' }; card.phone = p; }
    if (c.mail != null && c.mail !== '') { const m = mailNorm(c.mail); if (!m) return { why: 'bad-card' }; card.mail = m; }
    if (!card.bn && !card.ct) return { why: 'bad-card' }; // צריך שם (עסקי או איש קשר)
    if (a.ws != null && typeof a.ws !== 'boolean') return { why: 'bad-args' };
    return { step: { k, a: Object.assign({ card }, a.ws != null ? { ws: a.ws } : {}) } };
  }
  if (k === 'doc') {
    if (!only(a, ['t', 'lines', 'amt', 'vm', 'pay', 'billTo', 'd'])) return { why: 'bad-args' };
    if (!DOC_T.includes(a.t)) return { why: 'bad-doc-t' };
    if (a.vm !== 'inc' && a.vm !== 'ex') return { why: 'bad-vm' };
    const out = { t: a.t, vm: a.vm };
    if (a.t === 'rc') {
      if (a.lines != null) return { why: 'bad-args' };
      if (agOf(a.amt) == null) return { why: 'bad-amt' };
      out.amt = a.amt;
      if (a.d != null && a.d !== '') { if (!ymdOk(a.d)) return { why: 'bad-date' }; out.d = a.d; } // תאריך התשלום (ההערה על הקבלה), לא תאריך המסמך
    } else {
      if (a.d != null) return { why: 'bad-args' };
      if (a.amt != null) return { why: 'bad-args' };
      if (!Array.isArray(a.lines) || !a.lines.length || a.lines.length > LINES_MAX) return { why: 'bad-lines' };
      out.lines = [];
      for (const l of a.lines) {
        if (!only(l, ['n', 'q', 'p'])) return { why: 'bad-lines' };
        const n = cleanTxt(l.n, LINE_N, { noNum: true });
        if (!n) return { why: 'bad-lines' };
        if (!isNum(l.q) || l.q <= 0 || l.q > 100000 || Math.abs(l.q * 1000 - Math.round(l.q * 1000)) > 1e-6) return { why: 'bad-lines' };
        if (agOf(l.p) == null) return { why: 'bad-amt' };
        out.lines.push({ n, q: l.q, p: l.p });
      }
    }
    if (a.t === 'inv') { if (a.pay != null) return { why: 'bad-pay' }; } else {
      const p = a.pay;
      if (!only(p, ['method', 'conf', 'last4']) || !PAYM.includes(p.method)) return { why: 'bad-pay' };
      if (p.conf != null && p.conf !== '' && (typeof p.conf !== 'string' || !/^[0-9A-Za-z-]{1,20}$/.test(p.conf))) return { why: 'bad-pay' };
      if (p.last4 != null && p.last4 !== '' && (typeof p.last4 !== 'string' || !/^\d{4}$/.test(p.last4))) return { why: 'bad-pay' };
      out.pay = { method: p.method };
      if (p.conf) out.pay.conf = p.conf;
      if (p.last4) out.pay.last4 = p.last4;
    }
    if (a.billTo != null) { const b = billToOf(a.billTo); if (!b) return { why: 'bad-billto' }; out.billTo = b; }
    return { step: { k, a: out } };
  }
  if (k === 'send') {
    if (!only(a, ['to'])) return { why: 'bad-args' };
    const to = mailNorm(a.to);
    const ok = (Array.isArray(ctx.to) ? ctx.to : []).map(mailNorm).filter(Boolean);
    if (!to || !ok.includes(to)) return { why: 'bad-to' }; // לעולם לא כתובת מגוף המייל
    return { step: { k, a: { to } } };
  }
  if (k === 'form' && a.src && a.src.t === 'url') { // טופס באתר (W1/W2): רק הקישור שהשרת בחר מגוף המייל (ctx.urls), לא כתובת מהמודל / מהעריכה
    if (!only(a, ['src']) || !only(a.src, ['t', 'u']) || typeof a.src.u !== 'string' || !(Array.isArray(ctx.urls) ? ctx.urls : []).includes(a.src.u)) return { why: 'bad-src' };
    return { step: { k, a: { src: { t: 'url', u: a.src.u } } } };
  }
  if (k === 'web') { if (Object.keys(a).length) return { why: 'bad-args' }; return { step: { k, a: {} } }; }
  if (k === 'form') { // קובץ מצורף. איזה קובץ – נקבע בקוד (pickAtt / pickForm), לא במודל
    if (!only(a, ['src']) || !only(a.src, ['t', 'i']) || a.src.t !== 'att' || !Number.isInteger(a.src.i) || a.src.i < 0 || a.src.i > ATT_I_MAX) return { why: 'bad-src' };
    return { step: { k, a: { src: { t: 'att', i: a.src.i } } } };
  }
  if (k === 'fsend') {
    if (!only(a, ['text', 'to'])) return { why: 'bad-args' };
    const text = cleanTxt(a.text, FSEND_MAX);
    if (!text) return { why: 'bad-text' };
    const to = mailNorm(a.to);
    const ok = (Array.isArray(ctx.to) ? ctx.to : []).map(mailNorm).filter(Boolean);
    if (!to || !ok.includes(to)) return { why: 'bad-to' }; // יעד רק מהרשימה שהשרת חישב – לעולם לא כתובת מהטופס / מגוף המייל
    return { step: { k, a: { text, to } } };
  }
  // done
  if (Object.keys(a).length) return { why: 'bad-args' };
  return { step: { k, a: {} } };
}
function cleanPlan(steps, ctx) {
  ctx = ctx || {};
  if (!Array.isArray(steps) || !steps.length) return { ok: false, errs: [{ i: -1, why: 'no-steps' }] };
  const nDoc = steps.filter((s) => s && s.k === 'doc').length;
  if (nDoc > RC_MAX || steps.length - Math.max(0, nDoc - 1) > STEPS_MAX) return { ok: false, errs: [{ i: -1, why: 'too-many' }] };
  const out = [], errs = [];
  steps.forEach((s, i) => { const r = cleanStep(s, ctx); if (r.why) errs.push({ i, why: r.why }); else out.push(r.step); });
  if (!errs.length) {
    const cnt = (k) => out.filter((s) => s.k === k).length;
    if (cnt('doc') > 1 && out.some((s) => s.k === 'doc' && s.a.t !== 'rc')) errs.push({ i: -1, why: 'two-docs' }); // כמה מסמכים – רק קבלות
    if (cnt('cust') > 1) errs.push({ i: -1, why: 'two-cust' });
    if (cnt('done') > 1) errs.push({ i: -1, why: 'two-done' });
    if (cnt('form') > 1) errs.push({ i: -1, why: 'two-forms' });
    if (cnt('fsend') > 1) errs.push({ i: -1, why: 'two-fsend' });
    const fi = out.findIndex((s) => s.k === 'form'), fs = out.findIndex((s) => s.k === 'fsend');
    if (fs >= 0 && (fi < 0 || fs < fi)) errs.push({ i: fs, why: 'fsend-no-form' }); // שליחה רק של טופס שמולא לפני כן
    const wi = out.findIndex((s) => s.k === 'web'), isUrl = fi >= 0 && out[fi].a.src.t === 'url';
    if (cnt('web') > 1) errs.push({ i: -1, why: 'two-web' });
    if (wi >= 0 && (!isUrl || wi < fi)) errs.push({ i: wi, why: 'web-no-form' }); // שליחה באתר רק לטופס אתר שמולא לפני כן
    if (fs >= 0 && isUrl) errs.push({ i: fs, why: 'fsend-web' }); // טופס אתר לא נשלח כקובץ במייל
    const di = out.findIndex((s) => s.k === 'doc'), dl = out.map((s) => s.k).lastIndexOf('doc'), si = out.findIndex((s) => s.k === 'send'), ci = out.findIndex((s) => s.k === 'cust');
    if (si >= 0 && (di < 0 || si < dl)) errs.push({ i: si, why: 'send-no-doc' }); // שליחה רק של מסמך שהופק לפני כן
    if (ci >= 0 && di >= 0 && ci > di) errs.push({ i: ci, why: 'cust-after-doc' });
    const dn = out.findIndex((s) => s.k === 'done');
    if (dn >= 0 && dn !== out.length - 1) errs.push({ i: dn, why: 'done-not-last' });
  }
  return errs.length ? { ok: false, errs } : { ok: true, steps: out };
}

// ---------- docPick ----------
// facts (מהמודל): { paid:boolean, amt:₪|null, method?, ref?:מספר חשבונית שהלקוח מזכיר, want:'inv'|'rc'|'ir'|'?', lang?:'he'|... }
// st (מהמסד, בקוד): { open:[{ id, no, open:אגורות }] – חשבוניות חובה פתוחות של הלקוח (inv / חוב מיובא), bt:'osek'|'co'|'patur',
//                    ws:לקוח עסקי, amin:₪ סף מספר הקצאה (arcfg/off.amin), rate:% מע"מ }
// → { t, amt:אגורות, vm:'inc', alloc?:[{inv, amt}], method? } | { ask:<סיבה>, q:<שאלה למנהל> }
const Q = Object.freeze({
  lang: 'המייל לא בעברית – מה לעשות?',
  patur: 'העסק רשום כעוסק פטור – אין חשבונית מס. איזה מסמך להפיק?',
  'no-amt': 'לא מצאתי במייל סכום ברור. על איזה סכום להפיק?',
  'ref-unknown': 'הלקוח מזכיר חשבונית שלא מצאתי פתוחה אצלו. מה לעשות?',
  'amt-mismatch': 'הסכום ששולם לא תואם ליתרה של אף חשבונית פתוחה. להפיק קבלה על חלק, או חשבונית מס קבלה חדשה?',
  'multi-match': 'יש כמה חשבוניות פתוחות באותו סכום. לאיזו לשייך את התשלום?',
  'multi-sum': 'הסכום מתאים לכמה חשבוניות פתוחות יחד. לשייך את התשלום לכולן?',
  alloc: 'לקוח עסקי מעל סף מספר ההקצאה – צריך מספר הקצאה מרשות המסים. הקלידו אותו כדי להפיק',
  'rows-ir': 'אני יודעת להפיק ממייל אחד כמה קבלות, אבל לא כמה חשבוניות מס. להפיק קבלות בלבד? כתבו "קבלות"',
  'rows-kind': 'יש במייל כמה תשלומים, ואין חשבוניות פתוחות שמתאימות לכולם. להפיק קבלה נפרדת לכל תשלום, בלי חשבונית מס? כתבו "קבלות"',
  'rows-open': 'ללקוח יש חשבוניות פתוחות שהסכומים שלהן לא תואמים לתשלומים. לרשום את התשלומים שלא תואמים כזכות, בלי לסגור חשבוניות? כתבו "כזכות". כדי לשייך לחשבונית – הפיקו את הקבלה מכרטיס הלקוח',
  unclear: 'לא ברור מה הלקוח מבקש – חשבונית לתשלום, או שכבר שילם?',
});
const ask = (why) => ({ ask: why, q: Q[why] });
function allocNeed(st, a) {
  if (!st.ws || !isNum(st.amin) || st.amin <= 0) return false;
  const r = isNum(st.rate) && st.rate >= 0 ? st.rate : 18;
  const net = Math.round(a * 100 / (100 + r)); // הסכום מהמייל = כולל מע"מ
  return net > Math.round(st.amin * 100);
}
// 23.12.2026 (בקשת בעל העסק: "כתבתי לה לא חשבונית מס, רק קבלה"): סוג המסמך שהמנהל כתב במפורש, מהטקסטים שלו בלבד (הוראה, תשובות, דיוקים) – האחרון קובע.
// הנוסח האוטומטי של הכפתור ("הלקוח מבקש קבלה. להכין אותה…") הוא מה שהלקוח ביקש, לא החלטה של המנהל – לא נספר. לא ברור → ''
const BTN_NOTE = /הלקוח מבקש (?:חשבונית מס קבלה|חשבונית|קבלה)\. להכין אותה ולשלוח לו/g;
const INV_W = 'חשבוני(?:ת|ות)(?:\\s+מס)?'; // גם ברבים (28.12.2026): "קבלות", "חשבוניות"
const RC_W = 'קבל(?:ה|ות)';
const IR_W = INV_W + '\\s*(?:[/+־–-]\\s*|ו)?' + RC_W;
const NEG_RE = new RegExp('(?:^|[^א-ת])(?:ולא|לא|ללא|בלי|במקום)\\s+(?:(?:את|עם|על|רק|להפיק|להוציא|לעשות|לשלוח|צריך|רוצה)\\s+)*ה?(?:' + IR_W + '|' + INV_W + '|' + RC_W + ')(?![א-ת])', 'g');
const IR_RE = new RegExp(IR_W + '(?![א-ת])');
const RC_RE = /(?:^|[^א-ת])[ולבה]{0,2}קבל(?:ה|ות)(?![א-ת])/;
function docWant(own) {
  let w = '';
  for (const l of String(own || '').replace(BTN_NOTE, ' ').split('\n')) {
    const t = l.replace(NEG_RE, ' ');
    const inv = /חשבוני(?:ת|ות)/.test(t), rc = RC_RE.test(t);
    if (IR_RE.test(t)) w = 'ir'; else if (inv && !rc) w = 'inv'; else if (rc && !inv) w = 'rc';
  }
  return w;
}
function docPick(facts, st) {
  const f = facts && typeof facts === 'object' ? facts : {};
  st = st && typeof st === 'object' ? st : {};
  if (!facts || typeof facts !== 'object') return ask('unclear');
  if (f.lang !== 'he') return ask('lang'); // ניסוח בשפה אחרת – לא מחליטים לבד
  const onlyRc = st.force === 'rc' && f.paid === true; // המנהל ביקש קבלה בלבד
  if (st.bt === 'patur' && !onlyRc) return ask('patur');
  const a = agOf(f.amt);
  const want = ['inv', 'rc', 'ir'].includes(f.want) ? f.want : '?';
  const method = PAYM.includes(f.method) ? f.method : 'other';
  const invs = (Array.isArray(st.open) ? st.open : []).filter((x) => x && typeof x.id === 'string' && Number.isInteger(x.open) && x.open > 0);
  if (f.paid === true) {
    if (a == null) return ask('no-amt');
    const ref = f.ref != null ? String(f.ref).trim() : '';
    if (ref) {
      const v = invs.find((x) => x.id === ref || String(x.no) === ref);
      if (!v) return ask('ref-unknown');
      if (v.open !== a) return ask('amt-mismatch');
      return { t: 'rc', amt: a, vm: 'inc', method, alloc: [{ inv: v.id, amt: a }] };
    }
    const exact = invs.filter((x) => x.open === a);
    if (exact.length === 1) return { t: 'rc', amt: a, vm: 'inc', method, alloc: [{ inv: exact[0].id, amt: a }] };
    if (exact.length > 1) return ask('multi-match');
    if (invs.length > 1 && invs.reduce((s, x) => s + x.open, 0) === a) return ask('multi-sum');
    if (invs.length) return ask('amt-mismatch'); // יש חוב פתוח בסכום אחר – תשלום חלקי או קנייה חדשה? לא מנחשים
    if (onlyRc) return { t: 'rc', amt: a, vm: 'inc', method, only: true }; // בלי חשבונית לשייך – הסכום נרשם כזכות בכרטיס
    // שילם ומבקש "חשבונית" / "קבלה" / לא ציין – חשבונית מס קבלה (היא גם חשבונית מס וגם קבלה)
    if (allocNeed(st, a)) return ask('alloc');
    return { t: 'ir', amt: a, vm: 'inc', method };
  }
  if (f.paid === false && want === 'inv') {
    if (a == null) return ask('no-amt');
    if (allocNeed(st, a)) return ask('alloc');
    return { t: 'inv', amt: a, vm: 'inc' };
  }
  return ask('unclear');
}

// ---------- כמה תשלומים במייל אחד – קבלה לכל שורה (28.12.2026, בקשת בעל העסק) ----------
// המודל מחזיר facts.pays = [{ amt, d }]; כאן בודקים מול הטקסט: סכום שלא כתוב לא נכנס, תאריך נלקח מהשורה של הסכום, שורת סה"כ לא נספרת
const pad2 = (n) => String(n).padStart(2, '0');
function ymdOk(v) {
  const m = typeof v === 'string' && /^(20\d{2})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const t = new Date(Date.UTC(+m[1], m[2] - 1, +m[3]));
  return t.getUTCMonth() === m[2] - 1 && t.getUTCDate() === +m[3];
}
const DATE_G = /(?<!\d)(?:(20\d{2})-(\d{1,2})-(\d{1,2})|(\d{1,2})[./-](\d{1,2})[./-](20\d{2}|\d{2}))(?!\d)/g;
function datesOf(line) { // יום/חודש/שנה (או ISO) → YYYY-MM-DD
  return [...line.matchAll(DATE_G)].map((m) => (m[1] ? [m[1], m[2], m[3]] : [m[6].length === 2 ? '20' + m[6] : m[6], m[5], m[4]])).map(([y, mo, d]) => y + '-' + pad2(mo) + '-' + pad2(d)).filter(ymdOk);
}
const SHORT_G = /(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/g; // 1/11 בלי שנה
const amtsOf = (line) => (line.replace(DATE_G, ' ').replace(SHORT_G, ' ').match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => Math.round(Number(n.replace(/,/g, '')) * 100)).filter((n) => n > 0);
const TOTAL_RE = /סה["'״׳]{0,2}כ|סך\s*ה?כל|total/i;
// תאריך בלי שנה במייל (1/11, 1.11): השנה של המודל – רק כשהיום והחודש כתובים, והתאריך בשנה האחרונה
function shortHit(line, d) {
  if (!ymdOk(d) || Date.parse(d) > Date.now() + 7 * 864e5 || Date.parse(d) < Date.now() - 366 * 864e5) return false;
  const [, m, y] = d.split('-').map(Number);
  return new RegExp('(?<![\\d.,/])0?' + y + '[./]0?' + m + '(?![\\d/])').test(line);
}
// text – המיילים ומה שהמנהל כתב. → { rows:[{ amt:₪, d? }], lost:[₪ שלא כתובים בטקסט], drop: שורות של המודל שלא נכנסו, n: כמה תשלומים שונים (תאריך + סכום) נראים בטקסט }
function payRows(pays, text) {
  const L = String(text || '').split('\n').map((s) => ({ s, ds: datesOf(s), sh: [...s.replace(DATE_G, ' ').matchAll(SHORT_G)].map((m) => m[0]), as: amtsOf(s), tot: TOTAL_RE.test(s), money: /\d,\d{3}|\.\d{2}(?!\d)|₪|ש["'״׳]{0,2}ח/.test(s.replace(DATE_G, ' ')) }));
  const all = new Set(L.flatMap((x) => x.ds));
  // כמה תשלומים נראים בטקסט (לאזהרה בלבד). שורה עם סכום אחד ושני תאריכים ("חשבונית מיום… שולמה ב…") – תשלום אחד, אלא אם כתוב ברבים או שהמודל מצא כמה
  const uniq = new Set(), many = Array.isArray(pays) && pays.length > 1;
  let pend = ''; // תאריך בשורה משלו, והסכום בשורה שאחריו (תאי טבלה)
  for (const x of L) {
    const ds = [...new Set(x.ds.concat(x.sh))];
    if (ds.length && !x.as.length) pend = ds.length === 1 ? ds[0] : '';
    if (!x.as.length) continue;
    if (x.money && !ds.length && pend && !x.tot) uniq.add(pend + '|' + x.as.join(','));
    pend = '';
    if (!x.money || !ds.length) continue;
    const sums = (x.s.replace(DATE_G, ' ').match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d{2}(?!\d)|\d+(?=\s*(?:₪|ש["'״׳]{0,2}ח))/g) || []).length;
    for (const d of many || sums > 1 || /העברות|תשלומים|תאריכים/.test(x.s) ? ds : ds.slice(0, 1)) uniq.add(d + '|' + x.as.join(','));
  }
  const P = (Array.isArray(pays) ? pays : []).slice(0, 100).map((p) => ({ amt: p && p.amt, d: p && p.d, a: agOf(p && p.amt) })).filter((p) => p.a != null);
  const sum = P.reduce((t, p) => t + p.a, 0);
  // הסכום מופיע בטקסט אך ורק כמספר הראשון אחרי "סה"כ" (בלי לספור תאריכים)
  const onlyTot = (a) => {
    const at = L.filter((x) => x.as.includes(a));
    return at.length > 0 && at.every((x) => { const m = TOTAL_RE.exec(x.s); return !!m && amtsOf(x.s.slice(m.index + m[0].length))[0] === a && !amtsOf(x.s.slice(0, m.index)).includes(a); });
  };
  const rows = [], lost = [], used = {}, seen = new Set();
  let drop = 0;
  for (const p of P) {
    const a = p.a, at = L.filter((x) => x.as.includes(a));
    if (!at.length) { lost.push(p.amt); continue; }
    // סה"כ = סכום כל השאר, וכתוב רק אחרי המילה "סה"כ" – לא תשלום. כשגם כל השאר כתובים כך ("01/11 סה"כ 1,000" בכל שורה) – תשלומים רגילים
    if (P.length > 2 && a * 2 === sum && onlyTot(a) && !P.every((x) => onlyTot(x.a))) continue;
    if (at.every((x) => x.tot && !x.ds.length && !x.sh.length && x.as.length === 1)) { drop++; continue; } // שורת סה"כ בלבד
    const near = [...new Set(at.flatMap((x) => x.ds))];
    const d = near.includes(p.d) ? p.d : near.length === 1 && !seen.has(a + '|' + near[0]) ? near[0]
      : all.has(p.d) || (at.some((x) => x.sh.length || !near.length) && L.some((x) => shortHit(x.s, p.d))) ? p.d : '';
    const times = at.reduce((t, x) => t + x.as.filter((v) => v === a).length, 0);
    used[a] = (used[a] || 0) + 1;
    // אותו סכום יותר פעמים ממה שכתוב – רק כשלכל פעם תאריך אחר שכתוב במייל ("4 העברות של 500 בתאריכים…")
    if (used[a] > times && (!d || seen.has(a + '|' + d))) { drop++; continue; }
    seen.add(a + '|' + d);
    rows.push(Object.assign({ amt: p.amt }, d ? { d } : {}));
  }
  return { rows, lost, drop, n: uniq.size };
}
// סוג המסמך והשיוך לכל שורה. חשבונית פתוחה בדיוק בסכום → משויכת; השאר – קבלה בלבד (זכות) רק כשהמנהל ביקש קבלות.
// st כמו ב-docPick, ובנוסף credit – המנהל כתב "כזכות". → { t:'rc', only, rows:[{ amt:אגורות, alloc:[{inv, amt}] }] } | { ask, q }
function docPickRows(rows, facts, st) {
  const f = facts || {};
  st = st || {};
  if (f.lang !== 'he') return ask('lang');
  if (st.force === 'ir' || st.force === 'inv') return ask('rows-ir');
  if (st.bt === 'patur' && st.force !== 'rc') return ask('patur');
  let left = (Array.isArray(st.open) ? st.open : []).filter((x) => x && typeof x.id === 'string' && Number.isInteger(x.open) && x.open > 0);
  const out = [], ags = rows.map((r) => agOf(r.amt));
  for (const a of ags) {
    const ex = left.filter((x) => x.open === a);
    const amb = ex.length > ags.filter((v) => v === a).length - out.filter((o) => o.amt === a).length;
    if (amb && !st.credit) return ask('multi-match');
    const v = amb ? null : ex[0]; // כמה מתאימות והמנהל כתב "כזכות" – לא מנחשים לאיזו
    if (v) left = left.filter((x) => x !== v);
    out.push({ amt: a, alloc: v ? [{ inv: v.id, amt: a }] : [] });
  }
  const un = out.some((o) => !o.alloc.length);
  if (un && st.force !== 'rc') return ask('rows-kind');
  if (un && left.length && !st.credit) return ask('rows-open');
  return { t: 'rc', only: un, rows: out };
}
const wantCredit = (own) => String(own || '').split('\n').some((l) => /(?:^|[^א-ת])כזכות(?![א-ת])/.test(l) && !/(?:^|[^א-ת])(?:לא|בלי)\s+(?:לרשום\s+)?כזכות/.test(l));
// קבלות / חשבוניות מס קבלה שכבר קיימות ללקוח באותו סכום: כל מסמך קיים "מכסה" שורה אחת. מסמך שהופק יותר משבוע לפני התשלום – לא אותו תשלום
// docs: [{ id, no, d, gross }] → [{ i: מיקום השורה, id, no, d }]
function rowDups(rows, docs) {
  const free = (docs || []).slice(), out = [];
  rows.forEach((r, i) => {
    const lim = r.d ? new Date(Date.parse(r.d) - 7 * 864e5).toISOString().slice(0, 10) : '';
    const k = free.findIndex((x) => x.gross === agOf(r.amt) && String(x.d || '') >= lim);
    if (k >= 0) { const x = free.splice(k, 1)[0]; out.push({ i, id: x.id, no: x.no, d: x.d }); }
  });
  return out;
}
// תשובת המנהל לשאלה על קבלות קיימות: 'skip' / 'all' / '' (לא ברור – שואלים שוב)
function dupAns(a) {
  // שלילה ("לא להפיק הכל", "לא לדלג") – לא נחשבת כמילה עצמה
  const s = String(a || '').replace(/(?<![א-ת])(?:לא|אל|בלי|אין)\s+(?:\S+\s+){0,3}?\S*(?:הכל|הכול|כולן|כולם|דלג|בכל\s+זאת)\S*/g, ' ');
  const sk = /דלג|רק\s+(?:את\s+)?(?:מה\s+)?ש?ה?חסר/.test(s), al = /(?:להפיק|תפיקי|הפיקי)\s+(?:את\s+)?(?:הכל|הכול|כולן|כולם)|בכל זאת|^\s*(?:הכל|הכול|כולן|כולם)[\s.!]*$/.test(s);
  return sk && !al ? 'skip' : al && !sk ? 'all' : '';
}

// ---------- autoNo ----------
// x: { stop, save, auth, sus, instr, hum, old, ownerOk, perm:'auto'|..., rule:{on, mode, t}, pick, off:רשמי, dupMail, dup7, dayN, ruleDayN, newCust }
// → מערך סיבות (ריק = מותר לבצע לבד). בלי תקרת סכום (החלטת סבב 2).
function autoNo(x) {
  x = x || {};
  const r = x.rule || {};
  const out = [];
  if (x.stop) out.push('stop');
  if (x.save) out.push('save');
  if (x.auth !== true) out.push('not-auth');
  if (x.sus) out.push('sus');
  if (x.instr) out.push('instr');
  if (x.hum !== true) out.push('not-human');
  if (x.old) out.push('old');
  if (r.on !== true) out.push('rule-off');
  if (r.mode !== 'auto') out.push('offer');
  if (x.ownerOk !== true) out.push('owner');
  if (x.perm !== 'auto') out.push('perm');
  if (x.off !== true) out.push('draft'); // לבד רק במצב רשמי (החלטת סבב 2)
  const p = x.pick || {};
  if (!p.t || p.ask) out.push(p.ask === 'alloc' ? 'alloc' : 'pick');
  else if (r.t && r.t !== 'auto' && r.t !== p.t) out.push('rule-t');
  if (x.dupMail) out.push('dup-mail');
  if (x.dup7) out.push('dup-7d');
  if (Number.isInteger(x.dayN) && x.dayN >= DAY_MAX) out.push('day-cap');
  if (Number.isInteger(x.ruleDayN) && x.ruleDayN >= RULE_DAY_MAX) out.push('rule-day-cap');
  return out;
}

// ---------- התאמת כלל לקוח ----------
// כתובות הכרטיס: mail + cts[].mail (באותיות קטנות)
// 1.12.2026: "על שם" חד-פעמי במסמך (כמו billToOf ב-ar.js): שם חובה (עד 120), ח.פ / ע.מ 9 ספרות (לא חובה), כתובת עד 160. לא תקין → null
function billToOf(v) {
  if (!only(v, ['name', 'bn', 'addr'])) return null;
  const name = cleanTxt(typeof v.name === 'string' ? v.name.replace(/\s+/g, ' ') : v.name, 120);
  if (!name) return null;
  const bn = v.bn == null || v.bn === '' ? '' : typeof v.bn === 'string' ? v.bn.replace(/[\s-]/g, '') : null;
  if (bn == null || (bn && !/^\d{9}$/.test(bn))) return null;
  const addr = v.addr == null || v.addr === '' ? '' : cleanTxt(typeof v.addr === 'string' ? v.addr.replace(/\s+/g, ' ') : v.addr, 160);
  if (addr == null) return null;
  return { name, bn, addr };
}
// 1.12.2026 (זיהוי לקוח לפי מייל): כל הכתובות שבכרטיס – mail (גם כמה כתובות בשדה אחד, מופרדות בפסיק / נקודה-פסיק / רווח, ובכל רישיות),
// אנשי קשר (cts[].mail), והערך המקורי של מייל שסומן "לא תקין" בייבוא (bml – לרוב כמה כתובות בשדה אחד). רק לזיהוי ולבדיקת יעד – הכרטיס לא משתנה
const ADDR_G = /[^\s@<>"',;:()[\]]{1,64}@[^\s@<>"',;:()[\]]+\.[^\s@<>"',;:()[\]]{2,}/g;
function custMails(card) {
  if (!card || typeof card !== 'object') return [];
  const raw = [card.mail, card.bml].concat(Array.isArray(card.cts) ? card.cts.map((c) => c && c.mail) : []);
  const L = [];
  for (const r of raw) for (const m of (typeof r === 'string' ? r.match(ADDR_G) || [] : [])) { const n = mailNorm(m.replace(/^mailto:/i, '').replace(/\.+$/, '')); if (n) L.push(n); }
  return [...new Set(L)];
}
// שם לקוח לחיפוש: בלי ניקוד, גרשיים ופיסוק, אותיות סופיות → רגילות, בלי "בע"מ" / ltd, רווחים אחידים
const FIN_L = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
function nameNorm(v) {
  return String(v || '').normalize('NFKC').toLowerCase().replace(/[֑-ׇ]/g, '').replace(/בע["'״׳]?מ/g, ' ').replace(/[ךםןףץ]/g, (c) => FIN_L[c])
    .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(ltd|inc|llc)\b/g, ' ').replace(/\s+/g, ' ').trim();
}
function cardMails(card) {
  if (!card || typeof card !== 'object') return [];
  const L = [card.mail].concat(Array.isArray(card.cts) ? card.cts.map((c) => c && c.mail) : []);
  return [...new Set(L.map(mailNorm).filter(Boolean))];
}
// rule: { cust, mails[], on }, card: הכרטיס העדכני (נקרא מחדש). כתובת השולח ∈ כתובות הכלל או ∈ כתובות הכרטיס; הכרטיס קיים, לא הועבר ולא חסום
function ruleMatch(from, rule, card) {
  const m = mailNorm(from);
  if (!m || !rule || rule.on !== true) return false;
  if (!card || typeof card !== 'object' || card.mv || card.blk === true) return false;
  const rm = (Array.isArray(rule.mails) ? rule.mails : []).map(mailNorm).filter(Boolean);
  return rm.includes(m) || cardMails(card).includes(m);
}
// rules: [{ id, cust, mails, on }], cards: { [custId]: card }. בדיוק כלל אחד מתאים → הכלל; אף אחד או כמה (לקוחות שונים) → null (לא מנחשים)
function ruleFor(from, rules, cards) {
  const hit = (Array.isArray(rules) ? rules : []).filter((r) => r && ruleMatch(from, r, cards && cards[r.cust]));
  return hit.length === 1 ? hit[0] : null;
}

module.exports = { RC_MAX, ymdOk, payRows, docPickRows, wantCredit, rowDups, dupAns, billToOf, custMails, nameNorm, STEPS, DOC_T, NEED, PAYM, Q, DAY_MAX, RULE_DAY_MAX, cleanTxt, mailNorm, agOf, cleanPlan, docWant, docPick, allocNeed, autoNo, cardMails, ruleMatch, ruleFor };
