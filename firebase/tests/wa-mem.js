'use strict';
// מסד נתונים בזיכרון לבדיקות יחידה (wa-ord, sec-help)
const path = require('path');
const { FieldValue } = require(require.resolve('firebase-admin/firestore', { paths: [path.join(__dirname, '..', 'functions')] }));
// ---------- מסד בזיכרון ----------
function memDb() {
  const D = new Map(); let auto = 0;
  const cl = (v) => (v === undefined ? undefined : structuredClone(v));
  const at = (o, p) => String(p).split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
  const isFV = (v) => v instanceof FieldValue;
  const put = (o, k, v) => { if (isFV(v)) { const n = v.constructor.name; if (/Delete/.test(n)) delete o[k]; else if (/ArrayUnion/.test(n)) { o[k] = o[k] || []; for (const e of v.elements) if (!o[k].some((x) => JSON.stringify(x) === JSON.stringify(e))) o[k].push(e); } else throw new Error('fv ' + n); } else o[k] = cl(v); };
  const merge = (o, v) => { for (const [k, x] of Object.entries(v)) { if (x && typeof x === 'object' && !Array.isArray(x) && !isFV(x)) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; merge(o[k], x); } else put(o, k, x); } };
  const snap = (ref) => { const d = cl(D.get(ref.path)); return { id: ref.id, ref, exists: d !== undefined, data: () => cl(d), get: (p) => cl(at(d, p)) }; };
  const W1 = {
    set: (r, v, o) => { if (o && o.mergeFields) { const c = cl(D.get(r.path)) || {}; for (const k of o.mergeFields) put(c, k, v[k]); D.set(r.path, c); return; } const c = o && o.merge ? cl(D.get(r.path)) || {} : {}; merge(c, v); D.set(r.path, c); },
    create: (r, v) => { if (D.has(r.path)) { const e = new Error('exists'); e.code = 6; throw e; } W1.set(r, v); },
    update: (r, v, ...more) => { if (!D.has(r.path)) { const e = new Error('no doc ' + r.path); e.code = 5; throw e; } const c = cl(D.get(r.path)); const E = typeof v === 'string' || (v && v.segments) ? [v, ...more].reduce((a, x, i, A) => (i % 2 ? a : a.concat([[x.segments ? x.segments.join('.') : x, A[i + 1]]])), []) : Object.entries(v); for (const [k, x] of E) { const ks = k.split('.'); let o = c; while (ks.length > 1) { const p = ks.shift(); o = o[p] = o[p] || {}; } put(o, ks[0], x); } D.set(r.path, c); },
    delete: (r) => D.delete(r.path),
  };
  const doc = (p) => { const s = p.split('/'), r = { path: p, id: s[s.length - 1], get: async () => snap(r), set: async (v, o) => W1.set(r, v, o), create: async (v) => W1.create(r, v), update: async (...a) => W1.update(r, ...a), delete: async () => W1.delete(r), collection: (c) => coll(p + '/' + c) }; r.parent = { get parent() { return s.length > 2 ? doc(s.slice(0, -2).join('/')) : null; } }; return r; };
  function coll(p, fs, lim, ord) {
    fs = fs || [];
    const q = { path: p, doc: (id) => doc(p + '/' + (id || 'auto' + (++auto))), where: (f, o, v) => coll(p, fs.concat([[f, o, v]]), lim, ord), limit: (n) => coll(p, fs, n, ord), orderBy: (f, d) => coll(p, fs, lim, [f, d]), select: () => q,
      get: async () => { const n = p.split('/').length + 1; let L = [...D.keys()].filter((k) => k.startsWith(p + '/') && k.split('/').length === n).map((k) => snap(doc(k)));
        for (const [f, o, v] of fs) L = L.filter((s) => { const x = s.get(f); return o === '==' ? x === v : o === 'in' ? v.includes(x) : o === 'array-contains' ? Array.isArray(x) && x.includes(v) : o === '<' ? x < v : o === '>=' ? x >= v : o === '>' ? x > v : false; });
        if (ord) L.sort((a, b) => (ord[1] === 'desc' ? -1 : 1) * ((a.get(ord[0]) || 0) - (b.get(ord[0]) || 0)));
        if (lim) L = L.slice(0, lim); return { docs: L, size: L.length, empty: !L.length, forEach: (g) => L.forEach(g) }; } };
    q.add = async (v) => { const r = q.doc(); W1.set(r, v); return r; };
    return q;
  }
  let chain = Promise.resolve();
  const db = { D, doc, collection: (p) => coll(p), getAll: async (...r) => r.map(snap),
    batch: () => { const ops = []; const b = { commit: async () => ops.forEach((f) => f()) }; for (const k of Object.keys(W1)) b[k] = (...a) => { ops.push(() => W1[k](...a)); return b; }; return b; },
    runTransaction: (fn) => { const run = chain.then(async () => { const ops = [], tx = { get: async (r) => (r.id && r.path && r.collection ? snap(r) : r.get()), getAll: async (...r) => r.map(snap) }; for (const k of Object.keys(W1)) tx[k] = (...a) => { ops.push(() => W1[k](...a)); return tx; }; const v = await fn(tx); ops.forEach((f) => f()); return v; }); chain = run.catch(() => {}); return run; } };
  return db;
}
module.exports = { memDb };
