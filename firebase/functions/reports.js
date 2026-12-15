'use strict';
// דוחות ניהוליים (פרק 15 באפיון, 3.12.2026). פונקציה אחת: repRun – החישוב בשרת, עם הגבלת טווח (עד שנה) וכמות (עד MAX_ORD הזמנות,
// עד MAX_ROWS שורות בתשובה), כדי לא לטעון את כל הנתונים לטלפון. קריאה בלבד – בלי כתיבה ובלי שינוי במבנה הנתונים.
// מקורות קיימים: ord (הזמנות, dv – משלוחים), ardoc (זיכויים), po (רכש), prod (מלאי, min), cml (עמלות – comm.js), lib/ord-profit.js (רווח).
// הרשאות: מנהל, או עובד עם הרשאת הזמנות (ord) – רק בסניפים שלו. עמודות כספיות (עלות, רווח) ודוחות רווחיות – למנהל בלבד.
// דוח עמלות לעובד – רק השורות שלו.

const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region');
const logger = require('firebase-functions/logger');
const T = require('./lib/tenant');
const { inputObject, hasPerm, requireStaff } = require('./lib/roles');
const { profitOf, ilDayStart } = require('./lib/ord-profit');
const AC = require('./lib/ar-calc');
const O = require('./orders')._core;

const { bad, deny, pre, NB } = O;
const DAY_RE = /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const BR_RE = /^[a-z0-9_]{2,20}$/;
const MAX_ORD = 3000, MAX_ROWS = 500, MAX_PROD = 5000;
const REPS = ['sum', 'cust', 'emp', 'oprof', 'pprof', 'open', 'late', 'unpaid', 'cx', 'dlv', 'comm', 'po', 'short', 'pop', 'dead'];
const FIN_ONLY = ['oprof', 'pprof'];
const ST_HE = { new: 'חדשה', work: 'בטיפול', wait_pay: 'ממתינה לתשלום', paid: 'שולמה', out: 'יצאה', done: 'הושלמה', cancel: 'בוטלה' };
const DV_HE = { wait: 'ממתין לתיאום', ready: 'מוכן', out: 'יצא', way: 'בדרך', done: 'סופק', fail: 'נכשל', rej: 'נדחה' };
const PO_HE = { draft: 'טיוטה', wait: 'ממתינה לאישור', ok: 'מאושרת', sent: 'נשלחה', part: 'התקבלה חלקית', rcv: 'התקבלה', cancel: 'בוטלה' };
const canBr = (w, br) => !w.mine || w.mine.includes(br); // כמו canBr ב-orders.js (עובד משויך – רק הסניפים שלו)
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const ag = (x) => Math.round(x) / 100;
const isPaid = (o) => !!o.paid && typeof o.paid === 'object' && ['paid', 'out', 'done'].includes(o.status);
const netOf = (o) => ((o.vm === 'ex' || o.vm === 'inc') && isNum(o.net) ? o.net : (isNum(o.total) ? Math.round(o.total * 10000 / (100 + (isNum(o.vr) ? o.vr : AC.VAT0))) / 100 : 0));
const ilDay = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const nm = (o) => String((o.cust && o.cust.name) || '').slice(0, 60);
const nextDay = (d) => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd + 1)).toISOString().slice(0, 10); };

// עמודה: [מפתח, כותרת, סוג ('t' טקסט, 'n' מספר, 'm' ₪, 'd' תאריך), כספי?]
const col = (k, l, f, fin) => ({ k, l, f: f || 't', fin: !!fin });

