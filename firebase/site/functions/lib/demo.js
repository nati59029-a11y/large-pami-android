'use strict';
// סימון נתוני דמו (בקשת הבדיקה הכוללת 1.8): כל עוד האתר במצב דמו (settings/public.siteMode אינו 'live'),
// השרת מסמן isDemo: true בכל מסמך חדש שהוא יוצר – מוצר, צבע, קטגוריה, עלות, מחיר סיטונאי, כרטיס לקוח, תנאים,
// הזמנה (ותתי-האוספים שלה), תשלום ועבודת צילום. כך אפשר למחוק את כל נתוני הבדיקה לפני ההשקה. יומנים (audit_log,
// customer_sessions) לא מסומנים. כשאין מסמך הגדרות או שדה – נחשב דמו (הנחה: בטוח יותר).
async function demoMark(db, tx) {
  const ref = db.doc('settings/public');
  const s = tx ? await tx.get(ref) : await ref.get();
  return s.exists && s.get('siteMode') === 'live' ? {} : { isDemo: true };
}
module.exports = { demoMark };
