// בדיקת קריאה בלבד (3.12.2026): חשבוניות ספק מ-48 השעות האחרונות ומוצרי מגבונים / פלאס עם המלאי. לא כותב כלום.
const admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require(process.env.SA)) });
const fs = admin.firestore();
const HIT = /מגב|פ[א]?לאס|plas|1759372/i;
const since = Date.now() - 48 * 3600e3;
const j = (o) => JSON.stringify(o);
async function biz(label, base) {
  const col = (c) => (base ? fs.collection(`${base}/${c}`) : fs.collection(c));
  const inv = await col('pinv').where('at', '>=', since).get().catch((e) => ({ docs: [], err: e.message }));
  const P = await col('prod').select('name', 'q', 'r', 'sup', 'on', 'lin', 'al', 'ct', 'pk').get();
  if (!inv.docs.length && !P.docs.some((d) => HIT.test(d.get('name') || ''))) return;
  console.log(`\n######## ${label} – מוצרים: ${P.size}, חשבוניות 48 שעות: ${inv.docs.length}`);
  const byId = new Map(P.docs.map((d) => [d.id, d]));
  for (const d of inv.docs) {
    const x = d.data();
    console.log(`\n== חשבונית ${d.id} | סטטוס: ${x.st} | ספק: ${x.sup || ''} | מס': ${x.inv || ''} | תאריך: ${x.date || ''} | נוצרה: ${new Date(x.at).toISOString()}`);
    if (x.fin) console.log('   סיום:', j({ t: new Date(x.fin.t).toISOString(), br: x.fin.br, res: x.fin.res }));
    (x.lines || []).forEach((l, i) => {
      if (!HIT.test(`${l.n || ''} ${l.nm || ''}`) && !(x.sup && HIT.test(x.sup))) return;
      const p = l.pid && byId.get(l.pid);
      console.log(`   שורה ${i + 1}:`, j({ n: l.n, nm: l.nm, pid: l.pid, prod: p ? p.get('name') : (l.pid ? '(לא נמצא)' : '(בלי מוצר)'), qty: l.qty, unit: l.unit, ct: l.ct, pk: l.pk, skip: l.skip }));
    });
  }
  console.log('\n-- מוצרים רלוונטיים:');
  P.docs.filter((d) => HIT.test(`${d.get('name') || ''} ${d.get('sup') || ''} ${(d.get('al') || []).join(' ')}`)).forEach((d) => {
    const x = d.data();
    console.log('  ', j({ id: d.id, name: x.name, q: x.q, r: x.r, sup: x.sup, on: x.on, ct: x.ct, pk: x.pk, al: x.al, lin: x.lin ? new Date(x.lin).toISOString() : null }));
  });
  const ids = new Set(P.docs.filter((d) => HIT.test(d.get('name') || '')).map((d) => d.id));
  const sl = await col('stockLog').where('at', '>=', since).get().catch(() => ({ docs: [] }));
  const S = sl.docs.map((d) => d.data()).filter((s) => ids.has(s.prod) || HIT.test(s.name || '') || HIT.test(s.note || ''));
  if (S.length) { console.log('-- תנועות מלאי (48 שעות):'); S.forEach((s) => console.log('  ', j({ prod: s.prod, name: s.name, br: s.br, delta: s.delta, why: s.why, note: s.note, at: new Date(s.at).toISOString() }))); }
}
(async () => {
  await biz('שורש (לארג\' פעמי, legacy)', '');
  const B = await fs.collection('b').listDocuments();
  for (const b of B) await biz('עסק ' + b.id, 'b/' + b.id);
})().catch((e) => { console.error('שגיאה:', e.message); process.exit(1); });
