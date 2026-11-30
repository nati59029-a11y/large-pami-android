// תוסף כספית – מריץ צעדי מסך (selectors.json) בתוך הלשונית של כספית, בעולם המבודד של התוסף (לא נגיש לדף).
// סט צעדים קבוע בלבד: nav | waitFor | click | select | setDate | setFile | text. אין הרצת קוד מהקובץ.
// אפשרויות צעד: safe (מבוצע גם בהיכרות; 0.1.11 – אף פעם לא על רכיב עם מילת שמירה/מחיקה/הפקה/טעינה, ראו denied), stop (רכיב חסר עוצר גם בהיכרות), at (קידומת hash נדרשת), check (תיבת סימון – רק אם לא מסומנת).
// מטרה (t): { css, text, textAny:[], aria, tag, nth, hidden, alt:{מטרה חלופית} } (hidden: גם רכיב מוסתר – רק לשדה קובץ) – קודם css/aria, אחר כך טקסט מדויק, ואז טקסט מוכל. רק רכיבים גלויים.
// מצב probe (היכרות): מבצע רק nav וצעדים שמסומנים safe; צעד submit לעולם לא מבוצע; מדווח לכל צעד אם נמצא.
// לעולם לא ממלא סיסמה או שם משתמש: setDate/setFile מסרבים לשדות סיסמה, ואין צעד "הקלדה" כללי.
(function (root) {
'use strict';
const OPS = new Set(['nav', 'waitFor', 'click', 'select', 'setDate', 'setFile', 'text', 'queue', 'queueGone', 'queueEmpty', 'histMark']);
const CLICKABLE = 'button,a,[role=button],[role=menuitem],[role=tab],[role=option],li,input[type=button],input[type=submit],label,span,div';
const norm = (s) => String(s == null ? '' : s).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ').replace(/[”“״"]/g, '"').replace(/\s+/g, ' ').trim();
const own = (el) => norm(el.innerText != null && el.innerText !== '' ? el.innerText : el.textContent);
function visible(el) {
  if (!el) return false;
  if (typeof el.getClientRects === 'function') { const r = el.getClientRects(); if (r && r.length === 0) return false; }
  if (el.hidden) return false;
  return true;
}
// מילים שאסור ללחוץ עליהן בהיכרות (0.1.11) – גם בתוך מילה (והפקה, שמירת…); טקסט הרכיב, value ו-aria-label
const DENY_HE = ['שמור', 'שמיר', 'מחק', 'מחיק', 'הפק', 'טען', 'טעינ', 'שלח', 'עדכן', 'עדכון', 'עריכ', 'ערוך', 'הוסף', 'הוספ', 'הסר', 'ביטול', 'בטל', 'הרץ', 'אישור', 'חדש', 'העלה', 'העלא', 'ייבוא', 'יבוא', 'קליטה', 'חיוב', 'סגירה', 'שליח', 'שולח', 'הנפק', 'ביצוע', 'בצע', 'מייל', 'דוא"ל'];
const DENY_EN = /\b(save|delete|remove|load|upload|import|submit|send|update|edit|new|cancel|approve|confirm|run|charge|e-?mail|mail)\b/i;
const deniedText = (s) => { const t = norm(s); return DENY_HE.some((w) => t.includes(w)) || DENY_EN.test(t); };
function denied(el) {
  return deniedText([own(el), el.value, el.getAttribute && el.getAttribute('aria-label')].filter((x) => typeof x === 'string').join(' '));
}
// קישור תפריט בהיכרות (0.1.12): כמו denied, אבל המילה "מבצע…" עצמה (שמכילה "בצע") לא נחשבת אסורה – "הוספת מבצעים" / "ייבוא מבצעים" עדיין אסורים
const deniedLink = (s) => deniedText(String(s || '').replace(/מבצע[\u05d0-\u05ea]*/g, ' '));
const isPass = (el) => el && String(el.tagName).toLowerCase() === 'input' && String(el.type || el.getAttribute && el.getAttribute('type') || '').toLowerCase() === 'password';
function all(doc, css) { try { return Array.from(doc.querySelectorAll(css)); } catch (e) { return []; } }
// הרכיב הקטן ביותר שהטקסט שלו מתאים (כדי ללחוץ על הכפתור ולא על כל התפריט)
function byText(doc, texts, tag, exact) {
  const T = texts.map(norm).filter(Boolean);
  if (!T.length) return [];
  const cand = all(doc, tag || CLICKABLE).filter(visible).filter((el) => {
    const t = own(el);
    if (!t || t.length > 200) return false;
    return T.some((x) => (exact ? t === x : t.includes(x)));
  });
  return cand.filter((el) => !cand.some((o) => o !== el && el.contains && el.contains(o)));
}
function find(doc, t) {
  if (!t || typeof t !== 'object') return null;
  const nth = Number.isInteger(t.nth) ? t.nth : 0;
  let list = [];
  if (t.css) list = all(doc, t.css).filter(t.hidden ? Boolean : visible);
  if (!list.length && t.aria) list = all(doc, '[aria-label]').filter((el) => norm(el.getAttribute('aria-label')).includes(norm(t.aria))).filter(visible);
  const texts = t.text ? [t.text] : Array.isArray(t.textAny) ? t.textAny : [];
  if (!list.length && texts.length) { list = byText(doc, texts, t.tag, true); if (!list.length) list = byText(doc, texts, t.tag, false); }
  if (!list.length && !t.css && !t.aria && !texts.length && t.tag) list = all(doc, t.tag).filter(visible);
  return list[nth] || (t.alt ? find(doc, t.alt) : null);
}
function fire(el, type, win) {
  const W = win || (el.ownerDocument && el.ownerDocument.defaultView) || root;
  const E = type === 'click' ? (W.MouseEvent || W.Event) : W.Event;
  el.dispatchEvent(new E(type, { bubbles: true, cancelable: true }));
}
// כותבים ערך דרך ה-setter המקורי כדי שגם React/Angular יראו את השינוי
function setValue(el, v, win) {
  const W = win || (el.ownerDocument && el.ownerDocument.defaultView) || root;
  const proto = W.HTMLInputElement && el instanceof W.HTMLInputElement ? W.HTMLInputElement.prototype : W.HTMLSelectElement && el instanceof W.HTMLSelectElement ? W.HTMLSelectElement.prototype : null;
  const d = proto && Object.getOwnPropertyDescriptor(proto, 'value');
  if (d && d.set) d.set.call(el, v); else el.value = v;
  fire(el, 'input', W); fire(el, 'change', W);
}
// תאריך YYYY-MM-DD לפי הפורמט של השדה: date → YYYY-MM-DD, אחרת DD/MM/YYYY (או fmt מפורש)
function dateFor(el, day, fmt) {
  const [y, m, d] = String(day).split('-');
  const f = fmt || (String(el.type || '').toLowerCase() === 'date' ? 'yyyy-mm-dd' : 'dd/mm/yyyy');
  return f.replace('yyyy', y).replace('mm', m).replace('dd', d);
}
const fill = (s, vars) => String(s == null ? '' : s).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? String(vars[k]) : m));
function b64bytes(b64) {
  const bin = (typeof atob === 'function' ? atob : (s) => Buffer.from(s, 'base64').toString('binary'))(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
function cssPath(el) {
  const out = [];
  let e = el;
  for (let i = 0; e && e.tagName && i < 5; i++, e = e.parentElement) {
    let s = String(e.tagName).toLowerCase();
    if (e.id && /^[A-Za-z][\w-]{0,40}$/.test(e.id) && !/\d{3,}/.test(e.id)) { out.unshift(s + '#' + e.id); break; }
    const cls = String(e.className && typeof e.className === 'string' ? e.className : '').split(/\s+/).filter((c) => c && !/^ng-|\d{3,}/.test(c)).slice(0, 2);
    if (cls.length) s += '.' + cls.join('.');
    out.unshift(s);
  }
  return out.join('>');
}
// תיבת הסימון של רכיב: הרכיב עצמו, ה-control של התווית, או תיבה אחת בתוך ההורה הקרוב (עד 2 רמות)
function checkbox(el) {
  const isCb = (x) => x && String(x.tagName).toLowerCase() === 'input' && String(x.type).toLowerCase() === 'checkbox';
  if (isCb(el)) return el;
  const lb = el.closest && el.closest('label');
  if (lb && isCb(lb.control)) return lb.control;
  for (let p = el, k = 0; p && k < 3; p = p.parentElement, k++) { const L = p.querySelectorAll ? p.querySelectorAll('input[type=checkbox]') : []; if (L.length === 1) return L[0]; if (L.length > 1) break; }
  return null;
}
const desc = (el) => (el ? { tag: String(el.tagName).toLowerCase(), css: cssPath(el), text: own(el).slice(0, 40) } : null);

async function waitFind(doc, t, ms, sleep, now) {
  const end = now() + (ms || 15000);
  for (;;) {
    const el = find(doc, t);
    if (el) return el;
    if (now() >= end) return null;
    await sleep(250);
  }
}
// בחירת אפשרות: <select> אמיתי לפי טקסט האפשרות, או רשימה נפתחת: לוחצים על השדה ואז על האפשרות
async function choose(doc, el, option, ctx) {
  const want = norm(option);
  if (String(el.tagName).toLowerCase() === 'select') {
    const opts = Array.from(el.options || el.querySelectorAll('option'));
    const o = opts.find((x) => norm(x.textContent) === want) || opts.find((x) => norm(x.textContent).includes(want));
    if (!o) return false;
    setValue(el, o.value, ctx.win);
    return true;
  }
  // רשימה נפתחת (למשל vue-multiselect בכספית – נפתחת ב-focus, לא בלחיצה): לוחצים, מפקסים, ומחכים שהאפשרויות יצוירו
  el.click();
  try { el.focus(); } catch (e) { /* */ }
  fire(el, 'focus', ctx.win);
  await ctx.sleep(300);
  const box = (el.closest && el.closest('.multiselect,[role=combobox],[role=listbox]')) || doc;
  const T = { text: option, tag: '.multiselect__option,[role=option]' };
  let o = await waitFind(box, T, 3000, ctx.sleep, ctx.now);
  if (!o) o = await waitFind(doc, { text: option, tag: '.multiselect__option,[role=option],li,a,button,span,div,mat-option' }, 2000, ctx.sleep, ctx.now);
  if (!o) return false;
  // vue-multiselect: הבחירה ב-span.multiselect__option (לחיצה על פנימי עולה אליו); mousedown לפני – כמו עכבר אמיתי
  const tgt = (o.closest && o.closest('.multiselect__option')) || o;
  fire(tgt, 'mousedown', ctx.win);
  tgt.click();
  await ctx.sleep(300);
  return true;
}
// טבלת "ממתין לטעינה" במסך הייבוא של כספית: הטבלה הראשונה אחרי הכותרת (head). → שורות [[שם, סוג]] או null אם אין כותרת
function queueRows(doc, s) { return qState(doc, s).R; }
// → { R: שורות / [] / null, hid: true כשהכותרת מוסתרת או שקופה ואחריה טבלה גלויה עם שורות (לא מאשרים – מחכים / עוצרים) }
function qState(doc, s) {
  const Q = qTable(doc, s);
  if (!Q.h) return { R: null, hid: false };
  return { R: Q.tb ? qRowsOf(Q.tb) : [], hid: !!Q.hid };
}
// 0.1.18 (תקלה 23.11, 03:02): בכספית האמיתית שורת קובץ בתור בנויה כך: <th>שם הקובץ</th><th>סוג</th><td>פעולות</td>. לכן התאים = th ו-td לפי הסדר
const qCells = (r) => Array.from(r.querySelectorAll('th,td')).map((x) => own(x));
const qRowsOf = (tb) => all(tb, 'tr').filter((r) => visible(r) && r.querySelectorAll('td').length && !qHead(r)).map(qCells);
// 0.1.17 (תקלה 22.11, 14:59 ו-19:19 – import-queue-not-empty כשהתור ריק): כשהכותרת "ממתין לטעינה" גלויה בלי טבלה משלה (תור ריק / רשימה שאינה
// טבלה), "הטבלה הראשונה אחרי הכותרת" הייתה "טעינות קודמות" – והשורות שלה (קבצים שכבר נטענו) נספרו כקבצים בתור. עכשיו (תיקון בודק, סבב 1):
// (1) טבלה היא "טעינות קודמות" רק אם היא אחרי כותרת "טעינות קודמות" גלויה (כותרת – לא לשונית / קישור / כפתור / תפריט), ואין ביניהן כותרת
//     "ממתין לטעינה". הטבלה הראשונה אחרי "ממתין לטעינה" בלי "טעינות קודמות" ביניהן – תמיד תור (גם עם עמודות "מזהה" ו"סטטוס").
// (2) כותרת "ממתין לטעינה" מוסתרת / שקופה: אם אחריה טבלה גלויה עם שורות שאינה היסטוריה – hid (לא מאשרים; queueEmpty / queue מחכים ואז עוצרים).
//     אחרת – כאילו אין כותרת.
// → { h: כותרת התור או null, tb: טבלת התור או null, hist: true אם הטבלה שנדחתה היא "טעינות קודמות", hid }
const Q_HT = 'h1,h2,h3,h4,h5,h6,legend,label,div,span,p,strong,b';
const Q_NAV = 'a,button,[role=tab],[role=tablist],[role=menuitem],[role=menu],[role=button],[role=link],nav,.nav,.nav-tabs,.nav-link,.breadcrumb,.tabs';
function shown(el) {
  if (!visible(el)) return false;
  try {
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true })) return false;
    const W = el.ownerDocument && el.ownerDocument.defaultView;
    if (!W || !W.getComputedStyle) return true;
    for (let p = el; p && p.nodeType === 1; p = p.parentElement) {
      const cs = W.getComputedStyle(p), r = p.getBoundingClientRect();
      if (p === el && (cs.visibility !== 'visible' || !(r.width > 0 && r.height > 0))) return false;
      if (p !== el && cs.overflow !== 'visible' && !(r.width > 0 && r.height > 0)) return false;
    }
  } catch (e) { /* */ }
  return true;
}
const qBefore = (a, b) => !!(a.compareDocumentPosition(b) & 4); // a לפני b במסמך
function histTable(doc, tb, qh, s) {
  const HH = byText(doc, [s.hist || 'טעינות קודמות'], Q_HT, true).filter((e) => shown(e) && !(e.closest && e.closest(Q_NAV)));
  if (!HH.length) return false;
  const QH = all(doc, Q_HT).filter((e) => norm(e.textContent) === qh); // כל כותרות התור, גם מוסתרות
  return HH.some((hh) => qBefore(hh, tb) && !QH.some((q) => qBefore(hh, q) && qBefore(q, tb)));
}
function qTable(doc, s) {
  const qh = norm(s.head || 'ממתין לטעינה');
  const L = byText(doc, [qh], Q_HT, true);
  const h = L.filter(shown)[0] || L[0];
  if (!h) return { h: null, tb: null };
  const hid = !shown(h);
  const box = h.closest && h.closest('section,div');
  const tb = all(doc, 'table').find((t) => qBefore(h, t)) || (box && box.querySelector('table'));
  if (!tb) return hid ? { h: null, tb: null } : { h, tb: null };
  if (histTable(doc, tb, qh, s)) return hid ? { h: null, tb: null } : { h, tb: null, hist: true };
  if (hid && !(visible(tb) && qRowsOf(tb).length)) return { h: null, tb: null };
  return { h, tb, hid };
}
// 0.1.16 (תקלה 22.11, 15:02): בכספית האמיתית שורת הכותרת "שם | סוג קובץ | פעולות" נספרה כשורת קובץ, ולכן "שלנו + עוד שורה" → עצירה.
// שורת כותרת = בתוך thead, או כולה תאי th (בלי td), או ששני התאים הראשונים (th / td) הם בדיוק "שם" ו"סוג קובץ" (שם קובץ אמיתי לא נראה כך).
// 0.1.18: שורה עם th וגם td אינה כותרת בגלל ה-th – בכספית שורת הקובץ עצמה כזו, ובגלל זה הקובץ שנכנס לתור לא נראה והרובוט ניסה שוב ושוב
function qHead(r) {
  if (r.closest && r.closest('thead')) return true;
  if (!r.querySelector('td')) return true;
  const c = qCells(r);
  return c[0] === 'שם' && c[1] === 'סוג קובץ';
}
// 0.1.16: פירוט קצר לעצירה בגלל התור (בלי לשנות את ההחלטה): כמה שורות, ולכל שורה – כמה תאים והאם השם / הסוג תואמים. שורה שאינה שלנו –
// תחילת שני התאים הראשונים (עד 30 תווים, שם קובץ שלנו מוחלף ב-{file}); הסינון (scrub) נעשה ב-sw לפני היציאה
function queueInfo(doc, s, name, type) {
  const Q = qTable(doc, s), tb = Q.tb;
  if (!Q.h) return 'אין כותרת ממתין';
  if (!tb) return Q.hist ? 'אין טבלה (רק "טעינות קודמות", לא נספרת)' : 'אין טבלה';
  const T = all(tb, 'tr'), hd = T.filter((r) => r.querySelectorAll('td').length && qHead(r)).length;
  const R = queueRows(doc, s) || [];
  const one = (r, k) => {
    const nm = norm(r[0]) === name, ty = !type || norm(r[1]) === type;
    return (k + 1) + ': ' + r.length + ' תאים, שם ' + (nm ? 'תואם' : 'לא תואם') + ', סוג ' + (ty ? 'תואם' : 'לא תואם') + (nm && ty ? '' : ' [' + r.slice(0, 2).map((x) => noFile(x).slice(0, 30)).join(' | ') + ']');
  };
  return 'שורות: ' + R.length + (hd ? ' (+' + hd + ' כותרת)' : '') + (Q.hid ? ' · כותרת מוסתרת' : '') + (R.length ? ' · ' + R.slice(0, 3).map(one).join(' · ') : '');
}
// טבלת "טעינות קודמות" (קריאה בלבד – לעולם לא לוחצים בה, גם לא על "ביטול טעינה" או על קישור): עמודות לפי הכותרות.
// → { rows:[{ id, name, type, st, err, ok }], maxId } או null אם אין טבלה
function histRows(doc, head) {
  const h = byText(doc, [head || 'טעינות קודמות'], 'h1,h2,h3,h4,h5,h6,legend,label,div,span,p,strong,b', true)[0];
  if (!h) return null;
  const tb = all(doc, 'table').find((t) => h.compareDocumentPosition(t) & 4);
  if (!tb) return null;
  const H = all(tb, 'thead th, tr:first-child th').map((x) => own(x));
  const col = (f) => H.findIndex(f);
  const ci = { id: col((t) => t === 'מזהה'), name: col((t) => t === 'שם'), type: col((t) => t === 'סוג קובץ'), st: col((t) => t === 'סטטוס'), cnt: col((t) => /שגויים/.test(t) && /שורות|נטענו|סה"?כ/.test(t)) };
  if (ci.id < 0 || ci.name < 0 || ci.st < 0) return { rows: [], maxId: 0, bad: true };
  const rows = all(tb, 'tr').filter((r) => r.querySelectorAll('td').length).map((r) => {
    const td = Array.from(r.querySelectorAll('td')).map((x) => own(x));
    const c = ci.cnt >= 0 ? td[ci.cnt] || '' : '';
    const num = (re) => { const m = re.exec(c); return m ? +m[1] : null; };
    return { id: +(String(td[ci.id] || '').replace(/\D/g, '')) || 0, name: td[ci.name] || '', type: ci.type >= 0 ? td[ci.type] || '' : '', st: td[ci.st] || '', err: num(/שגויים\s*:?\s*(\d+)/), ok: num(/נטענו\s*:?\s*(\d+)/) };
  });
  return { rows, maxId: rows.reduce((m, r) => Math.max(m, r.id), 0) };
}
// שמירה לפני "העלה קבצים והרץ טעינה": בטבלה רק השורות שלנו (שם הקובץ + סוג). שורה של מישהו אחר – עוצרים, לא מסירים ולא מעלים
async function queueCheck(doc, s, C) {
  const name = norm(fill(s.name, C.vars)), type = norm(s.type || '');
  const end = C.now() + (s.ms || 15000);
  for (;;) {
    const { R, hid } = qState(doc, s);
    if (R && R.length && !hid) { // 0.1.17: כותרת מוסתרת – לא מאשרים, מחכים
      const mine = (r) => norm(r[0]) === name && (!type || norm(r[1]) === type);
      // רק שורה אחת בדיוק, והיא שלנו (שתי שורות "שלנו" = שארית מניסיון קודם → לא מעלים)
      if (R.some(mine)) return R.length === 1 ? { ok: true, n: 1 } : { ok: false, code: 'import-queue-not-empty', n: R.length, d: queueInfo(doc, s, name, type) };
    }
    if (C.now() >= end) return { ok: false, code: R ? (R.length ? 'import-queue-not-empty' : 'no-row') : 'no-queue', d: queueInfo(doc, s, name, type) };
    await C.sleep(300);
  }
}
// לפני setFile: התור "ממתין לטעינה" חייב להיות ריק (אין טבלה / אין שורות). אחרת עוצרים לפני שמוסיפים את הקובץ שלנו
async function queueEmpty(doc, s, C) {
  const end = C.now() + (s.ms || 8000);
  for (;;) {
    const Q = qState(doc, s);
    if (!Q.R || !Q.R.length) return { ok: true };
    // 0.1.17: כותרת מוסתרת / שקופה עם טבלה גלויה עם שורות – לא עוברים; מחכים עד ms, ואם לא השתנה – עוצרים
    if (!Q.hid || C.now() >= end) return { ok: false, code: 'import-queue-not-empty', n: Q.R.length, d: 'לפני הבחירה · ' + queueInfo(doc, s, '', '') };
    await C.sleep(300);
  }
}
// "טעינות קודמות" חייבת להיות קריאה לפני העלאה (בלי זה אי אפשר לדעת אם הקובץ כבר הועלה): מחכים לה, ואם לא – null.
// 0.1.22 (נבדק בכספית האמיתית 25.11): כשאין טעינות מהזמן האחרון כספית לא מציגה את הכותרת ואת הטבלה בכלל (ואחרי טעינה – מציגה).
// לכן: אין כותרת "טעינות קודמות" עד סוף ההמתנה → אין טעינות קודמות (none). כותרת בלי טבלה / עמודות לא מוכרות – עדיין null / bad
async function histWait(doc, s, C) {
  const end = C.now() + (s.ms || 15000);
  for (;;) {
    const H = histRows(doc, s.head);
    if (H && !H.bad) return H;
    if (C.now() >= end) {
      if (!H && !byText(doc, [s.head || 'טעינות קודמות'], 'h1,h2,h3,h4,h5,h6,legend,label,div,span,p,strong,b', true)[0]) return { rows: [], maxId: 0, none: true };
      return H && H.bad ? H : null;
    }
    await C.sleep(300);
  }
}
async function queueGone(doc, s, C) {
  const name = norm(fill(s.name, C.vars)), end = C.now() + (s.ms || 300000);
  for (;;) {
    const R = queueRows(doc, s);
    if (!R || !R.some((r) => norm(r[0]) === name)) return true;
    if (C.now() >= end) return false;
    await C.sleep(500);
  }
}
// guard = { origin, path }: הדף חייב להיות באותו מקור, ובנתיב path (או מתחתיו)
function onPath(win, g) {
  try { const L = win.location, p = String(L.pathname || ''); return L.origin === g.origin && (p === g.path || p.startsWith(g.path + '/')); } catch (e) { return false; }
}
// לוח שנה (vuejs-datepicker, כמו בדוח המכירות של כספית): השדה לקריאה בלבד – פותחים את הלוח, עוברים לחודש הנכון ולוחצים על היום.
// הכותרת "נובמבר 2026" / "November 2026" / "11/2026". כפתורי החודש (prev/next) מתהפכים ב-RTL – לכן בודקים אחרי כל לחיצה לאן הלכנו.
// שמות מלאים או מקוצרים ("נוב 2026" בכספית, עם/בלי גרש): מילה של 3 אותיות לפחות שהיא תחילת שם החודש
const MONTHS = [['ינואר', 'january'], ['פברואר', 'february'], ['מרץ', 'march'], ['אפריל', 'april'], ['מאי', 'may'], ['יוני', 'june'], ['יולי', 'july'], ['אוגוסט', 'august'], ['ספטמבר', 'september'], ['אוקטובר', 'october'], ['נובמבר', 'november'], ['דצמבר', 'december']];
function monthYear(txt) {
  const t = norm(txt).toLowerCase().replace(/[׳'`"״.]/g, ''), y = /(\d{4})/.exec(t);
  if (!y) return null;
  const words = t.split(/[^a-z\u05d0-\u05ea]+/).filter((w) => w.length >= 3);
  let m = MONTHS.findIndex((names) => words.some((w) => names.some((nm) => nm.startsWith(w))));
  if (m < 0) { const n = /(\d{1,2})\s*[/.-]\s*\d{4}/.exec(t); m = n ? +n[1] - 1 : -1; }
  return m >= 0 && m < 12 ? { y: +y[1], m } : null;
}
const CAL = { root: '.vdp-datepicker', cal: '.vdp-datepicker__calendar', head: 'header .day__month_btn,header span:not(.prev):not(.next)', prev: '.prev', next: '.next', day: '.cell.day' };
async function pickCal(doc, el, day, cfg, C) {
  const K = Object.assign({}, CAL, cfg || {});
  const [Y, M, D] = String(day).split('-').map(Number);
  const box = (el.closest && el.closest(K.root)) || doc;
  el.click(); fire(el, 'focus', C.win);
  const calOf = () => all(box, K.cal).find(visible);
  let c = null;
  for (let k = 0; k < 20 && !c; k++) { c = calOf(); if (!c) await C.sleep(150); }
  if (!c) return false;
  const head = () => { const h = c.querySelector(K.head); return h ? monthYear(own(h)) : null; };
  const want = Y * 12 + (M - 1);
  let btn = null;
  for (let k = 0; k < 30; k++) {
    const h = head();
    if (!h) return false;
    const diff = want - (h.y * 12 + h.m);
    if (!diff) break;
    if (!btn) btn = diff < 0 ? K.prev : K.next;
    const b = c.querySelector(btn);
    if (!b) return false;
    b.click(); await C.sleep(200);
    const h2 = head();
    if (h2 && Math.abs(want - (h2.y * 12 + h2.m)) > Math.abs(diff)) btn = btn === K.prev ? K.next : K.prev; // הכיוון הפוך (RTL)
  }
  const h = head();
  if (!h || h.y * 12 + h.m !== want) return false;
  const cells = all(c, K.day).filter((x) => visible(x) && !/\b(blank|disabled)\b/.test(String(x.className)) && own(x) === String(D));
  if (cells.length !== 1) return false;
  cells[0].click(); await C.sleep(300);
  // אימות: היום והשנה בשדה, והחודש – כמספר או כשם ("17 נוב 2026")
  const v = String(el.value || ''), n = (v.match(/\d+/g) || []).map(Number), my = monthYear(v);
  return n.includes(D) && n.includes(Y) && (n.includes(M) || !!(my && my.m === M - 1));
}
async function setDateAny(doc, el, day, s, C) {
  if (el.readOnly || (el.closest && el.closest((s.cal && s.cal.root) || CAL.root))) return pickCal(doc, el, day, s.cal, C);
  setValue(el, dateFor(el, day, s.fmt), C.win);
  return true;
}
// היכרות: פותחים רכיב (רשימה נפתחת / לוח שנה) רק כדי לראות מה יש בו, רושמים טקסטים ומבנה, וסוגרים (Escape + לחיצה ריקה על הרקע). לא בוחרים כלום.
async function peek(doc, p, C) {
  const out = { found: false };
  const el = find(doc, p.open);
  if (!el || isPass(el)) return out;
  out.found = true; out.el = desc(el);
  el.click(); fire(el, 'focus', C.win);
  await C.sleep(p.ms || 600);
  const box = p.within ? (el.closest && el.closest(p.within)) || doc : doc;
  out.items = all(box, p.items || '[role=option],li').filter(visible).slice(0, p.max || 40).map((x) => own(x).slice(0, 60)).filter(Boolean);
  if (p.struct) {
    const s = all(box, p.struct).find(visible);
    if (s) out.struct = { css: cssPath(s), cls: String(s.className || '').slice(0, 80), kids: Array.from(s.querySelectorAll('*')).slice(0, 30).map((k) => String(k.tagName).toLowerCase() + (k.className && typeof k.className === 'string' ? '.' + k.className.trim().split(/\s+/).slice(0, 3).join('.') : '') + (k.children.length ? '' : ':' + own(k).slice(0, 20))) };
  }
  try { el.dispatchEvent(new (C.win.KeyboardEvent || C.win.Event)('keydown', { key: 'Escape', bubbles: true })); el.blur && el.blur(); } catch (e) { /* */ }
  fire(doc.body, 'mousedown', C.win); fire(doc.body, 'click', C.win);
  await C.sleep(200);
  return out;
}
// מריץ את הצעדים. ctx: { doc, win, vars, files:{name:{name,mime,b64}}, probe, sleep, now, onCapture(i) }
// → { ok, steps:[{ i, op, found, done, el }], miss: i | null, text }
async function runSteps(steps, ctx) {
  const doc = ctx.doc, sleep = ctx.sleep || ((ms) => new Promise((r) => setTimeout(r, ms))), now = ctx.now || (() => Date.now());
  const C = Object.assign({}, ctx, { sleep, now });
  const res = { ok: true, steps: [], miss: null, text: '' };
  if (!Array.isArray(steps)) return { ok: false, steps: [], miss: 0, err: 'bad-steps' };
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i] || {};
    const rec = { i, op: s.op, found: false, done: false };
    res.steps.push(rec);
    if (!OPS.has(s.op)) { rec.err = 'bad-op'; res.ok = false; res.miss = i; break; }
    // שמירה (בעל העסק, 18.11): רק במערכת הניהול של כספית (/bo). קופת המכירה (שורש האתר) – לא נוגעים בכלל
    if (ctx.guard && !onPath(ctx.win, ctx.guard)) { rec.err = 'wrong-page'; res.ok = false; res.wrong = true; res.miss = i; break; }
    if (s.op === 'histMark') {
      // לפני ההעלאה: המזהה הגבוה בטבלת "טעינות קודמות"; ואם הקובץ שלנו (שם ייחודי לריצה) כבר שם – הועלה בניסיון קודם: לא מעלים שוב
      const H = ctx.probe ? histRows(doc, s.head) : await histWait(doc, s, C);
      if (!H || H.bad) {
        if (ctx.probe) continue;
        // לא קוראים את הטבלה → לא יודעים אם כבר הועלה → לא מעלים (selector-miss)
        rec.err = H ? 'hist-cols' : 'no-hist'; res.ok = false; res.miss = i; break;
      }
      const name = norm(fill(s.name, C.vars));
      res.hmax = H.maxId;
      const prev = H.rows.find((r) => norm(r.name) === name);
      rec.found = rec.done = true;
      if (prev) { res.already = prev.id; break; }
      continue;
    }
    if (s.op === 'queue' || s.op === 'queueGone' || s.op === 'queueEmpty') {
      if (ctx.probe) continue; // היכרות: אין קובץ בתור
      if (s.op === 'queueEmpty') {
        const q = await queueEmpty(doc, s, C);
        rec.found = q.ok; rec.n = q.n;
        if (!q.ok) { rec.err = q.code; res.ok = false; res.miss = i; res.code = q.code; if (q.d) res.qd = q.d; break; }
      } else if (s.op === 'queue') {
        const q = await queueCheck(doc, s, C);
        rec.found = q.ok; rec.n = q.n;
        if (!q.ok) { rec.err = q.code; res.ok = false; res.miss = i; if (q.code === 'import-queue-not-empty') res.code = q.code; if (q.d) res.qd = q.d; break; }
      } else if (!(await queueGone(doc, s, C))) { rec.err = 'queue-stuck'; res.ok = false; res.miss = i; break; }
      rec.found = rec.done = true;
      continue;
    }
    if (s.op === 'nav') {
      const h = fill(s.hash || '', ctx.vars);
      if (!/^#\/[\w\-/?=&.%]*$/.test(h)) { rec.err = 'bad-hash'; res.ok = false; res.miss = i; break; }
      // fresh: גם אם כבר נמצאים במסך – יוצאים ונכנסים, כדי שתוצאה ישנה לא תיראה כמו תוצאה חדשה
      if (ctx.win && ctx.win.location.hash === h && s.fresh) { ctx.win.location.hash = '#/'; await sleep(s.ms || 1500); }
      if (ctx.win && ctx.win.location.hash !== h) ctx.win.location.hash = h;
      rec.found = rec.done = true;
      await sleep(s.ms || 1500);
      continue;
    }
    // at: הצעד רץ רק כשה-hash מתחיל בקידומת הזו (למשל דף השעות של עובד) – אחרת עוצרים את כל הזרימה, גם בהיכרות
    // at יכול להכיל משתנה (0.1.11: hkExport – "{hash}" = המסך שההיכרות עברה אליו; משתנה חסר → לא תואם → עוצרים)
    if (s.at && !(ctx.win && String(ctx.win.location.hash || '').startsWith(fill(s.at, ctx.vars)))) { rec.err = 'wrong-hash'; res.ok = false; if (res.miss == null) res.miss = i; break; }
    const el = await waitFind(doc, s.t, ctx.probe ? Math.min(s.ms || 6000, 6000) : s.ms || 15000, sleep, now);
    rec.found = !!el;
    rec.el = desc(el);
    // stop: רכיב חסר עוצר את הזרימה גם בהיכרות (כדי שהצעדים הבאים לא ירוצו במסך הלא נכון)
    if (!el) { if (s.optional) continue; res.ok = false; if (res.miss == null) res.miss = i; if (ctx.probe && !s.stop) continue; break; }
    if (s.op === 'waitFor') { rec.done = true; continue; }
    if (s.op === 'text') { res.text = own(el).slice(0, 500); rec.done = true; continue; }
    if (ctx.probe && (s.submit || !s.safe)) continue; // היכרות: לא משנים כלום בכספית
    // היכרות (0.1.11): גם צעד safe לא לוחץ על רכיב שהטקסט שלו נראה כמו שמירה / מחיקה / הפקה / טעינה / עריכה – עוצרים את הזרימה
    if (ctx.probe && s.op === 'click' && denied(el)) { rec.err = 'denied'; res.ok = false; if (res.miss == null) res.miss = i; break; }
    if (isPass(el)) { rec.err = 'password-field'; res.ok = false; res.miss = i; break; }
    if (s.op === 'click') {
      if (s.capture && typeof ctx.onCapture === 'function') await ctx.onCapture(i);
      // check: תיבת סימון (לפי התווית או התיבה עצמה) – מסמנים רק אם עוד לא מסומנת; לוחצים על התיבה עצמה כשנמצאה
      const cb = s.check ? checkbox(el) : null;
      if (s.check && cb && cb.checked) { rec.done = true; rec.already = true; continue; }
      (cb || el).click();
    } else if (s.op === 'select') {
      if (!(await choose(doc, el, fill(s.option, ctx.vars), C))) { rec.err = 'no-option'; res.ok = false; res.miss = i; break; }
    } else if (s.op === 'setDate') {
      if (!(await setDateAny(doc, el, fill(s.value, ctx.vars), s, C))) { rec.err = 'no-date'; res.ok = false; res.miss = i; break; }
    } else if (s.op === 'setFile') {
      const f = ctx.files && ctx.files[s.file];
      const W = ctx.win;
      if (!f || !W || !W.DataTransfer || String(el.type).toLowerCase() !== 'file') { rec.err = 'no-file'; res.ok = false; res.miss = i; break; }
      const dt = new W.DataTransfer();
      dt.items.add(new W.File([b64bytes(f.b64)], f.name, { type: f.mime || 'text/csv' }));
      el.files = dt.files;
      fire(el, 'input', W); fire(el, 'change', W);
    }
    rec.done = true;
    await sleep(s.wait || 600);
  }
  return res;
}
// היכרות: רשימת הפקדים בדף – בלי ערכים, בלי שדות סיסמה. o.noText (דף לקריאה בלבד): בלי טקסט, בלי aria, בלי אפשרויות בחירה
// (רק מספרן), ו-href רק כסימן לקישור פנימי – כדי ששמות (למשל עובדים במסך הנוכחות) לא ייכנסו לדוח
// מילות פעולה של כפתורים (היכרות מסך לקריאה בלבד, o.btn)
const ACT = new Set(['הצג', 'חפש', 'חיפוש', 'יצוא', 'ייצוא', 'יצא', 'אקסל', 'לאקסל', 'excel', 'pdf', 'csv', 'הדפס', 'הדפסה', 'רענן', 'סנן', 'סינון', 'צור', 'הפק', 'נקה', 'אפס', 'קובץ', 'דוח', 'היום', 'אתמול', 'שבוע', 'חודש', 'תאריך', 'טווח', 'search', 'export', 'print', 'show', 'filter']);
const DATA = 'table,tbody,tr,td,[role=grid],[role=row],[role=gridcell],[role=cell],[role=listbox],[role=option]';
function controls(doc, max, o) {
  const noText = !!(o && o.noText);
  const out = [];
  const els = all(doc, 'button,a,input,select,textarea,[role=button],[role=menuitem],[role=tab],[role=link],label').filter(visible);
  for (const el of els) {
    if (out.length >= (max || 400)) break;
    if (isPass(el)) continue;
    const tag = String(el.tagName).toLowerCase(), g = (k) => (el.getAttribute ? el.getAttribute(k) : null);
    const c = { tag, css: cssPath(el) };
    const type = g('type'); if (type) c.type = type;
    for (const k of ['name', 'id', 'aria-label', 'placeholder', 'role', 'href']) { const v = g(k); if (v) c[k === 'aria-label' ? 'aria' : k] = String(v).slice(0, 80); }
    if (c.href && !/^#/.test(c.href)) c.href = '(ext)';
    if (noText) {
      delete c.aria; delete c.placeholder;
      if (c.href && c.href !== '(ext)') c.href = '(int)';
      if (tag === 'select') c.optN = (el.options || []).length;
      // o.priv (0.1.11, לקוחות הקפה): פקד בתוך טבלה – בלי id/name גולמיים (מזהה לקוח/שורה), ובנתיב ה-css ספרות → '?'
      if (o.priv && el.closest && el.closest(DATA)) { delete c.id; delete c.name; c.css = String(c.css).replace(/\d/g, '?'); c.inData = true; }
      // o.btn: גם טקסט של כפתורים שמחוץ לטבלאות ולרשימות (למשל "הצג", "יצוא לאקסל") – לא תוויות, לא אפשרויות, לא שדות
      if (o.btn && (tag === 'button' || g('role') === 'button' || (tag === 'input' && /^(button|submit)$/i.test(type || ''))) && !(el.closest && el.closest(DATA))) {
        // רק המילים שהן מילות פעולה (התאמה מלאה של מילה) – שם עובד, שעה או מספר על הכפתור לא נכנסים
        const w = [...new Set((tag === 'input' ? norm(el.value) : own(el)).toLowerCase().split(/[^a-z\u05d0-\u05ea]+/).filter((x) => ACT.has(x)))];
        if (w.length) c.text = w.join(' ').slice(0, 40);
      }
      out.push(c);
      continue;
    }
    // פרטיות (בדיקת אבטחה סבב 1): טקסט רק לכפתורים ולקישורים שמחוץ לטבלאות ולרשימות נתונים (שם יש שמות פריטים ולקוחות);
    // אפשרויות של רשימת בחירה – רק ברשימה קצרה (עד 30, כמו "סוג ייבוא"), אחרת רק המספר. הכול עובר גם את הסינון (sanitize) לפני היציאה
    const inData = el.closest && el.closest(DATA);
    if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') { const t = inData ? '' : own(el).slice(0, 40); if (t) c.text = t; else if (inData) c.inData = true; }
    if (tag === 'select') { const op = Array.from(el.options || []); if (op.length <= 30) c.options = op.map((o) => norm(o.textContent).slice(0, 60)); else c.optN = op.length; }
    out.push(c);
  }
  return out;
}
// ---------- תמונת מסך מסוננת (0.1.12): אבחון כשהקובץ לא נכנס ל"ממתין לטעינה", והיכרות עם מסך הייבוא – קריאה בלבד ----------
// בלי תוכן של תאים בטבלאות (רק כותרות עמודה ומספר שורות), בלי ערכי שדות; טקסט חופשי רק של כותרות / תוויות, קצר.
// מכפתורים – רק מילות הפעולה (כמו controls btn). הכול עובר גם sanitize ב-service worker לפני היציאה.
const SCR_HEAD = 'h1,h2,h3,h4,legend,.card-header,.card-title,.panel-heading,.panel-title,.modal-title,.nav-tabs a,.nav-link,[role=tab],.tab-title';
const SCR_ACT = new Set([...ACT, 'העלה', 'העלאה', 'העלאת', 'העלו', 'טען', 'טעינה', 'טעינת', 'הרץ', 'הסר', 'בחר', 'בחירה', 'בחירת', 'קבצים', 'גרור', 'ייבוא', 'יבוא', 'הורד', 'הורדה', 'דוגמה', 'דוגמא', 'שמור', 'שמירה', 'ביטול', 'בטל', 'אישור', 'אשר', 'סגור', 'המשך', 'upload', 'browse', 'choose', 'file', 'files', 'remove', 'ok', 'close', 'run', 'import']);
const SCR_WAIT = /ממתין|ממתינים|בהמתנה|לטעינה/;
// שם הקובץ שלנו (lp-new-… / lp-price-….csv) לא יוצא בטקסטים של האבחון
const noFile = (t) => String(t).replace(/lp-[\w-]*\.(csv|xlsx?)/gi, '{file}');
function screen(doc, o) {
  const opt = o || {};
  const out = {};
  const free = (el) => !(el.closest && el.closest(DATA));
  const hasTable = (el) => !!(el.querySelector && el.querySelector('table,[role=grid]'));
  const seen = new Set();
  out.heads = [];
  for (const el of all(doc, SCR_HEAD)) {
    if (out.heads.length >= 25) break;
    if (!visible(el) || !free(el)) continue;
    const t = own(el).slice(0, 60);
    if (!t || seen.has(t)) continue;
    seen.add(t); out.heads.push(t);
  }
  // הכותרת של התור: מדויקת (כמו queueRows) / מוכלת / קיימת רק כמוסתרת / אין
  const qh = norm(opt.head || 'ממתין לטעינה'), HT = 'h1,h2,h3,h4,h5,h6,legend,label,div,span,p,strong,b';
  out.qhead = byText(doc, [qh], HT, true).length ? 'exact' : byText(doc, [qh], HT, false).length ? 'part' : all(doc, HT).some((e) => norm(e.textContent).includes(qh)) ? 'hidden' : 'none';
  // טקסטים קצרים עם "ממתין / בהמתנה / לטעינה" מחוץ לטבלאות (אולי הכותרת האמיתית של התור שונה)
  const wc = all(doc, 'body *').filter((e) => free(e) && SCR_WAIT.test(e.textContent || '') && norm(e.textContent).length <= 80);
  out.wait = wc.filter((e) => !wc.some((x) => x !== e && e.contains(x))).slice(0, 8).map((e) => ({ tag: String(e.tagName).toLowerCase(), t: noFile(own(e)).slice(0, 60), vis: visible(e) }));
  out.tables = all(doc, 'table,[role=grid]').slice(0, 8).map((t) => ({
    vis: visible(t),
    rows: all(t, 'tr,[role=row]').filter((r) => r.querySelectorAll('td,[role=gridcell],[role=cell]').length).length,
    th: all(t, 'th,[role=columnheader]').filter((x) => !(x.closest && x.closest('tfoot'))).slice(0, 15).map((x) => own(x).slice(0, 30)), // בלי שורת הסיכום (tfoot)
  }));
  const bs = new Set();
  for (const el of all(doc, 'button,[role=button],input[type=button],input[type=submit]')) {
    if (bs.size >= 15) break;
    if (!visible(el) || !free(el)) continue;
    const tag = String(el.tagName).toLowerCase();
    const w = (tag === 'input' ? norm(el.value) : own(el)).toLowerCase().split(/[^a-z\u05d0-\u05ea]+/).filter((x) => SCR_ACT.has(x) || (x.length > 3 && /^[והבל]/.test(x) && SCR_ACT.has(x.slice(1))));
    if (w.length) bs.add(w.join(' ').slice(0, 40));
  }
  out.btns = [...bs];
  out.files = all(doc, 'input[type=file]').slice(0, 4).map((el) => {
    const g = (k) => String(el.getAttribute(k) || '');
    const f = { css: cssPath(el), vis: visible(el), multi: !!el.multiple, accept: g('accept').slice(0, 80), n: (el.files || []).length, val: !!el.value };
    if (el.disabled) f.dis = true;
    let lb = null;
    try { lb = (el.id && doc.querySelector('label[for="' + el.id.replace(/["\\]/g, '') + '"]')) || (el.closest && el.closest('label')); } catch (e) { lb = null; }
    if (lb) f.lbl = noFile(own(lb)).slice(0, 60);
    // ההורים הקרובים (עד 4): תגית, 2 מחלקות, וטקסט קצר (עד 100) – רק כשאין בתוכם טבלה
    f.up = [];
    for (let p = el.parentElement, k = 0; p && p !== doc.body && k < 4; p = p.parentElement, k++) {
      const cls = String(typeof p.className === 'string' ? p.className : '').split(/\s+/).filter((c) => c && !/\d{3,}/.test(c)).slice(0, 2);
      const t = hasTable(p) ? '' : own(p);
      f.up.push({ tag: String(p.tagName).toLowerCase() + (cls.length ? '.' + cls.join('.') : ''), t: t.length <= 100 ? noFile(t) : '', len: t.length });
    }
    return f;
  });
  // דיאלוג / חלון קופץ גלוי – רק הכותרת
  const dl = all(doc, '[role=dialog],[role=alertdialog],[aria-modal=true],.modal.show,.modal.in,.swal2-popup,.v--modal,.el-dialog,.modal-dialog').filter(visible);
  out.dialogs = dl.filter((d) => !dl.some((x) => x !== d && x.contains(d))).slice(0, 3).map((d) => { // רק החיצוני (modal שבתוכו modal-dialog – פעם אחת)
    const h = d.querySelector('.modal-title,.swal2-title,.el-dialog__title,h1,h2,h3,h4,h5,[class*=title]');
    return { tag: String(d.tagName).toLowerCase(), role: String(d.getAttribute('role') || ''), t: (norm(d.getAttribute('aria-label')) || (h ? own(h) : '')).slice(0, 60) };
  });
  // o.marks (היכרות, 0.1.12): כפתורים / לשוניות / קישורים של ייבוא, טעינה או יצירה (למשל "ייבוא מבצעים", "מבצע חדש") – רק מתעדים שהם קיימים
  // (טקסט קצר, css, ולקישור פנימי גם ה-hash), מחוץ לטבלאות. לא לוחצים ולא מנווטים
  if (opt.marks) {
    const mk = [];
    for (const el of all(doc, 'button,a,[role=button],[role=tab],[role=menuitem],input[type=button],input[type=submit],label')) {
      if (mk.length >= 12) break;
      if (!visible(el) || !free(el)) continue;
      const tag = String(el.tagName).toLowerCase(), t = (tag === 'input' ? norm(el.value) : own(el));
      if (!t || t.length > 40 || !SCR_MARK.test(t)) continue;
      const m = { tag, t, css: cssPath(el) };
      const h = tag === 'a' ? String(el.getAttribute('href') || '') : '';
      if (/^#\//.test(h)) m.h = h.replace(/\d+/g, '{n}').slice(0, 80); // קישור (למשל "הוסף מבצע") – רק ה-hash, בלי לנווט
      mk.push(m);
    }
    out.marks = mk;
  }
  return out;
}
const SCR_MARK = /ייבוא|יבוא|טעינ|טען|העלא|העלה|חדש|הוסף|הוספ|קובץ|\b(import|upload|new|add)\b/i;
// דף התחברות? נתיב התחברות, או שדה סיסמה גלוי בלי סימן של המערכת המחוברת (shell, למשל התפריט "ממשקים").
// כך שדה סיסמה בתוך המערכת (למשל "סיסמת מנהל") לא נחשב לדף התחברות.
function isLogin(doc, win, cfg) {
  const L = cfg || {};
  const h = win && win.location ? String(win.location.hash || '') + String(win.location.pathname || '') : '';
  if ((L.hash || []).some((x) => h.toLowerCase().includes(String(x).toLowerCase()))) return true;
  if (!all(doc, L.css || 'input[type=password]').some(visible)) return false;
  return !(L.shell && find(doc, L.shell));
}
// ---------- בחירת סניף במשרד האחורי (0.1.13) ----------
// פקד הסניף בכספית: vue-multiselect ב-#store-switch-field (דוח היכרות 0.1.12, בכל 15 המסכים). cfg (selectors.json branch.switch + names):
// field / cur (הטקסט הנבחר, למשל "לארג' פעמי-יהודה הנשיא") / box (.multiselect) / opt (.multiselect__option).
// cur = שם הסניף מ-names שמופיע בטקסט הנבחר – רק אם בדיוק אחד מופיע (אחרת '' – לא מנחשים)
function brNames(cfg) { return ((cfg && cfg.names) || []).map(norm).filter(Boolean); }
function brOf(t, N) { const x = norm(t), m = N.filter((n) => x.includes(n)); return m.length === 1 ? m[0] : ''; }
function branchCur(doc, cfg) {
  const f = all(doc, cfg.field)[0];
  if (!f) return { found: false };
  const N = brNames(cfg), el = f.querySelector(cfg.cur);
  return { found: true, cur: el ? brOf(el.textContent, N) : '', opts: all(f, cfg.opt).map((o) => brOf(o.textContent, N)).filter(Boolean) };
}
// פתיחת הרשימה (פוקוס על .multiselect, כמו vue-multiselect) ולחיצה על האפשרות של הסניף. לא מחכים כאן לתוצאה –
// כספית עשויה לטעון את הדף מחדש; ה-service worker בודק אחר כך (branchCur) שהבחירה נקלטה
// 0.1.23 (תקלה 26.11: הבחירה לא נקלטה בשני הכיוונים, גם אחרי טעינה מחדש): ev = האירועים שנשלחו (לאבחון).
//   select רגיל בתוך הפקד → השמה + input/change (setValue). חלון אישור של כספית אחרי הבחירה – רק אם cfg.confirm, רק חלון גלוי שמזכיר
//   סניף/חנות, ורק כפתור אישור מתוך רשימה סגורה (BR_OK) בתוך החלון. אחרת – כמו קודם.
const BR_BTN = ['אישור', 'כן', 'המשך', 'מעבר', 'החלף', 'ביטול', 'לא', 'סגור', 'אוקיי', 'ok', 'yes', 'no', 'cancel', 'close'];
const BR_OK = ['אישור', 'כן', 'המשך', 'מעבר', 'החלף', 'אוקיי', 'ok', 'yes'];
const BR_BTNS = 'button,[role=button],a.btn,input[type=button]';
const btnTxt = (b) => norm(b.textContent || b.value).toLowerCase();
function brDlgs(doc) {
  return all(doc, DLG).filter(visible).slice(0, 3).map((d) => ({ el: d, kw: /סניף|חנות|להחליף|לעבור|מעבר/.test(norm(d.textContent)), btns: all(d, BR_BTNS).filter(visible).map(btnTxt).filter((x) => BR_BTN.includes(x)).slice(0, 6) }));
}
// אבחון פקד הסניף (0.1.23) – בלי נתונים פרטיים: סוג הרכיב, select רגיל / רשימה מותאמת, פתוח / פעיל, הסניף המוצג (רק שם מתוך names),
// מספר אפשרויות, חלונות גלויים (רק: האם מזכירים סניף/חנות, ומילות כפתורים מרשימה סגורה), ושמות מפתחות אחסון שקשורים לחנות/סניף (בלי ערכים)
function branchDiag(doc, cfg, win) {
  const f = all(doc, cfg.field)[0];
  if (!f) return { found: false, dlg: brDlgs(doc).map((d) => ({ kw: d.kw, btns: d.btns })) };
  const N = brNames(cfg), el = f.querySelector(cfg.cur), box = f.querySelector(cfg.box) || f, wr = f.querySelector('.multiselect__content-wrapper');
  const keys = [];
  for (const st of ['localStorage', 'sessionStorage']) {
    try { const S = win[st]; for (let i = 0; i < S.length && keys.length < 10; i++) { const k = String(S.key(i)); if (/store|branch|shop|חנות|סניף/i.test(k)) keys.push(st[0] + ':' + k.replace(/[^\w.-]/g, '?').slice(0, 40)); } } catch (e) { /* */ }
  }
  return { found: true, tag: String(box.tagName).toLowerCase(), sel: !!f.querySelector('select'), ms: /multiselect/.test(String(box.className)), act: /is-active|is-open/.test(String(box.className)), open: !!(wr && visible(wr)),
    cur: el ? brOf(el.textContent, N) : '', nOpt: all(f, cfg.opt).length, dlg: brDlgs(doc).map((d) => ({ kw: d.kw, btns: d.btns })), keys };
}
async function branchPick(doc, cfg, name, ctx) {
  const f = all(doc, cfg.field)[0];
  if (!f) return { ok: false, why: 'no-field' };
  const N = brNames(cfg), want = norm(name), ev = [];
  const sel = f.querySelector('select');
  if (sel) {
    const so = Array.from(sel.options || []).find((x) => brOf(x.textContent, N) === want);
    if (!so) return { ok: false, why: 'no-opt' };
    setValue(sel, so.value, ctx.win);
    ev.push('select');
  } else {
    const opt = () => all(f, cfg.opt).find((o) => brOf(o.textContent, N) === want);
    if (!opt()) return { ok: false, why: 'no-opt' };
    const box = f.querySelector(cfg.box) || f;
    try { box.focus(); } catch (e) { /* */ }
    fire(box, 'focus', ctx.win); ev.push('focus');
    for (let k = 0; k < 10 && !visible(opt()); k++) await ctx.sleep(200);
    const o = opt();
    if (!o) return { ok: false, why: 'no-opt' };
    fire(o, 'mousedown', ctx.win);
    o.click(); ev.push('click');
  }
  if (cfg.confirm) {
    for (let k = 0; k < 8; k++) {
      await ctx.sleep(250);
      const d = brDlgs(doc).find((x) => x.kw && x.btns.some((b) => BR_OK.includes(b)));
      if (!d) continue;
      const b = all(d.el, BR_BTNS).filter(visible).find((x) => BR_OK.includes(btnTxt(x)));
      if (b) { b.click(); ev.push('confirm'); }
      break;
    }
  }
  return { ok: true, ev };
}
// רשימות בחירה קצרות בדף (0.1.13, היכרות אמצעי תשלום – קריאה בלבד, בלי לפתוח): <select> ו-vue-multiselect מחוץ לטבלאות, עד 30 אפשרויות.
// רק התווית והאפשרויות כמו שהן – הסינון (תווית מוכרת, לא שמות אנשים / לקוחות) נעשה ב-service worker (sanitize.js listSafe) לפני שנשמר
function lists(doc) {
  const out = [];
  const lblOf = (el) => {
    let lb = null;
    try { lb = el.id ? doc.querySelector('label[for="' + el.id.replace(/["\\]/g, '') + '"]') : null; } catch (e) { lb = null; }
    if (!lb) { const g = el.closest && el.closest('.form-group,.title-on-top,.field,.col'); lb = g && g.querySelector('label'); }
    if (!lb) { const p = el.previousElementSibling; if (p && String(p.tagName).toLowerCase() === 'label') lb = p; }
    return norm((lb && lb.textContent) || el.getAttribute('aria-label') || '').slice(0, 40);
  };
  for (const el of all(doc, 'select,.multiselect')) {
    if (out.length >= 12) break;
    if (el.closest && el.closest(DATA)) continue;
    if (el.closest && el.closest('#store-switch-field')) continue; // פקד הסניף – ב-rep.branch
    const ms = String(el.tagName).toLowerCase() !== 'select';
    const op = ms ? all(el, '.multiselect__option').map((o) => norm(o.textContent)) : Array.from(el.options || []).map((o) => norm(o.textContent));
    const inp = ms ? el.querySelector('input') : null;
    const lbl = lblOf(ms && inp && inp.id ? inp : el) || (ms && inp ? norm(inp.getAttribute('placeholder') || '').slice(0, 40) : '');
    out.push(Object.assign({ kind: ms ? 'multiselect' : 'select', css: cssPath(el), lbl, n: op.length }, op.length <= 30 ? { opts: op.map((x) => x.slice(0, 40)) } : {}));
  }
  return out;
}
// ---------- מסמכי הקפה (0.1.13, היכרות בלבד) ----------
// חלון שגיאה של כספית (למשל "חלה שגיאה בייבוא המידע. אנא צור קשר עם התמיכה" + "אישור"): הטקסט (קצר), ואם close – לחיצה על כפתור
// הסגירה שבתוך החלון בלבד (אישור / סגור / OK – התאמה מלאה). זו הלחיצה היחידה על חלון; חלון שאינו הודעת שגיאה – לא נוגעים
const DLG = '[role=dialog],[role=alertdialog],[aria-modal=true],.modal.show,.modal.in,.swal2-popup,.v--modal,.el-dialog,.el-message-box,.sweet-alert,.modal-dialog';
const DLG_ERR = /שגיאה|תקלה|נכשל|error|failed/i;
const DLG_OK = ['אישור', 'סגור', 'סגירה', 'ok', 'אוקיי', 'close'];
function errDialogs(doc, close) {
  const dl = all(doc, DLG).filter(visible);
  const top = dl.filter((d) => !dl.some((x) => x !== d && x.contains(d)));
  const out = [];
  for (const d of top.slice(0, 3)) {
    const t = own(d);
    if (!DLG_ERR.test(t)) continue;
    const r = { t: t.slice(0, 120), closed: false };
    if (close) {
      const b = all(d, 'button,[role=button],input[type=button],a.btn,.swal2-confirm').filter(visible).find((x) => DLG_OK.includes(norm(String(x.tagName).toLowerCase() === 'input' ? x.value : own(x)).toLowerCase()));
      if (b) { b.click(); r.closed = true; r.b = norm(String(b.tagName).toLowerCase() === 'input' ? b.value : own(b)).slice(0, 10); }
    }
    out.push(r);
  }
  return out;
}
// אחרי "הצג": לכל טבלה – כותרות (כמו שהן; הסינון ב-service worker), מספר שורות, ומה יש בשורות: קישורים (רק ה-hash עם {n}) וכפתורים (רק מילות פעולה) –
// בלי טקסט של תאים. הודעות גלויות (התראה / "אין נתונים") – קצרות, הסינון ב-service worker
const ROW_ACT = new Set([...ACT, 'הצגה', 'פתח', 'פתיחה', 'צפייה', 'צפה', 'פרטים', 'עריכה', 'ערוך', 'מחק', 'מחיקה', 'ביטול', 'בטל', 'שלח', 'שליחה', 'מייל', 'העתק', 'שכפל', 'קבלה', 'חשבונית', 'תעודה', 'מסמך', 'הורד', 'הורדה', 'הדפסה']);
function rowScan(doc) {
  const tables = all(doc, 'table,[role=grid]').filter(visible).slice(0, 4).map((t) => {
    const rows = all(t, 'tbody tr,[role=row]').filter((r) => r.querySelectorAll('td,[role=gridcell],[role=cell]').length);
    const hs = new Set(), bw = new Set();
    let links = 0, btns = 0;
    for (const r of rows.slice(0, 50)) {
      for (const a of all(r, 'a[href]')) { links++; const h = String(a.getAttribute('href') || ''); if (hs.size < 5) hs.add(/^#\//.test(h) ? h.replace(/\/[^/?]*\d[^/?]*/g, '/{id}').replace(/=[^&]*/g, '={v}').slice(0, 60) : h ? '(ext)' : ''); }
      for (const b of all(r, 'button,[role=button],input[type=button]')) {
        btns++;
        const w = (String(b.tagName).toLowerCase() === 'input' ? norm(b.value) : own(b) || norm(b.getAttribute('title') || '')).toLowerCase().split(/[^a-zא-ת]+/).filter((x) => ROW_ACT.has(x));
        if (w.length && bw.size < 8) bw.add(w.join(' ').slice(0, 30));
      }
    }
    return { th: all(t, 'th,[role=columnheader]').filter((x) => !(x.closest && x.closest('tfoot'))).slice(0, 30).map((x) => own(x).slice(0, 40)), rows: rows.length, links, hrefs: [...hs].filter(Boolean), btns, bw: [...bw] };
  });
  const msgs = all(doc, '[role=alert],.alert,.toast,.toasted,.v-toast,.swal2-popup,.invalid-feedback,.text-danger,.error,.el-message,.notification,.noty_body,.no-data,.empty,.no-results')
    .filter((x) => visible(x) && !(x.closest && x.closest(DATA))).map((x) => own(x).slice(0, 80)).filter(Boolean).slice(0, 4);
  return { tables, msgs };
}
// ---------- טופס "הוסף מבצע" (0.1.26, היכרות בלבד – אף פעם לא שמירה) ----------
// formOpen: הלחיצה היחידה – רכיב שהטקסט שלו בדיוק o.text ("הוסף מבצע"), מחוץ לטבלאות, ורק כשה-hash מתחיל ב-o.at (רשימת המבצעים).
// זה החריג היחיד ל-denied, ורק כאן. קישור #/... – לא לוחצים: מחזירים את ה-hash וה-service worker מנווט אליו בכתובת מלאה בתוך /bo.
// כפתור submit (או כפתור בתוך <form> בלי type=button) – לא נלחץ. קישור לכתובת אחרת – לא נוגעים.
const F_OPEN = 'button,a,[role=button],input[type=button]';
const F_SAVE = /שמור|שמיר|שלח|אישור|סגור|סגיר|ביטול|בטל|מחק|מחיק|\b(save|submit|send|ok|close|cancel|delete|confirm)\b/i;
function formOpen(doc, o, win) {
  const T = norm(o && o.text);
  if (!T) return { found: false, err: 'no-text' };
  if (o.at && !String((win && win.location.hash) || '').startsWith(o.at)) return { found: false, err: 'wrong-hash' };
  const cand = all(doc, F_OPEN).filter((el) => visible(el) && !(el.closest && el.closest(DATA)) && (String(el.tagName).toLowerCase() === 'input' ? norm(el.value) : own(el)) === T);
  if (!cand.length) return { found: false };
  // תיקון בודק (סבב 1): אם כבר פתוח טופס / חלון עם שדות – לא לוחצים כלום ("הוסף מבצע" עלול להיות כפתור השמירה שלו)
  if (formRoot(doc, { inline: true }, win)) return { found: true, n: cand.length, err: 'form-open' };
  // קודם רכיב בתוך המסך (לא בתפריט העליון / הצדדי); אחרת – הקישור שבתפריט
  const el = cand.find((x) => !(x.closest && x.closest(F_SKIP))) || cand[0], tag = String(el.tagName).toLowerCase(), out = { found: true, n: cand.length, el: desc(el) };
  // רכיב בתוך חלון, בתוך <form> או בתוך מכל של טופס עם שדות – לא נלחץ ולא מנווטים אליו
  const box = el.closest && el.closest(F_BOX);
  if ((el.closest && (el.closest(DLG) || el.closest('form'))) || (box && fFields(box).length)) { out.err = 'in-form'; return out; }
  if (tag === 'a') {
    const h = String(el.getAttribute('href') || '').trim(), m = /^(?:\/bo\/?)?(#\/.*)$/.exec(h);
    // hash עם מילה אסורה (מלבד new / add / create / מבצע – שם המסך), למשל #/promotions/delete – לא מנווטים
    if (m && deniedLink(m[1].replace(/\b(new|add|create)\b/gi, ' '))) { out.err = 'bad-hash'; return out; }
    if (m) { out.link = m[1].slice(0, 120); return out; }
    if (h && h !== '#' && !/^javascript:/i.test(h)) { out.err = 'bad-href'; return out; }
  }
  const ty = String(el.getAttribute('type') || '').toLowerCase();
  if (ty === 'submit' || (tag === 'button' && el.form && ty !== 'button')) { out.err = 'submit'; return out; }
  el.click();
  out.done = true;
  return out;
}
const F_FIELD = 'input,select,textarea,.multiselect';
const F_SKIP = 'header,nav,.navbar,.sidebar,#store-switch-field';
const F_PERSON = /לקוח|עובד|קופאי|משתמש|סוכן|ספק|נציג|איש קשר|חבר|מועדון|אחראי|מנהל/;
const F_BOX = 'fieldset,.form-group,.form-row,.modal-body,.modal-content,.card-body,.form,.input-group,[class*=form-]';
// מילות פעולה של כפתורים בטופס (כמו screen) – שם עובד / משתמש על כפתור לא נכנס
const F_ACT = new Set([...SCR_ACT, 'הוסף', 'הוספה', 'הוספת', 'חדש', 'הבא', 'הקודם', 'חזור', 'חזרה', 'שמירה', 'סגירה', 'מבצע', 'פריט', 'פריטים', 'מוצר', 'מוצרים', 'שורה', 'ברקוד', 'next', 'back', 'save', 'cancel', 'add']);
const fFree = (el) => !(el.closest && (el.closest(DATA) || el.closest(F_SKIP)));
function fFields(rootEl) {
  return all(rootEl, F_FIELD).filter((el) => {
    if (!fFree(el)) return false;
    const tag = String(el.tagName).toLowerCase(), ty = String(el.type || '').toLowerCase();
    if (tag === 'input' && (ty === 'hidden' || ty === 'password')) return false;
    if (tag !== 'div' && el.closest && el.closest('.multiselect') && !el.classList.contains('multiselect')) return false; // השדה הפנימי של vue-multiselect – פעם אחת (כ-multiselect)
    return true;
  });
}
// השורש של הטופס: חלון גלוי עם שדות (החיצוני, האחרון = העליון) · אחרת <form> גלוי עם הכי הרבה שדות · אחרת o.main / body (רק אם עברנו מסך – o.prev)
function formRoot(doc, o, win) {
  // o.any (צפייה במבצע קיים, 0.1.26): גם חלון / מסך בלי שדות (תצוגה בלבד)
  const dl = all(doc, DLG).filter((d) => visible(d) && (fFields(d).some(visible) || (o && o.any && own(d).length)));
  const outer = dl.filter((d) => !dl.some((x) => x !== d && x.contains(d)));
  if (outer.length) return { el: outer[outer.length - 1], kind: 'dialog' };
  const fm = all(doc, 'form').filter((f) => visible(f) && fFree(f)).map((f) => ({ f, n: fFields(f).filter(visible).length })).filter((x) => x.n).sort((a, b) => b.n - a.n);
  if (fm.length && (!o || !o.prev || String(win.location.hash || '') !== o.prev || o.inline)) return { el: fm[0].f, kind: 'form' };
  if (o && o.prev && win && String(win.location.hash || '') !== o.prev) {
    const m = (o.main && all(doc, o.main).find(visible)) || doc.body;
    if (fFields(m).some(visible) || (o.any && all(m, 'table,dl,.card,.form-group,label').some((x) => visible(x) && fFree(x)))) return { el: m, kind: 'page' };
  }
  return null;
}
function fLabel(doc, el) {
  const lb0 = (x) => (x ? own(x).slice(0, 60) : '');
  let lb = null;
  const inp = el.classList && el.classList.contains('multiselect') ? el.querySelector('input') : el;
  try { lb = inp && inp.id ? doc.querySelector('label[for="' + inp.id.replace(/["\\]/g, '') + '"]') : null; } catch (e) { lb = null; }
  if (!lb && el.closest) lb = el.closest('label');
  if (!lb && el.closest) { const g = el.closest('.form-group,.title-on-top,.field,.form-field,.input-group,.col,.row'); const L = g ? all(g, 'label') : []; if (L.length === 1) lb = L[0]; else if (L.length && fFields(g).length === 1) lb = L[0]; }
  if (!lb) { const p = el.previousElementSibling; if (p && /^(label|span|b|strong)$/i.test(p.tagName)) lb = p; }
  return lb0(lb) || norm((inp && inp.getAttribute && inp.getAttribute('aria-label')) || el.getAttribute('aria-label') || '').slice(0, 60);
}
// פקד → { k, lbl, ph, req, name, id, css, hid, dis, ro, opts | optN, chk, grp, min, max, step, ml, multi } – בלי value (בלי ערכים שמולאו מראש)
function fDesc(doc, el) {
  const tag = String(el.tagName).toLowerCase(), g = (k) => (el.getAttribute ? el.getAttribute(k) : null), ms = tag !== 'input' && tag !== 'select' && tag !== 'textarea';
  const ty = String(g('type') || (tag === 'input' ? 'text' : '')).toLowerCase();
  const k = ms ? 'multiselect' : tag === 'select' ? 'select' : tag === 'textarea' ? 'textarea' : el.closest && el.closest('.vdp-datepicker') ? 'datepicker' : ty;
  const c = { k, lbl: fLabel(doc, el), css: cssPath(el) };
  const inp = ms ? el.querySelector('input') : el;
  const ph = ms ? norm((el.querySelector('.multiselect__placeholder') || {}).textContent || (inp && inp.getAttribute('placeholder')) || '') : norm(g('placeholder') || '');
  if (ph) c.ph = ph.slice(0, 60);
  const lbEl = (() => { try { return inp && inp.id ? doc.querySelector('label[for="' + inp.id.replace(/["\\]/g, '') + '"]') : null; } catch (e) { return null; } })();
  const grp = el.closest && el.closest('.form-group,.field,.title-on-top');
  if ((inp && (inp.required || (inp.getAttribute && inp.getAttribute('aria-required') === 'true'))) || /\*\s*$/.test(c.lbl) || /(^|\s)required(\s|$)/.test(String((lbEl && lbEl.className) || '') + ' ' + String((grp && grp.className) || ''))) c.req = true;
  for (const a of ['name', 'id']) { const v = inp && inp.getAttribute ? inp.getAttribute(a) : null; if (v) c[a] = String(v).slice(0, 60); }
  if (!visible(el)) c.hid = true;
  if ((inp && inp.disabled) || /multiselect--disabled/.test(String(el.className))) c.dis = true;
  if (inp && inp.readOnly && tag !== 'select') c.ro = true;
  for (const [a, kk] of [['min', 'min'], ['max', 'max'], ['step', 'step'], ['maxlength', 'ml'], ['pattern', 'pat']]) { const v = g(a); if (v != null && v !== '') c[kk] = String(v).slice(0, 30); }
  if (ty === 'checkbox' || ty === 'radio') { c.chk = !!el.checked; const fs = el.closest && el.closest('fieldset'); const lg = fs && fs.querySelector('legend'); if (lg) c.grp = own(lg).slice(0, 60); }
  if (tag === 'select' && el.multiple) c.multi = true;
  if (ms && /multiselect--multiple|multiple/.test(String(el.className))) c.multi = true;
  if (tag === 'select' || ms) {
    const op = tag === 'select' ? Array.from(el.options || []).map((x) => norm(x.textContent)) : all(el, '.multiselect__option').map((x) => norm(x.textContent));
    // פרטיות: רשימה של אנשים (לקוח / עובד / ספק…) או ארוכה מ-60 – רק המספר
    if (op.length > 60 || F_PERSON.test(c.lbl) || F_PERSON.test(c.ph || '')) c.optN = op.length; else c.opts = op.map((x) => x.slice(0, 60));
  }
  return c;
}
const fKey = (c) => [c.k, c.lbl, c.name || '', c.id || '', c.lbl ? '' : c.ph || ''].join('|'); // placeholder רק בלי תווית (ב-multiselect הוא מתחלף בבחירה)
// קריאת הטופס – קריאה בלבד: שורש, כותרות, לשוניות, שלבים, טקסטי עזרה קצרים, פקדים, כפתורים (רק הטקסט – לא נלחצים), טבלאות (כותרות + מספר שורות)
function formRead(doc, o, win) {
  const R = formRoot(doc, o || {}, win);
  if (!R) return { root: null };
  const r = R.el, uniq = (L, n, len) => [...new Set(L.map((x) => own(x).slice(0, len || 60)).filter(Boolean))].slice(0, n);
  const leaf = (L) => L.filter((x) => !L.some((y) => y !== x && x.contains(y)));
  const vis = (L) => L.filter((x) => visible(x) && fFree(x)); // תיקון בודק: גם בלי הכותרת העליונה / התפריט (F_SKIP)
  const act = (b) => (String(b.tagName).toLowerCase() === 'input' ? norm(b.value) : own(b)).toLowerCase().split(/[^a-z\u05d0-\u05ea]+/).filter((x) => F_ACT.has(x) || (x.length > 3 && /^[והבל]/.test(x) && F_ACT.has(x.slice(1)))).join(' ').slice(0, 30);
  const out = { root: { kind: R.kind, css: cssPath(r) } };
  out.heads = uniq(vis(all(r, 'h1,h2,h3,h4,h5,h6,legend,.modal-title,.card-header,.card-title,.panel-title,.section-title')), 20);
  out.tabs = uniq(vis(all(r, '[role=tab],.nav-tabs a,.nav-tabs li,.nav-link,.tab-title')), 15, 40);
  out.steps = uniq(leaf(vis(all(r, '.step,.steps li,.wizard-step,.stepper-item,[class*=step-title],[class*=step-label]'))), 12, 40);
  out.help = uniq(leaf(vis(all(r, 'small,.form-text,.help-block,.text-muted,.hint,[class*=help],.invalid-feedback,.alert,p,.note'))).filter((x) => own(x).length <= 120), 20, 120);
  const FE = fFields(r).slice(0, 120);
  out.fields = FE.map((el) => fDesc(doc, el));
  out.btns = [...new Set(vis(all(r, 'button,[role=button],input[type=button],input[type=submit],a.btn')).map(act).filter(Boolean))].slice(0, 20); // רק מילות פעולה
  // טבלאות בטופס (למשל פריטים / ברקודים במבצע): כותרות, מספר שורות, ומ-3 השורות הראשונות רק סוג התא (בלי ערכים); לא טבלאות של הכותרת העליונה / התפריט
  out.tables = all(r, 'table,[role=grid]').filter((t) => !(t.closest && t.closest(F_SKIP))).slice(0, 4).map((t) => {
    const R = all(t, 'tr,[role=row]').filter((x) => x.querySelectorAll('td,[role=gridcell],[role=cell]').length);
    return { vis: visible(t), rows: R.length, th: all(t, 'th,[role=columnheader]').slice(0, 20).map((x) => own(x).slice(0, 30)), kinds: R.slice(0, 3).map((x) => all(x, 'td,[role=gridcell],[role=cell]').slice(0, 20).map((c) => (c.querySelector('input,select,textarea') ? 'input' : cKind(own(c))))) };
  });
  // פריט / ברקוד בטופס (0.1.26): פקדים שהתווית / placeholder / שם שלהם מזכירים ברקוד / פריט / מוצר, וטבלאות שהכותרות שלהן מזכירות אותם
  const IT = /ברקוד|פריט|מוצר|מק"ט|מקט|barcode|item|product|sku/i;
  out.items = { fields: out.fields.filter((f) => IT.test([f.lbl, f.ph || '', f.name || '', f.id || ''].join(' '))).map((f) => Object.assign({ k: f.k, lbl: f.lbl }, f.ph ? { ph: f.ph } : {}, f.multi ? { multi: true } : {}, f.opts || f.optN != null ? { list: true } : {}, f.hid ? { hid: true } : {})), tables: out.tables.map((t, i) => (t.th.some((h) => IT.test(h)) ? i : -1)).filter((i) => i >= 0) };
  // תאריכים (0.1.26): פקדי תאריך / שדות שהתווית שלהם תאריך / תוקף – סוג, תווית, placeholder, ותבנית הערך בלבד (כל ספרה → 9, למשל 99/99/9999), בלי הערך
  const DT = /תאריך|תוקף|\b(from|to|start|end|date)\b/i;
  out.dates = out.fields.map((f, i) => [f, FE[i]]).filter(([f]) => /^(date|datepicker|datetime-local|month)$/.test(f.k) || (DT.test(f.lbl + ' ' + (f.ph || '')) && !/^(checkbox|radio|select|multiselect)$/.test(f.k))).slice(0, 6)
    .map(([f, el]) => { const v = String((el && el.value) || '').trim(); return Object.assign({ k: f.k, lbl: f.lbl }, f.ph ? { ph: f.ph } : {}, /^[\d\s./:-]{6,19}$/.test(v) ? { shape: v.replace(/\d/g, '9') } : {}); });
  // ברקוד מול קוד פריט (0.1.26): כפתורי בחירה / רשימה עם שתי האפשרויות, שדות נפרדים, ועמודות בטבלאות
  const BC = /ברקוד|barcode/i, IC = /קוד פריט|מק"ט|מקט|item code|sku/i, both = (t) => BC.test(t) || IC.test(t);
  out.code = { radio: out.fields.filter((f) => f.k === 'radio' && both(f.lbl)).map((f) => Object.assign({ lbl: f.lbl }, f.grp ? { grp: f.grp } : {})),
    select: out.fields.filter((f) => (f.opts || []).some((o) => BC.test(o)) && (f.opts || []).some((o) => IC.test(o))).map((f) => ({ lbl: f.lbl, opts: f.opts.filter(both) })),
    barcode: out.fields.some((f) => !/^(radio|checkbox)$/.test(f.k) && BC.test(f.lbl + ' ' + (f.ph || ''))), itemCode: out.fields.some((f) => !/^(radio|checkbox)$/.test(f.k) && IC.test(f.lbl + ' ' + (f.ph || ''))),
    cols: [...new Set(out.tables.flatMap((t) => t.th.filter(both)))] };
  // כמה פריטים במבצע (0.1.26): טבלת פריטים, רשימה מרובה, וכפתור "הוסף פריט / שורה / +" – רק מתועד, לא נלחץ
  const ADD = /^(\+|.*(הוסף|הוספת|add).*(פריט|מוצר|שורה|ברקוד|item|row|product).*)$/i;
  out.multi = { tables: out.items.tables.length, multiField: out.items.fields.some((f) => f.multi), add: [...new Set(vis(all(r, 'button,[role=button],input[type=button],a.btn')).map((b) => { const t = (String(b.tagName).toLowerCase() === 'input' ? norm(b.value) : own(b)); return t === '+' ? '+' : ADD.test(t) ? act(b) : ''; }).filter(Boolean))].slice(0, 6) };
  return out;
}
// formTypes: לכל אפשרות ברשימת "סוג מבצע" (תווית שמכילה אחד מ-o.lbl) – בוחרים אותה (רק בתוך הטופס, בלי לשמור) וקוראים אילו פקדים נוספו / נעלמו.
// <select> – רק שינוי ערך (בלי לחיצה). vue-multiselect – פוקוס על הרשימה ולחיצה על האפשרות שבתוכה בלבד; אפשרות עם מילת שמירה / אישור / סגירה – מדלגים.
// בסוף – <select> חוזר לבחירה המקורית. אף לחיצה על כפתור.
async function formTypes(doc, o, ctx) {
  const L = (o.lbl || []).map(norm).filter(Boolean), sleep = ctx.sleep, W = ctx.win;
  const find0 = () => { const R = formRoot(doc, o, W); if (!R) return null; const el = fFields(R.el).find((f) => { const t = String(f.tagName).toLowerCase(); if (t !== 'select' && !(f.classList && f.classList.contains('multiselect'))) return false; const d = fDesc(doc, f); return L.some((x) => d.lbl.includes(x) || (d.ph || '').includes(x)); }); return el ? { R, el } : null; };
  const st = () => { const R = formRoot(doc, o, W); return R ? fFields(R.el).filter(visible).map((el) => fDesc(doc, el)) : []; };
  const f0 = find0();
  if (!f0) return { none: true };
  const isSel = String(f0.el.tagName).toLowerCase() === 'select';
  const base = st(), bk = new Set(base.map(fKey));
  const optsOf = (el) => (isSel ? Array.from(el.options || []).map((x) => ({ t: norm(x.textContent), v: x.value })) : all(el, '.multiselect__option').map((x) => ({ t: norm(x.textContent) })));
  const opts = optsOf(f0.el).filter((x) => x.t && !/^(בחר|-+|—)/.test(x.t) && !(isSel && x.v === '')).slice(0, o.max || 12);
  const out = { lbl: fDesc(doc, f0.el).lbl, kind: isSel ? 'select' : 'multiselect', by: [] };
  const orig = isSel ? f0.el.value : null;
  for (const op of opts) {
    const f = find0();
    if (!f) { out.by.push({ opt: op.t, err: 'gone' }); break; }
    if (f.el !== f0.el) { out.by.push({ opt: op.t, err: 'moved' }); break; } // שדה אחר תפס את המקום – לא מזינים לו ערך
    if (isSel) setValue(f.el, op.v, W);
    else {
      try { f.el.focus(); } catch (e) { /* */ }
      fire(f.el, 'focus', W);
      await sleep(300);
      const it = all(f.el, '.multiselect__option').find((x) => norm(x.textContent) === op.t);
      if (!it || F_SAVE.test(op.t)) { out.by.push({ opt: op.t, err: it ? 'denied' : 'no-option' }); continue; }
      if (it.closest('button,a,[role=button]')) { out.by.push({ opt: op.t, err: 'denied' }); continue; }
      fire(it, 'mousedown', W); it.click();
    }
    await sleep(o.wait || 900);
    const now = st(), nk = new Set(now.map(fKey));
    out.by.push({ opt: op.t, add: now.filter((c) => !bk.has(fKey(c))), gone: base.filter((c) => !nk.has(fKey(c))).map((c) => c.lbl || c.k) });
  }
  if (isSel && f0.el.isConnected && f0.el.value !== orig) setValue(f0.el, orig, W); // רק השדה המקורי חוזר לבחירה המקורית
  return out;
}

// סוג תא בלי הערך (כמו sanitize.js cellKind)
function cKind(t) {
  const x = norm(t);
  if (!x) return 'empty';
  if (/^\d{1,3}:\d{2}(:\d{2})?$/.test(x)) return 'time';
  if (/^(?:\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?|\d{4}[./-]\d{1,2}[./-]\d{1,2})$/.test(x)) return 'date';
  if (/^[-₪\s]*\d[\d,]*(?:\.\d+)?\s*[%₪]?$/.test(x)) return 'num';
  return 'text';
}
// ---------- רשימת המבצעים הקיימים (0.1.26, היכרות – קריאה בלבד) ----------
// הטבלה הראשית: כותרות (רק שלה), מספר שורות (בלי שורות פירוט), טבלאות פנימיות (פריטים / ברקודים לכל מבצע) – כמה, האם גלויות, הכותרות של הראשונה,
// סוג התא בשורה הראשונה שלה; רכיבי הרחבה (aria-expanded / expand / toggle / +); צפייה (view) / עריכה (edit) בשורה; האם השורה נראית לחיצה. בלי טקסט של תאים
const V_TXT = ['צפייה', 'צפיה', 'צפה', 'פרטים', 'הצג', 'הצגה', 'פתח', 'view', 'details', 'show'];
const V_EYE = /(^|[\s_-])(fa-eye|eye|view|mdi-eye|bi-eye|icon-eye)([\s_-]|$)/i;
const EDIT_RE = /עריכ|ערוך|\bedit\b/i;
const V_BAD = /slash|(^|[\s_-])(off|hide|hidden|toggle|switch)([\s_-]|$)/i;
const V_SW = '.switch,.toggle,[role=switch],.custom-switch,.form-switch,.onoffswitch,.vue-js-switch';
const C_BAD = /edit|toggle|status|switch|check/i;
function plMain(doc) {
  return all(doc, 'table').filter((t) => visible(t) && fFree(t.parentElement || t) && !(t.parentElement && t.parentElement.closest('table')) && t.querySelector('th')).map((t) => ({ t, n: all(t, 'tr').filter((r) => r.closest('table') === t && r.querySelector('td')).length })).sort((a, b) => b.n - a.n).map((x) => x.t)[0] || null;
}
const plRows = (t) => all(t, 'tr').filter((r) => r.closest('table') === t && r.querySelector('td') && !r.querySelector('table') && !(r.closest('thead')));
// רכיב צפייה בשורה: טקסט / title / aria מתוך V_TXT, או אייקון עין – בלי מילה אסורה. מחזיר את הרכיב הלחיץ (button / a / role=button)
function plView(row) {
  for (const el of all(row, 'button,a,[role=button],i,span,svg')) {
    const cl = el.closest('button,a,[role=button]') || el;
    if (!row.contains(cl) || !visible(cl)) continue;
    const t = norm(own(cl)).toLowerCase(), ti = norm((cl.getAttribute('title') || '') + ' ' + (cl.getAttribute('aria-label') || '')).toLowerCase();
    const clsOf = (x) => String(typeof x.className === 'string' ? x.className : (x.className && x.className.baseVal) || '') + ' ' + String(x.getAttribute && (x.getAttribute('href') || x.getAttribute('xlink:href')) || '');
    const IC = [cl, ...all(cl, 'i,svg,span,use')];
    // תיקון בודק (צפייה סבב 1): אייקון "עין חצויה" / off / hide / toggle / switch – מתג הסתרה / הפעלה, לא צפייה; גם רכיב בתוך מתג
    if (IC.some((x) => V_BAD.test(clsOf(x))) || (cl.closest && cl.closest(V_SW))) continue;
    // title / aria שאינם מילת צפייה (למשל "הסתר") – לא
    const tiW = ti.split(/\s+/).filter(Boolean);
    if (tiW.length && !V_TXT.some((w) => tiW.includes(w))) continue;
    const icon = IC.some((x) => V_EYE.test(clsOf(x)) || /eye/i.test(String(x.getAttribute && (x.getAttribute('href') || x.getAttribute('xlink:href')) || '')));
    const ok = V_TXT.includes(t) || V_TXT.some((w) => tiW.includes(w)) || (icon && !t);
    if (ok && !denied(cl) && !EDIT_RE.test(t + ' ' + ti)) return cl;
  }
  return null;
}
function promoList(doc) {
  const t = plMain(doc);
  if (!t) return { found: false };
  const rows = plRows(t), sub = all(t, 'table');
  const out = { found: true, th: all(t, 'th').filter((x) => x.closest('table') === t && !x.closest('tfoot')).slice(0, 20).map((x) => own(x).slice(0, 30)), rows: rows.length };
  if (sub.length) {
    const s0 = sub[0], r0 = all(s0, 'tr').find((r) => r.querySelector('td'));
    out.sub = { n: sub.length, vis: sub.filter(visible).length, th: all(s0, 'th').slice(0, 15).map((x) => own(x).slice(0, 30)), rows: all(s0, 'tr').filter((r) => r.querySelector('td')).length, kinds: r0 ? all(r0, 'td').slice(0, 15).map((c) => cKind(own(c))) : [] };
  }
  out.expand = new Set([...all(t, '[aria-expanded],[class*=expand],[class*=toggle],[class*=collapse],[class*=details-control],[data-toggle]'), ...all(t, 'button,a,span').filter((x) => /^[+▸▶►⊕]$/.test(own(x)))].filter((x) => x.closest('table') === t)).size;
  const r0 = rows[0];
  if (r0) {
    const v = plView(r0);
    out.view = v ? { tag: String(v.tagName).toLowerCase(), css: cssPath(v), h: String(v.getAttribute('href') || '').replace(/\d+/g, '{n}').slice(0, 80) || undefined } : null;
    out.edit = all(r0, 'button,a,[role=button]').some((b) => EDIT_RE.test(own(b) + ' ' + (b.getAttribute('title') || '') + ' ' + (b.getAttribute('aria-label') || '')));
    let cs = ''; try { cs = (r0.ownerDocument.defaultView.getComputedStyle(r0) || {}).cursor || ''; } catch (e) { cs = ''; }
    out.rowClick = cs === 'pointer' || r0.hasAttribute('onclick') || /^(button|link)$/.test(r0.getAttribute('role') || '') || r0.hasAttribute('data-href');
  }
  return out;
}
// פתיחת מבצע קיים לצפייה (0.1.26): רק בשורה הראשונה, רק כשאין טופס / חלון פתוח. קודם רכיב צפייה (plView; קישור #/ → ה-hash בלבד, ה-SW מנווט),
// אחרת – אם השורה נראית לחיצה (rowClick) – לחיצה על תא טקסט בלי כפתורים / שדות / קישורים ובלי מילה אסורה. אם יש רק "עריכה" – בלי לחיצה (edit)
function promoView(doc, o, win) {
  if (o && o.at && !String((win && win.location.hash) || '').startsWith(o.at)) return { err: 'wrong-hash' };
  if (formRoot(doc, { inline: true }, win)) return { err: 'form-open' };
  const L = promoList(doc);
  if (!L.found || !L.rows) return { err: 'no-rows' };
  const t = plMain(doc), r0 = plRows(t)[0], v = plView(r0), out = { edit: !!L.edit };
  if (v) {
    out.how = 'view'; out.el = { tag: String(v.tagName).toLowerCase(), css: cssPath(v) };
    if (v.closest('form') || v.closest(DLG)) { out.err = 'in-form'; return out; }
    if (String(v.tagName).toLowerCase() === 'a') {
      const h = String(v.getAttribute('href') || '').trim(), m = /^(?:\/bo\/?)?(#\/.*)$/.exec(h);
      if (m && deniedLink(m[1].replace(/\b(view|show|details)\b/gi, ' ').replace(/\d+/g, ' '))) { out.err = 'bad-hash'; return out; }
      if (m) { out.link = m[1].slice(0, 120); return out; }
      if (h && h !== '#' && !/^javascript:/i.test(h)) { out.err = 'bad-href'; return out; }
    }
    const ty = String(v.getAttribute('type') || '').toLowerCase();
    if (ty === 'submit') { out.err = 'submit'; return out; }
    v.click(); out.done = true; return out;
  }
  // לחיצה על שורה – רק כשאין בה "עריכה" (אחרת השורה כנראה פותחת עריכה), לא בתוך טופס / חלון, ורק על תא טקסט "נקי":
  // בלי onclick / contenteditable / role / tabindex / מחלקת edit-toggle-status-switch-check משלו, בלי כפתורים / שדות / אייקונים / תוויות בתוכו.
  // עדיפות לתא שהכותרת שלו "שם" / "תיאור"
  if (L.rowClick && !L.edit && !(r0.closest('form') || r0.closest(DLG))) {
    const ths = all(t, 'th').filter((x) => x.closest('table') === t && !x.closest('tfoot')).map((x) => own(x));
    const clean = (x) => visible(x) && own(x) && !['onclick', 'contenteditable', 'role', 'tabindex'].some((a) => x.hasAttribute(a)) && !C_BAD.test(String(x.className || ''))
      && !x.querySelector('button,a,input,select,textarea,[role],[onclick],[contenteditable],[tabindex],i,svg,label') && !deniedLink(own(x));
    const tds = all(r0, 'td').filter((x) => x.closest('tr') === r0);
    const c = tds.find((x, i) => clean(x) && /שם|תיאור/.test(ths[i] || '')) || tds.find(clean);
    if (c) { out.how = 'row'; c.click(); out.done = true; return out; }
  }
  out.how = L.edit ? 'edit-only' : 'none';
  return out;
}
const api = { OPS, DENY_HE, denied, deniedLink, norm, find, setValue, onPath, runSteps, peek, monthYear, pickCal, histRows, queueRows, controls, screen, isLogin, dateFor, fill, cssPath, b64bytes, branchCur, branchPick, branchDiag, lists, errDialogs, rowScan, formOpen, formRead, formTypes, F_SAVE, promoList, promoView };
if (typeof module === 'object' && module.exports) module.exports = api; else root.CxSel = api;
})(typeof self !== 'undefined' ? self : this);
