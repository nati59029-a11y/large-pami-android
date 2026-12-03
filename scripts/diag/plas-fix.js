// תיקון חד-פעמי (אושר ע"י בעל הפרויקט 3.12.2026): שורת מגבונים בחשבונית פאלאס 1759372 שויכה בטעות (ברקוד שגוי) ל"צלחת מרק שקוף".
// APPLY=1 – כותב. אחרת – רק מציג מה ישתנה. בטוח להרצה חוזרת: אם השורה כבר תוקנה – לא עושה כלום.
const admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require(process.env.SA)) });
const fs = admin.firestore(), FV = admin.firestore.FieldValue, B = 'b/largpeami/', j = (o) => JSON.stringify(o);
const APPLY = process.env.APPLY === '1', PINV = 'ipiowztxs923kcz', A = 'cx101090', W = 'cx110994', LI = 8, QTY = 264;
const NOTE = 'תיקון: שורת מגבונים בחשבונית 1759372 פאלאס שויכה בטעות לצלחת מרק (ברקוד שגוי)';
const withVat = (ex, vat) => Math.round(Math.round(ex * 100) * (100 + vat) / 100) / 100;
(async () => {
  console.log(APPLY ? '*** מצב ביצוע – כותב ***' : '*** ריצת ניסיון – לא כותב כלום ***');
  await fs.runTransaction(async (tx) => {
    const r = (p) => tx.get(fs.doc(B + p));
    const [inv, pa, pw, ca, cw, wa, cfg, sv] = await Promise.all([r('pinv/' + PINV), r('prod/' + A), r('prod/' + W), r(`prod/${A}/p/cost`), r(`prod/${W}/p/cost`), r(`prod/${A}/p/ws`), r('ordcfg/main'), r('psav/' + A)]);
    const sl = await tx.get(fs.collection(B + 'psavl').where('pinv', '==', PINV));
    const L = inv.get('lines'), l = L[LI];
    if (!l || !/^מגבון/.test(l.n)) throw new Error('שורה 9 לא נמצאה כמצופה');
    if (l.pid !== A) { console.log('כבר תוקן (שורה 9 משויכת ל-' + l.pid + ') – לא עושה כלום'); return; }
    const vat = typeof cfg.get('vat') === 'number' ? cfg.get('vat') : 18, now = Date.now();
    const cA = withVat(L[11].cost, vat), cW = withVat(l.cost, vat);
    console.log('מע"מ:', vat);
    console.log(`מלאי "${pa.get('name')}": ${j(pa.get('q'))} → ${QTY}- ;  "${pw.get('name')}": ${j(pw.get('q'))} → ${QTY}+`);
    console.log(`עלות "${pa.get('name')}": ${ca.get('cost')} → ${cA} ;  "${pw.get('name')}": ${cw.get('cost')} → ${cW}`);
    console.log(`מחיר סיטונאי "${pa.get('name')}": ${wa.get('wp')} → ${L[11].wp}`);
    console.log(`חשבונית שורה 9: pid ${A} → ${W}`);
    console.log('חיסכון (לא משתנה, לבדיקה): psav/' + A + ' =', j(sv.exists ? sv.data() : null));
    sl.docs.forEach((d) => console.log('   psavl', d.id, j(d.data())));
    if (!APPLY) return;
    const log = (prod, name, delta) => tx.set(fs.collection(B + 'stockLog').doc(), { prod, name, br: '_', delta, why: 'manual', note: NOTE, pinv: PINV, by: 'fix', at: now });
    const plog = (prod, k, old, nw) => tx.set(fs.collection(B + 'priceLog').doc(), { prod, k, old: old == null ? null : old, new: nw, src: 'fix', by: 'fix', at: now });
    tx.update(pa.ref, { 'q._': FV.increment(-QTY), upd: now });
    tx.update(pw.ref, { 'q._': FV.increment(QTY), upd: now, lin: now });
    log(A, pa.get('name'), -QTY); log(W, pw.get('name'), QTY);
    tx.set(ca.ref, { cost: cA, at: now, by: 'fix' }); plog(A, 'c', ca.get('cost'), cA);
    tx.set(cw.ref, { cost: cW, at: now, by: 'fix' }); plog(W, 'c', cw.get('cost'), cW);
    tx.set(wa.ref, { wp: L[11].wp, at: now, by: 'fix' });
    const L2 = L.map((x, i) => (i === LI ? Object.assign({}, x, { pid: W }) : x));
    tx.update(inv.ref, { lines: L2 });
    console.log('נכתב.');
  });
  if (APPLY) { const [a, w] = await Promise.all([fs.doc(B + 'prod/' + A).get(), fs.doc(B + 'prod/' + W).get()]); console.log('אחרי:', a.get('name'), j(a.get('q')), '|', w.get('name'), j(w.get('q'))); }
})().catch((e) => { console.error('שגיאה:', e.message); process.exit(1); });
