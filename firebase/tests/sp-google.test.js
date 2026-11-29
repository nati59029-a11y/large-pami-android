'use strict';
// ספיישל פרינט (29.11.2026, שלב 4): "חבר Gmail" – spGmail (status/connect/disconnect/test) ו-spOAuthCb, מול אמולטור Firestore + Google מדומה (google-mock.js).
// הפונקציות רצות בתוך תהליך הבדיקה (_core), כמו secretary-google.test.js. אין שום פנייה ל-Google.
const E = require('./sp-mail-env'); // קודם – מגדיר את משתני הסביבה של הדמה
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { X, GO, A, B, MGR, MGR2, EMP, NOS, MB, MOFF, SUPER, SHOP, SHOP2, SC, SP_SCOPE, get, coll, put, gcall, cb, confirmCb, connect } = E;

before(E.start);
after(E.stop);
beforeEach(E.seed);

describe('spGmail connect – הרשאות מינימליות, state ו-PKCE', () => {
  it('הקישור מבקש בדיוק gmail.send openid email, S256, offline; ב-sp_oauth רק הגיבוב; כתובת החזרה spOAuthCb', async () => {
    const r = await gcall('spGmail', MGR, { op: 'connect' });
    assert.ok(r.ok, r.msg);
    const u = new URL(r.r.url);
    assert.deepEqual(u.searchParams.get('scope').split(' ').sort(), [SC.send, 'openid', 'email'].sort());
    assert.deepEqual(r.r.scopes.slice().sort(), [SC.send, 'openid', 'email'].sort());
    assert.ok(!u.searchParams.get('scope').includes('readonly') && !u.searchParams.get('scope').includes('modify'));
    assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(u.searchParams.get('access_type'), 'offline');
    assert.match(u.searchParams.get('redirect_uri'), /\/spOAuthCb$/);
    const st = u.searchParams.get('state');
    const docs = (await coll('sp_oauth')).filter((d) => !d.id.startsWith('r_'));
    assert.equal(docs.length, 1);
    assert.notEqual(docs[0].id, st);
    assert.ok(!JSON.stringify(docs[0]).includes(st));
    assert.equal(docs[0].biz, A); assert.equal(docs[0].uid, MGR);
  });

  it('חסומים: עובד עם sp, עובד בלי sp, מנהל־על בלי מסמך מנהל, מנהל של עסק אחר (bizId זר), עסק בלי sp, אורח', async () => {
    assert.equal((await gcall('spGmail', EMP, { op: 'connect' })).reason, 'not-manager');
    assert.equal((await gcall('spGmail', NOS, { op: 'connect' })).reason, 'no-perm');
    assert.equal((await gcall('spGmail', SUPER, { op: 'connect', bizId: A })).reason, 'not-manager');
    assert.equal((await gcall('spGmail', MB, { op: 'connect', bizId: A })).reason, 'foreign-biz');
    assert.equal((await gcall('spGmail', MOFF, { op: 'connect' })).reason, 'feature-off');
    assert.equal((await gcall('spGmail', null, { op: 'status' })).code, 'unauthenticated');
    assert.equal((await gcall('spGmail', MGR, { op: 'connect', to: 'x@y.example' })).reason, 'bad-input');
    assert.equal((await gcall('spGmail', MGR, { op: 'nope' })).reason, 'bad-op');
  });

  it('הגבלת קצב: 10 ניסיונות חיבור לשעה למנהל', async () => {
    for (let i = 0; i < 10; i++) assert.ok((await gcall('spGmail', MGR, { op: 'connect' })).ok);
    assert.equal((await gcall('spGmail', MGR, { op: 'connect' })).reason, 'rate-limit');
    assert.ok((await gcall('spGmail', MGR2, { op: 'connect' })).ok, 'מנהל אחר – מונה נפרד');
  });
});

