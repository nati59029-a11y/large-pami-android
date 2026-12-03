// קריאה בלבד (3.12.2026): שורה 41 בחשבונית פאלאס 1759372 – המוצר המשויך ומוצרים מתאימים אחרים.
const admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require(process.env.SA)) });
const fs = admin.firestore(), B = 'b/largpeami/', j = (o) => JSON.stringify(o);
(async () => {
  const inv = (await fs.doc(B + 'pinv/ipiowztxs923kcz').get()).data();
  inv.lines.forEach((l, i) => { if (/קריסטל|נצנ|לפתן|קסרול/.test(l.n || '')) console.log('שורה', i + 1, j({ n: l.n, bc: l.bc, sku: l.sku, qty: l.qty, cost: l.cost, price: l.price, wp: l.wp, pid: l.pid, dn: l.dnN })); });
  const P = await fs.collection(B + 'prod').select('name', 'q', 'barcode', 'sku', 'sup', 'price', 'on', 'al').get();
  console.log('\nמוצרים מתאימים:');
  P.docs.filter((d) => /קסרול|לפתן|נצנ|קריסטל/.test(d.get('name') || '') && /קסרול|לפתן|נצנ|קריסטל.*(זהב|נצנ)/.test(d.get('name') || '')).forEach((d) => console.log('  ', j({ id: d.id, name: d.get('name'), q: d.get('q'), bc: d.get('barcode'), sku: d.get('sku'), sup: d.get('sup'), price: d.get('price'), on: d.get('on'), al: d.get('al') })));
  for (const id of ['cx110448']) {
    const c = (await fs.doc(B + `prod/${id}/p/cost`).get()).data() || {}, w = (await fs.doc(B + `prod/${id}/p/ws`).get()).data() || {};
    console.log('\nעלות/סיטונאי', id, j({ cost: c.cost, costAt: c.at && new Date(c.at).toISOString(), wp: w.wp }));
    (await fs.collection(B + 'priceLog').where('prod', '==', id).get()).docs.map((d) => d.data()).filter((x) => x.at > Date.now() - 5 * 864e5).forEach((x) => console.log('   מחיר/עלות:', j({ k: x.k, old: x.old, new: x.new, at: new Date(x.at).toISOString() })));
    (await fs.collection(B + 'stockLog').where('prod', '==', id).get()).docs.map((d) => d.data()).filter((x) => x.at > Date.now() - 30 * 864e5).forEach((x) => console.log('   מלאי:', j({ delta: x.delta, why: x.why, note: x.note, at: new Date(x.at).toISOString() })));
    (await fs.collection(B + 'psavl').where('pid', '==', id).get()).docs.forEach((d) => console.log('   חיסכון:', d.id, j(d.data())));
  }
})().catch((e) => { console.error('שגיאה:', e.message); process.exit(1); });