async function rangeOf(input) {
  if (typeof input.from !== 'string' || !DAY_RE.test(input.from) || typeof input.to !== 'string' || !DAY_RE.test(input.to)) throw bad('bad-date', 'בחרו תאריכים');
  ilDayStart(input.to);
  const t0 = ilDayStart(input.from), t1 = ilDayStart(nextDay(input.to));
  if (t1 <= t0) throw bad('bad-date', 'תאריך הסיום לפני תאריך ההתחלה');
  if (t1 - t0 > 367 * 86400e3) throw bad('bad-date', 'טווח של עד שנה');
  return { t0, t1, from: input.from, to: input.to };
}
async function ordsIn(db, w, R, br) {
  const qs = await db.collection('ord').where('at', '>=', R.t0).where('at', '<', R.t1).orderBy('at', 'desc').limit(MAX_ORD + 1).get();
  if (qs.size > MAX_ORD) throw pre('too-many', `יותר מ-${MAX_ORD} הזמנות בטווח – בחרו טווח קצר יותר`);
  return qs.docs.map((s) => Object.assign({ id: s.id }, s.data())).filter((o) => (!br || o.br === br) && canBr(w, o.br));
}
async function costsFor(db, L) {
  const need = [...new Set(L.flatMap((o) => (Array.isArray(o.items) ? o.items : []).filter((it) => it && it.pid && typeof it.c !== 'number' && O.ID_RE.test(it.pid)).map((it) => it.pid)))];
  const cur = new Map();
  for (let k = 0; k < need.length; k += 300) (await db.getAll(...need.slice(k, k + 300).map((id) => db.doc(`prod/${id}/p/cost`)))).forEach((s) => { if (s.exists && isNum(s.get('cost'))) cur.set(s.ref.parent.parent.id, s.get('cost')); });
  return cur;
}
async function ncOf(db) { const s = await db.doc('ordcfg/main').get(); return s.exists && s.get('nc') === 'zero' ? 'zero' : 'skip'; }
const live = (L) => L.filter((o) => o.status !== 'cancel');
const ordRow = (o) => ({ no: o.no || 0, name: nm(o), at: o.at || 0, br: o.br || NB, st: ST_HE[o.status] || o.status || '', total: ag(Math.round(AC.payOf(o) * 100)) });
const ORD_COLS = [col('no', 'הזמנה', 'n'), col('name', 'לקוח'), col('at', 'תאריך', 'd'), col('st', 'סטטוס'), col('total', 'סכום', 'm')];
function groupBy(L, key, label) {
  const M = new Map();
  for (const o of L) {
    const k = key(o);
    if (!M.has(k)) M.set(k, { name: label(o), n: 0, net: 0, total: 0, profit: 0, deal: 0 });
    const g = M.get(k);
    g.n++; g.net += Math.round(netOf(o) * 100); g.total += Math.round(AC.payOf(o) * 100); g.profit += o._p || 0; g.deal += o._d || 0;
  }
  return [...M.values()].sort((a, b) => b.net - a.net).map((g) => ({ name: g.name, n: g.n, net: ag(g.net), total: ag(g.total), profit: ag(g.profit), deal: ag(g.deal), all: ag(g.profit + g.deal) }));
}

