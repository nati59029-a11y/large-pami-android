'use strict';
// טופס באתר (W2): הדפדפן עצמו. לא ניגש למסד, לא מחזיק סודות ולא שומר שום דבר – מקבל כתובת + דומיין מאושר (+ ערכים וטביעה) ומחזיר שדות / צילום / תוצאה.
//   scan   – טוען את העמוד, ממפה את השדות של הטופס (תוויות, סוגים, חובה, אפשרויות), מחשב טביעת מבנה. עצירות → { stop, fields } (השדות – לתשובות מוכנות)
//   shot   – טוען מחדש, בודק שהטביעה זהה, ממלא (בלי ללחוץ שליחה) ומצלם את כל העמוד
//   submit – טוען מחדש, בודק טביעה וחובה, ממלא, לוחץ על כפתור השליחה **של אותו טופס בלבד**, ומצלם את עמוד התוצאה. clicked:true = ייתכן שנשלח
// הגנות: כל חיבור (עמודים, משאבים, הפניות, fetch, WebSocket) עובר ב-proxy שבתוך התהליך (lib/proxy.js) ונבדק לפני שהוא נפתח – רק https,
// בלי כתובת פנימית / metadata, חיבור רק ל-IP שנבדק. העמוד הראשי רק בדומיין שאושר (הפניה לאתר אחר → עצירה). בצילום ובמילוי – הרשת מנותקת לגמרי;
// בשליחה הרשת נפתחת רק ללחיצה, ורק לאתר שאושר (כל בקשה וכל חיבור, כולל WebSocket – גם ב-proxy). בלי הורדות, בלי service workers, בלי הרשאות, חלונות נוספים נסגרים,
// דיאלוגים נדחים, הקשר חדש בכל ריצה; זמן מוגבל.
// תוכן העמוד הוא מידע בלבד: הקוד ממלא רק שדות גלויים של הטופס שנבחר, ולוחץ רק על כפתור השליחה שלו. אין ניווט אחר ואין לחיצות אחרות.
const G = require('./guard');
const PX = require('./proxy');

const NAV_MS = 25000, IDLE_MS = 6000, AFTER_MS = 15000, SHOT_H = 6000, SHOT_MAX = 3 * 1024 * 1024, TEXT_MAX = 400;
const PAY_HOST = /(^|\.)(stripe\.com|paypal\.com|braintreegateway\.com|adyen\.com|checkout\.com|tranzila\.com|cardcom\.solutions|cardcom\.co\.il|meshulam\.co\.il|grow\.link|payplus\.co\.il|pelecard\.biz|isracard\.co\.il|creditguard\.co\.il|hyp\.co\.il|yaadpay\.co\.il|icredit\.co\.il|squareup\.com)$/;
const CAP_RE = /recaptcha|hcaptcha|turnstile|challenges\.cloudflare\.com|arkoselabs|funcaptcha|friendlycaptcha|captcha/i;
const OK_RE = /תודה|נשלח|התקבל|קיבלנו|נקלט|thank|received|submitted|recorded|success/i;

