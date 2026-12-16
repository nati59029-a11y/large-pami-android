'use strict';
// 0.1.36: האזנה למסוף האשראי – בדיקת קצה לקצה (Chromium + התוסף + "קופה" מדומה של כספית + שרת cxBot מדומה).
// הקופה המדומה מחליפה הודעות עם "התוסף של כספית" בשלוש דרכים (window.postMessage, CustomEvent, ותשובה בחזרה), עם נתונים רגישים שתולים.
// בודקים: ההודעות נרשמות אחרי ניקוי, אף נתון רגיש לא נשמר ולא נשלח, הדף לא מקבל שום הודעה זרה ולא נלחץ בו כלום,
// התקנה מוקדמת אחרי טעינה מחדש, עצירה → דוח לשרת (report kind:'disc', data.kind:'pp'), ואחרי העצירה – כלום לא נרשם.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const fake = require('./fixtures/fake-cxbot.js');

const EXT_ID = 'mianlmahikfdnffiipdfpojnfjhcipbp';
const TOKEN = 'testbiz1.' + 'Q'.repeat(43);
const SECRETS = ['4580123412341234', '0881234', '123456782', '0012345', 'COHEN', 'רותם'];
// "הקופה" של כספית: sale() שולחת בקשת חיוב ל"תוסף של כספית" (window.postMessage), והתוסף המדומה עונה (postMessage) ומודיע ב-CustomEvent.
// seen – כל הודעות החלון שהדף קיבל (אסור שתהיה ביניהן הודעה של התוסף שלנו). posHits – לחיצות / שינויים (אסור שיהיו)
const POS = `<!doctype html><html dir="rtl"><body><h1>קופה</h1><button id="pay">אשראי</button><script>
window.seen = []; window.posHits = 0;
document.addEventListener('click', () => { window.posHits++; }, true);
window.addEventListener('message', (e) => {
  window.seen.push(e.data);
  const d = e.data;
  if (d && d.method === 'pinpad_addon' && !d.fromExt) {
    // "התוסף של כספית" עונה
    window.postMessage({ fromExt: true, method: 'pinpad_addon', text: JSON.stringify({ status: 0, result: 'OK', approval: '0012345', last4: '1234', cardHolder: 'COHEN/DAVID', track1: '%B4580123412341234^COHEN/DAVID^2712101?' }) }, '*');
    document.dispatchEvent(new CustomEvent('valu-emv-done', { detail: { emv: 'done', amount: 1250, terminal: '0881234' } }));
  }
});
window.sale = () => window.postMessage({ method: 'pinpad_addon', request_uri: 'com.google.chrome.valu.pinpad_addon', message: { data: JSON.stringify({ cmd: 'Sale', amount: 1250, cashier: 'רותם', terminalNumber: '0881234', cardNumber: '4580123412341234', id: '123456782' }) } }, '*');
window.noise = () => window.postMessage({ type: 'resize', w: 100 }, '*');
</script></body></html>`;

let ctx, srv, sw, tmp, ext;
const store = () => sw.evaluate(() => chrome.storage.local.get('pp')).then((o) => o.pp);
async function waitFor(fn, ms, what) {
  const end = Date.now() + (ms || 20e3);
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timeout waiting for ' + (what || 'condition'));
    await new Promise((r) => setTimeout(r, 300));
  }
}