describe('spOAuthCb – חזרה מ-Google, דף אישור, שמירה מוצפנת', () => {
  it('חיבור תקין: דף אישור עם הכתובת → "כן" → gm ok, האסימון מוצפן ב-private/sp_gsend, יומן, התראה; בלי watch ובלי קריאת תיבה', async () => {
    const { res, first } = await connect(MGR);
    assert.equal(first.code, 200);
    assert.ok(first.body.includes(SHOP) && first.body.includes('דפוס הצפון'));
    assert.equal(first.headers['Cache-Control'], 'no-store');
    assert.equal(res.code, 200, res.body);
    const cfg = await get(`b/${A}/spcfg/main`);
    assert.equal(cfg.gm.addr, SHOP); assert.equal(cfg.gm.st, 'ok'); assert.equal(cfg.gm.by, MGR);
    assert.equal(cfg.biz.name, 'דפוס הצפון', 'שאר ההגדרות נשארו');
    const tok = await get(`b/${A}/private/sp_gsend`);
    assert.ok(tok && tok.box);
    const rt = Object.keys(GO.state.rts)[0];
    assert.ok(rt && !JSON.stringify(tok).includes(rt), 'האסימון לא נשמר גלוי');
    assert.deepEqual(X.G.open(process.env.SEC_GOOGLE_KEY, A, 'private/sp_gsend', tok.box).rt, rt);
    assert.equal((await coll(`b/${A}/spm`)).filter((d) => d.kind === 'gmOn').length, 1);
    assert.equal(X.PUSH.filter((p) => p.id === 'gmon').length, 1);
    assert.ok(!GO.state.requests.some((q) => /\/gmail\/v1\/users\/me\/(watch|history|messages$|profile)/.test(q.path)), 'אין watch / קריאה מהתיבה');
    assert.equal((await coll('sec_mailroute')).length, 0, 'לא נגעו בניתוב של המזכירה');
    const st = await gcall('spGmail', MGR, { op: 'status' });
    assert.deepEqual([st.r.configured, st.r.gm.addr, st.r.gm.st], [true, SHOP, 'ok']);
    // מנהל אחר של אותו עסק רואה את המצב; עסק B לא מושפע
    assert.equal((await gcall('spGmail', MGR2, { op: 'status' })).r.gm.addr, SHOP);
    assert.equal((await gcall('spGmail', MB, { op: 'status' })).r.gm, null);
  });

  it('"לא לחבר" בדף האישור: שום דבר לא נשמר', async () => {
    const { res } = await connect(MGR, { ok: '0' });
    assert.equal(res.code, 200);
    assert.equal(await get(`b/${A}/private/sp_gsend`), null);
    assert.equal(((await get(`b/${A}/spcfg/main`)) || {}).gm, undefined);
  });

  it('הרשאות שהתקבלו: readonly נוסף / modify / חסר send / אסורה – נדחה; email בצורה userinfo.email – מתקבל', async () => {
    for (const scope of [SP_SCOPE + ' ' + SC.read, SP_SCOPE + ' ' + SC.modify, 'openid email', SP_SCOPE + ' https://mail.google.com/']) {
      await E.seed();
      const { first } = await connect(MGR, { scope, raw: true });
      assert.equal(first.code, 400, scope);
      assert.ok(!first.body.includes('name="tok"'), scope);
      assert.equal(await get(`b/${A}/private/sp_gsend`), null, scope);
    }
    await E.seed();
    const { res } = await connect(MGR, { scope: [SC.send, 'openid', 'https://www.googleapis.com/auth/userinfo.email'].join(' ') });
    assert.equal(res.code, 200, res.body);
    assert.equal((await get(`b/${A}/spcfg/main`)).gm.addr, SHOP);
  });

  it('כתובת לא מאומתת אצל Google / בלי אסימון רענון – נדחה', async () => {
    GO.state.mode.unverified = true;
    assert.equal((await connect(MGR, { raw: true })).first.code, 400);
    GO.state.mode.unverified = false;
    assert.equal((await connect(MGR, { raw: true, noRefresh: true })).first.code, 400);
    assert.equal(await get(`b/${A}/private/sp_gsend`), null);
  });

  it('state: משומש פעמיים / פג / מזויף – נדחה; אסימון האישור – שימוש אחד', async () => {
    const c1 = await connect(MGR, { raw: true });
    assert.equal(c1.first.code, 200);
    // אותו state שוב
    const again = await cb({ state: c1.state, code: GO.code({ challenge: c1.url.searchParams.get('code_challenge'), scope: SP_SCOPE, email: SHOP }) });
    assert.equal(again.code, 400);
    // אישור פעמיים
    assert.equal((await confirmCb(c1.tok)).code, 200);
    assert.equal((await confirmCb(c1.tok)).code, 400);
    // פג: 10 דקות
    const r = await gcall('spGmail', MGR, { op: 'connect' });
    const u = new URL(r.r.url);
    const d = (await coll('sp_oauth')).find((x) => x.biz === A && !x.cf && !x.id.startsWith('r_'));
    const { id, ...rest } = d;
    await put('sp_oauth/' + id, Object.assign(rest, { exp: Date.now() - 1 }));
    assert.equal((await cb({ state: u.searchParams.get('state'), code: 'c' })).code, 400);
    assert.equal((await cb({ state: 'x'.repeat(43), code: 'c' })).code, 400);
    assert.equal((await cb({ state: 'bad', code: 'c' })).code, 400);
  });

  it('state של עסק שהתוספת כובתה בו / מנהל שהוסר – נדחה; עסק B לא יכול להשתמש ב-state של A כדי לחבר ל-B', async () => {
    const r = await gcall('spGmail', MGR, { op: 'connect' });
    const u = new URL(r.r.url);
    await put('b/' + A, { name: 'דפוס הצפון', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { sp: false } });
    const res = await cb({ state: u.searchParams.get('state'), code: GO.code({ challenge: u.searchParams.get('code_challenge'), scope: SP_SCOPE, email: SHOP }) });
    assert.equal(res.code, 403);
    await E.seed();
    const c = await connect(MGR, { raw: true });
    await E.del(`b/${A}/admins/${MGR}`);
    assert.equal((await confirmCb(c.tok)).code, 403);
    assert.equal(await get(`b/${A}/private/sp_gsend`), null);
    assert.equal(await get(`b/${B}/private/sp_gsend`), null);
  });

  it('אסימון לא מופיע בשום דף, תשובה, יומן או הגדרה', async () => {
    const { res, first } = await connect(MGR);
    const st = await gcall('spGmail', MGR, { op: 'status' });
    const t = await gcall('spGmail', MGR, { op: 'test' });
    const all = JSON.stringify([res.body, first.body, st, t, await coll(`b/${A}/spm`), await get(`b/${A}/spcfg/main`), await coll('sp_oauth')]);
    for (const k of E.allTokens()) assert.ok(!all.includes(k), 'דליפת אסימון');
  });
});