// ---------- בתוך העמוד (רץ בדפדפן; לא משתמש בשום דבר מבחוץ) ----------
/* eslint-disable no-undef */
function EXTRACT() {
  const vis = (e) => { if (!e || !e.isConnected) return false; const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false; const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && !e.closest('[aria-hidden="true"],[hidden],[inert]'); };
  const T = (e) => (e ? String(e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const byIds = (ids) => String(ids || '').split(/\s+/).map((i) => document.getElementById(i)).filter(Boolean).map(T).join(' ');
  const labOf = (e) => {
    const L = [];
    if (e.labels && e.labels.length) L.push([...e.labels].map(T).join(' '));
    L.push(e.getAttribute('aria-label') || '', byIds(e.getAttribute('aria-labelledby')));
    const li = e.closest('[role="listitem"]'); const hd = li && li.querySelector('[role="heading"]'); if (hd) L.push(T(hd));
    L.push(e.getAttribute('placeholder') || '', e.getAttribute('title') || '');
    let p = e.previousElementSibling; for (let i = 0; i < 2 && p && !L.some(Boolean); i++, p = p.previousElementSibling) L.push(T(p));
    return (L.find((x) => x && x.trim()) || '').slice(0, 300);
  };
  const out = { forms: [], pw: false, captcha: false, pay: false, file: false, title: String(document.title || '').slice(0, 200) };
  const all = [...document.querySelectorAll('input,select,textarea,[role="radio"],[role="checkbox"]')];
  out.pw = all.some((e) => e.tagName === 'INPUT' && e.type === 'password' && vis(e));
  out.captcha = !!document.querySelector('.g-recaptcha,.h-captcha,.cf-turnstile,[data-sitekey],iframe[src*="recaptcha"],iframe[src*="hcaptcha"],iframe[src*="turnstile"],iframe[src*="captcha"],script[src*="recaptcha"],script[src*="hcaptcha"],script[src*="turnstile"]');
  out.pay = all.some((e) => /^cc-/.test(String(e.getAttribute('autocomplete') || '').toLowerCase()) || /card.?num|cc.?num|cvv|cvc|credit.?card|security.?code|כרטיס.?אשראי|מספר.?כרטיס/i.test((e.name || '') + ' ' + (e.id || '') + ' ' + (e.getAttribute('aria-label') || '')));
  // מועמדים: כל <form> עם שדה גלוי אחד לפחות; שדות בלי form – קבוצה אחת של המסמך
  const groups = new Map();
  const fillable = (e) => {
    if (e.matches('[role="radio"],[role="checkbox"]')) return vis(e) && e.getAttribute('aria-disabled') !== 'true';
    if (e.disabled || e.readOnly) return false;
    if (e.tagName === 'INPUT' && ['hidden', 'submit', 'button', 'reset', 'image', 'password', 'file'].includes(e.type)) return false;
    return vis(e);
  };
  for (const e of all) {
    const g = e.form || e.closest('form') || document;
    if (e.tagName === 'INPUT' && e.type === 'file') { if (!groups.has(g)) groups.set(g, []); groups.get(g).file = true; continue; }
    if (!fillable(e)) continue;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(e);
  }
  const cand = [...groups.entries()].filter(([, L]) => L.length);
  out.n = cand.filter(([g]) => g !== document).length || (cand.length ? 1 : 0);
  const chosen = cand.find(([g]) => g !== document) || cand[0];
  if (!chosen) return out;
  const [g, L] = chosen;
  out.file = !!(L.file || [...(g === document ? document : g).querySelectorAll('input[type=file]')].length);
  const fields = [], marks = {};
  let n = 0;
  const add = (o, els) => { n++; const id = 'w' + n; o.id = id; fields.push(o); els.forEach(([el, v]) => { el.setAttribute('data-lpw', id); if (v != null) el.setAttribute('data-lpv', v); }); marks[id] = o.kind; };
  const done = new Set();
  for (const e of L) {
    if (done.has(e)) continue;
    const req = e.required === true || e.getAttribute('aria-required') === 'true' || !!(e.closest('[role="listitem"]') && e.closest('[role="listitem"]').querySelector('[aria-label*="Required"],[aria-label*="חובה"]'));
    if (e.tagName === 'INPUT' && e.type === 'radio') {
      const grp = L.filter((x) => x.tagName === 'INPUT' && x.type === 'radio' && x.name === e.name && (e.name || x === e));
      grp.forEach((x) => done.add(x));
      const opts = grp.map((x) => (x.labels && x.labels.length ? T(x.labels[0]) : '') || x.value).map((s) => s.slice(0, 80));
      const fs = e.closest('fieldset'); const lg = fs && fs.querySelector('legend');
      add({ t: 'rad', kind: 'nrad', name: e.name, lab: (lg ? T(lg) : '') || labOf(e), req: grp.some((x) => x.required), opts }, grp.map((x, i) => [x, opts[i]]));
      continue;
    }
    if (e.getAttribute('role') === 'radio') {
      const rg = e.closest('[role="radiogroup"]') || e.parentElement;
      const grp = L.filter((x) => x.getAttribute('role') === 'radio' && (x.closest('[role="radiogroup"]') || x.parentElement) === rg);
      grp.forEach((x) => done.add(x));
      const opts = grp.map((x) => (x.getAttribute('aria-label') || x.getAttribute('data-value') || T(x)).slice(0, 80));
      const li = e.closest('[role="listitem"]'); const hd = li && li.querySelector('[role="heading"]');
      add({ t: 'rad', kind: 'arad', name: '', lab: (rg && (rg.getAttribute('aria-label') || byIds(rg.getAttribute('aria-labelledby')))) || T(hd) || labOf(e), req: !!(rg && rg.getAttribute('aria-required') === 'true') || req, opts }, grp.map((x, i) => [x, opts[i]]));
      continue;
    }
    if (e.getAttribute('role') === 'checkbox') { add({ t: 'chk', kind: 'achk', name: '', lab: (e.getAttribute('aria-label') || T(e) || labOf(e)), req }, [[e]]); continue; }
    if (e.tagName === 'INPUT' && e.type === 'checkbox') { add({ t: 'chk', kind: 'nchk', name: e.name, lab: labOf(e) || e.value, req }, [[e]]); continue; }
    if (e.tagName === 'SELECT') { const opts = [...e.options].filter((o) => o.value !== '' && !o.disabled).map((o) => T(o).slice(0, 80)); add({ t: 'sel', kind: 'sel', name: e.name, lab: labOf(e), req, opts }, [[e]]); continue; }
    const ty = e.tagName === 'TEXTAREA' ? 'textarea' : e.type;
    add({ t: ty === 'date' ? 'date' : 'txt', kind: ty === 'date' ? 'date' : 'txt', it: ty, name: e.name || '', lab: labOf(e), req, max: e.maxLength > 0 ? e.maxLength : undefined }, [[e]]);
  }
  // כפתורים: שליחה / "הבא" בתוך הטופס בלבד
  const root = g === document ? document.body : g;
  const btns = [...root.querySelectorAll('button,input[type=submit],input[type=image],[role="button"]')].filter(vis);
  const lab = (b) => (T(b) || b.value || b.getAttribute('aria-label') || '').trim();
  const isSub = (b) => (b.tagName === 'INPUT' && (b.type === 'submit' || b.type === 'image')) || (b.tagName === 'BUTTON' && (b.type === 'submit' || (!b.getAttribute('type') && g !== document))) || /^(submit|send|שליחה|שלח|שלחו|שליחת הטופס|שלח טופס|הרשמה|אישור ושליחה)$/i.test(lab(b));
  const isNext = (b) => /^(next|הבא|המשך|continue|לשלב הבא)$/i.test(lab(b));
  const sub = btns.filter((b) => isSub(b) && !isNext(b));
  out.next = btns.some(isNext);
  if (sub[0]) sub[0].setAttribute('data-lpw-sub', '1');
  out.forms.push({ action: g === document ? location.href : (g.action || location.href), method: g === document ? '' : String(g.method || ''), fields: fields.map(({ kind, it, ...f }) => Object.assign(f, {})), sub: sub.length > 0 });
  out.kinds = marks;
  return out;
}
/* eslint-enable no-undef */

// ---------- ניקוי ----------
function dateIso(v) {
  const s = String(v || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (m) return s;
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
  return m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : null;
}
const YES = ['1', 'true', 'yes', 'v', 'x', 'on', 'כן'];

// בדיקת קלט (מה-secMail – אבל לא סומכים): { op, url, allow:[host], fp?, vals? } → אובייקט נקי | { stop }
function checkReq(b, o) {
  if (!b || typeof b !== 'object') return { stop: 'url' };
  if (!['scan', 'shot', 'submit'].includes(b.op)) return { stop: 'url' };
  const c = G.urlCheck(b.url, o);
  if (!c.ok) return { stop: c.why };
  const allow = (Array.isArray(b.allow) ? b.allow : []).filter((h) => typeof h === 'string' && h.length < 254).map((h) => h.toLowerCase()).slice(0, 3);
  if (!G.hostAllowed(c.host, allow)) return { stop: 'dom' };
  if (b.op !== 'scan' && !(typeof b.fp === 'string' && /^[0-9a-f]{64}$/.test(b.fp))) return { stop: 'changed' };
  const vals = {};
  if (b.vals != null) {
    if (typeof b.vals !== 'object' || Array.isArray(b.vals) || Object.keys(b.vals).length > G.FIELDS_MAX) return { stop: 'fields' };
    for (const [k, v] of Object.entries(b.vals)) { if (!/^w\d{1,3}$/.test(k) || typeof v !== 'string' || v.length > 500) return { stop: 'fields' }; vals[k] = v; }
  }
  return { op: b.op, url: c.url, host: c.host, allow, fp: b.fp || '', vals };
}

// ---------- ריצה ----------
// launch() → browser של Playwright. o: { lookup, ports, ignoreTls (בדיקות בלבד), ms (זמן כולל) }
// סבב 2 (ליקוי 1): הדגלים של Chromium – רשימה שלנו, לא chromium.args של sparticuz (שכוללים --disable-web-security,
// --allow-running-insecure-content ו---disable-site-isolation-trials). נשאר רק מה שנדרש כדי לרוץ ב-Cloud Run (בלי sandbox של מערכת ההפעלה,
// בלי GPU), ובלי WebRTC שעוקף את ה-proxy. אותם דגלים בדיוק בבדיקות (sec-web-browser.test.js).
const ARGS = Object.freeze(['--no-sandbox', '--disable-setuid-sandbox', '--no-zygote', '--disable-dev-shm-usage', '--disable-gpu', '--disable-3d-apis', '--in-process-gpu',
  '--font-render-hinting=none', '--disk-cache-size=33554432', '--no-default-browser-check', '--no-first-run', '--no-pings', '--disable-domain-reliability',
  '--disable-background-networking', '--disable-component-update', '--disable-sync', '--dns-prefetch-disable', '--disable-print-preview', '--disable-features=AudioServiceOutOfProcess',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp']);
// אפשרויות ההפעלה: כל התעבורה דרך ה-proxy שבתוך התהליך, גם ל-loopback (<-loopback> מבטל את העקיפה המובנית של Chrome)
const launchOpts = (executablePath, proxyUrl) => ({ executablePath, args: ARGS.slice(), headless: true, proxy: { server: proxyUrl, bypass: '<-loopback>' } });

const errOf = (e) => String((e && e.message) || e || '').split('\n')[0].replace(/[a-z]+:\/\/\S+/gi, '<url>').slice(0, 160);
// launch(proxyUrl) → browser של Playwright (עם launchOpts). o: { lookup, ports, dial (בדיקות בלבד), ignoreTls (בדיקות בלבד), ms }
async function run(launch, body, o) {
  o = o || {};
  const q = checkReq(body, o);
  if (q.stop) return { ok: false, stop: q.stop };
  const ms = Math.max(10000, Math.min(Number(body && body.ms) || Number(o.ms) || 70000, Number(o.ms) || 80000, 80000));
  let browser = null, timer = null, px = null;
  const st = { stop: '', clicked: false, locked: false, dead: false, navTry: false, out: false };
  const work = (async () => {
    px = await PX.start({ lookup: o.lookup, ports: o.ports, dial: o.dial });
    browser = await launch(px.url);
    const ctx = await browser.newContext({ acceptDownloads: false, serviceWorkers: 'block', ignoreHTTPSErrors: o.ignoreTls === true, viewport: { width: 900, height: 1200 }, locale: 'he-IL', permissions: [], bypassCSP: false, javaScriptEnabled: true });
    const page = await ctx.newPage();
    const ports = (o.ports || [443]).map(String);
    // שכבה שנייה (מעל ה-proxy): נעילה, דומיין העמוד הראשי, ובשלב השליחה – בקשה שאינה GET רק לדומיין שאושר
    // סבב 3: כל שגיאה בתוך הבדיקה (למשל r.frame() של חלון חדש שעוד לא קיים) → הבקשה נחסמת, בלי unhandled rejection שמפיל את התהליך
    await ctx.route('**/*', (route) => gate(route).catch(() => route.abort('blockedbyclient').catch(() => {})));
    const isMain = (r) => { try { return r.isNavigationRequest() && r.frame() === page.mainFrame(); } catch (e) { return false; } };
    async function gate(route) {
      const r = route.request();
      let x = null;
      try { x = new URL(r.url()); } catch (e) { x = null; }
      const main = isMain(r);
      if (st.locked) { if (main) st.navTry = true; return route.abort('blockedbyclient'); }
      if (x && (x.protocol === 'data:' || x.protocol === 'blob:')) return route.continue();
      const stop = (why) => { if (main && !st.stop) st.stop = why; return route.abort('blockedbyclient'); };
      if (!x || x.protocol !== 'https:' || x.username || x.password) return stop(main ? 'redir' : 'internal');
      if (!(x.port === '' ? ports.includes('443') : ports.includes(x.port))) return stop('internal');
      const h = x.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      if (G.isIp(h) && G.ipBad(h)) return stop('internal');
      if (main && !G.hostAllowed(h, q.allow)) return stop('redir');
      if (st.out && !G.hostAllowed(h, q.allow)) return route.abort('blockedbyclient'); // אחרי הלחיצה – רק האתר שאושר (גם ב-proxy, כולל WebSocket)
      return route.continue();
    }
    page.on('request', (r) => { if (st.locked && isMain(r)) st.navTry = true; });
    page.on('download', (d) => { st.stop = st.stop || 'download'; d.cancel().catch(() => {}); });
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    ctx.on('page', (p) => { if (p !== page) p.close().catch(() => {}); });
    const internal = () => px.denied.some((d) => d.why === 'internal');
    const lock = async () => { st.locked = true; px.lock(); await ctx.setOffline(true); };
    let resp = null;
    try { resp = await page.goto(q.url, { waitUntil: 'domcontentloaded', timeout: NAV_MS }); } catch (e) { return { ok: false, stop: st.stop || (internal() ? 'internal' : /timeout/i.test(String(e && e.message)) ? 'time' : 'load') }; }
    await page.waitForLoadState('networkidle', { timeout: IDLE_MS }).catch(() => {});
    if (st.stop) return { ok: false, stop: st.stop };
    if (internal()) return { ok: false, stop: 'internal' }; // העמוד ניסה להגיע לכתובת פנימית (נחסם ב-proxy לפני החיבור) – לא ממשיכים איתו
    let fh = '';
    try { fh = new URL(page.url()).hostname; } catch (e) { fh = ''; }
    if (!G.hostAllowed(fh, q.allow)) return { ok: false, stop: 'redir' };
    if (!resp || resp.status() >= 400) return { ok: false, stop: 'load' };
    // סבב 2 (ליקוי 2): במצב צילום ושליחה – ניתוק מלא של הרשת לפני המיפוי והמילוי (proxy נעול + offline + route חוסם הכול וכל ניווט)
    if (q.op !== 'scan') await lock();
    const ex = await page.evaluate(EXTRACT);
    const fr = page.frames().map((f) => f.url());
    if (fr.some((u) => CAP_RE.test(u))) ex.captcha = true;
    if (fr.some((u) => { try { return PAY_HOST.test(new URL(u).hostname); } catch (e) { return false; } })) ex.pay = true;
    const form = ex.forms[0] || null;
    const fields = form ? G.cleanFields(form.fields) : [];
    const fp = form ? G.fpOf({ action: form.action, fields }) : '';
    const base = { fields, fp, title: G.clean(ex.title, 120), host: fh };
    let stop = ex.pw ? 'pw' : ex.captcha ? 'captcha' : ex.pay ? 'pay' : !form ? 'no-form' : ex.file ? 'file' : ex.n > 1 ? 'multi' : ex.next ? 'step' : !form.sub ? 'no-submit' : '';
    if (!stop && form) { let ah = ''; try { ah = new URL(form.action).hostname; } catch (e) { ah = ''; } if (!G.hostAllowed(ah, q.allow)) stop = 'action'; }
    if (!stop && (form.fields || []).length > fields.length) stop = 'fields';
    if (stop) return Object.assign({ ok: false, stop }, base);
    if (q.op === 'scan') return Object.assign({ ok: true }, base);
    if (fp !== q.fp) return Object.assign({ ok: false, stop: 'changed' }, base);
    const vals = G.cleanVals(q.vals, fields);
    if (q.op === 'submit' && fields.some((f) => f.req && !(vals[f.id] && vals[f.id].trim()))) return Object.assign({ ok: false, stop: 'req' }, base);
    const fe = await fill(page, fields, vals, ex.kinds || {});
    await page.waitForTimeout(300); // סקריפטים של oninput / onchange – רצים כשהרשת מנותקת
    if (st.navTry) return Object.assign({ ok: false, stop: 'auto' }, base); // האתר מנסה לשלוח / לנווט לבד בזמן ההקלדה – לא ממשיכים
    if (fe) return Object.assign({ ok: false, stop: 'fill', bad: fe }, base);
    if (q.op === 'shot') return Object.assign({ ok: true, shot: await shot(page) }, base);
    // submit: הרשת נפתחת רק עכשיו, ורק לאתר שאושר (כל בקשה וכל חיבור, כולל GET ו-WebSocket – נחסם גם ב-proxy), ורק כפתור השליחה שסומן בתוך אותו טופס
    if (st.dead) return Object.assign({ ok: false, stop: 'time' }, base);
    st.out = true; px.only(q.allow); st.locked = false; px.unlock(); await ctx.setOffline(false); // סבב 3: מעכשיו ה-proxy מתיר חיבור (גם WebSocket) רק לאתר שאושר
    const sb = page.locator('[data-lpw-sub="1"]').first();
    const before = page.url();
    if (st.dead) return Object.assign({ ok: false, stop: 'time' }, base);
    st.clicked = true;
    await sb.click({ timeout: 8000, noWaitAfter: true });
    await page.waitForLoadState('domcontentloaded', { timeout: AFTER_MS }).catch(() => {});
    await page.waitForTimeout(800);
    await page.waitForLoadState('networkidle', { timeout: AFTER_MS }).catch(() => {});
    let ah = '';
    try { ah = new URL(page.url()).hostname; } catch (e) { ah = ''; }
    const text = G.clean(await page.evaluate(() => String((document.body && document.body.innerText) || '')).catch(() => ''), TEXT_MAX);
    const still = await page.locator('[data-lpw-sub="1"]').count().catch(() => 0);
    const res = !st.stop && !internal() && G.hostAllowed(ah, q.allow) && (page.url() !== before || !still || OK_RE.test(text)) ? 'sent' : 'unsure';
    return { ok: true, clicked: true, res, why: st.stop || '', text, host: ah, shot: await shot(page).catch(() => '') };
  })();
  try {
    // תם הזמן: dead נבדק מיד לפני הלחיצה – אחרי שהוחזר "לא נלחץ", העבודה לא תלחץ (סבב 2, הערה)
    return await Promise.race([work, new Promise((ok) => { timer = setTimeout(() => { st.dead = true; ok({ ok: false, stop: 'time', clicked: st.clicked }); }, ms); })]);
  } catch (e) {
    return { ok: false, stop: st.stop || 'load', clicked: st.clicked, err: errOf(e) }; // err – סיבה טכנית ליומן (בלי כתובות)
  } finally {
    clearTimeout(timer);
    st.dead = true;
    if (browser) await browser.close().catch(() => {});
    if (px) await px.close().catch(() => {});
    work.catch(() => {});
  }
}
async function fill(page, fields, vals, kinds) {
  for (const f of fields) {
    if (!Object.prototype.hasOwnProperty.call(vals, f.id)) continue;
    const v = vals[f.id], k = kinds[f.id], loc = page.locator('[data-lpw="' + f.id + '"]');
    try {
      if (k === 'txt') { if (v !== '') await loc.first().fill(v, { timeout: 5000 }); }
      else if (k === 'date') { if (v !== '') { const d = dateIso(v); if (!d) return f.id; await loc.first().fill(d, { timeout: 5000 }); } }
      else if (k === 'sel') { if (v !== '') { const r = await loc.first().selectOption({ label: v }, { timeout: 5000 }).catch(() => []); if (!r.length) return f.id; } }
      else if (k === 'nchk') await loc.first().setChecked(YES.includes(v.toLowerCase()), { timeout: 5000 });
      else if (k === 'achk') { const on = (await loc.first().getAttribute('aria-checked')) === 'true'; if (on !== YES.includes(v.toLowerCase())) await loc.first().click({ timeout: 5000 }); }
      else if (k === 'nrad' || k === 'arad') {
        if (v === '') continue;
        const L = await loc.all();
        let hit = null;
        for (const el of L) if ((await el.getAttribute('data-lpv')) === v) { hit = el; break; }
        if (!hit) return f.id;
        if (k === 'nrad') await hit.check({ timeout: 5000 }); else await hit.click({ timeout: 5000 });
      }
    } catch (e) { return f.id; }
  }
  return '';
}
async function shot(page) {
  const h = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)).catch(() => 1200);
  const vp = page.viewportSize() || { width: 900 };
  const opt = { type: 'jpeg', quality: 60, fullPage: true, clip: { x: 0, y: 0, width: vp.width, height: Math.max(200, Math.min(h, SHOT_H)) }, timeout: 15000 };
  let b = await page.screenshot(opt);
  if (b.length > SHOT_MAX) b = await page.screenshot(Object.assign(opt, { quality: 30 }));
  return b.length > SHOT_MAX ? '' : b.toString('base64');
}

module.exports = { run, checkReq, dateIso, EXTRACT, ARGS, launchOpts };
