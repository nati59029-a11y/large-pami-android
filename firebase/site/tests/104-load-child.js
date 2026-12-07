'use strict';
// שלב 4.3 סבב 3: תסריט עזר לבדיקת העומס ב-104 – רץ כתהליך Node נפרד אחד (בלי אמולטור), כדי למדוד רק את הזיכרון של הציור.
// 80 הזמנות במקביל עם העיצוב הגדול ביותר שעובר את הבדיקה (עגול בקוטר 2,000 ס"מ, כל המקומות שנכנסים, עד 200).
// ה-bucket וה-batch מדומים (בזיכרון): נבדק הציור וההגבלה, לא Firestore ו-Storage.
// פלט: שורת JSON אחת. ארגומנט: "default" (ההגבלה של השרת) או "all" (תור בלי גבול – כל 80 מצוירים, עדיין 2 בכל רגע).
const OD = require('../functions/lib/orderDesign');

(async () => {
  const mode = process.argv[2] || 'default';
  const { E, L } = await OD.shared();
  const cap = L.layoutTable({ shape: 'round', diameterCm: 2000 }).capacity;
  const design = E.parseDesign({ shape: 'round', dims: { diameterCm: 2000 }, seats: Math.min(cap, 200), placeSetting: { glassPosition: 'left', napkinPosition: 'left', napkinFold: 'fan' }, items: [] });
  let saved = 0; let bytes = 0;
  OD.setBucket(() => ({ file: () => ({ save: async (buf) => { saved++; bytes = Math.max(bytes, buf.length); await new Promise((r) => setTimeout(r, 5)); } }) }));
  if (global.gc) global.gc();
  const base = process.memoryUsage().rss;
  let peak = base;
  const tick = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 5);
  const lim = mode === 'all' ? { max: OD.LIMITS.max, queue: 1000, waitMs: 600000 } : undefined;
  const t0 = Date.now();
  const results = await Promise.allSettled(Array.from({ length: 80 }, async (_, i) => {
    const sets = [];
    const b = { set: (ref, data) => sets.push(data) };
    const ref = { id: 'o' + i, path: 'orders/o' + i, firestore: { doc: () => ({}), collection: () => ({ doc: () => ({}) }) } };
    const order = { status: 'pending_payment' };
    const d = { designId: null, design, fromCustomerPhoto: false, attachImage: true, placeSettingText: 'x' };
    const p = await OD.writeForOrder(b, ref, order, d, new Date().toISOString(), {}, lim);
    const att = sets.find((x) => x.kind === 'design');
    return { imagePath: p, pending: order.designImagePending === true, attPending: att && att.imagePending === true, events: sets.filter((x) => x.type === 'design_image_pending').length, att: !!att };
  }));
  clearInterval(tick);
  peak = Math.max(peak, process.memoryUsage().rss);
  const ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  console.log(JSON.stringify({
    mode, seats: design.seats, n: results.length, resolved: ok.length, rejected: results.length - ok.length,
    withImage: ok.filter((x) => x.imagePath).length, pending: ok.filter((x) => x.pending && x.attPending && x.events === 1).length,
    allHaveAttachment: ok.every((x) => x.att), saved, maxPngBytes: bytes, maxActive: OD._test.sem.maxSeen,
    baseRssMB: Math.round(base / 1048576), peakRssMB: Math.round(peak / 1048576), ms: Date.now() - t0,
  }));
  process.exit(0);
})().catch((e) => { console.log(JSON.stringify({ error: String(e && e.stack || e) })); process.exit(1); });
