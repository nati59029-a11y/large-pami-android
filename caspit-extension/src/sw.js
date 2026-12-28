// תוסף כספית – service worker: תזמון, ריצת סנכרון (מכונת מצבים שממשיכה אחרי הפסקה), מצב היכרות, והודעות מהחלון הקופץ.
// כל הבקשות לכספית רצות בתוך לשונית ייעודית של התוסף (מוצמדת, לא פעילה) – לא בלשונית של בעל העסק, ולא מהשרת.
// התוסף לעולם לא ממלא שם משתמש או סיסמה: אם כספית מבקשת התחברות – מדווחים "צריך התחברות" ומנסים שוב בבדיקה הבאה.
importScripts('config.js', 'lib/caspit-core.js', 'lib/xlsx.full.min.js', 'lib/days.js', 'lib/plan.js', 'lib/sanitize.js', 'lib/util.js', 'lib/api.js', 'lib/upd.js', 'lib/hours.js', 'lib/hk.js', 'lib/pp.js', 'lib/emv.js', 'lib/pin.js');
const P = self.CxPlan, D = self.CxDays, U = self.CxUtil, S = self.CxSanitize, C = self.CaspitCore, A = self.CxApi, UP = self.CxUpd, HR = self.CxHours;
const VER = chrome.runtime.getManifest().version;
const CASPIT = 'https://caspit.valu.co.il/';
const CASPIT_APP = CASPIT + 'bo';
// שמירה (בעל העסק, 18.11): התוסף פועל רק במשרד האחורי (/bo). קופת המכירה (שורש האתר ושאר הנתיבים) – אסור לגעת:
// לפני כל צעד בודקים את כתובת הלשונית (וגם בתוך הדף – runSteps guard); אחרת עוצרים מיד ב-'wrong-page' (בלי ניסיון חוזר).
const BO_RE = /^https:\/\/caspit\.valu\.co\.il\/bo(?:[/?#]|$)/;
const GUARD = { origin: 'https://caspit.valu.co.il', path: '/bo' };
const HASH_RE = /^#\/[\w\-/?=&.%]*$/; // מערכת הניהול של כספית נמצאת ב-/bo (נבדק מול צילום מסך של בעל העסק, 18.11) – בכתובת אחרת האתר נתקע ב"טוען תוכנה"
const START_DELAY_MIN = 2; // המתנה אחרי הפעלה/התעוררות לפני ריצה (רשת, Chrome)
const TICK_MIN = 15;
const POLL_MIN = 1, POLL_SLOW_MIN = 15; // "סנכרן עכשיו" מהטלפון: בדיקה כל דקה (שרת ישן בלי poll – כל 15 דקות)
const TODAY_FROM = 7, TODAY_TO = 23; // מכירות היום (0.1.10): כל שעה עגולה 07:00–23:00 לפי שעון העסק, לא בשבת וחג
const HRS_FROM = 7 * 60, HRS_TO = 23 * 60; // שעות העובדים במשך היום (0.1.15; ב-0.1.14 עד 11:00): כל 30 דקות 07:00–23:00 לפי שעון העסק, לא בשבת וחג – רק החודש הנוכחי

// האסימון ב-storage.local: מגבילים את האחסון להקשרים של התוסף בלבד (לא לסקריפטי התוכן בלשונית כספית), אם הדפדפן תומך
// (setAccessLevel נתמך בוודאות ב-storage.session; ב-local – לא מאומת, ולכן בניסיון בלבד). סקריפטי התוכן (bridge.js, selectors.js) לא קוראים אחסון בכלל.
for (const a of ['local', 'session']) { try { const p = chrome.storage[a].setAccessLevel && chrome.storage[a].setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }); if (p && p.catch) p.catch(() => {}); } catch (e) { /* לא נתמך */ } }
const get = (k) => chrome.storage.local.get(k).then((o) => o[k]);
const set = (o) => chrome.storage.local.set(o);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let SEL = null;
async function sel() { if (!SEL) SEL = await (await fetch(chrome.runtime.getURL('selectors.json'))).json(); return SEL; }
const cmpVer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
async function api() {
  const token = await get('token');
  return A.client({ url: self.CX_CFG.api, token, ver: VER });
}

// ---------- תזמון ----------
async function sched() {
  const s = (await get('sched')) || {};
  return { at: /^\d{2}:\d{2}$/.test(s.at || '') ? s.at : D.AT, tz: typeof s.tz === 'string' && s.tz ? s.tz : D.TZ };
}
async function setupAlarms() {
  const s = await sched();
  await chrome.alarms.create('daily', { when: D.nextAt(Date.now(), s.at, s.tz) }); // נוצר מחדש אחרי כל הפעלה – נכון גם במעבר שעון
  if (!(await chrome.alarms.get('tick'))) await chrome.alarms.create('tick', { periodInMinutes: TICK_MIN, delayInMinutes: 1 });
  if (!(await chrome.alarms.get('poll'))) await chrome.alarms.create('poll', { periodInMinutes: POLL_MIN, delayInMinutes: POLL_MIN });
  await chrome.alarms.create('hour', { when: D.nextHour(Date.now()) + 5e3 }); // מכירות היום – בשעה העגולה הבאה (נוצר מחדש בכל הפעלה)
  await chrome.alarms.create('hrs', { when: D.nextHalf(Date.now()) + 10e3 }); // 0.1.14: שעות העובדים (0.1.15: 07:00–23:00) – בחצי השעה הבאה
}
chrome.runtime.onInstalled.addListener(() => { setupAlarms(); trigger('install'); });
chrome.runtime.onStartup.addListener(() => { setupAlarms(); trigger('startup'); });
setTimeout(() => stnKick().catch(() => {}), 2000); // 0.1.39: אחרי כל הפעלה של ה-service worker
if (chrome.idle && chrome.idle.onStateChanged) chrome.idle.onStateChanged.addListener((s) => { if (s === 'active') trigger('idle'); });
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'tick' || a.name === 'poll') updTick().catch(() => {});
  if (a.name === 'tick') ppTick().catch(() => {}); // 0.1.36: סוף זמן ההאזנה למסוף / שליחה חוזרת של הדוח
  if (a.name === 'poll' || a.name === 'tick') stnKick().catch(() => {}); // 0.1.39: עמדת מסוף אשראי – מוודא שהלולאה רצה
  if (a.name === 'daily') { setupAlarms(); trigger('daily'); }
  // 0.1.15: בשעה עגולה שני ה-alarms (מכירות היום ושעות העובדים) באים יחד – כל אחד מריץ את שלו ואחריו את השני. הנעילה busy מונעת ריצה כפולה,
  // והמשבצת שנלקחה (todaySt / hrsSt) מונעת חזרה – כך השנייה רצה מיד אחרי הראשונה ולא מחכה ל-tick
  // 0.1.23: מוצרים כל 30 דקות (prodTick) – אחרי מכירות היום ושעות העובדים באותה חצי שעה
  // 0.1.32: העברת מבצעים אוטומטית (promoTick) – אחרונה בשרשרת, אחרי המוצרים (קטלוג וקודי הפריטים כבר עדכניים), עם תקציב זמן
  else if (a.name === 'hour') { chrome.alarms.create('hour', { when: D.nextHour(Date.now()) + 5e3 }); todayTick().then(() => hoursTick()).then(() => prodTick()).then(() => promoTick()).catch(() => {}); }
  else if (a.name === 'hrs') { chrome.alarms.create('hrs', { when: D.nextHalf(Date.now()) + 10e3 }); hoursTick().then(() => todayTick()).then(() => prodTick()).then(() => promoTick()).catch(() => {}); }
  else if (a.name === 'tick') tick().then(() => todayTick()).then(() => hoursTick()).then(() => prodTick()).then(() => promoTick()).catch(() => {}); // השלמה: שעה / חצי שעה שה-alarm שלה הוחמץ (מחשב ישן או ריצה אחרת) – פעם אחת
  else if (a.name === 'start') startAuto().catch(() => {});
  else if (a.name === 'retry') resume().catch(() => {});
  else if (a.name === 'poll') pollOnce().catch(() => {});
});
// ---------- עדכון אוטומטי (0.1.7) ----------
// הסקריפט במחשב החנות מחליף את קבצי התיקייה וכותב upd.json. כאן – רק קריאה מהדיסק והחלטה (lib/upd.js); אין הורדה מהתוסף.
async function diskFile(name) {
  try { const r = await fetch(chrome.runtime.getURL(name), { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch (e) { return null; }
}
async function updInfo() {
  const [m, u] = await Promise.all([diskFile('manifest.json'), diskFile('upd.json')]);
  return { disk: m && typeof m.version === 'string' ? m.version.slice(0, 20) : '', upd: UP.cleanUpd(u) };
}
async function updTick() {
  if (busy) return false;
  const d = await updInfo();
  await set({ upd: Object.assign({ cur: VER, chk: Date.now() }, d) });
  const last = await get('updReload');
  if (!UP.wantReload({ cur: VER, disk: d.disk, upd: d.upd, busy, last, now: Date.now() })) return false;
  const run = await get('run');
  if (run && !P.isTerminal(run) && Date.now() - (run.touchedAt || 0) < P.STALE_MS) return false; // ריצה באמצע (או ממתינה לניסיון חוזר) – אחרי שתסתיים
  await set({ updReload: { to: d.disk, at: Date.now() } });
  if (busy) return false;
  (self.__cxTest.reload || (() => chrome.runtime.reload()))(); // בבדיקות אפשר להחליף (Playwright לא טוען מחדש תוסף מהשורת פקודה)
  return true;
}
// "עדכון המחשב" מהטלפון (0.1.10, uq בתשובת poll): בודקים אם בדיסק יש גרסה חדשה שהמשימה ב-Windows סיימה להעתיק,
// מדווחים לשרת (poll עם ack) ונטענים מחדש רק כשבטוח (אין ריצה). ההורדה עצמה – רק מהמשימה ב-Windows (כל 10 דקות).
// st: reload (נטען עכשיו) · same (אין גרסה חדשה בדיסק) · copying (גרסה חדשה בדיסק, ההעתקה עוד לא אושרה) · busy (סנכרון רץ – ייטען אחריו) · none (אין upd.json)
async function updReq(id) {
  await set({ lastUq: id }); // פעם אחת לכל בקשה, גם אם ה-service worker נסגר באמצע
  const d = await updInfo();
  await set({ upd: Object.assign({ cur: VER, chk: Date.now() }, d) });
  const run = await get('run');
  const running = busy || !!(run && !P.isTerminal(run) && Date.now() - (run.touchedAt || 0) < P.STALE_MS);
  let st;
  if (!d.upd) st = 'none';
  else if (!UP.VER_RE.test(d.disk) || UP.cmpVer(d.disk, VER) <= 0) st = 'same';
  else if (!UP.wantReload({ cur: VER, disk: d.disk, upd: d.upd, busy: false, last: null, now: Date.now() })) st = 'copying';
  else st = running ? 'busy' : 'reload';
  try { await (await api()).call('poll', { ack: id, res: { st, cur: VER, disk: UP.VER_RE.test(d.disk) ? d.disk : '' } }); } catch (e) { /* הטלפון יראה "לא הגיב" */ }
  if (st === 'reload' && !busy) {
    await set({ updReload: { to: d.disk, at: Date.now() } });
    (self.__cxTest.reload || (() => chrome.runtime.reload()))();
  }
  return st;
}
// "סנכרן עכשיו" מהטלפון: שואלים את השרת אם יש בקשה (בלי לפתוח את כספית). רק כשמחוברים, יש רשת ואין ריצה.
// שרת ישן (bad-op) → בדיקה כל 15 דקות, בלי להציג תקלה. החיבור בוטל (auth) → מפסיקים לבדוק עד חיבור מחדש / הפעלה של Chrome.
async function pollEvery(min) {
  const a = await chrome.alarms.get('poll');
  if (!a || a.periodInMinutes !== min) await chrome.alarms.create('poll', { periodInMinutes: min, delayInMinutes: min });
}
async function pollOnce() {
  if (busy || !navigator.onLine || !(await get('token'))) return null;
  let r;
  // ריצה שממתינה לניסיון חוזר: מדווחים מתי (wait) – הטלפון מציג "ינסה שוב ב-HH:MM" ולא "לא הגיב"
  const run0 = await get('run');
  const wait = run0 && run0.st === 'wait' && !P.isTerminal(run0) && +run0.retryAt > 0 ? +run0.retryAt : 0;
  const body = wait ? { wait } : {};
  // 0.1.10: מצב העדכון האוטומטי (upd.json) – רק כשהשתנה (המשימה ב-Windows כותבת אותו כל 10 דקות), ורק לשרת שמכיר את השדה (caps.uq)
  const caps0 = (await get('caps')) || {};
  const ui = caps0.uq ? await updInfo().catch(() => null) : null;
  if (ui && ui.upd && (await get('updSent')) !== ui.upd.at + '|' + ui.upd.ok + '|' + ui.upd.ver) body.upd = ui.upd;
  // 0.1.19: העדכון השעתי של מכירות היום נכשל (או נתקע) – מדווחים לשרת, כדי שהטלפון יראה למה "חלקי – עד השעה" לא מתקדם.
  // רק לשרת שמכיר את השדה (caps.tf), ורק כשהשתנה. עד 0.1.18 הכישלון נשמר רק כאן (todaySt)
  const tf = caps0.tf ? P.tfOf(await get('todaySt'), Date.now()) : null;
  if (tf && (await get('tfSent')) !== tf.s + '|' + tf.c) body.tf = tf;
  try { r = await (await api()).call('poll', body); } catch (e) {
    // שרת ישן (bad-op) / העסק כבוי זמנית (403) → כל 15 דקות; האסימון בוטל (401) → מפסיקים עד חיבור מחדש / הפעלת Chrome
    if (e.code === 'bad-op' || (e.code === 'auth' && e.status === 403)) await pollEvery(POLL_SLOW_MIN);
    else if (e.code === 'auth') await chrome.alarms.clear('poll');
    return null; // רשת / שרת – הבדיקה הבאה תנסה שוב
  }
  await pollEvery(POLL_MIN);
  if (body.upd) await set({ updSent: body.upd.at + '|' + body.upd.ok + '|' + body.upd.ver });
  if (body.tf) await set({ tfSent: body.tf.s + '|' + body.tf.c });
  // יכולות השרת (0.1.10): today = מכירות היום כל שעה, uq = "עדכון המחשב" מהטלפון; 0.1.14: hours = שעות העובדים (upload kind:'hours'). שרת ישן (בלי caps) → כבויות
  const cl = Array.isArray(r.caps) ? r.caps : [];
  // 0.1.15: hours2 = השרת מקבל empty (עובדים שכל השעות שלהם בחודש נמחקו בכספית). שרת בלי hours2 – לא שולחים empty (שדה לא מוכר נדחה)
  // 0.1.19: tf = השרת מקבל ב-poll את העדכון השעתי שנכשל
  const caps = { today: cl.includes('today'), uq: cl.includes('uq'), hours: cl.includes('hours'), hours2: cl.includes('hours2'), tf: cl.includes('tf'), prod30: cl.includes('prod30'), upf: cl.includes('upf') }; // 0.1.23: prod30 = מוצרים כל 30 דקות; 0.1.24: upf = השרת מפיק upd בתבנית "עדכון פריטים"
  if (caps.today !== !!caps0.today || caps.uq !== !!caps0.uq || caps.hours !== !!caps0.hours || caps.hours2 !== !!caps0.hours2 || caps.tf !== !!caps0.tf || caps.prod30 !== !!caps0.prod30 || caps.upf !== !!caps0.upf) await set({ caps });
  if (caps.uq && typeof r.uq === 'string' && P.REQ_RE.test(r.uq) && r.uq !== (await get('lastUq'))) { await updReq(r.uq).catch(() => {}); return null; }
  const [run, lastReq] = await Promise.all([get('run'), get('lastReq')]);
  const id = P.wantRemote(r, { busy, run, lastReq, now: Date.now() });
  if (!id || busy) return null; // עסוק – לא מסמנים את הבקשה; הבדיקה הבאה תיקח אותה
  const p = startRun({ manual: true, req: id }); // לוקח את הנעילה מיד (בלי await לפני כן)
  await set({ lastReq: id }); // גם אם ה-service worker נסגר באמצע – לא מתחילים פעמיים לאותה בקשה
  p.catch(() => {});
  return id;
}
async function tick() {
  if (!(await chrome.alarms.get('daily'))) await setupAlarms();
  const run = await get('run');
  if (P.canResume(run, Date.now())) return resume();
  return trigger('tick');
}
// ---------- מכירות היום כל שעה (0.1.10) ----------
// רק דוח המכירות של היום (בלי קטלוג ובלי קבצים לכספית), נשלח לשרת כ"חלקי – עד השעה HH:MM" (upload עם partial). לא hello ולא report:
// לא נספר כריצה, לא מקדם את היום האחרון שנקלט (lastSales), ולא נשמר ב-salesHash (הסנכרון הלילי שולח את היום המלא ודורס).
// לא מתחילים רק: בלי חיבור / רשת, כשריצה אחרת פעילה ממש עכשיו, מחוץ ל-07:00–23:00, בשבת וחג (שישי / ערב חג מ-14:00 עד מוצאי 21:00),
// כשהשעה הזו כבר נלקחה, ומול שרת ישן (caps.today). סנכרון לילי שנכשל / ממתין לניסיון חוזר / עוד לא הצליח – לא עוצר את מכירות היום
// (הנעילה busy מונעת שתי ריצות יחד; ניסיון חוזר שמתנגש נדחה ל-tick הבא). כישלון – רק בחלון התוסף (todaySt), בלי דיווח (השעה הבאה תנסה שוב).
async function todayTick(o) {
  const now = (o && o.now) || Date.now(); // now – לבדיקות בלבד
  if (busy || !navigator.onLine || !(await get('token'))) return null;
  if (!((await get('caps')) || {}).today) return null;
  const s = await sched();
  const slot = D.hourSlot(now, s.tz, TODAY_FROM, TODAY_TO);
  if (!slot || ((await get('todaySt')) || {}).slot === slot) return null;
  const run = await get('run');
  if (run && run.st === 'run' && Date.now() - (run.touchedAt || 0) < P.STALE_MS) return null; // ריצה פעילה (גם אם ה-service worker נסגר באמצעה – tick ימשיך אותה)
  return runToday(slot, now, s.tz);
}
async function runToday(slot, now, tz) {
  if (busy) return null;
  busy = true; // ריצה אחת בכל רגע (גם מול הסנכרון הלילי ו"סנכרן עכשיו")
  keepAlive(true);
  const t0 = Date.now(), day = D.dayStr(now, tz);
  let hm = D.hmOf(now, tz), out;
  try {
    await set({ todaySt: { slot, st: 'run', at: Date.now() } }); // השעה נלקחה – גם אם ה-service worker נסגר באמצע, לא חוזרים עליה
    const r0 = { flags: {} };
    await STEP.login(r0);
    const [y, m, d] = day.split('-');
    // 0.1.13: גם כאן – יהודה הנשיא, נחל לכיש וחזרה; העלאה חלקית אחת לשני הסניפים (בשרת: העלאה אחת ל-20 דקות, והיא מחליפה את כל מסמכי היום)
    const A = await salesAll(r0.tab, { day, dmy: `${d}/${m}/${y}` }, 300e3, { retry: false });
    hm = D.hmOf(now + (Date.now() - t0), tz); // "עד השעה" = מתי הדוח הורד מכספית
    const lines = A.list.flatMap((x) => x.p.lines.filter((l) => l.d === day));
    if (lines.length > 30000) throw P.err('limit', 'יותר מדי שורות מכירה היום לשליחה אחת');
    // 0.1.24 (תקלה 26.11): הסניף השני נכשל (A.br) – מעלים את מה שיש (הסניף המוצג; השיוך לסניף לפי מספר הסניף שבדוח), ורק אחר כך זורקים
    // את שגיאת הסניף (todaySt / tf). השרת מחליף רק את מסמכי הסניפים שנשלחו – הסניף השני נשאר מההעלאה הקודמת
    if (lines.length) await (await api()).call('upload', { run: U.rid('ct'), kind: 'sales', partial: true, day, hm, part: 0, parts: 1, lines });
    if (A.br) throw P.err(A.br.code, A.br.msg, { br: A.br, back: A.back, n: lines.length });
    // ליקוי 7: הסניף השני בלי בסיס להשוואה – לא נכנס לרשימה ולא עלה; הסניף המוצג כבר עלה למעלה
    if (A.unsure) throw P.err(A.unsure.code, A.unsure.msg, { br: A.unsure, back: A.back, n: lines.length });
    out = Object.assign({ slot, st: 'ok', at: Date.now(), day, hm, n: lines.length }, A.list.length > 1 ? { brs: A.list.map((x) => [x.br, x.p.lines.filter((l) => l.d === day).length]) } : {}, A.br ? { br: A.br } : {}, A.back ? { back: A.back } : {});
  } catch (e) {
    const code = e && typeof e.code === 'string' ? e.code : 'tab';
    // 0.1.13: לא הצלחנו להחזיר ליהודה הנשיא – מדווחים לשרת מיד (כמו ריצה שנכשלה), אלא אם סנכרון לילי ממתין (הוא יחזיר בתחילתו וידווח אם ייכשל)
    if (code === 'branch-restore') {
      const run = await get('run').catch(() => null);
      if (P.isTerminal(run)) await (await api()).call('report', { run: U.rid('ct'), kind: 'run', st: 'fail', err: { code, msg: String(e.message || '').slice(0, 300), step: 'today' }, steps: [], info: { today: day } }).catch(() => {});
    }
    // השרת דחה כי לפי השעון שלו זה עוד לא החלון (today-off) – השעה לא נחשבת "נלקחה", הבדיקה הבאה (tick) תנסה שוב
    out = Object.assign({ slot: code === 'today-off' ? null : slot, st: 'fail', at: Date.now(), day, hm, code, msg: String((e && e.message) || '').slice(0, 200) }, e && e.br ? { br: e.br } : {}, e && Number.isInteger(e.n) ? { n: e.n } : {}, e && e.back ? { back: e.back } : {});
    // השרת לא מכיר את השדה – מכבים עד ה-poll הבא, שקובע את caps מחדש לפי מה שהשרת מודיע (שרת ישן לא מודיע today → נשאר כבוי)
    if (code === 'bad-field' || code === 'bad-op') await set({ caps: Object.assign((await get('caps')) || {}, { today: false }) });
  } finally { keepAlive(false); busy = false; }
  await set({ todaySt: out });
  return out;
}
// ---------- שעות העובדים במשך היום (0.1.14; 0.1.15 – עד 23:00) ----------
// כל 30 דקות 07:00–23:00 (שעון העסק), לא בשבת וחג: רק החודש הנוכחי, שני הסניפים (hoursAll) והעלאה (upload kind:'hours').
// כמו מכירות היום: לא hello ולא report, לא נספר כריצה, לא נוגע ב-lastSales / sd. לא מתחילים כשריצה אחרת פעילה, בלי חיבור / רשת,
// כשחצי השעה הזו כבר נלקחה, ומול שרת שלא מודיע caps.hours. כישלון – רק בחלון התוסף (hrsSt), חוץ מ-branch-restore (דיווח מיד, כמו בשעתי).
async function hoursTick(o) {
  const now = (o && o.now) || Date.now(); // now – לבדיקות בלבד
  if (busy || !navigator.onLine || !(await get('token'))) return null;
  if (!((await get('caps')) || {}).hours) return null;
  const s = await sched();
  const slot = D.halfSlot(now, s.tz, HRS_FROM, HRS_TO);
  if (!slot || ((await get('hrsSt')) || {}).slot === slot) return null;
  const run = await get('run');
  if (run && run.st === 'run' && Date.now() - (run.touchedAt || 0) < P.STALE_MS) return null;
  return runHours(slot, HR.monthsFor(D.dayStr(now, s.tz), true));
}
async function runHours(slot, months) {
  if (busy) return null;
  busy = true;
  keepAlive(true);
  let out;
  try {
    await set({ hrsSt: { slot, st: 'run', at: Date.now() } }); // חצי השעה נלקחה – גם אם ה-service worker נסגר באמצע
    const r0 = { flags: {} };
    await STEP.login(r0);
    const A = await hoursAll(r0.tab, months);
    await hoursSend(A.list, months, U.rid('ch'));
    out = Object.assign({ slot, st: A.br ? 'fail' : 'ok', at: Date.now() }, hoursInfo(A, months), A.br ? { code: A.br.code, msg: A.br.msg } : {}, A.br && A.br.brd ? { brd: A.br.brd } : {}, A.back ? { back: A.back } : {}); // 0.1.45: גם אבחון בחירת הסניף
  } catch (e) {
    const code = e && typeof e.code === 'string' ? e.code : 'tab';
    if (code === 'branch-restore') {
      const run = await get('run').catch(() => null);
      if (P.isTerminal(run)) await (await api()).call('report', { run: U.rid('ch'), kind: 'run', st: 'fail', err: { code, msg: String(e.message || '').slice(0, 300), step: 'hours' }, steps: [], info: { hrs: months } }).catch(() => {});
    }
    out = Object.assign({ slot, st: 'fail', at: Date.now(), m: months, code, msg: String((e && e.message) || '').slice(0, 200) }, e && e.vis ? { vis: e.vis } : {}); // 0.1.58: אבחון הציור ברקע גם בכישלון
    if (code === 'bad-field' || code === 'bad-kind') await set({ caps: Object.assign((await get('caps')) || {}, { hours: false }) }); // שרת שלא מכיר – עד ה-poll הבא
  } finally { keepAlive(false); busy = false; }
  await set({ hrsSt: out });
  return out;
}
// ---------- מוצרים כל 30 דקות (0.1.23, 26.11.2026) ----------
// 07:00–23:00 לפי שעון העסק, לא בשבת וחג (days.js quiet), בכל חצי שעה פעם אחת (prodSt.slot), לא כשריצה אחרת פעילה, רק מול שרת עם caps.prod30.
// cfg (מגבלות) → קטלוג → upload → preview → apply → exportNew → exportPrice → exportUpd. בלי מכירות, שעות, הקפה, hello ו-report מלא;
// בסוף report { kind:'prod' } קצר (השרת שומר p30 ומשחרר את המנעול). בלי שום בדיקה או החלפה של סניף – בסניף שמוצג.
async function prodTick(o) {
  const now = (o && o.now) || Date.now(); // now – לבדיקות בלבד
  if (busy || !navigator.onLine || !(await get('token'))) return null;
  if (!((await get('caps')) || {}).prod30) return null;
  const s = await sched();
  const slot = D.halfSlot(now, s.tz, HRS_FROM, HRS_TO);
  if (!slot || ((await get('prodSt')) || {}).slot === slot) return null;
  const run = await get('run');
  if (run && !P.isTerminal(run) && Date.now() - (run.touchedAt || 0) < P.STALE_MS) return null; // ריצה פעילה או ממתינה לניסיון חוזר
  return runProd(slot);
}
async function runProd(slot) {
  if (busy) return null;
  busy = true;
  keepAlive(true);
  const r0 = { id: U.rid('cp'), flags: {}, info: {} };
  r0.srv = r0.id;
  const n = {};
  let out;
  try {
    await set({ prodSt: { slot, st: 'run', at: Date.now() } }); // חצי השעה נלקחה – גם אם ה-service worker נסגר באמצע
    const c = await (await api()).call('cfg', {});
    const L = (c && c.limits) || {};
    const lim = (v, cap, d) => Math.min(cap, Number.isFinite(+v) && v != null ? Math.max(0, +v) : d);
    r0.limits = { price: Math.min(U.LIMITS.price, +L.price > 0 ? +L.price : U.LIMITS.price), newMax: lim(L.newMax, U.LIMITS.newMax, U.LIMITS.newMax), updMax: lim(L.updMax, U.LIMITS.updMax, 1) };
    await STEP.login(r0);
    r0.info.catalog = await STEP.catalog(r0);
    n.cat = +r0.info.catalog.codes || 0;
    await STEP.catPreview(r0);
    r0.info.catApply = await STEP.catApply(r0);
    if (r0.flags.noCat) out = { slot, st: 'skip', code: 'first-manual' }; // הסנכרון הראשון של הקטלוג – רק באפליקציה
    else {
      if ((await sel()).importEnabled === true) {
        const a = await STEP.exportNew(r0), b = await STEP.exportPrice(r0), u = await STEP.exportUpd(r0);
        n.nw = +a.n || 0; n.pr = +b.n || 0; n.up = +u.n || 0;
      }
      const soft = r0.flags.nw || r0.flags.up;
      out = Object.assign({ slot, st: soft ? 'fail' : 'ok', n }, soft ? { code: soft.code, msg: String(soft.msg || '').slice(0, 200) } : {});
    }
  } catch (e) {
    const code = e && typeof e.code === 'string' ? e.code : 'tab';
    out = { slot, st: 'fail', n, code, msg: String((e && e.message) || '').slice(0, 200) };
    if (code === 'bad-kind' || code === 'bad-field') await set({ caps: Object.assign((await get('caps')) || {}, { prod30: false }) }); // שרת שלא מכיר – עד ה-poll הבא
  } finally { keepAlive(false); busy = false; }
  out.at = Date.now();
  await set({ prodSt: out });
  if (out.st === 'ok') { const st = (await get('st')) || {}; st.prodAt = out.at; await set({ st }); }
  if (out.code !== 'auth') {
    const c = /^[a-z0-9-]{1,30}$/.test(out.code || '') ? out.code : out.code ? 'fail' : undefined;
    await (await api()).call('report', Object.assign({ run: r0.srv, kind: 'prod', st: out.st, n }, c ? { c } : {})).catch(() => {});
  }
  return out;
}
// בדיקה: צריך להריץ? אם כן – מתחילים בעוד 2 דקות (alarm 'start')
async function trigger(src) {
  if (!(await get('token')) || busy) return false;
  const run = await get('run');
  if (run && !P.isTerminal(run) && Date.now() - (run.touchedAt || 0) < P.STALE_MS) return false;
  const s = await sched(), st = (await get('st')) || {};
  if (!D.isDue(Date.now(), s.at, st.lastOkDay, s.tz)) return false;
  if (blockedSlot(st, s)) return false;
  if (await chrome.alarms.get('start')) return false;
  await chrome.alarms.create('start', { delayInMinutes: START_DELAY_MIN });
  await set({ st: Object.assign(st, { lastTrigger: { src, at: Date.now() } }) });
  return true;
}
// כישלון שאינו זמני (כפתור לא נמצא, מגבלה, גרסה…) – לא מנסים שוב אוטומטית עד מועד הסנכרון הבא (הודעה כבר נשלחה למנהל)
function blockedSlot(st, s) {
  const L = st.lastRun;
  return !!(L && L.st === 'fail' && !P.RETRY.has(L.code) && st.failSlot && st.failSlot === D.slotDay(Date.now(), s.at, s.tz));
}
// אחרי "צריך התחברות": בודקים בלשונית שלנו (טעינה מחדש, בלי לפנות לשרת) אם בעל העסק כבר התחבר
async function loggedInNow() {
  const tab = await ownTab(false);
  await chrome.tabs.reload(tab);
  await waitLoaded(tab);
  await ensurePage(tab);
  return !(await isLoginTab(tab));
}
async function startAuto() {
  if (!navigator.onLine || busy) return; // הבדיקה הבאה (15 דקות) תנסה שוב
  const s = await sched(), st = (await get('st')) || {};
  if (!D.isDue(Date.now(), s.at, st.lastOkDay, s.tz) || blockedSlot(st, s)) return;
  if (st.lastRun && st.lastRun.st === 'needs-login' && !(await loggedInNow().catch(() => false))) return;
  return startRun({ manual: false });
}

// ---------- נעילה: ריצה אחת בכל רגע (ב-service worker יש מופע אחד בלבד) ----------
let busy = false;
let keepTimer = null;
function keepAlive(on) {
  if (on && !keepTimer) keepTimer = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20e3);
  if (!on && keepTimer) { clearInterval(keepTimer); keepTimer = null; }
}

// ---------- לשונית כספית של התוסף ----------
async function ownTab(active) {
  const id = (await chrome.storage.session.get('tab')).tab;
  if (id) {
    try {
      const t = await chrome.tabs.get(id);
      if (t && BO_RE.test(String(t.url || t.pendingUrl || ''))) { if (active) await chrome.tabs.update(id, { active: true }); return t.id; }
    } catch (e) { /* הלשונית נסגרה */ }
  }
  const S0 = await sel();
  const t = await chrome.tabs.create({ url: CASPIT_APP + (S0.start || ''), pinned: true, active: !!active });
  await chrome.storage.session.set({ tab: t.id });
  await waitLoaded(t.id);
  await ensurePage(t.id);
  return t.id;
}
// דף שגיאה (למשל הרשת עוד לא עלתה אחרי התעוררות) → טוענים מחדש עד פעמיים, אחרת "אין רשת" (ניסיון חוזר)
async function ensurePage(tabId) {
  for (let i = 0; ; i++) {
    try { await chrome.scripting.executeScript({ target: { tabId }, func: () => 1 }); return; } catch (e) {
      if (!/error page/i.test(String(e && e.message)) || i >= 2) throw P.err('network', 'כספית לא נטענה – אין חיבור?');
    }
    await sleep(3000);
    await chrome.tabs.reload(tabId);
    await waitLoaded(tabId);
  }
}
async function waitLoaded(tabId, ms) {
  const end = Date.now() + (ms || 60e3);
  for (;;) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) throw P.err('selector-miss', 'הלשונית של כספית נסגרה');
    if (t.status === 'complete') break;
    if (Date.now() > end) throw P.err('timeout', 'כספית לא נטענה בזמן');
    await sleep(500);
  }
  await sleep(1500);
}
async function inIso(tabId, func, args) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['lib/selectors.js'] });
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func, args: args || [] });
  return r && r.result;
}
async function inMain(tabId, func, args) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args: args || [] });
  return r && r.result;
}
// 0.1.58 (כספית האמיתית 0.1.57: עמוד 1 – n:1, nh:18 גם אחרי ציור מחדש; עמוד 2 – n:0, nh:14): ההשערה (לא מאומת) – Chrome לא מריץ requestAnimationFrame
// בלשונית מוסתרת, ו-ag-grid מצייר את התאים דרכו. ציור ברקע (החלטת בעל העסק): בלשונית של הרובוט בלבד (עולם MAIN), כשהיא מוסתרת – תחליף זמני ל-rAF /
// cancelAnimationFrame שמריץ את ה-callbacks במקרו-משימה של MessageChannel (לא מוגבלת ברקע) עם performance.now(). קצב: "דלי" של עד 60 פריימים, מתמלא
// פריים לכל 16ms; דלי ריק → setTimeout (מוגבל ברקע) – בלי לולאה שתופסת את המעבד. אידמפוטנטי (window.__cxBgP); המקור מוחזר כשהלשונית נעשית גלויה
// ובסוף קריאת השעות (bgPaintOffIn). probe – בדיקה חד-פעמית (עד שנייה) אם rAF המקורי רץ, לפני ההתקנה. → { g (מזהה טעינת הדף), n, h, on, raf }
const bgPaintIn = async (probe) => {
  const W = window;
  let S = W.__cxBgP;
  if (!S) S = W.__cxBgP = { g: Math.random().toString(36).slice(2, 10), n: 0, on: 0, off: null };
  const h = document.hidden ? 1 : 0;
  let raf = null;
  if (probe && !S.on) {
    raf = await new Promise((res) => {
      let done = false;
      const fin = (v) => { if (!done) { done = true; res(v); } };
      setTimeout(() => fin(0), 1000);
      try { W.requestAnimationFrame(() => fin(1)); } catch (e) { fin(0); }
    });
  }
  if (document.hidden && !S.on) {
    const oR = W.requestAnimationFrame, oC = W.cancelAnimationFrame, q = new Map(), mc = new MessageChannel();
    let id = 1e9, sched = false, tok = 60, tT = performance.now();
    const flush = () => {
      sched = false;
      const t = performance.now(), L = [...q.values()];
      q.clear();
      for (const cb of L) { S.n++; try { cb(t); } catch (e) { setTimeout(() => { throw e; }); } }
    };
    mc.port1.onmessage = flush;
    const kick = () => {
      if (sched || !q.size) return;
      sched = true;
      const t = performance.now();
      tok = Math.min(60, tok + (t - tT) / 16); tT = t;
      if (tok >= 1) { tok--; mc.port2.postMessage(0); } else setTimeout(() => mc.port2.postMessage(0), 16);
    };
    const nR = function (cb) { if (!document.hidden || typeof cb !== 'function') return oR.call(W, cb); const i = ++id; q.set(i, cb); kick(); return i; };
    const nC = function (i) { if (q.delete(i)) return; return oC.call(W, i); };
    const onVis = () => { if (!document.hidden && S.off) S.off(); };
    S.off = () => {
      if (W.requestAnimationFrame === nR) W.requestAnimationFrame = oR;
      if (W.cancelAnimationFrame === nC) W.cancelAnimationFrame = oC;
      document.removeEventListener('visibilitychange', onVis);
      S.on = 0; S.off = null;
      kick(); // callbacks שכבר נרשמו – רצים פעם אחת
    };
    W.requestAnimationFrame = nR; W.cancelAnimationFrame = nC;
    document.addEventListener('visibilitychange', onVis);
    S.on = 1;
  }
  return { g: S.g, n: S.n, h, on: S.on, raf };
};
const bgPaintOffIn = () => { const S = window.__cxBgP; if (!S) return null; if (S.off) S.off(); return { g: S.g, n: S.n }; };
// מצב הציור ברקע לקריאת שעות אחת (hoursAll): V.vis – { h, raf, sh, n } (מספרים בלבד, info.hrs.vis). selectors.json hours.bgPaint:false – כבוי
const bgPaintNew = async () => ({ vis: { h: null, raf: null, sh: 0, n: 0 }, gs: {}, off: ((await sel()).hours || {}).bgPaint === false });
async function bgPaint(tab, V) {
  if (!V || V.off) return;
  const r = await inMain(tab, bgPaintIn, [V.vis.raf == null]).catch(() => null);
  if (!r) return;
  if (V.vis.h == null) V.vis.h = r.h;
  if (r.raf != null && V.vis.raf == null) V.vis.raf = r.raf;
  if (r.on) V.vis.sh = 1;
  bgPaintN(V, r);
}
const bgPaintN = (V, r) => { if (r && r.g) { V.gs[r.g] = Math.max(V.gs[r.g] || 0, +r.n || 0); V.vis.n = Object.values(V.gs).reduce((a, b) => a + b, 0); } };
const peekIn = (p, guard) => (self.CxSel.onPath(window, guard) ? self.CxSel.peek(document, p, { win: window, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) }) : { wrong: true });
const runFlowIn = (steps, vars, files, probe, guard) => self.CxSel.runSteps(steps, { doc: document, win: window, vars, files, probe, guard });
const wrongPage = () => P.err('wrong-page');
async function onBo(tabId) { const t = await chrome.tabs.get(tabId).catch(() => null); return !!t && BO_RE.test(String(t.url || '')) && !t.pendingUrl; }
async function guardBo(tabId) { if (!(await onBo(tabId))) throw wrongPage(); }
// מעבר מסך: תמיד בכתובת מלאה https://caspit.valu.co.il/bo#/<מסך> (tabs.update), ורק מלשונית שכבר במשרד האחורי
async function navTo(tabId, hash, fresh, ms) {
  if (!HASH_RE.test(String(hash || ''))) return false;
  await guardBo(tabId);
  const cur = String(((await chrome.tabs.get(tabId)) || {}).url || '');
  if (fresh && cur.endsWith(hash)) { await chrome.tabs.update(tabId, { url: CASPIT_APP + '#/' }); await sleep(ms || 1500); await guardBo(tabId); }
  await chrome.tabs.update(tabId, { url: CASPIT_APP + hash });
  const end = Date.now() + 30e3;
  for (;;) { const t = await chrome.tabs.get(tabId).catch(() => null); if (!t || t.status === 'complete' || Date.now() > end) break; await sleep(300); }
  await sleep(ms || 1500);
  await guardBo(tabId);
  return true;
}
// הצעדים רצים בדף בחלקים בין מעברי מסך (nav – מכאן, בכתובת מלאה); לפני כל חלק ואחרי הכול – בדיקת /bo
async function runFlow(tabId, name, vars, files, probe) {
  const steps = ((await sel()).flows || {})[name];
  if (!Array.isArray(steps)) throw P.err('selector-miss', 'אין הגדרה למסך ' + name);
  const out = { ok: true, steps: [], miss: null, text: '' };
  for (let i = 0; i < steps.length;) {
    const s = steps[i] || {};
    if (s.op === 'nav') {
      const ok = await navTo(tabId, s.hash, !!s.fresh, s.ms);
      out.steps.push({ i, op: 'nav', found: ok, done: ok });
      if (!ok) { out.ok = false; if (out.miss == null) out.miss = i; if (!probe) return out; }
      i++; continue;
    }
    // בחירת קובץ (0.1.6): מתוך הדף עצמו (MAIN world), עם ניסיונות חלופיים ואבחון – ראו putFile
    if (s.op === 'setFile' && !probe) {
      const q = (steps[i + 1] || {}).op === 'queue' ? steps[i + 1] : null;
      const r = await putFile(tabId, s, q, vars || {}, files && files[s.file]);
      out.steps.push(Object.assign({ i, op: 'setFile' }, r.rec));
      if (!r.ok) { out.ok = false; if (out.miss == null) out.miss = i; out.diag = r.diag || ''; return out; }
      i++; continue;
    }
    let j = i;
    while (j < steps.length && (steps[j] || {}).op !== 'nav' && ((steps[j] || {}).op !== 'setFile' || probe || j === i)) j++;
    await guardBo(tabId);
    const r = await inIso(tabId, runFlowIn, [steps.slice(i, j), vars || {}, files || null, !!probe, GUARD]);
    if (!r) { out.ok = false; if (out.miss == null) out.miss = i; return out; }
    for (const x of r.steps || []) out.steps.push(Object.assign(x, { i: x.i + i }));
    if (r.text) out.text = r.text;
    if (r.wrong) throw wrongPage();
    if (r.code) out.code = r.code;
    if (r.qd) out.qd = String(r.qd);
    if (r.hmax !== undefined) out.hmax = r.hmax;
    if (r.already) { out.already = r.already; return out; }
    if (!r.ok) { out.ok = false; if (out.miss == null && r.miss != null) out.miss = r.miss + i; if (!probe) return out; }
    i = j;
  }
  await guardBo(tabId);
  return out;
}
// ---------- בחירת קובץ בשדה ההעלאה של כספית (0.1.6) ----------
// תקלה 19.11: מהעולם המבודד הקובץ לא נכנס ל"ממתין לטעינה" (ידנית – כן). עכשיו: (1) בתוך הדף (MAIN world) עם הבנאים של הדף,
// (2) אם לא נכנס – אירוע גרירה (dragenter/dragover/drop) על השדה, (3) אם עדיין לא – אותו קובץ בסוג application/vnd.ms-excel
// (כמו ש-Windows מסמן CSV בבחירה ידנית). ניסיון נוסף רק כשהתור עדיין ריק; כל שורה אחרת בתור עוצרת (צעד queue שאחרי).
// בכישלון: אבחון (כמה שדות קובץ, כמה קבצים נבחרו, accept, הודעות גלויות בדף – מסוננות) בהודעה לשרת ובחלון התוסף.
const FILE_TRIES = [['change', 'text/csv'], ['drop', 'text/csv'], ['change', 'application/vnd.ms-excel']];
// 0.1.13 (אבחון 22.11 מכספית האמיתית): יש שני שדות קובץ – #positive-file-uploader מוסתר (הקובץ נכנס אליו ולא לתור), ושדה גלוי ליד "בחר קובץ"
// (שבו בעל העסק בוחר ידנית ושם זה עובד). לכן pref 'vis': קודם שדה גלוי שליד "בחר קובץ", אחר כך גלוי לפי ה-css, אחר כך כל גלוי; בלי שום שדה גלוי – כמו קודם.
// pref 'hid' – חלופה אחרונה (רק כשהתור עדיין ריק): השדה המוסתר. לפני כל ניסיון – ניקוי הערך של כל שדות הקובץ (רק שדות קובץ) מהניסיון הקודם
const setFileMain = (t, f, mode, mime, guard, pref) => {
  try { const L = location, p = String(L.pathname || ''); if (L.origin !== guard.origin || !(p === guard.path || p.startsWith(guard.path + '/'))) return { wrong: true }; } catch (e) { return { wrong: true }; }
  const isF = (e) => String(e.type).toLowerCase() === 'file';
  const pick = (x) => { if (!x || !x.css) return []; try { return Array.from(document.querySelectorAll(x.css)).filter(isF); } catch (e) { return []; } };
  const vis = (e) => e.getClientRects().length > 0;
  const allF = Array.from(document.querySelectorAll('input[type=file]'));
  const prim = pick(t).concat(pick(t && t.alt).filter((e) => !pick(t).includes(e)));
  const near = (e) => {
    try { const lb = e.id && document.querySelector('label[for="' + e.id.replace(/["\\]/g, '') + '"]'); if (lb && /בחר\s*קובץ/.test(lb.textContent || '')) return true; } catch (x) { /* */ }
    for (let p = e.parentElement, k = 0; p && p !== document.body && k < 3; p = p.parentElement, k++) if (/בחר\s*קובץ/.test(p.textContent || '') && !p.querySelector('table')) return true;
    return false;
  };
  const visL = prim.filter(vis).concat(allF.filter((e) => vis(e) && !prim.includes(e)));
  const hidL = prim.filter((e) => !vis(e));
  let el;
  if (pref === 'hid') el = hidL[0];
  else el = visL.find(near) || visL[0] || prim[0];
  if (!el) return { found: false, n: 0 };
  for (const x of allF) { try { if (isF(x) && x.value) x.value = ''; } catch (e) { /* */ } }
  const idOf = (e) => (e.id ? '#' + e.id : 'input[type=file]:nth(' + allF.indexOf(e) + ')').slice(0, 60);
  const bin = atob(f.b64), u = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
  const dt = new DataTransfer();
  dt.items.add(new File([u], f.name, { type: mime }));
  if (mode === 'drop') {
    for (const ty of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(ty, { bubbles: true, cancelable: true, composed: true, dataTransfer: dt }));
  } else {
    try { el.focus(); } catch (e) { /* */ }
    el.files = dt.files;
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }
  return { found: true, n: allF.length, vis: vis(el), files: (el.files || []).length, id: idOf(el), alt: vis(el) && hidL.length > 0 };
};
// התור "ממתין לטעינה": null = אין כותרת; אחרת [[שם, סוג]]
const queueIn = (s, guard) => { const S = self.CxSel; if (!S.onPath(window, guard)) return { wrong: true }; const R = S.queueRows(document, s); return { rows: R ? R.map((r) => r.slice(0, 2)) : null }; };
// אבחון: רק מבנה ומספרים, והודעות גלויות (התראה / שגיאה) – קצרות, מסוננות לפני היציאה
const fileDiagIn = (t, guard) => {
  const S = self.CxSel;
  if (!S.onPath(window, guard)) return { wrong: true };
  const ins = Array.from(document.querySelectorAll('input[type=file]'));
  const el = S.find(document, t);
  const msgs = Array.from(document.querySelectorAll('[role=alert],.alert,.toast,.toasted,.v-toast,.swal2-popup,.invalid-feedback,.text-danger,.error,.el-message,.notification,.noty_body'))
    .filter((x) => x.getClientRects().length && !(x.closest && x.closest('table'))).map((x) => S.norm(x.textContent).slice(0, 80)).filter(Boolean).slice(0, 3);
  // 0.1.13: מזהה (css) של כל שדה קובץ ואם הוא גלוי – בלי ערכים
  const fids = ins.slice(0, 4).map((x) => S.cssPath(x).slice(0, 60) + (x.getClientRects().length ? '' : ' (מוסתר)'));
  return { fids, ins: ins.length, vis: ins.filter((x) => x.getClientRects().length).length, files: el ? (el.files || []).length : -1, val: el ? !!el.value : false, accept: el ? String(el.getAttribute('accept') || '').slice(0, 60) : '', multi: !!(el && el.multiple), msgs };
};
// 0.1.12: תמונה מסוננת של מסך הייבוא כשהצעד setFile / queue נכשל (selectors.js screen) – כותרות, כותרות טבלה ומספר שורות,
// מילות פעולה של כפתורים, מה שמסביב לשדה הקובץ, דיאלוג גלוי. נשלחת לשרת ב-info.scr של דיווח הריצה (לא בהודעה הקצרה), אחרי sanitize ועד ~4KB
const SCR_MAX = 4000;
const scrIn = (head, guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.screen(document, { head }); };
async function scrOf(tabId, flow, res) {
  try {
    const fl = ((await sel()).flows || {})[flow] || [];
    const st = res && res.miss != null ? fl[res.miss] || {} : {};
    if (st.op !== 'setFile' && st.op !== 'queue' && st.op !== 'queueEmpty') return null; // 0.1.17: גם כשהעצירה לפני הבחירה (queueEmpty)
    const q = fl.find((x) => x && (x.op === 'queue' || x.op === 'queueEmpty')) || {};
    await guardBo(tabId);
    const r = await inIso(tabId, scrIn, [q.head || 'ממתין לטעינה', GUARD]);
    if (!r || r.wrong) return null;
    const rec = ((res.steps || []).filter((x) => x.i === res.miss).pop()) || {};
    return S.limit(S.sanitize(Object.assign({ v: 1, flow, op: st.op, err: String(rec.err || '').slice(0, 30) }, r)), SCR_MAX);
  } catch (e) { return null; }
}
async function putFile(tabId, s, q, vars, f) {
  const rec = { found: false, done: false };
  if (!f) return { ok: false, rec: Object.assign(rec, { err: 'no-file' }) };
  const tries = (q ? FILE_TRIES : FILE_TRIES.slice(0, 1)).map((x) => x.concat(['vis']));
  const log = [];
  for (let k = 0; k < tries.length; k++) {
    await guardBo(tabId);
    if (k) {
      const Q = await inIso(tabId, queueIn, [q, GUARD]);
      if (Q && Q.wrong) throw wrongPage();
      if (Q && Q.rows && Q.rows.length) break; // משהו כבר בתור – לא מוסיפים; הצעד queue יחליט
    }
    const [mode, mime, pref] = tries[k];
    const r = await inMain(tabId, setFileMain, [s.t, f, mode, mime, GUARD, pref]);
    if (r && r.wrong) throw wrongPage();
    if (!r || !r.found) { if (pref === 'hid') break; return { ok: false, rec: Object.assign(rec, { err: 'no-input' }), diag: 'לא נמצא שדה בחירת קובץ' }; }
    rec.found = true; rec.done = true; rec.n = r.n; rec.try = k + 1; rec.fid = r.id;
    log.push(mode + '/' + (mime === 'text/csv' ? 'csv' : 'xls') + ':' + r.files + (r.vis ? '' : '@' + (pref === 'hid' ? 'hid' : 'h')));
    // 0.1.13: אחרי כל הניסיונות בשדה הגלוי – חלופה אחרונה בשדה המוסתר (רק אם התור עדיין ריק – נבדק בתחילת הסבב הבא)
    const lastTry = k === tries.length - 1;
    if (q && lastTry && pref === 'vis' && r.alt) tries.push(['change', 'text/csv', 'hid']);
    if (!q) return { ok: true, rec };
    const end = Date.now() + (lastTry ? 8000 : 6000);
    for (;;) {
      await sleep(400);
      const Q = await inIso(tabId, queueIn, [q, GUARD]);
      if (Q && Q.wrong) throw wrongPage();
      const rows = (Q && Q.rows) || [];
      if (rows.length) { if (k) rec.via = mode + '/' + mime + (pref === 'hid' ? '/hid' : ''); return { ok: true, rec }; } // שלנו או לא – הצעד queue שאחרי בודק
      if (Date.now() > end) break;
    }
  }
  // לא נכנס לתור – אבחון. אם בינתיים משהו הופיע בתור – ממשיכים לצעד queue (הוא יאשר או יעצור)
  const Q = await inIso(tabId, queueIn, [q, GUARD]).catch(() => null);
  if (Q && Q.rows && Q.rows.length) return { ok: true, rec };
  const d = (await inIso(tabId, fileDiagIn, [s.t, GUARD]).catch(() => null)) || {};
  if (d.wrong) throw wrongPage();
  // כל חלק מסונן בנפרד (scrub חותך ל-200), וההודעות מהדף ראשונות – כדי שייכנסו גם אחרי הקיצור ל-290 בהודעה
  const diag = [
    (d.msgs || []).length ? 'הודעה בדף: ' + d.msgs.map((m) => S.scrub(m)).join(' | ') : '',
    `הקובץ לא נכנס ל"ממתין לטעינה" אחרי ${log.length} ניסיונות (${log.join(', ')})`,
    `שדות קובץ: ${d.ins} (גלויים ${d.vis})${(d.fids || []).length ? ' [' + d.fids.map((x) => S.scrub(x)).join(', ') + ']' : ''} · נבחרו: ${d.files}${d.val ? ' (יש ערך)' : ''}${Q && Q.rows === null ? ' · אין כותרת ממתין' : ''}${d.multi ? ' · multiple' : ''}`,
    'accept: ' + (S.scrub(d.accept || '') || '—'),
  ].filter(Boolean).join(' · ');
  return { ok: false, rec: Object.assign(rec, { err: 'no-queue' }), diag };
}
async function isLoginTab(tabId) {
  const L = (await sel()).login || {};
  return inIso(tabId, (cfg) => self.CxSel.isLogin(document, window, cfg), [L]);
}
// כספית היא אפליקציית דף אחד שמציירת את המסך אחרי הטעינה (במחשב איטי / רשת איטית – כמה שניות). מחכים עד שרואים
// דף התחברות או את המערכת המחוברת (login.shell), עד ms. בדיקה שנכשלה באמצע ניווט – ננסה שוב בסבב הבא. → { login, shell } או {} אם לא הוכרע
async function loginState(tabId, ms) {
  const L = (await sel()).login || {};
  const end = Date.now() + (ms || 20e3);
  for (;;) {
    const r = await inIso(tabId, (cfg) => ({ login: self.CxSel.isLogin(document, window, cfg), shell: !!(cfg.shell && self.CxSel.find(document, cfg.shell)) }), [L]).catch(() => null);
    if (r && (r.login || r.shell)) return r;
    if (Date.now() > end) return r || {};
    await sleep(1000);
  }
}

// ---------- תפיסת קובץ שכספית מורידה ----------
const waiting = new Map();
function waitFile(nonce, tabId, ms) {
  return new Promise((resolve, reject) => {
    const tm = setTimeout(() => { waiting.delete(nonce); reject(P.err('timeout', 'הקובץ מכספית לא הגיע בזמן')); }, ms);
    waiting.set(nonce, { tabId, resolve: (v) => { clearTimeout(tm); waiting.delete(nonce); resolve(v); } });
  });
}
async function arm(tabId, nonce) {
  await inMain(tabId, (n) => !!(window.__cxHook && window.__cxHook.arm(n)), [nonce]);
  await chrome.tabs.sendMessage(tabId, { t: 'cx-arm', nonce });
}
async function disarm(tabId) {
  await inMain(tabId, () => window.__cxHook && window.__cxHook.disarm()).catch(() => {});
  await chrome.tabs.sendMessage(tabId, { t: 'cx-disarm' }).catch(() => {});
}
const missErr = (name, r) => P.err('selector-miss', `לא נמצא רכיב במסך "${name}" (צעד ${(r.miss || 0) + 1})`, { miss: r.steps && r.steps[r.miss] });
// קובץ מכספית: קודם נקודת קצה (אם הוגדרה), ואם אין או נכשלה – דרך המסך
async function capture(tabId, name, vars, ms) {
  await guardBo(tabId);
  const ep = ((await sel()).endpoints || {})[name];
  if (ep && ep.pathTemplate) {
    const r = await inMain(tabId, (e, v) => window.__cxHook && window.__cxHook.call(e, v), [ep, vars]).catch(() => null);
    if (r && (r.st === 401 || r.st === 403)) throw P.err('needs-login');
    if (r && r.b64) return { name: r.name || name, mime: r.ct, bytes: U.fromB64(r.b64), via: 'endpoint' };
  }
  const nonce = U.rid('n') + U.rid('');
  const got = waitFile(nonce, tabId, ms);
  got.catch(() => {});
  await arm(tabId, nonce);
  try {
    const r = await runFlow(tabId, name, vars, null, false);
    if (!r || !r.ok) { if (await isLoginTab(tabId).catch(() => false)) throw P.err('needs-login'); throw missErr(name, r || {}); }
    const f = await got;
    return { name: f.name, mime: f.mime, bytes: U.fromB64(f.b64), via: f.via };
  } finally {
    waiting.delete(nonce);
    await disarm(tabId);
  }
}
function rowsOf(f) {
  try { return U.readRows(f.bytes, f.name, self.XLSX, C); } catch (e) { throw P.err('endpoint-changed', 'לא הצלחנו לקרוא את הקובץ מכספית'); }
}

// ---------- סניפים (0.1.13, החלטה 14) ----------
// selectors.json branch: names (כל הסניפים), home ("יהודה הנשיא" – הסניף שכל השאר רץ בו), also (סניפים נוספים למכירות: "נחל לכיש"),
// switch (פקד הסניף: vue-multiselect ב-#store-switch-field). בלי switch / also – סניף אחד, כמו קודם.
// כלל: בסוף כל ריצה שהחליפה סניף (גם בכישלון) – חזרה ל-home ובדיקה; בתחילת כל ריצה (וכל שלב שנוגע בכספית) – אם הנבחר אינו home, מחזירים קודם.
async function brCfg() {
  const b = (await sel()).branch || {};
  if (!b.switch || !b.home || !Array.isArray(b.names)) return null;
  return Object.assign({ names: b.names, home: b.home, also: Array.isArray(b.also) ? b.also : [] }, b.switch, { lsSet: b.lsSet === true }); // 0.1.51: lsSet – החלפה דרך האחסון (אפשר לכבות ב-selectors.json)
}
const brCurIn = (cfg, guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.branchCur(document, cfg); };
const brDiagIn = (cfg, guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return null; return X.branchDiag(document, cfg, window); };
const brPickIn = (cfg, name, guard, m) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.branchPick(document, cfg, name, { m, win: window, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) }); };
const brCloseIn = (cfg, guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.branchClose(document, cfg, window); };
const brSigIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return null; return X.brStoreSig(window); };
// 0.1.51: ערכי האחסון של חנות/סניף (רק מספרים שלמים קצרים; אחרת סוג ואורך – selectors.js brStoreVals), וכתיבה ל-positive.bo.store_id בלבד (brStoreSet)
const brValsIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return null; return X.brStoreVals(window); };
const brLearnIn = (guard, ids, at, name, names, now) => { const X = self.CxSel; if (!X.onPath(window, guard)) return null; return X.brIdLearn(ids, at, name, X.brStoreVals(window), names, now); };
const brPlanIn = (guard, ids, name, on) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.brLsPlan(ids, name, X.brStoreVals(window), on); };
const brIdSetIn = (guard, id, prev) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.brStoreSet(window, id, prev); };
const brRawIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return { x: X.brStoreRaw(window) }; };
// החזרה מותנית: רק אם הערך הנוכחי עדיין id (מה שכתבנו) → prev בדיוק. אחרת לא נוגעים (did 0)
const brUndoIn = (guard, id, prev) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; const c = X.brStoreRaw(window); if (!c || c.v !== id) return { did: 0, ok: true }; const w = X.brStoreSet(window, null, prev); return { did: 1, ok: !!w.ok }; };
// סבב בדיקה 1 (0.1.51): רשומת החזרה brLsUndo { prev, id, at } נשמרת ב-chrome.storage לפני כל כתיבה ל-positive.bo.store_id, ונמחקת רק כשהערך הוחזר
// (או כבר שונה ממה שכתבנו). בכל כניסה (תחילת brNow ו-brSet): אם הערך הנוכחי עדיין id → מחזירים prev, טוענים מחדש, ומוחקים. כך גם קריסה / wrong-page
// באמצע מתוקנים בכניסה הבאה. אחרי מעבר מוצלח ב-'ls' הרשומה נשארת – והחזרה לסניף המקורי (branch-back) נעשית דרכה. brUndoN – מספר ההחזרות (info.hrs.lsUndo)
let brUndoN = 0;
async function brUndo(tab, cfg) {
  const u = await get('brLsUndo');
  if (!u || u.prev == null || !Number.isInteger(u.id)) return 0;
  if ((await boState(tab)) !== 'bo') return 0;
  const c = await inIso(tab, brUndoIn, [GUARD, u.id, u.prev]).catch(() => null);
  if (!c || c.wrong || !c.ok) return 0;
  await chrome.storage.local.remove('brLsUndo');
  if (!c.did) return 0;
  brUndoN++;
  await chrome.tabs.reload(tab); await waitLoaded(tab); await ensurePage(tab);
  if ((await boState(tab)) === 'off') throw wrongPage();
  await sleep(+cfg.settle || 2000);
  return 1;
}
// 0.1.51: למידת המיפוי סניף → positive.bo.store_id (chrome.storage brIds / brIdsAt), כשהסניף המוצג זוהה בוודאות (שם מתוך names). לא זורק
async function brLearn(tab, name, cfg) {
  try {
    const o = await chrome.storage.local.get(['brIds', 'brIdsAt']);
    const n = await inIso(tab, brLearnIn, [GUARD, o.brIds || null, o.brIdsAt || null, name, cfg.names, Date.now()]).catch(() => null);
    if (n && n.brIds) await chrome.storage.local.set({ brIds: n.brIds, brIdsAt: n.brIdsAt });
  } catch (e) { /* אבחון בלבד */ }
}
// מצב הלשונית בזמן החלפה (כספית עשויה לטעון את הדף מחדש): bo / loading (טעינה בתוך /bo) / off (מחוץ למשרד האחורי → wrong-page)
async function boState(tab) {
  const t = await chrome.tabs.get(tab).catch(() => null);
  if (!t) return 'gone';
  const u = String(t.pendingUrl || t.url || '');
  if (!BO_RE.test(u)) return 'off';
  return t.status === 'complete' && !t.pendingUrl ? 'bo' : 'loading';
}
// קריאת הסניף הנבחר, עד ms (המסך עוד מצויר / נטען מחדש) → { found, cur } או null
async function brRead(tab, cfg, ms) {
  const end = Date.now() + (ms || 0);
  for (;;) {
    const st = await boState(tab);
    if (st === 'off') throw wrongPage();
    if (st === 'gone') throw P.err('selector-miss', 'הלשונית של כספית נסגרה');
    const r = st === 'bo' ? await inIso(tab, brCurIn, [cfg, GUARD]).catch(() => null) : null;
    if (r && r.wrong) throw wrongPage();
    if (r && r.found) return r;
    if (Date.now() > end) return r;
    await sleep(700);
  }
}
// סימון של הדף הנוכחי (בעולם המבודד – נעלם כשהדף נטען מחדש). → true אם הסימון tok עדיין שם (null = לא נקרא)
const brMarkIn = (tok, set) => { if (set) { self.__cxBrTok = tok; return true; } return self.__cxBrTok === tok; };
async function brSame(tab, tok) { try { return !!(await inIso(tab, brMarkIn, [tok, false])); } catch (e) { return null; } }
// בחירת סניף ובדיקה שנקלטה. כישלון → code (branch-switch / branch-restore), בלי לנחש.
// 0.1.22 (תקלה 25.11: הדוח של נחל לכיש יצא של יהודה הנשיא): כספית מציגה את השם החדש בפקד מיד, אבל הבחירה נשמרת רק כשכספית
// טוענת את הדף מחדש בעצמה. לכן: מחכים לטעינה מחדש של כספית (עד reloadMs); אם לא הגיעה – טוענים מחדש בעצמנו.
// רק אחרי טעינה מחדש בודקים שהשם נשאר. לא נשאר → בוחרים שוב (עד 2 ניסיונות), ואחר כך code.
// 0.1.23: בכישלון – brd (אבחון מסונן, selectors.js branchDiag): לפני הבחירה, אחרי הבחירה, אחרי הטעינה מחדש; האירועים שנשלחו; האם השם הופיע; מי טען מחדש
// 0.1.35 (תקלה 26.11–10.12: אחרי הלחיצה השם הוצג, הרשימה נשארה פתוחה, כספית לא טענה מחדש, ואחרי הטעינה שלנו חזר לסניף הקודם).
// בעל העסק: אחרי הבחירה עוברות כ-5 שניות עד שהסניף באמת מתחלף, וטעינה מחדש לפני כן מחזירה אותו. לכן:
// (א) כל ניסיון בשיטת בחירה אחרת (cfg.methods, ברירת מחדל click ואז key – selectors.js branchPick), שמסיימת את הבחירה כמו משתמש (סגירת הרשימה);
// (ב) לא טוענים מחדש בעצמנו לפני שהרשימה נסגרה ועברו לפחות commitMs (ברירת מחדל 10 שניות) מהסגירה; אם ערכי האחסון של החנות השתנו
//     (קריאה בלבד, רק "השתנה / לא" – brStoreSig) – עוד 3 שניות לפחות, ואז אפשר להמשיך בלי לחכות את כל reloadMs;
// (ג) ההצלחה היחידה – כמו קודם: אחרי טעינה מחדש השם עדיין נבחר. brd מפרט לכל ניסיון: m (השיטה), ev, op (פתוח אחרי הבחירה), cl (פתוח אחרי הסגירה), ls (השתנה / לא), w (המתנה במילישניות)
async function brSet(tab, name, code) {
  const cfg = await brCfg();
  if (!cfg) throw P.err(code, 'אין הגדרה לפקד הסניף');
  const und = await brUndo(tab, cfg); // 0.1.51: החזרה ממעבר קודם ב-'ls' (גם החזרה לסניף המקורי אחרי מעבר מוצלח)
  let r = await brRead(tab, cfg, 15e3);
  if (!r || !r.found) throw P.err(code, `לא נמצא פקד הסניף במסך (רצינו "${name}")`);
  if (r.cur === name) return { same: true };
  const dg = () => inIso(tab, brDiagIn, [cfg, GUARD]).catch(() => null);
  const sig = () => inIso(tab, brSigIn, [GUARD]).catch(() => null);
  const brd = Object.assign({ want: name, tries: [] }, und ? { undo: 1 } : {});
  const sv = () => inIso(tab, brValsIn, [GUARD]).catch(() => null);
  brd.sv0 = await sv(); // 0.1.51: ערכי האחסון לפני הניסיונות (רק מספרים; אחרת סוג ואורך)
  let rd2 = false;
  const M = (Array.isArray(cfg.methods) && cfg.methods.length ? cfg.methods : ['click', 'key']).filter((x) => ['click', 'key', 'focus'].includes(x)).slice(0, 3);
  const commitMs0 = +cfg.commitMs || 10e3;
  // 0.1.44 (תקלה: ב-3 מתוך 8 לילות 7.12–14.12 הבחירה לא נקלטה, בשני הכיוונים): כל השיטות נכשלו → סבב שני: טעינה מחדש של הדף, 5 שניות המתנה,
  // בדיקה אם הסניף כבר מוצג (ואז הצלחה), ואחרת אותן שיטות שוב עם המתנה כפולה (commitMs × 2). ההצלחה נבדקת כמו קודם – רק אחרי טעינה מחדש. tries[].rd = 2 בסבב השני
  for (let rd = 1; rd <= 2; rd++) {
  const commitMs = commitMs0 * rd;
  if (rd === 2) {
    if ((await boState(tab)) === 'off') throw wrongPage();
    await chrome.tabs.reload(tab); await waitLoaded(tab); await ensurePage(tab);
    if ((await boState(tab)) === 'off') throw wrongPage();
    await sleep(5000);
    r = await brRead(tab, cfg, 15e3);
    if (r && r.cur === name && (await boState(tab)) === 'bo') { await brLearn(tab, name, cfg); return { ok: true, reloaded: true, m: 'rd2' }; }
    if (!r || !r.found) break;
    rd2 = true;
  }
  for (let k = 0; k < M.length; k++) {
    if ((await boState(tab)) === 'off') throw wrongPage();
    const tr = Object.assign({ m: M[k], pre: await dg() }, rd > 1 ? { rd } : {});
    brd.tries.push(tr);
    const tok = U.rid('b');
    await inIso(tab, brMarkIn, [tok, true]).catch(() => null);
    const s0 = await sig();
    const t0 = Date.now();
    const p = await inIso(tab, brPickIn, [cfg, name, GUARD, M[k]]).catch(() => null);
    if (p && p.wrong) throw wrongPage();
    if (p && p.why === 'no-opt') throw P.err(code, `האפשרות "${name}" לא נמצאה בפקד הסניף`);
    tr.ev = (p && p.ev) || (p ? [] : ['err']);
    if (p && p.why) tr.why = String(p.why).slice(0, 12);
    await sleep(1500);
    tr.post = await dg();
    tr.op = tr.post ? !!tr.post.open : null;
    // הרשימה עדיין פתוחה – יציאה מהפקד (כמו משתמש שלוחץ מחוץ לרשימה), ובדיקה שנסגרה
    let closedAt = tr.post && tr.post.open === false ? Date.now() : null;
    if (tr.post && tr.post.open) {
      const c = await inIso(tab, brCloseIn, [cfg, GUARD]).catch(() => null);
      if (c && c.wrong) throw wrongPage();
      tr.ev = tr.ev.concat((c && c.ev) || []);
      await sleep(500);
      const d = await dg();
      tr.cl = d ? !!d.open : null;
      if (d && d.open === false) closedAt = Date.now();
    }
    // 1) השם מופיע בפקד
    const end = Date.now() + (+cfg.ms || 30e3);
    let shown = false;
    while (Date.now() < end) {
      r = await brRead(tab, cfg, 0);
      if (r && r.cur === name) { shown = true; break; }
      await sleep(700);
    }
    tr.shown = shown;
    if (!shown) continue;
    // 2) כספית טוענת את הדף מחדש (הסימון נעלם), או שמרה את הבחירה (ערכי האחסון השתנו) והרשימה סגורה כבר commitMs
    const rEnd = t0 + Math.max(+cfg.reloadMs || 20e3, commitMs);
    let reloaded = false, lsAt = null;
    for (;;) {
      const st = await boState(tab);
      if (st === 'off') throw wrongPage();
      if (st === 'bo' && (await brSame(tab, tok)) === false) { reloaded = true; break; }
      if (st === 'bo') {
        if (closedAt == null) { const c = await brRead(tab, cfg, 0); if (c && c.open === false) closedAt = Date.now(); }
        if (lsAt == null && s0 != null) { const s1 = await sig(); if (s1 != null && s1 !== s0) lsAt = Date.now(); }
      }
      const now = Date.now();
      if (lsAt != null && closedAt != null && now - closedAt >= commitMs && now - lsAt >= 3000) break;
      if (now >= rEnd && (closedAt == null || now - closedAt >= commitMs)) break;
      if (now >= rEnd + commitMs + 5e3) break; // הרשימה לא נסגרה בכלל – לא מחכים לנצח
      await sleep(700);
    }
    tr.ls = lsAt != null ? 'chg' : s0 == null ? '?' : 'same';
    tr.w = Date.now() - t0;
    tr.rel = reloaded ? 'cx' : 'own';
    if (!reloaded) { await chrome.tabs.reload(tab); await waitLoaded(tab); await ensurePage(tab); }
    if ((await boState(tab)) === 'off') throw wrongPage();
    // 3) אחרי הטעינה מחדש – השם עדיין נבחר
    await sleep(+cfg.settle || 2000);
    r = await brRead(tab, cfg, 15e3);
    tr.after = await dg();
    if (r && r.cur === name && (await boState(tab)) === 'bo') { await brLearn(tab, name, cfg); return { ok: true, reloaded, m: M[k] }; }
  }
  }
  brd.sv1 = await sv(); // 0.1.51: ערכי האחסון אחרי הניסיונות
  // 0.1.51: כל השיטות נכשלו בשני הסבבים → החלפה דרך האחסון (brLsTry), רק אם המיפוי של היעד ידוע (brIds) והשיטה מופעלת (branch.lsSet)
  // סבב בדיקה 1: ההחלטה (כולל "הסבב השני לא רץ" – rd1) ב-brLsPlan, ותמיד נרשמת ב-brd.ls
  const L = await brLsTry(tab, cfg, name, brd, rd2);
  if (L.ok) return L.ok;
  if (L.r) r = L.r;
  throw P.err(code, `הבחירה בסניף "${name}" לא נקלטה בכספית (מוצג: ${(r && r.cur) || 'לא ידוע'})`, { brd: brdCap(brd) });
}
// 0.1.51 (כספית האמיתית 15.12: כל הבחירות לא נקלטו, ls:'same', positive.bo.store_id ב-localStorage): שיטה 'ls' – כשכל השיטות נכשלו בשני הסבבים.
// רק אם brLsPlan מאשר (branch.lsSet, brIds[name] ידוע, הערך הנוכחי מספרי ושונה, ואף סניף אחר לא ממופה לאותו ערך):
// שומרים את הערך הנוכחי, כותבים את brIds[name] ל-positive.bo.store_id (שום מפתח אחר), טוענים מחדש ובודקים שהשם המוצג הוא היעד ו-boState 'bo'.
// לא → מחזירים את הערך הקודם, טוענים מחדש, והשגיאה הרגילה (brd.ls = { tried:1, ok:0, rb }). → { ok:{ ok:true, reloaded:true, m:'ls' } } | { r } | {}
async function brLsTry(tab, cfg, name, brd, rd2) {
  const pl = await inIso(tab, brPlanIn, [GUARD, (await get('brIds')) || null, name, { on: !!cfg.lsSet, rd2: !!rd2 }]).catch(() => null);
  if (pl && pl.wrong) throw wrongPage();
  if (!pl || !pl.go) { brd.ls = { tried: 0, why: String((pl && pl.why) || 'err').slice(0, 8) }; return {}; }
  brd.ls = { tried: 1, ok: 0 };
  // סבב בדיקה 1: רשומת ההחזרה לפני הכתיבה
  const c0 = await inIso(tab, brRawIn, [GUARD]).catch(() => null);
  if (c0 && c0.wrong) throw wrongPage();
  if (!c0 || !c0.x || c0.x.v !== pl.cur) { brd.ls.why = 'raw'; return {}; }
  await chrome.storage.local.set({ brLsUndo: { prev: c0.x.raw, id: pl.id, at: Date.now() } });
  const w = await inIso(tab, brIdSetIn, [GUARD, pl.id, null]).catch(() => null);
  if (w && w.wrong) throw wrongPage(); // הרשומה נשארת – החזרה בכניסה הבאה
  if (!w || w.prev === undefined) { brd.ls.why = String((w && w.why) || 'err').slice(0, 8); await chrome.storage.local.remove('brLsUndo'); return {}; } // לא נכתב כלום
  const reload = async () => { await chrome.tabs.reload(tab); await waitLoaded(tab); await ensurePage(tab); if ((await boState(tab)) === 'off') throw wrongPage(); };
  let r = null, err = null;
  if (w.ok) {
    try {
      await reload();
      await sleep(+cfg.settle || 2000);
      r = await brRead(tab, cfg, 15e3);
      if (r && r.cur === name && (await boState(tab)) === 'bo') { brd.ls.ok = 1; return { ok: { ok: true, reloaded: true, m: 'ls' } }; } // הרשומה נשארת עד החזרה
    } catch (e) { err = e; }
    if (err && err.code === 'wrong-page') throw err; // הרשומה נשארת – החזרה בכניסה הבאה
  }
  // החזרת הערך הקודם (רק אם עדיין שלנו); לא הצליח (למשל דף שגיאה) – טעינה מחדש וניסיון נוסף
  const undo = async () => { const b = await inIso(tab, brUndoIn, [GUARD, pl.id, c0.x.raw]).catch(() => null); if (b && b.wrong) throw wrongPage(); return !!(b && b.ok); };
  let rb = await undo();
  if (!rb) { try { await reload(); rb = await undo(); } catch (e) { if (e.code === 'wrong-page') throw e; err = err || e; } }
  brd.ls.rb = rb ? 1 : 0;
  if (rb) await chrome.storage.local.remove('brLsUndo');
  try {
    await reload();
    await sleep(+cfg.settle || 2000);
    r = await brRead(tab, cfg, 15e3);
    brd.ls.cur = (r && r.cur) || '';
  } catch (e) { if (e.code === 'wrong-page') throw e; err = err || e; }
  if (err) brd.ls.ec = String(err.code || 'tab').slice(0, 20); // הקוד המקורי; הזריקה – P.err(code) הרגילה עם brd (brSet)
  return { r };
}
const brdCap = (x) => (JSON.stringify(x).length <= 3000 ? x : { want: x.want, n: x.tries.length, big: true, sv0: x.sv0, sv1: x.sv1, ls: x.ls, tries: x.tries.map((t) => ({ m: t.m, ev: t.ev, op: t.op, cl: t.cl, ls: t.ls, w: t.w, shown: t.shown, rel: t.rel, cur: t.after && t.after.cur })) });
// 0.1.23 (בעל העסק, 26.11): אין "סניף בית" קבוע – לפעמים עובדים בכוונה בנחל לכיש. הסניף שמוצג עכשיו (שם מתוך names), או '' (לא זוהה / אין הגדרה)
async function brNow(tab) {
  const B = await brCfg();
  if (!B) return '';
  await brUndo(tab, B); // 0.1.51: מעבר 'ls' שלא הוחזר (קריסה / wrong-page באמצע)
  const r = await brRead(tab, B, 15e3);
  const cur = r && r.found && B.names.includes(r.cur) ? r.cur : '';
  if (cur) await brLearn(tab, cur, B); // 0.1.51: המיפוי סניף → positive.bo.store_id
  return cur;
}
// fn בסניף name, ואחר כך חזרה לסניף back (שהיה מוצג בתחילת הריצה). לא זורק על כישלון בחזרה: { res, err, back:{ code:'branch-back', br, msg, brd? } }
async function inBranchBack(tab, name, back, fn) {
  let res, err = null, bk = null;
  try { const sw = await brSet(tab, name, 'branch-switch'); res = await fn(sw); } catch (e) { err = e; } // 0.1.51: fn מקבל את תוצאת המעבר (m:'ls')
  if (!(err && err.code === 'wrong-page')) {
    try { await brSet(tab, back, 'branch-back'); } catch (e) {
      if (e.code === 'wrong-page') throw e;
      bk = Object.assign({ code: 'branch-back', br: back, msg: String((e && e.message) || P.msgOf('branch-back')).slice(0, 200) }, e && e.brd ? { brd: e.brd } : {});
    }
  }
  return { res, err, back: bk };
}
// לוודא שכספית בסניף הבית (תחילת ריצה / שלב). בלי הגדרת סניפים – כלום
async function brHome(tab) {
  const cfg = await brCfg();
  if (!cfg) return null;
  try { return await brSet(tab, cfg.home, 'branch-restore'); } catch (e) {
    if (e.code === 'wrong-page' || e.code === 'branch-restore') throw e;
    throw P.err('branch-restore', String(e.message || e).slice(0, 200));
  }
}
// הרצת fn בסניף name, וחזרה לבית תמיד (גם בכישלון). החזרה נכשלה → branch-restore (גובר, חוץ מ-wrong-page / needs-login שקרו קודם)
async function inBranch(tab, name, fn) {
  let res, err = null;
  try { await brSet(tab, name, 'branch-switch'); res = await fn(); } catch (e) { err = e; }
  try { await brHome(tab); } catch (e) {
    if (err && (err.code === 'wrong-page' || err.code === 'needs-login')) throw err;
    if (e.code === 'wrong-page') throw e;
    throw P.err('branch-restore', String(e.message || '').slice(0, 200));
  }
  if (err) throw err;
  return res;
}
// אימות הסניף הנוסף: בכל השורות "שם סניף" ו"מספר סניף" קיימים ושונים מאלה של הבית (ref). דוח ריק – תקין
function brCheck(ref, lines, name, hn0) {
  const hn = hn0 || 'יהודה הנשיא';
  if (!lines.length) return null;
  const vals = (L) => ({ bn: [...new Set(L.map((l) => l.bn || '').slice(0, 2000))].slice(0, 3), bk: [...new Set(L.map((l) => (l.bkn ? '' : l.bk || '')))].slice(0, 3) });
  const v = vals(lines), vs = (x) => `שם: ${x.bn.map((t) => t || 'ריק').join('/') || '—'}, מספר: ${x.bk.map((t) => t || 'ריק').join('/') || '—'}`;
  if (!ref.bn.length && !ref.bk.length) return P.err('branch-same', `${name}: אין נתוני סניף של ${hn} להשוואה (${vs(v)}) – לא נשלח`, { vals: { [name]: v } });
  const bad = lines.some((l) => !l.bn || l.bkn || !/^\d+$/.test(String(l.bk || '')) || ref.bn.includes(l.bn) || ref.bk.includes(l.bk));
  return bad ? P.err('branch-same', `${name}: "שם סניף" / "מספר סניף" לא שונים מ${hn} או ריקים (${name} – ${vs(v)}; ${hn} – ${vs(ref)}) – לא נשלח`, { vals: { [name]: v, home: ref } }) : null;
}
// הסניף של הבית לפי הדוח (שם + מספר), עם מה שנשמר מריצות קודמות (יום בלי מכירות ביהודה הנשיא)
// 0.1.23: לכל סניף בנפרד (brRefs[שם]) – הסניף שמתחילים ממנו משתנה. brRef הישן (של יהודה הנשיא) – חלופה רק ל-home
// בסיס שמור לסניף (בלי לעדכן): brRefs[שם], ול-home גם brRef הישן
async function brRefOf(name) {
  const all0 = (await get('brRefs')) || {}, B = await brCfg();
  const o = all0[name] || (B && name === B.home ? await get('brRef') : null) || { bn: [], bk: [] };
  return { bn: (o.bn || []).slice(0, 5), bk: (o.bk || []).slice(0, 5) };
}
async function brRef(lines, name) {
  const all0 = (await get('brRefs')) || {}, B = await brCfg();
  const old = all0[name] || (B && name === B.home ? await get('brRef') : null) || { bn: [], bk: [] };
  const bn = [...new Set(lines.map((l) => l.bn).filter(Boolean))], bk = [...new Set(lines.filter((l) => !l.bkn).map((l) => l.bk).filter(Boolean))];
  if (bn.length || bk.length) { all0[name] = { bn: bn.slice(0, 5), bk: bk.slice(0, 5) }; await set({ brRefs: all0 }); return { bn, bk }; }
  return { bn: (old.bn || []).slice(0, 5), bk: (old.bk || []).slice(0, 5) };
}
const salesOf = (f) => { const rows = rowsOf(f), det = C.detect(rows); if (det.kind !== 'sales') throw P.err('endpoint-changed', 'הקובץ שהתקבל אינו "דוח מכירות לפריטים"'); return C.parseSales(rows, det); };
// דוח המכירות לכל הסניפים: הבית כמו קודם, ואחר כך כל סניף נוסף – אותו דוח לאותו טווח, וחזרה לבית (inBranch).
// כישלון בסניף נוסף (מעבר, דוח, branch-same) – הבית נשלח בכל זאת, והשגיאה ב-br (מדווחת בסוף הריצה). retry: שגיאה זמנית בסניף הנוסף
// נזרקת (ניסיון חוזר של כל היום) כל עוד נשאר ניסיון. wrong-page / needs-login / branch-restore – תמיד נזרקות.
// → { list: [{ br, f, p }], br: null | { code, msg, vals? } }
// 0.1.23 (בעל העסק, 26.11): אין סניף בית קבוע. קודם הסניף שמוצג עכשיו (start), ואחר כך כל סניף אחר מ-names, וחזרה ל-start.
// השיוך לסניף (bk) – לפי "מספר סניף" שבדוח עצמו. הסניף המוצג לא זוהה → רק הדוח שלו, בלי מעבר (br: branch-unknown).
// החזרה ל-start נכשלה → back (לא עוצר; לא ממשיכים לעבור סניפים), והריצה הבאה מתחילה מהסניף שמוצג אז.
// → { list: [{ br, f, p }], br: null | { code, msg, vals?, brd? }, back: null | { code:'branch-back', br, msg, brd? }, start }
async function salesAll(tab, vars, ms, o) {
  const B = await brCfg();
  const start = B ? await brNow(tab) : '';
  const f0 = await capture(tab, 'sales', vars, ms);
  const p0 = salesOf(f0);
  const out = { list: [{ br: start, f: f0, p: p0 }], br: null, back: null, start };
  if (!B) return out;
  if (!start) { out.br = { code: 'branch-unknown', msg: P.msgOf('branch-unknown') }; return out; }
  const others = B.names.filter((n) => n !== start);
  if (!others.length) return out;
  const ref = await brRef(p0.lines, start);
  for (const name of others) {
    const x = await inBranchBack(tab, name, start, async () => { const f = await capture(tab, 'sales', vars, ms); return { f, p: salesOf(f) }; });
    if (x.back) out.back = x.back;
    let e = x.err;
    if (!e) {
      const L = x.res.p.lines;
      // סבב בדיקה 1 (ליקוי 7): אין בסיס לסניף שמתחילים ממנו (פעם ראשונה, בלי מכירות) – משווים לבסיס השמור של הסניף השני.
      // גם הוא חסר / לא תואם → לא פוסלים ולא שולחים: היום לא נשלח (unsure) וייקלט בריצה הבאה
      if (!ref.bn.length && !ref.bk.length && L.length) {
        const o = await brRefOf(name);
        const fit = (o.bn.length || o.bk.length) && L.every((l) => (l.bn && o.bn.includes(l.bn)) || (!l.bkn && l.bk && o.bk.includes(l.bk)));
        if (fit) { out.list.push({ br: name, f: x.res.f, p: x.res.p }); await brRef(L, name); } else if (!out.unsure) out.unsure = { code: 'branch-unsure', msg: P.msgOf('branch-unsure') };
      } else { const bad = brCheck(ref, L, name, start); if (bad) e = bad; else { out.list.push({ br: name, f: x.res.f, p: x.res.p }); await brRef(L, name); } }
    }
    if (e) {
      const code = e && typeof e.code === 'string' ? e.code : 'tab';
      if (['wrong-page', 'needs-login'].includes(code)) throw e;
      if (o && o.retry && P.RETRY.has(code) && !x.back) throw e;
      if (!out.br) {
        const c = code === 'branch-same' || code === 'branch-switch' ? code : 'branch-sales';
        out.br = Object.assign({ code: c, msg: (c === 'branch-sales' ? name + ': ' : '') + String((e && e.message) || P.msgOf(c)).slice(0, 260) }, e.vals ? { vals: e.vals } : {}, e.brd ? { brd: e.brd } : {});
      }
    }
    if (x.back) break;
  }
  return out;
}

// ---------- שעות העובדים (0.1.14) ----------
// "עובדים" (#/employees) → "הצג רק עובדים פעילים" (רק אם לא מסומן) → לכל עובד "שעות לעובד" (#/employee-time-tracks/<מזהה>) → "יצוא לאקסל" של דף השעות.
// קריאה בלבד: הזרימות רצות במצב probe (רק צעדי safe, ובלי שום רכיב עם מילה אסורה – selectors.js denied); "עריכה", "עובד חדש",
// "הוספת כניסה ויציאה", "הצג רק מנהלים" ו"יצוא לאקסל" של הרשימה – לא נלחצים. רק /bo (navTo / guardBo / guard בתוך הדף).
// הרשימה עשויה להיות ag-grid עם שורות וירטואליות: גוללים עד הסוף (עד 300 גלילות / max שורות), כל שורה לפי row-index פעם אחת, וכל עובד (מזהה) פעם אחת.
// פרטיות: שמות ושעות רק בהעלאה לשרת – לא בהודעות, לא ב-hrsSt ולא בדיווח הריצה (שם רק מספרים).
const HRS_RE = /#\/employee-time-tracks\/(\d{1,12})(?:[/?]|$)/;
// 0.1.45: רשימת עובדים מחולקת לעמודים – עד HRS_PAGES עמודים, וכל מעבר עמוד עד HRS_PG_MS לבדיקה שהעמוד התחלף
const HRS_PAGES = 40, HRS_PG_MS = 15e3;
// בתוך הדף: סריקת הרשימה (clickK = null) או לחיצה על "שעות לעובד" בשורה clickK. → { rows:[{ k, id, nm }], grid, cnt, noCtl } | { clicked } | { miss }
// 0.1.45: clickNm – השם שנקרא בסריקה; במצב לחיצה, כשיש שם בשתי הקריאות והוא שונה → miss (לא לוחצים על עובד אחר)
const empIn = async (guard, max, clickK, clickNm) => {
  const X = self.CxSel;
  if (!X.onPath(window, guard)) return { wrong: true };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const RE = /#\/employee-time-tracks\/(\d{1,12})(?:[/?]|$)/;
  const vis = (e) => e.getClientRects().length > 0, txt = (e) => X.norm(e.innerText || e.textContent);
  const ctlOf = (els) => {
    for (const r of els) {
      const c = Array.from(r.querySelectorAll('a,button,[role=button],input[type=button],span')).filter((e) => vis(e) && txt(e).length <= 30 && /שעות לעובד/.test(txt(e) || e.value || ''));
      const m = c.filter((e) => !c.some((o) => o !== e && e.contains(o)))[0];
      if (m) return (m.closest && m.closest('a[href],button,[role=button]')) || m;
    }
    return null;
  };
  const idOf = (els, ctl) => {
    const as = [ctl && ctl.closest && ctl.closest('a[href]')].concat(...els.map((r) => Array.from(r.querySelectorAll('a[href]')))).filter(Boolean);
    for (const a of as) { const m = RE.exec(a.getAttribute('href') || ''); if (m) return m[1]; }
    return '';
  };
  const grid = Array.from(document.querySelectorAll('.ag-root-wrapper,.ag-root')).find(vis) || null;
  const NM = /^(שם|שם עובד|שם העובד|שם מלא)$/;
  let nameOf = () => '', rowsNow;
  if (grid) {
    const hd = Array.from(grid.querySelectorAll('.ag-header-cell[col-id]')).map((h) => ({ id: h.getAttribute('col-id'), t: txt(h) }));
    let nc = hd.filter((h) => NM.test(h.t)).slice(0, 1).map((h) => h.id);
    if (!nc.length) nc = ['שם פרטי', 'שם משפחה'].map((t) => (hd.find((h) => h.t === t) || {}).id).filter(Boolean);
    nameOf = (els) => nc.map((c) => { for (const r of els) { const x = Array.from(r.querySelectorAll('[col-id]')).find((e) => e.getAttribute('col-id') === c); if (x) return txt(x); } return ''; }).filter(Boolean).join(' ').slice(0, 60);
    rowsNow = () => {
      const by = new Map();
      for (const r of grid.querySelectorAll('[row-index]')) { const k = r.getAttribute('row-index'); if (!/^\d+$/.test(k) || (r.closest && r.closest('.ag-floating-top,.ag-floating-bottom,.ag-header'))) continue; if (!by.has(+k)) by.set(+k, []); by.get(+k).push(r); }
      return by;
    };
  } else {
    const tb = Array.from(document.querySelectorAll('table')).find((t) => vis(t) && ctlOf([t]));
    const th = tb ? Array.from(tb.querySelectorAll('thead th, tr:first-child th')).map(txt) : [];
    const ni = th.findIndex((t) => NM.test(t));
    nameOf = (els) => (ni >= 0 ? txt((els[0].querySelectorAll('td')[ni]) || document.createElement('i')).slice(0, 60) : '');
    rowsNow = () => new Map((tb ? Array.from(tb.querySelectorAll('tbody tr')).filter((r) => r.querySelector('td')) : []).map((r, k) => [k, [r]]));
  }
  const vp = grid ? ['.ag-body-viewport', '.ag-body-vertical-scroll-viewport', '.ag-center-cols-viewport'].map((c) => grid.querySelector(c)).find((e) => e && e.scrollHeight > e.clientHeight + 2) : null;
  const scrollTo = async (y) => { vp.scrollTop = y; vp.dispatchEvent(new Event('scroll')); await sleep(450); };
  // 0.1.45: האב שגולל באמת (כמו במבצעים 0.1.40 – לפעמים זה לא .ag-body-viewport) – חוזר לראש העמוד לפני הקריאה
  const sp = (() => { const r0 = grid && grid.querySelector('.ag-row[row-index]'); for (let e = r0 && r0.parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)) return e; return null; })();
  const got = new Map(), none = new Set(), seenK = new Set();
  // 0.1.51: אבחון השורות (רק בסריקה): סוגי הפקדים בשורות בלי "שעות לעובד" (selectors.js empRowDiag – רשימה לבנה בלבד), ותאים לא ריקים
  // 0.1.55 (כספית האמיתית: 18 שורות נקראו "חצי מצוירות" – בלי הפקד ועם ~3 תאים מתוך 6 – ונספרו noCtl, והגלילה נעצרה ב-19): שורה בלי "שעות לעובד"
  // היא זמנית (pend) – נבדקת שוב בכל קריאה, וכשהפקד מופיע עוברת לעובדים (late). שורה שעדיין מוצגת ובלי הפקד – המתנה קצרה (settle) לפני ההחלטה:
  // עד ROW_MS לשורה שנראית שלמה, עד HALF_MS לשורה "חצי מצוירת" (בלי פקדים, או מעט תאים לעומת שורות עם הפקד), ועד PG_MS המתנה בסך הכול לעמוד.
  // רק שורה שנראית שלמה ונשארה בלי הפקד אחרי ההמתנה נספרת noCtl (none) ומול שורת הסיכום (exp). סבב בדיקה 1: שורה "חצי מצוירת" בסוף ההמתנה,
  // שורה שעוד לא הוכרעה כשתקציב העמוד (PG_MS) נגמר, או שנשארה זמנית בסוף – לא מוכרעת (nh): לא noCtl, לא נספרת מול exp, והרשימה מסומנת short
  // (hoursBr – בלי empty). אבחון השורות בלי הפקד – לפי המצב הסופי (nd)
  const dg = { k: {}, cc: 0, rc: 0, cn: 0, rn: 0 }, dk = new Set(), pend = new Map(), nd = new Map(), nh = new Set();
  const ROW_MS = 1500, HALF_MS = 5000, PG_MS = 10e3;
  let cur = new Set(), kWait = null, waitT = 0, late = 0;
  const take = () => {
    cur = new Set();
    for (const [k, els] of rowsNow()) {
      seenK.add(k); cur.add(k);
      if (got.has(k)) continue;
      const ctl = ctlOf(els);
      if (clickK != null) {
        if (k !== clickK) continue;
        if (!ctl) { if (kWait == null) kWait = Date.now(); return null; } // 0.1.55: אולי עוד לא צוירה – settle
        if (X.denied(ctl)) return { miss: true };
        if (clickNm) { const n1 = nameOf(els); if (n1 && n1 !== clickNm) return { miss: true }; }
        ctl.click();
        return { clicked: true };
      }
      if (!ctl) {
        const d = X.empRowDiag(els), avg = dg.rc ? dg.cc / dg.rc : 0, half = !d.k.length || d.c < (avg ? avg * 0.75 : 4);
        nd.set(k, d);
        if (nh.has(k)) { if (!half && waitT < PG_MS) { nh.delete(k); pend.set(k, { t: Date.now(), half }); } } // צוירה בינתיים במלואה – הכרעה מחדש
        else if (!none.has(k)) { const p = pend.get(k); if (p) p.half = half; else pend.set(k, { t: Date.now(), half }); }
        continue;
      }
      if (pend.has(k) || none.has(k) || nh.has(k)) { late++; pend.delete(k); none.delete(k); nh.delete(k); nd.delete(k); }
      if (!dk.has(k)) { dk.add(k); const d = X.empRowDiag(els); dg.cc += d.c; dg.rc++; }
      if (got.size < max) got.set(k, { k, id: idOf(els, ctl), nm: nameOf(els) });
    }
    return null;
  };
  // 0.1.55: המתנה לשורות שמוצגות עכשיו בלי "שעות לעובד" (בלחיצה – לשורה clickK בלבד): כל ~0.5 שנייה אירוע גלילה (בלי להזיז) וקריאה מחדש
  const settle = async () => {
    for (;;) {
      const now = Date.now(), over = waitT >= PG_MS;
      let need = false;
      if (clickK != null) { if (kWait == null) return null; if (over || now - kWait >= HALF_MS) return { miss: true }; need = true; }
      else for (const k of cur) { const p = pend.get(k); if (!p) continue; if (!p.half && now - p.t >= ROW_MS) { pend.delete(k); none.add(k); } else if (over || (p.half && now - p.t >= HALF_MS)) { pend.delete(k); nh.add(k); } else need = true; }
      if (!need) return null;
      const t = Date.now(), nv = vp || sp;
      await sleep(400);
      if (nv) nv.dispatchEvent(new Event('scroll'));
      await sleep(100);
      waitT += Date.now() - t;
      const r = take();
      if (r) return r;
    }
  };
  if (sp && sp !== vp) { sp.scrollTop = 0; sp.dispatchEvent(new Event('scroll', { bubbles: true })); await sleep(450); }
  if (vp) await scrollTo(0);
  let r = take() || await settle();
  for (let it = 0; !r && vp && it < 300 && got.size < max; it++) {
    const y0 = vp.scrollTop;
    if (y0 + vp.clientHeight >= vp.scrollHeight - 2) break;
    await scrollTo(y0 + Math.max(30, Math.floor(vp.clientHeight * 0.7)));
    r = take() || await settle();
    if (vp.scrollTop === y0) break;
  }
  if (!r && vp) r = take() || await settle();
  // 0.1.45 (כספית האמיתית 15.12: נקרא עובד אחד בלבד, הרשימה מחולקת לעמודים): שורות שלא צוירו – כמו במבצעים (0.1.40), גלילה של האב שגולל באמת
  // אל אחרי השורה האחרונה שצוירה (selectors.js pvScrollLast), עד 20 פעמים: עד שנקראו כל השורות של העמוד לפי שורת הסיכום (first..last),
  // עד שאין התקדמות בגלילה, או 3 גלילות בלי שורה חדשה. בלי לחיצה. 0.1.55: שורות זמניות (pend) לא נספרות מול exp
  const S0 = grid ? X.agSum(document) : {}, exp = S0.first != null && S0.last != null ? S0.last - S0.first + 1 : null;
  for (let i = 0, idle = 0; !r && grid && i < 20 && idle < 3 && got.size < max; i++) {
    if (clickK == null && exp != null && got.size + none.size >= exp) break;
    const n0 = seenK.size;
    if (X.pvScrollLast(document) == null) break;
    await sleep(500);
    r = take() || await settle();
    idle = seenK.size > n0 ? 0 : idle + 1;
  }
  if (r) return r;
  if (clickK != null) return { miss: true };
  // 0.1.55: שורה שנשארה זמנית (יצאה מהתצוגה לפני ההחלטה) – לא מוכרעת (nh, סבב בדיקה 1); האבחון של השורות בלי הפקד – לפי הקריאה האחרונה שלהן
  for (const k of pend.keys()) nh.add(k);
  for (const k of none) { const d = nd.get(k); if (!d) continue; dg.cn += d.c; dg.rn++; for (const x of d.k) if (dg.k[x] || Object.keys(dg.k).length < 10) dg.k[x] = (dg.k[x] || 0) + 1; }
  const g = grid && (grid.matches('[role=grid],[role=treegrid]') ? grid : grid.querySelector('[role=grid],[role=treegrid]'));
  const pg = grid && Array.from(document.querySelectorAll('.ag-paging-panel')).some(vis);
  const S = grid ? X.agSum(document) : {};
  // 0.1.51: vr – [aria-rowcount, שורות שנסרקו (row-index שונים), הערכה לפי גובה המכל / גובה שורה]
  const cc = grid && grid.querySelector('.ag-center-cols-container'), r1 = grid && grid.querySelector('.ag-row[row-index]'), hc = cc ? parseFloat(cc.style.height) : NaN;
  const vr = grid ? [g ? +g.getAttribute('aria-rowcount') || 0 : null, seenK.size, r1 && r1.offsetHeight && hc > 0 ? Math.round(hc / r1.offsetHeight) : null] : null;
  return { rows: [...got.values()].sort((a, b) => a.k - b.k), grid: !!grid, cnt: g ? +g.getAttribute('aria-rowcount') || 0 : 0, noCtl: none.size, paged: !!pg, sum: { first: S.first, last: S.last, total: S.total, page: S.page, pages: S.pages }, vr, dg, late, nh: nh.size, kNc: [...none], kNh: [...nh] }; // 0.1.57: kNc / kNh – row-index בלבד, למיזוג אחרי ציור מחדש (לא נשלחים)
};
// 0.1.45: בתוך הדף – סימן העמוד הנוכחי ברשימת העובדים (לבדיקה שהעמוד התחלף אחרי "הבא"). השורה הראשונה (t0) נשארת בזיכרון בלבד, לא נשלחת
const empPgIn = (guard) => {
  const X = self.CxSel;
  if (!X.onPath(window, guard)) return { wrong: true };
  const s = X.agSum(document), R = Array.from(document.querySelectorAll('.ag-row[row-index]')).filter((e) => e.getClientRects().length > 0 && !(e.closest && e.closest('.ag-floating-top,.ag-floating-bottom,.ag-header')));
  const k0 = R.length ? Math.min(...R.map((e) => +e.getAttribute('row-index') || 0)) : -1, r0 = R.find((e) => (+e.getAttribute('row-index') || 0) === k0);
  return { first: s.first, page: s.page, k0, t0: r0 ? X.norm(r0.textContent).slice(0, 80) : '' };
};
// בתוך הדף: בחירת חודש בדף השעות ("בחר חודש": שדה טקסט MM/YYYY, type=month או select). לוח שנה / פורמט לא מוכר → לא נוגעים ({ ok:false, why })
const monthIn = async (ym, guard) => {
  const X = self.CxSel;
  if (!X.onPath(window, guard)) return { wrong: true };
  const vis = (e) => e.getClientRects().length > 0;
  const [y, m] = ym.split('-');
  let el = null;
  for (const l of Array.from(document.querySelectorAll('label,span,div,strong,b')).filter((e) => vis(e) && /^(בחר |בחירת )?חודש:?$/.test(X.norm(e.textContent)))) {
    el = l.control || (l.htmlFor && document.getElementById(l.htmlFor)) || (l.nextElementSibling && l.nextElementSibling.matches('input,select') ? l.nextElementSibling : null) || (l.parentElement && l.parentElement.querySelector('input:not([type=checkbox]):not([type=password]),select'));
    if (el) break;
  }
  if (!el) { const L = Array.from(document.querySelectorAll('input')).filter((e) => vis(e) && /^(\d{1,2}\/\d{4}|\d{4}-\d{2})$/.test(String(e.value).trim())); if (L.length === 1) el = L[0]; }
  if (!el) return { ok: false, why: 'no-ctl' };
  if (String(el.type).toLowerCase() === 'password') return { ok: false, why: 'bad' };
  if (el.readOnly || (el.closest && el.closest('.vdp-datepicker,.mx-datepicker,.v-calendar'))) return { ok: false, why: 'cal' };
  let v;
  if (String(el.tagName).toLowerCase() === 'select') {
    const o = Array.from(el.options || []).find((x) => { const t = X.norm(x.textContent) + ' ' + x.value, my = X.monthYear(t); return new RegExp('(^|\\D)0?' + +m + '\\/' + y + '(\\D|$)').test(t) || (my && my.y === +y && my.m === +m - 1) || x.value === ym; });
    if (!o) return { ok: false, why: 'no-opt' };
    v = o.value;
  } else if (String(el.type).toLowerCase() === 'month' || /^\d{4}-\d{2}$/.test(String(el.value).trim())) v = ym;
  else if (/^\d{2}\/\d{4}$/.test(String(el.value).trim())) v = m + '/' + y;
  else if (/^\d\/\d{4}$/.test(String(el.value).trim())) v = +m + '/' + y;
  else return { ok: false, why: 'fmt' };
  X.setValue(el, v, window);
  try { el.dispatchEvent(new Event('blur', { bubbles: true })); } catch (e) { /* */ }
  await new Promise((r) => setTimeout(r, 2000));
  return String(el.value) === v ? { ok: true } : { ok: false, why: 'stuck' };
};
// כתובת דף השעות אחרי לחיצה על "שעות לעובד" (רק בתוך /bo) → המזהה, או '' אחרי ms
async function hrsWaitId(tab, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const t = await chrome.tabs.get(tab).catch(() => null);
    if (!t) throw P.err('selector-miss', 'הלשונית של כספית נסגרה');
    const u = String(t.pendingUrl || t.url || '');
    if (!BO_RE.test(u)) throw wrongPage();
    const m = HRS_RE.exec(u);
    if (m && t.status === 'complete') { await sleep(1500); await guardBo(tab); return m[1]; }
    if (Date.now() > end) return '';
    await sleep(400);
  }
}
// "יצוא לאקסל" של דף השעות (זרימה במצב probe: רק אם הכתובת היא דף שעות עובד, ובלי רכיב עם מילה אסורה) → הקובץ
async function hrsGrab(tab) {
  const nonce = U.rid('n') + U.rid('');
  const got = waitFile(nonce, tab, 120e3);
  got.catch(() => {});
  await arm(tab, nonce);
  try {
    const r = await runFlow(tab, 'hrsExport', {}, null, true);
    if (!(r.steps || []).some((x) => x.op === 'click' && x.done)) throw P.err('hours-fail', `לא נמצא "יצוא לאקסל" בדף השעות של עובד (${((r.steps || []).find((x) => x.err) || {}).err || 'לא נמצא'})`);
    const f = await got;
    return { name: f.name, bytes: U.fromB64(f.b64) };
  } finally { waiting.delete(nonce); await disarm(tab); }
}
// מבנה קובץ לא מוכר → hours-format: רק כותרות דרך הרשימה הלבנה, מספר שורות / עמודות וסוג תא (בלי שמות ובלי ערכים)
function hrsFmt(R) {
  const sh = S.fileShape(R, 5);
  return { rows: R.length, cols: Math.max(0, ...R.slice(0, 20).map((r) => (Array.isArray(r) ? r.length : 0))), hi: sh.hi, hdr: sh.hdr, kinds: sh.kinds };
}
// סניף אחד: כל העובדים מהרשימה, לכל עובד החודשים (הנוכחי תמיד; הקודם – בחירה ב"בחר חודש", ובסוף חזרה לנוכחי).
// → { emps:[{ id, nm, m:{ 'YYYY-MM': rows } }], seen, skip, out, pm:{ ok, bad, none, why } }
// 0.1.51 (סבב בדיקה 1): sw – תוצאת המעבר לסניף (inBranchBack). מעבר דרך האחסון (m:'ls') → בדיקת השם המוצג אחרי כל טעינה של הרשימה / דף עובד ובסוף;
// שם אחר → hours-branch (הסניף הזה לא נשלח). out.ls = 1 – להשוואת העובדים מול סניף ההתחלה (hoursAll)
async function hoursBr(tab, months, sw, V) {
  const H0 = (await sel()).hours || {}, max = Math.min(+H0.max || 300, 500), cur = months[months.length - 1];
  const chkNm = sw && sw.m === 'ls' ? (await brCfg()) : null, want = chkNm ? String(sw.br || '') : '';
  const chk = async () => {
    if (!chkNm || !want) return;
    const r = await brRead(tab, chkNm, 15e3);
    if (!r || r.cur !== want) throw P.err('hours-branch', `אחרי המעבר דרך האחסון מוצג סניף אחר (${(r && r.cur) || 'לא ידוע'} במקום ${want}) – השעות של ${want} לא נשלחו`, { brd: { want, tries: [], ls: { ok: 1, post: (r && r.cur) || '' } } });
  };
  const list = async () => {
    await bgPaint(tab, V); // 0.1.58: לפני טעינת הרשימה – ההמתנה ל"שעות לעובד" (hrsList) כבר עם הציור ברקע (מעבר המסך הוא שינוי hash, בלי טעינה מחדש)
    const L = await runFlow(tab, 'hrsList', {}, null, true);
    if (!L.ok) throw P.err('hours-list', `רשימת העובדים לא נמצאה בכספית (צעד ${(L.miss || 0) + 1})`);
    await chk();
  };
  await list();
  const scan = async (n) => { await guardBo(tab); await bgPaint(tab, V); const r = await inIso(tab, empIn, [GUARD, n, null]); if (r && r.wrong) throw wrongPage(); return r; };
  const pgSig = async () => { await guardBo(tab); const r = await inIso(tab, empPgIn, [GUARD]).catch(() => null); if (r && r.wrong) throw wrongPage(); return r; };
  const same = (a, b) => (a.first != null || b.first != null ? a.first === b.first : a.page != null || b.page != null ? a.page === b.page : a.k0 === b.k0 && a.t0 === b.t0);
  const fwd = (q, b) => (q.first != null && b.first != null ? q.first > b.first : q.page != null && b.page != null ? q.page > b.page : true);
  // 0.1.45: "הבא" של מחלק העמודים – אותה לחיצה מוגבלת כמו במבצעים (selectors.js pvNext: רק ref=btNext ב-RTL, לא מושבת, לא קישור / טופס),
  // ובדיקה שהעמוד באמת התקדם (סבב בדיקה 1): first / page גדולים מקודם; בלי שורת סיכום – רק שהשורה הראשונה התחלפה.
  // → '' (עבר) או קוד קצר: disabled (העמוד האחרון) / not-found / back (העמוד התחלף אחורה / לא התקדם) / stuck / …
  // 0.1.57: back – "הקודם" (pvPrevIn), ובדיקה שהעמוד חזר אחורה. nc – לא נלחץ כלום (העמוד לא זז); אחרת (back / stuck / err) – המיקום לא ודאי
  const nextPg = async (back) => {
    const b = await pgSig();
    if (!b) return 'err';
    await guardBo(tab);
    await bgPaint(tab, V); // 0.1.58: ציור ברקע – גם לעמוד שמצויר אחרי הלחיצה
    const k = await inIso(tab, back ? pvPrevIn : pvNextIn, [GUARD]).catch(() => null);
    if (k && k.wrong) throw wrongPage();
    if (!k || !k.done) return k ? (k.found ? String(k.err || 'refused').slice(0, 12) : 'not-found') : 'err';
    let moved = false;
    for (const end = Date.now() + HRS_PG_MS; Date.now() < end;) {
      await sleep(700);
      const q = await pgSig();
      if (q && (q.k0 >= 0 || q.first != null) && !same(q, b)) { if (back ? fwd(b, q) : fwd(q, b)) { await sleep(700); return ''; } moved = true; }
    }
    return moved ? 'back' : 'stuck';
  };
  const NOCLK = new Set(['not-found', 'disabled', 'bad', 'refused']); // קודים שבהם לא הייתה לחיצה – העמוד לא זז
  // 0.1.57 (כספית האמיתית, סנכרון ידני על 0.1.55: עמוד 1 – n:1, nh:18; עמוד 2 נקרא במלואו; ההמתנה לא עזרה): ההשערה (לא מאומת) – ag-grid בלשונית ברקע
  // לא מסיים לצייר את העמוד הראשון, ומעבר עמוד מצייר אותו מחדש. עמוד עם nh > 0, כשיש עמוד נוסף: הלוך-חזור במחלק העמודים בלבד ("הבא" ו"הקודם";
  // בעמוד האחרון – "הקודם" ו"הבא"), בדיקה שחזרנו לאותו עמוד (שורת הסיכום), וקריאה נוספת של העמוד (empIn) – פעם אחת לעמוד. מיזוג (rrMerge): שורה
  // שהוכרעה באחת הקריאות – מוכרעת; עובד באחת – עובד. → { sc } (מוזג / בלי שינוי), ו-at: 'next' – נשארנו בעמוד הבא (החזרה לא נלחצה), או pe – המיקום לא ודאי
  const rrMerge = (a, b) => {
    const got = new Map(a.rows.map((x) => [x.k, x]));
    for (const x of b.rows) if (!got.has(x.k)) got.set(x.k, x);
    const none = new Set([...(a.kNc || []), ...(b.kNc || [])].filter((k) => !got.has(k)));
    const nhS = new Set([...(a.kNh || []), ...(b.kNh || [])].filter((k) => !got.has(k) && !none.has(k)));
    return Object.assign({}, b, { rows: [...got.values()].sort((x, y) => x.k - y.k), noCtl: none.size, nh: nhS.size, late: (a.late || 0) + (b.late || 0), kNc: [...none], kNh: [...nhS], rr: 1, nh0: a.nh });
  };
  // סבב בדיקה 1: סימן העמוד (pgSig) נשמר לפני הלחיצה הראשונה, ואחרי החזרה נדרשת התאמה מלאה – first כשיש, אחרת page, אחרת השורה הראשונה (k0 + t0).
  // אין סימן שאפשר להשוות – בלי ניסיון (העמוד נשאר nh / short כמו קודם)
  const rrPage = async (sc, last, n) => {
    const b0 = await pgSig();
    if (!b0 || (b0.first == null && b0.page == null && !(b0.k0 >= 0 && b0.t0))) return { sc };
    const e1 = await nextPg(last);
    if (e1) return NOCLK.has(e1) ? { sc } : { sc, pe: e1 };
    const e2 = await nextPg(!last);
    if (e2) return NOCLK.has(e2) && !last ? { sc, at: 'next' } : { sc, pe: NOCLK.has(e2) ? 'rr' : e2 };
    const q = await pgSig();
    if (!q || !(b0.first != null ? q.first === b0.first : b0.page != null ? q.page === b0.page : q.k0 === b0.k0 && q.t0 === b0.t0)) return { sc, pe: 'rr' };
    const sc2 = await scan(n);
    if (!sc2 || !Array.isArray(sc2.rows)) return { sc, pe: 'rr' };
    const m = rrMerge(sc, sc2);
    if (m.rows.length > n) m.rows = m.rows.slice(0, n);
    return { sc: m };
  };
  // 0.1.45 (כספית האמיתית 15.12: נקרא עובד אחד, paged): כל העמודים של הרשימה – בכל עמוד גלילה לשורות שלא צוירו (empIn), ואז "הבא"
  let sc = await scan(max);
  if (!sc || !Array.isArray(sc.rows)) throw P.err('hours-list', 'לא נמצאו עובדים עם "שעות לעובד" ברשימה');
  const rows = [], pgAt = [], ks = new Set();
  let pgN = 0, pgErr = '', noCtl = 0, nh = 0, tot = null;
  // 0.1.51 (כספית האמיתית 15.12: tot 39, נקראו 15 + noCtl 18 – 6 שורות לא נראו): אבחון לכל עמוד ושל השורות בלי "שעות לעובד" – מספרים ומילים מהרשימה הלבנה בלבד
  const pgs = [], dgA = { k: {}, cc: 0, rc: 0, cn: 0, rn: 0 };
  const addPg = (q) => {
    const s1 = q.sum || {}, it = { n: q.rows.length, nc: q.noCtl || 0 };
    for (const k of ['first', 'last', 'total', 'page', 'pages']) if (s1[k] != null) it[k] = s1[k];
    if (Array.isArray(q.vr)) it.vr = q.vr;
    if (q.nh) it.nh = q.nh; // 0.1.55 סבב בדיקה 1: שורות שלא הוכרעו (חצי מצוירות / נגמר הזמן) – הרשימה short
    if (q.late) it.late = q.late; // 0.1.55: שורות שנקראו קודם בלי "שעות לעובד" והפקד הופיע אחרי המתנה
    if (q.rr) it.rr = 1; // 0.1.57: העמוד צויר מחדש (הלוך-חזור במחלק העמודים) ונקרא שוב
    if (q.rr && q.nh0 > 0) it.nh0 = q.nh0; // 0.1.57: שורות לא מוכרעות לפני הקריאה החוזרת
    pgs.push(it);
    const d = q.dg;
    if (d) { for (const k of ['cc', 'rc', 'cn', 'rn']) dgA[k] += +d[k] || 0; for (const [k, v] of Object.entries(d.k || {})) if (dgA.k[k] || Object.keys(dgA.k).length < 10) dgA.k[k] = (dgA.k[k] || 0) + v; }
  };
  let lost = false;
  for (;;) {
    let s0 = sc.sum || {}, onNext = false, rpe = '';
    // 0.1.57: עמוד עם שורות לא מוכרעות (nh), כשיש עמוד נוסף – ציור מחדש וקריאה חוזרת (rrPage), פעם אחת לעמוד. רשימה של עמוד אחד – בלי
    const isLast = (s0.total != null && s0.last != null && s0.last >= s0.total) || (s0.page != null && s0.pages != null && s0.page >= s0.pages);
    if (sc.nh > 0 && sc.paged && rows.length < max && !(isLast && pgN === 0)) {
      const R = await rrPage(sc, isLast, max - rows.length);
      sc = R.sc; s0 = sc.sum || {}; onNext = R.at === 'next'; rpe = R.pe || '';
    }
    pgAt.push(s0.first != null ? s0.first : null);
    // סבב בדיקה 1: שורה (row-index) שכבר נאספה בעמוד קודם – לא מוסיפים, והרשימה מסומנת חלקית (dup → short, בלי empty)
    let dup = false;
    for (const x of sc.rows) { if (ks.has(x.k)) { dup = true; continue; } ks.add(x.k); rows.push(Object.assign(x, { pg: pgN })); }
    pgN++; noCtl += sc.noCtl || 0; nh += sc.nh || 0; addPg(sc);
    if (s0.total != null) tot = Math.max(tot || 0, s0.total);
    if (dup) { pgErr = 'dup'; break; }
    if (rpe) { pgErr = rpe; lost = true; break; } // 0.1.57: המיקום אחרי הלוך-חזור לא ודאי – הרשימה חלקית (short), והלחיצות מתחילות מטעינה של הרשימה
    if (!sc.paged || rows.length >= max) break;
    if ((s0.total != null && s0.last != null && s0.last >= s0.total) || (s0.page != null && s0.pages != null && s0.page >= s0.pages)) break;
    if (pgN >= HRS_PAGES) { pgErr = 'max'; break; }
    const e = onNext ? '' : await nextPg(); // 0.1.57: כבר בעמוד הבא (החזרה בהלוך-חזור לא נלחצה) – קוראים אותו בלי לחיצה נוספת
    if (e) { if (e !== 'disabled') pgErr = e; break; }
    sc = await scan(max - rows.length);
    if (!sc || !Array.isArray(sc.rows)) { pgErr = 'scan'; break; }
  }
  if (!rows.length) throw P.err('hours-list', 'לא נמצאו עובדים עם "שעות לעובד" ברשימה');
  // מגן (0.1.45): נקראו פחות שורות מהמספר הכולל בשורת הסיכום (עובדים + שורות בלי "שעות לעובד" – סבב בדיקה 1: שורה בלי הפקד נקראה, היא לא חסרה),
  // או שמעבר העמודים נכשל → הרשימה חלקית: בלי empty לסניף הזה (hoursSend – hours-empty-list)
  const short = !!pgErr || nh > 0 || (tot != null && rows.length + noCtl < tot); // 0.1.55 סבב בדיקה 1: שורה שלא הוכרעה – הרשימה חלקית
  const out = Object.assign({ emps: [], seen: rows.length, skip: 0, wrong: 0, out: 0, pm: { ok: 0, bad: 0, none: 0, why: '' }, grid: !!sc.grid, cnt: sc.cnt || 0, noCtl, nh, paged: !!sc.paged, tot, pages: pgN, pgs, dg: dgA },
    pgErr ? { pgErr } : {}, short ? { short: 1 } : {});
  const ids = new Set();
  let inList = !lost, prev = null, curPg = pgN - 1; // 0.1.57: lost – המיקום ברשימה לא ודאי, הלחיצה הראשונה מתחילה מטעינה של הרשימה
  // 0.1.25: הקובץ באמת של העובד? השם בכותרת הקובץ מול השם ברשימה; בלי שם – קובץ זהה לקובץ של העובד הקודם (עם שורות) = לא שלו
  const whose = (g, nm) => { const s0 = HR.sameName(g.p.nm, nm); if (s0 !== null) return s0; return !(prev && g.p.rows.length && sameBytes(g.f.bytes, prev)); };
  // 0.1.35: קובץ CSV שלא פוענח – ניסיון נוסף עם מפריד אחר (טאב / נקודה-פסיק / פסיק; עד 0.1.34 המפריד נקבע רק לפי השורה הראשונה, שבקובץ עם כותרת
  // של שורה אחת אין בה מפריד). מתקבל רק אם HR.parse מצא שורת כותרות (תאריך / כניסה / יציאה). לא פוענח – hours-format עם תיאור מסונן של הקובץ (fmt.d)
  const grabP = async (ym) => {
    const f = await hrsGrab(tab);
    let R = rowsOf(f), p = HR.parse(R, ym);
    const fk = U.fileKind(f.bytes, f.name);
    if (!p.ok && fk.kind === 'csv') {
      for (const sp of ['\t', ';', ',', '|']) {
        let R2; try { R2 = U.parseCsv(C.decode(f.bytes), sp); } catch (e) { continue; }
        const p2 = HR.parse(R2, ym);
        if (p2.ok) { R = R2; p = p2; out.sep = sp === '\t' ? 'tab' : sp; break; }
      }
    }
    if (!p.ok) throw P.err('hours-format', `קובץ השעות מכספית במבנה לא מוכר (${R.length} שורות) – השעות לא נשלחו`, { fmt: Object.assign(hrsFmt(R), { why: p.why, at: out.emps.length + out.skip, d: S.fileDiag(R, fk) }, R.dim ? { dim: R.dim } : {}) });
    return { f, R, p };
  };
  for (const row of rows) {
    let id = row.id;
    if (id && ids.has(id)) continue;
    if (id) { inList = false; if (!(await hrsOpen(tab, id))) { out.skip++; continue; } } // יש מזהה מהקישור – ישר לדף השעות, בלי הרשימה ובלי עמודים
    else {
      // 0.1.45: העובד בעמוד אחר – חזרה לרשימה (עמוד 1) ו"הבא" עד העמוד שלו, ובדיקה שזה אותו עמוד (שורת הסיכום – גם בעמוד 1); לא הגיע → מדלגים (skip)
      if (!inList || curPg > row.pg) { await list(); curPg = 0; }
      let pe = '';
      while (!pe && curPg < row.pg) { pe = await nextPg(); if (!pe) curPg++; }
      if (!pe && pgAt[row.pg] != null) { const q = await pgSig(); if (!q || q.first !== pgAt[row.pg]) pe = 'page'; }
      if (pe) { out.skip++; inList = false; continue; }
      await guardBo(tab);
      await bgPaint(tab, V);
      const c = await inIso(tab, empIn, [GUARD, max, row.k, row.nm || '']);
      if (c && c.wrong) throw wrongPage();
      if (!c || !c.clicked) { out.skip++; inList = true; continue; }
      id = await hrsWaitId(tab, 20e3);
      if (!id) { out.skip++; inList = false; continue; }
    }
    inList = false;
    if (ids.has(id)) continue; // אותו עובד פעמיים ברשימה
    ids.add(id);
    const pg = await runFlow(tab, 'hrsPage', {}, null, true);
    if (!pg.ok) throw P.err('hours-fail', `דף השעות של עובד לא נטען (צעד ${(pg.miss || 0) + 1})`);
    await chk();
    const e = { id: String(id), nm: String(row.nm || '').slice(0, 60), m: {}, z: {}, nc: {} };
    let moved = false, bad = false;
    for (const ym of [cur].concat(months.filter((x) => x !== cur))) {
      if (ym !== cur) {
        if (out.pm.none) continue; // אין דרך לבחור חודש – לא מנסים שוב בכל עובד
        await guardBo(tab);
        const r = await inIso(tab, monthIn, [ym, GUARD]);
        if (r && r.wrong) throw wrongPage();
        if (!r || !r.ok) { out.pm.none++; out.pm.why = (r && r.why) || 'fail'; continue; }
        moved = true;
      }
      let g = await grabP(ym), ok = whose(g, e.nm);
      if (!ok && ym === cur) { // ניסיון נוסף: טעינה מלאה של הדף ויצוא מחדש
        if (await hrsOpen(tab, id)) { const pg2 = await runFlow(tab, 'hrsPage', {}, null, true); if (pg2.ok) { g = await grabP(ym); ok = whose(g, e.nm); } }
      }
      if (!ok) { bad = true; out.wrong++; break; } // לא שולחים שעות שאולי של עובד אחר
      if (ym === cur) prev = g.f.bytes;
      const p = g.p;
      if (!e.nm && p.nm) e.nm = p.nm.slice(0, 60);
      out.out += p.out;
      if (ym !== cur) { if (p.rows.length) out.pm.ok++; else if (p.out) out.pm.bad++; } // החודש לא התחלף (הקובץ מחודש אחר)
      if (p.rows.length) e.m[ym] = p.rows;
      // 0.1.15: היצוא הצליח ופוענח, ואין בו אף שורה – לא מחודש אחר (out) ולא שורה שלא פוענחה (bad) – כל השעות של העובד בחודש נמחקו בכספית → מועמד ל-empty.
      // רק החודש הנוכחי (ברירת המחדל של הדף); בחודש הקודם אי אפשר לוודא שהבחירה נקלטה כשהקובץ ריק. יצוא שנכשל / מבנה לא מוכר – נזרק למעלה, ולא מגיע לכאן
      else if (ym === cur && !p.out && !p.bad && !p.noCols) e.z[ym] = 1;
      if (p.noCols) { e.nc[ym] = 1; out.ncol = (out.ncol || 0) + 1; } // 0.1.44: קובץ מקוצר של חודש בלי נוכחות – אין שורות ולא empty (רק נספר)
    }
    // חזרה לחודש הנוכחי (אם כספית זוכרת את הבחירה). לא אושרה (הערך בפקד "בחר חודש" לא התחלף) – היצוא הבא עלול להיות מהחודש הקודם,
    // ולכן אין empty לאף עובד בסניף הזה בריצה הזו (zOff)
    if (moved) {
      const r = await inIso(tab, monthIn, [cur, GUARD]).catch(() => null);
      if (r && r.wrong) throw wrongPage();
      if (!(r && r.ok)) out.zOff = 'month';
    }
    if (!bad) out.emps.push(e);
  }
  await chk();
  if (chkNm) out.ls = 1;
  return out;
}
const sameBytes = (a, b) => { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
// 0.1.25 (29.11.2026, תקלה: כל קובצי השעות יצאו של העובד הראשון – אהרון ברגר): מעבר לעובד הבא בשינוי הכתובת בלבד השאיר את כספית
// (אפליקציית עמוד אחד) על העובד הקודם. עכשיו – הכתובת ואז טעינה מלאה של הלשונית, ובדיקה שהכתובת היא של העובד המבוקש
async function hrsOpen(tab, id) {
  await navTo(tab, '#/employee-time-tracks/' + id, false, 800);
  await chrome.tabs.reload(tab);
  const end = Date.now() + 30e3;
  await sleep(300);
  for (;;) { const t = await chrome.tabs.get(tab).catch(() => null); if (!t || t.status === 'complete' || Date.now() > end) break; await sleep(300); }
  await sleep(2500);
  await guardBo(tab);
  const t = await chrome.tabs.get(tab).catch(() => null), m = HRS_RE.exec(String((t && t.url) || ''));
  return !!(m && m[1] === String(id));
}
// כל הסניפים: הבית, ואחר כך כל סניף נוסף (inBranch – חזרה לבית תמיד). כישלון בסניף נוסף – הבית נשלח בכל זאת, השגיאה ב-br.
// wrong-page / needs-login / branch-restore – תמיד נזרקות. → { list:[{ br, r }], br: null | { code, msg, fmt? } }
// 0.1.23: כמו המכירות – קודם הסניף שמוצג (start), אחר כך האחרים, וחזרה ל-start (כישלון בחזרה → back, לא עוצר).
// הסניף המוצג לא זוהה → לא שולחים שעות בכלל (אחרת השעות היו נרשמות לסניף הלא נכון): br hours-branch.
// 0.1.58: ציור ברקע (bgPaint) לכל קריאת השעות; המקור של rAF מוחזר בסוף, גם בשגיאה. A.vis / e.vis – האבחון (info.hrs.vis)
async function hoursAll(tab, months) {
  const V = await bgPaintNew();
  try {
    const A = await hoursAll0(tab, months, V);
    if (!V.off) A.vis = V.vis;
    return A;
  } catch (e) {
    if (e && typeof e === 'object' && !V.off) e.vis = V.vis;
    throw e;
  } finally {
    if (!V.off) bgPaintN(V, await inMain(tab, bgPaintOffIn, []).catch(() => null));
  }
}
async function hoursAll0(tab, months, V) {
  const B = await brCfg();
  if (!B) return { list: [{ br: 'main', r: await hoursBr(tab, months, null, V) }], br: null, back: null };
  brUndoN = 0;
  const start = await brNow(tab);
  if (!start) return { list: [], br: { code: 'hours-branch', msg: 'לא זיהינו איזה סניף מוצג בכספית – השעות לא נשלחו' }, back: null, undo: brUndoN };
  const out = { list: [{ br: start, r: await hoursBr(tab, months, null, V) }], br: null, back: null };
  for (const name of B.names.filter((n) => n !== start)) {
    const x = await inBranchBack(tab, name, start, (sw) => hoursBr(tab, months, sw && sw.m === 'ls' ? Object.assign({ br: name }, sw) : null, V));
    if (x.back) out.back = x.back;
    if (x.err) {
      const e = x.err, code = e && typeof e.code === 'string' ? e.code : 'tab';
      if (['wrong-page', 'needs-login'].includes(code)) throw e;
      // 0.1.45: כמו במכירות – גם אבחון בחירת הסניף (brd, vals), כדי שיגיע ב-info.brd (brdTop) ולא רק "לא נקלטה"
      if (!out.br) out.br = Object.assign({ code: code === 'hours-format' ? code : 'hours-branch', msg: (name + ': ' + String((e && e.message) || P.msgOf(code))).slice(0, 260) }, e.fmt ? { fmt: e.fmt } : {}, e.vals ? { vals: e.vals } : {}, e.brd ? { brd: e.brd } : {});
    } else if (x.res.ls && sameEmps(out.list[0].r.emps, x.res.emps)) {
      // 0.1.51 (סבב בדיקה 1): אחרי מעבר דרך האחסון – אותם עובדים בדיוק כמו בסניף ההתחלה → כנראה הסניף לא הוחלף באמת (רק השם). לא שולחים
      if (!out.br) out.br = { code: 'hours-branch', msg: `${name}: אחרי המעבר דרך האחסון רשימת העובדים זהה לזו של ${start} – השעות של ${name} לא נשלחו`.slice(0, 260), brd: { want: name, tries: [], ls: { ok: 1, same: 1 } } };
    } else out.list.push({ br: name, r: x.res });
    if (x.back) break;
  }
  out.undo = brUndoN; // 0.1.51: החזרות 'ls' בריצה (info.hrs.lsUndo)
  out.ids = await brIdsRep(B); // 0.1.51: המיפוי שנלמד (מספרים בלבד) – info.hrs.brIds
  return out;
}
const sameEmps = (a, b) => { const A = new Set((a || []).map((e) => String(e.id))), Bs = new Set((b || []).map((e) => String(e.id))); return A.size > 0 && A.size === Bs.size && [...A].every((i) => Bs.has(i)); };
const brIdsRep = async (B) => { const m = (await get('brIds')) || {}; return Object.fromEntries(B.names.filter((n) => Number.isInteger(m[n])).map((n) => [n, m[n]])); };
// העלאה: לכל סניף ולכל חודש – העלאה אחת עם העובדים שיש להם לפחות שורת נוכחות אחת בחודש (השרת מחליף לכל סניף+חודש+עובד)
// 0.1.15: עם caps.hours2 – גם empty: עובדים שהיצוא שלהם הצליח בלי אף שורה בחודש, ושנשלחו בעבר עם שורות לאותו סניף+חודש (hrsSeen – רק להם יש מה למחוק).
// השרת מוחק רק את המסמכים שלהם באותו סניף+חודש. מעצור (HR.emptyPick): כל העובדים בסניף ריקים / יותר מ-2 → בלי empty, x.zw = 'hours-empty-many'.
// החזרה לחודש הנוכחי לא אושרה (zOff) → בלי empty לסניף, x.zw = 'hours-empty-month'
// 0.1.45: רשימת העובדים נקראה חלקית (short – פחות מהמספר הכולל בשורת הסיכום, או מעבר עמודים שנכשל) → בלי empty לסניף, x.zw = 'hours-empty-list'
async function hoursSend(list, months, run, log) {
  let n = 0;
  const cl = await api(), h2 = !!((await get('caps')) || {}).hours2, seen = (await get('hrsSeen')) || {};
  for (const x of list) {
    for (const ym of months) {
      const emps = x.r.emps.filter((e) => e.m[ym] && e.m[ym].length).map((e) => ({ id: e.id, nm: e.nm, rows: e.m[ym] }));
      const key = x.br + '|' + ym;
      let empty = [];
      if (h2) {
        const pk = HR.emptyPick(x.r.emps, ym, seen[key], 2);
        if (x.r.short) { if (pk.ids.length || pk.warn) x.zw = 'hours-empty-list'; } // 0.1.45: רשימת העובדים נקראה חלקית – לא מוחקים לפיה (אזהרה רק כשהיו מועמדים)
        else if (pk.ids.length && x.r.zOff) x.zw = 'hours-empty-month';
        else if (pk.warn) x.zw = pk.warn;
        else empty = pk.ids;
      }
      if (!emps.length && !empty.length) continue;
      await cl.call('upload', Object.assign({ run, kind: 'hours', br: x.br, m: ym, emps }, empty.length ? { empty } : {}, log ? { log } : {}));
      const del = new Set(empty);
      seen[key] = [...new Set((seen[key] || []).filter((id) => !del.has(id)).concat(emps.map((e) => e.id)))].slice(-500);
      n++;
    }
  }
  const keep = Object.keys(seen).sort((a, b) => (a.slice(a.lastIndexOf('|') + 1) < b.slice(b.lastIndexOf('|') + 1) ? 1 : -1)).slice(0, 12); // סניפים × החודשים האחרונים
  await set({ hrsSeen: Object.fromEntries(keep.map((k) => [k, seen[k]])) });
  return n;
}
// מספרים בלבד (בלי שמות ושעות) – לחלון התוסף ולדיווח הריצה
// 0.1.45: lst – לכל סניף (באותו סדר כמו brs) אבחון הרשימה: tot (המספר הכולל בשורת הסיכום, null אם אין), pages (עמודים שנקראו), noCtl (שורות בלי "שעות לעובד"),
// grid (1 = ag-grid), cnt (aria-rowcount); ורק כשיש – pe (קוד קצר של כישלון מעבר העמודים) ו-short (נקראו פחות מהמספר הכולל)
// 0.1.51: וגם pg – לכל עמוד { n (שורות עם "שעות לעובד"), nc (בלי), first, last, total, page, pages, vr:[aria-rowcount, נסרקו, לפי גובה] };
// ncK – סוגי הפקדים בשורות בלי "שעות לעובד" (ספירה; selectors.js empRowDiag); ce – [ממוצע תאים לא ריקים בשורות עם הפקד, בשורות בלי]. כל lst – עד 1500 תווים (hrsLstCap)
const hrsLst = HR.lst, hrsLstCap = HR.lstCap; // 0.1.51: ב-lib/hours.js (בדיקות יחידה)
function hoursInfo(A, months) {
  const pm = A.list.reduce((a, x) => ({ ok: a.ok + x.r.pm.ok, bad: a.bad + x.r.pm.bad, none: a.none + x.r.pm.none, why: a.why || x.r.pm.why }), { ok: 0, bad: 0, none: 0, why: '' });
  return Object.assign({ m: months, brs: A.list.map((x) => [x.br, x.r.seen, x.r.emps.filter((e) => Object.keys(e.m).length).length, x.r.emps.reduce((s0, e) => s0 + Object.values(e.m).reduce((a, r) => a + r.length, 0), 0)]) },
    months.length > 1 ? { pm } : {}, A.list.some((x) => x.zw) ? { warn: A.list.find((x) => x.zw).zw } : {}, A.list.some((x) => x.r.skip) ? { skip: A.list.reduce((a, x) => a + x.r.skip, 0) } : {}, A.list.some((x) => x.r.wrong) ? { wrong: A.list.reduce((a, x) => a + (x.r.wrong || 0), 0) } : {}, A.list.some((x) => x.r.paged) ? { paged: true } : {}, A.list.some((x) => x.r.ncol) ? { ncol: A.list.reduce((a, x) => a + (x.r.ncol || 0), 0) } : {}, A.list.length ? { lst: hrsLstCap(A.list.map((x) => hrsLst(x.r))) } : {}, A.ids && Object.keys(A.ids).length ? { brIds: A.ids } : {}, A.undo ? { lsUndo: A.undo } : {}, A.vis ? { vis: A.vis } : {}); // 0.1.58: vis – אבחון הציור ברקע
}

// ---------- יתרות הקפה (0.1.21) ----------
// בריצה הלילית בלבד (לא בשעתית): "יצוא לאקסל" של #/hakafa-customers (capture: נקודת קצה אם הוגדרה, אחרת המסך – הזרימה hkSnap),
// פענוח (lib/hk.js) ושליחה לשרת: op 'hkSnap' { run, day, rows:[{ xc, tz, name, ph, addr, bal }] } – רק השדות האלה.
// 0.1.26: הרשימה שונה בין הסניפים → מכל הסניפים (בית + נוספים), איחוד לפי מספר לקוח. דגל: selectors.json hkSync:true.
// כישלון לא מפיל את הריצה: נרשם ב-flags.hk ({ code, msg }) ונשלח בדיווח (info.flags.hk, info.hk) – הריצה עצמה "הצליחה".
// נזרקות (כמו בשעות): wrong-page / needs-login / branch-restore / auth; תקלה זמנית (רשת, שרת, זמן) – ניסיון חוזר רגיל, ובניסיון האחרון – flags.hk.
const HK = self.CxHk;
const HK_STOP = ['wrong-page', 'needs-login', 'branch-restore', 'auth'];
async function hkStep(run) {
  if ((await sel()).hkSync !== true) return { skip: 'off' };
  const tab = await ownTab(false);
  let stage = 'get';
  try {
    // 0.1.23: בסניף שמוצג (הרשימה זהה בשני הסניפים), בלי החלפה
    // 0.1.26: הרשימה שונה בין הסניפים (לקוחות נחל לכיש לא הופיעו) → סניף הבית + כל סניף נוסף, איחוד לפי מספר לקוח
    const one = async () => {
      stage = 'get';
      const f = await capture(tab, 'hkSnap', {}, 120e3);
      stage = 'parse';
      let R;
      try { R = U.readRows(f.bytes, f.name, self.XLSX, C); } catch (e) { throw P.err('hk-format', 'לא הצלחנו לקרוא את קובץ לקוחות ההקפה מכספית'); }
      const X = HK.parse(R);
      if (!X.ok) { const sh = S.fileShape(R, 0); throw P.err('hk-format', undefined, { fmt: { rows: R.length, hi: sh.hi, hdr: sh.hdr, why: X.why, d: S.fileDiag(R, U.fileKind(f.bytes, f.name)) } }); }
      return Object.assign(X, { via: f.via });
    };
    // 0.1.27: מתחילים בסניף שמוצג (לא בהכרח הבית), עוברים לכל סניף אחר וחוזרים לסניף שהיה מוצג – כל סניף פעם אחת
    const bc = await brCfg();
    let cur = '';
    if (bc) { cur = await brNow(tab); if (!cur) { await brHome(tab); cur = bc.home; } }
    const parts = [await one()];
    if (bc) for (const nm of bc.names.filter((n) => n !== cur)) {
      stage = 'branch'; // 0.1.35: עד כאן stage נשאר 'parse' מהסניף הקודם, וכישלון החלפת הסניף דווח בטעות כ-hk-format
      const r = await inBranchBack(tab, nm, cur, one);
      if (r.back) throw P.err('branch-restore', r.back.msg); // 0.1.35: קודם החזרה – גם אם ההחלפה נכשלה, לא ממשיכים כשהחזרה לסניף נכשלה
      if (r.err) throw r.err;
      parts.push(r.res);
    }
    const byXc = new Map();
    for (const P0 of parts) for (const r of P0.rows) {
      const o = byXc.get(r.xc);
      if (!o) byXc.set(r.xc, Object.assign({}, r));
      else o.bal += r.bal; // אותו לקוח בשני הסניפים – חוב אחד: מחברים את היתרות
    }
    const X = { rows: [...byXc.values()], skip: parts.reduce((a, x) => a + x.skip, 0), bad: parts.reduce((a, x) => a + x.bad, 0), dup: parts.reduce((a, x) => a + x.dup, 0) };
    const f = { via: parts.map((x) => x.via).join('/') };
    if (!X.rows.length) throw P.err('hk-empty');
    if (X.rows.length > HK.MAX_ROWS) throw P.err('hk-limit', `${X.rows.length} לקוחות הקפה – מעל המגבלה (${HK.MAX_ROWS}). לא נשלח.`);
    stage = 'send';
    const day = D.dayStr(Date.now(), (await sched()).tz);
    await (await api()).call('hkSnap', { run: U.rid('hk'), day, rows: X.rows });
    return { n: X.rows.length, skip: X.skip, bad: X.bad, dup: X.dup, day, via: f.via };
  } catch (e) {
    const code = e && typeof e.code === 'string' ? e.code : 'tab';
    if (HK_STOP.includes(code)) throw e;
    if (P.RETRY.has(code) && (run.attempt || 0) < P.BACKOFF.length) throw e;
    const c = /^hk-/.test(code) ? code : /^branch-/.test(code) ? 'hk-branch' : stage === 'send' ? 'hk-server' : stage === 'get' || stage === 'branch' ? 'hk-export' : 'hk-format';
    const msg = /^hk-/.test(code) ? String((e && e.message) || P.msgOf(c)) : P.msgOf(c) + ' (' + code + ': ' + String((e && e.message) || '').slice(0, 160) + ')';
    run.flags.hk = Object.assign({ code: c, msg: msg.slice(0, 260) }, e && e.fmt ? { fmt: e.fmt } : {}, e && e.brd ? { brd: brdCap(e.brd) } : {});
    return { err: c };
  }
}

// ---------- שלבי הריצה ----------
const STEP = {
  async hello(run) {
    // העלאה לכספית (פריטים חדשים / מחירים) כבויה עד שנדע בוודאות איך מסך הייבוא מעלה קובץ – בלי export לשרת (לא מסמנים pd) ובלי ייבוא
    if ((await sel()).importEnabled !== true) run.flags.noImp = true;
    const cl = await api(), body = Object.assign({ mode: run.mode, manual: run.manual }, run.req ? { req: run.req } : {});
    // מצב העדכון האוטומטי (upd.json) – לשרת: התראה למנהל אם הסקריפט נכשל / הפסיק לרוץ / גרסה שהורדה לא נטענה. שרת ישן מתעלם מהשדה
    const ui = await updInfo().catch(() => null);
    if (ui && ui.upd) body.upd = ui.upd;
    let r;
    try { r = await cl.call('hello', body); } catch (e) {
      // ניסיון חוזר אחרי שהבקשה כבר נלקחה (התשובה הקודמת לא הגיעה) – ממשיכים כסנכרון ידני רגיל
      if (e.code !== 'req-gone' || !run.attempt) throw e;
      run.req = null; delete body.req;
      r = await cl.call('hello', body);
    }
    if (r.minVer && cmpVer(VER, r.minVer) < 0) throw P.err('min-ver');
    if (r.enabled === false && !run.manual) throw P.err('disabled');
    if (r.schedule && typeof r.schedule === 'object') {
      const old = await sched();
      const nw = { at: /^\d{2}:\d{2}$/.test(r.schedule.at || '') ? r.schedule.at : old.at, tz: typeof r.schedule.tz === 'string' ? r.schedule.tz.slice(0, 40) : old.tz };
      try { D.dayStr(Date.now(), nw.tz); } catch (e) { nw.tz = old.tz; }
      if (nw.at !== old.at || nw.tz !== old.tz) { await set({ sched: nw }); await setupAlarms(); }
    }
    const s = await sched(), today = D.dayStr(Date.now(), s.tz);
    run.days = D.safeDays(Array.isArray(r.days) ? r.days : D.daysToFetch(r.lastSales, today), today);
    const L = r.limits || {};
    run.limits = { price: Math.min(U.LIMITS.price, +L.price > 0 ? +L.price : U.LIMITS.price), newMax: Math.min(U.LIMITS.newMax, Number.isFinite(+L.newMax) && L.newMax != null ? Math.max(0, +L.newMax) : U.LIMITS.newMax),
      updMax: Math.min(U.LIMITS.updMax, Number.isFinite(+L.updMax) && L.updMax != null ? Math.max(0, +L.updMax) : 1) }; // 0.1.23: עדכוני פריטים (שרת ישן – 1; בלאו הכי exportUpd רק עם caps.prod30)
    run.srv = typeof r.runId === 'string' && /^[A-Za-z0-9_-]{6,40}$/.test(r.runId) ? r.runId : run.id;
    await set({ biz: { name: String((r.biz && r.biz.name) || '').slice(0, 60) } });
    return { days: run.days.length };
  },
  async login(run) {
    const tab = await ownTab(false);
    await waitLoaded(tab);
    await ensurePage(tab);
    // לא במשרד האחורי (למשל כספית העבירה לקופה): דף התחברות → "צריך התחברות"; אחרת עוצרים בלי לגעת
    if (!(await onBo(tab))) { if ((await loginState(tab, 10e3)).login) throw P.err('needs-login'); throw wrongPage(); }
    const ok = await chrome.tabs.sendMessage(tab, { t: 'cx-ping' }).catch(() => null);
    // דף התחברות או לשונית בלי הגשר → טוענים מחדש פעם אחת (אולי בעל העסק כבר התחבר בלשונית אחרת).
    // מחכים שהמסך יצויר (loginState) – בדיקה מיידית במחשב איטי ראתה דף ריק והמשיכה כאילו מחוברים
    if (!ok || (await loginState(tab)).login) { await chrome.tabs.reload(tab); await waitLoaded(tab); await ensurePage(tab); if ((await loginState(tab)).login) throw P.err('needs-login'); await guardBo(tab); }
    // 0.1.23: אין החלפת סניף בתחילת ריצה (אין סניף בית קבוע) – שלבי המוצרים רצים בסניף שמוצג; המכירות מתחילות ממנו
    run.tab = tab;
    return {};
  },
  async catalog(run) {
    const tab = await ownTab(false); // 0.1.23: בסניף שמוצג, בלי החלפה (הקטלוג משותף לסניפים – לא מאומת)
    const f = await capture(tab, 'catalog', {}, 600e3); // כספית מפיקה את הקובץ כ"משימה" (job) – בקטלוג גדול זה לוקח זמן
    const rows = rowsOf(f), det = C.detect(rows);
    if (det.kind !== 'cat') throw P.err('endpoint-changed', 'הקובץ שהתקבל אינו "קטלוג פריטים"');
    const g = C.groupCat(rows, det), parts = C.parts(g.items);
    run.catRun = U.rid('cx');
    const cl = await api();
    for (let k = 0; k < parts.length; k++) await cl.call('upload', { run: run.catRun, log: run.srv, part: k, parts: parts.length, items: parts[k] });
    return { codes: g.items.length, rows: g.rows, via: f.via };
  },
  async catPreview(run) {
    const r = await (await api()).call('preview', { run: run.catRun, log: run.srv });
    return { cnt: r.cnt || null };
  },
  async catApply(run) {
    try { return await applyLoop(run.catRun, run.srv); } catch (e) {
      if (e.code === 'first-manual') { run.flags.noCat = true; return { first: 'manual' }; }
      throw e;
    }
  },
  async sales(run) {
    const day = run.days[run.day];
    if (!day) return { skip: 'none' };
    const tab = await ownTab(false);
    const [y, m, d] = day.split('-');
    // 0.1.13: יהודה הנשיא ואחר כך נחל לכיש (אותו יום), חזרה ליהודה הנשיא; העלאה אחת משולבת לשני הסניפים (השרת מפריד לפי מספר סניף)
    const A = await salesAll(tab, { day, dmy: `${d}/${m}/${y}` }, 300e3, { retry: (run.attempt || 0) < P.BACKOFF.length });
    if (A.unsure) { run.flags.br = run.flags.br || Object.assign({ day }, A.unsure); if (A.back) run.flags.back = Object.assign({ day }, A.back); return undefined; } // ליקוי 7: היום לא נשלח ולא נחשב שנקלט
    if (A.br) { run.flags.br = run.flags.br || Object.assign({ day }, A.br); }
    if (A.back) run.flags.back = Object.assign({ day }, A.back); // 0.1.23: החזרה לסניף שהיה מוצג נכשלה – לא עוצר
    const lines = [], hs = [];
    let bad = 0, other = 0;
    for (const x of A.list) {
      const L = x.p.lines.filter((l) => l.d === day);
      lines.push(...L); bad += x.p.bad.length; other += x.p.lines.length - L.length;
      hs.push(x.br + ':' + (await U.sha256(x.f.bytes)));
    }
    const hash = A.list.length === 1 ? hs[0].slice(hs[0].indexOf(':') + 1) : await U.sha256(new TextEncoder().encode(hs.join('|')));
    const nb = A.list.length > 1 ? { brs: A.list.map((x) => [x.br, x.p.lines.filter((l) => l.d === day).length]) } : {};
    const H = (await get('salesHash')) || {};
    if (H[day] === hash) return Object.assign({ n: lines.length, skip: 'same' }, nb, A.br ? { br: A.br.code } : {}); // אותם קבצים בדיוק כבר נקלטו
    if (lines.length) {
      const sRun = U.rid('cs'), parts = C.parts(lines, 1000), cl = await api();
      for (let k = 0; k < parts.length; k++) await cl.call('upload', { run: sRun, log: run.srv, kind: 'sales', day, part: k, parts: parts.length, lines: parts[k] });
      await cl.call('preview', { run: sRun, log: run.srv });
      await applyLoop(sRun, run.srv);
    }
    if (!A.br) { // יום שהסניף הנוסף נכשל בו – לא נרשם כ"אותו קובץ" (ריצה חוזרת של היום תנסה שוב את שני הסניפים)
      H[day] = hash;
      const keep = Object.keys(H).sort().slice(-30);
      await set({ salesHash: Object.fromEntries(keep.map((k) => [k, H[k]])) });
    }
    return Object.assign({ n: lines.length, bad, other }, nb, A.br ? { br: A.br.code } : {});
  },
  // 0.1.14: שעות העובדים – אחרי המכירות, לפני ההעלאות לכספית. כישלון לא מפיל את המכירות / ההעלאות: נרשם ב-flags.hrs ומדווח בסוף (report).
  // נזרקות רק wrong-page / needs-login / branch-restore (עוצרות את כל הריצה, כמו במכירות). שרת בלי caps.hours – מדלגים
  async hours(run) {
    if (!((await get('caps')) || {}).hours) return { skip: 'caps' };
    const months = HR.monthsFor(D.dayStr(Date.now(), (await sched()).tz));
    const tab = await ownTab(false);
    try {
      const A = await hoursAll(tab, months);
      await hoursSend(A.list, months, U.rid('ch'), run.srv);
      const info = hoursInfo(A, months);
      if (A.back) run.flags.back = run.flags.back || A.back;
      if (A.br) { run.flags.hrs = A.br; if (A.br.fmt) info.fmt = A.br.fmt; } // 0.1.42: גם ב-info.hrs – השרת שומר מ-flags רק קוד והודעה
      else if (info.pm && info.pm.bad && !info.pm.ok) run.flags.hrs = { code: 'hours-month', msg: P.msgOf('hours-month') };
      return info;
    } catch (e) {
      const code = e && typeof e.code === 'string' ? e.code : 'tab';
      if (['wrong-page', 'needs-login'].includes(code)) throw e;
      run.flags.hrs = Object.assign({ code: /^hours-/.test(code) ? code : 'hours-fail', msg: String((e && e.message) || P.msgOf(code)).slice(0, 260) }, e && e.fmt ? { fmt: e.fmt } : {});
      return Object.assign({ err: run.flags.hrs.code }, e && e.fmt ? { fmt: e.fmt } : {}, e && e.vis ? { vis: e.vis } : {}); // 0.1.58: vis – אבחון הציור ברקע. 0.1.42: האבחון גם ב-info.hrs (מ-flags השרת שומר רק קוד והודעה)
    }
  },
  hk: (run) => hkStep(run), // 0.1.21: יתרות הקפה – כישלון לא מפיל את הריצה
  // 0.1.22: תקלה בפריטים החדשים (מעל המגבלה, שגויים בכספית, זמן) לא עוצרת את עדכון המחירים – נרשמת ב-flags.nw ומדווחת בסוף (report).
  // נזרקות מיד רק תקלות של המסך / החיבור / התור, שבהן גם עדכון המחירים לא יכול לעבוד בבטחה
  async exportNew(run) {
    try { return await exportImport(run, 'new'); } catch (e) {
      const code = e && typeof e.code === 'string' ? e.code : 'tab';
      if (!NW_SOFT.has(code)) throw e;
      run.flags.nw = Object.assign({ code, msg: String((e && e.message) || P.msgOf(code)).slice(0, 290) }, e && e.scr ? { scr: e.scr } : {});
      return { err: code };
    }
  },
  exportPrice: (run) => exportImport(run, 'price'),
  // 0.1.23: עדכוני פריטים לכספית – רק מול שרת עם caps.prod30. תקלה לא עוצרת: flags.up. 0.1.24: שם / קטגוריה / ספק בסוג הייבוא "עדכון פריטים" (importUpd)
  async exportUpd(run) {
    const cp = (await get('caps')) || {};
    if (!cp.prod30 || !cp.upf) return { skip: 'caps' }; // 0.1.24 (סבב בדיקה 1): רק מול שרת שמודיע upf – שרת ישן מפיק upd בתבנית אחרת
    try { return await exportImport(run, 'upd'); } catch (e) {
      const code = e && typeof e.code === 'string' ? e.code : 'tab';
      if (!NW_SOFT.has(code)) throw e;
      run.flags.up = Object.assign({ code, msg: String((e && e.message) || P.msgOf(code)).slice(0, 290) }, e && e.scr ? { scr: e.scr } : {});
      return { err: code };
    }
  },
  async report(run) {
    // 0.1.13: הסניף הנוסף נכשל (מעבר / דוח / branch-same) – הכול נשלח כרגיל, והריצה מסתיימת "נכשלה" עם הקוד (דיווח ב-finalize, בלי ניסיון חוזר)
    if (run.flags && run.flags.br) throw P.err(run.flags.br.code, run.flags.br.msg);
    if (run.flags && run.flags.hrs) throw P.err(run.flags.hrs.code, run.flags.hrs.msg); // 0.1.14: שעות העובדים נכשלו – כל השאר נשלח
    if (run.flags && run.flags.nw) throw P.err(run.flags.nw.code, run.flags.nw.msg, run.flags.nw.scr ? { scr: run.flags.nw.scr } : undefined); // 0.1.22: הפריטים החדשים נכשלו – המחירים נשלחו
    if (run.flags && run.flags.up) throw P.err(run.flags.up.code, run.flags.up.msg, run.flags.up.scr ? { scr: run.flags.up.scr } : undefined); // 0.1.23: עדכוני הפריטים נכשלו
    // 0.1.23: flags.back (החזרה לסניף שהיה מוצג נכשלה) – לא מכשיל; נשלח ב-info.flags והשרת מציג אזהרה
    await (await api()).call('report', { run: run.srv, kind: 'run', st: 'ok', steps: run.log, info: summary(run) });
    return {};
  },
};
// אישור (apply) עד שהשרת מסיים; "התצוגה התיישנה" → תצוגה מקדימה מחדש, עד פעמיים
async function applyLoop(sub, log) {
  const cl = await api();
  let re = 0;
  for (let i = 0; i < 20; i++) {
    try {
      const r = await cl.call('apply', { run: sub, log });
      if (r.done) return { res: r.res || null };
    } catch (e) {
      if (e.code === 'stale' && re < 2) { re++; await cl.call('preview', { run: sub, log }); continue; }
      throw e;
    }
  }
  throw P.err('server', 'השמירה בשרת לא הסתיימה');
}
const NW_SOFT = new Set(['limit', 'import-errors', 'import-timeout', 'upd-format']); // 0.1.22: תקלות בפריטים חדשים שלא עוצרות את עדכון המחירים
async function exportImport(run, kind) {
  const L = run.limits || U.LIMITS;
  const max = kind === 'new' ? Math.min(L.newMax, U.LIMITS.newMax) : kind === 'upd' ? Math.min(L.updMax == null ? 1 : L.updMax, U.LIMITS.updMax) : Math.min(L.price, U.LIMITS.price);
  const what = kind === 'new' ? 'טעינת פריטים חדשים' : kind === 'upd' ? 'עדכון פריטים' : 'עדכון מחירים', flow = kind === 'price' ? 'importPrice' : kind === 'upd' ? 'importUpd' : 'importNew'; // 0.1.24: upd – סוג הייבוא "עדכון פריטים" (importUpd)
  if (kind === 'upd' && max === 0) return { n: 0, skip: 'off' }; // 0.1.24: updMax 0 = כבוי (בלי limit)
  const cl = await api();
  const r = await cl.call('export', { kind, max, log: run.srv });
  const n = +r.n || 0;
  if (!n) return { n: 0 };
  if (n > max || (Array.isArray(r.rows) && r.rows.length > max)) throw P.err('limit', `${n} שורות ${kind === 'new' ? 'פריטים חדשים' : kind === 'upd' ? 'עדכוני פריטים' : 'מחירים'} – מעל המגבלה (${max}). לא נשלח לכספית.`);
  if (typeof r.csv !== 'string' || !r.csv || r.csv.length > 5e6) throw P.err('fail', 'קובץ לא תקין מהשרת');
  // 0.1.24 (סבב בדיקה 1): "עדכון פריטים" – רק קובץ שהכותרת שלו זהה בדיוק ל-HDR_UPD; אחרת לא טוענים (flags.up)
  if (kind === 'upd' && r.csv.replace(/^\ufeff/, '').split('\n')[0] !== C.HDR_UPD.join(',')) throw P.err('upd-format');
  const bytes = new TextEncoder().encode(r.csv), hash = await U.sha256(bytes);
  const today = D.dayStr(Date.now(), (await sched()).tz);
  const done = (await get('impHash')) || {};
  if (done[hash] === today) return { n, skip: 'same' };
  const tab = await ownTab(false); // 0.1.23: בסניף שמוצג, בלי החלפה
  // שם ייחודי לריצה – כך מוצאים את השורה שלנו בטבלת "טעינות קודמות" (וניסיון חוזר של אותה ריצה לא מעלה פעמיים)
  const name = 'lp-' + kind + '-' + String(run.srv || run.id).replace(/[^\w-]/g, '').slice(0, 40) + '.csv';
  const res = await runFlow(tab, flow, { fname: name }, { csv: { name, mime: 'text/csv', b64: U.toB64(bytes) } }, false);
  // 0.1.16: עם פירוט התור (מסונן) – ההחלטה לא משתנה
  // 0.1.17: ועם "פירוט מסך הייבוא" (info.scr) – רק אבחון
  if (res && res.code === 'import-queue-not-empty') {
    const scr = await scrOf(tab, flow, res);
    throw P.err('import-queue-not-empty', res.qd ? (P.msgOf('import-queue-not-empty') + ' · ' + S.scrub(res.qd)).slice(0, 290) : undefined, scr ? { scr } : undefined);
  }
  if (!res || (!res.ok && !res.already)) {
    if (await isLoginTab(tab).catch(() => false)) throw P.err('needs-login');
    const scr = await scrOf(tab, flow, res); // 0.1.12: רק אבחון – ההחלטה (selector-miss) לא משתנה
    const x = scr ? { scr } : undefined;
    if (res && res.diag) throw P.err('selector-miss', (what + ': ' + res.diag).slice(0, 290), x);
    throw Object.assign(missErr(what, res || {}), x || {});
  }
  // אחרי "העלה קבצים והרץ טעינה": שורה חדשה (מזהה גדול מהקודם) עם השם שלנו, עד סטטוס סופי. קריאה בלבד, כל 3 שניות
  const r2 = await waitImport(tab, name, res.already ? res.already - 1 : res.hmax || 0, (await sel()).importWaitMs || 600e3);
  const text = `מזהה ${r2.id || '—'} · ${r2.st || ''} · נטענו ${r2.ok == null ? '?' : r2.ok} · שגויים ${r2.err == null ? '?' : r2.err}`;
  const out = { run: run.srv, kind, n, ok: r2.fin === 'ok' && !r2.err, text, hash, id: r2.id || 0, status: String(r2.st || '').slice(0, 40), errors: r2.err == null ? -1 : r2.err, loaded: r2.ok == null ? -1 : r2.ok };
  await cl.call('importResult', out);
  done[hash] = today;
  const keep = Object.entries(done).sort((a, b) => (a[1] < b[1] ? 1 : -1)).slice(0, 20);
  await set({ impHash: Object.fromEntries(keep) });
  if (r2.fin === 'timeout') throw P.err('import-timeout', `כספית לא סיימה את הטעינה (מזהה ${r2.id || '—'}, ${r2.st || 'לא נמצאה שורה'}) תוך ${Math.round(((await sel()).importWaitMs || 600e3) / 60e3)} דקות`);
  if (r2.fin === 'fail' || r2.err) throw P.err('import-errors', `טעינה ${r2.id} בכספית: ${r2.st} · נטענו ${r2.ok == null ? '?' : r2.ok} · שגויים ${r2.err == null ? '?' : r2.err}`);
  return { n, id: r2.id, loaded: r2.ok, errors: r2.err };
}
const histIn = (head) => { const H = self.CxSel.histRows(document, head); return H ? { rows: H.rows.slice(0, 200), maxId: H.maxId } : null; };
async function waitImport(tab, name, after, ms) {
  const end = Date.now() + ms;
  let last = null;
  for (;;) {
    await guardBo(tab);
    const H = await inIso(tab, histIn, ['טעינות קודמות']).catch(() => null);
    const row = H && H.rows.filter((r) => r.id > after && r.name === name).sort((a, b) => b.id - a.id)[0];
    if (row) {
      last = row;
      // 0.1.22: בכספית האמיתית (25.11) הסטטוס הסופי הוא "טעינה הסתיימה בהצלחה" (גם "– קיימים פריטים שלא נטענו ראה קובץ שגיאות").
      // השגויים נקבעים לפי "שגויים: N" – לא לפי המילה "שגיאות" בסטטוס
      if (/בוצע|הסתיימה/.test(row.st)) return Object.assign({ fin: 'ok' }, row);
      if (/שגיא|נכשל|בוטל/.test(row.st)) return Object.assign({ fin: 'fail' }, row);
    }
    if (Date.now() > end) return Object.assign({ fin: 'timeout' }, last || {});
    await sleep(3000);
  }
}
function summary(run) {
  const i = run.info || {};
  // 0.1.23: prod = שלבי המוצרים הסתיימו (קטלוג אושר + הקבצים לכספית) – גם אם המכירות של סניף נכשלו אחר כך
  const prod = !!(i.catApply && !i.catApply.first && (run.flags && (run.flags.noImp || run.flags.noCat) || 'exportUpd' in i));
  return infoFit({ days: run.days, prod, cat: i.catalog ? { codes: i.catalog.codes } : null, first: i.catApply && i.catApply.first, sales: i.sales || {}, hrs: i.hours || null, hk: i.hk || null, nw: i.exportNew || null, price: i.exportPrice || null, upd: i.exportUpd || null, imp: run.flags && run.flags.noImp ? 'off' : 'on', flags: run.flags, ...(brdTop(run.flags) ? { brd: brdTop(run.flags) } : {}), ...(i.scr ? { scr: i.scr } : {}) });
}
// 0.1.42: השרת שומר מ-info.flags רק קוד והודעה (בלי fmt) – לכן אבחון קובץ השעות נשלח גם ב-info.hrs.fmt, וגם הוא מקוצר כאן (d) כשצריך
// 0.1.35: השרת שומר את info רק עד 8000 תווים (מעבר לזה – רק הימים והקודים, וכל האבחון נעלם). לכן כשגדול מדי מוותרים קודם על תיאור הקבצים
// (fmt.d של הקפה ואז של השעות), ואחר כך מקצרים את brd – כדי שהשאר (והאבחון החשוב יותר) יגיע
// 0.1.44: גם אבחון בחירת הסניף (brd) נמחק בשרת עם flags – לכן נשלח גם ב-info.brd (הראשון מבין hk / br / back / hrs), ומקוצר כאן כשצריך
const brdTop = (F) => (F && ((F.hk && F.hk.brd) || (F.br && F.br.brd) || (F.back && F.back.brd) || (F.hrs && F.hrs.brd))) || null;
const INFO_MAX = 7600;
function infoFit(o) {
  if (!o.flags || JSON.stringify(o).length <= INFO_MAX) return o;
  const F = o.flags = JSON.parse(JSON.stringify(o.flags));
  const steps = [() => F.hk && F.hk.fmt && delete F.hk.fmt.d, () => F.hrs && F.hrs.fmt && delete F.hrs.fmt.d, () => o.hrs && o.hrs.fmt && o.hrs.fmt.d && (o.hrs = Object.assign({}, o.hrs, { fmt: Object.assign({}, o.hrs.fmt, { d: undefined }) })), () => F.hrs && F.hrs.fmt && F.br && F.br.fmt && delete F.br.fmt.d,
    () => F.hk && F.hk.brd && (F.hk.brd = brdCap(Object.assign({}, F.hk.brd, { pad: 'x'.repeat(3001) }))), () => F.back && F.back.brd && (F.back.brd = brdCap(Object.assign({}, F.back.brd, { pad: 'x'.repeat(3001) }))), () => F.br && F.br.brd && (F.br.brd = brdCap(Object.assign({}, F.br.brd, { pad: 'x'.repeat(3001) }))),
    () => o.brd && (o.brd = brdCap(Object.assign({}, o.brd, { pad: 'x'.repeat(3001) }))), () => o.brd && delete o.brd];
  for (const f of steps) { if (JSON.stringify(o).length <= INFO_MAX) break; f(); }
  return o;
}

// ---------- ריצה ----------
// נעילה: busy נקבע מיד אחרי הבדיקה, לפני כל await – כך בדיקת בקשה מהטלפון והתחלה אוטומטית שמגיעות יחד לא מתחילות שתי ריצות
// 0.1.58: אחרי ריצה שהסתיימה – ייבוא המבצעים מכספית (piAfter → promoSync), אחרי שחרור הנעילה; כישלון שם לא משנה את תוצאת הריצה
async function startRun(o) {
  if (busy) return { ok: false, code: 'busy' };
  busy = true;
  let ran = false;
  try {
    if (!(await get('token'))) return { ok: false, code: 'auth' };
    const s = await sched();
    const run = P.newRun({ id: U.rid('r'), now: Date.now(), manual: !!o.manual, req: o.req || null, slot: D.slotDay(Date.now(), s.at, s.tz) });
    await chrome.alarms.clear('start');
    await loop(run);
    ran = true;
  } finally { busy = false; }
  if (ran) await piAfter().catch(() => {});
  return { ok: true };
}
async function resume() {
  if (busy) return;
  busy = true;
  let ran = false;
  try {
    let run = await get('run');
    if (!P.canResume(run, Date.now())) return;
    if (!navigator.onLine && run.st === 'wait') { await chrome.alarms.create('retry', { delayInMinutes: 5 }); return; }
    run = P.resumeFrom(run); await loop(run);
    ran = true;
  } finally { busy = false; }
  if (ran) await piAfter().catch(() => {});
}
async function loop(run0) {
  let run = run0;
  keepAlive(true);
  try {
    while (run.st === 'run') {
      await set({ run });
      const step = run.step;
      try {
        if (!navigator.onLine) throw P.err('offline');
        const info = await STEP[step](run);
        run = P.advance(run, Date.now(), info);
        if (run.info && run.info.scr) delete run.info.scr; // 0.1.12: ניסיון חוזר שהצליח – בלי אבחון ישן בדיווח
      } catch (e) {
        // שגיאה בלי קוד (למשל של chrome.tabs / scripting – הלשונית נסגרה או נטענה מחדש באמצע) → תקלה זמנית, ניסיון חוזר
        run = P.fail(run, Date.now(), e && typeof e.code === 'string' ? e : P.err('tab', String((e && e.message) || e).slice(0, 200)));
        if (e && e.scr) run.info.scr = e.scr; // 0.1.12: תמונת מסך הייבוא (מסוננת) – נשלחת בדיווח (summary)
      }
    }
    await set({ run });
    if (run.st === 'wait') await chrome.alarms.create('retry', { when: run.retryAt });
    else await finalize(run);
  } finally { keepAlive(false); }
}
async function finalize(run) {
  const st = (await get('st')) || {};
  const s = await sched(), today = D.dayStr(Date.now(), s.tz);
  const code = run.err && run.err.code;
  st.lastRun = { id: run.id, at: Date.now(), st: run.st, manual: run.manual, req: !!run.req, code, msg: run.err && run.err.msg, step: run.err && run.err.step, sum: summary(run) };
  if (run.st === 'ok') { if (!st.lastOkDay || run.slot > st.lastOkDay) st.lastOkDay = run.slot; st.loginDay = null; st.failSlot = null; }
  else if (run.st === 'fail' && code !== 'req-gone') st.failSlot = run.slot; // בקשה מהטלפון שכבר טופלה – לא חוסמת את הסנכרון האוטומטי
  if (st.lastRun.sum && st.lastRun.sum.prod) st.prodAt = Date.now(); // 0.1.23: המוצרים סונכרנו – גם אם המכירות של סניף נכשלו (משפט נפרד – לא נוגע ב-failSlot)
  await set({ st });
  if (run.st === 'ok') return;
  if (code === 'auth' || code === 'req-gone') return; // החיבור בוטל – אין למי לדווח; בקשה שכבר טופלה – אין מה לדווח
  if (code === 'needs-login') { if (st.loginDay === today) return; st.loginDay = today; await set({ st }); } // הודעה אחת ביום
  try { await (await api()).call('report', { run: run.srv || run.id, kind: 'run', st: run.st, err: run.err, steps: run.log, info: summary(run) }); } catch (e) { /* ננסה בריצה הבאה */ }
}

// ---------- מצב היכרות ----------
// קישורי התפריט (טקסט + hash), גם של תפריטים סגורים: קודם "מעבר עכבר" (mouseover, בלי לחיצה) על כותרות התפריט שבהגדרה.
// רק קישורים פנימיים (#/...) מחוץ לטבלאות ולרשימות נתונים. רץ בעולם המבודד של התוסף (selectors.js כבר בדף); בודק /bo לפני הכול.
const menuIn = async (heads, max, guard) => {
  const S = self.CxSel;
  if (!S.onPath(window, guard)) return { wrong: true };
  // 0.1.12: לכל קישור – תחת איזו כותרת תפריט הוא נחשף (u): קישור שהופיע (או נעשה גלוי) אחרי המעבר על הכותרת, או שנמצא בתוך הפריט שלה
  const visA = () => new Set(Array.from(document.querySelectorAll('a[href]')).filter((a) => a.getClientRects().length));
  const under = new Map();
  for (const t of heads || []) {
    const el = S.find(document, { text: t }) || S.find(document, { textAny: [t] });
    if (!el) continue;
    const before = visA();
    for (const ty of ['mouseover', 'mouseenter']) el.dispatchEvent(new MouseEvent(ty, { bubbles: ty === 'mouseover' }));
    await new Promise((r) => setTimeout(r, 700));
    const box = el.closest && el.closest('li,.dropdown,.nav-item,.menu-item,.submenu');
    for (const a of visA()) if (!under.has(a) && (!before.has(a) || (box && box !== document.body && box.contains(a)))) under.set(a, t);
  }
  const out = [], seen = new Set();
  for (const a of Array.from(document.querySelectorAll('a[href]'))) {
    if (out.length >= (max || 200)) break;
    const h = String(a.getAttribute('href') || '');
    if (!/^#\//.test(h) || (a.closest && a.closest('table,tbody,tr,td,[role=grid],[role=row],[role=gridcell],[role=cell],[role=listbox],[role=option]'))) continue;
    const t = S.norm(a.textContent).slice(0, 40);
    if (!t || seen.has(t + '|' + h)) continue;
    seen.add(t + '|' + h);
    // bad: קישור עם מילה אסורה (שמירה / מחיקה / הוספה / ייבוא / טעינה…), "הגדר" (הגדרות) – בהיכרות לא נפתח בשום מקרה
    out.push(Object.assign({ t, h: h.slice(0, 80) }, under.has(a) ? { u: under.get(a) } : {}, S.deniedLink([S.norm(a.textContent), a.getAttribute('aria-label') || ''].join(' ')) || /הגדר|ייבוא|יבוא/.test(t) ? { bad: true } : {}));
  }
  return { links: out };
};
// מסך לקריאה בלבד: כתובת, כותרת, פקדים וכותרות הטבלאות (בלי תוכן השורות) – בקריאה אחת, רק אם הדף ב-/bo
const roIn = (guard, btn, priv, scr) => {
  const S = self.CxSel;
  if (!S.onPath(window, guard)) return { wrong: true };
  // 0.1.12 (מסך הייבוא, imp): גם תמונת המסך – כותרות, אזורים / לשוניות, כותרות טבלה ומספר שורות, שדות הקובץ (accept, multiple, נראות)
  const sc = scr ? S.screen(document, { marks: true }) : undefined;
  const heads = Array.from(document.querySelectorAll('table,[role=grid]')).slice(0, 6).map((t) => Array.from(t.querySelectorAll('th,[role=columnheader]')).filter((th) => !th.closest('tfoot')).slice(0, 30).map((th) => S.norm(th.textContent).slice(0, 40))).filter((x) => x.length);
  // פרטיות: בדף לקריאה בלבד (למשל נוכחות) – בלי טקסט של פקדים ובלי אפשרויות של רשימות בחירה (שמות עובדים); רק תגית/סוג/מזהה ומספר אפשרויות
  return { hash: location.hash, title: document.title, controls: S.controls(document, 400, { noText: true, btn: !!btn, priv: !!priv }), heads, scr: sc };
};
// דף priv (0.1.11): בכתובת נשאר רק המסך עצמו – כל מה שאחרי (מזהה לקוח / עובד) → {id}, ובפרמטרים רק השמות (הערכים → {v})
function privHash(h) {
  const m = /^(#\/[\w-]+)(\/[^?]*)?(\?.*)?$/.exec(String(h || ''));
  if (!m) return h ? '#/{?}' : '';
  const q = m[3] ? '?' + m[3].slice(1).split('&').map((kv) => kv.split('=')[0].replace(/[^\w-]/g, '').slice(0, 20) + '={v}').join('&') : '';
  return m[1] + (m[2] && m[2] !== '/' ? '/{id}' : '') + q;
}
// כותרות טבלה בדף priv – רק דרך הרשימה הלבנה (תא לא מוכר → '?'), כמו כותרות הקובץ
// פקד בחירת הסניף במשרד האחורי (0.1.12) – קריאה בלבד. פקד: select / רשימה נפתחת / קישור / כפתור שהטקסט שלו (או אחת מאפשרויות ה-select)
// כולל שם סניף מ-cfg.names; האפשרויות רק אם כבר קיימות ב-DOM (option, או פריטי תפריט נפתח שכבר מצוירים), בלי לפתוח. מחוץ לטבלאות.
// store: שם הסניף שכתוב ליד "חנות:" בדף (הסניף הנוכחי). מכל טקסט – רק שם סניף מ-cfg.names, אף פעם לא הטקסט המלא
const brIn = (cfg, priv, guard) => {
  const X = self.CxSel;
  if (!X.onPath(window, guard)) return { wrong: true };
  // 0.1.12 (תיקון בודק): מכל טקסט יוצא רק שם הסניף שזוהה מתוך cfg.names (nm) – לא הטקסט המלא (למשל "נחל לכיש: ₪12,345.00" → "נחל לכיש")
  const N = (cfg.names || []).map(X.norm).filter(Boolean), nm = (t) => N.find((n) => X.norm(t).includes(n)) || '', has = (t) => !!nm(t);
  const uniq = (a) => [...new Set(a.filter(Boolean))], aria = (e) => String(e.getAttribute('aria-label') || '').replace(/[\d₪]+/g, '').slice(0, 60);
  const DATA = 'table,tbody,tr,td,[role=grid],[role=row],[role=gridcell],[role=cell]';
  const vis = (e) => e.getClientRects().length > 0, txt = (e) => X.norm(e.innerText || e.textContent);
  const ok = (e) => !(e.closest && e.closest(DATA));
  const out = [];
  for (const e of Array.from(document.querySelectorAll('select'))) {
    if (!ok(e)) continue;
    const op = Array.from(e.options || []).map((o) => X.norm(o.textContent));
    if (!op.some(has)) continue;
    out.push({ kind: 'select', css: X.cssPath(e), id: e.id || '', aria: aria(e), vis: vis(e), n: op.length, opts: uniq(op.map(nm)), cur: e.selectedIndex >= 0 ? nm(op[e.selectedIndex]) : '' });
  }
  const C = 'button,a,[role=combobox],[role=button],[role=listbox],.dropdown-toggle,.multiselect,.v-select,.navbar-text,.store-name,span,div';
  const cand = Array.from(document.querySelectorAll(C)).filter((e) => ok(e) && vis(e) && txt(e).length <= 60 && has(txt(e)) && !(e.closest && e.closest('select')));
  for (const e of cand.filter((e) => !cand.some((o) => o !== e && e.contains(o))).slice(0, 4)) {
    const tag = String(e.tagName).toLowerCase(), role = String(e.getAttribute('role') || '');
    const box = e.closest('.dropdown,.multiselect,.v-select,[role=combobox],li,.nav-item') || e.parentElement;
    const items = box ? uniq(Array.from(box.querySelectorAll('.dropdown-item,.multiselect__option,[role=option],[role=menuitem],li a')).filter((x) => x !== e).slice(0, 30).map((x) => nm(txt(x)))) : [];
    const kind = tag === 'a' ? 'link' : role === 'combobox' || /multiselect|v-select|dropdown/.test(String(e.className) + ' ' + String(box && box.className)) ? 'dropdown' : tag === 'button' || role === 'button' ? 'button' : 'text';
    const h = tag === 'a' ? String(e.getAttribute('href') || '') : '';
    out.push(Object.assign({ kind, tag, css: X.cssPath(e), aria: aria(e), t: nm(txt(e)), opts: items }, /^#\//.test(h) ? { h: h.slice(0, 80).replace(/\d+/g, '{n}') } : h ? { h: '(ext)' } : {}));
  }
  const st = Array.from(document.querySelectorAll('body *')).filter((e) => ok(e) && vis(e) && /חנות\s*:/.test(e.textContent || '') && X.norm(e.textContent).length <= 120);
  const store = uniq(st.filter((e) => !st.some((o) => o !== e && e.contains(o))).slice(0, 3).map((e) => nm(txt(e)))); // רק שם הסניף שכתוב ליד "חנות:"
  return { picks: out.slice(0, 6), store };
};
async function branchAdd(tab, acc, pg, cfg) {
  if (!cfg || !Array.isArray(cfg.names)) return;
  const r = await inIso(tab, brIn, [cfg, !!pg.priv, GUARD]).catch(() => null);
  if (r && r.wrong) throw wrongPage();
  if (!r) return;
  acc.pages++;
  for (const p of r.picks || []) {
    const k = p.kind + '|' + p.css, old = acc.picks.find((x) => x.k === k);
    if (old) { if (old.on.length < 30) old.on.push(pg.name); continue; }
    if (acc.picks.length < 10) acc.picks.push(Object.assign({ k, on: [pg.name] }, p));
  }
  for (const t of r.store || []) if (!acc.store.includes(t) && acc.store.length < 5) acc.store.push(t);
}
const privHeads = (heads) => (Array.isArray(heads) ? heads.map((row) => S.hdrSafe(row) || []) : []);
// מבצעים / אמצעי תשלום (0.1.12): כמו privHeads, ובנוסף כל תא עם ספרה או ₪ → '?' (סכום, מספר, שם קופאי בכותרת לא יוצאים)
const safeHeads = (heads) => (Array.isArray(heads) ? heads.map((row) => S.hdrStrict(row) || []) : []);
// מהדף הפרטי הראשון ועד סוף ההיכרות – כל בקשת רשת מסומנת pv (גם בקשות שמסתיימות אחרי המעבר למסך הבא)
const privNet = (tab) => inMain(tab, () => window.__cxHook && window.__cxHook.privMark && window.__cxHook.privMark(true)).catch(() => {});
// מסמכי הקפה (0.1.13): חלון שגיאה של כספית – הטקסט, וסגירה ב"אישור" (הלחיצה היחידה על חלון); אחרי "הצג" – טבלאות והודעות (מסוננות)
const MSG_OK = /שגיאה|תקלה|נכשל|אין נתונים|אין תוצאות|לא נמצא|error|failed|no data/i;
const dlgIn = (close, guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return { d: X.errDialogs(document, close) }; };
const rowsIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.rowScan(document); };
async function dlgClose(tab, ms) {
  const out = [], end = Date.now() + (ms || 0);
  for (;;) {
    await guardBo(tab);
    const r = await inIso(tab, dlgIn, [true, GUARD]).catch(() => null);
    if (r && r.wrong) throw wrongPage();
    for (const x of (r && r.d) || []) if (out.length < 4) out.push({ t: S.scrub(x.t).slice(0, 120), closed: !!x.closed });
    if ((r && r.d && r.d.length) || Date.now() > end) break;
    await sleep(700);
  }
  if (out.length) await sleep(800);
  return out;
}
// טבלאות אחרי "הצג": כותרות דרך הרשימה הלבנה (hdrStrict), מספר שורות, קישורים / כפתורים בשורות (רק hash ומילות פעולה); מחכים עד ms לשורות או להודעה
async function docRows(tab, ms) {
  const end = Date.now() + (ms || 0);
  let r = null;
  for (;;) {
    await guardBo(tab);
    r = await inIso(tab, rowsIn, [GUARD]).catch(() => null);
    if (r && r.wrong) throw wrongPage();
    if ((r && ((r.tables || []).some((t) => t.rows) || (r.msgs || []).length)) || Date.now() > end) break;
    await sleep(1000);
  }
  r = r || {};
  return {
    tables: (r.tables || []).map((t) => ({ th: S.hdrStrict(t.th) || [], rows: t.rows, links: t.links, hrefs: t.hrefs, btns: t.btns, bw: t.bw })),
    msgs: (r.msgs || []).filter((m) => MSG_OK.test(m)).map((m) => S.scrub(m).slice(0, 80)),
  };
}
// היכרות לקוחות לפי סניף (0.1.13, discBranch): בנחל לכיש – יצוא hk-customers / hk-reports, רק כותרות (רשימה לבנה) ומספר שורות.
// המעבר והחזרה – inBranch (חזרה ליהודה הנשיא תמיד); בסוף ההיכרות נבדק שוב שהנבחר הוא יהודה הנשיא
async function discBranch(tab, S0, day) {
  const B = S0.discBranch, cfg = await brCfg();
  if (!B || !cfg || !B.br) return null;
  const out = { br: B.br, pages: [] };
  try {
    await inBranch(tab, B.br, async () => {
      for (const name of B.pages || []) {
        const pg = (S0.disc || []).find((x) => x.name === name);
        if (!pg || !pg.hash) continue;
        await navTo(tab, pg.hash, true, 3000);
        await guardBo(tab);
        await privNet(tab);
        const nonce = U.rid('n') + U.rid('');
        const got = waitFile(nonce, tab, 120e3);
        got.catch(() => {});
        await arm(tab, nonce);
        let f = null, probe = null;
        try {
          probe = await runFlow(tab, 'hkExport', { day, hash: pg.hash }, null, true);
          const capDone = (probe.steps || []).some((x) => x.op === 'click' && x.done);
          f = capDone ? await got.catch(() => null) : null;
        } finally { waiting.delete(nonce); await disarm(tab); }
        const t = await docRows(tab, 0);
        const rec = { name, tables: t.tables.map((x) => ({ th: x.th, rows: x.rows })) };
        if (!t.tables.length) throw P.err('selector-miss', `${B.br}: לא נמצאה טבלה במסך ${name}`);
        if (f) {
          try { const R = U.readRows(U.fromB64(f.b64), f.name, self.XLSX, C), sh = S.fileShape(R, 0); rec.file = { rows: R.length, hi: sh.hi, hdr: sh.hdr }; } catch (e) { rec.file = { kind: 'unreadable' }; }
        } else rec.file = { none: true };
        out.pages.push(rec);
      }
    });
    out.ok = true;
  } catch (e) {
    if (e.code === 'wrong-page') throw e;
    out.err = { code: e.code || 'fail', msg: S.scrub(String(e.message || '')).slice(0, 200) };
  }
  return out;
}
// ---------- טופסי מבצע (0.1.28, היכרות בלבד – החלטות בעל העסק 2.12) ----------
// רק מ-runDisc (לא בסנכרון הלילי / השעתי / מוצרים). מרשימת המבצעים (אותו קישור "מבצעים" של הדף promos):
// (1) "הוסף מבצע" – לחיצה אחת (טקסט מדויק: הוסף מבצע / הוספת מבצע / מבצע חדש), קריאת הטופס, יציאה בלי ללחוץ;
// (2) "עריכה" בשורה הראשונה – לחיצה אחת, קריאת הצורה בלבד (בלי הערכים הנוכחיים), יציאה בלי ללחוץ.
// בטופס: לא מקלידים, לא בוחרים אפשרות, לא לוחצים שום כפתור. יציאה = מעבר לכתובת הרשימה, ואם הטופס עדיין פתוח – טעינה מחדש של דף המבצעים.
// לפני ואחרי כל טופס – מספר השורות ברשימה; שינוי (או רשימה שנעלמה) → alarm ועוצרים. רכיב שלא נמצא → not-found ועוצרים
// 0.1.29 ("כמה שיותר פרטים", החלטת בעל העסק 6.12): טקסטים גולמיים (promoRaw), רשימת המבצעים (promoList), לשוניות / מתגים בטופס – לחיצה אחת כל אחד
// (promoTabs; אף פעם לא שמירה / ביטול / X / מחיקה), "עריכה" – הכפתור בתא (cands), בעריכה בלי ערכים, ובקשות GET של הטופס (נתיב בלבד)
const prmRowsIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return Object.assign(X.promoCount(document), { h: location.hash, modal: !!X.promoModal(document) }); };
const prmAddIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.promoAdd(document); };
const prmEditIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.promoEdit(document); };
const prmFormIn = (guard, o) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.promoForm(document, o || {}); };
// 0.1.29: רשימת המבצעים (כותרות עמודות, סיכום ag-grid, מסננים); לשוניות / מתגים בטופס – רשימה ולחיצה אחת לפי sig
const prmListIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.promoList(document); };
const prmTabsIn = (guard, o) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.promoTabList(document, o || {}); };
const prmTabIn = (guard, sig, o) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.promoTabClick(document, sig, o || {}); };
// 0.1.30: סוג המבצע (#promotionTypeId) – רשימה (פתיחה לקריאה), ובחירה אחת לפי מספר וטקסט – רק בטופס ההוספה (הכתובת חייבת להיות fh, בלי מזהה);
// טבלאות / בורר פריטים בטופס (כותרות וכפתורים בלבד)
const prmTypesIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.promoTypeList(document); };
const prmTypeIn = (guard, fh, i, want) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; if (location.hash !== fh || !/\/new$/.test(fh)) return { found: false, where: 'hash' }; return X.promoTypePick(document, i, want); };
const prmPickIn = (guard, o) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.promoPickers(document, o || {}); };
// בקשות GET של הדף מאז הסימון (יומן הרשת של hook-main, רק במצב היכרות): נתיב בלבד, מקטע עם ספרה / {n} → {id}, בלי ערכי פרמטרים
// 0.1.29 (תיקון בודק): סימן = היומן + המונה (netN); מה שנוסף אחרי הסימון – לפי המונה (היומן מוגבל ל-300 ומזיז את ההתחלה). null = לא ידוע
const netLog = (tab) => inMain(tab, () => (window.__cxHook ? { L: window.__cxHook.netLog(), n: typeof window.__cxHook.netN === 'function' ? window.__cxHook.netN() : -1 } : null)).catch(() => null);
const netSince = (m, m0) => {
  if (!m || !m0 || !Array.isArray(m.L) || !Array.isArray(m0.L)) return null;
  if (m.n < 0 || m0.n < 0) return m.L.length >= m0.L.length ? m.L.slice(m0.L.length) : null;
  const k = m.n - m0.n;
  return k >= 0 && k <= m.L.length ? m.L.slice(m.L.length - k) : null;
};
// נתיב: מקטע עם ספרה / {n} → {id}, עד 80 תווים, דרך הניקוי הכללי (promoRaw)
const netPath = (e) => S.promoRaw(String(e.p || '').split('/').map((x) => (/\d|^\{(n|id|s|date)\}$/.test(x) ? '{id}' : x.replace(/[^\w.-]/g, '').slice(0, 40))).join('/')).slice(0, 80);
// בקשה לאותו מקור שאינה GET / HEAD (POST / PUT / PATCH / DELETE) בזמן שהטופס פתוח = ייתכן שנשמר משהו → אזעקה
const netWrites = (E) => (E || []).filter((e) => e && e.o === 'same' && !/^(GET|HEAD)$/.test(String(e.m || '').toUpperCase())).slice(0, 5).map((e) => ({ m: String(e.m || '?').toUpperCase().slice(0, 8), p: netPath(e), st: e.st }));
const netGets = (E) => {
  const out = [], seen = new Set();
  for (const e of E || []) {
    if (!e || e.m !== 'GET' || e.o !== 'same' || out.length >= 30) continue;
    const p = netPath(e);
    const q = (e.q || []).slice(0, 10).map((k) => String(k).replace(/=.*$/, '').replace(/[^\w-]/g, '').slice(0, 30)).filter(Boolean);
    const k = p + '?' + q.join('&');
    if (!seen.has(k)) { seen.add(k); out.push(Object.assign({ p, st: e.st }, q.length ? { q } : {})); }
  }
  return out;
};
// כתובת הטופס: כל מקטע עם ספרה (או ארוך) → {id}, ערכי פרמטרים → {v}; "new" / "edit" נשארים
function idHash(h) {
  const m = /^#(\/[^?]*)(\?.*)?$/.exec(String(h || ''));
  if (!m) return h ? '#/{?}' : '';
  const p = m[1].split('/').map((x) => (/\d/.test(x) || x.length > 24 ? '{id}' : x.replace(/[^\w-]/g, '').slice(0, 30))).join('/');
  const q = m[2] ? '?' + m[2].slice(1).split('&').map((kv) => kv.split('=')[0].replace(/[^\w-]/g, '').slice(0, 20) + '={v}').join('&') : '';
  return ('#' + p + q).slice(0, 80);
}
// טבלאות / בורר פריטים → רק כותרות, תוויות כפתורים (ובהוספה – תווית / placeholder), דרך הניקוי הכללי
const pickOut = (P, edit) => (Array.isArray(P) ? P : []).slice(0, 10).map((p) => Object.assign({ kind: String((p && p.kind) || '?').slice(0, 8), heads: ((p && p.heads) || []).slice(0, 20).map((t) => (edit ? S.promoHead(t, true) : S.promoRaw(t))), btns: ((p && p.btns) || []).slice(0, 10).map(S.promoRaw) },
  !edit && p.lbl ? { lbl: S.promoRaw(p.lbl) } : {}, !edit && p.ph ? { ph: S.promoRaw(p.ph) } : {}, !edit && p.ms ? { ms: true } : {}));
// השוואת שדות בין הטופס הבסיסי לטופס אחרי בחירת סוג: בלי סדר ובלי האפשרויות (רשימה שלא נפתחה שוב – skipOpen)
const FKEY = (x) => [x.kind, x.lbl, x.name, x.id].join('|');
const FCMP_SKIP = new Set(['ord', 'n', 'opts', 'optsHidden', 'opened', 'closed', 'async']);
const fCmp = (x) => JSON.stringify(Object.keys(x).filter((k) => !FCMP_SKIP.has(k)).sort().map((k) => [k, x[k]]));
const fName = (x) => x.lbl || x.near || x.name || x.id || '?';
async function promoForms(tab, hash) {
  const out = { form: null, edit: null, alarm: false };
  const fault = (k) => !!(self.__cxTest && self.__cxTest.fault === k); // בדיקות בלבד (Playwright): תקלה מדומה אחרי הלחיצה
  const peek = async () => { await guardBo(tab); const r = await inIso(tab, prmRowsIn, [GUARD]).catch(() => null); if (r && r.wrong) throw wrongPage(); return r || { n: -1, total: null, pager: false, h: '', modal: false }; };
  const onList = (r) => !r.modal && r.h === hash;
  // מספר השורות (והמספר הכולל אם מוצג) – רק במסך הרשימה בלי חלון פתוח, אחרי שתי קריאות זהות (הטבלה סיימה להיטען); אחרת n = -1
  const rows = async (ms) => {
    const end = Date.now() + (ms || 10e3);
    let last = null;
    for (;;) {
      const r = await peek();
      const k = onList(r) && r.n >= 0 ? r.n + '|' + r.total : null;
      if (k != null && k === last) return { n: r.n, total: r.total, pager: !!r.pager };
      last = k;
      if (Date.now() > end) return k == null ? { n: -1, total: null, pager: false } : { n: r.n, total: r.total, pager: !!r.pager };
      await sleep(700);
    }
  };
  // pre: לפני טעינה מחדש – בדיקת בקשות הכתיבה שנשלחו במעבר (אחרי הטעינה היומן שבדף מתאפס)
  const leave = async (pre) => {
    if (fault('leave')) throw P.err('timeout', 'test fault (leave)');
    await navTo(tab, hash, false, 2000);
    if (onList(await peek())) return 'nav';
    if (pre) await pre();
    // הטופס עדיין פתוח (חלון על הרשימה / הכתובת לא השתנתה): טעינה מחדש של דף המבצעים – בלי ללחוץ
    if ((await peek()).h !== hash) await navTo(tab, hash, true, 2000);
    await guardBo(tab);
    await chrome.tabs.reload(tab);
    await waitLoaded(tab);
    await guardBo(tab);
    return onList(await peek()) ? 'reload' : 'stuck';
  };
  const elOut = (e) => (e ? Object.assign({ tag: String(e.tag || '').slice(0, 10), css: String(e.css || '').replace(/\d/g, '?').slice(0, 120) }, e.h ? { h: idHash(e.h) } : {}, e.t ? { t: S.promoText(e.t) } : {}, e.where ? { where: e.where } : {}, e.by ? { by: e.by } : {}, e.n > 1 ? { n: e.n } : {}) : undefined);
  const one = async (which, clickIn) => {
    const rec = { st: 'ok' }, edit = which === 'edit';
    // fresh: דרך #/ – הרשימה נטענת מחדש גם כשכבר היינו בה (ספירה מעודכנת)
    if (!(await navTo(tab, hash, true, 2000))) return Object.assign(rec, { st: 'not-found', what: 'list' });
    const b0 = await rows(10e3);
    rec.before = b0.n;
    if (b0.n < 0) return Object.assign(rec, { st: 'not-found', what: 'list' });
    if (b0.total != null) rec.totalBefore = b0.total;
    else if (b0.pager || [10, 15, 20, 25, 30, 50, 100].includes(b0.n)) rec.countPartial = true; // עמוד מלא / מחלק עמודים בלי מספר כולל – שורה חדשה בעמוד אחר לא תיראה
    if (which === 'add' && !out.list) {
      const l = await inIso(tab, prmListIn, [GUARD]).catch(() => null);
      if (l && l.wrong) throw wrongPage();
      if (l) out.list = S.promoList(l);
    }
    // יומן הרשת: מה כבר נרשם לפני הלחיצה (רק במצב היכרות; ריק אחרת)
    await inMain(tab, () => window.__cxHook && window.__cxHook.discover(true)).catch(() => {});
    const m0 = await netLog(tab);
    // תיקון בודק 0.1.29: כל בקשת כתיבה (לא GET) לאותו מקור מאז הלחיצה ועד היציאה – אזעקה ועצירה
    const netCheck = async (m1) => {
      if (!m0) return false;
      const E = netSince(m1 || (await netLog(tab)), m0);
      if (!E) { rec.netLost = true; return true; }
      const w = netWrites(E);
      if (w.length) { rec.netWrite = w; return true; }
      return false;
    };
    // 0.1.30: מבנה המבצע הקיים – רק מה שייטען מעכשיו (טופס העריכה)
    if (edit) await inMain(tab, () => window.__cxHook && window.__cxHook.schemaReset && window.__cxHook.schemaReset()).catch(() => {});
    await guardBo(tab);
    const c = await inIso(tab, clickIn, [GUARD]).catch(() => null);
    if (c && c.wrong) throw wrongPage();
    if (c && c.cands) rec.cands = c.cands.map(S.promoIcon); // 0.1.29: מועמדי "עריכה" בשורה הראשונה – לפני הלחיצה
    if (c && !c.found) return Object.assign(rec, { st: 'not-found', what: which });
    if (c) { rec.click = elOut(c.el); if (!c.done) return Object.assign(rec, { st: 'refused', err: String(c.err || '').slice(0, 20) }); }
    // מכאן ייתכן שנלחץ: הכול בתוך try/finally – תמיד יציאה בלי לחיצה וספירה חוזרת; תקלה כאן = אזעקה
    let postErr = null;
    try {
      if (!c) rec.st = 'unknown'; // הסקריפט נכשל (אולי אחרי הלחיצה) – לא יודעים אם נלחץ
      else {
        // הטופס: חלון עם שדות, או מסך אחר (הכתובת השתנתה) – עד 8 שניות, ועד 3 קריאות עד שיש שדות
        let f = null;
        for (const end = Date.now() + 8e3; ;) {
          await sleep(800);
          const r = await peek();
          if (r.modal || r.h !== hash) {
            for (let k = 0; k < 3; k++) {
              await sleep(800); await guardBo(tab);
              f = await inIso(tab, prmFormIn, [GUARD, { edit }]).catch(() => null);
              if (f && f.wrong) throw wrongPage();
              if (f && (f.fields || []).length) break;
            }
            break;
          }
          if (Date.now() > end) break;
        }
        if (fault('read')) throw P.err('timeout', 'test fault (read)');
        // כותרות בעריכה – רק המילים המבניות שבתחילתן (שם המבצע לא יוצא); כפתורים / כותרות – בלי ספרה, %, ₪ או "שקל"
        // 0.1.29: טקסטים גולמיים (promoRaw, עד 80 תווים, ניקוי כללי) – בהוספה ובעריכה; כותרות בעריכה – עדיין רק המילים המבניות (promoHead); בעריכה בלי ערכים
        const fo = { raw: true, edit };
        if (f) {
          Object.assign(rec, { kind: f.kind === 'modal' ? 'modal' : 'route', hash: idHash(f.hash), heads: (f.heads || []).map((t) => (edit ? S.promoHead(t, true) : S.promoRaw(t))), fields: (f.fields || []).map((x) => S.promoField(x, fo)), btns: (f.btns || []).map(S.promoRaw), icons: (f.icons || []).map((x) => (edit ? S.promoIconEdit(x) : S.promoIcon(x))), tips: (f.tips || []).map(S.promoRaw) }, typeof f.dataN === 'number' && f.dataN > 0 ? { dataN: Math.min(f.dataN, 9999) } : {});
          if (!edit) rec.fRaw = f.fields || []; // לסבב סוגי המבצע (skipOpen) – לא יוצא לדוח
          // 0.1.30: טבלאות / רשימות בטופס – כותרות וכפתורים בלבד (בעריכה – בלי תווית ובלי בורר פריטים); בהוספה – גם רשימת סוגי המבצע (פתיחה לקריאה)
          const Pk = await inIso(tab, prmPickIn, [GUARD, { edit }]).catch(() => null);
          if (Pk && Pk.wrong) throw wrongPage();
          if (Pk) rec[edit ? 'data' : 'pickers'] = pickOut(Pk, edit);
          if (!edit) {
            const ty = await inIso(tab, prmTypesIn, [GUARD]).catch(() => null);
            if (ty && ty.wrong) throw wrongPage();
            if (ty) rec.typeSel = Object.assign({ found: !!ty.found }, ty.found ? { kind: String(ty.kind || '').slice(0, 12), opened: !!ty.opened, n: (ty.opts || []).length, opts: (ty.opts || []).slice(0, 12).map(S.promoRaw) } : {});
            if (ty && ty.found && ty.kind === 'multiselect') rec.typeOptsRaw = (ty.opts || []).slice(0, 8); // לבחירה לפי טקסט – לא יוצא לדוח
          } else {
            // מבנה המבצע הקיים (hook-main.js – צורה בלבד, בלי ערכים); מחכים עד 3 שניות לשתי הבקשות
            let sc = null;
            for (let k = 0; k < 6; k++) {
              sc = await inMain(tab, () => (window.__cxHook && window.__cxHook.schemas ? window.__cxHook.schemas() : null)).catch(() => null);
              if (sc && sc.promo && sc.barcodes) break;
              await sleep(500);
            }
            if (sc) rec.schema = S.promoSchema(sc);
          }
          const E1 = m0 ? netSince(await netLog(tab), m0) : null;
          if (E1) rec.net = netGets(E1);
          if (await netCheck()) throw P.err('net-write', 'non-GET request while the form is open');
          // לשוניות / מתגים (סוג המבצע): כל אחת – לחיצה אחת, ואז קריאת השדות הגלויים. אף פעם לא שמירה / ביטול / X / מחיקה (promoTabs: bad)
          const T = await inIso(tab, prmTabsIn, [GUARD, { edit }]).catch(() => null);
          if (T && T.wrong) throw wrongPage();
          if (T) {
            const key = (x) => [x.kind, x.lbl, x.name, x.id].join('|');
            const base = new Set(rec.fields.filter((x) => x.vis).map(key));
            const fh = (await peek()).h;
            rec.tabs = [];
            let nk = 0;
            for (const t of T.slice(0, 30)) {
              const tr = S.promoIcon(Object.assign({}, t, { sig: '' })); // sig – רק לזיהוי הלשונית בלחיצה, לא לדוח
              if (t.bad) { rec.tabs.push(Object.assign(tr, { st: 'skip' })); continue; }
              if (nk >= 12) { rec.tabs.push(Object.assign(tr, { st: 'limit' })); continue; } // עד 12 לחיצות
              nk++;
              await guardBo(tab);
              const k = await inIso(tab, prmTabIn, [GUARD, t.sig, { edit }]).catch(() => null);
              if (k && k.wrong) throw wrongPage();
              if (!k || !k.done) { rec.tabs.push(Object.assign(tr, { st: k ? (k.found ? String(k.err || 'refused').slice(0, 12) : 'gone') : 'err' })); if (!k) throw P.err('timeout', 'tab click'); continue; }
              await sleep(900);
              const r = await peek();
              if (r.h !== fh || (rec.kind === 'modal' && !r.modal)) { rec.tabs.push(Object.assign(tr, { st: 'left' })); break; } // הלשונית יצאה מהטופס – מפסיקים (היציאה הרגילה ב-finally)
              await guardBo(tab);
              const g = await inIso(tab, prmFormIn, [GUARD, { edit }]).catch(() => null);
              if (g && g.wrong) throw wrongPage();
              const F = ((g && g.fields) || []).map((x) => S.promoField(x, fo)).filter((x) => x.vis);
              if (await netCheck()) { rec.tabs.push(Object.assign(tr, { st: 'net-write' })); throw P.err('net-write', 'non-GET request after a tab click'); }
              // added – רק בהוספה: בעריכה ההשוואה למצב ההתחלתי מגלה את סוג המבצע הנוכחי
              rec.tabs.push(Object.assign(tr, { st: 'ok', fields: F }, edit ? {} : { added: F.filter((x) => !base.has(key(x))).map((x) => x.lbl || x.near || x.name || '?') }));
            }
          }
        } else rec.st = 'no-form';
      }
    } catch (e) {
      postErr = e; rec.st = 'err'; rec.err = { code: e.code || 'fail', msg: String(e.message || '').slice(0, 120) };
    } finally {
      // לפני היציאה (הטופס עדיין פתוח): בדיקה אחרונה של בקשות הכתיבה
      const chk = async () => { if (!rec.netWrite && !rec.netLost) { try { if (await netCheck()) rec.netAlarm = true; } catch (e) { rec.netLost = true; } } };
      await chk();
      try {
        rec.leave = await leave(chk);
        const a = rec.leave === 'stuck' ? { n: -1, total: null } : await rows(10e3);
        rec.after = a.n;
        if (a.total != null) rec.totalAfter = a.total;
      } catch (e) {
        rec.leave = 'err'; rec.after = -1; rec.leaveErr = String(e.code || 'fail').slice(0, 30);
        if (e.code === 'wrong-page' && !postErr) postErr = e;
      }
      // תיקון בודק 0.1.30: בדיקה נוספת אחרי היציאה והספירה (למשל שמירת טיוטה כשעוזבים את הטופס). אחרי טעינה מחדש היומן אופס – נבדק ב-pre לפני הטעינה
      if (rec.leave === 'nav') await chk();
    }
    if (rec.netWrite || rec.netLost) rec.netAlarm = true;
    rec.alarm = !!rec.netAlarm || rec.after !== rec.before || (rec.totalBefore != null && rec.totalAfter !== rec.totalBefore) || ['unknown', 'err'].includes(rec.st) || ['stuck', 'err'].includes(rec.leave);
    if (postErr && postErr.code === 'wrong-page') throw postErr;
    return rec;
  };
  // 0.1.30: סבב סוגי המבצע – רק בטופס ההוספה (מסך, כתובת שמסתיימת ב-/new). לכל סוג: ספירה ברשימה, מעבר לכתובת הטופס, בחירה אחת ב-#promotionTypeId,
  // קריאת השדות (רשימות שכבר נקראו – בלי פתיחה חוזרת), טבלאות / בורר פריטים, בדיקת בקשות כתיבה, יציאה בלי לחיצה וספירה חוזרת. כל שינוי / תקלה → אזעקה ועצירה
  const typesRound = async (F) => {
    const fh = F.hash, opts = (F.typeOptsRaw || []).slice(0, 8), RES = [];
    const base = new Map((F.fields || []).filter((x) => x.vis).map((x) => [FKEY(x), fCmp(x)]));
    const baseLbl = new Map((F.fields || []).filter((x) => x.vis).map((x) => [FKEY(x), fName(x)]));
    const skipOpen = (F.fRaw || []).filter((x) => x && (x.kind === 'multiselect' || x.kind === 'vselect') && x.sg).map((x) => x.sg);
    let alarm = false, mNext = null; // mNext: היומן מהבדיקה שאחרי היציאה מהסוג הקודם – הבדיקה של הסוג הבא מתחילה ממנו (בלי פער בזמן הספירה)
    for (let i = 0; i < opts.length && !alarm; i++) {
      const tr = { i: i + 1, label: S.promoRaw(opts[i]).slice(0, 40) }, t0 = Date.now();
      RES.push(tr);
      const b = await rows(10e3);
      if (b.n < 0) { tr.st = 'not-found'; tr.what = 'list'; break; }
      await inMain(tab, () => window.__cxHook && window.__cxHook.discover(true)).catch(() => {});
      const m0 = mNext || (await netLog(tab));
      mNext = null;
      const writes = async (m1) => { if (!m0) return false; const E = netSince(m1 || (await netLog(tab)), m0); if (!E) { tr.netLost = true; return true; } const w = netWrites(E); if (w.length) { tr.netWrite = w; return true; } return false; };
      let postErr = null;
      try {
        if (!(await navTo(tab, fh, false, 1200))) throw P.err('timeout', 'form hash');
        let k = null;
        for (;;) {
          await guardBo(tab);
          k = await inIso(tab, prmTypeIn, [GUARD, fh, i, opts[i]]).catch(() => null);
          if (k && k.wrong) throw wrongPage();
          if (!k || k.found || Date.now() - t0 > 12e3) break;
          await sleep(600);
        }
        if (!k) { tr.st = 'unknown'; throw P.err('timeout', 'type pick'); } // הסקריפט נכשל – לא יודעים אם נבחר
        if (!k.found) tr.st = 'no-form';
        else if (!k.done) tr.st = String(k.err || 'refused').slice(0, 12);
        else {
          await sleep(900);
          await guardBo(tab);
          const g = await inIso(tab, prmFormIn, [GUARD, { edit: false, skipOpen }]).catch(() => null);
          if (g && g.wrong) throw wrongPage();
          const raw = (g && g.fields) || [];
          const Fs = raw.map((x) => { const o = S.promoField(x, { raw: true, edit: false }); if (x.skipped) { for (const q of ['n', 'opts', 'optsHidden', 'async']) delete o[q]; } return o; }).filter((x) => x.vis);
          const now = new Set(Fs.map(FKEY));
          tr.fields = Fs.filter((x) => base.get(FKEY(x)) !== fCmp(x)).slice(0, 40);
          tr.added = Fs.filter((x) => !base.has(FKEY(x))).map(fName);
          tr.removed = [...base.keys()].filter((q) => !now.has(q)).map((q) => baseLbl.get(q));
          const Pk = await inIso(tab, prmPickIn, [GUARD, { edit: false }]).catch(() => null);
          if (Pk && Pk.wrong) throw wrongPage();
          if (Pk) tr.pickers = pickOut(Pk, false);
          tr.st = g ? 'ok' : 'no-read';
          if (Date.now() - t0 > 12e3) tr.slow = true;
        }
        if (await writes()) { tr.st = 'net-write'; throw P.err('net-write', 'non-GET request after a type selection'); }
      } catch (e) {
        postErr = e; if (tr.st !== 'net-write' && tr.st !== 'unknown') tr.st = 'err'; tr.err = { code: e.code || 'fail', msg: String(e.message || '').slice(0, 120) };
      } finally {
        const chk = async () => { if (!tr.netWrite && !tr.netLost) { try { if (await writes()) tr.netAlarm = true; } catch (e) { tr.netLost = true; } } };
        await chk();
        try {
          tr.leave = await leave(chk);
          const a = tr.leave === 'stuck' ? { n: -1, total: null } : await rows(10e3);
          if (a.n !== b.n || (b.total != null && a.total !== b.total)) Object.assign(tr, { before: b.n, after: a.n }, b.total != null ? { totalBefore: b.total, totalAfter: a.total } : {});
          else tr.cnt = a.n;
        } catch (e) {
          tr.leave = 'err'; tr.after = -1; tr.leaveErr = String(e.code || 'fail').slice(0, 30);
          if (e.code === 'wrong-page' && !postErr) postErr = e;
        }
        // תיקון בודק 0.1.30: בדיקה נוספת אחרי היציאה והספירה – לכל סוג, גם האחרון
        if (tr.leave === 'nav' && !tr.netWrite && !tr.netLost) {
          try { const m1 = await netLog(tab); if (await writes(m1)) tr.netAlarm = true; else if (m0) mNext = m1; } catch (e) { tr.netLost = true; }
        }
      }
      if (tr.netWrite || tr.netLost) tr.netAlarm = true;
      tr.alarm = !!tr.netAlarm || tr.after !== undefined || ['unknown', 'err'].includes(tr.st) || ['stuck', 'err'].includes(tr.leave);
      if (!tr.alarm) delete tr.alarm;
      if (postErr && postErr.code === 'wrong-page') throw postErr;
      alarm = !!tr.alarm;
    }
    return { types: RES, alarm };
  };
  try {
    out.form = await one('add', prmAddIn);
    out.alarm = !!out.form.alarm;
    const typeOpts = out.form.typeOptsRaw, fRaw = out.form.fRaw;
    delete out.form.typeOptsRaw; delete out.form.fRaw;
    if (out.alarm || !['ok', 'no-form'].includes(out.form.st)) { out.edit = { st: 'stopped' }; return out; }
    // סוגי המבצע: רק טופס הוספה כמסך (#/.../new), רק כשנמצאה רשימת vue-multiselect עם אפשרויות
    const fh = out.form.hash;
    if (out.form.st === 'ok' && out.form.kind === 'route' && HASH_RE.test(fh || '') && /^#\/[\w/-]+\/new$/.test(fh) && Array.isArray(typeOpts) && typeOpts.length) {
      const R = await typesRound({ hash: fh, typeOptsRaw: typeOpts, fields: out.form.fields, fRaw });
      out.form.types = R.types;
      if (R.alarm) { out.form.typesAlarm = true; out.form.alarm = true; out.alarm = true; out.edit = { st: 'stopped' }; return out; }
    } else if (out.form.typeSel && out.form.typeSel.found) out.form.types = [{ st: 'skip', why: out.form.kind === 'route' ? 'hash' : 'modal' }];
    out.edit = await one('edit', prmEditIn);
    out.alarm = !!out.edit.alarm;
  } catch (e) {
    // תקלה לפני לחיצה (מעבר מסך, ספירה) – בלי אזעקה, עוצרים
    if (e.code === 'wrong-page') throw e;
    const err = { code: e.code || 'fail', msg: String(e.message || '').slice(0, 120) };
    if (!out.form) out.form = { st: 'err', err }; else if (!out.edit) out.edit = { st: 'err', err };
    if (!out.edit) out.edit = { st: 'stopped' };
  }
  return out;
}
// ---------- 0.1.33: ערכי המבצעים הפעילים בכספית (היכרות, קריאה בלבד – לייבוא מבצעים מכספית לאפליקציה בשלב 3) ----------
// רק מ-runDisc (דף promos עם vals:true) – לעולם לא בסנכרון / במוצרים / בהעברת המבצעים. מרשימת המבצעים (ag-grid):
// (1) מזהי המבצעים מהעמודה "מזהה" בכל העמודים – הלחיצה היחידה היא "הבא" של מחלק העמודים (selectors.js pvNext), עד PV_PAGES עמודים ו-PV_MAX מבצעים;
// (2) לכל מבצע שלא מסומן "לא פעיל" ברשימה – GET /bo/promotions/{id} (ולמבצע פעיל גם /get_barcodes) מתוך הדף, עם ההרשאה של הדף (hook-main.js promoGet – GET בלבד);
// (3) אם הקריאה הישירה נכשלת 3 פעמים בלי אף הצלחה – גיבוי: מעבר לכתובת העריכה #/.../{id}/edit (בלי לחיצה, בלי הקלדה) ולכידת התשובה שהדף עצמו טוען
//     (hook-main.js vals), עד PV_EDIT_MAX מבצעים, וחזרה לרשימה בין מבצע למבצע.
// כל התשובות עוברות רשימה לבנה (sanitize.js promoVal / pvAdd): ערכי מבצע בלבד; לקוחות / אנשים – רק מזהה; מפתח לא מוכר – רק שם וסוג.
// בטיחות: יומן הרשת של הדף מתחילת הסבב – כל בקשה לאותו מקור שאינה GET / HEAD → אזעקה ועצירה; המספר הכולל של הרשימה לפני ואחרי – שינוי → אזעקה;
// בסוף (try/finally) תמיד חזרה לרשימה (עמוד 1, דרך #/). תקציב זמן PV_MS לכל הסבב
// 0.1.35: בכספית האמיתית 81 מבצעים, 19 בעמוד (5 עמודים) → עד 150 מבצעים, 12 עמודים, 6 דקות
const PV_MAX = 150, PV_MS = 6 * 60e3, PV_PAGES = 12, PV_EDIT_MAX = 30, PV_BYTES = 700 * 1024;
const PV_ON = new Set(['כן', 'פעיל', 'true', 'v', '✓', '✔', '1']), PV_OFF = new Set(['לא', 'לא פעיל', 'false', 'x', '✗', '✘', '0']);
const pvRowsIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.pvRows(document); };
const pvNextIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.pvNext(document); };
const pvPrevIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.pvNext(document, 'prev'); }; // 0.1.57: רק ref=btPrevious
const pvLastIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.pvScrollLast(document); };
const pvVpIn = (guard) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.pvVpDiag(document); };
const pvScrollIn = (guard, f) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X.pvScroll(document, f); };
const pvGet = (tab, id, w) => inMain(tab, (i, k) => (window.__cxHook && window.__cxHook.promoGet ? window.__cxHook.promoGet(i, k) : { st: 0, err: 'no-hook' }), [id, w]).catch(() => ({ st: 0, err: 'script' }));
const pvCap = (tab) => inMain(tab, () => (window.__cxHook && window.__cxHook.vals ? window.__cxHook.vals() : null)).catch(() => null);
const pvValsOn = (tab, on) => inMain(tab, (o) => !!(window.__cxHook && window.__cxHook.valsOn && window.__cxHook.valsOn(o)), [on]).catch(() => false);
const pvDom = (a) => (!a ? null : a.cb !== undefined ? !!a.cb : a.t && PV_ON.has(a.t) ? true : a.t && PV_OFF.has(a.t) ? false : null);
const pvShape = (a) => (!a ? '-' : a.cb !== undefined ? 'cb:' + !!a.cb : a.t !== undefined ? 't:' + a.t : a.ic ? 'ic:' + a.ic : '?');
// 0.1.58: o = { sync:true, dl, add(id, j, bc, dom) } – ייבוא המבצעים (promoSync): אותה קריאה (כל העמודים, GET בלבד, אזעקה), אבל התשובה הגולמית
//   עוברת ל-add (שם היא מומרת לחוזה – lib/pin.js) במקום לדוח ההיכרות; גם "לא פעיל" ברשימה נקרא (מבצע שיובא קודם מתעדכן לכבוי);
//   בלי גיבוי מטופס העריכה; תקציב הזמן עד dl; out.ids – כל המזהים ברשימה
async function promoVals(tab, hash, o) {
  const sync = !!(o && o.sync);
  const t0 = Date.now(), acc = S.pvAcc();
  const out = { st: 'ok', via: 'fetch', n: { list: 0, ok: 0, off: 0, fail: 0, bc: 0, bcFail: 0, bad: 0 }, errs: {}, diag: [], act: {}, pages: 0 };
  const fault = (k) => !!(self.__cxTest && self.__cxTest.fault === k); // בדיקות בלבד
  const left = () => (sync && o.dl ? o.dl : t0 + PV_MS) - Date.now();
  const err1 = (k) => { out.errs[k] = (out.errs[k] || 0) + 1; };
  const read = async () => { await guardBo(tab); const r = await inIso(tab, pvRowsIn, [GUARD]).catch(() => null); if (r && r.wrong) throw wrongPage(); return r; };
  const sig = (r) => r.rows.map((x) => x.id).join(',') + '|' + JSON.stringify(r.sum);
  // שתי קריאות זהות ברצף (הרשימה סיימה להיטען); cond – תנאי נוסף (עמוד חדש). null = לא הגיע
  const stable = async (ms, cond) => {
    const end = Date.now() + ms;
    let last = null, r = null;
    for (;;) {
      r = await read();
      const k = r && r.idCol && r.h === hash && !r.modal && (!cond || cond(r)) ? sig(r) : null;
      if (k != null && k === last) return r;
      last = k;
      if (Date.now() > end) return k != null ? r : cond ? null : r;
      await sleep(700);
    }
  };
  let m0 = null, alarm = false, r = null, postErr = null, listed = false;
  const writes = async () => {
    if (out.netWrite || out.netLost) return true;
    const E = m0 ? netSince(await netLog(tab), m0) : null;
    if (!E) { out.netLost = true; return true; }
    const w = netWrites(E);
    if (w.length) { out.netWrite = w; return true; }
    return false;
  };
  if (!(await navTo(tab, hash, true, 2000))) return Object.assign(out, { st: 'not-found', what: 'list' });
  await inMain(tab, () => window.__cxHook && window.__cxHook.discover(true)).catch(() => {});
  m0 = await netLog(tab);
  try {
    r = await stable(10e3);
    body: {
    if (!r || !r.idCol) { Object.assign(out, { st: 'not-found', what: r ? 'id-col' : 'list' }); break body; }
    listed = true;
    out.totalBefore = r.sum.total;
    out.actCol = !!r.actCol;
    const ids = new Map();
    // 1) המזהים מכל העמודים
    for (;;) {
      out.pages++;
      let R = r.rows.slice();
      const exp = r.sum.first != null && r.sum.last != null ? r.sum.last - r.sum.first + 1 : null;
      if (exp != null && R.length < exp) {
        // ag-grid מצייר רק שורות קרובות לחלון – גלילה בגוף הרשימה (בלי לחיצה) ואיחוד
        for (const f of [0.25, 0.5, 0.75, 1]) {
          if ((await inIso(tab, pvScrollIn, [GUARD, f]).catch(() => null)) !== true) break;
          await sleep(500);
          const q = await read();
          if (q && q.rows) for (const x of q.rows) if (!R.some((y) => y.id === x.id)) R.push(x);
        }
        // 0.1.40: עדיין חסר – גוללים אל השורה האחרונה שצוירה, שוב ושוב, עד שאין שורות חדשות (עד 12 פעמים)
        let got0 = -1;
        for (let i = 0; i < 12 && R.length < exp && R.length !== got0; i++) {
          got0 = R.length;
          const li = await inIso(tab, pvLastIn, [GUARD]).catch(() => null);
          if (li == null || (li && li.wrong)) break;
          await sleep(500);
          const q = await read();
          if (q && q.rows) for (const x of q.rows) if (!R.some((y) => y.id === x.id)) R.push(x);
        }
        await inIso(tab, pvScrollIn, [GUARD, 0]).catch(() => null);
        if (R.length < exp) {
          out.partial = (out.partial || 0) + 1;
          if (!out.vpd) { const v = await inIso(tab, pvVpIn, [GUARD]).catch(() => null); if (v && !v.wrong) out.vpd = Object.assign({ exp, got: R.length }, v); }
        }
      }
      out.n.bad += r.bad || 0;
      for (const x of R) {
        if (ids.has(x.id)) continue;
        if (ids.size >= PV_MAX) { out.more = true; break; }
        ids.set(x.id, x.a);
        const k = pvShape(x.a); if (Object.keys(out.act).length < 10 || out.act[k]) out.act[k] = (out.act[k] || 0) + 1;
      }
      if (out.more) break;
      const s0 = r.sum;
      if ((s0.total != null && s0.last != null && s0.last >= s0.total) || (s0.page != null && s0.pages != null && s0.page >= s0.pages)) break;
      if (out.pages >= PV_PAGES) { out.more = true; break; }
      if (left() < 60e3) { out.timeUp = 'list'; break; }
      await guardBo(tab);
      const k = await inIso(tab, pvNextIn, [GUARD]).catch(() => null);
      if (k && k.wrong) throw wrongPage();
      if (!k || !k.done) { if (s0.total != null || (k && k.found)) { out.pageErr = k ? (k.found ? String(k.err || 'refused').slice(0, 12) : 'not-found') : 'err'; if (k && k.pd) out.pd = k.pd; } break; }
      const ids0 = r.rows.map((x) => x.id).join(',');
      r = await stable(10e3, (q) => q.rows.map((x) => x.id).join(',') !== ids0 && (s0.first == null || q.sum.first !== s0.first));
      if (await writes()) { alarm = true; throw P.err('net-write', 'non-GET request while paging the promotions list'); }
      if (!r) { out.pageErr = 'stuck'; break; }
    }
    if (await writes()) { alarm = true; throw P.err('net-write', 'non-GET request while reading the promotions list'); }
    const list = [...ids.entries()];
    out.n.list = list.length;
    if (sync) out.ids = list.map((x) => x[0]);
    // 2) קריאה ישירה (GET בלבד) מתוך הדף
    let okAny = false, failRun = 0, bcOn = true, i = 0;
    for (; i < list.length; i++) {
      const [id, a] = list[i], dom = pvDom(a);
      if (left() < 5e3) { out.timeUp = 'fetch'; break; }
      if (dom === false && !sync) { acc.promos.push({ id: +id, ty: null, act: false, dom: true }); out.n.off++; continue; } // "לא פעיל" ברשימה – בלי בקשה
      const g = fault('fetch') ? { st: 401, ct: 'text/html', err: 'status' } : await pvGet(tab, id, 'promo');
      if (!g || g.j === undefined) {
        out.n.fail++; err1((g && g.err) || '?');
        if (out.diag.length < 3) out.diag.push(Object.assign({ st: +(g && g.st) || 0, err: String((g && g.err) || '?').slice(0, 12) }, g && g.ct ? { ct: S.promoRaw(g.ct).slice(0, 60) } : {}, g && g.sz ? { sz: g.sz } : {}));
        if (!okAny && ++failRun >= 3) { out.via = sync ? 'fail' : 'edit'; break; }
        continue;
      }
      okAny = true; failRun = 0;
      let bc;
      if (bcOn && S.pvActive(g.j) !== false) {
        const b = await pvGet(tab, id, 'barcodes');
        if (b && b.j !== undefined) { bc = b.j; out.n.bc++; } else { out.n.bcFail++; err1('bc-' + ((b && b.err) || '?')); if (!out.n.bc && out.n.bcFail >= 3) bcOn = false; }
      }
      // sync: cv – תשובה שלא הומרה (מזהה אחר / לא מבצע)
      if (sync) { if (o.add(id, g.j, bc, dom) === false) out.n.cv = (out.n.cv || 0) + 1; else out.n.ok++; } else {
        const rec = S.pvAdd(acc, id, g.j, bc, dom);
        if (rec.act === false) out.n.off++; else out.n.ok++;
      }
      if (i % 20 === 19 && (await writes())) { alarm = true; throw P.err('net-write', 'non-GET request while reading promotions'); }
    }
    if (out.timeUp === 'fetch') out.n.skip = list.length - i;
    // 3) גיבוי: טופס העריכה בכתובת ישירה – לכידת התשובה שהדף עצמו טוען (בלי לחיצה, בלי הקלדה, יציאה בלי שמירה)
    if (out.via === 'edit') {
      out.n.fail = 0;
      const base = hash.replace(/\/+$/, '');
      await pvValsOn(tab, true);
      let n = 0, okE = false, failE = 0;
      for (const [id, a] of list) {
        const dom = pvDom(a);
        if (dom === false) { if (!acc.promos.some((x) => String(x.id) === id)) { acc.promos.push({ id: +id, ty: null, act: false, dom: true }); out.n.off++; } continue; }
        if (n >= PV_EDIT_MAX) { out.more = true; break; }
        if (left() < 20e3) { out.timeUp = 'edit'; break; }
        n++;
        await pvCap(tab); // איפוס
        if (!(await navTo(tab, base + '/' + id + '/edit', false, 1200))) { err1('edit-hash'); break; }
        const cap = {};
        for (let k = 0; k < 12; k++) {
          const c = await pvCap(tab);
          if (c) Object.assign(cap, c);
          if (cap.promo && (cap.barcodes || k >= 6)) break;
          await sleep(500);
        }
        const cp = cap.promo && String(cap.promo.id) === id ? cap.promo : null;
        if (cp && cp.j !== undefined) {
          okE = true; failE = 0;
          const cb = cap.barcodes && String(cap.barcodes.id) === id && cap.barcodes.j !== undefined ? cap.barcodes.j : undefined;
          const rec = S.pvAdd(acc, id, cp.j, cb, dom);
          if (rec.act === false) out.n.off++; else { out.n.ok++; if (cb !== undefined) out.n.bc++; }
        } else {
          out.n.fail++; err1('edit-' + ((cp && cp.err) || (cap.promo ? 'id' : 'none')));
          if (out.diag.length < 6) out.diag.push(Object.assign({ via: 'edit', st: +(cap.promo && cap.promo.st) || 0 }, cap.promo && cap.promo.err ? { err: String(cap.promo.err).slice(0, 12) } : {}));
          if (!okE && ++failE >= 3) break;
        }
        if (await writes()) { alarm = true; throw P.err('net-write', 'non-GET request while an edit form was open'); }
        await navTo(tab, hash, false, 1000); // חזרה לרשימה בין מבצע למבצע (כדי שהטופס הבא ייטען מחדש)
      }
    }
    } // body
  } catch (e) {
    postErr = e;
    out.st = alarm ? 'net-write' : 'err';
    out.err = { code: e.code || 'fail', msg: String(e.message || '').slice(0, 120) };
  } finally {
    await pvValsOn(tab, false);
    try { if (await writes()) alarm = true; } catch (e) { out.netLost = true; alarm = true; }
    // בקשות של הדף עצמו לנתיבי המבצע (נתיב, סטטוס, סוג תוכן ושמות הכותרות – בלי ערכים): למה דוח 0.1.30 לא לכד את /bo/promotions/{id}
    try {
      const E = m0 ? netSince(await netLog(tab), m0) : null;
      const P0 = (E || []).filter((e) => e && e.o === 'same' && /^\/bo\/promotions\/\{n\}(\/get_barcodes)?$/.test(String(e.p || ''))).slice(0, 4);
      if (P0.length) out.pageReq = P0.map((e) => ({ m: String(e.m || '?').slice(0, 8), p: netPath(e), st: e.st, ct: S.promoRaw(e.ct || '').slice(0, 60), rh: (e.rh || []).slice(0, 20).map((h) => String(h).replace(/[^\w-]/g, '').slice(0, 40)), via: String(e.via || '').slice(0, 6) }));
    } catch (e) { /* אבחון בלבד */ }
    // תמיד: חזרה לרשימה (עמוד 1, דרך #/) וספירה חוזרת
    try {
      if (listed) {
        if (fault('leave')) throw P.err('timeout', 'test fault (leave)');
        await navTo(tab, hash, true, 2000);
        const a = await stable(10e3);
        out.leave = a && a.h === hash ? 'nav' : 'stuck';
        out.totalAfter = a ? a.sum.total : null;
        if (out.totalBefore != null && out.totalAfter !== out.totalBefore) alarm = true;
        if (out.leave !== 'nav') alarm = true;
      }
    } catch (e) {
      out.leave = 'err'; out.leaveErr = String(e.code || 'fail').slice(0, 30); alarm = true;
      if (e.code === 'wrong-page' && !postErr) postErr = e;
    }
  }
  Object.assign(out, { ms: Date.now() - t0, promos: acc.promos, schema: acc.schema, unk: acc.unk, drop: acc.drop });
  if (alarm || out.netWrite || out.netLost) out.alarm = true;
  if (postErr && postErr.code === 'wrong-page') throw postErr;
  return out;
}
async function runDisc() {
  if (busy) return { ok: false, code: 'busy' };
  busy = true;
  keepAlive(true);
  const S0 = await sel(), day = D.addDays(D.dayStr(Date.now(), (await sched()).tz), -1);
  // מסמכי הקפה (0.1.13): החודש הקודם המלא (לפי היום של אתמול באזור הזמן של העסק)
  const pm = (() => { const [y, m] = day.split('-').map(Number), py = m === 1 ? y - 1 : y, pmn = m === 1 ? 12 : m - 1, mm = String(pmn).padStart(2, '0'); return { from: `${py}-${mm}-01`, to: D.addDays(`${y}-${String(m).padStart(2, '0')}-01`, -1) }; })();
  const rep = { v: 1, kind: 'disc', ver: VER, sel: S0.v, at: new Date().toISOString(), ua: (/Chrome\/(\d+)/.exec(navigator.userAgent) || [])[1] || '', pages: [], files: [], net: [] };
  let tab, brUsed = false, promoAt = null, pvOut = null;
  try {
    await set({ discSt: { st: 'run', at: Date.now() } });
    tab = await ownTab(true);
    await waitLoaded(tab);
    await ensurePage(tab);
    await inMain(tab, () => window.__cxHook && window.__cxHook.discover(true));
    if (await isLoginTab(tab)) { rep.login = true; throw P.err('needs-login'); }
    await guardBo(tab);
    // 0.1.13 (תיקון בודק): אם ריצה קודמת נקטעה בסניף אחר – מחזירים ליהודה הנשיא לפני שקוראים משהו; לא הצליח → branch-restore, עוצרים
    brUsed = true;
    await brHome(tab);
    rep.brStart = 'ok';
    // קישורי התפריט – גם אם הניווט למסך מסוים ייכשל, לומדים מהם את הכתובות
    const heads = [...new Set((S0.disc || []).flatMap((p) => (Array.isArray(p.menu) ? p.menu : [])).map(String))];
    const mr = await inIso(tab, menuIn, [heads, 200, GUARD]);
    if (mr && mr.wrong) throw wrongPage();
    const links = (mr && mr.links) || [];
    rep.menu = links.map((l) => Object.assign({ t: l.t, h: l.h.replace(/\d+/g, '{n}') }, l.u ? { u: l.u } : {}, l.bad ? { bad: true } : {}));
    // findAll (0.1.12, דוחות אמצעי תשלום): רק קישורים שנחשפו תחת כותרות התפריט של הדף (menu: "דוחות" / "קופות"), בלי מילה אסורה / "הגדר" / "ייבוא",
    // שהטקסט שלהם כולל ביטוי דוח מפורש (U.menuAll) → דף משלו (hash מהקישור), עד max. מסך שכבר בהגדרה – לא שוב. בלי אף קישור – שורה אחת not-found
    const known = (S0.disc || []).map((p) => p.hash).filter(Boolean), pages = [];
    for (const pg of S0.disc || []) {
      if (!Array.isArray(pg.findAll)) { pages.push(pg); continue; }
      const L = U.menuAll(links, pg.findAll, pg.menu, known, +pg.max || 8, HASH_RE);
      L.forEach((ln, k) => { known.push(ln.h); pages.push(Object.assign({}, pg, { findAll: undefined, name: pg.name + '-' + (k + 1), hash: ln.h, src: ln.t })); });
      if (!L.length) pages.push({ name: pg.name, none: true, find: pg.findAll.join(',') });
    }
    rep.branch = { picks: [], store: [], pages: 0 };
    for (const pg of pages) {
      if (pg.none) { rep.pages.push({ name: pg.name, ok: false, nav: 'not-found', find: String(pg.find).slice(0, 120) }); continue; }
      // מסך בלי hash קבוע (למשל נוכחות תחת "עובדים"): הכתובת מקישור התפריט לפי הטקסט. רק #/... בתוך /bo (navTo + guardBo)
      // find: מחרוזת או רשימה לפי סדר עדיפות (0.1.12 מבצעים: רק "מבצעים" מדויק). רק התאמה מדויקת ולא קישור bad (U.menuPick); הקישור – גם ל-{hash} של הזרימה
      let l = null;
      if (pg.find) {
        l = (Array.isArray(pg.find) ? pg.find : [pg.find]).map((f) => U.menuPick(links, f)).find(Boolean) || null;
        if (!l || !(await navTo(tab, l.h, false, 3000))) { rep.pages.push({ name: pg.name, ok: false, nav: l ? 'bad-hash' : 'not-found', find: String(pg.find).slice(0, 40) }); continue; }
      } else if (pg.hash) await navTo(tab, pg.hash, false, 3000);
      await guardBo(tab);
      // בחירת סניף (0.1.12): בכל מסך, לפני כל צעד – רק קריאה (בלי select, בלי click, בלי פוקוס על הפקד)
      await branchAdd(tab, rep.branch, pg, S0.branch);
      if (pg.vals && !promoAt && (l || pg.hash)) promoAt = l ? l.h : pg.hash; // 0.1.33: ערכי המבצעים (vals) – גם מדף בלי זרימה (הסבב עצמו רץ אחרי כל הדפים)
      if (!pg.flow) {
        // מסך לקריאה בלבד: בלי צעדים ובלי שום לחיצה – רק פקדים, כותרות טבלה, כתובת וכותרת
        if (pg.priv) await privNet(tab);
        // imp (0.1.12, מסך הייבוא): בלי שום לחיצה, בלי בחירת סוג ובלי קובץ – רק קריאה
        const r = (await inIso(tab, roIn, [GUARD, !!pg.btn, !!pg.priv, !!pg.imp && !pg.priv])) || {};
        if (r.wrong) throw wrongPage();
        await guardBo(tab);
        // priv (לקוחות הקפה, 0.1.11): בלי כותרת הדף, כתובת בלי מזהים, כותרות טבלה רק מהרשימה הלבנה
        if (pg.priv) rep.pages.push({ name: pg.name, ok: true, ro: true, priv: true, hash: privHash(r.hash).replace(/\d+/g, '{n}').slice(0, 80), controls: r.controls || [], heads: privHeads(r.heads) });
        else rep.pages.push(Object.assign({ name: pg.name, ok: true, ro: true, hash: String(r.hash || '').replace(/\d+/g, '{n}').slice(0, 80), title: String(r.title || '').slice(0, 60), controls: r.controls || [], heads: r.heads || [] }, r.scr ? { scr: r.scr } : {}));
        continue;
      }
      // מסמכי הקפה (0.1.13): חלון שגיאה שכספית הקפיצה – הטקסט, וסגירה ב"אישור", לפני הצעדים
      const dlg = pg.docs ? await dlgClose(tab, 3000) : null;
      // היכרות v2: פותחים רשימות / לוח שנה רק כדי לראות אותם (בלי לבחור), לפני הצעדים
      const pk = [];
      for (const p of Array.isArray(pg.peek) ? pg.peek : []) { await guardBo(tab); const r = await inIso(tab, peekIn, [p, GUARD]); if (r && r.wrong) throw wrongPage(); pk.push(Object.assign({ name: String(p.name || '') }, r || {})); }
      const nonce = U.rid('n') + U.rid('');
      const got = waitFile(nonce, tab, 120e3);
      got.catch(() => {});
      await arm(tab, nonce);
      if (pg.priv) await privNet(tab);
      // hash: למסך עם hash קבוע – צעד עם at "{hash}" (hkExport) רץ רק אם באמת הגענו למסך
      const probe = await runFlow(tab, pg.flow, { day, from: pm.from, to: pm.to, hash: pg.hash || (l && l.h) || '' }, null, true).catch((e) => ({ ok: false, err: String(e.message || e) }));
      // priv (0.1.11): מהרכיב שנמצא / נחסם – רק תגית ו-css, בלי הטקסט (למשל "יצוא לאקסל – כרטסת <שם לקוח>")
      const elOf = (e) => (e && pg.priv ? { tag: e.tag, css: String(e.css || '').replace(/\d/g, '?') } : e);
      const page = { name: pg.name, flow: pg.flow, probe: (probe.steps || []).map((x) => ({ i: x.i, op: x.op, found: x.found, done: x.done, el: elOf(x.el), err: x.err })), ok: !!probe.ok };
      if (pk.length) page.peek = pk;
      if (pg.docs) {
        // אחרי "הצג" (אם נלחץ): טבלאות / הודעות, ושוב חלון שגיאה אם קפץ
        const t = await docRows(tab, 10e3);
        const dlg2 = await dlgClose(tab, 0);
        // 0.1.13 (תיקון בודק): בדף priv – מחלון השגיאה ומההודעות רק סיווג (err / nodata), בלי הטקסט (עלול לכלול שם לקוח)
        const cls = (t) => (/אין נתונים|אין תוצאות|לא נמצא|no data/i.test(t) ? 'nodata' : 'err');
        if (pg.priv) { dlg2.forEach((x, i) => { dlg2[i] = { k: cls(x.t), closed: x.closed }; }); (dlg || []).forEach((x, i) => { dlg[i] = { k: cls(x.t), closed: x.closed }; }); t.msgs = t.msgs.map(cls); }
        page.docs = { month: pm.to.slice(5, 7) + '/' + pm.to.slice(0, 4), d1: +pm.from.slice(8), d2: +pm.to.slice(8), dlg: (dlg || []).concat(dlg2), show: (probe.steps || []).filter((x) => x.op === 'click' && !(S0.flows[pg.flow][x.i] || {}).capture).map((x) => ({ found: x.found, done: x.done, err: x.err }))[0] || null, tables: t.tables, msgs: t.msgs };
      }
      const capI = (S0.flows[pg.flow] || []).findIndex((x) => x.capture), hasCap = capI >= 0;
      // 0.1.11: אם כפתור היצוא לא נלחץ (לא נמצא / נחסם) – לא מחכים לקובץ (אחרת כל מסך בלי יצוא מעכב 2 דקות)
      const capDone = (probe.steps || []).some((x) => x.i === capI && x.op === 'click' && x.done);
      if (hasCap) {
        const f = capDone ? await got.catch(() => null) : null;
        if (f) {
          const bytes = U.fromB64(f.b64);
          let hdr = null, kind = null, rows = 0, cols = 0, shape = null;
          try {
            const R = U.readRows(bytes, f.name, self.XLSX, C); const det = C.detect(R); kind = det.kind; rows = R.length; cols = Math.max(0, ...R.slice(0, 20).map((r) => r.length));
            // קובץ של דף priv (שעות עובד 0.1.10, לקוחות הקפה 0.1.11): שורת הכותרות רק דרך רשימה לבנה (תא לא מוכר → '?'),
            // ומ-5 השורות הראשונות רק סוג התא – בלי שמות, טלפונים, סכומים או שעות. גם אם הקובץ נראה כמו קטלוג/מכירות
            if (pg.priv || pg.flow === 'empHours') shape = S.fileShape(R, 5);
            else if (pg.promo || pg.pay) shape = S.hdrRaw(R, 5); // מבצעים / אמצעי תשלום (0.1.12): כותרות כמו שהן + סוג תא, בלי ערכים
            else if (det.kind) hdr = R[det.hi].map((x) => String(x).slice(0, 40));
          } catch (e) { kind = 'unreadable'; }
          rep.files.push(Object.assign({ flow: pg.flow, page: pg.name, ext: (/\.(\w{1,5})$/.exec(f.name || '') || [])[1] || '', mime: f.mime, size: f.size, via: f.via, kind, rows, cols, hdr: shape ? shape.hdr : hdr }, shape ? { hi: shape.hi, kinds: shape.kinds } : {}));
        } else rep.files.push({ flow: pg.flow, page: pg.name, none: true });
      }
      waiting.delete(nonce);
      await disarm(tab);
      await guardBo(tab); // היכרות – לא יוצאים מהמשרד האחורי
      // priv (שעות עובד, לקוחות הקפה): בלי כותרת הדף, ובכתובת – כל מזהה אחרי המסך (לא רק ספרות) → {id} (privHash)
      const h0 = String(await inIso(tab, () => location.hash) || '');
      page.hash = (pg.priv ? privHash(h0) : h0).replace(/\d+/g, '{n}').slice(0, 80);
      if (!pg.priv) page.title = String(await inIso(tab, () => document.title) || '').slice(0, 60);
      if (pg.priv) {
        // priv: פקדים כמו בדף לקריאה בלבד – בלי טקסט (רק מילות פעולה של כפתורים), בלי אפשרויות בחירה; כותרות טבלה רק מהרשימה הלבנה
        const r = (await inIso(tab, roIn, [GUARD, true, true])) || {};
        if (r.wrong) throw wrongPage();
        page.controls = r.controls || [];
        page.heads = privHeads(r.heads);
      } else page.controls = await inIso(tab, () => self.CxSel.controls(document, 400));
      if (pg.src) page.src = String(pg.src).slice(0, 40); // findAll: טקסט הקישור בתפריט
      if ((pg.promo || pg.pay) && !pg.priv) {
        // מבצעים / אמצעי תשלום (0.1.12): פקדים בלי טקסט חופשי (noText – רק מילות פעולה של כפתורים, בלי אפשרויות select; פקד הסניף – ב-rep.branch),
        // כותרות טבלה רק דרך הרשימה הלבנה (ספרה / ₪ → '?'), ותמונת המסך – כותרות, לשוניות, ומה שקיים לייבוא / מבצע חדש (marks) – בלי ללחוץ
        const r = (await inIso(tab, roIn, [GUARD, true, false, true])) || {};
        if (r.wrong) throw wrongPage();
        page.controls = r.controls || [];
        page.heads = safeHeads(r.heads);
        if (r.scr && Array.isArray(r.scr.tables)) r.scr.tables = r.scr.tables.map((t) => Object.assign({}, t, { th: safeHeads([t.th])[0] || [] }));
        page.scr = r.scr;
        if (pg.pay) {
          // 0.1.13: רשימות בחירה קצרות (סוג דוח, קופה, סניף, אמצעי תשלום…) – רק תווית מוכרת ולא של אנשים / לקוחות; בלי לפתוח (sanitize.js listSafe)
          const L = (await inIso(tab, (g) => (self.CxSel.onPath(window, g) ? self.CxSel.lists(document) : { wrong: true }), [GUARD])) || [];
          if (L.wrong) throw wrongPage();
          page.lists = (Array.isArray(L) ? L : []).map((x) => { const v = S.listSafe(x.lbl, x.opts, (S0.branch || {}).names); return v ? Object.assign({ kind: x.kind, n: x.n }, v, x.opts ? {} : { opts: [] }) : { kind: x.kind, n: x.n, lbl: '?' }; });
        }
      }
      rep.pages.push(page);
      if (pg.form && l) promoAt = l.h; // 0.1.28: טופסי המבצע – מאותה רשימה, אחרי יומן הרשת (היציאה מהטופס עלולה לטעון את הדף מחדש)
    }
    // בקשות שנרשמו מאז הדף הפרטי הראשון (pv): כל מקטע נתיב עם ספרה → '?' (מזהי לקוח/עובד)
    rep.net = ((await inMain(tab, () => window.__cxHook && window.__cxHook.netLog())) || []).map((e) => (e && e.pv ? Object.assign({}, e, { p: String(e.p || '').split('/').map((x) => (/\d/.test(x) ? '?' : x)).join('/') }) : e));
    // 0.1.33: ערכי המבצעים הפעילים (קריאה בלבד) – לפני טופסי המבצע, כדי שאזעקה שם לא תמנע אותם; אזעקה כאן עוצרת את ההיכרות (כמו בטופסי המבצע)
    if ((S0.disc || []).some((p) => p.vals)) {
      pvOut = promoAt ? await promoVals(tab, promoAt) : { st: 'not-found', what: 'list' };
      if (pvOut.alarm) { rep.promoAlarm = true; rep.ok = false; throw P.err('promo-alarm'); }
    }
    // 0.1.28: טופסי "הוסף מבצע" ו"עריכה" – קריאה בלבד (promoForms); רק כאן, לא בשום ריצת סנכרון
    if ((S0.disc || []).some((p) => p.form)) {
      const pf = promoAt ? await promoForms(tab, promoAt) : { form: { st: 'not-found', what: 'list' }, edit: { st: 'stopped' }, alarm: false };
      rep.promoForm = pf.form; rep.promoEdit = pf.edit;
      if (pf.list) rep.promoList = pf.list; // 0.1.29: כותרות העמודות, סיכום ag-grid, מסננים
      // תיקון בודק 4: אזעקה (השורות השתנו / תקלה אחרי לחיצה / לא יצאנו מהטופס) – עוצרים את ההיכרות (בלי discBranch), discSt 'promo-alarm'
      if (pf.alarm) { rep.promoAlarm = true; rep.ok = false; throw P.err('promo-alarm'); }
    }
    // 0.1.13: לקוחות הקפה בנחל לכיש (החלפת סניף רק כאן – אחרי כל הדפים ואחרי יומן הרשת, כי כספית טוענת את הדף מחדש; לא בדפי pay), וחזרה ליהודה הנשיא
    if (S0.discBranch) { brUsed = true; rep.brDisc = await discBranch(tab, S0, day); }
    rep.ok = true;
  } catch (e) {
    rep.err = { code: e.code || 'fail', msg: String(e.message || '').slice(0, 200) };
  } finally {
    // 0.1.13: אחרי החלפת סניף בהיכרות – בדיקה אחרונה שכספית ביהודה הנשיא (ואם לא – החזרה); כישלון → branch-restore בדוח
    if (tab && brUsed) {
      try { await brHome(tab); rep.brEnd = 'ok'; } catch (e) { rep.brEnd = e.code || 'branch-restore'; rep.ok = false; if (!rep.err) rep.err = { code: 'branch-restore', msg: String(e.message || '').slice(0, 200) }; }
    }
    if (tab) await inMain(tab, () => window.__cxHook && window.__cxHook.discover(false)).catch(() => {});
    keepAlive(false);
    busy = false;
  }
  const clean = S.clean(rep);
  // 0.1.33: ערכי המבצעים כבר עברו רשימה לבנה (sanitize.js pvAdd) – לא דרך הניקוי הכללי (שהיה מחליף קודי פריט / ברקודים ב-[n]); מוגבלים למקום שנשאר עד 1MB
  if (pvOut) clean.promoVals = S.pvLimit(pvOut, Math.max(0, Math.min(PV_BYTES, S.MAX_BYTES - S.size(clean) - 4096)));
  const out = { at: Date.now(), size: S.size(clean), rep: clean };
  await set({ disc: out, discSt: { st: rep.ok ? 'ok' : rep.promoAlarm ? 'promo-alarm' : 'fail', at: Date.now(), code: rep.err && rep.err.code } });
  return { ok: !!rep.ok, code: rep.err && rep.err.code };
}

// ---------- 0.1.36: האזנה למסוף האשראי (pp) – גם בדף הקופה של כספית, הקשבה בלבד ----------
// החלטת בעל העסק (10.12.2026): ללמוד איך הקופה של כספית מבקשת חיוב מהמסוף (Ingenico דרך PinPadAddon), כדי לחבר אותו לקופה של האפליקציה.
// זה החריג היחיד לכלל "רק המשרד האחורי": בדף הקופה התוסף לא לוחץ, לא מנווט, לא שולח בקשות ולא משנה שום הודעה – רק רושם (hook-main.js pp).
// מודלק רק בלחיצה בחלון התוסף; כבה לבד אחרי PP_HOURS שעות או PP_MAX_RECS הודעות, ואז הדוח נשלח לאפליקציה (report kind:'disc', data.kind:'pp').
// כל רשומה מנוקה פעמיים (בדף ושוב כאן, lib/pp.js): אין מספר של 5 ספרות ומעלה, אין ערך של שדה רגיש.
const PPL = self.CxPP;
const PP_HOURS = 12, PP_MAX_RECS = 80, PP_OTHER_MAX = 20, PP_INFO_MAX = 10, PP_SEND_TRIES = 5;
const PP_EARLY_ID = 'cx-pp-early';
let ppQ = Promise.resolve();
const ppLock = (fn) => { const p = ppQ.then(fn, fn); ppQ = p.catch(() => {}); return p; }; // רשומות שמגיעות יחד – אחת אחרי השנייה (בלי לדרוס את האחסון)
const onCaspit = (u) => String(u || '').startsWith(CASPIT);
async function ppTabs() { return (await chrome.tabs.query({ url: CASPIT + '*' }).catch(() => [])).filter((t) => t && t.id != null && onCaspit(t.url)); }
async function ppArmTab(tabId, nonce) {
  try { await chrome.tabs.sendMessage(tabId, nonce ? { t: 'cx-pp-arm', nonce } : { t: 'cx-pp-off' }); } catch (e) { /* הדף עוד נטען – ננסה שוב ב-onUpdated */ }
  try { return !!(await inMain(tabId, (n) => (window.__cxHook && window.__cxHook.pp ? window.__cxHook.pp(n) : false), [nonce || null])); } catch (e) { return false; }
}
async function ppEarlyReg(on) {
  try { await chrome.scripting.unregisterContentScripts({ ids: [PP_EARLY_ID] }); } catch (e) { /* לא היה רשום */ }
  if (on) { try { await chrome.scripting.registerContentScripts([{ id: PP_EARLY_ID, matches: [CASPIT + '*'], js: ['content/pp-early.js'], runAt: 'document_start', world: 'MAIN', allFrames: false, persistAcrossSessions: true }]); } catch (e) { /* בלי התקנה מוקדמת – רק מהרגע שהדף נטען */ } }
}
const ppLive = (p, now) => !!(p && p.on && (now || Date.now()) < p.until);
function ppStart() {
  return ppLock(async () => {
    const cur = await get('pp');
    if (ppLive(cur)) return { ok: true, already: true };
    const now = Date.now(), p = { on: true, nonce: U.rid('p') + U.rid(''), start: now, until: now + PP_HOURS * 3600e3, recs: [], other: [], info: [], skip: 0 };
    await set({ pp: p });
    await ppEarlyReg(true);
    let tabs = 0;
    for (const t of await ppTabs()) if (await ppArmTab(t.id, p.nonce)) tabs++;
    return { ok: true, tabs };
  });
}
async function ppStop(why) {
  const done = await ppLock(async () => {
    const p = await get('pp');
    if (!p || !p.on) return false;
    p.on = false; p.end = Date.now(); p.why = why || 'stop'; delete p.nonce;
    await set({ pp: p });
    return true;
  });
  if (!done) return { ok: false, code: 'pp-off' };
  await ppEarlyReg(false);
  for (const t of await ppTabs()) await ppArmTab(t.id, null);
  return ppSend();
}
function ppData(p) {
  return { v: 1, kind: 'pp', ver: VER, start: p.start, end: p.end || null, why: p.why || null, n: (p.recs || []).length, skip: p.skip || 0, recs: p.recs || [], other: p.other || [], info: p.info || [] };
}
function ppSend() {
  return ppLock(async () => {
    const p = await get('pp');
    if (!p || p.on || !p.end) return { ok: false, code: 'pp-off' };
    const tries = ((p.sent && p.sent.tries) || 0) + 1;
    try {
      if (!(await get('token'))) throw Object.assign(new Error('auth'), { code: 'auth' });
      const r = await (await api()).call('report', { kind: 'disc', data: ppData(p) });
      p.sent = { at: Date.now(), id: (r && r.id) || '', tries };
    } catch (e) { p.sent = { err: String(e.code || 'fail').slice(0, 40), tries }; }
    await set({ pp: p });
    return p.sent.at ? { ok: true, id: p.sent.id } : { ok: false, code: p.sent.err };
  });
}
// רשומה מהדף (bridge.js → cx-pp): רק מלשונית של כספית, רק עם ה-nonce של ההאזנה הנוכחית, אחרי ניקוי שני
function ppRec(m) {
  return ppLock(async () => {
    const p = await get('pp');
    if (!p || !p.on || typeof m.nonce !== 'string' || m.nonce !== p.nonce) return;
    if (!ppLive(p)) { setTimeout(() => ppStop('time').catch(() => {}), 0); return; }
    const r = PPL.again(m.r);
    if (!r) return;
    if (r.via === 'info') { if (p.info.length < PP_INFO_MAX) p.info.push(r); }
    else if (/-x$/.test(r.via) || r.keys !== undefined && r.d === undefined) { p.skip = (p.skip || 0) + 1; if (p.other.length < PP_OTHER_MAX) p.other.push(r); }
    else if (p.recs.length < PP_MAX_RECS) p.recs.push(r);
    await set({ pp: p });
    if (p.recs.length >= PP_MAX_RECS) setTimeout(() => ppStop('max').catch(() => {}), 0);
  });
}
async function ppTick() {
  const p = await get('pp');
  if (p && p.on && !ppLive(p)) return ppStop('time');
  if (p && !p.on && p.end && !(p.sent && p.sent.at) && ((p.sent && p.sent.tries) || 0) < PP_SEND_TRIES) return ppSend();
  return null;
}
// לשונית של כספית שנטענה (גם קופה שנפתחה מחדש) בזמן שההאזנה דלוקה – מדליקים בה
chrome.tabs.onUpdated.addListener((tabId, ci, tab) => {
  if (!ci || ci.status !== 'complete' || !tab || !onCaspit(tab.url)) return;
  get('pp').then((p) => { if (ppLive(p)) return ppArmTab(tabId, p.nonce); return null; }).catch(() => {});
});
const ppSum = (p) => (p ? { on: !!p.on, start: p.start, until: p.until, end: p.end || null, why: p.why || null, n: (p.recs || []).length, other: (p.other || []).length, info: (p.info || []).length, sent: p.sent || null } : null);

// ---------- 0.1.31: העברת מבצעים חדשים לכספית (כתיבה בכספית – בלחיצה של בעל העסק בחלון התוסף, אחרי אישור; 0.1.32 – גם אוטומטית, promoTick) ----------
// לכל מבצע: רשימת המבצעים → המספר הכולל N → חיפוש השם (התאמה מדויקת) → טופס "#/advanced-promotions/new":
// שם, סוג 1, "קנה" / "פריטים ב-", סוג ההנחה, פריטים מהחלון "בחר פריטים למבצע" (חיפוש קוד פריט, רק שורה אחת שהקוד שלה זהה בדיוק), תאריכים
// → קריאה חוזרת של הכול → אין בקשת כתיבה עד עכשיו → רישום בשרת (promoMark p) → "שמור מבצע" → בקשת כתיבה אחת בלבד (POST לנתיב המבצעים)
// → הרשימה: בדיוק N+1 ומבצע אחד בשם → promoMark d. אי-התאמה לפני השמירה → יציאה בלי שמירה ודיווח (ממשיכים); כל דבר לא צפוי אחרי
// השמירה (או בקשת כתיבה לפניה) → אזעקה: עוצרים את כל הריצה, rep.ok = false. אף פעם לא נוגעים במבצע קיים (בלי עריכה / מחיקה / שכפול).
// external_code לא ממולא (החלטה 0.1.31 – לא ידוע מה כספית עושה בו, ואי אפשר לקרוא אותו בלי "עריכה"; פירוט ב-docs/caspit-handoff.md)
// 0.1.32 (החלטת בעל העסק 8.12): בלי מגבלת מספר (היה PROMO_MAX = 3) – מבקשים מהשרת את כל התור (PROMO_ALL = התקרה של promoQ).
// במקום מספר – תקציב זמן לכל ריצה: לא מתחילים מבצע חדש אחרי PROMO_AUTO_MIN דקות מתחילת הריצה, ובריצה האוטומטית גם לא מבצע שלפי ההערכה
// (promoEst) לא יסתיים PROMO_EDGE_MS לפני חצי השעה הבאה (:00 / :30 – מכירות היום, שעות העובדים והמוצרים). השאר – בריצה הבאה (left).
const PROMO_ALL = 300, PROMO_CL = 3;
const PROMO_AUTO_MIN = 10, PROMO_MAN_MIN = 20, PROMO_EDGE_MS = 2 * 60e3;
const promoEst = (x) => (x.cl ? 45e3 : 90e3 + 15e3 * ((x.items || []).length || 1)); // הערכה שמרנית לזמן של מבצע אחד (פריט – חיפוש, בחירה ואימות בחלון)
const PROMO_LIST = '#/advanced-promotions', PROMO_NEW = '#/advanced-promotions/new';
const PROMO_SAVE_RE = /^\/bo\/(advanced[_-]?)?promotions\/?$/; // הבקשה היחידה שמותרת בלחיצה על "שמור מבצע" (POST) – נתיב מדויק; /bo/promotions/{id} (עדכון מבצע קיים) → אזעקה
const PW_FN = new Set(['pwList', 'pwListSearch', 'pwForm', 'pwSetName', 'pwType', 'pwSetNum', 'pwDisc', 'pwDate', 'pwAddOpen', 'pwPick', 'pwPickSearch', 'pwPickSel', 'pwPickSave', 'pwSave']);
const pwCallIn = (guard, name, args) => { const X = self.CxSel; if (!X.onPath(window, guard)) return { wrong: true }; return X[name](document, ...(args || [])); };
async function pwc(tab, name, ...args) {
  if (!PW_FN.has(name)) throw P.err('fail', 'bad pw op');
  await guardBo(tab);
  const r = await inIso(tab, pwCallIn, [GUARD, name, args]).catch(() => null);
  if (r && r.wrong) throw wrongPage();
  return r;
}
const pAlarm = (msg) => P.err('promo-push-alarm', msg);
const ymdOf = (dmy) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(dmy || '')); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const numEq = (v, want) => v != null && String(v).trim() !== '' && Math.abs(parseFloat(String(v).replace(',', '.')) - want) < 1e-9;
// קריאה יציבה של הרשימה (שתי קריאות זהות, בלי חלון, בכתובת הרשימה, עם מספר כולל) → או null
async function pwListRead(tab, want, ms, cond) {
  const end = Date.now() + (ms || 12e3);
  let last = null, lk = null;
  for (;;) {
    const L = await pwc(tab, 'pwList', want == null ? null : want);
    const good = L && !L.modal && L.h === PROMO_LIST && L.total != null && (!cond || cond(L));
    const k = good ? JSON.stringify([L.total, L.names, L.q]) : null;
    if (k && k === lk) return L;
    lk = k; last = good ? L : last;
    if (Date.now() > end) return null;
    await sleep(700);
  }
}
// חיפוש השם ברשימה (שדה "חיפוש"), ספירת התאמות מדויקות, וניקוי החיפוש עד שהמספר הכולל חוזר. → { hit, sure, total } | { err }
async function pwFind(tab, name, total0) {
  const r = await pwc(tab, 'pwListSearch', name);
  if (!r || !r.ok) return { err: 'list-search' };
  const L = await pwListRead(tab, name, 12e3, (x) => x.qOk);
  if (!L) return { err: 'list-search' };
  const out = { hit: L.hit, sure: L.total <= L.names.length }; // כל התוצאות בעמוד – אחרת לא בטוחים שאין עוד אחת
  if (L.hit === 1 && Array.isArray(L.hitIds) && L.hitIds.length === 1 && /^\d{1,12}$/.test(L.hitIds[0])) out.xid = L.hitIds[0]; // 0.1.58: מזהה המבצע בכספית (עמודת "מזהה")
  const c = await pwc(tab, 'pwListSearch', '');
  if (!c || !c.ok) return { err: 'list-clear' };
  const L2 = await pwListRead(tab, null, 12e3, (x) => x.q === '' && (total0 == null || x.total === total0));
  if (!L2) return Object.assign(out, { err: 'list-clear' });
  out.total = L2.total;
  return out;
}
// יציאה מהטופס בלי שמירה: מעבר לרשימה; אם עדיין טופס / חלון – טעינה מחדש של הרשימה
async function pwLeave(tab) {
  await navTo(tab, PROMO_LIST, false, 2000);
  let L = await pwc(tab, 'pwList', null);
  if (L && !L.modal && L.h === PROMO_LIST) return 'nav';
  if (!L || L.h !== PROMO_LIST) await navTo(tab, PROMO_LIST, true, 2000);
  await guardBo(tab);
  await chrome.tabs.reload(tab);
  await waitLoaded(tab);
  await guardBo(tab);
  L = await pwc(tab, 'pwList', null);
  return L && !L.modal && L.h === PROMO_LIST ? 'reload' : 'stuck';
}
const writesSince = async (tab, m0) => { const E = netSince(await netLog(tab), m0); return E ? netWrites(E).concat((E || []).filter((e) => e && e.o === 'same' && !/^(GET|HEAD)$/.test(String(e.m || '').toUpperCase())).length > 5 ? [{ m: '+', p: 'more' }] : []) : null; };
async function pwPollForm(tab, cond, ms) {
  const end = Date.now() + (ms || 8e3);
  for (;;) { const F = await pwc(tab, 'pwForm'); if (F && cond(F)) return F; if (Date.now() > end) return F; await sleep(500); }
}
async function pwPollPick(tab, cond, ms) {
  const end = Date.now() + (ms || 6e3);
  let lk = null;
  for (;;) {
    const K = await pwc(tab, 'pwPick');
    const k = K && cond(K) ? JSON.stringify(K) : null;
    if (k && k === lk) return K;
    lk = k;
    if (Date.now() > end) return K;
    await sleep(500);
  }
}
// מבצע אחד. → rec { id, st:'ok'|'rec'|'exists'|'unsure'|'item'|'form'|'claimed', ... }; אזעקה / תקלה שעוצרת את הכול → throw
async function pwOne(tab, x, run, auto) {
  const rec = { id: x.id, n: String(x.n || '').slice(0, 80) };
  const mark0 = (st, rc, xid) => api().then((a) => a.call('promoMark', Object.assign({ id: x.id, st, nm: x.n, run }, rc ? { rc: true } : {}, auto && st === 'p' ? { auto: true } : {}, xid ? { xid } : {}))); // 0.1.32: auto – השרת מסרב כשההעברה האוטומטית כבויה
  // 0.1.58 (שלב 3): d עם xid – מזהה המבצע בכספית (מהשורה שנמצאה בשם), כדי שהייבוא מכספית יקשר אליו ולא ייצור כפילות. אין מזהה – בלעדיו.
  //   שרת ישן (bad-field – לא מכיר xid) → אותו סימון בלי xid, כדי שהסימון עצמו לא ייכשל
  const mark = (st, rc, xid) => mark0(st, rc, xid).catch((e) => { if (xid && e && e.code === 'bad-field') return mark0(st, rc); throw e; });
  if (!(await navTo(tab, PROMO_LIST, true, 2000))) throw P.err('promo-list', 'list');
  let L0 = await pwListRead(tab, null, 15e3);
  if (L0 && L0.q) { await pwc(tab, 'pwListSearch', ''); L0 = await pwListRead(tab, null, 12e3, (z) => z.q === ''); }
  if (!L0 || L0.nameCol !== 1 || L0.search !== 1 || L0.q !== '') throw P.err('promo-list', 'רשימת המבצעים / החיפוש / עמודת השם לא נמצאו');
  const N = L0.total;
  const F = await pwFind(tab, x.n, N);
  if (F.err === 'list-clear' && F.hit != null) throw pAlarm('המספר הכולל ברשימה לא חזר אחרי ניקוי החיפוש'); // השתנה בלי שלחצנו – מישהו מוסיף מבצעים?
  if (F.err) throw P.err('promo-list', F.err);
  // רישום p שנשאר מקריסה: רק בדיקה בשם – נמצא אחד → d בלי ליצור; אחרת ידני
  if (x.cl) {
    if (F.hit === 1 && F.sure) { await mark('d', true, F.xid); rec.st = 'rec'; if (F.xid) rec.xid = F.xid; } else { rec.st = 'unsure'; await mark('m', true).catch(() => {}); } // לא נמצא → טיפול ידני (m), לא נבדק שוב
    return rec;
  }
  if (F.hit > 0) return Object.assign(rec, { st: 'exists' });
  if (!F.sure) return Object.assign(rec, { st: 'unsure' });
  await inMain(tab, () => window.__cxHook && window.__cxHook.discover(true)).catch(() => {});
  const m0 = await netLog(tab);
  if (!m0) throw P.err('promo-list', 'net log');
  let saved = false, claimed = false, left = null, stop = null;
  const bad = [];
  try {
    if (!(await navTo(tab, PROMO_NEW, false, 1500))) throw P.err('promo-form', 'form hash');
    let V = await pwPollForm(tab, (f) => f.h === PROMO_NEW && f.nameN === 1, 10e3);
    if (!V || V.nameN !== 1) { rec.st = 'form'; rec.err = 'no-form'; return rec; }
    const step = (ok, k) => { if (!ok) { rec.st = 'form'; rec.err = k; } return !!ok; };
    if (!step(((await pwc(tab, 'pwSetName', x.n)) || {}).ok, 'name')) return rec;
    if (!step(((await pwc(tab, 'pwType')) || {}).ok, 'type')) return rec;
    V = await pwPollForm(tab, (f) => f.buy.n === 1 && f.val.n === 1 && f.dtN === 1, 8e3);
    if (!step(V && V.buy.n === 1 && V.val.n === 1 && V.dtN === 1, 'type-fields')) return rec;
    if (!step(((await pwc(tab, 'pwSetNum', 'קנה', x.buy)) || {}).ok, 'buy')) return rec;
    if (!step(((await pwc(tab, 'pwSetNum', 'פריטים ב-', x.val)) || {}).ok, 'val')) return rec;
    if (!step(((await pwc(tab, 'pwDisc', x.dt)) || {}).ok, 'disc')) return rec;
    // פריטים
    if (!step(((await pwc(tab, 'pwAddOpen')) || {}).ok, 'add')) return rec;
    let K = await pwPollPick(tab, (k) => k.open && k.search === 1, 6e3);
    if (!step(K && K.open && K.search === 1 && K.cnt === 0, 'pick-open')) return rec;
    const miss = [];
    let sel = 0;
    for (const code of x.items) {
      if (!step(((await pwc(tab, 'pwPickSearch', code)) || {}).ok, 'pick-search')) return rec;
      await sleep(600);
      K = await pwPollPick(tab, (k) => k.open && k.col === 1 && k.rows.some((r) => r.code === code), 8e3); // עד שהקוד מופיע (ויציב); אחרת – הקריאה האחרונה (0 התאמות → לא בוחרים)
      if (!step(K && K.open && K.col === 1, 'pick-grid')) return rec;
      const hit = K.rows.filter((r) => r.code === code).length;
      if (hit !== 1) { miss.push({ c: code, n: hit }); continue; }
      const s = await pwc(tab, 'pwPickSel', code);
      if (!s || !s.ok) { miss.push({ c: code, n: s && s.n != null ? s.n : -1 }); continue; }
      if (!s.already) sel++;
      K = await pwPollPick(tab, (k) => k.open && k.cnt === sel, 4e3);
      const row = K && K.rows.filter((r) => r.code === code);
      if (!step(K && K.cnt === sel && row.length === 1 && row[0].sel, 'pick-count')) return rec;
    }
    if (miss.length) return Object.assign(rec, { st: 'item', miss: miss.slice(0, 30) });
    if (!step(sel === x.items.length, 'pick-count')) return rec;
    if (!step(((await pwc(tab, 'pwPickSave')) || {}).ok, 'pick-save')) return rec;
    V = await pwPollForm(tab, (f) => !f.pick, 5e3);
    if (!step(V && !V.pick, 'pick-close')) return rec;
    // תאריכים (לוח vdp, לקריאה בלבד)
    for (const [lb, v, k] of [['בתוקף מתאריך', x.from, 'from'], ['בתוקף עד תאריך', x.to, 'to']]) {
      const d = ymdOf(v);
      if (!step(d && ((await pwc(tab, 'pwDate', lb, d)) || {}).ok, k)) return rec;
    }
    // קריאה חוזרת של כל הערכים לפני השמירה
    V = await pwc(tab, 'pwForm');
    if (!V) { rec.st = 'form'; rec.err = 'read'; return rec; }
    const chk = { name: V.name === x.n, type: String(V.type || '').startsWith('קנה X פריטים בהנחה/מחיר קבועים'), buy: numEq(V.buy.v, x.buy), val: numEq(V.val.v, x.val), dt: V.dt === x.dt,
      multi: V.multi === true, each: V.each === false, act: V.act !== false, ext: !V.ext, from: V.from.v === x.from, to: V.to.v === x.to, items: V.items.n === x.items.length && (!Array.isArray(V.items.codes) || V.items.codes.slice().sort().join('|') === x.items.slice().sort().join('|')), save: V.save === 1, pick: !V.pick, hash: V.h === PROMO_NEW };
    for (const [k, ok] of Object.entries(chk)) if (!ok) bad.push(k);
    if (bad.length) return Object.assign(rec, { st: 'form', err: 'verify', bad });
    const w0 = await writesSince(tab, m0);
    if (!w0 || w0.length) { rec.netWrite = w0 || 'lost'; stop = pAlarm('בקשת כתיבה לכספית לפני "שמור מבצע"'); return rec; }
    // רישום בשרת לפני הלחיצה – אם כבר רשום (ריצה אחרת / קריסה) → לא שומרים
    try { await mark('p'); } catch (e) { return Object.assign(rec, { st: 'claimed', err: String(e.code || 'fail').slice(0, 30) }); }
    claimed = true;
    const mS = await netLog(tab);
    if (!mS) { await mark('x').catch(() => {}); rec.st = 'form'; rec.err = 'net'; return rec; }
    const sv = await pwc(tab, 'pwSave');
    if (sv && !sv.ok) { await mark('x').catch(() => {}); rec.st = 'form'; rec.err = 'save-btn'; return rec; } // הכפתור לא נמצא / לא נלחץ – בטוח שלא נשמר
    saved = true; // נלחץ (או לא ידוע – sv null): מכאן כל דבר לא צפוי = אזעקה; הרישום p נשאר (לא יוצרים שוב)
    // הבקשות אחרי הלחיצה: בדיוק אחת – POST לנתיב המבצעים
    let ws = null;
    for (const end = Date.now() + 20e3; Date.now() < end;) { await sleep(800); ws = await writesSince(tab, mS); if (ws && ws.length) { await sleep(1500); ws = await writesSince(tab, mS); break; } }
    rec.save = ws ? ws.map((w) => [w.m, w.p, w.st].join(' ')) : 'lost';
    const netOk = !!ws && ws.length === 1 && ws[0].m === 'POST' && PROMO_SAVE_RE.test(String(ws[0].p || '')) && ws[0].st >= 200 && ws[0].st < 300;
    left = await pwLeave(tab);
    // הרשימה: בדיוק N+1, והמבצע נמצא בשם (אחד בדיוק)
    const L1 = await pwListRead(tab, null, 20e3, (z) => z.q === '' && z.total === N + 1) || (await pwListRead(tab, null, 6e3, (z) => z.q === ''));
    rec.before = N; rec.after = L1 ? L1.total : -1;
    if (!L1 || L1.total !== N + 1) { stop = pAlarm('מספר המבצעים בכספית אחרי השמירה אינו N+1'); return rec; }
    const F2 = await pwFind(tab, x.n, N + 1);
    if (F2.err || F2.hit !== 1 || !F2.sure) { rec.found = F2.err ? F2.err : F2.hit; stop = pAlarm('המבצע החדש לא נמצא בשם ברשימה (או נמצא יותר מאחד)'); return rec; }
    if (F2.xid) rec.xid = F2.xid;
    try { await mark('d', false, F2.xid); } catch (e) { rec.st = 'ok'; rec.markErr = String(e.code || 'fail').slice(0, 30); stop = P.err('promo-mark', 'סימון בשרת נכשל'); return rec; } // הריצה הבאה תזהה בשם (cl)
    rec.st = 'ok';
    if (!netOk) { rec.netAlarm = true; stop = pAlarm('בקשה לא צפויה בזמן השמירה'); }
    return rec;
  } catch (e) {
    // תיקון בודק 2: אחרי הלחיצה על "שמור מבצע" כל תקלה (גם wrong-page / התחברות) = אזעקה שעוצרת את הריצה; בדיקת N+1 כשאפשר
    if (saved) {
      stop = pAlarm('תקלה אחרי "שמור מבצע": ' + String(e.message || e.code || '').slice(0, 80));
      rec.st = 'alarm'; rec.err = String(e.code || 'fail').slice(0, 30);
      if (e.code === 'wrong-page') { left = 'wrong'; return rec; } // לא בדף של כספית – אי אפשר לבדוק כאן
      try {
        left = left || await pwLeave(tab);
        const L1 = await pwListRead(tab, null, 10e3, (z) => z.q === '');
        rec.before = N; rec.after = L1 ? L1.total : -1;
        if (L1 && L1.total === N + 1) { const F2 = await pwFind(tab, x.n, N + 1); if (!F2.err && F2.hit === 1 && F2.sure) { await mark('d', false, F2.xid); rec.st = 'ok'; } } // נוצר ואומת – לא ייווצר שוב
      } catch (e2) { left = left || 'fail'; }
      return rec;
    }
    if (claimed) await mark('x').catch(() => {}); // נרשם ולא נלחץ "שמור מבצע" – משחררים (אם נכשל: יוצג כתקוע, ומנהל ישחרר)
    if (e.code === 'wrong-page') throw e;
    rec.st = 'form'; rec.err = String(e.code || 'fail').slice(0, 30);
    return rec;
  } finally {
    if (!left && !(stop && stop.code === 'wrong-page')) {
      try {
        const w1 = saved ? [] : await writesSince(tab, m0);
        left = await pwLeave(tab);
        const w2 = saved ? [] : await writesSince(tab, m0).catch(() => null);
        if (!saved && (!w1 || w1.length || (left === 'nav' && (!w2 || w2.length)))) { rec.netWrite = (w1 && w1.length ? w1 : w2) || 'lost'; if (!stop) stop = pAlarm('בקשת כתיבה לכספית בלי "שמור מבצע"'); }
        if (left === 'stuck' && !stop) stop = pAlarm('לא הצלחנו לצאת מטופס המבצע');
        if (!saved && left !== 'stuck') {
          const L2 = await pwListRead(tab, null, 10e3, (z) => z.q === '');
          rec.after = L2 ? L2.total : -1;
          if (!L2 || L2.total !== N) { rec.before = N; if (!stop) stop = pAlarm('מספר המבצעים בכספית השתנה בלי שמירה'); }
        }
      } catch (e) { if (stop && stop.code === 'promo-push-alarm') { /* האזעקה נשארת */ } else if (e.code === 'wrong-page') stop = e; else if (!stop) stop = pAlarm('היציאה מהטופס נכשלה'); }
    }
    rec.leave = left;
    if (stop && !rec.st) rec.st = stop.code === 'promo-push-alarm' ? 'alarm' : 'err';
    if (stop) { rec.stop = stop.code; rec.stopMsg = String(stop.message || '').slice(0, 120); }
  }
}
// הריצה כולה. o = { ids } – בלחיצה בחלון התוסף (handle 'promoPush'), אחרי אישור; או { auto:true, slot } – הריצה האוטומטית (promoTick, 0.1.32).
// → promoSt { st:'ok'|'fail'|'alarm'|'none'|'off', at, recs, n, code, msg, auto?, left? }
// ids (תיקון בודק 6) – בדיוק המבצעים שהוצגו בחלון האישור ובעל העסק אישר; השרת מחזיר רק מהם (ובודק אותם שוב), וגם כאן מסננים – אף פעם לא משהו אחר.
// auto – השרת מחזיר את כל התור רק כשההעברה האוטומטית פועלת (auto:true בתשובה); אחרת – כלום, ולא פותחים את כספית.
// אזעקה (בשתי הדרכים) → promoHalt מקומי { aid } + report alarm עם aid (השרת כותב cxcfg/main.promoAutoOff ומתריע למנהל) → אין שום העברה (גם לא בלחיצה)
// עד שמנהל מפעיל מחדש באפליקציה (סבב בדיקה 1).
const PROMO_IDS = (v) => Array.isArray(v) && v.length > 0 && v.length <= PROMO_ALL + PROMO_CL && v.every((q) => typeof q === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(q)) && new Set(v).size === v.length;
async function promoPush(ids) {
  if (busy) return { ok: false, code: 'busy' };
  if (!PROMO_IDS(ids)) return { ok: false, code: 'promo-ids' };
  if (await get('promoHalt')) return { ok: false, code: 'promo-halted' }; // סבב בדיקה 1: אחרי אזעקה – גם הלחיצה עצורה עד הפעלה מחדש
  return promoRun({ ids });
}
// סבב בדיקה 1: דיווח האזעקה לשרת. sent רק כשהשרת החזיר את אותו aid (רשם את העצירה); אחרת שולחים שוב בכל tick (גם מחוץ לשעות)
async function haltSend(h) {
  const c = /^[a-z0-9-]{1,30}$/.test(h.c || '') ? h.c : 'promo-push-alarm';
  const r = await (await api()).call('report', { run: h.run, kind: 'promo', st: 'alarm', c, n: {}, aid: h.aid }).catch(() => null);
  if (!r || r.aid !== h.aid) return h;
  const h2 = Object.assign({}, h, { sent: true });
  await set({ promoHalt: h2 });
  return h2;
}
async function promoRun(o) {
  if (busy) return { ok: false, code: 'busy' };
  const auto = !!o.auto, ids = auto ? null : o.ids;
  busy = true;
  keepAlive(true);
  const t0 = Date.now();
  // תקציב הזמן (0.1.32): בדיקות יכולות להחליף (o.budgetMs) – אז בלי גבול חצי השעה, כדי שהבדיקה לא תהיה תלויה בשעה שבה היא רצה
  const dl = o.budgetMs != null ? t0 + o.budgetMs : auto ? Math.min(t0 + PROMO_AUTO_MIN * 60e3, D.nextHalf(t0) - PROMO_EDGE_MS) : t0 + PROMO_MAN_MIN * 60e3;
  const run = (auto ? 'a' : 'p') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const out = Object.assign({ st: 'run', at: t0, run, recs: [], n: {} }, auto ? { auto: true } : {});
  await set({ promoSt: out });
  let tab = null, rep = true;
  try {
    if (await get('promoHalt')) { rep = false; throw P.err('promo-halted', 'העברת המבצעים עצורה אחרי אזעקה'); } // סבב בדיקה 1
    const q = await (await api()).call('promoQ', Object.assign({ max: PROMO_ALL }, auto ? { auto: true } : { ids })).catch((e) => { if (auto) rep = false; throw e; }); // אוטומטי: השרת לא ענה / שרת ישן (bad-field) – בלי report
    if (auto && q.auto !== true) { out.st = 'off'; rep = false; out.pauto = q.pauto || null; return { ok: true, n: 0, off: true }; } // כבוי / נעצר באזעקה / שרת ישן – לא נוגעים בכספית
    if (q.halted) { rep = false; throw P.err('promo-halted', 'העברת המבצעים עצורה אחרי אזעקה'); } // השרת: עצירה באזעקה (גם ממחשב / ריצה אחרת)
    const ok1 = (x) => x && (!ids || ids.includes(x.id));
    const list = (Array.isArray(q.cl) ? q.cl : []).filter(ok1).slice(0, PROMO_CL).map((x) => ({ id: x.id, n: x.n, cl: true })).concat((Array.isArray(q.list) ? q.list : []).filter((x) => ok1(x) && !x.cl)); // בדיקות קריסה (בלי יצירה) קודם
    const man = (q.man || []).slice(0, 50);
    Object.assign(out, { man: man.slice(0, 30).map((m) => ({ id: m.id, n: String(m.n || '').slice(0, 80), why: m.why })), stk: man.filter((m) => m.why === 'stale' || m.why === 'check').length, ed: q.ed || 0, more: q.more || 0 });
    if (!list.length) { out.st = 'none'; if (auto) rep = false; return { ok: true, n: 0 }; } // אוטומטי בלי כלום – בלי report (כל 30 דקות)
    tab = await ownTab(true);
    await waitLoaded(tab);
    await ensurePage(tab);
    if (await isLoginTab(tab)) throw P.err('needs-login');
    await guardBo(tab);
    await brHome(tab);
    await inMain(tab, () => window.__cxHook && window.__cxHook.discover(true));
    for (let k = 0; k < list.length; k++) {
      const x = list[k];
      if (Date.now() + promoEst(x) > dl) { out.left = list.length - k; break; } // תקציב הזמן – השאר בריצה הבאה (הרישומים לא נגעו בהם)
      const r = await pwOne(tab, x, run, auto);
      out.recs.push(r);
      await set({ promoSt: out });
      if (r.stop) { const e = P.err(r.stop, r.stopMsg); throw e; }
      if (auto && r.st === 'claimed' && r.err === 'promo-auto-off') throw P.err('promo-auto-off', 'ההעברה האוטומטית כובתה באמצע הריצה'); // מנהל כיבה – עוצרים בשקט
      if (r.st === 'claimed' && r.err === 'promo-halted') throw P.err('promo-halted', 'העברת המבצעים נעצרה באזעקה באמצע הריצה'); // סבב בדיקה 1: אזעקה (גם ממקום אחר)
    }
    out.st = 'ok';
    return { ok: true };
  } catch (e) {
    out.code = e.code || 'fail'; out.msg = String(e.message || '').slice(0, 200);
    out.st = out.code === 'promo-push-alarm' ? 'alarm' : 'fail';
    return { ok: false, code: out.code };
  } finally {
    if (tab) await inMain(tab, () => window.__cxHook && window.__cxHook.discover(false)).catch(() => {});
    for (const r of out.recs) out.n[r.st] = (out.n[r.st] || 0) + 1;
    out.end = Date.now();
    // 0.1.32: גם אם הדיווח לשרת ייכשל – לא מעבירים עד שהשרת יאשר שהאזעקה הזו (aid) נוקתה בהפעלה מחדש
    const halt = out.st === 'alarm' ? { at: out.end, run, c: out.code, aid: 'h' + out.end.toString(36) + Math.random().toString(36).slice(2, 10) } : null;
    if (halt) await set({ promoHalt: halt });
    await set({ promoSt: out });
    if (auto) await set({ promoAutoSt: { slot: o.slot || null, st: out.st, at: out.at, end: out.end, run, n: out.n, left: out.left || 0, code: out.code } });
    busy = false;
    keepAlive(false);
    if (rep && out.code !== 'auth') {
      const man = (out.man || []).filter((m) => m.why !== 'stale' && m.why !== 'check').length + ['exists', 'unsure', 'item', 'claimed'].reduce((s, k) => s + (out.n[k] || 0), 0);
      const n = { ok: out.n.ok || 0, rec: out.n.rec || 0, man, err: out.n.form || 0, stk: out.stk || 0, left: out.left || 0 };
      const c = /^[a-z0-9-]{1,30}$/.test(out.code || '') ? out.code : out.code ? 'fail' : undefined;
      const r = await (await api()).call('report', Object.assign({ run, kind: 'promo', st: out.st === 'run' ? 'fail' : out.st, n }, c ? { c } : {}, auto ? { auto: true } : {}, halt ? { aid: halt.aid } : {})).catch(() => null);
      if (halt && r && r.aid === halt.aid) await set({ promoHalt: Object.assign({}, halt, { sent: true }) });
    }
  }
}
// 0.1.32: הריצה האוטומטית – אחרי המוצרים, בכל חצי שעה 07:00–23:00 (לא בשבת וחג), פעם אחת לחצי שעה (promoAutoSt.slot), לא כשריצה אחרת פעילה.
// עצירה מקומית (promoHalt, מאזעקה) – סבב בדיקה 1: לא מעבירים. כל עוד השרת לא אישר שקיבל אותה (sent) – שולחים את הדיווח שוב בכל קריאה (גם מחוץ
// לשעות). העצירה מתבטלת רק כשהשרת קיבל את האזעקה ואחר כך מראה שמנהל ניקה את אותו מזהה (pauto.clr כולל aid) – בלי השוואת שעונים,
// ולא בגלל הדלקה של המתג. o.now / o.budgetMs – לבדיקות בלבד.
async function promoTick(o) {
  const now = (o && o.now) || Date.now();
  if (busy || !navigator.onLine || !(await get('token'))) return null;
  let halt = await get('promoHalt');
  if (halt && !halt.sent) halt = await haltSend(halt);
  const s = await sched();
  const slot = D.halfSlot(now, s.tz, HRS_FROM, HRS_TO);
  if (!slot || ((await get('promoAutoSt')) || {}).slot === slot) return halt && !halt.sent ? { st: 'halt' } : null;
  const run = await get('run');
  if (run && !P.isTerminal(run) && Date.now() - (run.touchedAt || 0) < P.STALE_MS) return null; // ריצה לילית פעילה או ממתינה לניסיון חוזר
  await set({ promoAutoSt: Object.assign({}, (await get('promoAutoSt')) || {}, { slot, st: 'chk', at: Date.now() }) }); // חצי השעה נלקחה
  if (halt) {
    let pa = null;
    if (halt.sent) { try { pa = ((await (await api()).call('promoQ', { max: 0, auto: true, aid: halt.aid })) || {}).pauto; } catch (e) { /* בפעם הבאה */ } }
    if (!(halt.sent && pa && !pa.off && Array.isArray(pa.clr) && pa.clr.includes(halt.aid))) {
      await set({ promoAutoSt: Object.assign({}, (await get('promoAutoSt')) || {}, { st: 'halt' }) });
      return { st: 'halt' };
    }
    await chrome.storage.local.remove('promoHalt'); // מנהל ניקה את האזעקה הזו בהפעלה מחדש באפליקציה
  }
  if (busy) return null;
  return promoRun({ auto: true, slot, budgetMs: o && o.budgetMs });
}
// בדיקה לפני האישור בחלון: כמה מבצעים ממתינים (בלי לגעת בכספית). 0.1.32 – בלי מגבלה; auto = מצב ההעברה האוטומטית בשרת
async function promoPeek() {
  const q = await (await api()).call('promoQ', { max: PROMO_ALL });
  if (q.halted || (await get('promoHalt'))) return { ok: false, code: 'promo-halted' }; // סבב בדיקה 1
  const list = Array.isArray(q.list) ? q.list : [], cl = (Array.isArray(q.cl) ? q.cl : []).slice(0, PROMO_CL), man = Array.isArray(q.man) ? q.man : [];
  return { ok: true, n: list.length, more: q.more || 0, man: man.length, ed: q.ed || 0, off: q.off || 0, busy: q.busy || 0, names: list.slice(0, 15).map((x) => String(x.n || '').slice(0, 60)),
    cl: cl.map((x) => String(x.n || '').slice(0, 60)), ids: cl.map((x) => x.id).concat(list.map((x) => x.id)), // ids – מה שיאושר בחלון ויועבר ל-promoPush
    manL: man.filter((m) => m.r).slice(0, 8).map((m) => String(m.n || '').slice(0, 40) + ' – ' + String(m.r).slice(0, 100)), pauto: q.pauto || null };
}
// ---------- 0.1.58 (שלב 3): ייבוא המבצעים מכספית לאפליקציה – promoSync (קריאה בלבד; חוזה: docs/caspit-handoff.md "שלב 3 – ייבוא מבצעים") ----------
// מתי: פעם בלילה אחרי הסנכרון הלילי שהצליח (piAfter – ב-startRun / resume, אחרי שהנעילה busy שוחררה), וגם אחרי "סנכרן עכשיו" מהטלפון
// (בקשת req הקיימת – בלי מגבלת "פעם ביום"). לא כשריצה אחרת פעילה (busy – גם העברת המבצעים promoPush / promoTick), ולא אחרי אזעקה (promoHalt).
// איך: promoVals במצב sync – כל העמודים ברשימה (RTL, שורות שלא צוירו), ואז GET /bo/promotions/{id} + /get_barcodes לכל מבצע. בקשה שאינה GET
// (או ספירה שהשתנתה / יציאה שנכשלה) → אזעקה: אותו מסלול כמו בהעברת המבצעים (promoHalt + report kind:'promo' st:'alarm' עם aid) – הכול נעצר.
// שליחה: כל המבצעים בכל ריצה (השרת משווה טביעה), במנות של עד 25 (op:'promoIn'), ו-snap { ids, tot, full } במנה האחרונה.
// full רק כשכל העמודים נקראו (בלי pageErr / partial / more / חריגת זמן), מספר המזהים = המספר הכולל ברשימה (לפני ואחרי), וכל המבצעים נקראו והומרו.
// תקציב זמן: PS_NIGHT דקות בלילה, PS_MIN ביום; ביום (07:00–23:00) גם לא אחרי PROMO_EDGE_MS לפני חצי השעה הבאה. חריגה → ריצה חלקית (full:false).
// שרת ישן (bad-op בבדיקה הראשונה, לפני שנוגעים בכספית) → נרשם פעם אחת (piOld), בלי כתיבה ובלי ניסיונות חוזרים (בלילה – פעם ביום).
// דיווח: report kind:'promoIn' – מספרים בלבד. o.budgetMs – לבדיקות בלבד.
const PIN = self.CxPin;
const PS_NIGHT = 30; // 0.1.59 (28.12.2026): בלילה אין ריצה של חצי שעה – 12 דקות הספיקו רק ל-58 מתוך 76 מבצעים, והאחרונים לא הגיעו אף פעם
const PS_MIN = 12, PS_START_MS = 3 * 60e3, PS_SEND_MS = 60e3;
const PI_SUM = ['new', 'upd', 'same', 'link', 'chg', 'ro', 'miss', 'off', 'amb', 'conf', 'gone', 'back', 'nf', 'drop'];
async function piAfter(o) {
  const run = await get('run');
  if (!run || run.st !== 'ok') return null;
  const s = await sched(), day = D.dayStr(Date.now(), s.tz);
  if (!run.req && ((await get('promoSyncSt')) || {}).day === day) return null; // בלילה – פעם ביום (גם אחרי כישלון / שרת ישן)
  return promoSync({ src: run.req ? 'req' : 'night', budgetMs: o && o.budgetMs }); // budgetMs – לבדיקות בלבד
}
async function promoSync(o) {
  o = o || {};
  if (busy) return { ok: false, code: 'busy' };
  busy = true;
  keepAlive(true);
  const t0 = Date.now();
  const run = 'i' + t0.toString(36) + Math.random().toString(36).slice(2, 8);
  const out = { st: 'run', at: t0, run, src: o.src || 'man', n: {} };
  let tab = null, rep = true, halt = null, dry;
  const nL = { tot: 0, err: 0 };
  try {
    const s = await sched(), day = D.dayStr(t0, s.tz);
    out.day = day;
    const slot = D.halfSlot(t0, s.tz, HRS_FROM, HRS_TO);
    const dl = o.budgetMs != null ? t0 + o.budgetMs : slot ? Math.min(t0 + PS_MIN * 60e3, D.nextHalf(t0) - PROMO_EDGE_MS) : t0 + PS_NIGHT * 60e3;
    if (o.budgetMs == null && dl - t0 < PS_START_MS) { out.st = 'late'; rep = false; return { ok: false, code: 'late' }; } // קרוב מדי לחצי השעה הבאה – בריצה הבאה
    if (await get('promoHalt')) { rep = false; throw P.err('promo-halted', 'אחרי אזעקה – עד הפעלה מחדש באפליקציה'); }
    const cl = await api();
    // שרת ישן? בקשה ריקה (בלי מבצעים ובלי רשימה): שרת חדש עונה bad-items ולא כותב כלום; ישן – bad-op
    try { await cl.call('promoIn', { run, items: [] }); } catch (e) {
      if (e.code === 'bad-op') {
        rep = false; out.st = 'old';
        if (!(await get('piOld'))) { await set({ piOld: { at: Date.now(), ver: VER } }); console.warn('promoSync: server has no promoIn (old server) – skipped'); }
        return { ok: false, code: 'old' };
      }
      if (e.code !== 'bad-items') { if (e.code === 'auth') rep = false; throw e; }
    }
    if (await get('piOld')) await chrome.storage.local.remove('piOld');
    tab = await ownTab(false);
    await waitLoaded(tab);
    await ensurePage(tab);
    if (await isLoginTab(tab)) throw P.err('needs-login');
    await guardBo(tab);
    await inMain(tab, () => window.__cxHook && window.__cxHook.discover(true));
    const items = [], raws = [];
    const pv = await promoVals(tab, PROMO_LIST, { sync: true, dl: dl - PS_SEND_MS, add: (id, j, bc, dom) => {
      const x = PIN.item(j, dom === true, bc);
      if (!x || x.xid !== id) return false;
      items.push(x);
      try { const s = PIN.rawOf(j, x); if (s) raws.push({ xid: x.xid, s }); } catch (e) { /* רק לאבחון */ }
      return true;
    } });
    out.pv = { st: pv.st, pages: pv.pages, list: pv.n.list, ok: pv.n.ok, fail: pv.n.fail, cv: pv.n.cv || 0, bc: pv.n.bc, bcFail: pv.n.bcFail, tot: pv.totalBefore, tot2: pv.totalAfter, via: pv.via,
      ...(pv.pageErr ? { pageErr: pv.pageErr } : {}), ...(pv.partial ? { partial: pv.partial } : {}), ...(pv.more ? { more: true } : {}), ...(pv.timeUp ? { timeUp: pv.timeUp } : {}), ...(pv.leave ? { leave: pv.leave } : {}) };
    if (pv.alarm) throw P.err('promo-sync-alarm', pv.netWrite ? 'בקשה שאינה GET לכספית בזמן קריאת המבצעים' : 'קריאת המבצעים: ספירה / יציאה / יומן הבקשות לא כצפוי');
    if (pv.st === 'not-found') throw P.err('promo-list', 'רשימת המבצעים בכספית לא נמצאה');
    if (pv.st !== 'ok') throw P.err((pv.err && pv.err.code) || 'fail', (pv.err && pv.err.msg) || 'קריאת המבצעים נכשלה');
    const ids = (pv.ids || []).filter((q) => PIN.XID_RE.test(q)).slice(0, PIN.IDS_MAX);
    const tot = Number.isInteger(pv.totalBefore) && pv.totalBefore >= 0 ? pv.totalBefore : ids.length;
    nL.tot = tot;
    nL.err = (pv.n.fail || 0) + (pv.n.cv || 0) + (pv.n.skip || 0);
    // 0.1.58 (בדיקה עצמאית, סבב 1): full רק כשהמספר הכולל נקרא בפועל משורת הסיכום – בלעדיו אין דרך לדעת שהרשימה שלמה
    let full = Number.isInteger(pv.totalBefore) && ids.length > 0 && ids.length === (pv.ids || []).length && ids.length === tot && pv.totalAfter === pv.totalBefore && !pv.pageErr && !pv.partial && !pv.more && !pv.timeUp
      && pv.via === 'fetch' && !nL.err && items.length === ids.length;
    // שליחה: מנות של עד 25; snap במנה האחרונה (גם ריקה). חריגת זמן / תקלה – עוצרים בלי snap (השרת לא מסמן "נמחק")
    const B = PIN.batches(items, PIN.BATCH);
    if (!B.length) B.push([]);
    let sent = 0, wantRaw = false;
    for (let k = 0; k < B.length; k++) {
      const last = k === B.length - 1;
      if (Date.now() > dl) { out.timeUp = 'send'; break; }
      const body = Object.assign({ run, items: B[k] }, last ? { snap: { ids, tot, full } } : {});
      let r;
      for (let tr = 0; ; tr++) {
        try { r = await cl.call('promoIn', body); break; } catch (e) {
          if (tr < 1 && ['network', 'timeout', 'server'].includes(e.code)) { await sleep(3000); continue; }
          if (e.code === 'bad-op') { await set({ piOld: { at: Date.now(), ver: VER } }); rep = false; }
          throw e;
        }
      }
      sent += B[k].length;
      out.sent = sent;
      if (typeof r.dry === 'boolean') dry = r.dry;
      for (const key of PI_SUM) if (r.n && Number.isInteger(r.n[key]) && r.n[key] >= 0) out.n[key] = (out.n[key] || 0) + r.n[key];
      if (last) out.srvFull = r.full === true;
      wantRaw = r.raw === 1; // שרת ישן לא מבקש – לא נשלח
    }
    if (wantRaw && raws.length) for (const L of PIN.batches(raws, PIN.BATCH)) { if (Date.now() > dl) break; try { await cl.call('promoRaw', { run, raw: L }); out.raw = (out.raw || 0) + L.length; } catch (e) { break; } } // מבנה המבצעים המורכבים – תקלה כאן לא פוגעת בייבוא
    out.sent = sent;
    if (sent < items.length) { nL.err += items.length - sent; full = false; }
    out.full = full && out.srvFull === true;
    out.st = out.full ? 'ok' : 'part';
    return { ok: true, full: out.full };
  } catch (e) {
    out.code = e.code || 'fail'; out.msg = String(e.message || '').slice(0, 200);
    out.st = out.code === 'promo-sync-alarm' ? 'alarm' : 'fail';
    if (out.sent) out.st = out.st === 'alarm' ? 'alarm' : 'part';
    return { ok: false, code: out.code };
  } finally {
    if (tab) await inMain(tab, () => window.__cxHook && window.__cxHook.discover(false)).catch(() => {});
    out.end = Date.now();
    if (out.st === 'alarm') { halt = { at: out.end, run, c: 'promo-sync-alarm', aid: 'h' + out.end.toString(36) + Math.random().toString(36).slice(2, 10) }; await set({ promoHalt: halt }); }
    Object.assign(out.n, nL);
    await set({ promoSyncSt: out });
    busy = false;
    keepAlive(false);
    if (rep && out.code !== 'auth') {
      const c = /^[a-z0-9-]{1,30}$/.test(out.code || '') ? out.code : out.code ? 'fail' : undefined;
      const cl = await api();
      // אזעקה – אותו מסלול כמו בהעברת המבצעים: השרת עוצר את ההעברה האוטומטית ומתריע למנהל (aid); sent רק כשהשרת אישר
      if (halt) { const r = await cl.call('report', { run, kind: 'promo', st: 'alarm', c: halt.c, n: {}, aid: halt.aid }).catch(() => null); if (r && r.aid === halt.aid) await set({ promoHalt: Object.assign({}, halt, { sent: true }) }); }
      const n = {}; for (const k of Object.keys(out.n)) if (Number.isInteger(out.n[k]) && out.n[k] >= 0) n[k] = out.n[k];
      await cl.call('report', Object.assign({ run, kind: 'promoIn', st: out.st === 'run' ? 'fail' : out.st, n }, c ? { c } : {}, typeof dry === 'boolean' ? { dry } : {})).catch(() => {});
    }
  }
}
// ---------- הודעות ----------
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || sender.id !== chrome.runtime.id) return;
  if (m.t === 'cx-file') {
    const w = waiting.get(m.nonce);
    if (w && sender.tab && sender.tab.id === w.tabId && BO_RE.test(String(sender.url || ''))) w.resolve(m);
    return;
  }
  if (m.t === 'cx-pp') { if (sender.tab && onCaspit(sender.url)) ppRec(m).catch(() => {}); return; } // 0.1.36: האזנה למסוף האשראי
  if (!String(sender.url || '').startsWith(chrome.runtime.getURL(''))) return; // רק מהחלון הקופץ / עמוד ההגדרות
  handle(m).then(reply, (e) => reply({ ok: false, code: e.code || 'fail', msg: String(e.message || '') }));
  return true;
});
// 0.1.39: בדיקת הגשר למסוף האשראי – רק בלחיצה בחלון התוסף. שולחים פקודה אחת בלבד: 003 (מצב המסוף – לא חיוב ולא שום פעולה כספית)
// למארח Native Messaging משלנו (com.largepami.pinpad, נרשם ב-install-pinpad-bridge.cmd), שמפנה לתוכנת המסוף של כספית (PinPadAddon.exe).
// מנסים את צורת ההודעה שהתוסף של כספית שולח ({ positiveUseChannel, xml }), ואם התוכנה נסגרה / לא הבינה – גם { xml }. התשובה מנוקה (lib/pp.js) לפני שמירה ושליחה.
const NM_HOST = 'com.largepami.pinpad', NM_MS = 75e3;
let nmBusy = false;
function nmXml003(now) {
  const d = new Date(now), p = (n) => String(n).padStart(2, '0');
  const rid = d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  return '<Request>\n  <Command>003</Command>\n  <TimeoutInSeconds>60</TimeoutInSeconds>\n  <TermNo>1</TermNo>\n  <RequestId>' + rid + '</RequestId>\n</Request>';
}
// הודעת השגיאה של Chrome → קוד קצר
function nmErr(m) {
  const t = String(m || '');
  if (/not found/i.test(t)) return 'nm-missing';
  if (/forbidden/i.test(t)) return 'nm-forbidden';
  if (/exited/i.test(t)) return 'nm-exited';
  if (/communicating|invalid|message/i.test(t)) return 'nm-comm';
  return 'nm-fail';
}
function nmSend(msg, ms) {
  return new Promise((res) => {
    const t0 = Date.now();
    const to = setTimeout(() => res({ err: 'nm-timeout', ms: Date.now() - t0 }), ms);
    try {
      chrome.runtime.sendNativeMessage(NM_HOST, msg, (r) => {
        clearTimeout(to);
        const e = chrome.runtime.lastError;
        res(e ? { err: nmErr(e.message), raw: String(e.message || '').slice(0, 120), ms: Date.now() - t0 } : { reply: r === undefined ? null : r, ms: Date.now() - t0 });
      });
    } catch (e) { clearTimeout(to); res({ err: 'nm-fail', raw: String(e.message || '').slice(0, 120), ms: Date.now() - t0 }); }
  });
}
async function nmTest() {
  if (nmBusy || WP.busy) return { ok: false, code: 'busy' };
  nmBusy = true;
  try {
    if (WP.warming) await WP.warming; // 0.1.56: הבדיקה מפעילה את התוכנה מחדש – קודם משחררים את החיבור החם
    wpClose('test'); WP.badUntil = 0;
    // 0.1.48: המסוף עונה ל-003 רק עם מספר המסוף (בלעדיו: ResultCode 10036 – יומן כספית 15.12.2026). ידוע (ppTerm) – מצרפים
    const term = await get('ppTerm'), hasTerm = !!(term && /^\d{1,12}$/.test(term));
    const xml = hasTerm ? EMV.status003(Date.now(), term) : nmXml003(Date.now()), tries = [];
    for (const [shape, msg] of [['pos', { positiveUseChannel: true, xml }], ['xml', { xml }]]) {
      const r = await (self.__cxTest.nmSend || nmSend)(msg, NM_MS);
      tries.push({ shape, ms: r.ms, err: r.err || null, raw: r.raw ? PPL.mask(r.raw) : undefined, reply: r.err ? undefined : PPL.clean(r.reply, 0) });
      if (!r.err || r.err === 'nm-missing' || r.err === 'nm-forbidden') break; // ענה / לא מותקן – אין טעם בצורה השנייה
    }
    const last = tries[tries.length - 1];
    const res = { v: 1, kind: 'nm', ver: VER, at: Date.now(), ok: !last.err, code: last.err || 'ok', tries, term: hasTerm };
    await set({ nm: res });
    try { if (await get('token')) await (await api()).call('report', { kind: 'disc', data: res }); res.sent = true; } catch (e) { res.sent = false; }
    await set({ nm: res });
    return { ok: true, res };
  } finally { nmBusy = false; }
}

// 0.1.39: עמדת מסוף אשראי – חיוב מהקופה של האפליקציה (מכל מכשיר, גם מהטאבלט) במסוף שמחובר למחשב הזה.
// מודלקת רק בלחיצה בחלון התוסף (stn.on). לולאה: cxPP next (המתנה ארוכה, עד 25 שניות) → עבודה { id, amt } → 001 למסוף → cxPP done.
// מספר המסוף (TerminalId) נלמד מתשובת 003 ונשמר רק במחשב (ppTerm) – לא נשלח לשרת. תוצאה שלא נשלחה (ניתוק) נשמרת ב-stnPend ונשלחת שוב.
// לא נוגעים במסוף בזמן ריצה אחרת שלנו (nmBusy). הקופה של כספית באותו רגע – המסוף יחזיר שגיאה, והתוצאה תהיה "לא אושר" / "לא ודאי".
const EMV = self.CxEmv;
const STN_NM_MS = 120e3;
let stnRun = false;
const ppUrl = () => String(self.CX_CFG.api).replace(/\/cxBot$/, '/cxPP');
async function ppCall(body, ms) {
  const token = await get('token');
  if (!token) { const e = new Error('auth'); e.code = 'auth'; throw e; }
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), ms || 40e3);
  try {
    const r = await fetch(ppUrl(), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify(Object.assign({ ver: VER }, body)), signal: ac.signal });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) { const e = new Error(j.msg || 'http ' + r.status); e.code = j.reason || 'http-' + r.status; throw e; }
    return j;
  } finally { clearTimeout(to); }
}
const stnSet = async (o) => set({ stn: Object.assign({}, (await get('stn')) || {}, o) });
// מספר המסוף – מ-003 (פעם אחת, נשמר במחשב בלבד)
async function stnTerm(shape) {
  const t = await get('ppTerm');
  if (t && /^\d{1,12}$/.test(t)) return t;
  const r = await ppSendAny(shape, EMV.status003(Date.now()), 75e3);
  const term = r.err ? '' : (EMV.tags(EMV.xmlOf(r.reply)).TerminalId || '');
  if (!/^\d{1,12}$/.test(term)) { const e = new Error('no-term'); e.code = r.err || 'no-term'; throw e; }
  await set({ ppTerm: term });
  return term;
}
// 0.1.48: הסיבה בעברית, לקופה (גם בטאבלט)
function stnWhy(c) {
  if (c === 'no-term') return 'חסר מספר המסוף במחשב (בחלון הרובוט: "מספר המסוף")';
  if (c === 'nm-comm') return 'הקופה של כספית פתוחה במחשב ותופסת את המסוף – סגרו אותה ונסו שוב';
  if (c === 'nm-missing' || c === 'nm-forbidden') return 'הגשר למסוף לא מותקן במחשב';
  if (c === 'nm-timeout') return 'המסוף לא ענה';
  return 'המסוף לא זמין (' + String(c || 'fail').slice(0, 20) + ')';
}
// 0.1.50 (בקשת בעל העסק 15.12.2026): כשהקופה של כספית פתוחה, תוכנת המסוף (PinPadAddon) רצה אצלה ותופסת את המסוף – עותק שני שלנו נסגר מיד.
// אז שולחים את הבקשה בדיוק כמו הקופה של כספית: מתוך הלשונית שלה, chrome.runtime.sendMessage לתוסף של כספית ({ method:'pinpad_addon', useChannel, message:{xml} }
// – המבנה מדוח ההאזנה 12.12). שום דבר במסך הקופה לא משתנה (לא נוגעים ב-DOM); רק הודעה אחת לכל פקודה. אין לשונית / אין חיבור – הגשר הרגיל (nmSend).
const CX_PP_EXT = 'cmocchjblapfodknpnamoiebikflhobo'; // התוסף של כספית (allowed_origins של com.google.chrome.valu.pinpad_addon במחשב החנות)
async function cxTab() {
  const ts = await ppTabs();
  ts.sort((a, b) => (BO_RE.test(a.url) ? 1 : 0) - (BO_RE.test(b.url) ? 1 : 0)); // קודם דף הקופה, אחר כך המשרד האחורי
  return ts[0] || null;
}
// בתוך הלשונית של כספית (MAIN): הודעה אחת לתוסף של כספית → { reply } | { err, raw }
function cxPPIn(id, xml, ms) {
  return new Promise((res) => {
    const rt = window.chrome && window.chrome.runtime;
    if (!rt || typeof rt.sendMessage !== 'function') { res({ err: 'cx-noconn', raw: 'no-runtime' }); return; }
    let done = false;
    const fin = (o) => { if (!done) { done = true; clearTimeout(t); res(o); } };
    const t = setTimeout(() => fin({ err: 'nm-timeout' }), ms);
    try {
      rt.sendMessage(id, { method: 'pinpad_addon', useChannel: true, message: { xml } }, (r) => {
        const e = window.chrome.runtime.lastError;
        if (e) { const m = String(e.message || ''); fin({ err: /establish|receiving end|not exist|invalid/i.test(m) ? 'cx-noconn' : 'cx-err', raw: m.slice(0, 120) }); return; }
        fin({ reply: r === undefined ? null : r });
      });
    } catch (e) { fin({ err: 'cx-noconn', raw: String(e.message || '').slice(0, 120) }); }
  });
}
// תשובת התוסף של כספית: { request: { body, result: '<xml>' } } (דוח ההאזנה) – או מחרוזת / שדה result ישיר
function cxXml(r) {
  if (r && typeof r === 'object' && r.request && typeof r.request === 'object' && typeof r.request.result === 'string') return r.request.result;
  return EMV.xmlOf(r);
}
async function cxSend(tabId, xml, ms) {
  if (self.__cxTest.cxSend) return self.__cxTest.cxSend(tabId, xml, ms);
  const t0 = Date.now();
  let r;
  try { r = await inMain(tabId, cxPPIn, [CX_PP_EXT, xml, ms]); } catch (e) { r = { err: 'cx-noconn', raw: String(e.message || '').slice(0, 120) }; }
  if (!r || typeof r !== 'object') r = { err: 'cx-noconn' };
  if (r.err) return Object.assign({ ms: Date.now() - t0 }, r);
  const x = cxXml(r.reply);
  return x ? { reply: x, ms: Date.now() - t0 } : { err: 'cx-bad', ms: Date.now() - t0 };
}
// 0.1.56 (16.12.2026: חיוב מהטאבלט הגיע למסוף אחרי כחצי דקה): כל הפעלה של תוכנת המסוף (PinPadAddon) מחדש לוקחת כחצי דקה עד שהיא מדברת עם המסוף
// (בדיקת החיבור 15.12 – 43 שניות). הקופה של כספית מחזיקה אותה פתוחה (useChannel), ולכן אצלה זה מיידי. כאן: "חיבור חם" – בזמן שעמדת המסוף פועלת
// ואין לשונית קופה של כספית, מחזיקים חיבור אחד פתוח לתוכנת המסוף (connectNative), מחממים אותו בבדיקת מצב (003), והחיובים עוברים בו.
// לשונית קופה של כספית נפתחת → סוגרים מיד את החיבור (בסוף חיוב שבאמצע), כדי שכספית תקבל את המסוף. התוכנה לא נשארת פתוחה אחרי תשובה (או לא עונה) –
// לא מנסים שוב חצי שעה, והחיובים עוברים כמו קודם (הפעלה לכל חיוב).
const WP = { port: null, ok: false, warming: null, pend: null, busy: false, closeAfter: false, badUntil: 0, err: '', warmMs: null, at: 0 };
const isPosTab = (t) => !!(t && onCaspit(t.url || t.pendingUrl) && !BO_RE.test(t.url || t.pendingUrl));
function wpClose(why) {
  const p = WP.port, f = WP.pend;
  WP.port = null; WP.ok = false; WP.closeAfter = false;
  if (why) WP.err = String(why).slice(0, 30);
  if (p) { try { p.disconnect(); } catch (e) { /* */ } }
  if (f) f({ err: 'wp-drop', raw: 'closed:' + why });
}
function wpOpen() {
  const p = chrome.runtime.connectNative(NM_HOST);
  WP.port = p; WP.ok = false; WP.at = Date.now();
  p.onMessage.addListener((m) => { if (WP.port === p && WP.pend) WP.pend({ reply: m === undefined ? null : m }); });
  p.onDisconnect.addListener(() => {
    const e = chrome.runtime.lastError, m = String((e && e.message) || '');
    if (WP.port !== p) return;
    WP.port = null; WP.ok = false; WP.err = m ? nmErr(m) : 'wp-exit';
    if (WP.pend) WP.pend({ err: 'wp-drop', raw: m.slice(0, 120) });
  });
  return p;
}
// הודעה אחת בחיבור: התשובה הראשונה / ניתוק / זמן. dead = לא נשלח כלום (החיבור כבר מת) – מותר לשלוח בדרך אחרת
function wpPost(msg, ms) {
  if (self.__cxTest.wpPost) return self.__cxTest.wpPost(msg, ms);
  return new Promise((res) => {
    const t0 = Date.now();
    let port = WP.port;
    if (!port) { try { port = wpOpen(); } catch (e) { res({ err: 'wp-dead', raw: String(e.message || '').slice(0, 120), ms: 0 }); return; } }
    let to = null;
    const fin = (o) => { if (WP.pend !== fin) return; WP.pend = null; clearTimeout(to); res(Object.assign({ ms: Date.now() - t0 }, o)); };
    WP.pend = fin;
    to = setTimeout(() => fin({ err: 'nm-timeout' }), ms);
    try { port.postMessage(msg); } catch (e) { fin({ err: 'wp-dead', raw: String(e.message || '').slice(0, 120) }); }
  });
}
async function posTabOpen() { return isPosTab(await (self.__cxTest.cxTab || cxTab)()); } // cxTab: לשונית הקופה לפני המשרד האחורי
// חימום: רק כשהעמדה פועלת, מספר המסוף ידוע, אין לשונית קופה של כספית, ואין חיבור חם / חימום / בדיקת מסוף כרגע
function wpWarm() {
  if (self.__cxTest.wpOff) return null;
  if (WP.warming || WP.ok || WP.busy || nmBusy || Date.now() < WP.badUntil) return WP.warming;
  WP.warming = (async () => {
    const term = await get('ppTerm');
    if (!term || !/^\d{1,12}$/.test(term) || (await posTabOpen())) return;
    const nm = await get('nm');
    const shape = nm && nm.ok && nm.tries ? (nm.tries.find((x) => !x.err) || {}).shape : 'pos';
    const r = await wpPost(stnMsg(shape, EMV.status003(Date.now(), term)), NM_MS);
    if (r.err) { wpClose(r.err); WP.badUntil = Date.now() + (r.ms < 5000 ? 60e3 : 10 * 60e3); return; } // תפוס (כספית) – שוב בעוד דקה
    await sleep(1500);
    if (WP.port) { WP.ok = true; WP.err = ''; WP.warmMs = r.ms; if (WP.closeAfter || (await posTabOpen())) wpClose('pos'); }
    else { WP.badUntil = Date.now() + 30 * 60e3; WP.err = 'one-shot'; } // התוכנה נסגרה אחרי התשובה – אין חיבור חם
  })().catch(() => { wpClose('warm-fail'); WP.badUntil = Date.now() + 60e3; }).finally(() => { WP.warming = null; });
  return WP.warming;
}
// לשונית קופה של כספית נפתחת / נטענת → משחררים את המסוף (חיוב באמצע – מיד בסופו)
function wpPosSeen(t) { if (!isPosTab(t) || !WP.port) return; if (WP.busy || WP.warming) WP.closeAfter = true; else wpClose('pos'); }
chrome.tabs.onUpdated.addListener((tabId, ci, tab) => { if (ci && (ci.url || ci.status)) wpPosSeen(tab); });
chrome.tabs.onCreated.addListener((tab) => wpPosSeen(tab));
// פקודה אחת למסוף. via לתצוגה ולדיווח: cx – דרך הקופה של כספית (לשונית הקופה פתוחה – התוכנה כבר פועלת אצלה); wp – החיבור החם שלנו;
// nm – הפעלה חדשה של התוכנה (איטי); אם היא תפוסה מיד (nm-comm) ויש לשונית של כספית (גם המשרד האחורי) – דרך התוסף של כספית
async function ppSendAny(shape, xml, ms) {
  const tab = await (self.__cxTest.cxTab || cxTab)();
  if (tab && !BO_RE.test(tab.url)) {
    const r = await cxSend(tab.id, xml, ms);
    if (r.err !== 'cx-noconn') return Object.assign({ via: 'cx' }, r);
  }
  if (WP.warming) await WP.warming;
  if (WP.port && WP.ok) {
    WP.busy = true;
    let r;
    try { r = await wpPost(stnMsg(shape, xml), ms); } finally { WP.busy = false; }
    if (r.err) wpClose(r.err); else if (WP.closeAfter) wpClose('pos');
    if (r.err !== 'wp-dead') return Object.assign({ via: 'wp' }, r); // נשלח ונותק / לא ענה – לא שולחים שוב (אולי כבר חויב)
  }
  const r = Object.assign({ via: 'nm' }, await (self.__cxTest.nmSend || nmSend)(stnMsg(shape, xml), ms));
  if (r.err === 'nm-comm' && r.ms < 5000 && tab && BO_RE.test(tab.url)) {
    const c = await cxSend(tab.id, xml, ms);
    if (c.err !== 'cx-noconn') return Object.assign({ via: 'cx' }, c);
  }
  return r;
}
const stnMsg = (shape, xml) => (shape === 'xml' ? { xml } : { positiveUseChannel: true, xml });
// חיוב אחד במסוף → { st, appr?, last4?, msg? } לשרת. code – לתצוגה במחשב בלבד
// job.kind 'ref' (14.12.2026) = זיכוי להחזרה: אותה פקודה עם TranType 53 (EMV.refund001); הלקוח מעביר שוב את הכרטיס
async function stnCharge(job) {
  const ref = job.kind === 'ref';
  const nm = await get('nm');
  const shape = nm && nm.ok && nm.tries ? (nm.tries.find((x) => !x.err) || {}).shape : 'pos';
  let term;
  try { term = await stnTerm(shape); } catch (e) {
    return { r: { st: 'cancel', msg: stnWhy(e.code) + ' – ' + (ref ? 'לא זוכה' : 'לא חויב') }, code: 'term-' + (e.code || 'fail') }; // 001 לא נשלח
  }
  const ka = setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 20e3); // ה-service worker נשאר ער בזמן החיוב
  let r;
  try { r = await ppSendAny(shape, EMV.sale001(job.amt, term, Date.now(), ref), STN_NM_MS); } finally { clearInterval(ka); }
  // 0.1.48: nm-comm תוך שניות = עותק אחר של תוכנת המסוף (הקופה של כספית פתוחה) תופס אותו; העותק שלנו נסגר בלי לקרוא את הבקשה – לא נשלח כלום למסוף
  if (r.err === 'nm-comm' && r.ms < 5000) return { r: { st: 'cancel', msg: stnWhy('nm-comm') + ' – ' + (ref ? 'לא זוכה' : 'לא חויב') }, code: r.err };
  if (r.err === 'nm-missing' || r.err === 'nm-forbidden') return { r: { st: 'cancel', msg: 'הגשר למסוף לא מותקן במחשב – ' + (ref ? 'לא זוכה' : 'לא חויב') }, code: r.err };
  if (r.err) return { r: { st: 'unk', msg: 'אין תשובה מהמסוף – בדקו במסוף אם ' + (ref ? 'הזיכוי' : 'החיוב') + ' עבר' }, code: r.err, via: r.via };
  const c = EMV.classify001(EMV.xmlOf(r.reply));
  const out = { st: c.st };
  if (c.st === 'ok') { out.appr = c.appr; out.last4 = c.last4; if (c.brand) out.brand = c.brand; }
  if (c.msg) out.msg = c.msg;
  return Object.assign({ r: out, code: c.code, ms: r.ms, via: r.via }, c.shape ? { shape: String(c.shape).slice(0, 40) } : {});
}
// שליחת תוצאה – 3 ניסיונות; לא הצליח → stnPend (נשלח שוב בסבב הבא). שגיאה ודאית מהשרת (העסקה כבר הוכרעה / לא נלקחה) – לא חוזרים
async function stnDone(id, r) {
  for (let i = 0; i < 3; i++) {
    try { await ppCall({ op: 'done', id, r }, 20e3); return true; } catch (e) {
      if (/^(not-claimed|bad-res|bad-id|no-card-tx)$/.test(e.code)) return true;
      if (i < 2) await sleep(1500 * (i + 1));
    }
  }
  const p = (await get('stnPend')) || [];
  if (!p.some((x) => x.id === id)) p.push({ id, r, at: Date.now() });
  await set({ stnPend: p.slice(-20) });
  return false;
}
async function stnFlush() {
  const p = (await get('stnPend')) || [];
  if (!p.length) return;
  const left = [];
  for (const x of p) { if (Date.now() - x.at > 24 * 3600e3) continue; try { await ppCall({ op: 'done', id: x.id, r: x.r }, 20e3); } catch (e) { if (!/^(not-claimed|bad-res|bad-id|no-card-tx)$/.test(e.code)) left.push(x); } }
  await set({ stnPend: left });
}
async function stnLoop() {
  if (stnRun) return;
  stnRun = true;
  let fails = 0;
  // 0.1.48: Chrome מכבה service worker אחרי 30 שניות בלי קריאה ל-API של התוסף, וגם באמצע fetch (ההמתנה לעבודה – עד 25 שניות + רשת).
  // אז הלולאה מתה, והחיוב מהטאבלט חיכה עד ההתעוררות הבאה (התראה כל דקה) – דקה של המתנה (15.12.2026). פעימה כל 15 שניות כל עוד העמדה פועלת
  const ka = setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 15e3);
  try {
    for (;;) {
      const st = (await get('stn')) || {};
      if (!st.on || !(await get('token'))) return;
      await chrome.runtime.getPlatformInfo(); // מאפס את שעון ההירדמות של ה-service worker
      await stnFlush().catch(() => {});
      wpWarm(); // 0.1.56: חיבור חם למסוף (ברקע – לא עוצר את ההמתנה לעבודה)
      let j;
      try { j = await ppCall({ op: 'next' }, 40e3); fails = 0; } catch (e) {
        fails++;
        await stnSet({ err: String(e.code || 'net').slice(0, 30), errAt: Date.now() });
        if (e.code === 'auth' || e.code === 'biz-off') return;
        await sleep(Math.min(20e3, 2e3 * fails));
        continue;
      }
      if (j.off) { await stnSet({ off: true, beat: Date.now(), err: null }); await sleep(25e3); continue; }
      await stnSet({ off: false, beat: Date.now(), err: null });
      if (!j.job) continue;
      if (nmBusy) { await stnDone(j.job.id, { st: 'cancel', msg: 'המחשב היה באמצע בדיקת מסוף – ' + (j.job.kind === 'ref' ? 'לא זוכה' : 'לא חויב') }); continue; }
      nmBusy = true;
      let res;
      const t0 = Date.now();
      try { res = await stnCharge(j.job); } catch (e) { res = { r: { st: 'unk', msg: 'תקלה בעמדה – בדקו במסוף' }, code: 'crash' }; } finally { nmBusy = false; }
      await stnSet({ last: Object.assign({ at: Date.now(), amt: j.job.amt, kind: j.job.kind === 'ref' ? 'ref' : 'sale', st: res.r.st, code: String(res.code || '').slice(0, 30), ms: res.ms || null }, res.shape ? { shape: res.shape } : {}, res.via ? { via: res.via } : {}) });
      await stnDone(j.job.id, res.r);
      stnReport(j.job, res, Date.now() - t0).catch(() => {});
    }
  } finally { clearInterval(ka); stnRun = false; wpClose('stn-off'); }
}
// 0.1.56: דיווח זמנים לשרת אחרי כל חיוב (כדי לראות איפה הזמן הולך בלי צילומי מסך): דרך, זמן, תוצאה. בלי מספר כרטיס / אישור
async function stnReport(job, res, took) {
  if (!(await get('token'))) return;
  const data = { v: 1, kind: 'stn', ver: VER, at: Date.now(), took, ref: job.kind === 'ref', via: res.via || null, ms: res.ms || null, st: res.r && res.r.st, code: String(res.code || '').slice(0, 30), wp: { ok: WP.ok, err: WP.err || null, warmMs: WP.warmMs } };
  await (await api()).call('report', { kind: 'disc', data });
}
async function stnKick() { const st = await get('stn'); if (st && st.on) stnLoop().catch(() => { stnRun = false; }); }
async function stnToggle(on) {
  if (on) {
    const nm = await get('nm');
    if (!nm || !nm.ok) return { ok: false, code: 'stn-nm' };
    await stnSet({ on: true, since: Date.now(), err: null });
    stnKick();
  } else { await stnSet({ on: false }); wpClose('stn-off'); }
  return { ok: true };
}
async function handle(m) {
  if (m.t === 'status') {
    const [token, st, run, biz, disc, discSt, d] = await Promise.all([get('token'), get('st'), get('run'), get('biz'), get('disc'), get('discSt'), chrome.alarms.get('daily')]);
    return { ok: true, connected: !!token, backend: self.CX_CFG.backend, ver: VER, biz: biz || null, st: st || {}, sched: await sched(), next: d ? d.scheduledTime : null, busy,
      run: run ? { st: run.st, step: run.step, day: run.days && run.days[run.day], days: (run.days || []).length, err: run.err, retryAt: run.retryAt, manual: run.manual, req: !!run.req } : null,
      disc: disc ? { at: disc.at, size: disc.size, ok: !!(disc.rep && disc.rep.ok), login: !!(disc.rep && disc.rep.login) } : null, discSt: discSt || null, imp: (await sel()).importEnabled === true, upd: (await get('upd')) || null, today: (await get('todaySt')) || null, capsToday: !!((await get('caps')) || {}).today, hrs: (await get('hrsSt')) || null, prod: (await get('prodSt')) || null, promo: (await get('promoSt')) || null, promoHalt: (await get('promoHalt')) || null, pp: ppSum(await get('pp')), nm: (await get('nm')) ? { at: (await get('nm')).at, code: (await get('nm')).code } : null, stn: (await get('stn')) || null, term: (await get('ppTerm')) || '', stnPend: ((await get('stnPend')) || []).length, wp: { ok: WP.ok, err: WP.err || null } };
  }
  if (m.t === 'syncNow') { if (busy) return { ok: false, code: 'busy' }; startRun({ manual: true }).catch(() => {}); return { ok: true }; }
  if (m.t === 'disc') { if (busy) return { ok: false, code: 'busy' }; runDisc().catch(() => {}); return { ok: true }; }
  // 0.1.31: העברת מבצעים לכספית – רק מהחלון הקופץ, אחרי confirm עם מספר המבצעים (promoPeek)
  if (m.t === 'promoPeek') { if (!(await get('token'))) return { ok: false, code: 'auth' }; return promoPeek(); }
  if (m.t === 'promoPush') { if (busy) return { ok: false, code: 'busy' }; if (!(await get('token'))) return { ok: false, code: 'auth' }; if (!PROMO_IDS(m.ids)) return { ok: false, code: 'promo-ids' }; if (await get('promoHalt')) return { ok: false, code: 'promo-halted' }; promoPush(m.ids.slice()).catch(() => {}); return { ok: true }; }
  // 0.1.36: האזנה למסוף האשראי – הדלקה / עצירה ושליחה / שליחה חוזרת / הורדה
  if (m.t === 'ppStart') return ppStart();
  if (m.t === 'ppStop') return ppStop('stop');
  if (m.t === 'ppSend') return ppSend();
  if (m.t === 'nmTest') return nmTest(); // 0.1.39
  // 0.1.48: מספר המסוף (TerminalId) – מוקלד בחלון הרובוט; נשמר רק במחשב, לא נשלח לשרת. ריק = מחיקה
  if (m.t === 'setTerm') { const t = String(m.term || '').trim(); if (t && !/^\d{1,12}$/.test(t)) return { ok: false, code: 'bad-term' }; if (t) await set({ ppTerm: t }); else await chrome.storage.local.remove('ppTerm'); return { ok: true, term: t }; }
  if (m.t === 'stnOn') return stnToggle(true);
  if (m.t === 'stnOff') return stnToggle(false);
  if (m.t === 'getNM') { const r = await get('nm'); return r ? { ok: true, rep: r } : { ok: false, code: 'none' }; }
  if (m.t === 'getPP') { const p = await get('pp'); return p && (p.recs || p.other) ? { ok: true, rep: ppData(p) } : { ok: false, code: 'none' }; }
  if (m.t === 'getDisc') { const d = await get('disc'); return { ok: !!d, rep: d ? d.rep : null }; }
  if (m.t === 'sendDisc') {
    const d = await get('disc');
    if (!d) return { ok: false, code: 'none' };
    await (await api()).call('report', { kind: 'disc', data: d.rep });
    return { ok: true };
  }
  if (m.t === 'connect') {
    const token = String(m.token || '').trim();
    if (!A.TOKEN_RE.test(token)) return { ok: false, code: 'bad-token' };
    const r = await A.client({ url: self.CX_CFG.api, token, ver: VER }).call('hello', { mode: 'connect' });
    await set({ token, biz: { name: String((r.biz && r.biz.name) || '').slice(0, 60) } });
    await setupAlarms();
    return { ok: true, biz: String((r.biz && r.biz.name) || '') };
  }
  if (m.t === 'disconnect') {
    await chrome.storage.local.remove(['token', 'biz', 'run']);
    await chrome.alarms.clear('start'); await chrome.alarms.clear('retry');
    return { ok: true };
  }
  return { ok: false, code: 'bad-msg' };
}
// לבדיקות (Playwright): הפעלת טריגר ידנית
// discBr (0.1.13): היכרות הלקוחות בנחל לכיש לבד (בלי כל ההיכרות) + הסניף הנבחר אחרי
const brNowTest = async () => { brUndoN = 0; const tab = await ownTab(false); const cur = await brNow(tab); return { cur, undo: brUndoN }; }; // 0.1.51: בדיקות בלבד – החזרת 'ls' בכניסה
const discBrTest = async () => { const tab = await ownTab(false); const out = await discBranch(tab, await sel(), D.addDays(D.dayStr(Date.now(), (await sched()).tz), -1)); const r = await brRead(tab, await brCfg(), 5e3); return { out, cur: r && r.cur }; };
// hrsRun (0.1.14): שעות העובדים מיד, בלי חלון הבוקר – full: גם החודש הקודם אם now בימים 1–5 (כמו בלילה)
const hrsRunTest = async (o) => { const x = o || {}, now = x.now || Date.now(); return runHours('t' + Date.now(), HR.monthsFor(D.dayStr(now, (await sched()).tz), !x.full)); };
// promo (0.1.28): טופסי המבצע לבד (בלי כל ההיכרות), מרשימת המבצעים בכתובת הנתונה; 0.1.29 – בסוף מכבים את יומן הרשת (promoForms מדליק אותו)
const promoTest = async (h) => { const t = await ownTab(false); try { return await promoForms(t, h || '#/promotions'); } finally { await inMain(t, () => window.__cxHook && window.__cxHook.discover(false)).catch(() => {}); } };
// promoVals (0.1.33): ערכי המבצעים לבד (בלי כל ההיכרות), מרשימת המבצעים בכתובת הנתונה; יומן הרשת מודלק לפני ומכובה בסוף
// הנעילה busy גם כאן (כמו runDisc): בלעדיה alarm של חצי שעה מריץ prodTick באותה לשונית באמצע הבדיקה. מחכים לריצה שכבר רצה (עד 10 דקות)
const promoValsTest = async (h) => { for (const end = Date.now() + 600e3; busy && Date.now() < end;) await sleep(500); if (busy) return { st: 'busy' }; busy = true; let t; try { t = await ownTab(false); await inMain(t, () => window.__cxHook && window.__cxHook.discover(true)).catch(() => {}); return await promoVals(t, h || '#/advanced-promotions'); } finally { busy = false; await inMain(t, () => window.__cxHook && window.__cxHook.discover(false)).catch(() => {}); } };
self.__cxTest = { nmTest, nmXml003, nmSend: null, cxSend: null, cxTab: null, cxXml, wpPost: null, wpOff: null, wpWarm, WP, stnLoop, stnCharge, stnToggle, handle, ppUrl, ppStart, ppStop, ppTick, ppSend, promoVals: promoValsTest, promoSync, piAfter, promoPush, promoPeek, promoTick, promo: promoTest, discBr: discBrTest, brNow: brNowTest, sel, trigger, tick, startAuto, resume, setupAlarms, startRun, pollOnce, updInfo, updTick, todayTick, hoursTick, prodTick, hrsRun: hrsRunTest, bgPaintT: { on: (t) => inMain(t, bgPaintIn, [true]), off: (t) => inMain(t, bgPaintOffIn, []) }, updReq, reload: null, isBusy: () => busy };
