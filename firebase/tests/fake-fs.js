'use strict';
// Firestore קטן בזיכרון, לבדיקות יחידה בלי אמולטור (mbx.unit.test.js). תומך רק במה שהקוד הנבדק משתמש בו. טרנזקציות – אחת אחרי השנייה.
const { FieldValue } = require('../functions/node_modules/firebase-admin/lib/firestore');
const kind = (v) => (v && v.constructor && /Transform|Increment/.test(v.constructor.name) ? v.constructor.name : '');
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v) && !kind(v) && !Buffer.isBuffer(v);
const clone = (v) => (v === undefined ? undefined : structuredClone(v));
function put(t, k, v, merge) { const c = kind(v); if (/Delete/.test(c)) delete t[k]; else if (/Increment/.test(c)) t[k] = (t[k] || 0) + v.operand; else if (isObj(v)) { const o = merge && isObj(t[k]) ? t[k] : {}; t[k] = o; for (const [a, b] of Object.entries(v)) put(o, a, b, merge); } else t[k] = clone(v); }
function make() {
  const D = new Map(); let n = 0, chain = Promise.resolve();
  const snap = (r) => { const d = clone(D.get(r.path)); return { exists: !!d, id: r.id, ref: r, data: () => d, get: (f) => f.split('.').reduce((o, k) => (o == null ? undefined : o[k]), d) }; };
  const noUndef = (o) => { for (const [k, v] of Object.entries(o)) { if (v === undefined) throw new Error('undefined: ' + k); if (isObj(v)) noUndef(v); } };
  const doc = (path) => { const r = { path, id: path.split('/').pop(), get: async () => snap(r), set: async (v, o) => { noUndef(v); const m = o && o.merge, t = m ? clone(D.get(path)) || {} : {}; for (const [k, x] of Object.entries(v)) put(t, k, x, m); D.set(path, t); },
    create: async (v) => { if (D.has(path)) throw Object.assign(new Error('exists'), { code: 6 }); await r.set(v); if (F.onCreate) F.onCreate(path, v); },
    update: async (v) => { noUndef(v); const t = clone(D.get(path)); if (!t) throw Object.assign(new Error('missing ' + path), { code: 5 }); for (const [k, x] of Object.entries(v)) { const p = k.split('.'), l = p.pop(); let o = t; for (const q of p) o = o[q] = isObj(o[q]) ? o[q] : {}; put(o, l, x, false); } D.set(path, t); }, delete: async () => { D.delete(path); } }; return r; };
  const query = (path, q) => ({ select: () => query(path, q), where: (f, op, v) => query(path, Object.assign({}, q, { w: q.w.concat([[f, op, v]]) })), orderBy: (f, d) => query(path, Object.assign({}, q, { o: [f, d || 'asc'] })), limit: (x) => query(path, Object.assign({}, q, { l: x })), startAfter: (s) => query(path, Object.assign({}, q, { a: s.id })),
    doc: (id) => doc(path + '/' + (id || 'auto' + ++n)),
    get: async () => { const g = (s, f) => (f === '__name__' ? s.id : s.get(f)); let L = [...D.keys()].filter((k) => k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/')).map((k) => snap(doc(k)));
      const T = { '==': (a, b) => a === b, '>': (a, b) => a > b, '<': (a, b) => a < b, 'array-contains': (a, b) => Array.isArray(a) && a.includes(b), in: (a, b) => b.includes(a) };
      for (const [f, op, v] of q.w) L = L.filter((s) => g(s, f) !== undefined && T[op](g(s, f), v));
      if (q.o) { const [f, d] = q.o, m = d === 'desc' ? -1 : 1; L = L.filter((s) => g(s, f) !== undefined).sort((a, b) => (g(a, f) < g(b, f) ? -m : g(a, f) > g(b, f) ? m : 0)); } if (q.a) L = L.filter((s) => s.id > q.a); if (q.l) L = L.slice(0, q.l); return { docs: L, size: L.length, empty: !L.length }; } });
  const F = { D, doc, collection: (p) => query(p, { w: [] }), getAll: async (...r) => r.map(snap), batch: () => { const J = []; const b = { set: (r, v, o) => (J.push(() => r.set(v, o)), b), update: (r, v) => (J.push(() => r.update(v)), b), delete: (r) => (J.push(() => r.delete()), b), commit: async () => { for (const j of J) await j(); } }; return b; },
    runTransaction: (fn) => { const p = chain.then(async () => { const J = []; const tx = { get: (r) => r.get(), set: (r, v, o) => { J.push(() => r.set(v, o)); }, create: (r, v) => { J.push(() => r.create(v)); }, update: (r, v) => { J.push(() => r.update(v)); }, delete: (r) => { J.push(() => r.delete()); } }; const x = await fn(tx); for (const j of J) await j(); return x; }); chain = p.catch(() => {}); return p; } };
  return F;
}
module.exports = { make, FieldValue };
