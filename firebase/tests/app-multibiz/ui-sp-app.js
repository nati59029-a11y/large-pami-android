'use strict';
// אפליקציית ספיישל פרינט (1.12.2026): LP_APP='sp' – אחרי הכניסה רק המסכים של print-cards_17.html (sp-app.html בתוך sp-app-host.js).
// רשת מדומה (harness.js) + שרת ספיישל פרינט מדומה כאן (אותו חישוב: lib/sp-calc.js), בלי אמולטורים. מסך 360px.
// שימוש: node ui-sp-app.js <www (אחרי web-sp-brand.sh, כולל orig.html = הקובץ המקורי)> <shots-dir> [out.json]
//   צילום אחד לכל מסך (8 לשוניות + כניסה + מנהל־על), השוואה ויזואלית מול הקובץ המקורי עם אותם נתונים (diff-*.png + אחוז פיקסלים שונים).
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const C = require('../../functions/lib/sp-calc');

const [www, shots, outFile] = process.argv.slice(2);
if (!www || !shots) { console.error('usage: node ui-sp-app.js <www> <shots-dir> [out.json]'); process.exit(2); }
fs.mkdirSync(shots, { recursive: true });
const out = {}; let fail = 0;
const check = (name, ok, info) => { out[name] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 300) : '')); };
const BIZ = 'spb', T0 = H.T0;
const DAY = (o) => C.ilDay(T0 + (o || 0) * 864e5);