const RUN = {
  async sum(db, w, R, br) {
    const L = await ordsIn(db, w, R, br), V = live(L);
    const by = {};
    for (const o of L) by[o.status] = (by[o.status] || 0) + 1;
    const net = V.reduce((a, o) => a + Math.round(netOf(o) * 100), 0), tot = V.reduce((a, o) => a + Math.round(AC.payOf(o) * 100), 0);
    const paid = V.filter(isPaid), paidA = paid.reduce((a, o) => a + Math.round(AC.payOf(o) * 100), 0);
    const rows = [
      { name: 'הזמנות (בלי מבוטלות)', v: V.length }, { name: 'מכירות לפני מע"מ', v: ag(net) }, { name: 'מכירות כולל מע"מ', v: ag(tot) },
      { name: 'ממוצע להזמנה', v: V.length ? ag(tot / V.length) : 0 }, { name: 'שולמו', v: paid.length }, { name: 'סכום ששולם', v: ag(paidA) },
    ].concat(Object.keys(ST_HE).map((k) => ({ name: 'סטטוס: ' + ST_HE[k], v: by[k] || 0 })));
    return { cols: [col('name', 'נתון'), col('v', 'ערך', 'n')], rows };
  },
  async cust(db, w, R, br, fin) {
    const V = live(await ordsIn(db, w, R, br));
    if (fin) await withProfit(db, V);
    return { cols: [col('name', 'לקוח'), col('n', 'הזמנות', 'n'), col('net', 'לפני מע"מ', 'm'), col('total', 'כולל מע"מ', 'm'), col('profit', 'רווח במחיר רגיל', 'm', true), col('deal', 'רווח ממבצעים', 'm', true), col('all', 'רווח כולל', 'm', true)], rows: groupBy(V, (o) => o.custId || ('n:' + nm(o)), (o) => nm(o) || 'ללא שם') };
  },
  async emp(db, w, R, br, fin) {
    const V = live(await ordsIn(db, w, R, br));
    if (fin) await withProfit(db, V);
    return { cols: [col('name', 'עובד'), col('n', 'הזמנות', 'n'), col('net', 'לפני מע"מ', 'm'), col('total', 'כולל מע"מ', 'm'), col('profit', 'רווח במחיר רגיל', 'm', true), col('deal', 'רווח ממבצעים', 'm', true), col('all', 'רווח כולל', 'm', true)], rows: groupBy(V, (o) => o.by || '', (o) => String(o.byName || '').slice(0, 40) || 'לא ידוע') };
  },
  async oprof(db, w, R, br) {
    const V = live(await ordsIn(db, w, R, br));
    const cur = await costsFor(db, V), nc = await ncOf(db);
    // 15.12.2026 (מבצעים בקנייה): "רווח" = לפי העלות הרגילה; "רווח ממבצעים" = יחידות שנקנו במבצע; "רווח כולל" = שניהם
    const rows = V.map((o) => { const p = profitOf(o, cur, nc); return { no: o.no || 0, name: nm(o), at: o.at || 0, total: ag(p.total), cost: ag(p.cost), profit: ag(p.profit), deal: ag(p.deal || 0), all: ag(p.profit + (p.deal || 0)), pct: p.total ? Math.round((p.profit + (p.deal || 0)) * 1000 / p.total) / 10 : 0, miss: p.miss }; });
    return { cols: [col('no', 'הזמנה', 'n'), col('name', 'לקוח'), col('at', 'תאריך', 'd'), col('total', 'סכום', 'm'), col('cost', 'עלות רגילה', 'm', true), col('profit', 'רווח במחיר רגיל', 'm', true), col('deal', 'רווח ממבצעים', 'm', true), col('all', 'רווח כולל', 'm', true), col('pct', '% רווח', 'n', true), col('miss', 'שורות בלי עלות', 'n')], rows };
  },
  async pprof(db, w, R, br) {
    const V = live(await ordsIn(db, w, R, br));
    const cur = await costsFor(db, V);
    const M = new Map();
    for (const o of V) {
      const k0 = (o.vm === 'ex' || o.vm === 'inc') && isNum(o.gross) && isNum(o.total) && o.total ? o.gross / o.total : 1; // כמו profitOf: הכנסה כולל מע"מ ואחרי הנחה
      for (const it of o.items || []) {
        if (!it) continue;
        const k = it.pid || 'n:' + String(it.n || '');
        if (!M.has(k)) M.set(k, { name: String(it.n || '').slice(0, 60), q: 0, rev: 0, cost: 0, miss: 0, deal: 0 });
        const g = M.get(k), q = isNum(it.qty) ? it.qty : 0;
        g.q += q; g.rev += Math.round(q * (isNum(it.price) ? it.price : 0) * k0 * 100);
        const c = isNum(it.c) ? it.c : (it.pid && isNum(cur.get(it.pid)) ? cur.get(it.pid) : null);
        if (c == null) g.miss++; else g.cost += Math.round(q * c * 100);
        if (isNum(it.dq) && it.dq > 0 && isNum(it.du) && it.du > 0) g.deal += Math.round(it.dq * it.du * 100); // 15.12.2026: רווח ממבצע בקנייה
      }
    }
    const rows = [...M.values()].map((g) => ({ name: g.name, q: Math.round(g.q * 1000) / 1000, rev: ag(g.rev), cost: ag(g.cost), profit: g.miss ? null : ag(g.rev - g.cost), deal: ag(g.deal), all: g.miss ? null : ag(g.rev - g.cost + g.deal), miss: g.miss })).sort((a, b) => (b.all || 0) - (a.all || 0));
    return { cols: [col('name', 'מוצר'), col('q', 'כמות', 'n'), col('rev', 'מכירות', 'm'), col('cost', 'עלות רגילה', 'm', true), col('profit', 'רווח במחיר רגיל', 'm', true), col('deal', 'רווח ממבצעים', 'm', true), col('all', 'רווח כולל', 'm', true), col('miss', 'שורות בלי עלות', 'n')], rows };
  },
  async open(db, w, R, br) {
    const L = (await ordsIn(db, w, R, br)).filter((o) => !['done', 'cancel'].includes(o.status));
    return { cols: ORD_COLS, rows: L.map(ordRow) };
  },
  async late(db, w, R, br) {
    const today = ilDay(Date.now());
    const L = (await ordsIn(db, w, R, br)).filter((o) => o.status !== 'cancel' && o.status !== 'done' && o.dv && typeof o.dv.d === 'string' && o.dv.d < today && !(o.dv.st === 'done' && !o.dv.pt));
    return { cols: ORD_COLS.concat([col('d', 'משלוח מבוקש'), col('late', 'ימי איחור', 'n'), col('dst', 'סטטוס משלוח')]),
      rows: L.map((o) => Object.assign(ordRow(o), { d: o.dv.d, late: Math.round((Date.parse(today) - Date.parse(o.dv.d)) / 86400e3), dst: o.dv.pt ? 'סופק חלקית' : DV_HE[o.dv.st] || '' })).sort((a, b) => b.late - a.late) };
  },
  async unpaid(db, w, R, br) {
    const now = Date.now();
    const L = live(await ordsIn(db, w, R, br)).filter((o) => !isPaid(o) && o.src !== 'site'); // א7: הזמנה מהאתר שולמה באתר – לא "לא שולמה"
    return { cols: ORD_COLS.concat([col('days', 'ימים מאז ההזמנה', 'n')]), rows: L.map((o) => Object.assign(ordRow(o), { days: Math.floor((now - (o.at || now)) / 86400e3) })) };
  },
  async cx(db, w, R, br) {
    const L = (await ordsIn(db, w, R, br)).filter((o) => o.status === 'cancel');
    const rows = L.map((o) => ({ t: 'ביטול הזמנה', no: o.no || 0, name: nm(o), at: (o.cancel && o.cancel.at) || o.at || 0, amt: ag(Math.round(AC.payOf(o) * 100)), why: String((o.cancel && (o.cancel.reason || o.cancel.why)) || '').slice(0, 120) }));
    const cs = await db.collection('ardoc').where('at', '>=', R.t0).where('at', '<', R.t1).limit(MAX_ORD + 1).get();
    if (cs.size > MAX_ORD) throw pre('too-many', 'יותר מדי מסמכים בטווח – בחרו טווח קצר יותר');
    for (const s of cs.docs) {
      const d = s.data();
      if (d.t !== 'cr' || (br && d.br !== br) || !canBr(w, d.br)) continue;
      rows.push({ t: 'זיכוי' + (d.void || d.st === 'void' ? ' (מבוטל)' : ''), no: d.no || 0, name: String((d.custSnap && d.custSnap.name) || '').slice(0, 60), at: d.at || 0, amt: ag(d.gross || 0), why: String(d.note || '').slice(0, 120) });
    }
    rows.sort((a, b) => b.at - a.at);
    return { cols: [col('t', 'סוג'), col('no', 'מספר', 'n'), col('name', 'לקוח'), col('at', 'תאריך', 'd'), col('amt', 'סכום', 'm'), col('why', 'סיבה')], rows };
  },
  async dlv(db, w, R, br) {
    const qs = await db.collection('ord').where('dv.d', '>=', R.from).where('dv.d', '<=', R.to).limit(MAX_ORD + 1).get();
    if (qs.size > MAX_ORD) throw pre('too-many', 'יותר מדי משלוחים בטווח – בחרו טווח קצר יותר');
    const L = qs.docs.map((s) => s.data()).filter((o) => o.status !== 'cancel' && (!br || o.br === br) && canBr(w, o.br));
    const TP = { our: 'שליח שלנו', self: 'איסוף עצמי', co: 'חברת שילוח' };
    const rows = L.map((o) => ({ d: o.dv.d, no: o.no || 0, name: nm(o), tp: TP[o.dv.tp] || '', dst: o.dv.st === 'done' && o.dv.pt ? 'סופק חלקית' : DV_HE[o.dv.st] || '', rn: o.dv.rn || '', fee: isNum(o.dv.fee) ? o.dv.fee : 0 })).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.no - b.no));
    return { cols: [col('d', 'תאריך משלוח'), col('no', 'הזמנה', 'n'), col('name', 'לקוח'), col('tp', 'סוג'), col('dst', 'סטטוס'), col('rn', 'אחראי'), col('fee', 'עלות משלוח', 'm', true)], rows };
  },
  async comm(db, w, R, br, fin) {
    // חודשי העמלה שבטווח (לפי m), מנהל – כולם; עובד – רק שלו
    const ms = [];
    for (let m = R.from.slice(0, 7); m <= R.to.slice(0, 7) && ms.length < 13; m = require('./comm')._core.nextM(m)) ms.push(m);
    const E = new Map();
    for (const m of ms) {
      let q = db.collection('cml').where('m', '==', m);
      if (!fin) q = q.where('u', '==', w.uid);
      const s = await q.limit(MAX_ORD + 1).get();
      if (s.size > MAX_ORD) throw pre('too-many', 'יותר מדי שורות עמלה – בחרו טווח קצר יותר');
      for (const d of s.docs) {
        const l = d.data(), k = m + '|' + l.u;
        if (!E.has(k)) E.set(k, { m, name: l.un || '', n: 0, b: 0, amt: 0 });
        const e = E.get(k); if (l.un) e.name = l.un;
        e.amt += l.amt || 0; if (l.k === 'ord') { e.b += l.b || 0; if (l.amt > 0) e.n++; }
      }
    }
    return { cols: [col('m', 'חודש'), col('name', 'עובד'), col('n', 'הזמנות', 'n'), col('b', 'מכירות לפני מע"מ', 'm'), col('amt', 'עמלה', 'm')],
      rows: [...E.values()].map((e) => ({ m: e.m, name: e.name, n: e.n, b: ag(e.b), amt: ag(e.amt) })).sort((a, b) => (a.m < b.m ? -1 : a.m > b.m ? 1 : b.amt - a.amt)) };
  },
  async po(db, w, R, br) {
    const qs = await db.collection('po').where('at', '>=', R.t0).where('at', '<', R.t1).limit(MAX_ORD + 1).get();
    if (qs.size > MAX_ORD) throw pre('too-many', 'יותר מדי הזמנות רכש בטווח – בחרו טווח קצר יותר');
    const L = qs.docs.map((s) => s.data()).filter((d) => (!br || d.br === br) && canBr(w, d.br));
    return { cols: [col('no', 'מספר', 'n'), col('sup', 'ספק'), col('at', 'תאריך', 'd'), col('st', 'סטטוס'), col('n', 'שורות', 'n'), col('total', 'סכום צפוי (לפני מע"מ)', 'm', true)],
      rows: L.sort((a, b) => (b.at || 0) - (a.at || 0)).map((d) => ({ no: d.no || 0, sup: String((d.sup && d.sup.name) || '').slice(0, 60), at: d.at || 0, st: PO_HE[d.st] || d.st || '', n: (d.lines || []).length, total: isNum(d.total) ? d.total : 0 })) };
  },
  async short(db, w, R, br) {
    const ps = await db.collection('prod').limit(MAX_PROD + 1).get();
    if (ps.size > MAX_PROD) throw pre('too-many', 'יותר מדי מוצרים');
    const brs = br ? [br] : (w.branches.length ? w.branches.filter((b) => b.on !== false && canBr(w, b.id)).map((b) => b.id) : [NB]);
    const rows = [];
    for (const s of ps.docs) {
      const p = s.data();
      if (p.on === false || !p.min || typeof p.min !== 'object') continue;
      for (const b of brs) {
        const mn = isNum(p.min[b]) ? p.min[b] : isNum(p.min['*']) ? p.min['*'] : null;
        if (mn == null) continue;
        const free = Math.round((O.qOf(p, b) - O.rOf(p, b)) * 1000) / 1000;
        if (free < mn) rows.push({ name: String(p.name || '').slice(0, 60), br: b, q: O.qOf(p, b), r: O.rOf(p, b), free, min: mn, gap: Math.round((mn - free) * 1000) / 1000 });
      }
    }
    return { cols: [col('name', 'מוצר'), col('br', 'סניף'), col('q', 'במלאי', 'n'), col('r', 'שמור', 'n'), col('free', 'זמין', 'n'), col('min', 'מינימום', 'n'), col('gap', 'חסר', 'n')], rows: rows.sort((a, b) => b.gap - a.gap) };
  },
  async pop(db, w, R, br) {
    const V = live(await ordsIn(db, w, R, br));
    const M = new Map();
    for (const o of V) for (const it of o.items || []) {
      if (!it) continue;
      const k = it.pid || 'n:' + String(it.n || '');
      if (!M.has(k)) M.set(k, { name: String(it.n || '').slice(0, 60), q: 0, n: 0, rev: 0 });
      const g = M.get(k); g.q += isNum(it.qty) ? it.qty : 0; g.n++; g.rev += Math.round((isNum(it.qty) ? it.qty : 0) * (isNum(it.price) ? it.price : 0) * 100);
    }
    return { cols: [col('name', 'מוצר'), col('q', 'כמות', 'n'), col('n', 'הזמנות', 'n'), col('rev', 'מכירות', 'm')], rows: [...M.values()].sort((a, b) => b.q - a.q).slice(0, 100).map((g) => ({ name: g.name, q: Math.round(g.q * 1000) / 1000, n: g.n, rev: ag(g.rev) })) };
  },
  async dead(db, w, R, br) {
    const V = live(await ordsIn(db, w, R, br));
    const used = new Set();
    for (const o of V) for (const it of o.items || []) if (it && it.pid) used.add(it.pid);
    const ps = await db.collection('prod').limit(MAX_PROD + 1).get();
    if (ps.size > MAX_PROD) throw pre('too-many', 'יותר מדי מוצרים');
    const rows = [];
    for (const s of ps.docs) {
      const p = s.data();
      if (p.on === false || used.has(s.id)) continue;
      const q = br ? O.qOf(p, br) : Object.values(p.q || {}).reduce((a, x) => a + (isNum(x) ? x : 0), 0);
      rows.push({ name: String(p.name || '').slice(0, 60), q: Math.round(q * 1000) / 1000 });
    }
    return { cols: [col('name', 'מוצר'), col('q', 'במלאי', 'n')], rows: rows.sort((a, b) => b.q - a.q) };
  },
};
async function withProfit(db, V) {
  const cur = await costsFor(db, V), nc = await ncOf(db);
  for (const o of V) { const p = profitOf(o, cur, nc); o._p = p.profit; o._d = p.deal || 0; } // _d – 15.12.2026: רווח ממבצע בקנייה
}

