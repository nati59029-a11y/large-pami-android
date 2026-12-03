// בדיקת קריאה בלבד (3.12.2026): שורה 9 בחשבונית פאלאס 1759372 – לאיזה מוצר שויכה ולמה. לא כותב כלום.
const admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require(process.env.SA)) });
const fs = admin.firestore(), B = 'b/largpeami/', j = (o) => JSON.stringify(o);
(async () => {
  const inv = (await fs.doc(B + 'pinv/ipiowztxs923kcz').get()).data();
  [8, 11].forEach((i) => { const l = Object.assign({}, inv.lines[i]); console.log('שורה', i + 1, j(l)); });
  for (const id of ['cx101090', 'cx110994']) {
    const p = (await fs.doc(B + 'prod/' + id).get()).data() || {};
    const c = (await fs.doc(B + `prod/${id}/p/cost`).get()).data() || {};
    const w = (await fs.doc(B + `prod/${id}/p/ws`).get()).data() || {};
    console.log('\nמוצר', id, j({ name: p.name, barcode: p.barcode, sku: p.sku, price: p.price, q: p.q, r: p.r, ct: p.ct, pk: p.pk, cto: p.cto, sup: p.sup, al: p.al, upd: p.upd && new Date(p.upd).toISOString(), cost: c.cost, costAt: c.at && new Date(c.at).toISOString(), wp: w.wp }));
    const pl = await fs.collection(B + 'priceLog').where('prod', '==', id).get().catch((e) => ({ docs: [], e }));
    pl.docs.map((d) => d.data()).filter((x) => x.at > Date.now() - 3 * 864e5).forEach((x) => console.log('   שינוי מחיר/עלות:', j({ k: x.k, old: x.old, new: x.new, src: x.src, at: new Date(x.at).toISOString() })));
    const sl = await fs.collection(B + 'stockLog').where('prod', '==', id).get();
    sl.docs.map((d) => d.data()).filter((x) => x.at > Date.now() - 5 * 864e5).forEach((x) => console.log('   מלאי:', j({ delta: x.delta, why: x.why, note: x.note, at: new Date(x.at).toISOString() })));
  }
})().catch((e) => { console.error('שגיאה:', e.message); process.exit(1); });
