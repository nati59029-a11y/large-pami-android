'use strict';
// ספיישל פרינט (29.11.2026, שלב 4): מיילים ללקוח – lib/sp-mail.js דרך פעולות הכסף של sp.js (after) ו-spSend, מול אמולטור Firestore + Google מדומה.
// SMTP והתראות הטלפון מדומים (setDeps). אין שליחה אמיתית. מ-6.12.2026 מיילים ללקוח רק דרך Gmail – SMTP מדומה רק כדי לוודא שלא נשלח דרכו.
const E = require('./sp-mail-env');
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { X, GO, A, MGR, EMP, MB, SHOP, get, coll, put, gcall, scall, rid, connect } = E;

before(E.start);
after(E.stop);
beforeEach(E.seed);

const NOW = Date.UTC(2026, 10, 29, 10, 0);
const CUST = 'cust@client.example';
async function sell(o) {
  const r = await scall('spLoad', MGR, Object.assign({ cust: { n: 'רינה כהן', ph: '050-1234567', em: CUST }, t: 'basic', start: '2026-11-01', reqId: rid(), mail: { skip: true } }, o || {}), { now: NOW });
  assert.ok(r.ok, JSON.stringify(r));
  return r.r;
}
const print = (p, o, uid) => scall('spUse', uid || EMP, Object.assign({ p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() }, o || {}), { now: NOW });
const setModes = (modes, extra) => scall('spCfgSet', MGR, { mail: Object.assign({ modes }, extra || {}) });
const spm = async () => (await coll(`b/${A}/spm`)).filter((d) => !/^gm/.test(d.kind));

describe('מצבי מייל: לשאול (ברירת מחדל) / כבוי / אוטומטי', () => {
  it('ברירת מחדל "לשאול": ההדפסה נשמרת, חוזרת טיוטה, שום דבר לא נשלח', async () => {
    const pk = await sell();
    const u = await print(pk.p);
    assert.ok(u.ok, JSON.stringify(u));
    assert.equal(u.r.mail.st, 'ask');
    assert.equal(u.r.mail.kind, 'use'); assert.equal(u.r.mail.l, u.r.id);
    assert.ok(u.r.mail.text.includes('רינה כהן') && u.r.mail.text.includes('יתרתך') && u.r.mail.text.includes('04-1234567') && u.r.mail.text.includes('נסיר אתכם'));
    assert.ok(u.r.mail.subj.includes('דפוס הצפון'));
    assert.equal(GO.state.sent.length + X.SENT.length, 0);
    assert.equal((await spm()).length, 0);
  });

  it('כבוי: לא נשלח, ו-spSend לאותו סוג – mail-off', async () => {
    assert.ok((await setModes({ use: 'off' })).ok);
    const pk = await sell();
    const u = await print(pk.p);
    assert.deepEqual(u.r.mail, { st: 'off' });
    assert.equal((await gcall('spSend', EMP, { kind: 'use', l: u.r.id, reqId: rid() })).reason, 'mail-off');
    assert.equal(GO.state.sent.length + X.SENT.length, 0);
  });

  it('אוטומטי עם Gmail מחובר: נשלח באותה קריאה, via gmail, From של העסק, To מהלקוח; יומן בלי תוכן; skip – לא נשלח', async () => {
    await connect(MGR);
    assert.ok((await setModes({ use: 'auto' }, { name: 'ספיישל פרינט' })).ok);
    const pk = await sell();
    const u = await print(pk.p);
    assert.deepEqual(u.r.mail, { st: 'sent', via: 'gmail' });
    assert.equal(GO.state.sent.length, 1);
    const raw = E.rawOf(GO.state.sent[0]);
    assert.match(raw, /^To: cust@client\.example$/m);
    assert.match(raw, /^From: =\?UTF-8\?B\?.+\?= <shop@sp-biz\.example>$/m);
    assert.match(raw, /multipart\/alternative/);
    const log = await spm();
    assert.equal(log.length, 1);
    assert.deepEqual([log[0].kind, log[0].via, log[0].ok, log[0].to, log[0].c], ['use', 'gmail', true, CUST, pk.c]);
    assert.ok(!('text' in log[0]) && !('subj' in log[0]), 'בלי תוכן ביומן');
    const s = await print(pk.p, { mail: { skip: true } });
    assert.deepEqual(s.r.mail, { st: 'skip' });
    assert.equal(GO.state.sent.length, 1);
  });

  it('קלט mail לא תקין מהאפליקציה – לא נשלח כלום (st bad), והחיוב נשמר', async () => {
    await setModes({ use: 'auto' });
    const pk = await sell();
    const u = await print(pk.p, { mail: { to: 'evil@x.example' } });
    assert.ok(u.ok); assert.deepEqual(u.r.mail, { st: 'bad' });
    assert.equal(GO.state.sent.length + X.SENT.length, 0);
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, u.r.bal);
  });
});