// ---------- שרת מדומה (אגורות, כמו firebase/functions/sp.js) ----------
function seed() {
  const st = { c: {}, p: {}, l: {}, cfg: null, calls: [] };
  const cu = [['c1', 'רונית לוי', '0501234567', 'ronit@mail.com'], ['c2', 'בית ספר אורט', '0527654321', ''], ['c3', 'דני כהן', '', 'dani@mail.com']];
  cu.forEach(([id, n, ph, em], i) => { st.c[id] = { n, ph, em, noMail: false, at: T0 - (10 - i) * 864e5, by: 'mgr' }; });
  const pk = [['p1', 'c1', 'basic', 'בסיס A4', 80000, 64000, -400], ['p2', 'c2', 'inst', 'מוסדית A4', 480000, 30000, -300], ['p3', 'c3', 'ads', 'פרסום A3', 95000, 95000, -20]];
  pk.forEach(([id, c, t, tn, price, bal, d], i) => { st.p[id] = { c, t, tn, start: DAY(d), exp: C.addYears(DAY(d), 5), price, bal, pay: 10, nt: {}, at: T0 + d * 864e5 + i }; });
  const lg = [['l1', 'p1', 'c1', 'A4', 'c', 'reg', 100, 8000, -30, ''], ['l2', 'p1', 'c1', 'A3', 'c', 'thin', 50, 8000, -10, 'פלאיירים'], ['l3', 'p2', 'c2', 'A4', 'b', 'reg', 3000, 45000, -5, 'מבחנים']];
  lg.forEach(([id, p, c, size, mode, paper, qty, cost, d, note]) => { st.l[id] = { p, c, k: 'use', size, mode, paper, qty, cost, amt: -cost, bal: 0, note, at: T0 + d * 864e5, by: 'mgr', reqId: 'x' + id, void: false }; });
  st.l.l3.items = [{ id: 'm26i2', name: 'הידוק לחוברת', iq: 40 }];
  st.l.l3.note = 'מבחנים';
  return st;
}
let ST = seed();
const cfgOf = () => C.migCfg(ST.cfg || {});
const err = (code, reason, message) => { const e = new Error(message); e.code = code; e.reason = reason; return e; };
const FN = {
  spCust(d) {
    if (d.op === 'delAll') { const L = Object.values(ST.c).filter((c) => !c.off); L.forEach((c) => { c.off = true; c.offAt = Date.now(); c.offB = 'b_' + d.reqId; }); return { ok: true, n: L.length, batch: 'b_' + d.reqId }; }
    if (d.op === 'undel') { const L = Object.values(ST.c).filter((c) => c.off && (d.id ? ST.c[d.id] === c : c.offB === d.batch)); L.forEach((c) => { c.off = false; delete c.offB; }); return { ok: true, n: L.length }; }
    if (d.op === 'add') { const id = 'c_' + d.reqId; if (!ST.c[id]) ST.c[id] = { n: d.n, ph: d.ph || '', em: d.em || '', noMail: false, at: Date.now(), by: 'mgr' }; return { ok: true, id }; }
    const c = d.op === 'paid' ? {} : ST.c[d.id]; if (!c || c.off) throw err(404, 'no-cust', 'הלקוח לא נמצא');
    if (d.op === 'paid') { const pk = ST.p[d.p]; if (!pk) throw err(404, 'no-pack', 'החבילה לא נמצאה'); pk.paid = d.paid === true; return { ok: true, p: d.p, paid: pk.paid }; } // 12.12
    if (d.op === 'set') { ['n', 'ph', 'em', 'cn', 'cph'].forEach((k) => { if (d[k] !== undefined) c[k] = d[k]; }); return { ok: true, id: d.id }; }
    if (d.op === 'del') { c.off = true; c.offAt = Date.now(); return { ok: true, id: d.id }; } // 2.12: מחיקה רכה גם עם חבילות
    throw err(400, 'bad-op', 'פעולה לא מוכרת');
  },
  spLoad(d) {
    const P = cfgOf().types[d.t]; if (!P) throw err(400, 'bad-type', 'סוג החבילה לא קיים');
    let cid = d.c; if (d.cust) { cid = 'c_' + d.reqId; ST.c[cid] = { n: d.cust.n, ph: d.cust.ph || '', em: d.cust.em || '', at: Date.now(), by: 'mgr' }; }
    const start = d.start || C.ilDay(Date.now()), price = C.ag(P.price), pid = 'p_' + d.reqId;
    ST.p[pid] = Object.assign({ c: cid, t: d.t, tn: P.n, start, exp: C.addYears(start, 5), price, bal: price, pay: P.pay, nt: {}, at: Date.now() }, d.paid ? { paid: true } : {});
    ST.l['r_' + d.reqId] = { p: pid, c: cid, k: 'load', tn: P.n, amt: price, bal: price, at: Date.now(), by: 'mgr', reqId: d.reqId };
    return { ok: true, id: 'r_' + d.reqId, p: pid, c: cid, price, bal: price };
  },
  spUse(d) {
    const pk = ST.p[d.p]; if (!pk) throw err(404, 'no-pack', 'החבילה לא נמצאה');
    const cf = cfgOf(), P = cf.types[pk.t];
    const x = { act: d.act || '', items: d.items || [], size: d.size, mode: d.mode, paper: d.paper || 'reg', qty: d.qty, pq: d.pq || 0 };
    if (!x.act && !C.paperOk(P, x.paper)) throw err(400, 'bad-paper', 'סוג נייר לא תקין');
    const e = C.checkUse(x, { t: pk.t, bal: pk.bal, exp: pk.exp }, P, cf.items, C.ilDay(Date.now())); if (e) throw err(400, e.reason, e.msg);
    const cost = C.totAg(x, P, cf.items), bal = pk.bal - cost, low = !(pk.bal * 10 <= pk.price) && bal * 10 <= pk.price;
    const rec = { p: d.p, c: pk.c, k: 'use', size: x.size, mode: x.mode, paper: x.paper, qty: x.qty, cost, amt: -cost, bal, note: d.note || '', at: Date.now(), by: 'mgr', reqId: d.reqId, void: false };
    if (x.act) { rec.act = x.act; rec.actName = cf.items.find((i) => i.id === x.act).name; }
    if (x.items.length) rec.items = x.items.map((y) => ({ id: y.id, name: cf.items.find((i) => i.id === y.id).name, iq: y.iq || 1 }));
    if (!x.act && x.pq) rec.pq = x.pq;
    pk.bal = bal; ST.l['r_' + d.reqId] = rec;
    return { ok: true, id: 'r_' + d.reqId, cost, bal, low };
  },
  spVoid(d) { const l = ST.l[d.l]; if (!l || l.k !== 'use') throw err(400, 'not-use', 'לא ניתן לבטל'); if (l.void) throw err(400, 'already-void', 'כבר בוטל'); l.void = true; ST.p[l.p].bal += l.cost; return { ok: true, id: 'r_' + d.reqId, cost: l.cost, bal: ST.p[l.p].bal }; },
  spAdj(d) { const p = ST.p[d.p]; if (d.start) { p.start = d.start; p.exp = C.addYears(d.start, 5); return { ok: true, id: 'r_' + d.reqId, bal: p.bal, c: p.c, start: p.start, exp: p.exp }; } if (d.to) { if (d.to === p.c) throw err(400, 'same-cust', 'בחר לקוח אחר'); p.c = d.to; } return { ok: true, id: 'r_' + d.reqId, bal: p.bal, c: p.c }; },
  spCfgSet(d) { const cur = cfgOf(); ST.cfg = { types: d.types || cur.types, items: d.items || cur.items, mig: 27 }; return { ok: true, keys: Object.keys(d) }; },
  spImport(d) { let added = 0; d.rows.slice(1).forEach((r) => { if (r[0]) { ST.c['i_' + d.reqId + '_' + added] = { n: r[0], ph: r[1] || '', em: r[2] || '', at: Date.now() }; added++; } }); return { ok: true, added, made: 0, skipped: 0, err: [] }; },
  spLogo(d) { ST.logo = d.op === 'set' ? d : null; return { ok: true, brand: { name: 'ספיישל פרינט', logoPath: d.op === 'set' ? 'b/spb/brand/logo' : '', updatedAt: Date.now() } }; },
  spLink(d) { return { ok: true, url: 'https://europe-west1-demo.cloudfunctions.net/spCard?t=' + 'T'.repeat(43), n: 1 }; },
};
// Firestore REST
const enc = (v) => v === null || v === undefined ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : typeof v === 'string' ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
const docOf = (p, o) => ({ name: 'projects/demo-largpeami/databases/(default)/documents/' + p, fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)])), createTime: '2026-11-03T09:00:00Z', updateTime: '2026-11-03T09:00:00Z' });

