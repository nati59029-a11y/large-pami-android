// הוספת שם נוסף (אושר ע"י בעל הפרויקט 3.12.2026): "צלחת לפתן קריסטל נצנץ" למוצר "קסרול יוקרתי" (cx110448). APPLY=1 – כותב.
const admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require(process.env.SA)) });
const fs = admin.firestore(), B = 'b/largpeami/', AL = 'צלחת לפתן קריסטל נצנץ', APPLY = process.env.APPLY === '1';
(async () => {
  console.log(APPLY ? '*** מצב ביצוע ***' : '*** ריצת ניסיון ***');
  const ref = fs.doc(B + 'prod/cx110448');
  await fs.runTransaction(async (tx) => {
    const s = await tx.get(ref), al = Array.isArray(s.get('al')) ? s.get('al') : [];
    console.log('מוצר:', s.get('name'), '| כינויים עכשיו:', JSON.stringify(al));
    if (s.get('name') !== 'קסרול יוקרתי') throw new Error('המוצר לא כמצופה');
    if (al.includes(AL)) { console.log('כבר קיים'); return; }
    console.log('יתווסף:', AL);
    if (APPLY) { tx.update(ref, { al: al.concat([AL]), upd: Date.now() }); console.log('נכתב.'); }
  });
})().catch((e) => { console.error('שגיאה:', e.message); process.exit(1); });