describe('spSend – שליחת טיוטה', () => {
  it('לשאול → spSend: נשלח פעם אחת; אותו reqId שוב – dup בלי שליחה נוספת', async () => {
    await connect(MGR);
    const pk = await sell();
    const u = await print(pk.p);
    const reqId = rid();
    const r = await gcall('spSend', EMP, { kind: 'use', l: u.r.id, reqId });
    assert.deepEqual(r.r, { ok: true, st: 'sent', via: 'gmail' });
    const r2 = await gcall('spSend', EMP, { kind: 'use', l: u.r.id, reqId });
    assert.ok(r2.r.dup);
    assert.equal(GO.state.sent.length, 1);
    // מכירה, דוח לקוח, תזכורת יתרה – גם בלחיצה
    assert.equal((await gcall('spSend', EMP, { kind: 'load', l: 'r_' + 'x'.repeat(8), reqId: rid() })).r.st, 'none');
    assert.equal((await gcall('spSend', EMP, { kind: 'rep', c: pk.c, reqId: rid() })).r.st, 'sent');
    assert.equal(GO.state.sent.length, 2);
  });

  it('כתובת זרה: אין שדה כתובת בקלט; עובד לא שולח ביטול/תיקון; עסק אחר לא מוצא את הרשומה', async () => {
    const pk = await sell();
    const u = await print(pk.p);
    assert.equal((await gcall('spSend', EMP, { kind: 'use', l: u.r.id, to: 'evil@x.example', reqId: rid() })).reason, 'bad-input');
    assert.equal((await gcall('spSend', EMP, { kind: 'use', l: u.r.id, c: pk.c, reqId: rid() })).reason, 'bad-input');
    assert.equal((await gcall('spSend', EMP, { kind: 'void', l: u.r.id, reqId: rid() })).reason, 'not-manager');
    assert.equal((await gcall('spSend', EMP, { kind: 'x', l: u.r.id, reqId: rid() })).reason, 'bad-kind');
    const other = await gcall('spSend', MB, { kind: 'use', l: u.r.id, reqId: rid() });
    assert.deepEqual([other.r.st, other.r.why], ['none', 'no-rec']);
    assert.equal(GO.state.sent.length + X.SENT.length, 0);
  });

  it('לקוח עם "לא לשלוח מיילים" / בלי כתובת / כתובת עם CR-LF – לא נשלח', async () => {
    const pk = await sell();
    const u = await print(pk.p);
    await scall('spCust', MGR, { op: 'set', id: pk.c, noMail: true });
    assert.deepEqual((await gcall('spSend', MGR, { kind: 'use', l: u.r.id, reqId: rid() })).r, { ok: true, st: 'none', why: 'no-mail' });
    await scall('spCust', MGR, { op: 'set', id: pk.c, noMail: false, em: '' });
    assert.equal((await gcall('spSend', MGR, { kind: 'use', l: u.r.id, reqId: rid() })).r.why, 'no-addr');
    const c = await get(`b/${A}/spc/${pk.c}`);
    await put(`b/${A}/spc/${pk.c}`, Object.assign(c, { em: CUST + '\r\nBcc: evil@x.example' }));
    assert.equal((await gcall('spSend', MGR, { kind: 'use', l: u.r.id, reqId: rid() })).r.why, 'no-addr');
    assert.equal(GO.state.sent.length + X.SENT.length, 0);
  });

  it('CR/LF בשם העסק ובשם השולח לא יוצר כותרת נוספת', async () => {
    await connect(MGR);
    const cfg = await get(`b/${A}/spcfg/main`);
    await put(`b/${A}/spcfg/main`, Object.assign(cfg, { biz: { name: 'דפוס\r\nBcc: evil@x.example', phone: '1' }, mail: { name: 'שם\r\nBcc: evil2@x.example' } }));
    const pk = await sell();
    const u = await print(pk.p);
    assert.equal((await gcall('spSend', MGR, { kind: 'use', l: u.r.id, reqId: rid() })).r.st, 'sent');
    const raw = E.rawOf(GO.state.sent[0]);
    const head = raw.split('\n\n')[0];
    assert.ok(!/^Bcc:/mi.test(head), head);
    assert.ok(!/evil/.test(head.replace(/=\?UTF-8\?B\?[^?]*\?=/g, '')), head);
  });

  it('הגבלת קצב: 30 לשעה לעסק – מעבר לזה לא נשלח, ונרשם ביומן', async () => {
    await put('spMailRate/b-' + A, { h: { t: Date.now(), n: 30 }, d: { t: Date.now(), n: 30 } });
    const pk = await sell();
    const u = await print(pk.p);
    const r = await gcall('spSend', MGR, { kind: 'use', l: u.r.id, reqId: rid() });
    assert.deepEqual([r.r.st, r.r.why], ['fail', 'rate']);
    assert.equal(GO.state.sent.length + X.SENT.length, 0);
    assert.equal((await spm())[0].why, 'rate');
    await put('spMailRate/b-' + A, { h: { t: Date.now(), n: 0 }, d: { t: Date.now(), n: 200 } });
    assert.equal((await gcall('spSend', MGR, { kind: 'use', l: u.r.id, reqId: rid() })).r.why, 'rate', '200 ליום');
  });
});