async function route(page) {
  await page.route('**/*', async (rt) => {
    const u = new URL(rt.request().url());
    if (u.port === '8080' && rt.request().method() === 'GET') {
      const m = u.pathname.match(/\/documents\/b\/spb\/(spc|spp|spl)$/);
      if (m) { const k = m[1].slice(2); return rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ documents: Object.entries(ST[k]).map(([id, o]) => docOf(`b/${BIZ}/${m[1]}/${id}`, o)) }) }); }
      if (/\/documents\/b\/spb\/spcfg\/main$/.test(u.pathname)) return ST.cfg ? rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(docOf(`b/${BIZ}/spcfg/main`, ST.cfg)) }) : rt.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 404, message: 'NOT_FOUND' } }) });
      if (/\/documents\/b$/.test(u.pathname)) return rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ documents: [docOf('b/spb', { name: 'ספיישל פרינט', status: 'active', dataRoot: 'b', features: { sp: true } }), docOf('b/other', { name: 'עסק אחר', status: 'active', dataRoot: 'b', features: {} })] }) });
    }
    if (u.port === '9199' && /brand%2Flogo|brand\/logo/.test(u.pathname + u.search) && ST.logo) return rt.fulfill({ status: 200, contentType: ST.logo.type, body: Buffer.from(ST.logo.img, 'base64') });
    const f = u.port === '5001' && u.pathname.match(/\/(sp[A-Za-z]+)$/);
    if (f && FN[f[1]]) {
      let d = {}; try { d = JSON.parse(rt.request().postData() || '{}').data || {}; } catch (e) { /* */ }
      ST.calls.push([f[1], d]);
      try { return rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: FN[f[1]](d) }) }); }
      catch (e) { return rt.fulfill({ status: e.code === 404 ? 404 : 400, contentType: 'application/json', body: JSON.stringify({ error: { message: e.message, status: 'FAILED_PRECONDITION', details: { reason: e.reason } } }) }); }
    }
    return rt.fallback();
  });
}

// ---------- השוואה ויזואלית (פיקסלים, בלי ספריות) ----------
async function diff(page, a, b, outPng) {
  return page.evaluate(async ([A, B]) => {
    const load = (s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = 'data:image/png;base64,' + s; });
    const [x, y] = await Promise.all([load(A), load(B)]);
    const w = Math.max(x.width, y.width), h = Math.max(x.height, y.height);
    const cv = (im) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0); return g.getImageData(0, 0, w, h); };
    const p = cv(x), q = cv(y), o = new ImageData(w, h); let n = 0;
    for (let i = 0; i < p.data.length; i += 4) {
      const d = Math.abs(p.data[i] - q.data[i]) + Math.abs(p.data[i + 1] - q.data[i + 1]) + Math.abs(p.data[i + 2] - q.data[i + 2]);
      if (d > 48) { n++; o.data[i] = 230; o.data[i + 1] = 0; o.data[i + 2] = 126; o.data[i + 3] = 255; } else { const g = (p.data[i] + p.data[i + 1] + p.data[i + 2]) / 3; o.data[i] = o.data[i + 1] = o.data[i + 2] = 200 + g / 5; o.data[i + 3] = 255; }
    }
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(o, 0, 0);
    return { pct: Math.round(n / (w * h) * 10000) / 100, w, h, hx: x.height, hy: y.height, png: c.toDataURL('image/png').split(',')[1] };
  }, [a.toString('base64'), b.toString('base64')]).then((r) => { fs.writeFileSync(outPng, Buffer.from(r.png, 'base64')); delete r.png; return r; });
}

