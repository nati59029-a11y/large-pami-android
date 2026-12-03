// תיקון חד-פעמי 2 (אושר ע"י בעל הפרויקט 3.12.2026): מחיקת החיסכון השגוי של שורה 9 בחשבונית פאלאס 1759372, ומחיר סיטונאי 2.90 למגבונים פרימיום 72.
// APPLY=1 – כותב. אחרת – רק מציג. בטוח להרצה חוזרת.
const admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require(process.env.SA)) });
const fs = admin.firestore(), B = 'b/largpeami/', j = (o) => JSON.stringify(o);
const APPLY = process.env.APPLY === '1', PINV = 'ipiowztxs923kcz', A = 'cx101090', W = 'cx110994', WP = 2.9;
(async () => {
  console.log(APPLY ? '*** מצב ביצוע – כותב ***' : '*** ריצת ניסיון – לא כותב כלום ***');
  await fs.runTransaction(async (tx) => {
    const [sl, sv, ws] = await Promise.all([tx.get(fs.doc(B + `psavl/${PINV}_8_0`)), tx.get(fs.doc(B + 'psav/' + A)), tx.get(fs.doc(B + `prod/${W}/p/ws`))]);
    const segs = sv.exists && Array.isArray(sv.get('segs')) ? sv.get('segs') : [];
    const keep = segs.filter((g) => !(g.pinv === PINV && g.lo === 1.9));
    console.log('ספר החיסכון psavl/' + PINV + '_8_0:', sl.exists ? j(sl.data()) : '(כבר לא קיים)');
    if (sl.exists && (sl.get('pid') !== A || sl.get('total') !== 19.2)) throw new Error('הרשומה לא כמצופה – עוצר');
    console.log('חלקים psav/' + A + ':', j(segs), '→', j(keep));
    console.log('סיטונאי מגבונים:', ws.exists ? ws.get('wp') : null, '→', WP);
    if (!APPLY) return;
    const now = Date.now();
    if (sl.exists) tx.delete(sl.ref);
    if (keep.length !== segs.length) tx.set(sv.ref, { segs: keep, upd: now });
    tx.set(ws.ref, { wp: WP, at: now, by: 'fix' });
    console.log('נכתב.');
  });
})().catch((e) => { console.error('שגיאה:', e.message); process.exit(1); });
