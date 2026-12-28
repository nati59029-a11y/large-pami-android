'use strict';
// Temporary. Read-only timing check. Writes nothing. Output is encrypted.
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
    const db = T.tdb(), D = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : v), since = Date.now() - 6 * 36e5;
    const wo = await db.collection('sec_wo').where('lastIn', '>', since).limit(10).get();
    out.wo = wo.docs.map((d) => { const x = d.data(); return { n: x.n || 0, man: x.man, need: x.need, first: x.first, lastIn: x.lastIn, upd: x.upd, hi: x.hi, items: x.cart ? x.cart.items.length : 0, sentAt: x.cart && x.cart.sentAt }; });
    const si = await db.collection('sec_in').orderBy('at', 'desc').limit(12).get().catch(() => ({ docs: [] }));
    out.si = si.docs.filter((d) => d.get('ch') === 'wa').map((d) => { const x = d.data(); return { t: D(x.t), at: D(x.at), c: d.createTime.toMillis(), u: d.updateTime.toMillis(), st: x.st, cls: x.cls }; });
    const m = await db.collection('wam').orderBy('t', 'desc').limit(14).get().catch(() => ({ docs: [] }));
    out.wam = m.docs.map((d) => { const x = d.data(); return { d: x.d || x.dir || x.o, t: D(x.t), c: d.createTime.toMillis() }; });
    out.np = (await db.collection('prod').count().get()).data().count; out.nc = (await db.collection('prod').where('on', '==', true).count().get()).data().count;
    out.logs = require('node:fs').readFileSync(process.env.LOGF, 'utf8').slice(0, 9000).split('\n');
  });
})().catch((e) => { out.err = String(e.message).slice(0, 200); }).finally(() => {
  const k = crypto.randomBytes(32), iv = crypto.randomBytes(12), ci = crypto.createCipheriv('aes-256-gcm', k, iv);
  const e = Buffer.concat([ci.update(clean(JSON.stringify(out))), ci.final(), ci.getAuthTag()]);
  console.log('RESULT ' + [crypto.publicEncrypt({ key: Buffer.from(process.env.PUB, 'base64').toString(), oaepHash: 'sha256' }, k), iv, e].map((b) => b.toString('base64')).join('.'));
  process.exit(0);
});