// repRun({ r, from, to, br? }) → { r, from, to, fin, cols:[{ k, l, f }], rows:[…], n, more? }
async function repRun(request) {
  const w = await O.withBr(await requireStaff(request, { feature: 'orders' }));
  const fin = w.role === 'manager';
  if (!fin && !hasPerm(w, 'ord')) throw deny('no-perm', 'אין לך הרשאה לדוחות. פנה למנהל.');
  const input = inputObject(request);
  O.onlyKeys(input, ['r', 'from', 'to', 'br']);
  if (!REPS.includes(input.r)) throw bad('bad-rep', 'דוח לא מוכר');
  if (FIN_ONLY.includes(input.r) && !fin) throw deny('manager-only', 'דוחות רווחיות – למנהל בלבד');
  const R = await rangeOf(input);
  let br = null;
  if (input.br != null && input.br !== '') {
    if (typeof input.br !== 'string' || !BR_RE.test(input.br) || !w.branches.some((b) => b.id === input.br)) throw bad('bad-br', 'סניף לא תקין');
    if (!canBr(w, input.br)) throw deny('foreign-br', 'אין לך הרשאה לסניף הזה');
    br = input.br;
  }
  const db = T.tdb();
  const out = await RUN[input.r](db, w, R, br, fin);
  let cols = out.cols, rows = out.rows;
  if (!fin) { const drop = cols.filter((c) => c.fin).map((c) => c.k); cols = cols.filter((c) => !c.fin); rows = rows.map((x) => { const y = Object.assign({}, x); for (const k of drop) delete y[k]; return y; }); }
  const more = rows.length > MAX_ROWS;
  return Object.assign({ r: input.r, from: R.from, to: R.to, br: br || '', fin, cols: cols.map((c) => ({ k: c.k, l: c.l, f: c.f })), rows: rows.slice(0, MAX_ROWS), n: rows.length }, more ? { more: true } : {});
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`reports: ${name} failed`, { name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
exports.repRun = onCall({ timeoutSeconds: 120, memory: '512MiB' }, wrap('repRun', repRun));
Object.defineProperty(exports, '_core', { enumerable: false, value: { REPS, FIN_ONLY, RUN, netOf, repRun, costsFor, ncOf } }); // repRun / costsFor / ncOf – גם לעוזר הניהולי (ai-assist.js), קריאה בלבד
