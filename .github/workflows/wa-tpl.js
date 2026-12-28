'use strict';
// Temporary. Read-only check of the promotions state. Writes nothing. Output is encrypted.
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
    const db = T.tdb(), D = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : v), now = Date.now();
    const c = (await db.doc('cxcfg/main').get()).data() || {};
    out.cfg = { dryIn: c.promoInDry !== false, all: c.promoInAll !== false, auto: c.promoAuto !== false, halted: !!c.promoAutoOff };
    const b = (await getFirestore().doc('b/' + biz.bizId + '/private/cxbot').get()).data() || {};
    out.bot = { ver: b.ver || null, pl: D((b.pl || {}).at || b.pl) || null, pi: b.pi || null };
    const OPR = require(F + 'lib/ord-promo'), P = await require(F + 'lib/promo-read').all(db, { who: 'check' });
    const pa = await require(F + 'lib/promo-read').all(db, { pos: true });
    const live = OPR.live(P, { at: now }), cx = (p) => p.src === 'cx';
    const by = (L, f) => L.reduce((o, p) => { const k = String(f(p)); o[k] = (o[k] || 0) + 1; return o; }, {});
    out.promo = { total: pa.length, cx: pa.filter(cx).length, app: pa.filter((p) => !cx(p)).length, live: live.length, liveCx: live.filter(cx).length, club: live.filter((p) => p.clubOnly || p.custGrp).length, types: by(live, (p) => p.type), cxOn: pa.filter((p) => cx(p) && p.on !== false).length, ro: pa.filter((p) => cx(p) && p.ro).length, roOn: pa.filter((p) => cx(p) && p.ro && p.on !== false).length, why: by(pa.filter((p) => cx(p) && p.ro && p.on !== false), (p) => [].concat(p.why || []).join('+')), lastUpd: Math.max(0, ...pa.filter(cx).map((p) => D(p.upd) || 0)) };
    const G = require(F + 'secretary-google')._core, brs = await G.ordBrs(biz); out.t = [];
    for (const p of live.filter((x) => (x.pids || []).length && ['fixed', 'nForX', 'pct', 'amt'].includes(x.type) && !x.clubOnly && !x.custGrp).slice(0, 8)) {
      const q = p.type === 'nForX' ? (p.cnt || p.n) : 1, d = await db.doc('prod/' + p.pids[0]).get();
      const r = await G.ordPrices(db, { br: brs[0] ? brs[0].id : '_', name: 'x', phone: '' }, [{ pid: p.pids[0], qty: q }]);
      out.t.push([p.type, cx(p) ? 'cx' : 'app', q, 'reg', d.exists ? d.get('price') : null, 'promo', p.price || p.pct || p.amt, 'got', r[0]]);
    }
  });
})().catch((e) => { out.err = String(e.message).slice(0, 200); }).finally(() => {
  const k = crypto.randomBytes(32), iv = crypto.randomBytes(12), ci = crypto.createCipheriv('aes-256-gcm', k, iv);
  const e = Buffer.concat([ci.update(clean(JSON.stringify(out))), ci.final(), ci.getAuthTag()]);
  console.log('RESULT ' + [crypto.publicEncrypt({ key: Buffer.from(process.env.PUB, 'base64').toString(), oaepHash: 'sha256' }, k), iv, e].map((b) => b.toString('base64')).join('.'));
  process.exit(0);
});
