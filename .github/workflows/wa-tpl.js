'use strict';
// זמני. באישור בעל הפרויקט (27.12.2026): הפעלת התבניות ש-Meta אישרה, והפעלת ההזמנות בווצאפ לכל הלקוחות. בדיקת הרשאת קטלוג – קריאה בלבד. לא שולח הודעות.
const crypto = require('node:crypto');
const F = '../../firebase/functions/';
const { initializeApp } = require(require.resolve('firebase-admin/app', { paths: [require('node:path').join(__dirname, F)] }));
const { getFirestore } = require(require.resolve('firebase-admin/firestore', { paths: [require('node:path').join(__dirname, F)] }));
const WE = require(F + 'lib/wa-es'), T = require(F + 'lib/tenant'), WO = require(F + 'lib/wa-ord');
const WB = '1745769743558798', N = '1607504002437685';
const tok = (process.env.AT || '').trim(), out = {};
const clean = (s) => (tok ? s.split(tok).join('<x>') : s).replace(/EAA[A-Za-z0-9]{10,}/g, '<tok>');
const eOf = (r) => { const e = (r.j && r.j.error) || {}; return [r.status, e.code, e.error_subcode, String(e.message || '').slice(0, 200)]; };
(async () => {
  initializeApp();
  const biz = await T.loadBiz(T.BIZ0);
  if (!biz || biz.status !== 'active') throw new Error('no-biz');
  await T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, async () => {
    const db = T.tdb(), wa = (await db.doc('sec_cfg/wa').get()).data() || {};
    out.biz = { sec: biz.features.secretary === true, ord: biz.features.orders === true, stop: wa.stop || null, pn: wa.pnid === N, waba: wa.waba === WB };
    if (wa.pnid !== N) throw new Error('wrong-number');
    const l = await WE.listTemplates(tok, WB); if (!l) throw new Error('no-list');
    out.tpl = l.map((x) => [x.name, x.status]);
    out.applied = await WE.applyStatuses(db, l.filter((x) => WE.TEMPLATES.some((t) => t.name === x.name)), Date.now());
    const ref = db.doc('sec_cfg/wo'), before = (await ref.get()).data() || null; out.woBefore = before && { on: before.on, mode: before.mode, who: before.who, zv: before.zv, n: (before.nums || []).length };
    if (process.env.ON === '1') await ref.set({ on: true, mode: 'auto', who: 'all' }, { merge: true });
    const c = WO.cfgOf((await ref.get()).data(), true); out.wo = { on: c.on, mode: c.mode, who: c.who, ship: c.ship, zones: c.zones, limP: c.limP, limW: c.limW, eta: c.eta, edb: c.edb };
    const a = (await db.doc('sec_cfg/wa').get()).data(), o = await db.doc('ordcfg/main').get(), r = await db.doc('arcfg/main').get();
    out.after = { tpls: (a.tpls || []).map((x) => x.name), owt: o.get('owt') || null, wt: r.get('wt') || null, wa: o.get('wa') };
    out.edbc = ((await db.doc('edbc/_cfg').get()).data() || {}).giti;
    const g = async (p, q) => { const x = await WE.gcall('GET', p, { token: tok, query: q }); return x.ok ? x.j.data : eOf(x); };
    out.cat = { list: await g(WB + '/product_catalogs', { fields: 'id,name' }), set: await g(N + '/whatsapp_commerce_settings') };
    const d = await WE.gcall('GET', 'debug_token', { token: tok, query: { input_token: tok } }); out.scopes = d.ok ? d.j.data.scopes : eOf(d);
    out.im = (await db.collection('prod').orderBy('im').limit(5).get()).size;
  });
})().catch((e) => { out.err = String(e.message).slice(0, 200); }).finally(() => {
  const k = crypto.randomBytes(32), iv = crypto.randomBytes(12), ci = crypto.createCipheriv('aes-256-gcm', k, iv);
  const e = Buffer.concat([ci.update(clean(JSON.stringify(out))), ci.final(), ci.getAuthTag()]);
  console.log('RESULT ' + [crypto.publicEncrypt({ key: Buffer.from(process.env.PUB, 'base64').toString(), oaepHash: 'sha256' }, k), iv, e].map((b) => b.toString('base64')).join('.'));
  process.exit(0);
});