describe('spGmail test / disconnect / חיבור מחדש', () => {
  it('מייל בדיקה: רק לכתובת שחוברה, From של העסק, דרך Gmail; בלי חיבור – not-connected', async () => {
    assert.equal((await gcall('spGmail', MGR, { op: 'test' })).reason, 'not-connected');
    await connect(MGR);
    const r = await gcall('spGmail', MGR, { op: 'test' });
    assert.ok(r.ok && r.r.sent, JSON.stringify(r));
    assert.equal(GO.state.sent.length, 1);
    const raw = E.rawOf(GO.state.sent[0]);
    assert.match(raw, new RegExp('^To: ' + SHOP.replace('.', '\\.') + '$', 'm'));
    assert.match(raw, new RegExp('^From: .*<' + SHOP.replace('.', '\\.') + '>$', 'm'));
    assert.equal(X.SENT.length, 0, 'לא דרך SMTP');
    assert.equal((await gcall('spGmail', EMP, { op: 'test' })).reason, 'not-manager');
  });

  it('ניתוק: האסימון וההגדרה נמחקים, ביטול אצל Google; חשבון שמשמש את המזכירה – לא מבוטל', async () => {
    await connect(MGR);
    const rt = Object.keys(GO.state.rts)[0];
    const r = await gcall('spGmail', MGR, { op: 'disconnect' });
    assert.ok(r.ok && r.r.revoked);
    assert.ok(GO.state.revoked.includes(rt));
    assert.equal(await get(`b/${A}/private/sp_gsend`), null);
    assert.equal((await get(`b/${A}/spcfg/main`)).gm, undefined);
    assert.equal((await get(`b/${A}/spcfg/main`)).biz.name, 'דפוס הצפון');
    await E.seed();
    await connect(MGR);
    await put('sec_mailroute/' + SHOP, { biz: B, box: 'gm0000000000000000', t: 1 });
    const r2 = await gcall('spGmail', MGR, { op: 'disconnect' });
    assert.ok(r2.ok && !r2.r.revoked);
    assert.equal(GO.state.revoked.length, 0);
    assert.equal(await get(`b/${A}/private/sp_gsend`), null);
  });

  it('חיבור מחדש לכתובת אחרת מחליף את הקודם (הקודם מבוטל); לאותה כתובת – לא מבוטל', async () => {
    await connect(MGR);
    await connect(MGR, { email: SHOP });
    assert.equal(GO.state.revoked.length, 0, 'אותה כתובת – בלי ביטול');
    const rt2 = Object.keys(GO.state.rts)[1];
    await connect(MGR2, { email: SHOP2 });
    assert.deepEqual(GO.state.revoked, [rt2]);
    const cfg = await get(`b/${A}/spcfg/main`);
    assert.deepEqual([cfg.gm.addr, cfg.gm.by], [SHOP2, MGR2]);
  });

  it('עסק בלי sp / אורח לא מקבלים מצב', async () => {
    assert.equal((await gcall('spGmail', MOFF, { op: 'status' })).reason, 'feature-off');
  });
});