// הנתונים של הקובץ המקורי (localStorage sp_data), זהים לשרת המדומה – לצילום ההשוואה
function origData() {
  const cu = Object.entries(ST.c).filter(([, c]) => !c.off).sort((a, b) => b[1].at - a[1].at).map(([id, c]) => ({ id, name: c.n, phone: c.ph, email: c.em }));
  const pk = Object.entries(ST.p).sort((a, b) => a[1].at - b[1].at).map(([id, p]) => ({ id, custId: p.c, type: p.t, start: p.start, expiry: p.exp, price: p.price / 100, balance: p.bal / 100 }));
  const iso = (at) => new Date(at).toLocaleString('sv-SE', { timeZone: 'Asia/Jerusalem' }).replace(' ', 'T') + '.000Z'; // שעון ישראל, כמו isoL במכשיר
  const lg = Object.entries(ST.l).filter(([, l]) => l.k === 'use').sort((a, b) => b[1].at - a[1].at).map(([id, l]) => ({ id, packId: l.p, date: iso(l.at), size: l.size, mode: l.mode, paper: l.paper, act: '', pq: 0, qty: l.qty, cost: l.cost / 100, note: (l.note + (l.items ? ' [' + l.items.map((y) => y.name + (y.iq > 1 ? ' ×' + y.iq : '')).join(', ') + ']' : '')).trim(), void: !!l.void }));
  return { cust: cu, packs: pk, log: lg, items: [] };
}

