'use strict';
// שרת cxBot מדומה לבדיקות: מממש את החוזה (README) ורושם כל קריאה
const http = require('http');

function start(o) {
  const S = { calls: [], token: o.token, days: o.days || [], mode: {}, exportN: { new: 1, price: 2 } };
  const csvNew = '﻿קוד פריט,ברקוד,שם פריט\n900001,7290000009001,פריט חדש\n';
  const csvUpd = require('../../src/lib/caspit-core.js').csvUpd([{ c: '101', n: 'שם חדש' }]); // 0.1.24: "עדכון פריטים" (S.updBad – קובץ בתבנית אחרת)
  const csvPrice = '﻿קוד פריט,מחיר לצרכן כולל מעמ\n101,5.5\n102,10.9\n';
  const srv = http.createServer((req, res) => {
    const send = (st, body) => {
      res.writeHead(st, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type' });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'OPTIONS') return send(204, {});
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url !== '/cxBot' || req.method !== 'POST') return send(404, { ok: false, reason: 'not-found' });
      if (req.headers.authorization !== 'Bearer ' + S.token) { S.calls.push({ op: 'unauth' }); return send(401, { ok: false, reason: 'auth' }); }
      let b;
      try { b = JSON.parse(raw); } catch (e) { return send(400, { ok: false, reason: 'bad-json' }); }
      S.calls.push(b);
      const op = b.op;
      // "סנכרן עכשיו": S.req = מזהה בקשה מהטלפון; poll מחזיר אותה עד ש-hello לוקח אותה (S.taken). S.noPoll – שרת ישן בלי poll
      // 0.1.10: S.caps – יכולות השרת (today / uq); S.uq – בקשת "עדכון המחשב" עד שהתוסף עונה (ack)
      if (op === 'poll') {
        if (S.bizOff) return send(403, { ok: false, reason: 'biz-off' }); if (S.noPoll) return send(400, { ok: false, reason: 'bad-op' });
        if (b.ack !== undefined && b.ack === S.uq) S.uqTook = true;
        const out = S.req && !S.taken ? { ok: true, want: true, id: S.req } : { ok: true, want: false };
        if (S.caps) out.caps = S.caps;
        if (S.uq && !S.uqTook && b.ack === undefined) out.uq = S.uq;
        return send(200, out);
      }
      if (op === 'upload' && b.partial !== undefined && S.todayOff) return send(409, { ok: false, reason: 'today-off', msg: 'לא בשעות' });
      if (op === 'upload' && b.partial !== undefined && S.noPartial) return send(400, { ok: false, reason: 'bad-field', msg: 'שדה לא מוכר' });
      if (op === 'hello' && b.req !== undefined) { if (b.req !== S.req || S.taken) return send(409, { ok: false, reason: 'req-gone', msg: 'הבקשה כבר טופלה' }); S.taken = true; }
      if (op === 'hello') return send(200, { ok: true, runId: S.runId || 'srvrun' + S.calls.length, minVer: '0.0.1', biz: { name: 'עסק בדיקה' }, days: S.days, schedule: { at: '03:00', tz: 'Asia/Jerusalem' }, limits: { price: 500, newMax: 50 } });
      // 0.1.23: cfg (מגבלות לריצת המוצרים כל 30 דקות); S.updMax
      if (op === 'cfg') return send(200, { ok: true, schedule: { at: '03:00', tz: 'Asia/Jerusalem' }, lastSales: null, limits: { price: 500, newMax: 50, updMax: S.updMax == null ? 5 : S.updMax } });
      if (op === 'upload' || op === 'hkSnap') return send(200, { ok: true });
      if (op === 'preview') return send(200, { ok: true, cnt: { nw: 1, in: 2 } });
      if (op === 'apply') return send(200, { ok: true, done: true, res: { nw: 1 } });
      if (op === 'export') {
        const n = S.exportN[b.kind] || 0;
        if (!n) return send(200, { ok: true, n: 0, csv: '', rows: [] });
        return send(200, { ok: true, n, csv: b.kind === 'new' ? csvNew : b.kind === 'upd' ? (S.updBad ? csvNew : csvUpd) : csvPrice, rows: Array.from({ length: Math.min(n, 5) }, (_, i) => ({ c: String(100 + i) })) });
      }
      // 0.1.31: מבצעים לכספית – S.pq = [מבצעים מוכנים], S.pqMan = [טיפול ידני]; S.pm = { id: 'p'|'d'|'x'|'m' } (כמו cxPromo); S.markFail = 'd' → הסימון נכשל פעם אחת
      //   S.pr = { id: run } – הריצה שרשמה p (d / x רק מאותה ריצה, rc – רק על p); ids – רק מה שאושר; p שנשאר → cl (לא נספר ב-max) + man 'stale'
      // 0.1.32: S.pauto = { on, en, off, onAt, clr } (כמו cxcfg/main – ברירת מחדל פועל); auto:true כשכבוי → כלום; report promo alarm → off (כמו pqAutoStop)
      // סבב בדיקה 1: עצירה באזעקה → promoQ ריק (halted) ו-promoMark p נדחה גם בלי auto; אזעקה נוספת → off.more; התשובה ל-report מחזירה aid;
      //   S.reportFail – report נכשל (רשת); S.reenable() – מנהל מפעיל מחדש (clr = מזהי האזעקות שנוקו)
      const pauto = () => (S.pauto = S.pauto || { on: true, en: true, off: null, onAt: null, clr: [] });
      S.reenable = () => { const p0 = pauto(), ids = p0.off ? [p0.off.id].concat((p0.off.more || []).map((a) => a.id)) : []; S.pauto = { on: true, en: true, off: null, onAt: Date.now(), clr: (p0.clr || []).concat(ids) }; };
      if (op === 'promoQ' && (pauto().off || (b.auto === true && !pauto().on))) return send(200, { ok: true, list: [], cl: [], man: [], ed: 0, off: 0, busy: 0, tot: 0, auto: false, pauto: pauto(), halted: !!pauto().off });
      if (op === 'promoMark' && b.st === 'p' && pauto().off) return send(409, { ok: false, reason: 'promo-halted' });
      if (op === 'promoMark' && b.auto === true && !pauto().on) return send(409, { ok: false, reason: 'promo-auto-off' });
      if (op === 'report' && b.kind === 'promo' && b.st === 'alarm') {
        if (S.reportFail) return send(500, { ok: false, reason: 'internal' });
        const p0 = pauto(), aid = b.aid || b.run, rec = { at: Date.now(), c: b.c, run: b.run, id: aid };
        const known = (p0.clr || []).includes(aid) || (p0.off && [p0.off.id].concat((p0.off.more || []).map((a) => a.id)).includes(aid));
        if (!known) S.pauto = Object.assign({}, p0, { on: false, off: p0.off ? Object.assign({}, p0.off, { more: (p0.off.more || []).concat([rec]) }) : Object.assign(rec, { more: [] }) });
        return send(200, { ok: true, aid });
      }
      if (op === 'promoQ') {
        const list = [], cl = [], man = (S.pqMan || []).slice(), max = b.max, ids = Array.isArray(b.ids) ? b.ids : null; let ed = 0, more = 0;
        for (const x of S.pq || []) {
          if (ids && !ids.includes(x.id)) continue;
          const st = (S.pm || {})[x.id];
          if (st === 'd') { ed++; continue; }
          if (st === 'p') { cl.push({ id: x.id, n: x.n, cl: true }); man.push({ id: x.id, n: x.n, why: 'stale', r: 'נעצר באמצע' }); continue; }
          if (st === 'm') { man.push({ id: x.id, n: x.n, why: 'check', r: 'לבדוק' }); continue; }
          if (list.length >= max) { more++; continue; }
          list.push(x);
        }
        const out = { ok: true, list, cl, man, ed, off: 0, busy: 0, more, tot: (S.pq || []).length, auto: pauto().on, pauto: pauto() };
        if (S.haltAfterQ) { S.haltAfterQ = false; S.pauto = Object.assign({}, pauto(), { on: false, off: { at: Date.now(), c: 'promo-push-alarm', run: 'other12345', id: 'hother12345', more: [] } }); } // סבב בדיקה 1: אזעקה ממקום אחר
        if (S.offAfterQ && b.auto === true) { S.offAfterQ = false; S.pauto = { on: false, en: false, off: null, onAt: null, clr: [] }; } // 0.1.32: כיבוי באמצע ריצה
        return send(200, out);
      }
      // 0.1.58 (שלב 3): promoIn – רק כש-S.pin (ברירת מחדל: שרת בלי promoIn → bad-op, כך שהבדיקות הקיימות לא מריצות ייבוא אחרי כל ריצה); S.piOld: שרת ישן (bad-op); S.piFail = מספר המנה (1…) שנכשלת פעם אחת ב-500; S.piBad – כל מנה עם מבצעים נדחית (bad-items).
      //   כמו השרת: עד 25 במנה, בלי מבצעים ובלי snap → bad-items; כל מבצע ב-items חייב להופיע ב-snap.ids; full רק כש-ids.length === tot
      if (op === 'promoIn') {
        if (S.piOld || !S.pin) return send(400, { ok: false, reason: 'bad-op' });
        const items = Array.isArray(b.items) ? b.items : null;
        if (!items || items.length > 25) return send(400, { ok: false, reason: 'bad-items' });
        if (!items.length && b.snap === undefined) return send(400, { ok: false, reason: 'bad-items', msg: 'אין מה לייבא' });
        S.piN = (S.piN || 0) + (items.length ? 1 : 0);
        if (items.length && S.piFail === S.piN) { S.piFail = null; S.piN--; return send(500, { ok: false, reason: 'internal' }); }
        if (items.length && S.piBad) return send(400, { ok: false, reason: 'bad-items' });
        if (b.snap && items.some((x) => !b.snap.ids.includes(x.xid))) return send(400, { ok: false, reason: 'bad-snap' });
        return send(200, { ok: true, dry: true, n: { new: items.length, upd: 0, same: 0, ro: items.filter((x) => !x.act).length, drop: 0 }, full: !!(b.snap && b.snap.full && b.snap.ids.length === b.snap.tot), ...(S.piRaw ? { raw: 1 } : {}) });
      }
      if (op === 'promoRaw') { if (!S.piRaw) return send(400, { ok: false, reason: 'bad-op' }); S.raws = (S.raws || []).concat(b.raw); return S.piRaw === 'fail' ? send(500, { ok: false, reason: 'internal' }) : send(200, { ok: true, n: b.raw.length }); }
      // 0.1.58: promoMark d עם xid; S.markNoXid – שרת ישן שלא מכיר xid (bad-field)
      if (op === 'promoMark' && b.xid !== undefined && S.markNoXid) return send(400, { ok: false, reason: 'bad-field', msg: 'שדה לא מוכר' });
      if (op === 'promoMark') {
        S.pm = S.pm || {}; S.pr = S.pr || {}; const cur = S.pm[b.id];
        if (S.markFail === b.st) { S.markFail = null; return send(500, { ok: false, reason: 'internal' }); }
        if (typeof b.run !== 'string' || !b.run) return send(400, { ok: false, reason: 'bad-mark' });
        if (b.st === 'p' && S.claimRefuse) return send(409, { ok: false, reason: 'promo-claimed' });
        if (b.st === 'p') { if (cur && cur !== 'x') return send(409, { ok: false, reason: 'promo-claimed' }); S.pm[b.id] = 'p'; S.pr[b.id] = b.run; return send(200, { ok: true, st: 'p' }); }
        if (b.st === 'd' && cur === 'd') return send(200, { ok: true, st: 'd', dup: true });
        if (cur !== 'p') return send(409, { ok: false, reason: 'promo-not-claimed' });
        if (b.rc ? !['d', 'm'].includes(b.st) : (b.st === 'm' || S.pr[b.id] !== b.run)) return send(409, { ok: false, reason: 'promo-not-owner' });
        S.pm[b.id] = b.st; return send(200, { ok: true, st: b.st });
      }
      if (op === 'importResult' || op === 'report') return send(200, { ok: true });
      return send(400, { ok: false, reason: 'bad-op' });
    });
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve(Object.assign(S, { port: srv.address().port, close: () => new Promise((r) => srv.close(r)), ops: (op) => S.calls.filter((c) => c.op === op) }))));
}
module.exports = { start };