test.before(async () => {
  srv = await fake.start({ token: TOKEN, days: [] });
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cxpp-'));
  ext = path.join(tmp, 'ext');
  execFileSync(process.execPath, [path.join(__dirname, '../build.js'), '--backend', 'local', '--api', `http://127.0.0.1:${srv.port}/cxBot`, '--out', ext], { stdio: 'pipe' });
  ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP caspit.valu.co.il 127.0.0.1', '--no-proxy-server'],
  });
  await ctx.route(/^https?:\/\/(?!(127\.0\.0\.1|localhost|caspit\.valu\.co\.il)[:/])/, (r) => r.abort());
  await ctx.route('https://caspit.valu.co.il/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: POS }));
  sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  await sw.evaluate((t) => chrome.storage.local.set({ token: t }), TOKEN);
});
test.after(async () => {
  if (ctx) await ctx.close();
  if (srv) await srv.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

test('האזנה למסוף: נרשם אחרי ניקוי, בלי לגעת בקופה, ודוח לשרת בעצירה', async () => {
  assert.equal(new URL(sw.url()).host, EXT_ID);
  const pos = await ctx.newPage();
  await pos.goto('https://caspit.valu.co.il/');
  // לפני ההדלקה – כלום לא נרשם
  await pos.evaluate(() => window.sale());
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(await store(), undefined);

  const st = await sw.evaluate(() => self.__cxTest.ppStart());
  assert.equal(st.ok, true);
  assert.ok(st.tabs >= 1, 'הלשונית של הקופה הודלקה');
  await pos.evaluate(() => { window.noise(); window.sale(); });
  const p1 = await waitFor(async () => { const p = await store(); return p && p.recs.length >= 3 ? p : null; }, 15e3, 'records');
  const vias = p1.recs.map((r) => r.via);
  assert.ok(vias.includes('msg'), 'הודעות חלון: ' + vias);
  assert.ok(vias.some((v) => v.startsWith('ev-')), 'CustomEvent: ' + vias);
  const req = p1.recs.find((r) => r.d && r.d.request_uri);
  assert.equal(req.d.method, 'pinpad_addon');
  assert.equal(req.d.message.data['{json}'].cmd, 'Sale');
  assert.equal(req.d.message.data['{json}'].amount, 1250);
  assert.equal(req.d.message.data['{json}'].cardNumber, '{s:16}');
  const res = p1.recs.find((r) => r.d && r.d.fromExt);
  assert.equal(res.d.text['{json}'].last4, '1234');
  assert.equal(res.d.text['{json}'].approval, '#7');
  assert.ok(p1.other.some((r) => r.keys && r.keys.type === 'string'), 'הודעה לא קשורה – רק מבנה');
  assert.ok(p1.info.length >= 1 && p1.info[0].d.path === '/');

  // הדף: אף הודעה זרה (של התוסף שלנו), אף לחיצה
  const seen = await pos.evaluate(() => JSON.stringify(window.seen));
  assert.ok(!seen.includes('__cx') && !seen.includes('cxpp'), 'הדף קיבל הודעה של התוסף: ' + seen.slice(0, 300));
  assert.equal(await pos.evaluate(() => window.posHits), 0);

  // טעינה מחדש בזמן ההאזנה: התקנה מוקדמת + הדלקה אחרי הטעינה
  const n1 = (await store()).recs.length;
  await pos.reload();
  await waitFor(async () => (await pos.evaluate(() => !!(window.__cxHook && window.__cxHook.ppStat().on))), 15e3, 'rearm after reload');
  assert.equal(await pos.evaluate(() => window.__cxHook.ppStat().inst), true);
  await pos.evaluate(() => window.sale());
  await waitFor(async () => (await store()).recs.length > n1, 15e3, 'records after reload');

  // החלון הקופץ מציג "פועלת"
  const pop = await ctx.newPage();
  await pop.goto(`chrome-extension://${EXT_ID}/popup.html`);
  await waitFor(async () => /פועלת/.test(await pop.textContent('#pp')), 10e3, 'popup status');
  assert.equal(await pop.textContent('#ppb'), 'עצירת ההאזנה ושליחת הדוח');
  await pop.close();

  // עצירה → דוח לשרת, בלי שום סוד
  const stop = await sw.evaluate(() => self.__cxTest.ppStop('stop'));
  assert.equal(stop.ok, true);
  const rep = srv.ops('report').find((c) => c.kind === 'disc' && c.data && c.data.kind === 'pp');
  assert.ok(rep, 'הדוח נשלח');
  assert.ok(rep.data.n >= 4);
  const all = JSON.stringify(rep.data) + JSON.stringify(await store());
  for (const s of SECRETS) assert.ok(!all.includes(s), 'leaked: ' + s);
  assert.ok(!/\d{5,}/.test(all.replace(/"(at|start|end|until)":\d+/g, '')), 'long number: ' + (all.match(/.{40}\d{5,}.{10}/) || [])[0]);
  const after = await store();
  assert.equal(after.on, false);
  assert.ok(after.sent && after.sent.at);
  assert.equal(after.nonce, undefined);
  assert.deepEqual(await sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((x) => x.id)), []);

  // אחרי העצירה – כלום לא נרשם
  const n2 = after.recs.length;
  await pos.evaluate(() => window.sale());
  await new Promise((r) => setTimeout(r, 800));
  assert.equal((await store()).recs.length, n2);
  assert.equal(await pos.evaluate(() => window.__cxHook.ppStat().live), false);
  // עצירה שנייה – לא שולחת שוב
  assert.equal((await sw.evaluate(() => self.__cxTest.ppStop('stop'))).ok, false);
});

test('האזנה למסוף: נגמר הזמן → נעצרת לבד ב-tick ושולחת', async () => {
  const before = srv.ops('report').length;
  await sw.evaluate(() => self.__cxTest.ppStart());
  await sw.evaluate(async () => { const { pp } = await chrome.storage.local.get('pp'); pp.until = Date.now() - 1; await chrome.storage.local.set({ pp }); });
  await sw.evaluate(() => self.__cxTest.ppTick());
  const p = await store();
  assert.equal(p.on, false);
  assert.equal(p.why, 'time');
  assert.ok(srv.ops('report').length > before);
});

// 0.1.39: בדיקת הגשר למסוף – בלי גשר מותקן: nm-missing (בלי ניסיון שני); עם תשובה מדומה: רק 003, תשובה מנוקה ונשלחת
test('0.1.39: בדיקת הגשר – לא מותקן, ואז תשובה מדומה של המסוף', async () => {
  const a = await sw.evaluate(() => self.__cxTest.nmTest());
  assert.equal(a.res.code, 'nm-missing');
  assert.equal(a.res.tries.length, 1);
  const b = await sw.evaluate(async () => {
    const sent = [];
    self.__cxTest.nmSend = async (m) => { sent.push(m); return sent.length === 1 ? { err: 'nm-exited', ms: 5 } : { reply: { result: '<Response><Command>3</Command><TerminalId>0881234</TerminalId><ResultCode>0</ResultCode><ShvaCommStatus>9</ShvaCommStatus></Response>' }, ms: 900 }; };
    try { return { r: await self.__cxTest.nmTest(), sent }; } finally { self.__cxTest.nmSend = null; }
  });
  assert.equal(b.sent.length, 2);
  for (const m of b.sent) assert.match(m.xml, /^<Request>\n  <Command>003<\/Command>[\s\S]*<RequestId>\d{14}<\/RequestId>\n<\/Request>$/);
  assert.equal(b.sent[0].positiveUseChannel, true);
  assert.equal(b.r.res.code, 'ok');
  const out = JSON.stringify(b.r.res);
  assert.ok(!out.includes('0881234'));
  assert.equal(b.r.res.tries[1].reply.result['{tags}'].ResultCode, '0');
  const st = await sw.evaluate(() => chrome.storage.local.get('nm')).then((o) => o.nm);
  assert.equal(st.code, 'ok');
});

// 0.1.39: עמדת מסוף אשראי – שרת cxPP מדומה (בתוך fetch של ה-service worker) ומארח מסוף מדומה
test('0.1.39: עמדת מסוף – לא מופעלת בלי בדיקת חיבור; עבודה → 003 (מספר מסוף) → 001 → done; תוצאה שלא נשלחה נשמרת', async () => {
  const r = await sw.evaluate(async () => {
    await chrome.storage.local.remove(['nm', 'stn', 'ppTerm', 'stnPend']);
    const a = await self.__cxTest.stnToggle(true);
    const calls = [], nmMsgs = [];
    let jobs = [{ id: 'K1_crabcdef01', amt: 4990, n: 1 }, { id: 'K1_crabcdef03', amt: 100, n: 1, kind: 'ref' }];
    let doneFail = 0;
    const of = self.fetch;
    self.fetch = async (url, o) => {
      if (!String(url).endsWith('/cxPP')) return of(url, o);
      const b = JSON.parse(o.body); calls.push(b);
      const J = (x, st) => new Response(JSON.stringify(x), { status: st || 200, headers: { 'content-type': 'application/json' } });
      if (b.op === 'next') { const job = jobs.shift() || null; if (!job) await chrome.storage.local.set({ stn: Object.assign((await chrome.storage.local.get('stn')).stn, { on: false }) }); return J({ ok: true, job }); }
      if (b.op === 'done') { if (doneFail-- > 0) return J({ ok: false, reason: 'internal' }, 500); return J({ ok: true, card: { st: b.r.st } }); }
      return J({ ok: false, reason: 'bad-op' }, 400);
    };
    self.__cxTest.nmSend = async (m) => {
      nmMsgs.push(m.xml);
      if (/<Command>003</.test(m.xml)) return { reply: { result: '<Response><Command>3</Command><TerminalId>0881234</TerminalId><ResultCode>0</ResultCode></Response>' }, ms: 5 };
      return { reply: { result: '<EMV_Output><ResultCode>0</ResultCode><Status>0</Status><AshStatus>0</AshStatus><AuthNo>0123456</AuthNo><Pan>458012******1234</Pan></EMV_Output>' }, ms: 9 };
    };
    try {
      await chrome.storage.local.set({ nm: { ok: true, code: 'ok', at: 1, tries: [{ shape: 'pos' }] } });
      const b = await self.__cxTest.stnToggle(true);
      await self.__cxTest.stnLoop();
      const st1 = await chrome.storage.local.get(['stn', 'ppTerm', 'stnPend']);
      // תוצאה שהשרת לא קיבל (3 ניסיונות) → stnPend
      jobs = [{ id: 'K1_crabcdef02', amt: 100, n: 1 }]; doneFail = 99;
      await chrome.storage.local.set({ stn: Object.assign(st1.stn, { on: true }) });
      await self.__cxTest.stnLoop();
      const st2 = await chrome.storage.local.get(['stnPend']);
      return { a, b, calls, nmMsgs, st1, pend: st2.stnPend };
    } finally { self.fetch = of; self.__cxTest.nmSend = null; await chrome.storage.local.remove(['stn', 'stnPend']); }
  });
  assert.equal(r.a.code, 'stn-nm');
  assert.equal(r.b.ok, true);
  assert.match(r.nmMsgs[0], /<Command>003</);
  assert.match(r.nmMsgs[1], /<Command>001<[\s\S]*<TerminalId>0881234<[\s\S]*<Amount>4990</);
  const done = r.calls.filter((c) => c.op === 'done');
  assert.deepEqual(done[0].r, { st: 'ok', appr: '0123456', last4: '1234' });
  assert.equal(done[0].id, 'K1_crabcdef01');
  // 14.12: זיכוי – TranType 53, בלי SwitchSend
  assert.match(r.nmMsgs[2], /<TranType>53<[\s\S]*<Amount>100</); assert.doesNotMatch(r.nmMsgs[2], /SwitchSend/); assert.match(r.nmMsgs[1], /<TranType>1</);
  assert.equal(done[1].id, 'K1_crabcdef03'); assert.equal(done[1].r.st, 'ok');
  assert.equal(r.st1.ppTerm, '0881234');
  assert.equal(r.st1.stn.last.st, 'ok'); assert.equal(r.st1.stn.last.kind, 'ref');
  assert.ok(!JSON.stringify(r.calls).includes('0881234'), 'מספר המסוף לא נשלח לשרת');
  assert.equal(r.nmMsgs.filter((x) => /<Command>003</.test(x)).length, 1, '003 פעם אחת – מספר המסוף נשמר');
  assert.equal(r.pend.length, 1); assert.equal(r.pend[0].id, 'K1_crabcdef02');
});

// 0.1.48: מספר המסוף מוקלד בחלון הרובוט (המסוף לא עונה ל-003 בלעדיו – ResultCode 10036); הקופה של כספית תופסת את המסוף → nm-comm מהיר = בוטל עם סיבה ברורה
test('0.1.48: setTerm; בדיקת חיבור עם מספר המסוף; no-term ו-nm-comm – הודעה ברורה ולא חויב', async () => {
  const r = await sw.evaluate(async () => {
    const T = self.__cxTest;
    await chrome.storage.local.remove(['ppTerm']);
    const bad = await T.handle({ t: 'setTerm', term: '12a' });
    const nmMsgs = [];
    let mode = 'noterm';
    T.nmSend = async (m) => {
      nmMsgs.push(m.xml);
      if (mode === 'comm') return { err: 'nm-comm', raw: 'Error when communicating with the native messaging host.', ms: 380 };
      if (/<Command>003</.test(m.xml)) return { reply: { result: '<Response><Command>3</Command><ResultCode>10036</ResultCode><Status>2000</Status><AshStatus>417</AshStatus></Response>' }, ms: 5 };
      return { reply: { result: '<EMV_Output><ResultCode>0</ResultCode></EMV_Output>' }, ms: 5 };
    };
    try {
      const t0 = await T.nmTest();
      const c1 = await T.stnCharge({ id: 'K1_x1', amt: 100 });
      const ok = await T.handle({ t: 'setTerm', term: ' 6328947 ' });
      const st = await T.handle({ t: 'status' });
      nmMsgs.length = 0;
      const t1 = await T.nmTest();
      mode = 'comm';
      const c2 = await T.stnCharge({ id: 'K1_x2', amt: 100 });
      const c3 = await T.stnCharge({ id: 'K1_x3', amt: 100, kind: 'ref' });
      const clr = await T.handle({ t: 'setTerm', term: '' });
      const left = (await chrome.storage.local.get('ppTerm')).ppTerm;
      return { bad, t0: t0.res, c1, ok, term: st.term, msg003: nmMsgs[0], t1: t1.res, c2, c3, clr, left };
    } finally { T.nmSend = null; await chrome.storage.local.remove(['ppTerm', 'nm']); }
  });
  assert.equal(r.bad.code, 'bad-term');
  assert.equal(r.t0.ok, true); assert.equal(r.t0.term, false);
  assert.equal(r.c1.r.st, 'cancel'); assert.match(r.c1.r.msg, /חסר מספר המסוף/); assert.match(r.c1.r.msg, /לא חויב/);
  assert.equal(r.ok.term, '6328947'); assert.equal(r.term, '6328947');
  assert.match(r.msg003, /<Command>003<\/Command>[\s\S]*<TerminalId>6328947</); assert.equal(r.t1.term, true);
  assert.equal(r.c2.r.st, 'cancel'); assert.match(r.c2.r.msg, /הקופה של כספית/); assert.match(r.c2.r.msg, /לא חויב/);
  assert.equal(r.c3.r.st, 'cancel'); assert.match(r.c3.r.msg, /לא זוכה/);
  assert.equal(r.clr.ok, true); assert.equal(r.left, undefined);
});

// 0.1.50: הקופה של כספית פתוחה → החיוב נשלח דרכה (התוסף של כספית), לא דרך הגשר; אין חיבור שם → הגשר; תשובת התוסף של כספית { request: { result } }
test('0.1.50: חיוב דרך הקופה של כספית כשהיא פתוחה; אין חיבור שם – הגשר', async () => {
  const r = await sw.evaluate(async () => {
    const T = self.__cxTest;
    await chrome.storage.local.set({ ppTerm: '6328947' });
    const cx = [], nm = [];
    let cxMode = 'ok';
    T.cxTab = async () => ({ id: 77, url: 'https://caspit.valu.co.il/' });
    T.cxSend = async (tabId, xml) => {
      cx.push({ tabId, xml });
      if (cxMode === 'noconn') return { err: 'cx-noconn', ms: 3 };
      if (cxMode === 'timeout') return { err: 'nm-timeout', ms: 120000 };
      return { reply: T.cxXml({ request: { body: { xml }, result: '<?xml version="1.0"?><EMV_Output><ResultCode>0</ResultCode><Status>0</Status><AshStatus>0</AshStatus><AuthManpikNo>0766964</AuthManpikNo><Pan>458012******1234</Pan><CardName>בהז הזיו</CardName></EMV_Output>' } }), ms: 9 };
    };
    T.nmSend = async (m) => { nm.push(m.xml); return { reply: { result: '<EMV_Output><ResultCode>0</ResultCode><Status>0</Status><AshStatus>0</AshStatus><AuthNo>0123456</AuthNo><Pan>458012******9876</Pan></EMV_Output>' }, ms: 5 }; };
    try {
      const a = await T.stnCharge({ id: 'K1_a', amt: 100 });
      cxMode = 'noconn';
      const b = await T.stnCharge({ id: 'K1_b', amt: 100 });
      cxMode = 'timeout';
      const c = await T.stnCharge({ id: 'K1_c', amt: 100 });
      T.cxTab = async () => null;
      const d = await T.stnCharge({ id: 'K1_d', amt: 100 });
      return { a, b, c, d, cx, nmN: nm.length };
    } finally { T.cxSend = null; T.cxTab = null; T.nmSend = null; await chrome.storage.local.remove(['ppTerm']); }
  });
  assert.equal(r.a.via, 'cx'); assert.deepEqual(r.a.r, { st: 'ok', appr: '0766964', last4: '1234', brand: 'ויזה זהב' });
  assert.equal(r.cx[0].tabId, 77); assert.match(r.cx[0].xml, /<Command>001<[\s\S]*<TerminalId>6328947<[\s\S]*<Amount>100</);
  assert.equal(r.b.via, 'nm'); assert.equal(r.b.r.last4, '9876');
  assert.equal(r.c.via, 'cx'); assert.equal(r.c.r.st, 'unk', 'נשלח דרך כספית ולא חזרה תשובה – לא ודאי, לא מנסים שוב בגשר');
  assert.equal(r.d.via, 'nm');
  assert.equal(r.nmN, 2);
});

// 0.1.56: חיבור חם למסוף – חימום ב-003, חיובים בחיבור (בלי הפעלה מחדש); לשונית קופה של כספית → החיבור נסגר והחיוב דרך כספית;
// לשונית המשרד האחורי בלבד – לא דרך כספית, אלא אם התוכנה תפוסה מיד (nm-comm); ניתוק אחרי השליחה – לא ודאי, בלי שליחה חוזרת
test('0.1.56: חיבור חם למסוף; לשונית הקופה משחררת אותו; המשרד האחורי רק כגיבוי', async () => {
  const r = await sw.evaluate(async () => {
    const T = self.__cxTest, W = T.WP, out = {};
    await chrome.storage.local.set({ ppTerm: '6328947' });
    const wp = [], nm = [], cx = [];
    let tab = null, wpMode = 'ok', nmMode = 'ok';
    const OK = '<EMV_Output><ResultCode>0</ResultCode><Status>0</Status><AshStatus>0</AshStatus><AuthManpikNo>0766964</AuthManpikNo><Pan>458012******4321</Pan></EMV_Output>';
    T.cxTab = async () => tab;
    T.cxSend = async (id, xml) => { cx.push(xml); return { reply: OK, ms: 4 }; };
    T.nmSend = async (m) => { nm.push(m.xml); return nmMode === 'comm' ? { err: 'nm-comm', ms: 300 } : { reply: { result: OK }, ms: 30000 }; };
    T.wpPost = async (m) => {
      wp.push(m.xml);
      if (!W.port) W.port = { disconnect() { W.port = null; } };
      if (wpMode === 'drop') { W.port = null; return { err: 'wp-drop', ms: 50 }; }
      return { reply: { result: /<Command>003/.test(m.xml) ? '<Response><Command>3</Command><ResultCode>0</ResultCode></Response>' : OK }, ms: 40 };
    };
    try {
      if (W.warming) await W.warming.catch(() => {});
      W.badUntil = 0; W.port = null; W.ok = false; // לולאת עמדה בבדיקות קודמות ניסתה חיבור אמיתי (אין תוכנת מסוף כאן)
      await T.wpWarm();
      out.warm = { ok: W.ok, first: wp[0] };
      out.a = await T.stnCharge({ id: 'K1_wa', amt: 100 });
      tab = { id: 9, url: 'https://caspit.valu.co.il/bo/' }; // משרד אחורי בלבד – עדיין החיבור החם
      out.b = await T.stnCharge({ id: 'K1_wb', amt: 100 });
      wpMode = 'drop';
      out.c = await T.stnCharge({ id: 'K1_wc', amt: 100 });
      out.afterDrop = { ok: W.ok, port: !!W.port };
      nmMode = 'comm'; // התוכנה תפוסה (כספית) ויש לשונית משרד אחורי → דרך התוסף של כספית
      out.d = await T.stnCharge({ id: 'K1_wd', amt: 100 });
      tab = { id: 8, url: 'https://caspit.valu.co.il/' }; // לשונית הקופה – ישר דרך כספית
      out.e = await T.stnCharge({ id: 'K1_we', amt: 100 });
      out.n = { wp: wp.length, nm: nm.length, cx: cx.length };
      const st = await T.handle({ t: 'status' });
      out.stWp = st.wp;
      return out;
    } finally { T.wpPost = null; T.cxSend = null; T.cxTab = null; T.nmSend = null; W.port = null; W.ok = false; W.badUntil = 0; await chrome.storage.local.remove(['ppTerm']); }
  });
  assert.equal(r.warm.ok, true); assert.match(r.warm.first, /<Command>003<[\s\S]*<TerminalId>6328947</);
  assert.equal(r.a.via, 'wp'); assert.equal(r.a.r.st, 'ok'); assert.equal(r.a.r.last4, '4321');
  assert.equal(r.b.via, 'wp');
  assert.equal(r.c.via, 'wp'); assert.equal(r.c.r.st, 'unk', 'נשלח ונותק – לא ודאי, לא נשלח שוב');
  assert.deepEqual(r.afterDrop, { ok: false, port: false });
  assert.equal(r.d.via, 'cx'); assert.equal(r.d.r.st, 'ok');
  assert.equal(r.e.via, 'cx');
  assert.deepEqual(r.n, { wp: 4, nm: 1, cx: 2 });
  assert.equal(typeof r.stWp, 'object');
});