// 6.12.2026 (החלטת המשתמש): מיילים ללקוח יוצאים רק מה-Gmail של העסק – אין נפילה ל-SMTP הכללי (כתובת המערכת)
describe('רק Gmail של העסק (בלי SMTP) וחיבור שפג', () => {
  it('בלי Gmail: המייל לא נשלח (fail / gmail-none), כלום לא יוצא ב-SMTP, והפעולה נשמרת', async () => {
    await setModes({ load: 'auto' });
    const r = await scall('spLoad', MGR, { cust: { n: 'אבי', em: CUST }, t: 'basic', reqId: rid() }, { now: NOW });
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(r.r.mail, { st: 'fail', via: '', why: 'gmail-none' });
    assert.equal(X.SENT.length, 0, 'בלי SMTP');
    assert.equal(GO.state.sent.length, 0);
    const pk = await get(`b/${A}/spp/${r.r.p}`);
    assert.ok(pk && pk.c === r.r.c, 'הכרטיסייה נשמרה');
    const log = await spm();
    assert.equal(log.length, 1);
    assert.deepEqual([log[0].ok, log[0].why], [false, 'gmail-none']);
  });

  it('מייל ברכה דרך Gmail: From = שם העסק + הכתובת שחוברה, To מהכרטיס, בלי קובץ מצורף; הנוסח וה-HTML', async () => {
    await connect(MGR);
    await setModes({ load: 'auto' });
    const r = await scall('spLoad', MGR, { cust: { n: 'אבי', em: CUST }, t: 'basic', reqId: rid() }, { now: NOW });
    assert.deepEqual(r.r.mail, { st: 'sent', via: 'gmail' });
    assert.equal(X.SENT.length, 0, 'בלי SMTP');
    assert.equal(GO.state.sent.length, 1);
    const m = E.gsent()[0];
    assert.equal(m.to, CUST);
    assert.equal(m.from, 'דפוס הצפון <' + SHOP + '>');
    assert.ok(!/multipart\/mixed/.test(m.raw), 'בלי קובץ מצורף');
    // 6.12.2026: מייל ברכה – הנוסח, המחירון של החבילה שנקנתה, והשורה על האזור האישי בגדול (HTML). בלי לוגו – בלי תמונה
    assert.ok(m.text.includes('אנו מברכים אותך על רכישת חבילת הדפסות משתלמת') && m.text.includes('מהיום תתחילו לחסוך ובגדול!'));
    assert.ok(m.text.includes('המחירון של החבילה שלך') && m.text.includes('הדפסת צבע A4'));
    assert.ok(m.text.includes('בכל עת תוכלו לצפות ולעקוב אחרי העבודות שלכם באיזור האישי'));
    assert.ok(/font-size:24px;font-weight:bold;margin:20px 0 8px">בכל עת תוכלו/.test(m.html));
    assert.ok(!m.html.includes('cid:splogo'));
  });

  it('invalid_grant: החיוב נשמר, gm.st=expired, התראה אחת למנהלים, המייל לא נשלח (gmail-expired) ולא דרך SMTP; בפעם הבאה – בלי פנייה ל-Google', async () => {
    await connect(MGR);
    await setModes({ use: 'auto' });
    const pk = await sell();
    GO.state.mode.expired = true;
    const u = await print(pk.p);
    assert.ok(u.ok, JSON.stringify(u));
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, u.r.bal, 'החיוב נשמר');
    assert.deepEqual(u.r.mail, { st: 'fail', via: 'gmail', why: 'gmail-expired' });
    assert.equal((await get(`b/${A}/spcfg/main`)).gm.st, 'expired');
    const push = X.PUSH.filter((p) => p.id === 'gmexp');
    assert.equal(push.length, 1);
    assert.ok(push[0].body.includes('לא נשלחים') && push[0].body.includes(SHOP), push[0].body);
    assert.equal(X.SENT.length, 0, 'בלי SMTP');
    assert.equal(GO.state.sent.length, 0);
    const log = await spm();
    assert.match(log[0].why, /gmail-expired/);
    const before = GO.state.requests.length;
    const u2 = await print(pk.p);
    assert.ok(u2.ok);
    assert.deepEqual(u2.r.mail, { st: 'fail', via: '', why: 'gmail-expired' });
    assert.equal(GO.state.requests.length, before, 'בלי פנייה ל-Google כשהחיבור פג');
    assert.equal(X.PUSH.filter((p) => p.id === 'gmexp').length, 1, 'התראה פעם אחת');
    assert.equal(X.SENT.length, 0, 'גם בפעם השנייה – בלי SMTP');
    assert.equal((await gcall('spGmail', MGR, { op: 'status' })).r.gm.st, 'expired');
  });

  it('שגיאה אחרת של Gmail (לא פג): המייל נכשל בלי נפילה ל-SMTP, החיוב נשמר והתשובה תקינה', async () => {
    await connect(MGR);
    await setModes({ use: 'auto' });
    const pk = await sell();
    GO.state.mode['/gmail/v1/users/me/messages/send'] = 'fail';
    const u = await print(pk.p);
    assert.ok(u.ok);
    assert.equal(u.r.mail.st, 'fail'); assert.equal(u.r.mail.via, 'gmail'); assert.match(u.r.mail.why, /^gmail-/);
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, u.r.bal);
    assert.equal(X.SENT.length, 0, 'בלי SMTP');
    assert.equal((await get(`b/${A}/spcfg/main`)).gm.st, 'ok', 'החיבור לא סומן כפג');
  });

  it('אסימון לא מופיע בתשובות, ביומן המיילים או בהגדרות', async () => {
    await connect(MGR);
    await setModes({ use: 'auto' });
    const pk = await sell();
    const u1 = await print(pk.p);
    GO.state.mode.expired = true;
    const u2 = await print(pk.p);
    const all = JSON.stringify([u1, u2, await coll(`b/${A}/spm`), await get(`b/${A}/spcfg/main`)]);
    for (const k of E.allTokens()) assert.ok(!all.includes(k));
  });
});

