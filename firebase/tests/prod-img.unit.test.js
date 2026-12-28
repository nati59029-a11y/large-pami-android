'use strict';
// תמונות מוצר: העלאה, ראשית, הסרה, גבולות
const test = require('node:test'), assert = require('node:assert'), path = require('path');
const F = (p) => require(path.join(__dirname, '..', 'functions', p));
const T = F('lib/tenant'), O = F('orders')._core, C = F('prod-img')._core, sharp = F('node_modules/sharp');
const jpg = (c, w = 900) => sharp({ create: { width: w, height: 600, channels: 3, background: c } }).jpeg().toBuffer().then((b) => b.toString('base64'));
async function run(fn) {
  const D = { p1: { name: 'כוס', price: 5, al: ['ספל'] } }, files = new Map(), w0 = O.who, t0 = T.tdb;
  const ref = (id) => ({ id, get: async () => ({ exists: !!D[id], data: () => D[id] }) });
  T.tdb = () => ({ doc: (p) => ref(p.split('/')[1]), runTransaction: async (f) => f({ get: (r) => r.get(), update: (r, v) => Object.assign(D[r.id], v) }) });
  O.who = async () => ({ uid: 'u', bizId: 'b1' });
  const bucket = { file: (p) => ({ save: async (b) => files.set(p, b), delete: async () => files.delete(p) }) };
  try { await fn((d) => C.prodImg({ data: d }, { bucket }), D, files); } finally { O.who = w0; T.tdb = t0; }
}
test('הוספה, כפולה, ראשית והסרה – המוצר עצמו לא משתנה', () => run(async (call, D, files) => {
  const a = await call({ op: 'add', pid: 'p1', b64: await jpg('red') }), b = await call({ op: 'add', pid: 'p1', b64: await jpg('blue', 300) });
  assert.equal(b.im.length, 2); assert.equal(files.size, 4); assert.equal(D.p1.name, 'כוס'); assert.deepEqual(D.p1.al, ['ספל']);
  const m = await sharp(files.get('products/app/b1/p1/' + b.id + '.jpg')).metadata(); assert.ok(Math.max(m.width, m.height) >= 500); assert.equal(m.format, 'jpeg');
  assert.deepEqual((await call({ op: 'add', pid: 'p1', b64: await jpg('red') })).im, [a.id, b.id]);
  assert.deepEqual((await call({ op: 'main', pid: 'p1', id: b.id })).im, [b.id, a.id]);
  assert.deepEqual((await call({ op: 'del', pid: 'p1', id: b.id })).im, [a.id]); assert.equal(files.size, 2);
}));
test('עד 5 תמונות, קובץ שאינו תמונה ומוצר שלא קיים – נדחים', () => run(async (call) => {
  for (const c of ['red', 'blue', 'green', 'black', 'white']) await call({ op: 'add', pid: 'p1', b64: await jpg(c) });
  await assert.rejects(async () => call({ op: 'add', pid: 'p1', b64: await jpg('yellow') }), /עד 5/);
  await assert.rejects(() => call({ op: 'add', pid: 'p1', b64: Buffer.from('<svg/>').toString('base64') }), /לא נפתחה|עד 5/);
  await assert.rejects(async () => call({ op: 'add', pid: 'zz', b64: await jpg('red') }), /לא נמצא/);
  await assert.rejects(() => call({ op: 'del', pid: 'p1', id: '../x' }), /לא מוכרת/);
}));

// 28.12.2026: "מחק" ברשימת התמחור הפעיל את "הסרה" של תמונת מוצר ("מוצר לא תקין"), כי לשני הכפתורים היה אותו שם (piDel, piSkip)
test('שמות הפעולות של תמונות המוצרים לא דורסים פעולה של מסך אחר', () => {
  const fs = require('fs'), www = path.join(__dirname, '..', '..', 'app-source', 'www');
  const names = (f) => [...fs.readFileSync(path.join(www, f), 'utf8').matchAll(/\bACT\.(\w+)\s*=(?!=)/g)].map((m) => m[1]);
  const mine = new Set(names('prod-img.js')); assert.ok(mine.size > 3);
  for (const f of fs.readdirSync(www).filter((x) => /\.(js|html)$/.test(x) && x !== 'prod-img.js')) assert.deepStrictEqual(names(f).filter((n) => mine.has(n)), [], f);
});
