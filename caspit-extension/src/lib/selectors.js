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
  return { found: true, cur: el ? brOf(el.textContent, N) : '', open: msOpen(f), opts: all(f, cfg.opt).map((o) => brOf(o.textContent, N)).filter(Boolean) };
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
// 0.1.35 (תקלה 26.11–10.12, brd: אחרי focus+click השם הוצג אבל הרשימה נשארה פתוחה, כספית לא טענה מחדש, ואחרי הטעינה שלנו – חזר):
// בעל העסק (בדיקה ידנית): לוחצים על הפקד, הרשימה נפתחת, לוחצים על הסניף – ובערך 5 שניות אחר כך הוא באמת מתחלף; F5 לפני כן מחזיר.
// לכן הבחירה "נגמרת" כמו אצל משתמש: פתיחת הפקד, לחיצה מלאה על האפשרות (mouseover/mousedown/mouseup/click), ואם הרשימה עדיין פתוחה –
// יציאה מהפקד (blur, branchClose – מ-brSet אחרי 1.5 שניות), כמו vue-multiselect deactivate. method (ctx.m / ברירת מחדל click):
//   click – כמו למעלה; key – פוקוס, חיצים עד שהאפשרות המסומנת (multiselect__option--highlight) היא הסניף המבוקש, ורק אז Enter, ואז יציאה;
//   focus – הדרך הישנה (עד 0.1.34), רק לבדיקות / השוואה.
// אף פעם לא כותבים ל-localStorage – רק אירועים על הפקד עצמו. ev = מה שנשלח (לאבחון)
const msOpen = (f) => { const wr = f.querySelector('.multiselect__content-wrapper'); return !!(wr && visible(wr)); };
function keyEv(el, type, key, code, win) {
  const W = win || (el.ownerDocument && el.ownerDocument.defaultView) || root;
  const e = new (W.KeyboardEvent || W.Event)(type, { bubbles: true, cancelable: true, key, code: key });
  try { Object.defineProperty(e, 'keyCode', { get: () => code }); Object.defineProperty(e, 'which', { get: () => code }); } catch (x) { /* */ }
  el.dispatchEvent(e);
}
function msBlur(f, box, win) {
  const inp = f.querySelector('.multiselect__input,input');
  for (const el of [inp, box]) {
    if (!el) continue;
    try { if (el.blur) el.blur(); } catch (e) { /* */ }
    const W = win || root;
    el.dispatchEvent(new (W.FocusEvent || W.Event)('blur', { bubbles: false }));
    el.dispatchEvent(new (W.FocusEvent || W.Event)('focusout', { bubbles: true }));
  }
}
// סגירת הרשימה אם נשארה פתוחה (יציאה מהפקד) → { ev, open }
function branchClose(doc, cfg, win) {
  const f = all(doc, cfg.field)[0];
  if (!f) return { ev: [], open: null };
  if (!msOpen(f)) return { ev: [], open: false };
  msBlur(f, f.querySelector(cfg.box) || f, win);
  return { ev: ['blur'], open: msOpen(f) };
}
// 0.1.35: חתימה (מספר, בלי הערכים) של ערכי האחסון שקשורים לחנות/סניף (למשל positive.bo.store_id) – קריאה בלבד, כדי לדעת שכספית
// שמרה את הבחירה לפני שאנחנו טוענים מחדש. הערכים עצמם לא יוצאים מהדף. null = אין מפתח כזה / לא נקרא
function brStoreSig(win) {
  let h = 5381, n = 0;
  for (const st of ['localStorage', 'sessionStorage']) {
    try {
      const S = win[st];
      const K = []; for (let i = 0; i < S.length; i++) { const k = String(S.key(i)); if (/store|branch|shop/i.test(k)) K.push(k); }
      for (const k of K.sort()) { const v = st + k + '=' + String(S.getItem(k)); n++; for (let i = 0; i < v.length; i++) h = ((h * 33) ^ v.charCodeAt(i)) >>> 0; }
    } catch (e) { /* */ }
  }
  return n ? h : null;
}
// 0.1.51 (כספית האמיתית 15.12: הבחירה ב"יהודה הנשיא" לא נקלטה, ls:'same'; המפתחות l:positive.bo.store_id, l:Service.AutoEmployeeStore):
// ערכי האחסון של חנות/סניף – קריאה בלבד. הערך יוצא רק אם הוא מספר שלם קצר (/^\d{1,6}$/, או JSON שהוא מספר כזה / מחרוזת של ספרות כאלה);
// אחרת רק סוג ואורך. → [{ s:'l'|'s', k, v }] | [{ s, k, t:'json'|'str', len }] (עד 10; [] בלי מפתחות כאלה)
const BR_ID_KEY = 'positive.bo.store_id', BR_ID_RAW = /^"?\d{1,6}"?$/;
const brIdOf = (raw) => {
  const s = String(raw == null ? '' : raw);
  if (/^\d{1,6}$/.test(s)) return { v: +s };
  try { const j = JSON.parse(s); if ((typeof j === 'number' && Number.isInteger(j) && j >= 0 && j <= 999999) || (typeof j === 'string' && /^\d{1,6}$/.test(j))) return { v: +j }; return { t: 'json' }; } catch (e) { return { t: 'str' }; }
};
function brStoreVals(win) {
  const out = [];
  for (const st of ['localStorage', 'sessionStorage']) {
    try {
      const S = win[st];
      for (let i = 0; i < S.length && out.length < 10; i++) {
        const k = String(S.key(i));
        if (!/store|branch|shop/i.test(k)) continue;
        const raw = S.getItem(k), x = brIdOf(raw), o = { s: st[0], k: k.replace(/[^\w.-]/g, '?').slice(0, 40) };
        out.push(x.v != null ? Object.assign(o, { v: x.v }) : Object.assign(o, { t: x.t, len: String(raw == null ? '' : raw).length }));
      }
    } catch (e) { /* */ }
  }
  return out;
}
// הערך הנוכחי של positive.bo.store_id (localStorage) מתוך brStoreVals, או null
const brIdCur = (vals) => { const e = (Array.isArray(vals) ? vals : []).find((x) => x && x.s === 'l' && x.k === BR_ID_KEY && Number.isInteger(x.v)); return e ? e.v : null; };
// למידת המיפוי סניף → positive.bo.store_id (רק כשהסניף זוהה בוודאות ושמו מתוך names, ורק ערך מספרי). → { brIds, brIdsAt } חדשים, או null (אין שינוי)
// 0.1.57 (כספית האמיתית, סנכרון ידני על 0.1.55: brIds {יהודה הנשיא: X, נחל לכיש: X} – כנראה השם המוצג התחלף לפני הערך באחסון, והלמידה דרסה; ואז
// brLsPlan החזיר 'same' והמעבר נכשל): (1) תיקון – ערך שמופיע תחת שני שמות או יותר נמחק מכולם (גם brIdsAt), והלמידה הנכונה הבאה תשלים;
// (2) לא לומדים ערך שסניף אחר כבר מחזיק (בלי שינוי – null, או המיפוי המתוקן אם היה תיקון)
function brIdLearn(ids0, at0, name, vals, names, now) {
  const ids = Object.assign({}, ids0 || {}), at = Object.assign({}, at0 || {}), cnt = new Map();
  for (const k of Object.keys(ids)) if (Number.isInteger(ids[k])) cnt.set(ids[k], (cnt.get(ids[k]) || 0) + 1);
  let fix = false;
  for (const k of Object.keys(ids)) if (cnt.get(ids[k]) > 1) { delete ids[k]; delete at[k]; fix = true; }
  const res = () => (fix ? { brIds: ids, brIdsAt: at } : null);
  const id = brIdCur(vals);
  if (id == null || !Array.isArray(names) || !names.includes(name)) return res();
  if (Object.keys(ids).some((k) => k !== name && ids[k] === id)) return res();
  if (ids[name] === id && at[name]) return res();
  ids[name] = id; at[name] = now;
  for (const k of Object.keys(ids)) if (!names.includes(k)) { delete ids[k]; delete at[k]; }
  return { brIds: ids, brIdsAt: at };
}
// החלטה על החלפת סניף דרך האחסון (שיטה 'ls'): רק כשמופעל (on), הערך של היעד ידוע, הערך הנוכחי ידוע ושונה ממנו, ואף סניף אחר לא ממופה לאותו ערך.
// o: true/false (branch.lsSet), או { on, rd2 } – סבב בדיקה 1: רק כשהסבב השני של השיטות הרגילות באמת רץ (rd2 === false → rd1)
// → { go:true, id, cur } | { go:false, why: off / rd1 / unk / nocur / same / amb }
function brLsPlan(ids, name, vals, o) {
  const on = o && typeof o === 'object' ? o.on : o;
  if (!on) return { go: false, why: 'off' };
  if (o && typeof o === 'object' && o.rd2 === false) return { go: false, why: 'rd1' };
  const id = ids && Number.isInteger(ids[name]) ? ids[name] : null;
  if (id == null) return { go: false, why: 'unk' };
  if (Object.keys(ids).some((k) => k !== name && ids[k] === id)) return { go: false, why: 'amb' }; // 0.1.57: לפני 'same' – מיפוי כפול מתגלה ראשון
  const cur = brIdCur(vals);
  if (cur == null) return { go: false, why: 'nocur' };
  if (cur === id) return { go: false, why: 'same' };
  return { go: true, id, cur };
}
// סבב בדיקה 1: הערך הגולמי של positive.bo.store_id – רק אם בצורה מספרית קצרה (לרשומת ההחזרה brLsUndo), אחרת null. → { raw, v } | null
function brStoreRaw(win) {
  try { const raw = win.localStorage.getItem(BR_ID_KEY); if (raw == null || !BR_ID_RAW.test(raw)) return null; const x = brIdOf(raw); return x.v != null ? { raw, v: x.v } : null; } catch (e) { return null; }
}
// כתיבה ל-localStorage positive.bo.store_id בלבד (שום מפתח אחר). id – ערך חדש (רק אם הערך הנוכחי מספרי; באותה צורה – עם / בלי מירכאות);
// prev – החזרת הערך הקודם בדיוק כמו שהיה (רק בצורה מספרית). → { ok, prev } (prev – הערך הגולמי שהיה, להחזרה) | { ok:false, why }
function brStoreSet(win, id, prev) {
  let S; try { S = win.localStorage; } catch (e) { return { ok: false, why: 'ls' }; }
  if (!S) return { ok: false, why: 'ls' };
  const cur = S.getItem(BR_ID_KEY);
  let v;
  if (prev != null) v = String(prev);
  else {
    if (cur == null || !BR_ID_RAW.test(cur) || !Number.isInteger(id) || id < 0 || id > 999999999) return { ok: false, why: 'cur' };
    v = /^"/.test(cur) ? JSON.stringify(String(id)) : String(id);
  }
  if (!BR_ID_RAW.test(v)) return { ok: false, why: 'val' };
  try { S.setItem(BR_ID_KEY, v); } catch (e) { return { ok: false, why: 'set' }; }
  return { ok: S.getItem(BR_ID_KEY) === v, prev: cur };
}
// 0.1.51: אבחון שורה ברשימת העובדים (שורות בלי "שעות לעובד") – בלי שמות ובלי ערכים: סוג כל פקד בשורה (תג + מילות פעולה מהרשימה הלבנה SCR_ACT,
// מהטקסט / title / aria-label), "שעות לעובד" שקיים אבל מוסתר (hrs-hid), ארוך (hrs-long) או רק ב-title / aria (hrs-ttl), ומספר התאים הלא ריקים. → { k:[…], c }
const EMP_HRS = /שעות לעובד/;
function empRowDiag(els) {
  const K = [], seen = new Set();
  let c = 0, hrsEl = false;
  for (const r of els || []) {
    for (const x of all(r, '[col-id],td')) if (norm(x.textContent)) c++;
    for (const el of all(r, 'a,button,[role=button],input[type=button],[title],[aria-label]')) {
      if (seen.has(el) || K.length >= 12) continue;
      seen.add(el);
      const tag = String(el.tagName).toLowerCase(), t = tag === 'input' ? norm(el.value) : norm(el.textContent);
      const ta = [el.getAttribute('title'), el.getAttribute('aria-label')].filter(Boolean).map(norm).join(' ');
      let k;
      if (EMP_HRS.test(t)) k = 'hrs' + (!visible(el) ? '-hid' : t.length > 30 ? '-long' : '');
      else if (EMP_HRS.test(ta)) k = 'hrs-ttl';
      else { const w = [...new Set((t + ' ' + ta).toLowerCase().split(/[^a-zא-ת]+/).filter((x) => SCR_ACT.has(x)))].sort().slice(0, 3); k = w.join('+'); }
      if (/^hrs/.test(k)) hrsEl = true;
      K.push(tag + (k ? ':' + k : ''));
    }
    if (!hrsEl && EMP_HRS.test(norm(r.textContent))) { hrsEl = true; K.push('txt:hrs'); }
  }
  return { k: K, c };
}
async function branchPick(doc, cfg, name, ctx) {
  const f = all(doc, cfg.field)[0];
  if (!f) return { ok: false, why: 'no-field' };
  const N = brNames(cfg), want = norm(name), ev = [], m = (ctx && ctx.m) || 'click';
  const sel = f.querySelector('select');
  if (sel) {
    const so = Array.from(sel.options || []).find((x) => brOf(x.textContent, N) === want);
    if (!so) return { ok: false, why: 'no-opt' };
    setValue(sel, so.value, ctx.win);
    ev.push('select');
  } else {
    const opt = () => all(f, cfg.opt).find((o) => brOf(o.textContent, N) === want);
    if (!opt()) return { ok: false, why: 'no-opt' };
    const box = f.querySelector(cfg.box) || f, inp = f.querySelector('.multiselect__input');
    const waitOpen = async () => { for (let k = 0; k < 10 && !visible(opt()); k++) await ctx.sleep(200); return visible(opt()); };
    if (m === 'focus') {
      try { box.focus(); } catch (e) { /* */ }
      fire(box, 'focus', ctx.win); ev.push('focus');
      await waitOpen();
      const o = opt();
      if (!o) return { ok: false, why: 'no-opt' };
      fire(o, 'mousedown', ctx.win);
      o.click(); ev.push('click');
    } else {
      // פתיחה כמו משתמש: לחיצה על אזור הפקד (הדפדפן נותן לו פוקוס → vue-multiselect activate)
      const tags = f.querySelector('.multiselect__tags') || box;
      if (!msOpen(f)) {
        fire(tags, 'mousedown', ctx.win);
        try { box.focus(); } catch (e) { /* */ }
        fire(box, 'focus', ctx.win);
        fire(tags, 'mouseup', ctx.win); fire(tags, 'click', ctx.win); ev.push('open');
        if (!(await waitOpen())) { const ar = f.querySelector('.multiselect__select'); if (ar) { fire(ar, 'mousedown', ctx.win); ev.push('arrow'); await waitOpen(); } }
      }
      const o = opt();
      if (!o || !visible(o)) return { ok: false, why: 'closed', ev };
      if (m === 'key') {
        const tgt = inp || box, hl = () => f.querySelector('.multiselect__option--highlight');
        try { tgt.focus(); } catch (e) { /* */ }
        let hit = false;
        for (let k = 0; k <= Math.min(12, all(f, cfg.opt).length + 1); k++) {
          const h = hl();
          if (h && brOf(h.textContent, N) === want) { hit = true; break; }
          keyEv(tgt, 'keydown', 'ArrowDown', 40, ctx.win); keyEv(tgt, 'keyup', 'ArrowDown', 40, ctx.win); ev.push('down');
          await ctx.sleep(120);
        }
        if (!hit) return { ok: false, why: 'no-hl', ev }; // לא בטוח איזו אפשרות מסומנת – לא לוחצים Enter
        keyEv(tgt, 'keydown', 'Enter', 13, ctx.win); keyEv(tgt, 'keypress', 'Enter', 13, ctx.win); keyEv(tgt, 'keyup', 'Enter', 13, ctx.win); ev.push('enter');
      } else {
        fire(o, 'mouseover', ctx.win); fire(o, 'mouseenter', ctx.win);
        fire(o, 'mousedown', ctx.win); fire(o, 'mouseup', ctx.win);
        o.click(); ev.push('click');
      }
      // הרשימה שנשארה פתוחה נסגרת ב-brSet (branchClose) – לא כאן, כי כספית עשויה לטעון את הדף מחדש מיד אחרי הלחיצה
    }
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
// ---------- טופסי מבצע (0.1.28, היכרות בלבד – החלטת בעל העסק 2.12) ----------
// רשימת המבצעים: הטבלה הגלויה הראשונה שלא בתוך חלון; מספר השורות בלבד (-1 = אין טבלה). אחרי כל טופס סופרים שוב – שינוי = אזעקה
// הלחיצות היחידות: "הוסף מבצע" (טקסט מדויק מהרשימה הקצרה, אף פעם לא "ייבוא") ו"עריכה" בשורה הראשונה. בטופס – רק פתיחת רשימות לקריאה, בלי בחירה, בלי הקלדה, בלי כפתורים
const PROMO_ADD = ['הוסף מבצע', 'הוספת מבצע', 'מבצע חדש'];
const PROMO_EDIT = 'עריכה';
const PROMO_NAV = 'header,nav,aside,.navbar,.sidebar,[role=navigation],[role=menu],[role=menubar]';
const promoTable = (doc) => all(doc, 'table,[role=grid]').filter(visible).find((t) => !(t.closest && t.closest(DLG))) || null;
const promoDataRows = (t) => all(t, 'tbody tr,[role=row]').filter((r) => r.querySelectorAll('td,[role=gridcell],[role=cell]').length);
function promoRows(doc) { const t = promoTable(doc); return t ? promoDataRows(t).length : -1; }
// 0.1.29: שורת הסיכום של ag-grid – .ag-paging-row-summary-panel (ref / data-ref: lbFirstRowOnPage / lbLastRowOnPage / lbRecordCount),
// ו-.ag-paging-page-summary-panel (lbCurrent / lbTotal). רק מספרים; "more" (לא ידוע) → null
function agSum(doc) {
  const num = (e) => { const t = e ? norm(own(e)).replace(/[,\s]/g, '') : ''; return /^\d{1,6}$/.test(t) ? +t : null; };
  const pick = (root, k) => (root ? root.querySelector('[ref=' + k + '],[data-ref=' + k + ']') : null);
  const rs = all(doc, '.ag-paging-row-summary-panel').find(visible) || null, ps = all(doc, '.ag-paging-page-summary-panel').find(visible) || null;
  const nums = rs ? all(rs, '.ag-paging-row-summary-panel-number') : [];
  const o = { first: num(pick(rs, 'lbFirstRowOnPage') || nums[0]), last: num(pick(rs, 'lbLastRowOnPage') || nums[1]), total: num(pick(rs, 'lbRecordCount') || nums[2]), page: num(pick(ps, 'lbCurrent')), pages: num(pick(ps, 'lbTotal')) };
  if (rs) o.txt = own(rs).slice(0, 80);
  return o;
}
// 0.1.28 (הערת בודק): הרשימה עלולה להיות מחולקת לעמודים – גם המספר הכולל אם מוצג ("סה"כ 12", "מתוך 12", "12 רשומות"), והאם יש מחלק עמודים
const PROMO_TOTAL = /(?:סה"?כ|סך הכל|מתוך|total|of)\s*:?\s*(\d{1,6})|(\d{1,6})\s*(?:רשומות|שורות|מבצעים|תוצאות|records|rows|entries)/i;
function promoCount(doc) {
  const t = promoTable(doc);
  if (!t) return { n: -1, total: null, pager: false };
  const n = promoDataRows(t).length;
  const pager = all(doc, '.pagination,[class*=paginat],[aria-label*=pagination i],.page-item,.ag-paging-panel').some((e) => visible(e) && !(e.closest && e.closest(DLG)));
  // 0.1.29: ag-grid (כספית האמיתית) – המספר הכולל משורת הסיכום של מחלק העמודים ("1 עד 19 מתוך 57"), לפני החיפוש הכללי
  let total = agSum(doc).total;
  if (total == null) for (const e of all(doc, '.pagination,[class*=paginat],.ag-paging-panel,.total,[class*=total],[class*=count],small,span,div,p,label')) {
    if (!visible(e) || (e.closest && (e.closest(DATA) || e.closest(DLG) || e.closest(PROMO_NAV)))) continue;
    const tx = own(e);
    if (!tx || tx.length > 60) continue;
    const m = PROMO_TOTAL.exec(tx);
    if (m) { total = +(m[1] || m[2]); break; }
  }
  return { n, total, pager };
}
// חלון גלוי שיש בו שדות (טופס במודל) – או null
function promoModal(doc) {
  const dl = all(doc, DLG).filter(visible).filter((d) => d.querySelector('input,select,textarea,.multiselect,[role=combobox]'));
  return dl.filter((d) => !dl.some((x) => x !== d && x.contains(d)))[0] || null;
}
// מותר ללחוץ רק על רכיב שלא שולח טופס ושלא יוצא מ-/bo: קישור – רק #/..., # או ריק; כפתור בתוך form – רק type=button
function promoSafeClick(el) {
  const tag = String(el.tagName).toLowerCase(), ty = String(el.getAttribute('type') || '').toLowerCase();
  if (tag === 'a') { const h = String(el.getAttribute('href') || ''); if (h && h !== '#' && !/^#\/[\w\-/?=&.%]*$/.test(h) && !/^javascript:\s*void\(0\);?$/i.test(h)) return 'bad-href'; }
  if (tag === 'input' && ty !== 'button') return 'submit';
  if (el.hasAttribute && el.hasAttribute('form')) return 'submit'; // הערת בודק: כפתור שמשויך לטופס מבחוץ (form=)
  if (tag === 'button' && (ty === 'submit' || (ty !== 'button' && el.closest && el.closest('form')))) return 'submit';
  return '';
}
const promoClickDesc = (el, extra) => Object.assign({ tag: String(el.tagName).toLowerCase(), css: cssPath(el) }, String(el.tagName).toLowerCase() === 'a' && /^#\//.test(String(el.getAttribute('href') || '')) ? { h: String(el.getAttribute('href')).slice(0, 80) } : {}, extra || {});
// "הוסף מבצע": טקסט מדויק בלבד (הרשימה הקצרה), מחוץ לטבלאות; קודם בתוכן הדף, ורק אם אין – גם בתפריט. לחיצה אחת בלבד
function promoAdd(doc) {
  const tx = (el) => norm(String(el.tagName).toLowerCase() === 'input' ? el.value : own(el));
  const cand = all(doc, 'button,a,[role=button],input[type=button]').filter(visible).filter((el) => !(el.closest && el.closest(DATA)) && PROMO_ADD.includes(tx(el)));
  const page = cand.filter((el) => !(el.closest && el.closest(PROMO_NAV)));
  const el = page[0] || cand[0];
  if (!el) return { found: false };
  const bad = promoSafeClick(el);
  const d = promoClickDesc(el, { t: tx(el), where: page.length ? 'page' : 'menu', n: cand.length });
  if (bad) return { found: true, done: false, err: bad, el: d };
  el.click();
  return { found: true, done: true, el: d };
}
// "עריכה" בשורה הראשונה של הרשימה. 0.1.29 (דוח 0.1.28: נלחץ span בתוך תא ag-grid, ולא הכפתור – הטופס לא נפתח):
// מועמדים = כפתורים / קישורים בשורה, וסמל עם title / aria-label של עריכה שאינו בתוך כפתור. סימן עריכה: טקסט / title / aria-label עם "עריכ" / "ערוך" / edit,
// או class של סמל עיפרון / עריכה. לוחצים רק על מועמד יחיד עם סימן עריכה (ובלי מילה של מחיקה / ביטול / שכפול). בלי סימן – אף פעם (רק רישום המועמדים).
// תיקון בודק 0.1.29 (סבב 1): סימן עריכה רק כמילה שלמה (fa-credit-card אינו עריכה), בלי מסלול "כפתור יחיד", והעמימות נבדקת על כל כפתורי השורה
const EDIT_SIG = /(^|[^\u05d0-\u05eaA-Za-z])[לה]?(עריכה|עריכת|ערוך|edit)(?=$|[^\u05d0-\u05eaA-Za-z])/i;
const EDIT_ICON_T = /^(fa-pencil|fa-pencil-alt|fa-pencil-square|fa-pencil-square-o|fa-edit|fa-pen|fa-pen-alt|fa-pen-square|fa-pen-to-square|glyphicon-pencil|bi-pencil|bi-pencil-square|mdi-pencil|icon-pencil|icon-edit|pencil|edit)$/i;
const EDIT_ICON = { test: (c) => String(c || '').split(/\s+/).some((t) => EDIT_ICON_T.test(t)) };
const EDIT_BAD = /מחק|מחיק|ביטול|בטל|שכפ|העתק|הדפס|הסר|delete|remove|trash|cancel|times|close|copy|clone|print|danger/i;
const clsOf = (e) => String(e && typeof e.className === 'string' ? e.className : (e && e.getAttribute && e.getAttribute('class')) || '').replace(/\d{3,}/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
const iconOf = (el) => { const i = [el].concat(all(el, 'i,svg,span,img')).find((x) => /(^|[\s-])(fa|icon|glyphicon|mdi|bi|material|pencil|edit|trash)/i.test(clsOf(x)) && x !== el) || null; return i ? clsOf(i) : ''; };
function colOf(doc, el) {
  const cell = el.closest && el.closest('[role=gridcell],td,.ag-cell');
  if (!cell) return '';
  const id = cell.getAttribute('col-id');
  if (id) { const h = all(doc, '.ag-header-cell[col-id]').find((x) => x.getAttribute('col-id') === id); return h ? own(h.querySelector('.ag-header-cell-text') || h).slice(0, 40) : ''; }
  const t = cell.closest('table'), i = Array.prototype.indexOf.call(cell.parentElement.children, cell), th = t ? all(t, 'thead th')[i] : null;
  return th ? own(th).slice(0, 40) : '';
}
function promoEdit(doc) {
  const t = promoTable(doc);
  if (!t) return { found: false, list: false };
  const r = promoDataRows(t)[0];
  if (!r) return { found: false, rows: 0 };
  const at = (el, k) => norm(el.getAttribute(k) || '');
  let C = all(r, 'button,a,[role=button],input[type=button]').filter(visible);
  C = C.concat(all(r, '[title],[aria-label]').filter(visible).filter((e) => !C.includes(e) && !(e.closest && e.closest('button,a,[role=button]')) && EDIT_SIG.test(at(e, 'title') + ' ' + at(e, 'aria-label'))));
  C = C.filter((e) => !C.some((x) => x !== e && x.contains(e)));
  const info = C.map((el) => {
    const tx = norm(String(el.tagName).toLowerCase() === 'input' ? el.value : own(el)), ti = at(el, 'title'), ar = at(el, 'aria-label'), ic = iconOf(el);
    const by = EDIT_SIG.test(tx) ? 'text' : EDIT_SIG.test(ti) ? 'title' : EDIT_SIG.test(ar) ? 'aria' : EDIT_ICON.test(ic) ? 'icon' : '';
    const bad = EDIT_BAD.test([tx, ti, ar, ic, clsOf(el)].join(' '));
    return { el, by, bad, d: Object.assign({ tag: String(el.tagName).toLowerCase(), cls: clsOf(el) }, tx ? { t: tx.slice(0, 40) } : {}, ti ? { title: ti.slice(0, 40) } : {}, ar ? { aria: ar.slice(0, 40) } : {}, ic ? { icon: ic } : {}, { col: colOf(doc, el) }, by ? { sig: by } : {}, bad ? { bad: true } : {}) };
  });
  const cands = info.slice(0, 8).map((x) => x.d); // רק הדוח מקוצר ל-8; העמימות – על כל הכפתורים
  const P = info.filter((x) => x.by && !x.bad);
  const hit = P.length === 1 ? P[0] : null;
  if (!hit) return P.length > 1 ? { found: true, done: false, err: 'ambiguous', cands } : { found: false, cands };
  const el = hit.el;
  const bad = promoSafeClick(el);
  const d = promoClickDesc(el, { by: hit.by });
  if (bad) return { found: true, done: false, err: bad, el: d, cands };
  el.click();
  return { found: true, done: true, el: d, cands };
}
// רשימת המבצעים (0.1.29): כותרות העמודות כמו שהן, שורת הסיכום של ag-grid, ותוויות המסננים / תיבות הסימון של הרשימה (ממשק קבוע, לא נתונים)
function promoList(doc) {
  const t = promoTable(doc);
  const cols = t ? all(t, '.ag-header-cell-text,[role=columnheader],thead th').filter(visible).filter((e, i, A) => !A.some((x) => x !== e && x.contains(e))).map((e) => own(e).slice(0, 80)).slice(0, 40) : [];
  const out = [], seen = new Set();
  for (const e of all(doc, 'label,.checkbox,.filter-label,input[placeholder]')) {
    if (out.length >= 20) break;
    if (!visible(e) || (e.closest && (e.closest(DATA) || e.closest(DLG) || e.closest(PROMO_NAV) || e.closest('#store-switch-field,.ag-root-wrapper')))) continue;
    const isIn = String(e.tagName).toLowerCase() === 'input';
    const x = isIn ? norm(e.getAttribute('placeholder')) : own(e);
    const cb = !isIn && !!e.querySelector('input[type=checkbox],input[type=radio]');
    const k = (isIn ? 'ph' : cb ? 'cb' : 'lbl') + '|' + x;
    if (!x || x.length > 120 || seen.has(k) || (String(e.tagName).toLowerCase() === 'label' && e.closest('.checkbox') && seen.has('cb|' + x))) continue;
    seen.add(k); out.push(Object.assign({ k: isIn ? 'ph' : cb ? 'cb' : 'lbl', t: x.slice(0, 80) }));
  }
  return { cols, ag: !!(t && t.closest && t.closest('.ag-root-wrapper,.ag-root')), sum: agSum(doc), filters: out };
}
// 0.1.33: ערכי המבצעים (היכרות, קריאה בלבד): מזהי המבצעים בעמוד הנוכחי של ag-grid (העמודה "מזהה" – רק מספר), והעמודה "מבצע פעיל" בצורה קצרה
// (תיבת סימון → cb, טקסט קצר מרשימה קבועה → t, סמל → ic). שורה שמפוצלת בין מכלים (עמודה נעוצה) מאוחדת לפי row-index. בלי שום לחיצה
const PV_ACT_T = new Set(['כן', 'לא', 'פעיל', 'לא פעיל', 'true', 'false', 'v', 'x', '✓', '✔', '✗', '✘', '1', '0']);
function pvRows(doc) {
  const H = all(doc, '.ag-header-cell[col-id]').filter((h) => !h.closest(DLG));
  const col = (t) => { const x = H.filter((h) => norm(own(h.querySelector('.ag-header-cell-text') || h)) === t); return x.length === 1 ? x[0].getAttribute('col-id') : null; };
  const idC = col('מזהה'), acC = col('מבצע פעיל'), s = agSum(doc);
  const out = { idCol: !!idC, actCol: !!acC, sum: { first: s.first, last: s.last, total: s.total, page: s.page, pages: s.pages }, rows: [], bad: 0, h: String(doc.defaultView.location.hash || ''), modal: !!promoModal(doc) };
  if (!idC) return out;
  const actOf = (c) => {
    const w = c.querySelector('.ag-checkbox-input-wrapper'); if (w) return { cb: w.classList.contains('ag-checked') };
    const cb = c.querySelector('input[type=checkbox]'); if (cb) return { cb: !!cb.checked };
    const t = norm(own(c)).toLowerCase();
    if (t && t.length <= 10 && PV_ACT_T.has(t)) return { t };
    const ic = iconOf(c);
    return ic ? { ic: ic.replace(/\d/g, '').slice(0, 40) } : { t: t ? '?' : '' };
  };
  const M = new Map();
  for (const r of all(doc, '.ag-row')) {
    if (r.closest(DLG) || !visible(r)) continue;
    const k = r.getAttribute('row-index') || r.getAttribute('row-id');
    if (k == null) continue;
    const x = M.get(k) || {};
    const ci = all(r, '[col-id]').find((c) => c.getAttribute('col-id') === idC), ca = acC ? all(r, '[col-id]').find((c) => c.getAttribute('col-id') === acC) : null;
    if (ci) x.id = norm(own(ci));
    if (ca) x.a = actOf(ca);
    M.set(k, x);
  }
  for (const [k, x] of [...M.entries()].sort((a, b) => +a[0] - +b[0])) {
    if (x.id == null) continue;
    if (!/^\d{1,10}$/.test(x.id)) { out.bad++; continue; }
    out.rows.push(Object.assign({ k: +k || 0, id: x.id }, x.a ? { a: x.a } : {}));
  }
  return out;
}
// כפתור "הבא" של מחלק העמודים של ag-grid – רק בתוך .ag-paging-panel מחוץ לחלון: ref / data-ref="btNext", או סמל ag-icon-next, או aria-label / טקסט "הבא" / Next.
// מושבת (ag-disabled / aria-disabled / disabled – גם על הרכיב הפנימי) → לא לוחצים. זו הלחיצה היחידה בסבב (מעבר עמוד ברשימה – לא נוגע במבצע)
// 0.1.35 (כספית האמיתית: pageErr 'not-found', נקראו 19 מתוך 81): בגרסאות ag-grid שבהן "הבא" הוא div[ref=btNext] ובתוכו <button class="ag-paging-button">
// (או סמל + כפתור) נמצאו שני מועמדים מקוננים – וזה נחשב "לא נמצא". עכשיו מועמדים מקוננים זה בזה הם כפתור אחד (לוחצים על החיצוני – ה-ref,
// שאליו ag-grid מאזין; הלחיצה על הפנימי הייתה עולה אליו ממילא). כמה מחלקי עמודים גלויים – רק זה שבאותה טבלה כמו העמודה "מזהה".
// בכישלון: pd – תיאור מסונן של המחלק (מספר מחלקים / כפתורים, ולכל כפתור: תגית, ref מרשימה סגורה, aria-label מרשימה סגורה, סמל ag-icon-*, מושבת) לאבחון
const PV_REF = ['btFirst', 'btPrevious', 'btNext', 'btLast'];
const PV_NEXT_T = /^(הבא|הדף הבא|עמוד הבא|לעמוד הבא|next|next page|>|›|»)$/i;
// 0.1.57: dir = 'prev' – "הקודם" (רק לציור מחדש של עמוד ברשימת העובדים: הלוך-חזור). רק לפי ref / data-ref="btPrevious" – בלי סמל / טקסט,
// כי ב-RTL הסמלים מוחלפים (0.1.37) ואין דרך בטוחה לזהות "הקודם" בלי ref. אותן בדיקות: לא מושבת, לא קישור / טופס
function pvNext(doc, dir) {
  let P = all(doc, '.ag-paging-panel').filter((p) => visible(p) && !p.closest(DLG));
  if (P.length > 1) {
    const H = all(doc, '.ag-header-cell[col-id]').filter((h) => !h.closest(DLG) && norm(own(h.querySelector('.ag-header-cell-text') || h)) === 'מזהה');
    const roots = H.map((h) => h.closest('.ag-root-wrapper')).filter(Boolean);
    const Q = P.filter((p) => roots.some((r) => r.contains(p)));
    if (Q.length === 1) P = Q;
  }
  const refOf = (b) => b.getAttribute('ref') || b.getAttribute('data-ref') || '';
  const pd = (B) => ({ n: P.length, btn: B.slice(0, 8).map((b) => Object.assign({ tag: String(b.tagName).toLowerCase() }, PV_REF.includes(refOf(b)) ? { ref: refOf(b) } : {},
    /^(first page|previous page|next page|last page|הבא|הקודם|ראשון|אחרון|הדף הבא|הדף הקודם)$/i.test(norm(b.getAttribute('aria-label') || '')) ? { al: norm(b.getAttribute('aria-label')) } : {},
    (() => { const ic = b.querySelector('[class*=ag-icon-]') || (/ag-icon-/.test(String(b.className)) ? b : null); const m = ic && /ag-icon-(first|previous|next|last)/.exec(String(ic.className)); return m ? { ic: m[1] } : {}; })(),
    /ag-disabled/.test(String(b.className)) || b.getAttribute('aria-disabled') === 'true' || b.hasAttribute('disabled') ? { dis: true } : {})) });
  if (P.length !== 1) return { found: false, n: P.length, pd: pd([]) };
  const all0 = all(P[0], '.ag-paging-button,.ag-paging-button-wrapper,[ref],[data-ref],button,[role=button]').filter((b, i, A) => A.indexOf(b) === i);
  const isNext = (b) => refOf(b) === 'btNext' || !!b.querySelector('.ag-icon-next') || /ag-icon-next/.test(String(b.className)) || PV_NEXT_T.test(norm(b.getAttribute('aria-label') || '')) || PV_NEXT_T.test(own(b));
  let B = dir === 'prev' ? all0.filter((b) => refOf(b) === 'btPrevious' || !!b.querySelector('[ref=btPrevious],[data-ref=btPrevious]')) : all0.filter(isNext);
  // 0.1.37 (כספית האמיתית, דוח 12.12): ב-RTL ag-grid מחליף את הסמלים – ב-btPrevious יש ag-icon-next וב-btNext יש ag-icon-previous.
  // לכן כשיש כפתור עם ref / data-ref של btNext – רק הוא (הסמל והטקסט הם גיבוי למחלק בלי ref)
  if (dir !== 'prev' && B.some((b) => refOf(b) === 'btNext' || !!b.querySelector('[ref=btNext],[data-ref=btNext]'))) B = B.filter((b) => refOf(b) === 'btNext' || !!b.querySelector('[ref=btNext],[data-ref=btNext]'));
  // מקוננים → אחד: החיצוני ביותר
  B = B.filter((b) => !B.some((o) => o !== b && o.contains(b)));
  const btns = all0.filter((b) => b.matches('.ag-paging-button,.ag-paging-button-wrapper,[ref^=bt],[data-ref^=bt]'));
  if (B.length !== 1) return { found: false, n: B.length, pd: pd(btns) };
  const b = B[0];
  const dis = [b].concat(all(b, '*')).some((x) => x.classList.contains('ag-disabled') || x.getAttribute('aria-disabled') === 'true' || (String(x.tagName).toLowerCase() === 'button' && x.hasAttribute('disabled'))) || b.hasAttribute('disabled');
  if (dis) return { found: true, done: false, err: 'disabled' };
  if (b.closest('form') || String(b.tagName).toLowerCase() === 'a' || b.querySelector('a,input') || (String(b.tagName).toLowerCase() === 'button' && String(b.getAttribute('type') || '').toLowerCase() === 'submit')) return { found: true, done: false, err: 'bad' };
  b.click();
  return { found: true, done: true };
}
// גלילה של גוף הרשימה (שורות שלא צוירו – ag-grid מצייר רק מה שקרוב לחלון): frac 0..1 מגובה התוכן. בלי לחיצה
function pvScroll(doc, frac) {
  const V = all(doc, '.ag-body-viewport').filter((v) => visible(v) && !v.closest(DLG));
  if (V.length !== 1) return false;
  V[0].scrollTop = Math.max(0, Math.round((V[0].scrollHeight - V[0].clientHeight) * Math.min(1, Math.max(0, frac))));
  V[0].dispatchEvent(new Event('scroll', { bubbles: true }));
  return true;
}
// 0.1.40 (כספית האמיתית 13.12: 62 מתוך 80, partial בשלושה עמודים): כשהגלילה של .ag-body-viewport לא הביאה את כל השורות – גוללים אל השורה
// האחרונה שצוירה: האב שלה שגולל באמת מתקדם (או scrollIntoView – הדף עצמו). בלי לחיצה. מחזיר את מספר השורה האחרונה, או null כשאין התקדמות
function pvScrollLast(doc) {
  const R = all(doc, '.ag-row[row-index]').filter((r) => !r.closest(DLG) && visible(r));
  if (!R.length) return null;
  const r = R.reduce((a, b) => (+b.getAttribute('row-index') > +a.getAttribute('row-index') ? b : a));
  // האב הקרוב שגולל באמת (תוכן גבוה מהחלון ו-overflow auto/scroll) – מקדמים אותו ב-80% מגובהו; אין כזה – scrollIntoView (גלילת הדף)
  const W = doc.defaultView;
  for (let e = r.parentElement; e && e !== doc.body && e !== doc.documentElement; e = e.parentElement) {
    if (e.scrollHeight > e.clientHeight + 2 && /(auto|scroll)/.test(W.getComputedStyle(e).overflowY)) {
      const t0 = e.scrollTop;
      e.scrollTop = t0 + Math.max(30, Math.round(e.clientHeight * 0.8));
      e.dispatchEvent(new Event('scroll', { bubbles: true }));
      return e.scrollTop !== t0 ? +r.getAttribute('row-index') : null;
    }
  }
  r.scrollIntoView({ block: 'start' });
  return +r.getAttribute('row-index');
}
// תיאור מספרי בלבד של הגלילה ברשימה לאבחון (כמה .ag-body-viewport גלויים, גובה תוכן / חלון של הראשון, כמה שורות צוירו)
function pvVpDiag(doc) {
  const V = all(doc, '.ag-body-viewport').filter((v) => visible(v) && !v.closest(DLG));
  const v = V[0];
  return { vps: V.length, sh: v ? v.scrollHeight : null, ch: v ? v.clientHeight : null, rows: all(doc, '.ag-row[row-index]').filter((r) => !r.closest(DLG) && visible(r)).length, dh: doc.documentElement.scrollHeight, wh: doc.defaultView.innerHeight };
}
// צורת ערך (בלי הערך): תאריך → תבנית (dd/mm/yyyy, yyyy-mm-dd, + HH:MM), אחרת null
function dateFmt(v) {
  const t = norm(v);
  let m = /^(\d{1,2})([./-])(\d{1,2})\2(\d{2}|\d{4})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(t);
  if (m) return 'dd' + m[2] + 'mm' + m[2] + (m[4].length === 4 ? 'yyyy' : 'yy') + (m[5] ? ' HH:MM' : '');
  m = /^(\d{4})([./-])(\d{1,2})\2(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(t);
  if (m) return 'yyyy' + m[2] + 'mm' + m[2] + 'dd' + (m[5] ? ' HH:MM' : '');
  if (/^(dd|mm|yyyy|yy)([./-](dd|mm|yyyy|yy)){2}$/i.test(t)) return t.toLowerCase();
  return null;
}
// לשוניות / מתגים בתוך הטופס (0.1.29, החלטת בעל העסק: כך מוצאים את סוג המבצע). תיקון בודק 0.1.29 (סבב 1) – רשימה לבנה, לא רשימה שחורה:
// לשונית אמיתית = [role=tab], .nav-tabs a, .nav-pills a. בתוך .btn-group – רק מתג מובהק: label.btn עם רדיו, [data-toggle=buttons] / .btn-group-toggle,
// aria-pressed או data-toggle=button. אף פעם: תיבת סימון; רכיב שהוא / שאחד מאבותיו / מצאצאיו שולח טופס (submit, כפתור בתוך form בלי type=button, form=),
// סוגר (data-dismiss / .close) או קישור שיוצא מהטופס; מחוץ למכל הטופס (אף פעם לא כל #app); אזור סינון. לא בטוח → 'cand' (נרשם, לא נלחץ).
// מילים אסורות (denied + TAB_BAD) – הגנה נוספת. edit: בלי on (הלשונית הפעילה בעריכה = ערך נוכחי)
const TAB_REAL = '[role=tab],.nav-tabs a,.nav-pills a';
const TAB_CSS = TAB_REAL + ',.btn-group > button,.btn-group > .btn,.btn-group > label.btn,.btn-group > a.btn';
const TAB_BAD = /סגור|סגירה|נקה|איפוס|אפס|שכפ|העתק|סיום|סיים|הבא|המשך|הקודם|חזור|חזרה|צור|יצירה|החל|סינון|סנן|מסנן|יצוא|ייצוא|הדפס|הדפסה|הורד|אשר|כן|לא|close|clear|reset|dismiss|dup|duplicate|copy|clone|ok|yes|no|finish|done|next|prev|back|continue|create|apply|filter|export|print|download|accept/i;
const TAB_BAD_P = new RegExp('^(' + TAB_BAD.source + ')', 'i');
const TAB_BAD_W = (t) => { const s = norm(t); return /[\u2713\u2714\u2717\u2718\u2611\u2612]/.test(s) || /^[xX\u00d7\u2715\u2716]$/.test(s) || s.split(/[^\u05d0-\u05eaA-Za-z"']+/).some((w) => w && (TAB_BAD_P.test(w) || (/^[\u05d5\u05d4\u05d1\u05dc\u05de\u05e9][\u05d0-\u05ea]{2}/.test(w) && TAB_BAD_P.test(w.slice(1))))); };
const FILTER_CSS = '[class*=filter],[class*=Filter],[id*=filter],[id*=Filter],.search-bar,.search-panel,.search-box,[role=search],.toolbar';
const FILTER_TX = /סינון|סנן|מסנן|חיפוש|חפש|הצג|פעילים|לא פעיל|ארכיון|filter|search|show/i;
const FORM_CTRL = 'input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=reset]):not([type=image]),select,textarea,.multiselect,.v-select';
const leaves = (h) => !!h && h !== '#' && !/^#[A-Za-z][\w-]*$/.test(h) && !/^javascript:\s*void\(0\);?$/i.test(h);
const pageLevel = (doc, el) => !el || el === doc.body || el === doc.documentElement || el.matches('#app,main,[role=main],.main-content,.content');
function promoFormRoot(doc) {
  const modal = promoModal(doc);
  return { modal, root: modal || doc.querySelector('#app,main,[role=main],.main-content,.content') || doc.body };
}
// מכל הטופס ללשוניות: החלון; אחרת form עם הכי הרבה שדות, או האב המשותף של השדות (בלי סרגל ניווט / סינון / טבלה), מורחב ל-form / .card / .panel.
// אם יוצא כל הדף (#app / main / body) או שיש בו את טבלת הרשימה – null (בלי לשוניות)
function promoTabRoot(doc) {
  const modal = promoModal(doc);
  if (modal) return modal;
  const ok = (el) => visible(el) && !(el.closest && (el.closest(PROMO_NAV) || el.closest(FILTER_CSS) || el.closest(DATA) || el.closest('#store-switch-field,.ag-root-wrapper')));
  // השדות שקובעים את המכל – בלי הקלטים של המתגים עצמם (.btn-group): קבוצת מתגים מחוץ לטופס לא מרחיבה אותו לכל הדף
  const C = all(doc, FORM_CTRL).filter(ok).filter((el) => !(el.parentElement && el.parentElement.closest('.multiselect,.v-select')) && !el.closest('.btn-group'));
  const bad = (el) => pageLevel(doc, el) || !!el.querySelector('.ag-root-wrapper,table tbody tr');
  const F = all(doc, 'form').filter(visible).map((f) => [f, C.filter((c) => f.contains(c)).length]).filter((x) => x[1] && !bad(x[0])).sort((x, y) => y[1] - x[1]);
  if (F.length) return F[0][0];
  if (!C.length) return null;
  let r = C[0].parentElement;
  while (r && !C.every((c) => r.contains(c))) r = r.parentElement;
  if (!r || bad(r)) return null;
  const w = r.closest('form,.card,.panel');
  return w && !bad(w) ? w : r;
}
// בדיקת המבנה של רכיב לחיצה: הוא עצמו, האבות (closest – לחיצה על צאצא מפעילה את האב) והצאצאים
function tabStruct(doc, el) {
  for (let p = el; p && p.nodeType === 1; p = p.parentElement) {
    const tag = String(p.tagName).toLowerCase(), ty = String(p.getAttribute('type') || '').toLowerCase();
    if (p.matches('[data-dismiss],[data-bs-dismiss],.close')) return 'denied';
    if (tag === 'input') { if (ty === 'checkbox') return 'checkbox'; if (ty !== 'radio') return 'submit'; }
    if ((tag === 'button' || tag === 'input') && p.hasAttribute('form')) return 'submit';
    if (tag === 'button' && (ty === 'submit' || ty === 'reset' || (ty !== 'button' && p.closest('form')))) return 'submit';
    if (tag === 'button' && p !== el) return 'nested';
    if (tag === 'a' && p.hasAttribute('href') && leaves(String(p.getAttribute('href')))) return 'href';
  }
  if (el.querySelector('input[type=checkbox]')) return 'checkbox';
  if (String(el.tagName).toLowerCase() === 'label' && el.getAttribute('for')) { let t = null; try { t = doc.getElementById(el.getAttribute('for')); } catch (e) { t = null; } if (t && String(t.getAttribute('type') || '').toLowerCase() === 'checkbox') return 'checkbox'; }
  if (el.querySelector('[data-dismiss],[data-bs-dismiss],.close')) return 'denied';
  if (el.querySelector('button[type=submit],button[type=reset],input[type=submit],input[type=image],input[type=reset],[form]')) return 'submit';
  if (all(el, 'button').some((b) => String(b.getAttribute('type') || '').toLowerCase() !== 'button')) return 'submit';
  if (all(el, 'button').length) return 'nested';
  if (all(el, 'a[href]').some((a) => leaves(String(a.getAttribute('href'))))) return 'href';
  return '';
}
const isToggle = (el) => !!((el.matches('label.btn') && el.querySelector('input[type=radio]')) || el.hasAttribute('aria-pressed') || el.matches('[data-toggle=button],[data-bs-toggle=button]')
  || (el.parentElement && el.parentElement.matches('[data-toggle=buttons],[data-bs-toggle=buttons],.btn-group-toggle')));
function promoTabs(doc, o) {
  const root = promoTabRoot(doc), edit = !!(o && o.edit);
  const L = [], seen = new Set();
  if (!root) return L;
  for (const el of all(root, TAB_CSS)) {
    if (L.length >= 30) break; // ברשימה – עד 30 (גם האסורים, לדוח); לחיצות – עד 12 (sw.js)
    if (seen.has(el) || !visible(el) || (el.closest && (el.closest('.multiselect,.v-select,#store-switch-field') || el.closest(DATA) || el.closest(PROMO_NAV)))) continue;
    seen.add(el);
    const tag = String(el.tagName).toLowerCase();
    const tx = norm(tag === 'input' ? el.value : own(el)), ti = norm(el.getAttribute('title') || ''), ar = norm(el.getAttribute('aria-label') || '');
    const real = el.matches(TAB_REAL), kind = real ? 'tab' : 'toggle';
    const all3 = [tx, ti, ar].join(' ');
    let bad = '';
    if (!tx && !ti && !ar) bad = 'empty';
    else if (deniedLink(all3) || TAB_BAD_W(all3)) bad = 'denied';
    else bad = tabStruct(doc, el) || (el.closest(FILTER_CSS) || FILTER_TX.test(all3) ? 'filter' : '') || (!real && !isToggle(el) ? 'cand' : '');
    const on = !edit && !!((el.classList && el.classList.contains('active')) || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-pressed') === 'true' || (el.parentElement && el.parentElement.classList && el.parentElement.classList.contains('active')));
    L.push(Object.assign({ el, t: (tx || ti || ar).slice(0, 80), kind, sig: kind + '|' + (tx || ti || ar).slice(0, 80) }, ti && tx ? { title: ti.slice(0, 80) } : {}, bad ? { bad } : {}, on ? { on: true } : {}));
  }
  return L;
}
const promoTabList = (doc, o) => promoTabs(doc, o).map(({ el, ...x }) => x);
// לחיצה על לשונית אחת (לפי sig מהרשימה – אם הטופס התרנדר מחדש), רק אם עדיין מותרת. לחיצה אחת בלבד
function promoTabClick(doc, sig, o) {
  const T = promoTabs(doc, o).filter((x) => x.sig === sig);
  if (!T.length) return { found: false };
  if (T[0].bad) return { found: true, done: false, err: T[0].bad };
  T[0].el.click();
  return { found: true, done: true, n: T.length };
}
// תיקון בודק 0.1.29 (סבב 1): כפתורים / סמלים / title / כותרות / שדות מתוך טבלה או רשימה (ag-grid, table, ul/ol של תוצאות, אפשרויות, צ'יפים / תגיות) – לא נאספים
// (רשימת לקוחות / חברי מועדון בטופס העריכה). שדות בתוך רשימה – רק נספרים (dataN)
const LEAK = DATA + ',.ag-root-wrapper,.ag-root,[role=list],[role=listitem],.list-group,.multiselect,.v-select,.tags,.chips,.chip,.tag,.badge,.select2-selection__choice,.dropdown-menu';
const inList = (el) => !!(el.closest && (el.closest(LEAK) || (el.closest('ul,ol') && !el.closest('.nav,.nav-tabs,.nav-pills,.pagination,[role=tablist]'))));
// מצב (active / checked / btn-primary מול btn-default, סמל מסומן / לא מסומן) – לא יוצא בטופס העריכה
const STATE_T = /^(active|checked|selected|on|off|disabled|focus|focused|hover|open|opened|in|show|collapsed|pressed|current|enabled|is-[\w-]+|has-[\w-]+|btn-(primary|default|secondary|success|info|warning|danger|light|dark|link|outline-[\w-]+)|fa-toggle-[\w-]+|fa-(check|check-square|check-square-o|check-circle|check-circle-o|square|square-o|circle|circle-o|dot-circle|dot-circle-o|times|times-circle|ban)|glyphicon-(check|unchecked|ok|remove|ok-circle|remove-circle))$/i;
const PERSON_CTX = /לקוח|עובד|קופאי|משתמש|מוכר|סוכן|איש|חבר|מועדון|מנהל|נציג|טלפון|נייד|כתובת|דוא"ל|מייל/;
const stateless = (c) => String(c || '').split(/\s+/).filter((t) => t && !STATE_T.test(t)).join(' ');
// הטופס שנפתח (חלון או מסך): כותרות, שדות, כפתורים – גולמיים (קצרים); הסינון ברשימה הלבנה – ב-service worker (sanitize.js promoField).
// מערכי ערכים לא יוצאים: לכל שדה רק filled (יש ערך / מסומן) ו-fmt (תבנית תאריך). רשימה נפתחת: פוקוס / לחיצה על החץ, קריאה, Escape – בלי לבחור
async function promoForm(doc, o) {
  const opt = o || {}, sl = opt.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const { modal, root } = promoFormRoot(doc), edit = !!opt.edit, skipOpen = new Set(opt.skipOpen || []);
  const skip = (el) => !!(el.closest && (el.closest('#store-switch-field') || (!modal && el.closest(PROMO_NAV))));
  let lbEl = null; // התווית שנמצאה לשדה האחרון (ל-title ולהקשר)
  const lblOf = (el) => {
    let lb = null;
    try { lb = el.id ? doc.querySelector('label[for="' + el.id.replace(/["\\]/g, '') + '"]') : null; } catch (e) { lb = null; }
    if (!lb && el.closest) lb = el.closest('label');
    if (!lb && el.closest) { const g = el.closest('.form-group,.field,.title-on-top,.input-group,.form-item,.el-form-item,.form-field'); lb = g && g.querySelector('label,legend,.label,.control-label,.title'); }
    if (!lb) { const p = el.previousElementSibling; if (p && /^(label|legend)$/i.test(p.tagName)) lb = p; }
    if (!lb && el.parentElement) { const p = el.parentElement.previousElementSibling; if (p && /^(label|legend)$/i.test(p.tagName)) lb = p; }
    lbEl = lb;
    return norm((lb && lb.textContent) || el.getAttribute('aria-label') || '');
  };
  const req = (el, l) => !!(el.required || el.getAttribute('aria-required') === 'true' || /\*/.test(l) || (el.classList && el.classList.contains('required')));
  const fields = [], used = new Set();
  let dataN = 0;
  // 0.1.29: עד 40 אפשרויות, עד 80 תווים (הסינון – לקוחות / מועדון → רק המספר – ב-sanitize.js promoField)
  const optsOf = (L) => { const t = L.map((x) => norm(x.textContent)).filter(Boolean); return { n: t.length, opts: t.slice(0, 40).map((x) => x.slice(0, 80)) }; };
  // 0.1.29 – הקשר של שדה: הקבוצה (fieldset / panel / card – הכותרת שלה), התווית / הכותרת הקרובה מעליו, טקסט עזרה, title, טקסט ההורה (תיבת סימון / רדיו)
  const GRP = 'fieldset,.panel,.card,.form-section,.section,.box,.tab-pane';
  const GRP_H = ':scope > legend,:scope > .panel-heading,:scope > .card-header,:scope > h1,:scope > h2,:scope > h3,:scope > h4,:scope > h5,:scope > .title';
  const NEAR = 'h1,h2,h3,h4,h5,h6,legend,label,.control-label,.panel-heading,.panel-title,.title,strong,b';
  const CTRL = 'input:not([type=hidden]),select,textarea,.multiselect,.v-select';
  const isH = (c) => /^(h\d|legend)$/i.test(c.tagName) || c.matches('.panel-heading,.panel-title,.card-header,.modal-title');
  const grpOf = (el) => {
    for (let g = el.closest && el.closest(GRP); g && root.contains(g); g = g.parentElement && g.parentElement.closest(GRP)) { let h = null; try { h = g.querySelector(GRP_H); } catch (e) { h = null; } if (h && own(h)) return own(h).slice(0, 120); }
    return '';
  };
  const nearOf = (el, lb) => {
    for (let p = el, k = 0; p && p !== root && k < 5; p = p.parentElement, k++) {
      // אחים קודמים בלי שדות (שדה אחר ותווית שלו – מדלגים עליהם), עד 8; אחר כך רמה אחת למעלה
      for (let x = p.previousElementSibling, j = 0; x && j < 8; x = x.previousElementSibling, j++) {
        if (x.matches(CTRL) || x.querySelector(CTRL)) continue;
        const c = x.matches(NEAR) ? x : all(x, NEAR).pop();
        if (c && c !== lb && visible(c) && own(c) && own(c).length <= 120) return { t: own(c), h: isH(c) };
      }
    }
    return null;
  };
  const extra = (el, f, ty) => {
    const x = {}, lb = lbEl, g = el.closest && el.closest('.form-group,.field,.title-on-top,.input-group,.form-item,.el-form-item,.form-field');
    const gr = grpOf(el); if (gr) x.grp = gr;
    const nr = nearOf(g && g !== root && root.contains(g) ? g : el, lb); if (nr) { x.near = nr.t; if (nr.h) x.nearH = true; }
    const hp = g && all(g, '.help-block,.form-text,.hint,.help,.text-muted,small').find((e) => visible(e) && e !== lb && !e.querySelector(CTRL)); if (hp && own(hp)) x.help = own(hp).slice(0, 120);
    // בעריכה – בלי title (בחלק מהממשקים title = ערך השדה), בלי עזרה ובלי כותרת קרובה שאינה כותרת (עלולות להציג ערך)
    const ti = [el.getAttribute('title'), lb && lb.getAttribute('title')].concat(lb ? all(lb, '[title]').map((e) => e.getAttribute('title')) : []).map(norm).filter(Boolean); if (ti.length && !edit) x.title = ti.join(' | ').slice(0, 120);
    if (edit) { if (PERSON_CTX.test([ti.join(' '), x.help, x.nearH ? '' : x.near].join(' '))) x.person = true; delete x.help; if (x.near && !x.nearH) delete x.near; } // person – לבדיקת "רשימת אנשים" ב-sanitize
    const inp = el.matches('input,select,textarea') ? el : el.querySelector('input,select,textarea');
    const nm = (inp && inp.getAttribute('name')) || el.getAttribute('name'), id = el.id || (inp && inp.id); if (nm) x.name = String(nm).slice(0, 40); if (id) x.id = String(id).slice(0, 40);
    if (f.kind === 'checkbox' || f.kind === 'radio') { for (let p = el.parentElement, k = 0; p && k < 2; p = p.parentElement, k++) { if (p.querySelectorAll(CTRL).length > 1) break; const t = own(p); if (t) { x.ptxt = t.slice(0, 120); break; } } }
    if (ty === 'number') for (const k of ['min', 'max', 'step']) { const v = el.getAttribute(k); if (v != null && v !== '') x[k] = String(v).slice(0, 12); }
    // ברירת מחדל – רק בטופס ההוספה (חדש וריק), ורק מספר; תאריך – רק התבנית (fmt). בעריכה – אף פעם לא
    if (!edit && (f.kind === 'number' || f.kind === 'text') && /^-?\d{1,6}([.,]\d{1,4})?$/.test(String(el.value || '').trim())) x.def = String(el.value).trim();
    return x;
  };
  const isOpen = (w) => !!w && visible(w) && getComputedStyle(w).display !== 'none';
  // Escape: גם keyCode / which (vue-select ממפה לפי keyCode, וב-KeyboardEvent הוא לא נקבע מה-init)
  const esc = (el) => { for (const ty of ['keydown', 'keyup']) { const e = new KeyboardEvent(ty, { key: 'Escape', code: 'Escape', bubbles: false }); try { Object.defineProperty(e, 'keyCode', { get: () => 27 }); Object.defineProperty(e, 'which', { get: () => 27 }); } catch (x) { /* */ } el.dispatchEvent(e); } if (el.blur) el.blur(); };
  for (const el of all(root, 'input,select,textarea,.multiselect,.v-select,[role=combobox]')) {
    if (fields.length >= 40) break;
    if (used.has(el) || skip(el) || isPass(el)) continue;
    const tag = String(el.tagName).toLowerCase(), ty = String(el.getAttribute('type') || (tag === 'input' ? 'text' : '')).toLowerCase();
    if (tag === 'input' && /^(hidden|button|submit|reset|image)$/.test(ty)) continue;
    if (!(el.closest && el.closest('.multiselect,.v-select')) && !(el.classList && (el.classList.contains('multiselect') || el.classList.contains('v-select'))) && inList(el)) { dataN++; continue; } // שדה בתוך טבלה / רשימה (למשל רשימת לקוחות) – רק נספר
    const ms = el.classList && (el.classList.contains('multiselect') || el.classList.contains('v-select'));
    if (!ms && el.closest && el.closest('.multiselect,.v-select') !== null && el.closest('.multiselect,.v-select') !== el) continue; // שדה החיפוש של רשימה – חלק מהרשימה
    const raw = lblOf(ms ? (el.querySelector('input') && el.querySelector('input').id ? el.querySelector('input') : el) : el);
    const f = { lbl: raw.replace(/\*/g, '').trim().slice(0, 120), req: req(el, raw), vis: visible(el) };
    if (tag === 'select') {
      Object.assign(f, { kind: 'select' }, el.multiple ? { multi: true } : {}, optsOf(Array.from(el.options || [])));
      f.filled = el.selectedIndex >= 0 && norm(el.value) !== '' && !(el.selectedIndex === 0 && /^(בחר|-|—)/.test(norm(el.options[0].textContent)));
    } else if (ms) {
      all(el, '*').forEach((x) => used.add(x));
      // הרשימה של vue-select נוצרת רק בפתיחה – מחפשים אותה מחדש בכל בדיקה
      const inp = el.querySelector('input'), W = () => el.querySelector('.multiselect__content-wrapper,.vs__dropdown-menu,[role=listbox]');
      f.kind = el.classList.contains('multiselect') ? 'multiselect' : 'vselect';
      f.search = !!(inp && String(inp.getAttribute('type') || 'text').toLowerCase() === 'text' && !inp.readOnly);
      if (el.querySelector('.multiselect__tags-wrap,.multiselect__tag')) f.multi = true;
      f.filled = !!el.querySelector('.multiselect__single,.multiselect__tag,.vs__selected') && !!norm((el.querySelector('.multiselect__single,.multiselect__tag,.vs__selected') || {}).textContent);
      const ph = el.querySelector('.multiselect__placeholder') || inp;
      if (ph) f.ph = norm(ph.getAttribute && ph.getAttribute('placeholder') || (ph.classList && ph.classList.contains('multiselect__placeholder') ? ph.textContent : '')).slice(0, 40);
      // פתיחה לקריאה בלבד: פוקוס; אם לא נפתח – אירוע עכבר על החץ (לא על אפשרות). אחר כך Escape + blur – אף אפשרות לא נבחרת
      const fe = el.tabIndex >= 0 ? el : inp || el;
      // 0.1.30: אחרי בחירת סוג – רשימה שכבר נקראה בטופס הבסיסי (skipOpen: תווית|id) לא נפתחת שוב (עד 12 שניות לסוג)
      f.sg = f.lbl + '|' + (el.id || (inp && inp.id) || '');
      if (skipOpen.has(f.sg)) { f.skipped = true; Object.assign(f, { n: 0 }); all(el, '*').forEach((x) => used.add(x)); if (el.disabled) f.dis = true; Object.assign(f, extra(el, f, ty), { ord: fields.length }); fields.push(f); continue; }
      if (!isOpen(W())) { fe.focus(); await sl(350); }
      if (!isOpen(W())) { fe.dispatchEvent(new FocusEvent('focus')); await sl(350); } // לשונית ברקע: focus() לבד לא תמיד מפעיל את האירוע
      if (!isOpen(W())) { const tg = el.querySelector('.multiselect__select,.vs__open-indicator,.vs__actions'); if (tg) { for (const t of ['mousedown', 'mouseup']) tg.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true })); await sl(350); } }
      f.opened = isOpen(W());
      const L = all(el, '.multiselect__option,.vs__dropdown-option,[role=option]').filter((x) => !(x.closest('li') && x.closest('li').style.display === 'none') && (!f.opened || visible(x)) && !x.classList.contains('multiselect__option--group'));
      Object.assign(f, optsOf(L));
      f.async = !!el.querySelector('.multiselect__spinner,.vs__spinner') || (f.search && f.n === 0);
      if (f.opened) {
        esc(inp || el); if (inp) esc(el);
        if (doc.activeElement && el.contains(doc.activeElement) && doc.activeElement.blur) doc.activeElement.blur();
        await sl(250);
        if (isOpen(W())) { fe.dispatchEvent(new FocusEvent('blur')); await sl(250); }
        f.closed = !isOpen(W());
      }
    } else if (tag === 'textarea') {
      Object.assign(f, { kind: 'textarea', filled: el.value !== '' });
    } else if (tag === 'input') {
      f.kind = ty === 'checkbox' || ty === 'radio' ? ty : ty === 'date' || ty === 'datetime-local' ? 'date' : ty === 'number' ? 'number' : 'text';
      if (f.kind !== 'text' && f.kind !== 'number' && f.kind !== 'date' && f.kind !== 'checkbox' && f.kind !== 'radio') f.kind = 'text';
      if (!/^(text|number|date|checkbox|radio|datetime-local)$/.test(ty)) f.type = ty.slice(0, 20);
      const dp = el.closest && (el.closest('.vdp-datepicker') ? 'vdp' : el.closest('.mx-datepicker') ? 'mx' : el.classList.contains('flatpickr-input') ? 'flatpickr' : el.closest('.el-date-editor') ? 'el' : el.closest('[class*=datepicker],[class*=date-picker],.vc-container') ? 'other' : ty === 'date' ? 'native' : '');
      if (dp) { f.kind = 'date'; f.dp = dp; }
      if (el.readOnly) f.ro = true;
      // תיקון בודק 3: בתיבת סימון / רדיו – בלי filled (המצב המסומן הוא הערך הנוכחי)
      if (f.kind !== 'checkbox' && f.kind !== 'radio') f.filled = el.value !== '';
      const fm = f.kind === 'checkbox' || f.kind === 'radio' ? null : dateFmt(el.value) || (ty === 'date' ? 'yyyy-mm-dd' : null);
      if (fm) f.fmt = fm;
      const ph = el.getAttribute('placeholder'); if (ph) f.ph = norm(ph).slice(0, 40);
      if (f.kind === 'radio' && el.name) f.group = String(el.name).replace(/\d{3,}/g, '{n}').slice(0, 30);
    } else {
      // רכיב בחירה אחר ([role=combobox]) – בלי לפתוח: רק מספר האפשרויות שכבר ב-DOM
      all(el, '*').forEach((x) => used.add(x));
      Object.assign(f, { kind: 'custom', filled: false }, optsOf(all(el, '[role=option]')));
    }
    if (el.disabled) f.dis = true;
    if (el.closest && el.closest(DATA)) f.inData = true;
    Object.assign(f, extra(el, f, ty), { ord: fields.length });
    fields.push(f);
  }
  const heads = [], hs = new Set();
  for (const el of all(root, SCR_HEAD)) { if (heads.length >= 15) break; if (!visible(el) || skip(el) || inList(el)) continue; const t = own(el).slice(0, 120); if (t && !hs.has(t)) { hs.add(t); heads.push(t); } }
  const btns = [], bs = new Set(), icons = [];
  for (const el of all(root, 'button,[role=button],input[type=button],input[type=submit],a.btn')) {
    if (btns.length >= 20) break;
    if (!visible(el) || skip(el) || inList(el)) continue;
    const t = norm(String(el.tagName).toLowerCase() === 'input' ? el.value : own(el) || el.getAttribute('title') || el.getAttribute('aria-label')).slice(0, 120);
    if (t && !bs.has(t)) { bs.add(t); btns.push(t); }
    // 0.1.29: כפתור בלי מילים (סמל / X / ?) – גם title, aria-label ו-class של הסמל
    const tx = norm(own(el));
    if (icons.length < 20 && !/[A-Za-z\u05d0-\u05ea]{2,}/.test(tx)) icons.push(Object.assign({ t: tx.slice(0, 20) }, el.getAttribute('title') ? { title: norm(el.getAttribute('title')).slice(0, 120) } : {}, el.getAttribute('aria-label') ? { aria: norm(el.getAttribute('aria-label')).slice(0, 120) } : {}, iconOf(el) ? { icon: edit ? stateless(iconOf(el)) : iconOf(el) } : {}, { cls: edit ? stateless(clsOf(el)) : clsOf(el) }));
  }
  // tooltips (title) של רכיבים שאינם שדות / כפתורים
  const tips = [], ts = new Set();
  for (const el of all(root, '[title]')) { if (tips.length >= 20) break; if (!visible(el) || skip(el) || el.matches('input,select,textarea,button,[role=button],a.btn') || inList(el) || (el.closest && el.closest('button'))) continue; const t = norm(el.getAttribute('title')).slice(0, 120); if (t && !ts.has(t)) { ts.add(t); tips.push(t); } }
  return Object.assign({ kind: modal ? 'modal' : 'route', hash: String((doc.defaultView && doc.defaultView.location && doc.defaultView.location.hash) || ''), heads, fields, btns, icons, tips }, dataN ? { dataN } : {});
}
// ---------- 0.1.30: סוג המבצע (#promotionTypeId, vue-multiselect) – רק בטופס ההוספה, רק מ-promoForms בהיכרות ----------
// הבחירה היחידה שמותרת בכל התוסף בטופסי המבצע: לחיצה על אפשרות ברשימה הזו בלבד (sw.js בודק שזה טופס ההוספה ולא העריכה)
const PROMO_TYPE = '#promotionTypeId';
const typeBox = (doc) => {
  const el = doc.querySelector(PROMO_TYPE);
  if (!el) return null;
  const box = el.classList && el.classList.contains('multiselect') ? el : el.closest && el.closest('.multiselect');
  return box ? { el, box } : { el, box: null };
};
const typeOpts = (box) => all(box, '.multiselect__option').filter((x) => !x.classList.contains('multiselect__option--group') && !x.classList.contains('multiselect__option--disabled') && !(x.closest('li') && x.closest('li').style.display === 'none'));
// פתיחה לקריאה (כמו promoForm): פוקוס, ואם לא נפתחה – mousedown על החץ (לא על אפשרות)
async function typeOpen(box, sl) {
  const W = () => box.querySelector('.multiselect__content-wrapper');
  const isOpen = () => { const w = W(); return !!w && visible(w) && getComputedStyle(w).display !== 'none'; };
  const inp = box.querySelector('input'), fe = box.tabIndex >= 0 ? box : inp || box;
  if (!isOpen()) { fe.focus(); await sl(350); }
  if (!isOpen()) { fe.dispatchEvent(new FocusEvent('focus')); await sl(350); }
  if (!isOpen()) { const tg = box.querySelector('.multiselect__select'); if (tg) { for (const t of ['mousedown', 'mouseup']) tg.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true })); await sl(350); } }
  return isOpen();
}
function typeClose(doc, box) {
  const inp = box.querySelector('input');
  for (const el of [inp, box]) { if (!el) continue; for (const ty of ['keydown', 'keyup']) { const e = new KeyboardEvent(ty, { key: 'Escape', code: 'Escape', bubbles: false }); try { Object.defineProperty(e, 'keyCode', { get: () => 27 }); Object.defineProperty(e, 'which', { get: () => 27 }); } catch (x) { /* */ } el.dispatchEvent(e); } }
  if (doc.activeElement && box.contains(doc.activeElement) && doc.activeElement.blur) doc.activeElement.blur();
  box.dispatchEvent(new FocusEvent('blur'));
}
// רשימת הסוגים (טקסט כמו שמוצג, עד 12 × 80) – בלי לבחור
async function promoTypeList(doc, o) {
  const sl = (o && o.sleep) || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const t = typeBox(doc);
  if (!t) return { found: false };
  if (!t.box) return { found: true, kind: String(t.el.tagName).toLowerCase().slice(0, 10), opts: [] }; // לא vue-multiselect – לא בוחרים
  const opened = await typeOpen(t.box, sl);
  const opts = typeOpts(t.box).map((x) => norm(x.textContent)).filter(Boolean).slice(0, 12).map((x) => x.slice(0, 80));
  typeClose(doc, t.box);
  await sl(250);
  return { found: true, kind: 'multiselect', opened, opts };
}
// בחירת הסוג ה-i (לחיצה אמיתית על האפשרות, רק בתוך #promotionTypeId), רק אם הטקסט שלה מתחיל כמו ברשימה (want) ואינה כבר נבחרת
async function promoTypePick(doc, i, want, o) {
  const sl = (o && o.sleep) || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const t = typeBox(doc);
  if (!t) return { found: false };
  if (!t.box) return { found: true, done: false, err: 'not-ms' };
  await typeOpen(t.box, sl);
  const L = typeOpts(t.box), op = L[i];
  const tx = op ? norm(op.textContent) : '';
  const w = norm(want).slice(0, 40);
  if (!op || !w || tx.slice(0, 40) !== w) { typeClose(doc, t.box); return { found: true, done: false, err: 'mismatch', n: L.length }; }
  if (op.classList.contains('multiselect__option--selected')) { typeClose(doc, t.box); return { found: true, done: false, err: 'selected' }; } // לחיצה על הנבחרת מבטלת אותה
  if (!t.box.contains(op)) return { found: true, done: false, err: 'outside' };
  for (const ty of ['mousedown', 'mouseup']) op.dispatchEvent(new MouseEvent(ty, { bubbles: true, cancelable: true }));
  op.click();
  await sl(300);
  return { found: true, done: true };
}
// טבלאות / רשימות בטופס (וגם בורר פריטים בהוספה): כותרות העמודות ותוויות הכפתורים שמחוץ לשורות – בלי תוכן שורות ובלי ערכים.
// edit: רק טבלאות / רשימות (כותרות + כפתורים), בלי תווית ובלי בורר פריטים (בעריכה הבורר מציג את הפריטים שנבחרו)
const PICK_ITEMS = /פריט|מוצר|ברקוד|מק"ט/;
function promoPickers(doc, o) {
  const edit = !!(o && o.edit), { modal, root } = promoFormRoot(doc), out = [];
  const skip = (el) => !!(el.closest && (el.closest('#store-switch-field') || el.closest('.multiselect,.v-select,.dropdown-menu') || (!modal && el.closest(PROMO_NAV))));
  const ROW = '.ag-row,[role=row]:not(.ag-header-row),li,.list-group-item';
  // תיקון בודק 0.1.30: כל tr שאינו שורת כותרת (ההורה הקרוב מבין thead / tbody / tfoot / table אינו thead) = שורת נתונים – גם בלי tbody (טבלה שנבנתה ב-Vue)
  const inRow = (el) => { for (let r = el.closest('tr'); r; r = r.parentElement && r.parentElement.closest('tr')) { const g = r.parentElement && r.parentElement.closest('thead,tbody,tfoot,table'); if (!g || !g.matches('thead')) return true; } return !!el.closest(ROW); };
  const boxOf = (c) => { const b = c.parentElement && c.parentElement.closest('.form-group,fieldset,.panel,.card,.section,.box,.tab-pane'); return b && root.contains(b) && b !== root && !pageLevel(doc, b) ? b : c.parentElement || c; };
  const btnsOf = (box) => { const B = []; for (const b of all(box, 'button,[role=button],input[type=button],a.btn')) { if (B.length >= 10) break; if (!visible(b) || skip(b) || inRow(b)) continue; const t = norm(String(b.tagName).toLowerCase() === 'input' ? b.value : own(b) || b.getAttribute('title') || b.getAttribute('aria-label')).slice(0, 80); if (t && !B.includes(t)) B.push(t); } return B; };
  const lblOf = (box) => { const l = box.querySelector && box.querySelector('label,legend,.control-label,.panel-heading,.panel-title,h4,h5'); return l && visible(l) ? own(l).slice(0, 80) : ''; };
  const C = all(root, 'table,.ag-root-wrapper,[role=grid],.list-group,[role=list]').filter((c) => visible(c) && !skip(c) && !(c.parentElement && c.parentElement.closest('table,.ag-root-wrapper,[role=grid],.list-group,[role=list]')));
  for (const c of C.slice(0, 6)) {
    const kind = c.matches('table') ? 'table' : c.matches('.ag-root-wrapper,[role=grid]') ? 'grid' : 'list';
    let H = all(c, 'thead th,.ag-header-cell-text,[role=columnheader]');
    if (!H.length && kind === 'table') { const r = c.querySelector('tr'); H = r && !r.querySelector('td') ? all(r, 'th') : []; } // בלי thead: השורה הראשונה – רק אם אין בה td (אחרת זו שורת נתונים עם כותרת שורה)
    const heads = [];
    for (const h of H) { if (heads.length >= 20) break; if (h.closest('.ag-header-cell') && h.matches('[role=columnheader]') && h.querySelector('.ag-header-cell-text')) continue; heads.push(own(h).slice(0, 80)); }
    const box = boxOf(c);
    out.push(Object.assign({ kind, heads, btns: btnsOf(box) }, edit ? {} : { lbl: lblOf(box) }));
  }
  if (!edit) {
    for (const el of all(root, '.multiselect,.v-select,input[type=text],input[type=search],input:not([type])')) {
      if (out.length >= 10) break;
      if (!visible(el) || (el.parentElement && el.parentElement.closest('.multiselect,.v-select')) || el.closest('#store-switch-field') || (!modal && el.closest(PROMO_NAV)) || el.closest(DATA)) continue;
      const inp = el.matches('input') ? el : el.querySelector('input');
      const g = el.closest('.form-group,.field,.input-group,.form-item') || el.parentElement;
      const lb = g && g.querySelector('label,.control-label');
      const ctx = [lb ? own(lb) : '', inp ? inp.getAttribute('placeholder') : '', el.getAttribute('aria-label') || ''].map(norm).join(' ');
      if (!PICK_ITEMS.test(ctx)) continue;
      out.push({ kind: 'items', lbl: lb ? own(lb).slice(0, 80) : '', ph: norm((inp && inp.getAttribute('placeholder')) || '').slice(0, 80), ms: el.matches('.multiselect,.v-select'), btns: g && g !== root ? btnsOf(g) : [] });
    }
  }
  return out;
}
// ---------- 0.1.31: העברת מבצע חדש לכספית (כתיבה – רק מ-sw.js promoPush, בלחיצה של בעל העסק) ----------
// רק בטופס ההוספה (#/advanced-promotions/new) ובחלון "בחר פריטים למבצע". כל לחיצה – על רכיב יחיד עם טקסט מדויק מהרשימה הסגורה כאן;
// אף פעם: "בחר הכל", "הפוך בחירה", מחיקה, שכפול, עריכה. כל פונקציה מחזירה מצב לאימות – ההחלטה (לשמור / לצאת / אזעקה) ב-sw.js
const PW = { type1: 'קנה X פריטים בהנחה/מחיר קבועים', pick: 'בחר פריטים למבצע', add: 'הוסף פריטים', pickSave: 'שמור', save: 'שמור מבצע',
  buy: 'קנה', val: 'פריטים ב-', multi: 'המבצע יכול לרדת מספר פעמים באותו חשבון', each: 'המבצע עובד על כל פריט בנפרד', from: 'בתוקף מתאריך', to: 'בתוקף עד תאריך', code: 'קוד פריט' };
const PW_BAD = /בחר הכל|הפוך בחירה|מחק|מחיק|שכפ|העתק|עריכ|ערוך|ייבוא|יבוא|מקובץ|delete|remove|copy|clone|edit|import/i;
const pwTx = (el) => norm(String(el.tagName).toLowerCase() === 'input' ? el.value : own(el));
const pwModal = (doc) => { const D = all(doc, DLG).filter(visible).filter((d) => norm(d.textContent).includes(PW.pick)); return D.filter((d) => !D.some((x) => x !== d && d.contains(x)))[0] || null; };
const pwRootOf = (doc) => doc.querySelector('#app,main,[role=main],.main-content,.content') || doc.body;
const pwOut = (doc) => (el) => !(el.closest && (el.closest('#store-switch-field') || el.closest(PROMO_NAV) || el.closest(DLG))); // בטופס – לא בתפריט, לא בפקד הסניף, לא בחלון
const pwLbl = (doc, el) => {
  let lb = null;
  try { lb = el.id ? doc.querySelector('label[for="' + el.id.replace(/["\\]/g, '') + '"]') : null; } catch (e) { lb = null; }
  if (!lb && el.closest) lb = el.closest('label');
  if (!lb && el.closest) { const g = el.closest('.form-group,.field,.title-on-top,.input-group,.form-item,.el-form-item,.form-field'); lb = g && g.querySelector('label,legend,.label,.control-label,.title'); }
  if (!lb) { const p = el.previousElementSibling; if (p && /^(label|legend|span)$/i.test(p.tagName)) lb = p; }
  if (!lb && el.parentElement) { const p = el.parentElement.previousElementSibling; if (p && /^(label|legend)$/i.test(p.tagName)) lb = p; }
  return norm((lb && lb.textContent) || el.getAttribute('aria-label') || '').replace(/[*:]/g, '').trim();
};
// שדה לפי תווית מדויקת (רק גלוי, בטופס) – בדיוק אחד; אחרת { n }
function pwField(doc, css, label) {
  const ok = pwOut(doc), L = all(pwRootOf(doc), css).filter((el) => visible(el) && ok(el) && pwLbl(doc, el) === norm(label));
  return L.length === 1 ? { el: L[0], n: 1 } : { el: null, n: L.length };
}
const pwCb = (doc, start) => {
  const ok = pwOut(doc), L = all(pwRootOf(doc), 'input[type=checkbox]').filter((el) => ok(el) && visible(el.closest('label') || el) && (() => { const lb = el.closest('label') || el.parentElement; return norm(lb ? lb.textContent : '').startsWith(start); })());
  return L.length === 1 ? L[0] : null;
};
const pwBtn = (root, text, ok) => all(root, 'button,[role=button],input[type=button],a.btn').filter((el) => visible(el) && (!ok || ok(el)) && pwTx(el) === norm(text));
const pwClick = (el) => { if (PW_BAD.test(pwTx(el) + ' ' + (el.getAttribute('title') || '') + ' ' + (el.getAttribute('aria-label') || ''))) return false; for (const t of ['mousedown', 'mouseup']) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true })); el.click(); return true; };
const pwSingle = (box) => { const s = box && box.querySelector('.multiselect__single,.multiselect__tag'); return s ? norm(s.textContent) : ''; };
const pwMs = (doc, id) => { const el = doc.querySelector('#' + id); if (!el) return null; return el.classList && el.classList.contains('multiselect') ? el : el.closest && el.closest('.multiselect'); };
// טבלת הפריטים בטופס (כותרות "תיאור" ו"פעולות"), מחוץ לחלון: מספר השורות עם פריט (בלי שורת הכפתורים / שורה ריקה).
// תיקון בודק (הערה א'): אם יש בטבלה עמודת "קוד פריט" – גם הקודים עצמם (codes), ו-sw.js משווה אותם לקודים שנבחרו. בלי עמודה כזו
// (כמו שבעל העסק תיאר את כספית: "תיאור" ו"פעולות" בלבד) – רק המספר; התיאור לא ייחודי ולא ידוע באיזה פורמט כספית מציגה אותו
function pwItems(doc) {
  const ok = pwOut(doc);
  const T = all(pwRootOf(doc), 'table').filter((t) => visible(t) && ok(t) && (() => { const H = all(t, 'th').map((h) => norm(own(h))); return H.includes('תיאור') && H.includes('פעולות'); })());
  if (T.length !== 1) return { n: -1, tables: T.length };
  const rows = all(T[0], 'tbody tr').filter((r) => r.querySelectorAll('td').length >= 2 && !pwBtn(r, PW.add).length && !(r.closest('tfoot')));
  const H = all(T[0], 'thead th').map((h) => norm(own(h))), ci = H.indexOf(PW.code);
  const out = { n: rows.length, tables: 1 };
  if (ci >= 0) out.codes = rows.map((r) => { const td = r.querySelectorAll('td'); return td.length > ci ? norm(own(td[ci])) : ''; });
  return out;
}
// רשימת המבצעים: המספר הכולל (ag-grid), שמות בעמודה "שם" בשורות הגלויות, ושדה החיפוש ("חיפוש") – בלי לשנות כלום
function pwListSearchEl(doc) {
  const L = all(doc, 'input[type=text],input[type=search],input:not([type])').filter((el) => visible(el) && !(el.closest && (el.closest(DATA) || el.closest(DLG) || el.closest(PROMO_NAV) || el.closest('#store-switch-field') || el.closest('.multiselect,.ag-root-wrapper'))))
    .filter((el) => /חיפוש|חפש/.test([pwLbl(doc, el), el.getAttribute('placeholder') || ''].join(' ')));
  return L;
}
function pwList(doc, want) {
  const s = agSum(doc), S = pwListSearchEl(doc);
  const head = all(doc, '.ag-header-cell[col-id]').filter((h) => !(h.closest(DLG)) && norm(own(h.querySelector('.ag-header-cell-text') || h)) === 'שם');
  const names = [], xids = [];
  // 0.1.58: גם עמודת "מזהה" (אם יש בדיוק אחת) – hitIds: המזהים של השורות שהשם שלהן זהה בדיוק (promoMark d עם xid)
  const idH = all(doc, '.ag-header-cell[col-id]').filter((h) => !(h.closest(DLG)) && norm(own(h.querySelector('.ag-header-cell-text') || h)) === 'מזהה'), idC = idH.length === 1 ? idH[0].getAttribute('col-id') : null;
  if (head.length === 1) {
    const id = head[0].getAttribute('col-id'), seen = new Set();
    for (const r of all(doc, '.ag-row')) { if (r.closest(DLG) || !visible(r)) continue; const k = r.getAttribute('row-index') || r.getAttribute('row-id') || String(names.length); if (seen.has(k)) continue; const c = all(r, '[col-id]').find((x) => x.getAttribute('col-id') === id); if (c) { seen.add(k); names.push(norm(own(c))); const ci = idC ? all(r, '[col-id]').find((x) => x.getAttribute('col-id') === idC) : null; xids.push(ci ? norm(own(ci)) : ''); } }
  }
  return { h: String(doc.defaultView.location.hash || ''), modal: !!promoModal(doc) || !!pwModal(doc), total: s.total, nameCol: head.length, names, search: S.length, q: S.length === 1 ? norm(S[0].value || '') : null, hit: want != null ? names.filter((x) => x === norm(want)).length : null, qOk: want != null && S.length === 1 && norm(S[0].value || '') === norm(want),
    ...(want != null ? { hitIds: xids.filter((q, i) => names[i] === norm(want)) } : {}) };
}
function pwListSearch(doc, text) {
  const S = pwListSearchEl(doc);
  if (S.length !== 1) return { ok: false, n: S.length };
  setValue(S[0], String(text));
  S[0].dispatchEvent(new KeyboardEvent('keyup', { key: String(text).slice(-1) || 'Backspace', bubbles: true }));
  return { ok: true };
}
// מצב הטופס לאימות לפני השמירה (קריאה בלבד)
function pwForm(doc) {
  const ok = pwOut(doc), root = pwRootOf(doc);
  const nm = all(root, '#name').filter((el) => visible(el) && ok(el));
  const tb = pwMs(doc, 'promotionTypeId'), db = pwMs(doc, 'discount_type');
  const num = (l) => { const f = pwField(doc, 'input[type=number],input:not([type])', l); return f.el ? { v: String(f.el.value), n: 1 } : { v: null, n: f.n }; };
  const dt = (l) => { const f = pwField(doc, 'input', l); return f.el ? { v: String(f.el.value), n: 1, ro: !!f.el.readOnly } : { v: null, n: f.n }; };
  const cb = (s) => { const c = pwCb(doc, s); return c ? c.checked : null; };
  const act = all(root, '#is_active').filter((el) => ok(el))[0], ext = all(root, '#external_code').filter((el) => ok(el))[0];
  return { h: String(doc.defaultView.location.hash || ''), name: nm.length === 1 ? String(nm[0].value) : null, nameN: nm.length, type: pwSingle(tb), dt: pwSingle(db), dtN: db ? 1 : 0,
    buy: num(PW.buy), val: num(PW.val), multi: cb(PW.multi), each: cb(PW.each), act: act ? !!act.checked : null, ext: ext ? String(ext.value || '') : null,
    from: dt(PW.from), to: dt(PW.to), items: pwItems(doc), add: pwBtn(root, PW.add, ok).length, save: pwBtn(root, PW.save, ok).length, pick: !!pwModal(doc) };
}
function pwSetName(doc, v) {
  const ok = pwOut(doc), L = all(pwRootOf(doc), '#name').filter((el) => visible(el) && ok(el));
  if (L.length !== 1 || isPass(L[0])) return { ok: false, n: L.length };
  setValue(L[0], String(v));
  return { ok: true };
}
async function pwType(doc, o) {
  const sl = (o && o.sleep) || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const t = typeBox(doc);
  if (!t || !t.box) return { ok: false, err: 'no-type' };
  if (pwSingle(t.box).startsWith(PW.type1)) return { ok: true, already: true };
  await typeOpen(t.box, sl);
  const L = typeOpts(t.box).filter((x) => norm(x.textContent).startsWith(PW.type1));
  if (L.length !== 1 || !t.box.contains(L[0])) { typeClose(doc, t.box); return { ok: false, err: 'type-opt', n: L.length }; }
  if (L[0].classList.contains('multiselect__option--selected')) { typeClose(doc, t.box); return { ok: false, err: 'selected' }; }
  pwClick(L[0]);
  await sl(400);
  return { ok: pwSingle(t.box).startsWith(PW.type1) };
}
function pwSetNum(doc, label, v) {
  const f = pwField(doc, 'input[type=number],input:not([type])', label);
  if (!f.el) return { ok: false, n: f.n };
  setValue(f.el, String(v));
  return { ok: true };
}
async function pwDisc(doc, want, o) {
  const sl = (o && o.sleep) || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const box = pwMs(doc, 'discount_type');
  if (!box) return { ok: false, err: 'no-disc' };
  if (pwSingle(box) === norm(want)) return { ok: true, already: true }; // לחיצה על הנבחרת מבטלת אותה
  await typeOpen(box, sl);
  const L = typeOpts(box).filter((x) => norm(x.textContent) === norm(want));
  if (L.length !== 1) { typeClose(doc, box); return { ok: false, err: 'disc-opt', n: L.length }; }
  pwClick(L[0]);
  await sl(400);
  return { ok: pwSingle(box) === norm(want) };
}
async function pwDate(doc, label, day, o) {
  const C = { win: doc.defaultView, sleep: (o && o.sleep) || ((ms) => new Promise((r) => setTimeout(r, ms))) };
  const f = pwField(doc, 'input', label);
  if (!f.el) return { ok: false, n: f.n };
  const ok = await pickCal(doc, f.el, day, null, C);
  return { ok, v: String(f.el.value || '') };
}
// "הוסף פריטים" (בדיוק, לא "הוסף פריטים מקובץ") – גם בתוך שורה / תחתית טבלה; רק כפתור שלא שולח טופס
function pwAddOpen(doc) {
  const ok = pwOut(doc), B = pwBtn(pwRootOf(doc), PW.add, ok);
  if (B.length !== 1) return { ok: false, n: B.length };
  const bad = promoSafeClick(B[0]);
  if (bad) return { ok: false, err: bad };
  return { ok: pwClick(B[0]) };
}
// חלון "בחר פריטים למבצע": שדה החיפוש, השורות (קוד פריט + נבחר), ומונה הנבחרים ("לא נבחרו פריטים" = 0)
const pwPickSearchEl = (m) => all(m, 'input[type=text],input[type=search],input:not([type])').filter((el) => visible(el) && /הכנס שם פריט או קוד פריט או ברקוד|חיפוש מוצרים/.test([el.getAttribute('placeholder') || '', el.getAttribute('aria-label') || '', (() => { const g = el.closest('.form-group,.input-group'); const l = g && g.querySelector('label'); return l ? own(l) : ''; })()].join(' ')));
function pwPickRows(m) {
  // ag-grid: עמודה לפי col-id של הכותרת "קוד פריט"; שורה = row-index (גם בחלקים מוצמדים). טבלה רגילה: לפי מיקום ה-th
  const out = [];
  const hd = all(m, '.ag-header-cell[col-id]').filter((h) => norm(own(h.querySelector('.ag-header-cell-text') || h)) === PW.code);
  if (hd.length === 1) {
    const id = hd[0].getAttribute('col-id'), G = new Map();
    for (const r of all(m, '.ag-row')) { if (!visible(r)) continue; const k = r.getAttribute('row-index') || r.getAttribute('row-id'); if (k == null) continue; if (!G.has(k)) G.set(k, []); G.get(k).push(r); }
    for (const [k, R] of G) {
      const c = R.map((r) => all(r, '[col-id]').find((x) => x.getAttribute('col-id') === id)).find(Boolean);
      const cb = R.map((r) => r.querySelector('.ag-selection-checkbox input,input.ag-checkbox-input,input[type=checkbox]')).find(Boolean) || null;
      out.push({ k, code: c ? norm(own(c)) : '', sel: R.some((r) => r.classList.contains('ag-row-selected')) || !!(cb && cb.checked), cell: c, cb });
    }
    return { col: 1, rows: out };
  }
  const T = all(m, 'table').filter(visible);
  for (const t of T) {
    const H = all(t, 'thead th').map((h) => norm(own(h))), i = H.indexOf(PW.code);
    if (i < 0) continue;
    for (const r of all(t, 'tbody tr')) { const td = r.querySelectorAll('td'); if (td.length <= i) continue; const cb = r.querySelector('input[type=checkbox]'); out.push({ k: String(out.length), code: norm(own(td[i])), sel: r.classList.contains('selected') || !!(cb && cb.checked), cell: td[i], cb }); }
    return { col: 1, rows: out };
  }
  return { col: hd.length > 1 ? hd.length : 0, rows: [] };
}
function pwPickCount(m) {
  const L = all(m, 'span,div,p,small,label,b,strong').filter((e) => visible(e) && /נבחר/.test(own(e)) && own(e).length <= 40 && !e.querySelector('button,input'));
  const E = L.filter((e) => !L.some((x) => x !== e && e.contains(x)));
  if (E.length !== 1) return null;
  const t = own(E[0]);
  if (/לא נבחרו/.test(t)) return 0;
  const d = /(\d{1,4})/.exec(t);
  return d ? +d[1] : null;
}
function pwPick(doc) {
  const m = pwModal(doc);
  if (!m) return { open: false };
  const R = pwPickRows(m);
  return { open: true, search: pwPickSearchEl(m).length, col: R.col, rows: R.rows.map((r) => ({ code: r.code, sel: r.sel })), cnt: pwPickCount(m), save: pwBtn(m, PW.pickSave).length };
}
function pwPickSearch(doc, code) {
  const m = pwModal(doc);
  if (!m) return { ok: false, err: 'no-modal' };
  const S = pwPickSearchEl(m);
  if (S.length !== 1) return { ok: false, err: 'search', n: S.length };
  setValue(S[0], String(code));
  S[0].dispatchEvent(new KeyboardEvent('keyup', { key: String(code).slice(-1) || 'Backspace', bubbles: true })); // לא Enter – בתוך טופס הוא עלול לשלוח אותו
  return { ok: true };
}
// בחירת השורה היחידה שקוד הפריט שלה זהה בדיוק (0 או יותר מאחת → לא בוחרים)
function pwPickSel(doc, code) {
  const m = pwModal(doc);
  if (!m) return { ok: false, err: 'no-modal' };
  const R = pwPickRows(m).rows, H = R.filter((r) => r.code === norm(code));
  if (H.length !== 1) return { ok: false, err: 'match', n: H.length };
  if (H[0].sel) return { ok: true, already: true };
  const tg = H[0].cb || H[0].cell;
  if (!tg || !m.contains(tg)) return { ok: false, err: 'no-target' };
  tg.click();
  return { ok: true, by: H[0].cb ? 'cb' : 'cell' };
}
function pwPickSave(doc) {
  const m = pwModal(doc);
  if (!m) return { ok: false, err: 'no-modal' };
  const B = pwBtn(m, PW.pickSave);
  if (B.length !== 1) return { ok: false, n: B.length };
  return { ok: pwClick(B[0]) };
}
// "שמור מבצע" – הלחיצה היחידה ששומרת; sw.js קורא לה רק אחרי אימות מלא ורישום בשרת
function pwSave(doc) {
  if (pwModal(doc)) return { ok: false, err: 'modal' };
  const ok = pwOut(doc), B = pwBtn(pwRootOf(doc), PW.save, ok);
  if (B.length !== 1) return { ok: false, n: B.length };
  return { ok: pwClick(B[0]) };
}
const api = { pvRows, pvNext, pvScroll, pvScrollLast, pvVpDiag, PW, pwList, pwListSearch, pwForm, pwSetName, pwType, pwSetNum, pwDisc, pwDate, pwAddOpen, pwPick, pwPickSearch, pwPickSel, pwPickSave, pwSave, pwItems, OPS, PROMO_TYPE, promoTypeList, promoTypePick, promoPickers, DENY_HE, denied, deniedLink, norm, find, setValue, onPath, runSteps, peek, monthYear, pickCal, histRows, queueRows, controls, screen, isLogin, dateFor, fill, cssPath, b64bytes, branchCur, branchPick, branchDiag, branchClose, brStoreSig, brStoreVals, brIdCur, brIdLearn, brLsPlan, brStoreSet, brStoreRaw, empRowDiag, lists, errDialogs, rowScan, PROMO_ADD, promoRows, promoCount, promoModal, promoAdd, promoEdit, promoForm, dateFmt, promoList, promoTabList, promoTabClick, agSum, stateless };
if (typeof module === 'object' && module.exports) module.exports = api; else root.CxSel = api;
})(typeof self !== 'undefined' ? self : this);
