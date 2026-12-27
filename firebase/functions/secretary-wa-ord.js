'use strict';
// הזמנות בווצאפ (27.12.2026): שיחה עם הלקוח → סיכום עם מחירים מהאפליקציה → אישור הלקוח → הזמנה אמיתית. לוגיקה טהורה: lib/wa-ord.js.
//
// קליטה: secretary-wa.js doSec קורא ל-gate (פעיל לשולח הזה? שבת/חג → 'hold') ואז ל-turn. turn מחזיר null = לא הזמנה, הזרימה הרגילה ממשיכה (טיוטה למנהל).
// כבוי כברירת מחדל (sec_cfg/wo.on). who 'test' = רק מספרי הניסיון. mode 'sug' = כל הודעה מחכה לאישור עובד; 'auto' = נשלחת לבד ("עצור הכל" עוצר).
//
// אוספים (שרת בלבד, אין גישה ישירה מהאפליקציה):
//   sec_cfg/wo   הגדרות (lib/wa-ord.js cfgOf)
//   sec_wo/{wa}  כרטיס לקוח: { wa, name, custId?, cands?, cart|null, need, man, last?:{ord,no,at,total,cart}, n (הזמנות), addr?, memo?, br?, lastIn, upd, q[] (הודעות שממתינות), lk (נעילה), out:{d,n} }
//     cart: { id, ver, items:[{txt,qty,unit,pid?,n?,ct?}], dlv, br, zone, addr, name, note, ask, miss, sentVer, okVer?, q:{total,gross,net,vat,vm,items}, t }
// בטיחות: הזמנה נפתחת רק ב-create, אחרי canOk (אותה גרסה שנשלחה) וחישוב חוזר; createCore מקבל expect – מחיר שהשתנה לא פותח הזמנה.
//   סל אחד = הזמנה אחת (sec_ord/{cart.id} + ordCreateFromSec). הודעות של אותו לקוח מעובדות בזו אחר זו (lk).
const crypto = require('node:crypto');
const logger = require('firebase-functions/logger');
const { HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { FieldValue } = require('firebase-admin/firestore');
const { onCall } = require('./lib/region');
const { inputObject, hasPerm } = require('./lib/roles');
const T = require('./lib/tenant');
const W = require('./lib/sec-wa');
const WT = require('./lib/wa-tok');
const WO = require('./lib/wa-ord');
const SO = require('./lib/sec-ord');
const PM = require('./lib/prod-match');
const TKT = require('./lib/tk-time');
const AI = require('./lib/sec-ai');
const ORD = () => require('./orders')._core;
const GO = () => require('./secretary-google')._core;
const WA = () => require('./secretary-wa')._core;
const WA_ACCESS_TOKEN = defineSecret('WA_ACCESS_TOKEN');
const sv = (s) => { try { return s.value() || ''; } catch (e) { return ''; } };
const err = (code, reason, msg) => new HttpsError(code, msg, { reason });
const bad = (r, m) => err('invalid-argument', r, m), pre = (r, m) => err('failed-precondition', r, m);
const LK_MS = 150000, WAIT_MS = 2500, ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wlog = (by, who, act, extra) => Object.assign(require('./secretary')._core.logData(by, who, act, extra), { ch: 'wa' });
const slog = (db, by, who, act, extra) => db.collection('sec_log').doc().set(wlog(by, who, act, extra)).catch(() => {});
const newId = () => 'wo' + crypto.randomBytes(8).toString('hex');
const newCart = (now, name) => ({ id: newId(), ver: 1, items: [], dlv: '', br: '', zone: '', addr: '', name: name || '', note: '', ask: null, miss: 0, sentVer: 0, t: now });
const reasonOf = (e) => String((e && e.details && e.details.reason) || (e && e.code) || 'error').slice(0, 40);

// ---------- ההקשר: לקוח, סניפים, הגדרות ----------
async function ctxOf(db, wa, d, cfg) {
  const biz = (T.scope() || {}).biz;
  const phone = W.localOf(wa);
  const G = GO();
  const [brs0, oc, byId, byPh] = await Promise.all([G.ordBrs(biz), db.doc('ordcfg/main').get(), d.custId ? db.doc('cust/' + d.custId).get() : null, phone ? Promise.all([db.collection('cust').where('phone', '==', phone).limit(6).get(), db.collection('cust').where('phs', 'array-contains', phone).limit(6).get()]) : null]);
  const L = byPh ? [...new Map(byPh.flatMap((s) => G.custLive(s)).map((c) => [c.id, c])).values()] : [];
  let cust = byId && byId.exists && !byId.get('mv') && (byId.get('phone') === phone || (byId.get('phs') || []).includes(phone)) ? byId : null; // הבחירה תקפה רק כל עוד הטלפון שייך ללקוח
  if (L.length > 1 && !d.custPick) cust = null; // הטלפון נעשה משותף – רק בחירה מפורשת של עובד מכריעה
  if (!cust && L.length === 1) cust = L[0];
  const brs = brs0.filter((b) => b.on !== false).map((b) => ({ id: b.id, name: String(b.name || b.id).slice(0, 60) }));
  const src = oc.exists && oc.get('src') && typeof oc.get('src') === 'object' ? oc.get('src') : {};
  return { cfg, phone, brs, noBr: !brs0.length, src, cust, cands: !cust && L.length > 1 ? L.slice(0, 5).map((c) => ({ id: c.id, name: String(c.get('bn') || c.get('name') || '').slice(0, 80) })) : null,
    ws: !!(cust && cust.get('wholesale') === true), blk: !!(cust && cust.get('blk') === true), addr: WO.str((cust && cust.get('addr')) || d.addr || '', 150), name: WO.str(d.name, 40) };
}
const cfgO = (d) => WO.cfgOf(d, (T.scope() || {}).bizId === T.BIZ0);
const brOf = (c, ctx) => (ctx.noBr ? '_' : ctx.brs.some((b) => b.id === c.br) ? c.br : ctx.brs[0] ? ctx.brs[0].id : '');
const stockBr = (br, ctx) => { const s = ctx.src[br]; return !ctx.noBr && s && s !== 'stock' && ctx.brs.some((b) => b.id === s) ? s : br; };

// ---------- שורות מול הקטלוג ----------
async function catIdx(db) { return ORD().ixOf(T.scope(), db); }
const OPTS_MAX = 28;
// לפני שמציגים: מחיר לכל סוג, ובלי סוגים שאזלו או בלי מחיר
async function optsOf(db, L, c, ctx) {
  if (!L.length) return [];
  const br = brOf(c, ctx), sb = stockBr(br, ctx), [P, WS] = await Promise.all([db.getAll(...L.map((o) => db.doc('prod/' + o.id))), ctx.ws ? db.getAll(...L.map((o) => db.doc('prod/' + o.id + '/p/ws'))) : []]);
  return L.map((o, i) => {
    if (!P[i].exists || P[i].get('on') === false) return null;
    const p = Object.assign({}, P[i].data(), { id: o.id }, WS[i] && WS[i].exists ? { wp: WS[i].get('wp') } : {}), pr = SO.priceOf(p, ctx.ws ? { wholesale: true } : null, br);
    return pr > 0 && !SO.isOut(p, sb) ? Object.assign({}, o, { pr: pr / 100 }) : null; // priceOf באגורות
  }).filter(Boolean);
}
// רבים ← יחיד, רק כשהחיפוש הרגיל לא מצא כלום
const singular = (t) => { const f = (g) => String(t).split(/\s+/).map(g).join(' '), P = [(w) => w.replace(/(..)ות$/, '$1ה'), (w) => w.replace(/(..)ות$/, '$1ת'), (w) => w.replace(/(..)(ות|ים)$/, '$1')]; return [...new Set(P.map(f))].filter((x) => x !== t); };
async function find(db, txt, bought) {
  const O = ORD(), ix = await catIdx(db), at = (q) => PM.search(ix, q, { limit: 40, bought, min: 0.45 });
  let R = at(txt);
  if (!R.length) for (const q of singular(txt)) { R = at(q); if (R.length) { txt = q; break; } } // "מפות" ← "מפה"
  if (!R.length) return { st: 'none' };
  const by = R.slice().sort((a, b) => b.s - a.s), top = by[0], nx = by[1];
  const ok = (r) => ({ st: 'ok', id: r.id, n: r.p.name });
  if (top.k === 'bc' || top.k === 'sku') return ok(top);
  const key = PM.key(txt), ex = R.filter((r) => PM.key(r.p.name) === key);
  if (ex.length === 1) return ok(ex[0]);
  if (top.s >= O.OP_SURE && (!nx || top.s - nx.s >= O.OP_GAP)) return ok(top);
  const near = by.filter((r) => top.s - r.s < O.OP_GAP), was = near.filter((r) => r.b);
  if (top.s >= O.OP_SURE && was.length === 1 && near.length <= 3) return Object.assign(ok(was[0]), near.length > 1 ? { au: true } : {}); // קנה בעבר בדיוק אחד מ-2–3 דומים. "כוסות" עם הרבה סוגים – תמיד שואלים
  return { st: 'pick', opts: was.concat(R.filter((r) => !was.includes(r))).slice(0, OPTS_MAX).map((r) => Object.assign({ id: r.id, name: String(r.p.name).slice(0, 100) }, r.b ? { b: true } : {})) };
}
const CT_RE = /קרט|ארגז/;
// מזהה מוצרים, ממיר קרטונים, מאחד שורות זהות ובודק מחיר/מלאי/קרטון. מחזיר calc לכל שורה (WO.nextAsk)
async function calcOf(db, c, ctx, bought) {
  const found = [];
  for (const l of c.items) { if (!l.pid) { const r = await find(db, l.txt, bought); if (r.st === 'ok') { l.pid = r.id; l.n = String(r.n).slice(0, 100); if (r.au) l.au = true; } else l._f = r; } }
  c.items = WO.joinSame(c.items);
  const ids = [...new Set(c.items.map((l) => l.pid).filter(Boolean))];
  const br = brOf(c, ctx), sb = stockBr(br, ctx);
  const [P, WS] = ids.length ? await Promise.all([db.getAll(...ids.map((i) => db.doc('prod/' + i))), ctx.ws ? db.getAll(...ids.map((i) => db.doc('prod/' + i + '/p/ws'))) : []]) : [[], []];
  const pd = new Map(P.map((d, i) => [ids[i], d.exists && d.get('on') !== false ? Object.assign({}, d.data(), { id: d.id }, WS[i] && WS[i].exists ? { wp: WS[i].get('wp') } : {}) : null]));
  for (const l of c.items) {
    const f = l._f; delete l._f;
    if (f) { found.push(f); continue; }
    const p = pd.get(l.pid);
    if (!p) { found.push({ st: 'none' }); delete l.pid; delete l.n; continue; }
    l.n = String(p.name || l.n || '').slice(0, 100);
    const ct = SO.ctOf(p);
    if (ctx.ws && ct && typeof p.wp === 'number') l.ct = ct; else delete l.ct;
    if (l.qty != null && CT_RE.test(l.unit || '')) { if (ct) { l.qty = Math.round(l.qty * ct * 1000) / 1000; l.unit = ''; } else { l.qty = null; l.unit = ''; } } // "3 קרטונים" → יחידות. אין כמות בקרטון – שואלים כמה יחידות
    if (!(SO.priceOf(p, ctx.ws ? { wholesale: true } : null, br) > 0)) { found.push({ st: 'price' }); continue; }
    if (SO.isOut(p, sb)) { found.push({ st: 'out', opts: await alike(db, p, sb, bought) }); continue; }
    if (ctx.ws && ct && typeof p.wp === 'number' && l.qty != null && !Number.isInteger(l.qty / ct)) { found.push({ st: 'ct', ct }); continue; }
    found.push({ st: 'ok' });
  }
  return found;
}
async function alike(db, p, sb, bought) {
  const R = PM.search(await catIdx(db), p.name, { limit: 12, bought, min: 0.35 }).filter((r) => r.id !== p.id);
  if (!R.length) return [];
  const D = await db.getAll(...R.map((r) => db.doc('prod/' + r.id)));
  return D.filter((d) => d.exists && d.get('on') !== false && !SO.isOut({ q: d.get('q'), r: d.get('r') }, sb)).slice(0, 5).map((d) => ({ id: d.id, name: String(d.get('name') || '').slice(0, 100) }));
}
// הסל כטיוטת הזמנה (sec_ord) – הבסיס המשותף לחישוב ולפתיחה
const zoneOf = (c, ctx) => (c.dlv === 'ship' ? ctx.cfg.zones.find((x) => x.name === c.zone) : null);
const shipLine = (c, fee) => (fee > 0 ? [{ n: 'דמי משלוח – ' + c.zone, qty: 1, price: fee }] : []);
function draftOf(c, ctx, wa, now) {
  return Object.assign({ in: c.id, ch: 'wa', thr: '', to: wa, wo: true, br: brOf(c, ctx), ver: c.ver, st: 'mgr', t: now, blk: [], nBlock: 0, total: c.q ? Math.round(c.q.total * 100) : 0,
    lines: c.items.map((l) => ({ txt: String(l.txt || l.n).slice(0, 200), qty: l.qty, unit: '', st: 'ok', block: false, id: l.pid, name: l.n })) },
  ctx.cust ? { custId: ctx.cust.id } : { custNew: { bn: c.name || ctx.name || 'לקוח', phone: ctx.phone } });
}
async function quote(db, c, ctx, wa, now) {
  const z = zoneOf(c, ctx), calc = (fee) => GO().ordQuote(db, draftOf(c, ctx, wa, now), { extra: shipLine(c, fee), addr: c.dlv === 'ship' ? c.addr : '' });
  let r = await calc(0); // קודם המוצרים לבד: לפי הסכום שלהם (אחרי מבצעים) נקבע אם המשלוח חינם
  const goods = r.vm === 'ex' ? r.net : r.gross, goodsG = r.gross, ship = z ? WO.feeOf(z, r.vm === 'ex', goods) : 0;
  if (ship > 0) r = await calc(ship);
  return { ship, goods, goodsG, total: r.total, gross: r.gross, net: r.net, vat: r.vat, vm: r.vm || '', items: r.items.map((i) => ({ pid: i.pid, n: String(i.n).slice(0, 100), qty: i.qty, price: i.price })) };
}
const sigOf = (q) => JSON.stringify([q.gross, q.items.map((i) => [i.pid, i.qty, i.price])]);

// ---------- השיחה ----------
// S: { db, wa, d, c (הסל), ctx, now, reply, pre[], pass, noRender }
const setNeed = (S, why, man) => { S.d.need = why; S.d.needAt = S.now; if (man) S.d.man = true; };
const bump = (c) => { c.ver++; delete c.okVer; };
const toAgent = (S, why, text) => { setNeed(S, why, true); S.reply = { text: text || 'מעביר לנציג. נחזור אליכם בהקדם.' }; };
async function compute(S) { // מחזיר את השאלה הבאה, ומעדכן מחיר כשהכול ברור
  const { db, c, ctx } = S;
  if (ctx.cands) return { k: 'human', why: 'many' };
  if (ctx.blk) return { k: 'human', why: 'blk' };
  if (!ctx.phone) return { k: 'human', why: 'many' };
  if (!ctx.noBr && !ctx.brs.length) return { k: 'human', why: 'br' };
  const before = JSON.stringify(c.items.map((l) => [l.pid, l.qty]));
  const calc = await calcOf(db, c, ctx, S.bought);
  if (c.sentVer === c.ver && before !== JSON.stringify(c.items.map((l) => [l.pid, l.qty]))) bump(c);
  const a = WO.nextAsk(c, calc, ctx);
  a.left = calc.filter((k, i) => k.st !== 'ok' || c.items[i].qty == null).length;
  if (a.k === 'pick' || a.k === 'out') { a.opts = await optsOf(db, a.opts, c, ctx); if (!a.opts.length) a.k = 'out'; }
  if (a.k !== 'sum') return a;
  let q;
  try { q = await quote(db, c, ctx, S.wa, S.now); } catch (e) { const r = reasonOf(e); logger.warn('wa-ord: quote failed', { reason: r }); return { k: 'human', why: r === 'cust-blocked' ? 'blk' : 'ord' }; }
  if (c.q && c.sentVer === c.ver && sigOf(c.q) !== sigOf(q)) { bump(c); a.pre = 'המחיר או המלאי השתנו בינתיים. הסיכום המעודכן:'; }
  c.q = q;
  const z = zoneOf(c, ctx);
  if (z && z.min > 0 && q.goodsG < z.min) return { k: 'min', min: z.min, have: q.goodsG };
  return a;
}
async function show(S) {
  const a = await compute(S), c = S.c;
  if (a.k === 'human') return toAgent(S, a.why);
  if (S.pre.length) a.pre = S.pre.concat(a.pre ? [a.pre] : []).join('\n');
  c.ask = { k: a.k }; for (const k of ['i', 'opts', 'ct', 'sug']) if (a[k] !== undefined) c.ask[k] = a[k];
  if (c.name && !S.ctx.cust) S.d.nm = c.name;
  S.reply = WO.render(c, a, S.ctx, c.q);
  if (a.left > 1 && ['pick', 'none', 'qty', 'out', 'ct'].includes(a.k)) S.reply.text += '\n(נשארו ' + a.left + ' פריטים לבירור, אחד אחד)';
  if (a.pre && a.k !== 'sum') S.reply.text = a.pre + '\n\n' + S.reply.text;
  if (S.hello) { S.reply.text = S.hello + '\n\n' + S.reply.text; S.d.hi = S.now; }
}
const helloOf = (cfg) => cfg.hello || 'שלום, כאן העוזרת האוטומטית להזמנות. אפשר לכתוב "נציג" בכל שלב.';
function openCart(S) {
  if (S.c) return;
  S.c = newCart(S.now, S.ctx.cust ? '' : S.d.nm || '');
  if (!(S.d.hi > S.now - 30 * 864e5)) S.hello = helloOf(S.ctx.cfg);
}

async function onBtn(S, b) {
  const { c, d } = S;
  if (b.act === 'agent') return toAgent(S, 'agent');
  if (!c || c.id !== b.id) {
    if (d.last && d.last.cart === b.id) { S.reply = { text: 'ההזמנה כבר נרשמה. מספר הזמנה: ' + d.last.no + '.' }; return; }
    S.reply = { text: 'ההזמנה הזו כבר לא פתוחה. אפשר לכתוב מה להזמין ונתחיל חדשה.' }; return;
  }
  const a = c.ask || {}, stale = b.ver !== c.ver, l = c.items[b.a];
  const old = () => { S.pre.push('ההזמנה השתנתה בינתיים. זה המצב המעודכן:'); return show(S); };
  if (b.act === 'ok') return !stale && WO.canOk(c, b.ver) ? approve(S) : old();
  if (b.act === 'cancelY') { S.c = null; S.reply = { text: 'ההזמנה בוטלה. אפשר להתחיל הזמנה חדשה בכל רגע.' }; return; }
  if (b.act === 'back') return show(S);
  if (b.act === 'add') { c.ask = { k: 'add' }; S.reply = { text: 'מה להוסיף? אפשר לכתוב כמה מוצרים יחד, עם הכמויות.' }; return; }
  if (b.act === 'dlv') { c.dlv = ''; c.br = ''; c.zone = ''; bump(c); return show(S); }
  if (b.act === 'dpick' || b.act === 'dship') { c.dlv = b.act === 'dpick' ? 'pick' : 'ship'; if (c.dlv === 'pick') c.zone = ''; bump(c); return show(S); }
  if (b.act === 'edit') { if (!c.items.length) return show(S); S.reply = WO.editMenu(c, b.a); return; }
  if ((b.act === 'name' || b.act === 'addr') && a.k === b.act && a.sug) { c[b.act] = a.sug; bump(c); return show(S); }
  if (stale) return old(); // מכאן – פעולות לפי מספר שורה / אפשרות: רק על הגרסה שהלקוח ראה
  if (b.act === 'pick' && ['pick', 'out'].includes(a.k) && a.i === b.a && l && a.opts && a.opts[b.b]) { const o = a.opts[b.b]; c.items[b.a] = { txt: l.txt, qty: l.qty, unit: l.unit || '', pid: o.id, n: o.name }; bump(c); return show(S); }
  if (b.act === 'more' && a.k === 'pick' && a.i === b.a && l) { S.reply = WO.render(c, Object.assign({}, a, { p: b.b }), S.ctx); return; }
  if (b.act === 'padd' && a.k === 'padd' && a.opts[b.a]) { const o = a.opts[b.a]; c.items.push({ txt: o.name, qty: null, unit: '', pid: o.id, n: o.name }); bump(c); return show(S); }
  if (b.act === 'ctq' && a.k === 'ct' && a.i === b.a && l && a.opts[b.b]) { l.qty = a.opts[b.b]; bump(c); return show(S); }
  if (b.act === 'br' && a.k === 'br' && a.opts[b.a]) { c.br = a.opts[b.a].id; bump(c); return show(S); }
  if (b.act === 'zone' && S.ctx.cfg.zones[b.a]) { c.zone = S.ctx.cfg.zones[b.a].name; bump(c); return show(S); }
  if (!l) return show(S);
  if (b.act === 'line') { S.reply = WO.lineMenu(c, b.a); return; }
  if (b.act === 'del') { c.items.splice(b.a, 1); bump(c); return show(S); }
  if (b.act === 'lp' || b.act === 'lm') { const q = (l.qty || 0) + (b.act === 'lp' ? 1 : -1) * (l.ct || 1); if (q > 0) l.qty = Math.min(q, 100000); else c.items.splice(b.a, 1); bump(c); return show(S); }
  if (b.act === 'lq') { c.ask = { k: 'lq', i: b.a }; S.reply = { text: 'כמה ' + WO.cut(WO.nm(l), 80) + ' לרשום? אפשר לכתוב מספר.' }; return; }
  if (b.act === 'ls') { // החלפה: קודם הסוגים הדומים (לפי מה שהלקוח כתב ולפי שם המוצר), ותמיד אפשר גם לכתוב
    const seen = new Set([l.pid]), L = [];
    for (const q of [l.txt, l.n]) if (q) for (const h of PM.search(await catIdx(S.db), q, { limit: 20, bought: S.bought, min: 0.35 })) if (!seen.has(h.id)) { seen.add(h.id); L.push(Object.assign({ id: h.id, name: String(h.p.name).slice(0, 100) }, h.b ? { b: true } : {})); }
    const opts = await optsOf(S.db, L.slice(0, OPTS_MAX), c, S.ctx);
    if (!opts.length) { c.ask = { k: 'ls', i: b.a }; S.reply = { text: 'מה לרשום במקום "' + WO.cut(WO.nm(l), 80) + '"?' }; return; }
    c.ask = { k: 'pick', i: b.a, opts, sw: true }; S.reply = WO.render(c, c.ask, S.ctx); return;
  }
  return show(S);
}

const missed = (S) => { S.c.miss++; if (S.c.miss >= WO.MISS_MAX) return toAgent(S, 'miss', 'אני מעדיפה שנציג ימשיך מכאן, כדי לא לטעות. נחזור אליכם בהקדם.'); S.pre.push('לא הבנתי בוודאות.'); return show(S); };
async function onText(S, text, o, img, at) {
  const c = S.c, t = String(text || '').trim();
  if (WO.AGENT_RE.test(t)) return toAgent(S, 'agent');
  if (WO.OK_RE.test(t) && c) return WO.canOk(c, c.ver) && at > (c.sentAt || 0) ? approve(S) : show(S); // אישור מוקלד – רק אם נכתב אחרי שהסיכום הזה יצא
  const n = WO.numOf(t), a = (c && c.ask) || {};
  if (n != null && ['qty', 'lq', 'ct'].includes(a.k) && c.items[a.i]) { c.items[a.i].qty = n; c.items[a.i].unit = CT_RE.test(t) ? 'קרטון' : ''; c.miss = 0; bump(c); return show(S); }
  const r = await ask(S, t, o, img);
  if (r === 'saving') { if (c) { setNeed(S, 'saving'); } S.pass = true; return; }
  if (r.intent === 'agent') return toAgent(S, 'agent');
  if (r.intent === 'status') return status(S);
  if (r.intent === 'price' && r.ops.length) return price(S, r);
  if (!r.ops.length && !r.addr && !r.dlv && t.length <= 80 && /משלוח/.test(t) && /כמה|מחיר|עול[הי]|עלות|חינם|לאן|איפה|לאיז|אזור|דמי|\?/.test(t)) { // תנאי המשלוח – מההגדרות, לא מהמודל
    if (c && c.items.length) { S.pre.push(WO.shipInfo(S.ctx)); return show(S); }
    S.reply = { text: WO.shipInfo(S.ctx) }; return;
  }
  if (!c) {
    if (r.intent === 'last') return again(S);
    if (r.intent === 'cancel' && S.d.last && S.d.last.at > S.now - 14 * 864e5) return toAgent(S, 'cancel', 'העברתי את בקשת הביטול לנציג. נחזור אליכם בהקדם.');
    if (r.intent !== 'order') { S.pass = true; return; }
    const ops = r.ops.filter((x) => x.op === 'add');
    if (!ops.length && r.ops.length && S.d.last && S.d.last.at > S.now - 14 * 864e5) return toAgent(S, 'after', 'ההזמנה הקודמת כבר אושרה, לכן העברתי את הבקשה לנציג. נחזור אליכם בהקדם.');
    openCart(S);
    r.ops = ops;
  } else if (r.intent === 'last' && !c.items.length) return again(S);
  if (r.intent === 'cancel') { S.reply = Object.assign({ text: 'לבטל את כל ההזמנה?' }, WO.btns([[WO.bid(S.c, 'cancelY'), 'כן, לבטל'], [WO.bid(S.c, 'back'), 'לא, להמשיך']])); return; }
  if (r.intent === 'question') { setNeed(S, 'q'); S.pass = true; S.reply = { text: 'העברתי את השאלה לנציג. ההזמנה שמורה, ואפשר להמשיך אותה בכל רגע.' }; return; }
  return applyTurn(S, r, t, a);
}
const wds = (s) => PM.key(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const narrow = (opts, t) => { const w = String(t || '').length <= 40 ? wds(t) : []; return w.length ? opts.filter((o) => { const n = wds(o.name); return w.every((x) => n.some((y) => y === x || (x.length >= 3 && y.startsWith(x)))); }) : []; };
function applyTurn(S, r, t, a) {
  const c = S.c;
  let ch = false;
  if (a.k === 'ls' && c.items[a.i] && r.ops.length === 1 && r.ops[0].op === 'add') r.ops = [{ op: 'swap', line: a.i, txt: r.ops[0].txt, qty: r.ops[0].qty, unit: r.ops[0].unit }];
  if (a.k === 'none' && c.items[a.i] && r.ops.length === 1 && r.ops[0].op === 'add') r.ops = [{ op: 'swap', line: a.i, txt: r.ops[0].txt, qty: r.ops[0].qty, unit: r.ops[0].unit }]; // תשובה ל"לא מצאתי" = אותו מוצר בשם אחר
  if (a.k === 'pick' && a.opts && c.items[a.i] && r.ops.length <= 1) { const k = PM.key(t), H = a.opts.filter((x) => PM.key(x.name) === k || (r.ops[0] && r.ops[0].txt && PM.key(x.name) === PM.key(r.ops[0].txt))); if (H.length === 1) { const l = c.items[a.i]; c.items[a.i] = { txt: l.txt, qty: r.ops[0] && r.ops[0].qty != null ? r.ops[0].qty : l.qty, unit: l.unit || '', pid: H[0].id, n: H[0].name }; r.ops = []; ch = true; } else if (narrow(a.opts, t).length) { // "קרטון" / "8 אונקיות" – מצמצמים בתוך הסוגים שהוצגו
      const N = narrow(a.opts, t), l = c.items[a.i];
      if (N.length === 1) { c.items[a.i] = { txt: l.txt, qty: l.qty, unit: l.unit || '', pid: N[0].id, n: N[0].name }; r.ops = []; ch = true; } else if (N.length < a.opts.length) { bump(c); c.ask = { k: 'pick', i: a.i, opts: N }; c.miss = 0; S.reply = WO.render(c, c.ask, S.ctx); return; }
    } else if (r.ops.length && r.ops[0].op === 'add') r.ops = [{ op: 'swap', line: a.i, txt: r.ops[0].txt, qty: r.ops[0].qty, unit: r.ops[0].unit }]; }
  const x = WO.applyOps(c.items, r.ops);
  if (x.ch) { c.items = x.items; ch = true; }
  if (r.dlv && r.dlv !== c.dlv && (r.dlv === 'pick' ? S.ctx.cfg.pick : S.ctx.cfg.ship)) { c.dlv = r.dlv; if (r.dlv === 'pick') c.zone = ''; ch = true; }
  if (r.dlv === 'ship' && !S.ctx.cfg.ship) S.pre.push('כרגע אפשר להזמין באיסוף עצמי בלבד.');
  const plain = t.length <= 150 && !/\n/.test(t) && !r.ops.length && !ch;
  const addr = r.addr || (['addr', 'far'].includes(a.k) && plain && r.intent !== 'approve' && /\d/.test(t) && /[א-ת]{2}/.test(t) ? WO.str(t, 150) : '');
  if (addr && addr !== c.addr) { c.addr = addr; ch = true; }
  const name = r.name || (a.k === 'name' && plain && t.length <= 40 && /^[א-תa-z'"׳״ .-]{2,40}$/i.test(t) && r.intent !== 'approve' ? WO.str(t, 40) : '');
  if (name && !S.ctx.cust && name !== c.name) { c.name = name; ch = true; }
  if (r.note && r.note !== c.note) { c.note = r.note; ch = true; }
  if (x.big) return toAgent(S, 'big');
  if (ch) { c.miss = 0; bump(c); S.d.need = S.d.need === 'limit' || S.d.need === 'q' ? '' : S.d.need; return show(S); }
  if (c.okVer === c.ver) { S.pass = true; return; } // אחרי האישור (מחכה לעובד): "תודה" וכדומה
  if (r.intent === 'order' && !c.items.length || r.intent === 'approve') return show(S);
  return missed(S);
}
async function ask(S, text, o, img) {
  const body = { system: WO.SYS, tools: WO.DECL, tier: 'fast', timeoutMs: 30000, turns: [{ role: 'u', text: WO.userTurn(S.c, text || (img ? '(צילום של רשימת קניות – לקרוא את השורות והכמויות)' : '')) }] };
  if (img) body.rawBody = { systemInstruction: { parts: [{ text: WO.SYS }] }, contents: [{ role: 'user', parts: [{ inlineData: { mimeType: img.mime, data: img.b64 } }, { text: body.turns[0].text }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 2048 }, tools: [{ functionDeclarations: WO.DECL }] };
  const r = await WA().withCost(S.db, o, () => (o.ai || AI.chat)(body));
  if (r.saving) return 'saving';
  const k = (r.calls || []).find((x) => x && x.name === 'orderTurn');
  return WO.cleanTurn(k ? k.args : null);
}

// ---------- אישור ופתיחת ההזמנה ----------
// ההזמנה כבר קיימת במערכת (נפילה אחרי הפתיחה ולפני שמירת הכרטיס)? עונים לפיה, בלי לחשב מלאי שההזמנה עצמה שריינה
async function existing(S) {
  const s = await S.db.doc('sec_ord/' + S.c.id).get(), oid = s.exists ? s.get('ordId') || 'o' + GO().secReq(S.c.id, s.get('ver')) : ''; // גם כשההזמנה נוצרה והסימון ordId לא הספיק להיכתב
  const od = oid ? await S.db.doc('ord/' + oid).get() : null;
  return od && od.exists ? { id: od.id, no: od.get('no'), total: od.get('total'), gross: od.get('gross'), dup: true, ver: s.get('ver') } : null;
}
async function approve(S) {
  const { c, ctx } = S, ver = c.ver, ex = await existing(S);
  if (ex) return create(S, '', ex);
  const a = await compute(S);
  if (a.pre) S.pre.push(a.pre);
  if (a.k !== 'sum' || c.ver !== ver) return show(S); // משהו השתנה מאז הסיכום – סיכום חדש, בלי הזמנה
  const lim = ctx.ws ? ctx.cfg.limW : ctx.cfg.limP;
  c.okVer = c.ver; c.okAt = S.now;
  if (c.q.gross > lim) { setNeed(S, 'limit'); S.reply = { text: 'תודה! ההזמנה התקבלה ומחכה לאישור סופי של נציג. נעדכן אתכם בהקדם.' }; return; }
  return create(S, '');
}
async function create(S, by, ex) {
  const { db, c, ctx, d, now } = S;
  if (!ex && (c.okVer !== c.ver || c.sentVer !== c.ver || !c.q)) throw pre('not-ok', 'הלקוח עוד לא אישר את הסיכום הנוכחי');
  if (!ex && !ctx.cust) { // כרטיס לקוח קבוע נפתח עם ההזמנה הראשונה. כשל – ההזמנה נפתחת עם שם וטלפון בלבד
    try {
      const sc = T.scope();
      const r = await require('./customers')._core.saveCore({ uid: 'sec', role: 'employee', name: 'המזכירה', bizId: sc.bizId, biz: sc.biz }, { cust: Object.assign({ name: c.name || ctx.name || 'לקוח מווטסאפ', phone: ctx.phone }, c.dlv === 'ship' && c.addr ? { addr: c.addr } : {}), fill: true }, { src: 'wa' });
      const s = r && r.id ? await db.doc('cust/' + r.id).get() : null;
      if (s && s.exists && !s.get('mv') && s.get('wholesale') !== true) { ctx.cust = s; d.custId = s.id; }
    } catch (e) { logger.warn('wa-ord: customer card failed', { reason: reasonOf(e) }); }
  }
  const o = draftOf(c, ctx, S.wa, now), ref = db.doc('sec_ord/' + c.id);
  let r = ex || null, ver0 = ex ? ex.ver : o.ver;
  if (!r) try {
    await db.runTransaction(async (tx) => { const s = await tx.get(ref); if (s.exists && s.get('ordId')) ver0 = s.get('ver'); if (!s.exists) tx.set(ref, o); else if (!s.get('ordId') && s.get('ver') !== o.ver) tx.update(ref, { ver: o.ver, lines: o.lines, total: o.total, br: o.br, upd: now }); });
    const note = ['מווצאפ', c.dlv === 'pick' ? 'איסוף עצמי' : 'משלוח – ' + c.zone, c.note].filter(Boolean).join(' · ').slice(0, 300);
    r = await GO().ordCreateFromSec(db, o, { note, extra: shipLine(c, c.q.ship), addr: c.dlv === 'ship' ? c.addr : '', web: { ship: c.dlv }, expect: c.q.total });
  } catch (e) {
    const why = reasonOf(e);
    logger.warn('wa-ord: create failed', { reason: why });
    delete c.okVer;
    if (why === 'price-changed') { bump(c); S.pre.push('המחיר השתנה בינתיים. הסיכום המעודכן:'); return show(S); }
    if (why === 'already-ordered') r = await existing(S);
    if (!r) { if (by) throw e; setNeed(S, 'ord'); S.reply = { text: 'קיבלנו את האישור. נציג ישלים את הרישום ויעדכן אתכם.' }; return; }
  }
  if (r.dup && !ex) { const e2 = await existing(S); if (e2) { r = e2; ver0 = e2.ver; } } // הסכום האמיתי של ההזמנה (כולל מע"מ)
  const g = r.dup ? amtOf(r) : c.q.gross;
  if (r.dup && (ver0 !== c.ver || !c.q || g !== c.q.gross)) { // ההזמנה כבר נפתחה (נפילה לפני השמירה) והסל השתנה מאז – לא מאשרים סכום אחר
    d.last = { ord: r.id, no: r.no, at: now, total: g, cart: c.id }; S.c = null;
    return toAgent(S, 'after', 'הזמנה מספר ' + r.no + ' כבר נרשמה בסך ' + WO.money(g) + '. את השינוי האחרון העברתי לנציג, ונחזור אליכם בהקדם.');
  }
  d.last = { ord: r.id, no: r.no, at: now, total: g, cart: c.id };
  d.n = (d.n || 0) + (r.dup ? 0 : 1); d.need = ''; d.man = false; d.br = o.br;
  if (c.addr) d.addr = c.addr;
  S.c = null; S.created = r;
  let pay = '';
  if (ctx.cfg.payLink && !ctx.ws) { const p = await db.doc('private/pay').get(); if (p.exists && p.get('mode') === 'link' && /^https:\/\//.test(String(p.get('link') || ''))) pay = String(p.get('link')); }
  S.reply = { text: '✅ ההזמנה התקבלה!\nמספר הזמנה: ' + r.no + '\nסה"כ: ' + WO.money(g) + '\n' + (c.dlv === 'pick' ? 'נעדכן כשתהיה מוכנה לאיסוף.' : 'נעדכן כשתצא למשלוח.') + (pay ? '\n\nלתשלום: ' + pay : ''), kind: 'ok' };
  if (!r.dup) await require('./ord-web')._core.notifyStaff(db, (T.scope() || {}).bizId, { id: r.id, no: r.no, gross: g, total: r.total }, o.custNew ? o.custNew.bn : d.name || W.waShow(S.wa), 'הזמנה חדשה מווטסאפ').catch(() => 0);
  await slog(db, by || '', by ? 'mgr' : 'sec', 'waOrdNew', { tgt: S.wa, note: r.id + (r.dup ? ':dup' : '') });
}

// ---------- מצב הזמנה, "כמו פעם קודמת", מחיר ----------
const ST = { new: 'התקבלה', work: 'בהכנה', wait_pay: 'ממתינה לתשלום', paid: 'שולמה', out: 'יצאה למשלוח', done: 'הושלמה', cancel: 'בוטלה' };
// האחרונים לפי זמן. עד שהאינדקס החדש נבנה בענן – הקריאה הישנה (בלי מיון)
const latest = (q, f, n) => q.orderBy(f, 'desc').limit(n).get().catch((e) => { if (e && (e.code === 9 || e.code === 'failed-precondition')) return q.limit(500).get(); throw e; });
async function myOrders(db, ctx, n) { // רק הזמנות של הטלפון ששלח
  if (!ctx.phone) return [];
  const s = await latest(db.collection('ord').where('cust.phone', '==', ctx.phone), 'at', Math.max(n, 30));
  return s.docs.map((x) => Object.assign({ id: x.id }, x.data())).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, n);
}
const amtOf = (o) => (typeof o.gross === 'number' ? o.gross : o.total || 0);
const dm = (t) => new Date(t).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' });
async function status(S) {
  const L = (await myOrders(S.db, S.ctx, 30)).filter((o) => o.at > S.now - 60 * 864e5).slice(0, 3);
  if (!L.length) { S.reply = { text: 'לא מצאתי הזמנה מהחודשיים האחרונים למספר הזה. אפשר לכתוב "נציג" ונבדוק.' }; return; }
  S.reply = { text: L.map((o) => 'הזמנה ' + o.no + ' (' + dm(o.at) + '): *' + (ST[o.status] || 'בטיפול') + '* · ' + WO.money(amtOf(o))).join('\n') + (S.c && S.c.items.length ? '\n\nיש גם הזמנה פתוחה שעוד לא אושרה.' : '') };
}
async function again(S) {
  const o = (await myOrders(S.db, S.ctx, 20)).find((x) => x.status !== 'cancel' && (x.items || []).some((i) => i.pid));
  openCart(S);
  if (!o) { S.c.ask = { k: 'empty' }; S.reply = { text: (S.hello ? S.hello + '\n\n' : '') + 'לא מצאתי הזמנה קודמת למספר הזה. מה להזמין?' }; S.d.hi = S.now; return; }
  S.c.items = o.items.filter((i) => i.pid && i.qty > 0).slice(0, WO.LINES_MAX).map((i) => ({ txt: String(i.n || '').slice(0, 100), n: String(i.n || '').slice(0, 100), qty: i.qty, unit: '', pid: i.pid }));
  bump(S.c); S.pre.push('לפי הזמנה ' + o.no + ' מ-' + dm(o.at) + ', במחירים של היום:');
  return show(S);
}
async function price(S, r) {
  const { db, ctx } = S, got = new Map(), miss = [];
  for (const x of r.ops.slice(0, 4)) { const f = await find(db, x.txt, S.bought); if (f.st === 'ok') got.set(f.id, f.n); else if (f.st === 'pick') f.opts.slice(0, 5).forEach((p) => got.set(p.id, p.name)); else miss.push(x.txt); }
  const ids = [...got.keys()].slice(0, 7);
  if (!ids.length) { if (!S.c) { S.pass = true; return; } S.pre.push('לא מצאתי את "' + WO.cut(miss[0] || '', 60) + '".'); return show(S); }
  openCart(S);
  const L = [], opts = [], br = brOf(S.c, ctx), sb = stockBr(br, ctx);
  for (const id of ids) {
    const p = await db.doc('prod/' + id).get(), ct = ctx.ws ? SO.ctOf(p.data() || {}) : 0;
    let q = null;
    try { q = await quote(db, Object.assign({}, S.c, { items: [{ txt: got.get(id), n: got.get(id), qty: ct || 1, pid: id }], dlv: 'pick', q: null }), ctx, S.wa, S.now); } catch (e) { /* אזל / בלי מחיר */ }
    const out = SO.isOut({ q: p.get('q'), r: p.get('r') }, sb);
    if (q && q.items[0]) { L.push('• ' + WO.cut(got.get(id), 80) + ' – ' + WO.money(q.items[0].price) + (q.vm === 'ex' ? ' לפני מע"מ' : '') + (ct ? ' ליחידה (קרטון: ' + ct + ')' : '')); opts.push({ id, name: got.get(id) }); } else L.push('• ' + WO.cut(got.get(id), 80) + (out ? ' – אזל כרגע' : ' – המחיר דרך נציג'));
  }
  S.c.ask = opts.length ? { k: 'padd', opts } : S.c.ask;
  S.reply = { text: (S.hello ? S.hello + '\n\n' : '') + L.join('\n') + (opts.length ? '\n\nלהוסיף להזמנה?' : '') };
  S.d.hi = S.d.hi || S.now;
  if (opts.length === 1) Object.assign(S.reply, WO.btns([[WO.bid(S.c, 'padd', 0), '➕ להוסיף להזמנה']]));
  else if (opts.length) Object.assign(S.reply, WO.list('לבחירת מוצר', opts.map((p, j) => [WO.bid(S.c, 'padd', j), p.name])));
}

// ---------- נעילה, תור ושמירה ----------
async function lock(db, wa, me, now0) {
  const ref = db.doc('sec_wo/' + wa);
  for (let i = 0; i < 120; i++) {
    const r = await db.runTransaction(async (tx) => {
      const s = await tx.get(ref), d = s.exists ? s.data() : null;
      if (!d) return null;
      if (d.lk && d.lk.id !== me && Date.now() - d.lk.at < LK_MS) return 'busy';
      tx.update(ref, { lk: { id: me, at: Date.now() } });
      return d;
    });
    if (r !== 'busy') return r;
    await sleep(500);
  }
  throw pre('busy', 'השיחה בעדכון כרגע. נסו שוב בעוד רגע.');
}
const F = ['name', 'nm', 'custId', 'custPick', 'fails', 'owe', 'need', 'needAt', 'man', 'manBy', 'last', 'n', 'addr', 'br', 'hi', 'out', 'memo', 'cands'];
async function save(db, wa, me, S, done, passed) { // כותב רק אם הנעילה עדיין שלנו
  const ref = db.doc('sec_wo/' + wa);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || !s.get('lk') || s.get('lk').id !== me) throw pre('busy', 'השיחה התעדכנה במקביל. נסו שוב.');
    if (S.c) S.c.t = S.now;
    if (s.get('man') === true && !S.man0 && !S.created) { S.d.man = true; S.d.manBy = s.get('manBy') || ''; S.taken = true; } // עובד ענה בזמן העיבוד – הוא ממשיך
    const up = { upd: Date.now(), cart: S.c ? JSON.parse(JSON.stringify(S.c)) : null, st: '' };
    for (const k of F) if (S.d[k] !== undefined) up[k] = S.d[k] === null ? FieldValue.delete() : S.d[k];
    up.st = WO.stateOf(Object.assign({}, S.d, { cart: S.c }));
    if (S.taken && up.owe) up.owe = FieldValue.delete();
    if (S.wipe) { const ids = (s.get('q') || []).map((x) => x.id); up.q = []; for (const k of ['seen', 'seenP']) up[k] = (s.get(k) || []).concat(ids).slice(-40); } // עובד טיפל בשיחה – הודעות ישנות שנכשלו לא חוזרות אחר כך; הודעה שעוד בעיבוד ממשיכה לזרימה הרגילה (טיוטה)
    if (done && done.length) { up.q = (s.get('q') || []).filter((x) => !done.includes(x.id)); up.seen = (s.get('seen') || []).concat(done).slice(-40); up.seenP = (s.get('seenP') || []).concat(passed || []).slice(-40); } // seen – עיבוד חוזר של אותה הודעה לא משנה את הסל פעמיים
    tx.update(ref, up);
  });
}
const unlock = (db, wa, me) => db.runTransaction(async (tx) => { const r = db.doc('sec_wo/' + wa), s = await tx.get(r); if (s.exists && s.get('lk') && s.get('lk').id === me) tx.update(r, { lk: FieldValue.delete() }); }).catch(() => {});
async function sess(db, wa, d, now) {
  const cfg = cfgO((await db.doc('sec_cfg/wo').get()).data());
  const ctx = await ctxOf(db, wa, d, cfg);
  const c = d.cart && now - (d.cart.t || 0) < WO.TTL ? d.cart : null; // סל ישן – מתחילים מחדש
  if (ctx.cust) { if (d.custId !== ctx.cust.id) d.custPick = false; d.custId = ctx.cust.id; }
  d.cands = ctx.cands || null;
  const bought = new Set();
  if (ctx.cust) (await db.collection('ord').where('custId', '==', ctx.cust.id).limit(60).get()).forEach((s) => (s.get('items') || []).forEach((i) => { if (i && i.pid) bought.add(i.pid); }));
  return { db, wa, d, c, ctx, now, bought, reply: null, pre: [], pass: false, man0: d.man === true };
}

// ---------- שליחה ----------
const wiOf = (m) => (m.btn ? { btn: m.btn } : m.list ? { list: m.list } : null);
async function closeOld(db, wa, but) { // הצעה קודמת שלא נשלחה – כבר לא רלוונטית
  const s = await db.collection('sec_draft').where('wa', '==', wa).where('st', 'in', ['pend', 'fail']).limit(50).get();
  const b = db.batch(); let n = 0;
  s.docs.forEach((x) => { if (x.get('wo') && x.id !== but) { b.update(x.ref, { st: 'done', doneBy: 'sec', doneAt: Date.now() }); n++; } });
  if (n) await b.commit();
}
async function emit(S, inId, x, o) {
  const m = S.reply, { db, wa } = S;
  if (!m || !m.text) return { none: true };
  const day = require('./lib/sec-know').dayOf(S.now), out = S.d.out && S.d.out.d === day ? S.d.out.n : 0;
  if (out >= WO.OUT_MAX) { setNeed(S, 'loop', true); return { limit: true }; }
  S.d.out = { d: day, n: out + 1 };
  const meta = S.c ? { wo: S.c.id, wv: m.sum ? S.c.ver : 0 } : { wo: '-', wv: 0 };
  await closeOld(db, wa);
  if (!W.inWindow(x.t || S.now, Date.now())) { setNeed(S, 'window'); return { window: true }; } // למשל הודעה שהמתינה לצאת החג
  if (S.ctx.cfg.mode === 'auto') {
    const r = await WA().sendAuto(db, { pnid: x.pnid, in: inId }, wa, m.text, 'wo', o, wiOf(m));
    if (r.sent && m.sum && S.c) { S.c.sentVer = S.c.ver; S.c.sentAt = Date.now(); }
    if (!r.sent) setNeed(S, 'send'); // גם dup (נפילה באמצע שליחה): לא ידוע אם הלקוח קיבל
    return r;
  }
  await db.doc('sec_draft/wo_' + inId).set(Object.assign({ in: inId, wa, text: m.text.slice(0, WO.BODY), lang: 'he', cls: 'order', flags: [], why: [], src: 'wo', st: 'pend', t: S.now, tf: S.now }, wiOf(m) ? { wi: wiOf(m) } : {}, meta));
  return { draft: true };
}
async function notify(db, wa, name, why, title) {
  try {
    const [st, ad] = await Promise.all([db.collection('staff').where('active', '==', true).limit(300).get(), db.collection('admins').limit(100).get()]);
    const to = st.docs.filter((d) => hasPerm({ role: d.get('role') === 'manager' ? 'manager' : 'employee', staff: d }, 'ord')).map((d) => d.id).concat(ad.docs.map((d) => d.id));
    await require('./daily-rep')._core.pushTo(db, to, { k: 'wo', id: wa, title: title || 'ווצאפ: צריך אותך', body: (name || W.waShow(wa)) + ' · ' + why }, {}, (T.scope() || {}).bizId);
  } catch (e) { logger.warn('wa-ord: push failed', { name: e && e.name }); }
}

// ---------- כניסות מ-secretary-wa.js ----------
// null = לא פעיל לשולח הזה. 'hold' = שבת/חג: ההודעה נשמרת ומעובדת אחרי צאתם. 'on' = להמשיך ל-turn
async function gate(db, x, o, stop) {
  const biz = (T.scope() || {}).biz;
  if (!biz || !biz.features || biz.features.orders !== true || stop) return null;
  const s = await db.doc('sec_cfg/wo').get();
  if (!s.exists || !WO.forWho(cfgO(s.data()), x.from)) return null;
  if (!W.localOf(x.from)) return null;
  return TKT.quietAt(o.now) ? 'hold' : 'on';
}
const FAILS_MAX = 3;
async function pic(id, o) { // null = התמונה לא ירדה / גדולה מדי / לא תמונה. לא זורק – תמונה אחת לא חוסמת את השיחה
  try {
    const f = await (o.media || W.media)(o.token, id, 4 * 1024 * 1024), mime = f.buf[0] === 0xff ? 'image/jpeg' : f.buf[0] === 0x89 ? 'image/png' : f.buf.slice(8, 12).toString('latin1') === 'WEBP' ? 'image/webp' : '';
    return mime ? { mime, b64: f.buf.toString('base64') } : null;
  } catch (e) { logger.warn('wa-ord: media failed', { reason: reasonOf(e) }); return null; }
}
async function turn(db, id, x, o, text0, tr, lang, flags) {
  const wa = x.from, now = o.now, ref = db.doc('sec_wo/' + wa);
  const b = WO.parseBtn(x.btn), img = x.type === 'other' && x.media && x.media.id && /^image\/(jpeg|png|webp)/.test(String(x.media.mime || ''));
  if (x.type === 'other' && !img) return null;
  const mk = WO.maskCard(text0), text = mk.text;
  const cur = await ref.get(), d0 = cur.exists ? cur.data() : {};
  if (img && (!d0.cart || d0.man)) return null; // תמונה בלי הזמנה פתוחה – תור החשבוניות, כמו קודם
  // הודעה שכבר עובדה: שאלה רגילה ממשיכה לזרימה הקיימת; תשובה שלא יצאה (נפילה לפני השליחה) – נשלחת עכשיו
  const again0 = async () => {
    const s0 = (await ref.get()).data() || {};
    if ((s0.seenP || []).includes(id)) return null;
    if (!s0.owe || s0.owe.id !== id) { await fin(); return { wo: 'seen' }; }
    const d = await lock(db, wa, id);
    try {
      if (!d.owe || d.owe.id !== id) { await fin(); return { wo: 'seen' }; }
      const S = await sess(db, wa, d, now); S.reply = d.owe.m; const must = d.owe.must; S.d.owe = null;
      const r = d.man && !must ? {} : await emit(S, id, x, o);
      await save(db, wa, id, S);
      if (S.d.need) await notify(db, wa, S.d.name, WO.WHY[S.d.need] || S.d.need); else if (r.draft) await notify(db, wa, S.d.name, 'הודעה ללקוח מחכה לאישור שלך', 'ווצאפ: לאשר הודעה');
      await fin({ st: r.sent ? 'replied' : 'done', wo: true });
      return { wo: 'resent', sent: !!r.sent };
    } finally { await unlock(db, wa, id); }
  };
  const fin = (extra) => db.doc('sec_in/' + id).update(Object.assign({ st: 'done', cls: 'order', lang, flags: flags.concat(mk.hit ? ['card'] : []) }, tr ? { tr: text } : mk.hit ? { text } : {}, extra || {}));
  await ref.set(Object.assign({ wa, lastIn: now, upd: now }, x.name ? { name: x.name } : {}, cur.exists ? {} : { first: now, st: 'idle' }), { merge: true });
  if (mk.hit) {
    if (x.text) x.text = WO.maskCard(x.text).text; // גם מה שממשיך הלאה (sec-cmt)
    await db.doc('sec_in/' + id).update(tr ? { tr: text } : { text });
    const m = x.wamid ? db.doc('wam/' + W.msgId(x.wamid)) : null, ms = m ? await m.get() : null, cr = db.doc('wac/' + wa), cs = ms && ms.exists ? await cr.get() : null; // העותק במסך השיחות
    if (ms && ms.exists) { await m.update({ x: WO.maskCard(ms.get('x')).text, k: [] }); if (cs.exists && cs.get('lid') === ms.id) await cr.update({ lx: '[מספר כרטיס הוסתר]' }); }
  }
  if (d0.man && !(d0.seen || []).includes(id)) { if (!d0.need) { await ref.update({ need: 'q', needAt: now, st: 'need' }); await notify(db, wa, d0.name || x.name, 'הלקוח כתב בשיחה שאתם ממשיכים'); } return null; } // עובד ממשיך את השיחה – המזכירה שותקת (הטיוטה הרגילה למנהל נשמרת)
  if ((d0.seen || []).includes(id)) return again0();
  await ref.update({ q: FieldValue.arrayUnion(Object.assign({ id, t: x.t || now, text: text.slice(0, 2000) }, b ? { btn: x.btn } : {}, img ? { img: x.media.id } : {}, mk.hit ? { card: true } : {})) });
  if (!b) await sleep(o.waitMs !== undefined ? o.waitMs : WAIT_MS); // הודעות קצרות ברצף נאספות לתשובה אחת
  const d = await lock(db, wa, id);
  try {
    const Q = (d.q || []).slice().sort((p, q) => p.t - q.t);
    if (!Q.some((q) => q.id === id)) { if ((d.seenP || []).includes(id)) return null; await fin(); return { wo: 'merged' }; } // הודעה שאינה הזמנה ונאספה עם אחרת – לזרימה הרגילה
    const was = d.need || '', d1 = JSON.stringify(d);
    let S = await sess(db, wa, d, now);
    const run = [], passed = [];
    for (const q of Q) { const p = run[run.length - 1]; if (!q.btn && !q.img && p && !p.btn && !p.img) { p.text += '\n' + q.text; p.ids.push(q.id); } else run.push(Object.assign({}, q, { ids: [q.id] })); }
    try {
      for (const q of run) {
        if (S.d.man) { passed.push(...q.ids); continue; } // עבר לעובד – ההמשך לזרימה הרגילה (טיוטה)
        S.pass = false;
        const p = q.btn ? WO.parseBtn(q.btn) : null;
        if (p) await onBtn(S, p); else {
          let im = null;
          if (q.img) { im = await pic(q.img, o); if (!im) { setNeed(S, 'file'); S.reply = { text: 'לא הצלחתי לפתוח את התמונה. אפשר לשלוח אותה שוב, או לכתוב את המוצרים והכמויות.' }; continue; } }
          await onText(S, q.text, o, im, q.t);
        }
        if (S.pass) passed.push(...q.ids);
      }
      S.d.fails = 0;
    } catch (e) { // תקלה זמנית (AI / רשת) – ההודעה חוזרת לתור; אחרי 3 כשלים עוברים לעובד ולא חוסמים את הלקוח
      const n = (d.fails || 0) + 1;
      logger.warn('wa-ord: turn failed', { reason: reasonOf(e), n });
      if (n < FAILS_MAX) { await ref.update({ fails: n }); throw e; }
      S = await sess(db, wa, JSON.parse(d1), now); S.d.fails = 0; toAgent(S, 'err'); passed.length = 0;
    }
    if (Q.some((q) => q.card)) { S.reply = S.reply || { text: '' }; S.reply.text = ('לביטחונכם – לא שולחים מספר כרטיס בווצאפ. המספר הוסתר.\n\n' + S.reply.text).trim(); }
    if (was && !S.d.man && S.d.need === was && ['q', 'send', 'saving', 'window', 'file'].includes(was) && S.reply && !passed.length) S.d.need = '';
    const pass = passed.includes(id);
    S.d.owe = S.reply && S.reply.text ? JSON.parse(JSON.stringify({ id, m: S.reply, must: !!S.created || (S.d.man === true && !S.man0) })) : null;
    await save(db, wa, id, S, Q.map((q) => q.id), passed);
    const r = S.taken ? { taken: true } : await emit(S, id, x, o);
    S.d.owe = null;
    await save(db, wa, id, S);
    if (S.d.need && S.d.need !== was) await notify(db, wa, S.d.name, WO.WHY[S.d.need] || S.d.need);
    else if (r.draft) await notify(db, wa, S.d.name, 'הודעה ללקוח מחכה לאישור שלך', 'ווצאפ: לאשר הודעה');
    if (pass) return null; // שאלה רגילה – ממשיכים לזרימה הקיימת (טיוטה למנהל)
    await fin({ st: r.sent ? 'replied' : 'done', wo: true });
    await db.doc('sec_snd/' + wa).set({ lastCls: 'order' }, { merge: true });
    return { wo: S.created ? 'ordered' : (S.c && S.c.ask && S.c.ask.k) || 'reply', sent: !!r.sent, ordId: S.created ? S.created.id : '' };
  } finally { await unlock(db, wa, id); }
}
// אחרי שליחה בלחיצה של עובד (secSend / secWaOrd): הסיכום יצא ללקוח – מעכשיו אפשר לאשר אותו
async function sentDraft(db, dr) {
  if (!dr || !dr.wo || dr.wo === '-' || !dr.wv) return;
  const ref = db.doc('sec_wo/' + dr.wa);
  await db.runTransaction(async (tx) => { const s = await tx.get(ref), c = s.exists ? s.get('cart') : null; if (c && c.id === dr.wo && c.ver === dr.wv) tx.update(ref, { 'cart.sentVer': dr.wv, 'cart.sentAt': Date.now(), st: WO.stateOf(Object.assign({}, s.data(), { cart: Object.assign({}, c, { sentVer: dr.wv }) })) }); });
}
// עובד כתב ללקוח בעצמו (מסך השיחות) – המזכירה עוצרת בשיחה הזו עד "החזר למזכירה"
const ANSWERED = ['q', 'agent', 'miss', 'send', 'window', 'file', 'err', 'saving', 'card', 'loop']; // סיבות שתשובה של עובד סוגרת; השאר (אישור סכום, בחירת לקוח) נשארות פתוחות
const human = (db, wa, uid) => db.runTransaction(async (tx) => {
  const ref = db.doc('sec_wo/' + wa), s = await tx.get(ref);
  if (!s.exists || !(s.get('cart') || s.get('man') || s.get('need') || s.get('lk') || (s.get('q') || []).length)) return;
  const need = ANSWERED.includes(s.get('need')) ? '' : s.get('need') || '';
  tx.update(ref, { man: true, manBy: uid || '', need, upd: Date.now(), st: need ? 'need' : 'man' });
});

// =====================================================================================
// secWaOrd – המסך באפליקציה (www/wa-ord.js). עובד עם הרשאת הזמנות / מנהל. הגדרות וכינויים – מנהל בלבד.
// =====================================================================================
const mgr = (w) => { if (w.role !== 'manager') throw err('permission-denied', 'manager-only', 'הפעולה מותרת למנהל בלבד'); };
const cardOut = (d) => ({ wa: d.wa, show: W.waShow(d.wa), name: d.name || '', st: WO.stateOf(d), need: d.need || '', why: d.need ? WO.WHY[d.need] || d.need : '', man: d.man === true, n: d.n || 0, last: d.last || null, upd: d.upd || 0, lastIn: d.lastIn || 0, custId: d.custId || '', memo: d.memo || '', addr: d.addr || '',
  lines: d.cart && d.cart.items ? d.cart.items.length : 0, total: d.cart && d.cart.q ? d.cart.q.gross : 0 });
const brSee = (w, d) => !w.mine || !d.br || d.br === '_' || w.mine.includes(d.br);
async function view(db, w, wa, now) {
  const s = await db.doc('sec_wo/' + wa).get();
  if (!s.exists || !brSee(w, s.data())) throw err('not-found', 'not-found', 'הלקוח לא נמצא');
  const d = s.data(), S = await sess(db, wa, JSON.parse(JSON.stringify(d)), now);
  const [ins, ds, ps, ords] = await Promise.all([latest(db.collection('sec_in').where('from', '==', wa), 't', 60), latest(db.collection('sec_draft').where('wa', '==', wa), 't', 80), db.collection('sec_draft').where('wa', '==', wa).where('st', 'in', ['pend', 'fail']).limit(200).get(), myOrders(db, S.ctx, 20)]);
  const msgs = ins.docs.filter((x) => x.get('own') !== 'mgr').map((x) => ({ id: x.id, d: 'i', t: x.get('t') || 0, text: x.get('tr') || x.get('text') || (x.get('type') === 'text' ? '' : x.get('type') === 'audio' ? '(הודעה קולית)' : '(קובץ)') }))
    .concat(ds.docs.filter((x) => x.get('st') === 'sent').map((x) => ({ id: x.id, d: 'o', t: x.get('sentAt') || x.get('t') || 0, text: x.get('text') || '', auto: x.get('auto') === true }))).sort((a, b) => a.t - b.t).slice(-40);
  const pend = ps.docs.filter((x) => x.get('wo')).sort((a, b) => b.get('t') - a.get('t'))[0];
  const cs = S.ctx.cust, fav = {};
  const mine = ords.filter((o) => brSee(w, o));
  mine.forEach((o) => { if (o.status !== 'cancel') (o.items || []).forEach((i) => { if (i.pid) { const f = fav[i.pid] || (fav[i.pid] = { n: i.n, c: 0 }); f.c++; } }); });
  const c = S.c;
  return { ok: true, card: Object.assign(cardOut(Object.assign({}, d, { cart: c })), { win: W.winLeft(d.lastIn, now) }),
    cust: cs ? { id: cs.id, name: String(cs.get('bn') || cs.get('name') || ''), phone: S.ctx.phone, ws: S.ctx.ws, addr: String(cs.get('addr') || ''), blk: S.ctx.blk } : null, cands: S.ctx.cands || [],
    cart: c ? { id: c.id, ver: c.ver, items: c.items.map((l) => ({ txt: l.txt, n: l.n || '', pid: l.pid || '', qty: l.qty, unit: l.unit || '' })), dlv: c.dlv, br: c.br, zone: c.zone, addr: c.addr, name: c.name, note: c.note, ask: c.ask ? c.ask.k : '', askI: c.ask && c.ask.i != null ? c.ask.i : -1, q: c.q || null, sent: c.sentVer === c.ver, ok: c.okVer === c.ver } : null,
    msgs, pend: pend ? { id: pend.id, text: pend.get('text'), btns: pend.get('wi') ? (pend.get('wi').btn || pend.get('wi').list.rows).map((r) => r.t) : [] } : null,
    ords: mine.slice(0, 10).map((o) => ({ id: o.id, no: o.no, at: o.at, st: o.status, stL: ST[o.status] || '', total: amtOf(o), wa: o.src === 'wa' })), fav: Object.values(fav).sort((a, b) => b.c - a.c).slice(0, 6),
    brs: S.ctx.brs, zones: S.ctx.cfg.zones.map((z) => z.name), can: { pick: S.ctx.cfg.pick, ship: S.ctx.cfg.ship } };
}
function edit(S, e, w) { // שינוי של עובד בסל. כל שינוי מבטל אישור קודם – הלקוח מאשר סיכום חדש
  let c = S.c;
  if (!e || typeof e !== 'object') throw bad('bad-edit', 'אין שינוי');
  if (!c) { if (e.k !== 'add') throw pre('no-cart', 'אין הזמנה פתוחה'); c = S.c = newCart(S.now, S.d.nm || ''); } else if (e.id !== c.id || e.ver !== c.ver) throw pre('stale', 'ההזמנה השתנתה בינתיים. פתחו אותה מחדש ונסו שוב.');
  const l = Number.isInteger(e.i) ? c.items[e.i] : null, q = SO.qtyOk(e.qty);
  if (['qty', 'del', 'prod'].includes(e.k) && !l) throw bad('bad-line', 'השורה לא נמצאה');
  if (e.k === 'qty') { if (q == null) throw bad('bad-qty', 'כמות לא תקינה'); l.qty = q; l.unit = ''; } else if (e.k === 'del') c.items.splice(e.i, 1);
  else if (e.k === 'prod' || e.k === 'add') { if (typeof e.pid !== 'string' || !ID_RE.test(e.pid)) throw bad('bad-prod', 'בחרו מוצר'); if (e.k === 'prod') c.items[e.i] = { txt: l.txt, qty: l.qty, unit: l.unit || '', pid: e.pid, n: '' }; else { if (c.items.length >= WO.LINES_MAX) throw bad('big', 'יותר מדי שורות'); c.items.push({ txt: '', qty: q || 1, unit: '', pid: e.pid, n: '' }); } } else if (e.k === 'dlv') {
    if (!['pick', 'ship'].includes(e.dlv) || !S.ctx.cfg[e.dlv]) throw bad('bad-dlv', 'אפשרות הקבלה לא פעילה בהגדרות');
    c.dlv = e.dlv; c.br = S.ctx.brs.some((b) => b.id === e.br) ? e.br : ''; c.zone = S.ctx.cfg.zones.some((z) => z.name === e.zone) ? e.zone : ''; c.addr = WO.str(e.addr, 150); c.farOk = c.addr;
    if (w.mine && c.dlv === 'pick' && c.br && !w.mine.includes(c.br)) throw err('permission-denied', 'foreign-br', 'אין לך הרשאה לסניף הזה');
  } else if (e.k === 'info') { if (e.name !== undefined) c.name = WO.str(e.name, 60); if (e.note !== undefined) c.note = WO.str(e.note, 200); } else throw bad('bad-edit', 'שינוי לא מוכר');
  bump(c);
}
async function sendOut(db, w, wa, m, o) { // שליחה בלחיצה של עובד: דרך טיוטה רגילה + sendDraft (חלון 24 שעות, מכסה, פעם אחת)
  const ref = db.collection('sec_draft').doc('wo_' + crypto.randomBytes(10).toString('hex')), now = Date.now();
  await ref.set(Object.assign({ in: '', wa, text: m.text.slice(0, WO.BODY), lang: 'he', cls: 'order', flags: [], why: [], src: 'wo', st: 'pend', t: now, tf: now, wo: m.wo || '-', wv: m.wv || 0 }, m.wi ? { wi: m.wi } : {}));
  try { return await WA().sendDraft(db, w.uid, { id: ref.id, sendId: ref.id }, o); } catch (e) { await ref.update({ st: 'done', doneBy: w.uid, doneAt: Date.now() }).catch(() => {}); throw e; }
}
async function secWaOrd(request, o0) {
  const o = o0 || {}, w = await ORD().who(request), input = inputObject(request), db = T.tdb(), now = o.now || Date.now();
  if (!w.biz.features || w.biz.features.secretary !== true) throw err('permission-denied', 'feature-off', 'תוספת המזכירה כבויה בעסק הזה');
  const op = String(input.op || '');
  if (op === 'cfgGet' || op === 'cfgSet') {
    mgr(w);
    const ref = db.doc('sec_cfg/wo');
    if (op === 'cfgSet') {
      const v = input.cfg;
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('bad-cfg', 'הגדרות לא תקינות');
      for (const k of Object.keys(v)) if (!['on', 'mode', 'who', 'nums', 'limP', 'limW', 'pick', 'ship', 'zones', 'brAsk', 'payLink', 'hello'].includes(k)) throw bad('bad-cfg', 'שדה לא מוכר: ' + String(k).slice(0, 30));
      const up = {};
      for (const k of ['on', 'pick', 'ship', 'brAsk', 'payLink']) if (v[k] !== undefined) { if (typeof v[k] !== 'boolean') throw bad('bad-cfg', 'ערך לא תקין'); up[k] = v[k]; }
      for (const k of ['limP', 'limW']) if (v[k] !== undefined) { if (typeof v[k] !== 'number' || !(v[k] >= 0 && v[k] <= 1000000)) throw bad('bad-lim', 'סכום: 0 עד 1,000,000'); up[k] = v[k]; }
      if (v.mode !== undefined) { if (!['sug', 'auto'].includes(v.mode)) throw bad('bad-cfg', 'מצב לא תקין'); up.mode = v.mode; }
      if (v.who !== undefined) { if (!['test', 'all'].includes(v.who)) throw bad('bad-cfg', 'למי – ערך לא תקין'); up.who = v.who; }
      if (v.hello !== undefined) up.hello = WO.str(v.hello, 300);
      if (v.nums !== undefined) { if (!Array.isArray(v.nums) || v.nums.length > WO.NUMS_MAX) throw bad('bad-nums', 'עד ' + WO.NUMS_MAX + ' מספרים'); up.nums = [...new Set(v.nums.map((x) => { const n = W.waNum(x); if (!n || !W.localOf(n)) throw bad('bad-num', 'מספר טלפון לא תקין: ' + String(x).slice(0, 20)); return n; }))]; }
      if (v.zones !== undefined) { const old = cfgO((await ref.get()).data()).zones; up.zones = WO.zonesOf(Array.isArray(v.zones) ? v.zones.map((z) => (z && typeof z === 'object' && z.free === undefined ? Object.assign({}, old.find((x) => x.name === z.name), z) : z)) : v.zones); if (!Array.isArray(v.zones) || up.zones.length !== v.zones.length || new Set(up.zones.map((z) => z.name)).size !== up.zones.length) throw bad('bad-zones', 'אזור משלוח: שם (לא כפול) ומחיר, עד ' + WO.ZONES_MAX + ' אזורים'); }
      const n = Object.assign({}, (await ref.get()).data() || {}, up);
      if (n.ship === true && !(n.zones || []).length) throw bad('no-zones', 'כדי להפעיל משלוח צריך להגדיר לפחות אזור אחד ומחיר');
      if (n.pick === false && n.ship !== true) throw bad('no-dlv', 'צריך להשאיר לפחות אפשרות אחת: איסוף או משלוח');
      await ref.set(Object.assign(up, { by: w.uid, at: now }), { merge: true });
      await slog(db, w.uid, 'mgr', 'waOrdCfg', { note: Object.keys(up).join(',') });
    }
    const [s, wc, pay] = await Promise.all([ref.get(), db.doc('sec_cfg/wa').get(), db.doc('private/pay').get()]);
    const c = cfgO(s.data()), a = WA().waCfgOf(wc);
    return { ok: true, cfg: Object.assign({}, c, { ship: c.shipOn, nums: c.nums.map(W.waShow) }), connected: !!a.pnid, stop: a.stop.on, hasPay: pay.exists && pay.get('mode') === 'link' };
  }
  if (op === 'list') {
    const [s, cs, wc] = await Promise.all([db.collection('sec_wo').orderBy('upd', 'desc').limit(150).get(), db.doc('sec_cfg/wo').get(), db.doc('sec_cfg/wa').get()]);
    const c = cfgO(cs.data());
    return { ok: true, cards: s.docs.map((x) => x.data()).filter((d) => d.wa && brSee(w, d)).map(cardOut), on: c.on, mode: c.mode, who: c.who, stop: WA().waCfgOf(wc).stop.on, mgr: w.role === 'manager' };
  }
  if (op === 'alias') { // "לזכור שהכינוי הזה = המוצר הזה"
    mgr(w);
    const pid = ORD().idOf(input.pid, 'מוצר'), al = WO.str(input.al, 80);
    if (al.length < 2 || !PM.key(al)) throw bad('bad-al', 'כינוי לא תקין');
    const ref = db.doc('prod/' + pid), other = (await catIdx(db)).P.find((x) => x.id !== pid && x.names.some((n) => PM.key(n.n) === PM.key(al)));
    if (other) throw pre('al-taken', 'הכינוי כבר שייך למוצר "' + String(other.p.name).slice(0, 60) + '"');
    await db.runTransaction(async (tx) => { const s = await tx.get(ref); if (!s.exists) throw err('not-found', 'no-prod', 'המוצר לא נמצא'); tx.update(ref, { al: ORD().alJoin(s.get('al'), [al], s.get('name')), upd: now }); });
    ORD().ixDrop(w);
    return { ok: true };
  }
  const wa = W.waNum(input.wa);
  if (!wa) throw bad('bad-wa', 'מספר לא תקין');
  if (op === 'get') return view(db, w, wa, now);
  if (op === 'sendDraft' || op === 'dropDraft') {
    const id = typeof input.id === 'string' && ID_RE.test(input.id) ? input.id : '', s = id ? await db.doc('sec_draft/' + id).get() : null, cd = await db.doc('sec_wo/' + wa).get();
    if (!s || !s.exists || !s.get('wo') || s.get('wa') !== wa || !cd.exists || !brSee(w, cd.data())) throw err('not-found', 'not-found', 'ההודעה לא נמצאה');
    if (op === 'dropDraft') await db.runTransaction(async (tx) => { const v = await tx.get(s.ref); if (['pend', 'fail'].includes(v.get('st'))) tx.update(s.ref, { st: 'done', doneBy: w.uid, doneAt: now }); });
    else {
      const c = cd.get('cart');
      if (s.get('wv') && (!c || c.id !== s.get('wo') || c.ver !== s.get('wv'))) { await s.ref.update({ st: 'done', doneBy: 'sec', doneAt: now }); throw pre('stale', 'ההזמנה השתנתה בינתיים, ולכן הסיכום הזה כבר לא נכון. לחצו "שליחת סיכום מעודכן".'); }
      await WA().sendDraft(db, w.uid, Object.assign({ id, sendId: 'wo' + crypto.randomBytes(10).toString('hex') }, typeof input.text === 'string' && !s.get('wv') ? { text: input.text } : {}), o); // סיכום עם מחירים – בלי עריכה חופשית
    }
    return view(db, w, wa, now);
  }
  if (!['take', 'back', 'edit', 'summary', 'approve', 'say', 'cust', 'memo', 'close'].includes(op)) throw bad('bad-op', 'פעולה לא מוכרת');
  const me = 'u' + crypto.randomBytes(8).toString('hex');
  const d = await lock(db, wa, me);
  if (!d) throw err('not-found', 'not-found', 'הלקוח לא נמצא');
  try {
    if (!brSee(w, d)) throw err('not-found', 'not-found', 'הלקוח לא נמצא');
    const S = await sess(db, wa, d, now);
    S.wipe = ['take', 'back', 'close', 'say'].includes(op); S.d.owe = null; S.man0 = true; // הפעולה של העובד קובעת מי ממשיך
    let out = null;
    if (op === 'take') { S.d.man = true; S.d.manBy = w.uid; S.d.need = ''; } else if (op === 'back') { S.d.man = false; S.d.need = ''; if (S.c) S.c.miss = 0; } else if (op === 'memo') S.d.memo = WO.str(input.text, 500);
    else if (op === 'close') { if (!S.c || input.id !== S.c.id) throw pre('stale', 'ההזמנה השתנתה בינתיים'); S.c = null; S.d.need = ''; S.d.man = false; await closeOld(db, wa); } else if (op === 'cust') {
      if (!(S.ctx.cands || []).some((c) => c.id === input.id)) throw bad('bad-cust', 'בחרו לקוח מהרשימה');
      S.d.custId = input.id; S.d.custPick = true; S.d.need = ''; S.d.man = false; if (S.c) bump(S.c);
    } else if (op === 'say') { const t = String(input.text || '').trim(); if (!t) throw bad('bad-text', 'ההודעה ריקה'); out = { text: t }; S.d.man = true; S.d.manBy = w.uid; S.d.need = ''; } else if (op === 'edit') {
      edit(S, input.e, w); S.d.need = ''; const a = await compute(S); S.c.ask = { k: a.k === 'human' ? 'empty' : a.k }; for (const k of ['i', 'opts', 'ct', 'sug']) if (a[k] !== undefined && a.k !== 'human') S.c.ask[k] = a[k]; if (a.k === 'human') setNeed(S, a.why); await closeOld(db, wa);
    } else if (op === 'summary') {
      if (!S.c) throw pre('no-cart', 'אין הזמנה פתוחה');
      S.d.need = ''; S.d.man = false; await show(S); if (S.d.need && S.d.man) throw pre('blocked', WO.WHY[S.d.need] || 'אי אפשר לשלוח סיכום');
      out = { text: S.reply.text, wi: wiOf(S.reply), wo: S.c.id, wv: S.reply.sum ? S.c.ver : 0 }; await closeOld(db, wa); S.d.man = false; S.d.need = '';
    } else if (op === 'approve') {
      if (!S.c || input.id !== S.c.id || input.ver !== S.c.ver || S.c.okVer !== S.c.ver) throw pre('not-ok', 'הלקוח עוד לא אישר את הסיכום הנוכחי');
      if (w.mine && !w.mine.includes(brOf(S.c, S.ctx)) && brOf(S.c, S.ctx) !== '_') throw err('permission-denied', 'foreign-br', 'אין לך הרשאה לסניף הזה');
      await create(S, w.uid);
      out = { text: S.reply.text, wi: wiOf(S.reply), wo: S.c ? S.c.id : '-', wv: S.reply.sum && S.c ? S.c.ver : 0 };
    }
    await save(db, wa, me, S);
    let warn = '';
    if (out) try { const tok = o.token !== undefined ? o.token : await WT.tokHere(db, sv(WA_ACCESS_TOKEN)); await sendOut(db, w, wa, out, Object.assign({}, o, { token: tok })); } catch (e) { if (op !== 'approve') throw e; warn = 'ההזמנה נפתחה, אבל ההודעה ללקוח לא נשלחה: ' + ((e && e.message) || ''); }
    await slog(db, w.uid, 'mgr', 'waOrd_' + op, { tgt: wa });
    return Object.assign(await view(db, w, wa, now), warn ? { warn } : {}, S.created ? { created: { id: S.created.id, no: S.created.no } } : {});
  } finally { await unlock(db, wa, me); }
}
const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('wa-ord: ' + name + ' failed', { name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
exports.secWaOrd = onCall({ secrets: [WA_ACCESS_TOKEN, WT.WA_TOK_KEY], timeoutSeconds: 120, memory: '512MiB' }, wrap('secWaOrd', (r) => secWaOrd(r)));
Object.defineProperty(exports, '_core', { enumerable: false, value: { gate, turn, human, sentDraft, secWaOrd, sess, compute, calcOf } });