// 2.12.2026: דו"ח מהמחשב – spSend { kind:'rep', ch:'mail', pdf } – PDF אחד מצורף, נמען רק מהכרטיס, הקובץ לא נשמר
describe('spSend – דו"ח עם PDF מצורף', () => {
  const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(3000, 0x41), Buffer.from('\n%%EOF\n')]);
  const b64 = PDF.toString('base64');
  const rep = (c, o, uid) => gcall('spSend', uid || EMP, Object.assign({ kind: 'rep', c, ch: 'mail', reqId: rid(), pdf: b64 }, o || {}));

  it('Gmail: נשלח ללקוח מהכרטיס, MIME עם צרופת PDF בשם "דוח-<שם>.pdf"; ביומן אין את הקובץ', async () => {
    await connect(MGR);
    const pk = await sell();
    const r = await rep(pk.c);
    assert.deepEqual(r.r, { ok: true, st: 'sent', via: 'gmail' });
    assert.equal(GO.state.sent.length, 1);
    const raw = E.rawOf(GO.state.sent[0]);
    assert.match(raw, /^To: cust@client\.example$/m);
    assert.match(raw, /multipart\/mixed/);
    assert.match(raw, /^Content-Type: application\/pdf; name="=\?UTF-8\?B\?/m);
    assert.ok(raw.includes("filename*=UTF-8''" + encodeURIComponent('דוח-רינה כהן.pdf')), 'שם הקובץ');
    assert.ok(raw.replace(/\n/g, '').includes(b64), 'תוכן הקובץ');
    const all = JSON.stringify(await coll(`b/${A}/spm`));
    assert.ok(!all.includes(b64.slice(0, 40)), 'הקובץ לא נשמר ביומן');
  });

  it('בלי Gmail: הדו"ח לא נשלח (gmail-none), כלום לא יוצא ב-SMTP', async () => {
    const pk = await sell();
    const r = await rep(pk.c);
    assert.deepEqual(r.r, { ok: true, st: 'fail', via: '', why: 'gmail-none' });
    assert.equal(X.SENT.length, 0, 'בלי SMTP');
    assert.equal(GO.state.sent.length, 0);
    const all = JSON.stringify(await coll(`b/${A}/spm`));
    assert.ok(!all.includes(b64.slice(0, 40)), 'הקובץ לא נשמר ביומן');
  });

  it('Gmail פג: הדו"ח לא נשלח (gmail-expired) ולא דרך SMTP', async () => {
    await connect(MGR);
    const pk = await sell();
    GO.state.mode.expired = true;
    const r = await rep(pk.c);
    assert.deepEqual(r.r, { ok: true, st: 'fail', via: 'gmail', why: 'gmail-expired' });
    assert.equal(X.SENT.length, 0, 'בלי SMTP');
    assert.equal(GO.state.sent.length, 0);
  });

  it('נדחה: לא PDF, base64 לא תקין, גדול מדי, סוג אחר, בלי ch:mail / op:text; שום דבר לא נשלח', async () => {
    const pk = await sell();
    const u = await print(pk.p);
    assert.equal((await rep(pk.c, { pdf: Buffer.from('hello world, not a pdf').toString('base64') })).reason, 'bad-pdf');
    assert.equal((await rep(pk.c, { pdf: 'abc$%^==' })).reason, 'bad-pdf');
    assert.equal((await rep(pk.c, { pdf: '' })).reason, 'bad-pdf');
    assert.equal((await rep(pk.c, { pdf: 123 })).reason, 'bad-pdf');
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(4 * 1024 * 1024, 0x41)]).toString('base64');
    assert.equal((await rep(pk.c, { pdf: big })).reason, 'pdf-big');
    assert.equal((await gcall('spSend', EMP, { kind: 'use', l: u.r.id, ch: 'mail', reqId: rid(), pdf: b64 })).reason, 'bad-input');
    assert.equal((await gcall('spSend', MGR, { kind: 'pl', c: pk.c, ch: 'mail', reqId: rid(), pdf: b64 })).reason, 'bad-input');
    assert.equal((await gcall('spSend', EMP, { kind: 'rep', c: pk.c, reqId: rid(), pdf: b64 })).reason, 'bad-input', 'בלי ch:mail');
    assert.equal((await gcall('spSend', EMP, { kind: 'rep', c: pk.c, op: 'text', pdf: b64 })).reason, 'bad-input');
    assert.equal(GO.state.sent.length + X.SENT.length, 0);
  });

  it('ללקוח אין מייל – none/no-addr; עסק אחר / בלי הרשאה – לא נשלח', async () => {
    const pk = await sell({ cust: { n: 'בלי מייל', ph: '050-1111111' } });
    assert.deepEqual((await rep(pk.c)).r, { ok: true, st: 'none', why: 'no-addr' });
    const pk2 = await sell();
    const o = await rep(pk2.c, {}, MB);
    assert.ok(!o.ok || o.r.st !== 'sent', JSON.stringify(o));
    assert.equal((await rep(pk2.c, {}, E.NOS)).ok, false);
    assert.equal(GO.state.sent.length + X.SENT.length, 0);
  });
});