const TABS = ['home', 'cust', 'packs', 'types', 'print', 'log', 'stats', 'bak'];
(async () => {
  const browser = await H.launch();
  const logs = [];
  const cfg = { users: { mgr: BIZ, emp: BIZ, nop: BIZ, root: 'other' }, biz: { spb: { dataRoot: 'b', features: { sp: true }, name: 'ספיישל פרינט' }, other: { dataRoot: 'b', features: {}, name: 'עסק אחר' } },
    admins: { 'b/spb/|mgr': 1, 'b/other/|root': 1 }, staff: { 'b/spb/|emp': { perms: { sp: true } }, 'b/spb/|nop': {} }, sa: { root: 1 } };
  const open = async (email, label, opts) => {
    const { ctx, page } = await H.newPage(browser, www, cfg, logs, label);
    await page.setViewportSize({ width: 360, height: 740 });
    page.__con = []; page.on('console', (m) => { if (m.type() === 'error') page.__con.push(m.text()); });
    await route(page);
    if (opts && opts.gateShot) { await page.goto(H.ORIGIN + '/?emu=1'); await page.waitForSelector('#gform', { timeout: 15000 }); await page.waitForTimeout(800); await page.screenshot({ path: path.join(shots, '00-כניסה.png') }); }
    await H.login(page, email, opts);
    return { ctx, page };
  };
  const frameOf = async (page) => { for (let i = 0; i < 40; i++) { const f = page.frames().find((x) => /sp-app\.html$/.test(x.url())); if (f && await f.evaluate(() => typeof ST !== 'undefined' && ST.ok === 1).catch(() => false)) return f; await page.waitForTimeout(250); } return null; };
  const toasts = (f) => f.evaluate(() => document.getElementById('toast').textContent);
  const fullShot = async (page, el, file) => {
    const h = await el.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
    await page.setViewportSize({ width: 360, height: Math.max(740, Math.min(h, 12000)) }); await page.waitForTimeout(300);
    const b = await page.screenshot({ path: file, fullPage: false });
    await page.setViewportSize({ width: 360, height: 740 }); return b;
  };

  // ---------- 1. מנהל: כניסה, רק מסכי ספיישל פרינט ----------
  let { ctx, page } = await open('mgr@x.co', 'mgr', { gateShot: 1 });
  const gate = await page.evaluate(() => ({ title: document.title, ok: !!window.LP_BIZ && window.LP_APP === 'sp' }));
  check('1 מסך הכניסה: מיתוג ספיישל פרינט (LP_APP=sp)', gate.ok, gate);
  let f = await frameOf(page);
  check('2 אחרי הכניסה: מסך ספיישל פרינט מלא (iframe sp-app.html נטען עם נתוני השרת)', !!f);
  const vis = await page.evaluate(() => { const b = document.getElementById('spapp'), r = b.getBoundingClientRect(); return { on: b.classList.contains('on'), w: r.width, h: r.height, top: document.elementFromPoint(180, 400) && document.elementFromPoint(180, 400).tagName }; });
  check('3 המסך מכסה את כל האפליקציה (אין הכנסות/הוצאות גלויות)', vis.on && vis.w === 360 && vis.top === 'IFRAME', vis);
  const tabs = await f.evaluate(() => [...document.querySelectorAll('#nav button')].map((b) => b.textContent.trim()));
  check('4 הלשוניות בדיוק כמו בקובץ', JSON.stringify(tabs) === JSON.stringify(['🏠 ראשי', '👥 לקוחות', '📦 חבילות', '⚙️ ניהול', '🖨️ הדפסה חדשה', '📋 יומן פעולות', '📊 סטטיסטיקות', '💾 גיבוי']), tabs);
  const stats = await f.evaluate(() => [...document.querySelectorAll('#stats .st')].map((x) => x.innerText.replace(/\s+/g, ' ')));
  check('5 אריחי הסיכום מהשרת (3 לקוחות, 3 חבילות, יתרה 1,890.00)', stats[0].includes('3') && stats[1].includes('3') && stats[2].includes('₪1890.00') && stats[3].includes('₪610.00'), stats);
  const big = await f.evaluate(() => { const b = document.querySelector('.bigprint'); return b && b.innerText.replace(/\s+/g, ' '); });
  check('6 כפתור ההדפסה הגדול', /הדפסה חדשה/.test(big || ''), big);
  const lsKeys = await f.evaluate(() => Object.keys(localStorage).filter((k) => /^sp_/.test(k)));
  check('7 אין נתונים ב-localStorage (sp_data)', lsKeys.length === 0, lsKeys);

  // ---------- 2. צילומים + השוואה לקובץ המקורי ----------
  const fEl = await page.$('#spapp iframe');
  const og = await (await browser.newContext({ locale: 'he-IL', timezoneId: 'Asia/Jerusalem' })).newPage();
  await og.setViewportSize({ width: 360, height: 740 }); await og.clock.setFixedTime(T0);
  await og.route('**/*', (rt) => { const u = new URL(rt.request().url()); if (u.origin === H.ORIGIN) { const p = path.join(www, decodeURIComponent(u.pathname)); return fs.existsSync(p) ? rt.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(p) }) : rt.fulfill({ status: 404, body: '' }); } return rt.fulfill({ status: 404, body: '' }); });
  await og.goto(H.ORIGIN + '/orig.html'); await og.evaluate((d) => localStorage.setItem('sp_data', JSON.stringify(d)), origData()); await og.reload(); await og.waitForTimeout(500);
  const cmp = {};
  for (const [i, t] of TABS.entries()) {
    await f.evaluate((k) => { tab = k; render(); window.scrollTo(0, 0); }, t); await og.evaluate((k) => { tab = k; render(); window.scrollTo(0, 0); }, t);
    await page.waitForTimeout(300);
    const a = await fullShot(page, f, path.join(shots, String(i + 1).padStart(2, '0') + '-' + t + '.png'));
    const h = await og.evaluate(() => document.documentElement.scrollHeight); await og.setViewportSize({ width: 360, height: Math.max(740, Math.min(h, 12000)) }); await og.waitForTimeout(200);
    const b = await og.screenshot({ path: path.join(shots, 'orig-' + String(i + 1).padStart(2, '0') + '-' + t + '.png') }); await og.setViewportSize({ width: 360, height: 740 });
    cmp[t] = await diff(page, a, b, path.join(shots, 'diff-' + String(i + 1).padStart(2, '0') + '-' + t + '.png'));
  }
  fs.writeFileSync(path.join(shots, 'השוואה.json'), JSON.stringify(cmp, null, 1));
  // 2.12.2026 (משוב בעל העסק): שינויים מכוונים גם בניהול (כרטיס "לוגו העסק" למנהל) ובחבילות (שינוי תאריך רכישה למנהל)
  check('8א השוואה ויזואלית לקובץ המקורי: 0% פיקסלים שונים בכל לשונית חוץ מגיבוי, ניהול וחבילות (שם השינויים המכוונים)', Object.entries(cmp).every(([k, x]) => ['bak', 'types', 'packs'].includes(k) || x.pct === 0), Object.fromEntries(Object.entries(cmp).map(([k, v]) => [k, v.pct])));
  const same = (t) => { const a = f.evaluate((k) => { tab = k; render(); document.querySelectorAll('[data-pst]').forEach((x) => x.closest('.acts').remove()); document.querySelectorAll('[data-a=paid]').forEach((x) => x.remove()); document.querySelectorAll('#spd').forEach((x) => x.closest('label').remove());/* 12.12: תוספות מכוונות – סימון תשלום */ return document.getElementById('app').innerText.replace(/\s+/g, ' '); }, t), b = og.evaluate((k) => { tab = k; render(); return document.getElementById('app').innerText.replace(/\s+/g, ' '); }, t); return Promise.all([a, b]); };
  for (const t of ['home', 'packs', 'print', 'stats']) { const [a, b] = await same(t); check('8 טקסט זהה לקובץ המקורי (אותם נתונים): ' + t, a === b, a === b ? cmp[t] : { app: a.slice(0, 200), orig: b.slice(0, 200) }); }
  const css = await Promise.all([f.evaluate(() => document.querySelector('style').textContent), og.evaluate(() => document.querySelector('style').textContent)]);
  check('9 ה-CSS של הקובץ ללא שינוי', css[0] === css[1]);

  // ---------- 3. פעולות דרך השרת ----------
  const go = (t) => f.evaluate((k) => { tab = k; render(); }, t);
  ST.calls = [];
  await go('cust'); await f.fill('#qn', 'לקוחה חדשה'); await f.fill('#qp', '0541112233'); await f.click('[data-a=addC]'); await page.waitForTimeout(700);
  check('10 לקוח חדש → spCust add (עם reqId), ומופיע ברשימה', ST.calls.some(([n, d]) => n === 'spCust' && d.op === 'add' && d.n === 'לקוחה חדשה' && d.reqId) && (await f.evaluate(() => document.getElementById('clist').innerText)).includes('לקוחה חדשה'), ST.calls);
  await go('home'); await f.click('[data-a=pickT][data-id=basic]'); await f.selectOption('#hc', 'c3'); await f.click('[data-a=sellTile]'); await page.waitForTimeout(700);
  const ld = ST.calls.find(([n]) => n === 'spLoad');
  check('11 מכירת חבילה (משבצת) → spLoad, יתרה מהשרת', ld && ld[1].c === 'c3' && ld[1].t === 'basic' && /נמכרה/.test(await toasts(f)), ld);
  // 12.12: איש קשר ליד שם הלקוח, וסימון שולם / לא שולם ליד כל חבילה
  await go('cust'); await f.fill('[data-u=c1][data-f=cn]', 'משה'); await f.dispatchEvent('[data-u=c1][data-f=cn]', 'change'); await page.waitForTimeout(500);
  await f.fill('[data-u=c1][data-f=cph]', '0529998877'); await f.dispatchEvent('[data-u=c1][data-f=cph]', 'change'); await page.waitForTimeout(500);
  check('11ב איש קשר (שם + טלפון) → spCust set {cn},{cph}; מוצג ליד שם הלקוח', ST.calls.some(([n, d]) => n === 'spCust' && d.op === 'set' && d.id === 'c1' && d.cn === 'משה') && ST.c.c1.cph === '0529998877'
    && /איש קשר: משה · 0529998877/.test(await f.evaluate(() => { render(); return document.getElementById('clist').innerText; })), ST.c.c1);
  await go('packs');
  const pb0 = await f.evaluate(() => document.querySelector('[data-a=paid][data-id=p1]').innerText);
  await f.click('[data-a=paid][data-id=p1]'); await page.waitForTimeout(500);
  const pb1 = await f.evaluate(() => document.querySelector('[data-a=paid][data-id=p1]').innerText);
  check('11ג חבילה ישנה = "לא שולם"; לחיצה → spCust paid true → "שולם"; היתרה לא משתנה', /לא שולם/.test(pb0) && /^✔ שולם$/.test(pb1.trim()) && ST.p.p1.paid === true && ST.p.p1.bal === 64000
    && ST.calls.some(([n, d]) => n === 'spCust' && d.op === 'paid' && d.p === 'p1' && d.paid === true), { pb0, pb1 });
  await f.click('[data-a=paid][data-id=p1]'); await page.waitForTimeout(500);
  check('11ד לחיצה שנייה → לא שולם', ST.p.p1.paid === false && /לא שולם/.test(await f.evaluate(() => document.querySelector('[data-a=paid][data-id=p1]').innerText)));
  await f.check('#spd'); await f.selectOption('#sc', 'c2'); await f.click('[data-a=doSell]'); await page.waitForTimeout(700);
  const ld2 = ST.calls.filter(([n]) => n === 'spLoad').pop();
  check('11ה מכירה עם "שולם" מסומן → spLoad paid:true', ld2 && ld2[1].paid === true && ld2[1].c === 'c2' && ST.p[ld2[1] && 'p_' + ld2[1].reqId].paid === true, ld2);
  await go('print');
  await f.selectOption('#pp', 'p1'); await f.selectOption('#ps', 'A4'); await f.selectOption('#pm', 'c'); await f.fill('#pq', '100');
  await f.selectOption('#pa', 'thin'); await f.fill('#pq2', '40');
  await f.evaluate(() => { const b = [...document.querySelectorAll('#pis [data-it]')].find((x) => x.closest('.chk').innerText.includes('ספירלה')); b.checked = true; const q = document.querySelector(`#pis [data-iq="${b.dataset.it}"]`); if (q) q.value = '2'; b.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(200);
  const pv = await f.evaluate(() => document.getElementById('pv').innerText);
  await f.fill('#pn', 'בדיקה'); await f.click('[data-a=doPrint]'); await page.waitForTimeout(800);
  const us = ST.calls.find(([n]) => n === 'spUse');
  const exp = C.totAg({ act: '', items: us ? us[1].items : [], size: 'A4', mode: 'c', paper: 'thin', qty: 100, pq: 40 }, C.migCfg({}).types.basic, C.migCfg({}).items);
  const ts = await toasts(f);
  check('12 רישום הדפסה → spUse (נייר, גיליונות, תוספת ×2, הערה); העלות מהשרת = התצוגה המקדימה', us && us[1].paper === 'thin' && us[1].pq === 40 && us[1].items.length === 1 && us[1].items[0].iq === 2 && us[1].note === 'בדיקה' && ts.includes('₪' + (exp / 100).toFixed(2)) && pv.includes('₪' + (exp / 100).toFixed(2)), { call: us && us[1], ts, pv, exp });
  const last = await f.evaluate(() => { const c = [...document.querySelectorAll('.card h2')].find((h) => /נרשם – שלח הודעה/.test(h.textContent)); return !!c; });
  check('13 אחרי הרישום: כרטיס "נרשם – שלח הודעה ללקוח" (כמו בקובץ)', last);
  await go('log'); const nVoid = await f.evaluate(() => document.querySelectorAll('[data-a=voidL]').length);
  await f.click('[data-a=voidL] >> nth=0'); await page.waitForTimeout(700);
  check('14 ביטול ביומן → spVoid; השורה מסומנת "בוטל"', ST.calls.some(([n]) => n === 'spVoid') && await f.evaluate(() => document.querySelectorAll('.tag.bad').length) >= 1, { nVoid });
  await go('packs'); await f.selectOption('[data-own=p3]', 'c1'); await f.click('[data-a=chown][data-id=p3]'); await page.waitForTimeout(700);
  check('15 העברת חבילה → spAdj {to}', ST.calls.some(([n, d]) => n === 'spAdj' && d.p === 'p3' && d.to === 'c1'));
  await go('types'); await f.fill('#in_n', 'פריט בדיקה'); await f.fill('#in_p', '2.5'); await f.click('[data-a=addI]'); await page.waitForTimeout(900);
  const cs = ST.calls.filter(([n]) => n === 'spCfgSet').pop();
  check('16 הוספת פריט → spCfgSet עם כל הפריטים והסוגים (כולל papers)', cs && cs[1].items.some((i) => i.name === 'פריט בדיקה' && i.price === 2.5) && Array.isArray(cs[1].types.basic.papers) && cs[1].types.basic.papers.length === 9, cs && Object.keys(cs[1]));
  await go('cust'); await f.click('[data-a=plink] >> nth=0'); await page.waitForTimeout(700);
  check('17 קישור לאזור אישי → spLink make (קישור השרת)', ST.calls.some(([n, d]) => n === 'spLink' && d.op === 'make'));
  // ---------- 2.12.2026: מחיקה רכה ושחזור, תאריך רכישה, לוגו, שליחת דו"ח כקובץ ----------
  const dlg = []; page.on('dialog', (d) => { dlg.push(d.message()); d.accept().catch(() => {}); });
  await go('packs'); await f.fill('[data-pst=p1]', '2026-06-15'); await f.click('[data-a=chstart][data-id=p1]'); await page.waitForTimeout(800);
  const stc = ST.calls.filter(([n, d]) => n === 'spAdj' && d.start).pop();
  check('25 שינוי תאריך רכישה (מנהל) → spAdj {p,start} עם אישור; התוקף החדש מוצג', stc && stc[1].p === 'p1' && stc[1].start === '2026-06-15' && stc[1].reqId && /2031-06-15/.test(await f.evaluate(() => document.getElementById('app').innerText)) && dlg.some((m) => /תאריך הרכישה/.test(m)), stc);
  dlg.length = 0;
  await go('cust'); await f.click('[data-a=delC][data-id=c2]'); await page.waitForTimeout(800);
  check('26 מחיקת לקוח עם חבילות: אישור כפול → spCust del; הלקוח וחבילותיו מוסתרים', dlg.length === 2 && ST.c.c2.off === true && !(await f.evaluate(() => S.cust.some((c) => c.id === 'c2') || S.packs.some((p) => p.custId === 'c2'))) && ST.p.p2.bal === 30000, dlg);
  await go('bak'); await f.click('[data-a=undel][data-id=c2]'); await page.waitForTimeout(800);
  check('27 שחזור לקוח שנמחק → spCust undel; חוזר עם החבילה', ST.c.c2.off === false && await f.evaluate(() => S.packs.some((p) => p.custId === 'c2')));
  dlg.length = 0; const nC = Object.values(ST.c).filter((c) => !c.off).length;
  await go('bak'); await f.click('[data-a=wipe]'); await page.waitForTimeout(800);
  const da = ST.calls.filter(([n, d]) => n === 'spCust' && d.op === 'delAll').pop();
  check('18 "מחק את כל הלקוחות": אישור כפול → spCust delAll (מחיקה רכה); החבילות נשארות בשרת; רשימת שחזור', dlg.length === 2 && da && da[1].sure === 'all' && Object.values(ST.c).every((c) => c.off) && Object.keys(ST.p).length >= 4 && await f.evaluate(() => S.cust.length === 0 && !!document.querySelector('[data-a=undelAll]')), { dlg, n: nC });
  await f.click('[data-a=undelAll]'); await page.waitForTimeout(800);
  check('18ב שחזור כל הלקוחות שנמחקו יחד → spCust undel {batch}', Object.values(ST.c).filter((c) => !c.off).length === nC && await f.evaluate((n) => S.cust.length === n, nC));
  await go('types');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await f.setInputFiles('#lgf', { name: 'logo.png', mimeType: 'image/png', buffer: png }); await page.waitForTimeout(2500);
  const lg = await f.evaluate(() => ({ bg: document.querySelector('header .logo').style.background, card: /לוגו העסק/.test(document.getElementById('app').innerText) }));
  check('28 לוגו העסק (מנהל, לשונית ניהול) → spLogo set (PNG); הלוגו מוצג בכותרת במקום העיגול', ST.logo && ST.logo.type === 'image/png' && /blob:/.test(lg.bg) && lg.card, lg);
  await go('cust'); await f.click('[data-a=rep] >> nth=0'); await page.waitForTimeout(500);
  await page.evaluate(() => { window.__sh = null; window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: { writeFile: async (a) => ({ uri: 'file:///cache/' + a.path }) }, Share: { share: async (a) => { window.__sh = a; } } } }; });
  await f.click('[data-a=sendm]'); await page.waitForTimeout(6000);
  const sh = await page.evaluate(() => window.__sh);
  await page.evaluate(() => { delete window.Capacitor; }); await go('bak');
  check('29 שליחת דו"ח במייל בטלפון: ה-PDF משותף דרך חלון השיתוף (קובץ + טקסט), לא Gmail באתר', sh && Array.isArray(sh.files) && /\.pdf$/.test(sh.files[0]) && /דו״ח/.test(sh.title) && sh.text.length > 10, sh);
  const acct = await f.evaluate(() => document.getElementById('app').innerText.includes('התנתקות'));
  check('19 התנתקות זמינה (לשונית גיבוי)', acct);
  const back = { r1: await page.evaluate(() => goBack()), tab: await f.evaluate(() => tab) };
  check('20 כפתור "חזרה" בטלפון: חוזר ללשונית ראשי', back.r1 === true && back.tab === 'home', back);
  check('21 אין שגיאות JavaScript', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close(); await og.context().close();

  // ---------- 4. עובד עם הרשאת sp / בלי הרשאה / מנהל־על ----------
  ({ ctx, page } = await open('emp@x.co', 'emp')); f = await frameOf(page);
  check('22 עובד עם הרשאת sp: נכנס למסכי ספיישל פרינט', !!f);
  await ctx.close();
  ({ ctx, page } = await open('nop@x.co', 'nop')); await page.waitForTimeout(1200);
  const no = await page.evaluate(() => ({ on: document.getElementById('spapp').classList.contains('on'), t: document.getElementById('spmsg').innerText, fr: !!document.querySelector('#spapp iframe') }));
  check('23 עובד בלי הרשאת sp: "אין הרשאה" + התנתקות, בלי נתונים', no.on && /אין הרשאה/.test(no.t) && /התנתקות/.test(no.t) && !no.fr, no);
  await page.screenshot({ path: path.join(shots, '11-אין-הרשאה.png') });
  await ctx.close();
  ({ ctx, page } = await open('root@x.co', 'root')); await page.waitForTimeout(1500);
  const sa = await page.evaluate(() => { let s = {}; try { s = JSON.parse(localStorage.getItem('lp-sync') || '{}'); } catch (e) { /* */ } return { biz: s.bizId, t: document.getElementById('spmsg').innerText }; });
  check('24 מנהל־על בעסק בלי sp: עובר לבד לעסק היחיד עם sp', sa.biz === 'spb' || /עובר לעסק/.test(sa.t), sa);
  await ctx.close();

  await browser.close();
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log(fail ? `נכשלו ${fail}` : 'כל הבדיקות עברו');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
