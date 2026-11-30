'use strict';
// טופס באתר (W1/W2, 29.11.2026): בדיקות יחידה – חסימות כתובת, טביעת מבנה, ניקוי שדות, בחירת הקישור מהמייל, קריאה בלי דפדפן (W1), צעדי התוכנית.
// בלי רשת ובלי אמולטור.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const G = require('../functions/lib/sec-web-guard');
const P = require('../functions-forms/lib/page');
const S = require('../functions/lib/sec-th');
const WEB = require('../functions/secretary-fweb');

test('שני העותקים של בדיקות הכתובת זהים בייט־בבייט (functions ↔ functions-forms)', () => {
  const a = fs.readFileSync(path.join(__dirname, '../functions/lib/sec-web-guard.js'));
  const b = fs.readFileSync(path.join(__dirname, '../functions-forms/lib/guard.js'));
  assert.ok(a.equals(b), 'שנו את שני הקבצים יחד');
});
test('ipBad: פנימי / פרטי / metadata / IPv6 פנימי / IPv4 בתוך IPv6 – חסום; ציבורי – מותר', () => {
  for (const ip of ['10.0.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
    '::1', '::', 'fc00::1', 'fd12:3456::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::1', 'ff02::1', 'x', '', '1.2.3']) assert.equal(G.ipBad(ip), true, ip);
  for (const ip of ['8.8.8.8', '93.184.216.34', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8', '2a00:1450:4001::200e']) assert.equal(G.ipBad(ip), false, ip);
});
test('urlCheck: רק https ציבורי, פורט 443, בלי IP / משתמש / שמות פנימיים / מקצרים', () => {
  assert.deepEqual(G.urlCheck('https://Forms.Example.com/a?b=1#x'), { ok: true, url: 'https://forms.example.com/a?b=1', host: 'forms.example.com' });
  const why = (u) => G.urlCheck(u).why;
  assert.equal(why('http://example.com/'), 'http');
  assert.equal(why('ftp://example.com/'), 'http');
  assert.equal(why('javascript:alert(1)'), 'http');
  assert.equal(why('https://example.com:8443/'), 'port');
  assert.equal(why('https://user:pw@example.com/'), 'url');
  for (const u of ['https://127.0.0.1/', 'https://[::1]/', 'https://2130706433/', 'https://0x7f000001/', 'https://0177.0.0.1/', 'https://10.1.1.1/']) assert.equal(why(u), 'ip', u);
  for (const u of ['https://localhost/', 'https://a.localhost/', 'https://intranet/', 'https://x.internal/', 'https://metadata.google.internal/', 'https://printer.local/', 'https://x.corp/']) assert.equal(why(u), 'host', u);
  assert.equal(why('https://bit.ly/abc'), 'short');
  assert.equal(why('https://exa mple.com/'), 'url');
  assert.equal(why('https://' + 'a'.repeat(2001) + '.com/'), 'url');
  assert.equal(G.urlCheck('https://forms.gle/x').ok, true);
  assert.equal(G.urlCheck('https://x.test:4443/', { ports: [4443] }).ok, true, 'פורט אחר – רק בבדיקות');
});
test('hostAllowed: בדיוק הדומיין שאושר (בלי תת־דומיינים), ו-forms.gle → docs.google.com בלבד', () => {
  assert.equal(G.hostAllowed('forms.example.com', ['forms.example.com']), true);
  assert.equal(G.hostAllowed('evil.forms.example.com', ['forms.example.com']), false);
  assert.equal(G.hostAllowed('example.com', ['forms.example.com']), false);
  assert.equal(G.hostAllowed('forms.example.com.evil.com', ['forms.example.com']), false);
  assert.equal(G.hostAllowed('docs.google.com', ['forms.gle']), true);
  assert.equal(G.hostAllowed('accounts.google.com', ['forms.gle']), false);
  assert.equal(G.hostAllowed('', ['']), false);
});
test('cleanFields: מזהים, סוגים סגורים, תוויות מנוקות ומקוצרות (בלי תווי כיווניות), עד 80 שדות', () => {
  const f = G.cleanFields([{ id: 'w1', t: 'txt', lab: '  שם‮ העסק\n\n' + 'x'.repeat(300), req: true, name: 'n' }, { id: 'w2', t: 'evil', lab: 'x' }, { id: 'bad', t: 'txt' },
    { id: 'w3', t: 'rad', lab: 'סוג', opts: ['א', '', 'ב', 5] }, { id: 'w1', t: 'txt', lab: 'כפול' }, { id: 'w4', t: 'chk', name: 'agree' }]);
  assert.deepEqual(f.map((x) => x.id), ['w1', 'w3', 'w4']);
  assert.equal(f[0].lab.length, 120); assert.ok(!/[‮\n]/.test(f[0].lab)); assert.equal(f[0].req, true);
  assert.deepEqual(f[1].opts, ['א', 'ב']);
  assert.equal(f[2].lab, 'agree');
  assert.equal(G.cleanFields(Array.from({ length: 200 }, (_, i) => ({ id: 'w' + (i + 1), t: 'txt' }))).length, 80);
});
test('fpOf: שינוי בשדה / תווית / חובה / אפשרות / כתובת השליחה → טביעה אחרת; פרמטרים בכתובת לא משנים', () => {
  const base = { action: 'https://f.example.com/send?tok=1', fields: [{ id: 'w1', t: 'txt', lab: 'שם', name: 'n', req: true }, { id: 'w2', t: 'sel', lab: 'עיר', name: 'c', opts: ['א', 'ב'] }] };
  const fp = G.fpOf(base);
  assert.match(fp, /^[0-9a-f]{64}$/);
  assert.equal(G.fpOf(Object.assign({}, base, { action: 'https://f.example.com/send?tok=2' })), fp);
  const mod = (fn) => { const b = JSON.parse(JSON.stringify(base)); fn(b); return G.fpOf(b); };
  assert.notEqual(mod((b) => { b.fields[0].lab = 'שם מלא'; }), fp);
  assert.notEqual(mod((b) => { b.fields[0].req = false; }), fp);
  assert.notEqual(mod((b) => { b.fields[1].opts.push('ג'); }), fp);
  assert.notEqual(mod((b) => { b.fields[0].t = 'date'; }), fp);
  assert.notEqual(mod((b) => { b.action = 'https://evil.example/send'; }), fp);
  assert.notEqual(mod((b) => { b.fields.push({ id: 'w3', t: 'txt', lab: 'IBAN' }); }), fp);
});
test('cleanVals / valsSha: רק שדות מהרשימה; sha לא תלוי בסדר', () => {
  const F = [{ id: 'w1' }, { id: 'w2' }];
  assert.deepEqual(G.cleanVals({ w1: 'א', w9: 'x', w2: 5, __proto__: { w2: 'y' } }, F), { w1: 'א' });
  assert.equal(G.valsSha({ a: '1', b: '2' }), G.valsSha({ b: '2', a: '1' }));
  assert.notEqual(G.valsSha({ a: '1' }), G.valsSha({ a: '2' }));
});
test('page.checkReq: הדפדפן בודק שוב את הכתובת, הדומיין, הטביעה והערכים (לא סומך על הקורא)', () => {
  assert.equal(P.checkReq({ op: 'scan', url: 'https://a.example/f', allow: ['a.example'] }).host, 'a.example');
  assert.equal(P.checkReq({ op: 'scan', url: 'https://a.example/f', allow: ['b.example'] }).stop, 'dom');
  assert.equal(P.checkReq({ op: 'scan', url: 'https://10.0.0.1/f', allow: ['10.0.0.1'] }).stop, 'ip');
  assert.equal(P.checkReq({ op: 'click', url: 'https://a.example/f', allow: ['a.example'] }).stop, 'url');
  assert.equal(P.checkReq({ op: 'submit', url: 'https://a.example/f', allow: ['a.example'] }).stop, 'changed');
  assert.equal(P.checkReq({ op: 'shot', url: 'https://a.example/f', allow: ['a.example'], fp: 'a'.repeat(64), vals: { 'w1': 'x'.repeat(501) } }).stop, 'fields');
  assert.equal(P.checkReq({ op: 'shot', url: 'https://a.example/f', allow: ['a.example'], fp: 'a'.repeat(64), vals: { evil: 'x' } }).stop, 'fields');
  assert.equal(P.dateIso('01/02/2020'), '2020-02-01'); assert.equal(P.dateIso('2020-02-01'), '2020-02-01'); assert.equal(P.dateIso('מחר'), null);
});
test('בחירת הקישור מהמייל (בקוד): אתר טפסים / ליד המילה "טופס"; כתובות פנימיות ו-http לא נבחרות', () => {
  assert.equal(WEB.pickUrl('אתר החברה https://www.firm.example.com ונא למלא https://docs.google.com/forms/d/e/x/viewform.'), 'https://docs.google.com/forms/d/e/x/viewform');
  assert.equal(WEB.pickUrl('האתר שלנו https://www.firm.example.com/ ואת הטופס כאן: https://firm.example.com/join'), 'https://firm.example.com/join');
  assert.equal(WEB.pickUrl('רק https://www.firm.example.com/about'), 'https://www.firm.example.com/about');
  assert.equal(WEB.pickUrl('נא למלא http://firm.example.com/f https://192.168.1.1/f https://localhost/f'), '');
  assert.deepEqual(WEB.urlsOf('https://a.example.com/x), https://a.example.com/x'), ['https://a.example.com/x']);
});
test('W1 בלי דפדפן: Google Forms → שדות + קישור ממולא (רק ערכים ודאיים, בלי בנק); HTML רגיל → שדות ועצירות', () => {
  const data = [null, [null, [[1, 'שם', null, 0, [[501, null, 1]]], [2, 'עיר', null, 3, [[502, [['תל אביב'], ['חיפה']], 0]]], [3, 'קובץ', null, 13, [[503]]]]]];
  const g = WEB.gForm('<script>var FB_PUBLIC_LOAD_DATA_ = ' + JSON.stringify(data) + ';</script>', 'https://docs.google.com/forms/d/e/AA/viewform');
  assert.deepEqual(g.fields.map((f) => [f.id, f.t, f.lab, f.req]), [['w1', 'txt', 'שם', true], ['w2', 'sel', 'עיר', false]]);
  assert.deepEqual(g.ent, { w1: 501, w2: 502 });
  const link = WEB.prefill(g.base, g.ent, [{ id: 'w1', ok: true, val: 'דנה & בניו' }, { id: 'w2', ok: false, val: '', sug: 'חיפה' }]);
  assert.equal(link, 'https://docs.google.com/forms/d/e/AA/viewform?usp=pp_url&entry.501=' + encodeURIComponent('דנה & בניו'));
  assert.equal(WEB.prefill(g.base, g.ent, [{ id: 'w1', ok: true, val: '1', sens: 'bank' }]), g.base + '?usp=pp_url');
  const h = WEB.staticForm('<form><label for="a">שם העסק</label><input id="a" name="biz" required><input type="hidden" name="h"><select name="c"><option>א</option><option>ב</option></select><input type="radio" name="r" value="x"><input type="radio" name="r" value="y"></form>');
  assert.deepEqual(h.fields.map((f) => [f.t, f.lab, f.req]), [['txt', 'שם העסק', true], ['sel', 'c', false], ['rad', 'r', false]]);
  assert.deepEqual(h.fields[2].opts, ['x', 'y']);
  assert.equal(h.stop, '');
  assert.equal(WEB.staticForm('<form><input name="u"><input type="password" name="p"></form>').stop, 'pw');
  assert.equal(WEB.staticForm('<form><input name="u"></form><div class="g-recaptcha"></div>').stop, 'captcha');
  assert.equal(WEB.staticForm('<form><input name="u"><input type="file" name="f"></form>').stop, 'file');
  assert.equal(WEB.staticForm('<p>אין טופס</p>').stop, 'no-form');
});
test('צעדי התוכנית: form מקישור רק מהקישור שהשרת בחר; web רק אחרי form של אתר; fsend לא לטופס אתר', () => {
  const ctx = { urls: ['https://a.example/f'], to: ['x@y.example'] };
  assert.equal(S.cleanPlan([{ k: 'form', a: { src: { t: 'url', u: 'https://a.example/f' } } }, { k: 'web' }, { k: 'done' }], ctx).ok, true);
  assert.deepEqual(S.cleanPlan([{ k: 'form', a: { src: { t: 'url', u: 'https://evil.example/f' } } }, { k: 'web' }], ctx).errs, [{ i: 0, why: 'bad-src' }]);
  assert.deepEqual(S.cleanPlan([{ k: 'form', a: { src: { t: 'url', u: 'https://a.example/f', x: 1 } } }], ctx).errs, [{ i: 0, why: 'bad-src' }]);
  assert.deepEqual(S.cleanPlan([{ k: 'web' }], ctx).errs, [{ i: 0, why: 'web-no-form' }]);
  assert.deepEqual(S.cleanPlan([{ k: 'form', a: { src: { t: 'att', i: 0 } } }, { k: 'web' }], ctx).errs, [{ i: 1, why: 'web-no-form' }]);
  assert.deepEqual(S.cleanPlan([{ k: 'form', a: { src: { t: 'url', u: 'https://a.example/f' } } }, { k: 'fsend', a: { text: 'x', to: 'x@y.example' } }], ctx).errs, [{ i: 1, why: 'fsend-web' }]);
  assert.deepEqual(S.cleanPlan([{ k: 'form', a: { src: { t: 'url', u: 'https://a.example/f' } } }, { k: 'web', a: { to: 'x' } }], ctx).errs, [{ i: 1, why: 'bad-args' }]);
  assert.equal(S.cleanPlan([{ k: 'form', a: { src: { t: 'url', u: 'https://a.example/f' } } }, { k: 'web' }, { k: 'web' }], ctx).errs[0].why, 'two-web');
  assert.equal(S.cleanPlan([{ k: 'form', a: { src: { t: 'att', i: 1 } } }, { k: 'fsend', a: { text: 'x', to: 'x@y.example' } }], ctx).ok, true, 'טופס קובץ – בלי שינוי');
});
test('proxy: DNS איטי – אם בזמן הבירור עברנו לשלב השליחה (only + unlock), חיבור לאתר אחר נדחה בלי לפתוח חיבור', async () => {
  const PX = require('../functions-forms/lib/proxy');
  const net = require('node:net');
  let dialed = 0, release;
  const gate = new Promise((ok) => { release = ok; });
  const px = await PX.start({
    ports: ['443'],
    lookup: async (h) => { if (h === 'slow.example') await gate; return [{ address: '93.184.216.34' }]; },
    dial: () => { dialed++; return { host: '127.0.0.1', port: 9 }; },
  });
  const port = Number(px.url.split(':').pop());
  try {
  const sock = net.connect(port, '127.0.0.1');
  let got = '';
  sock.on('data', (d) => { got += d.toString(); });
  const closed = new Promise((ok) => sock.on('close', ok));
  sock.on('error', () => {});
  sock.write('CONNECT slow.example:443 HTTP/1.1\r\nHost: slow.example:443\r\n\r\n');
  await new Promise((ok) => setTimeout(ok, 100)); // הבקשה ממתינה ל-DNS
  px.only(['form.example']); px.unlock();
  release();
  await closed;
  assert.match(got, /^HTTP\/1\.1 403/);
  assert.equal(dialed, 0, 'לא נפתח חיבור לאתר שלא אושר');
  assert.deepEqual(px.denied.map((d) => d.why), ['only']);
  } finally { await px.close(); }
});
