'use strict';
// חד־פעמי (15.12.2026, באישור בעל העסק: "כן, תמלא בשרת"): מילוי הגדרות הקבלה של לארג' פעמי בשרת.
// אותה לוגיקה כמו posCfgSet (pos-cfg.js): S.patch בטרנזקציה, ver+1, שורה ב-poscfglog לכל מפתח (אפשר לבטל ממסך היומן).
// נוגע רק ב-4 המפתחות שב-lp-rcpt.json. נעצר אם הגדרות הקופה של העסק לא קיימות (שלא ייווצר מסמך במקום שגוי).
const admin = require('firebase-admin');
const path = require('node:path');
const S = require(path.join(process.env.REPO, 'firebase/functions/lib/pos-cfg-schema.js'));
const VALS = require('./lp-rcpt.json');
admin.initializeApp({ credential: admin.credential.cert(require(process.env.SA_FILE)) });
const db = admin.firestore();
const P = 'b/largpeami/';
const KEYS = ['rcptLogoImg', 'rcptHdr', 'rcptFooter', 'rcptCashier'];
const show = (c) => KEYS.map((k) => k + ' = ' + (c[k] == null ? '(ריק)' : k === 'rcptLogoImg' ? 'תמונה, ' + String(c[k]).length + ' תווים' : JSON.stringify(c[k]))).join('\n');
(async () => {
  if (Object.keys(VALS).sort().join() !== KEYS.slice().sort().join()) throw new Error('unexpected keys');
  const R = { main: db.doc(P + 'poscfg/main'), sa: db.doc(P + 'poscfg/sa') };
  const [m0, s0] = await db.getAll(R.main, R.sa);
  if (!m0.exists && !s0.exists) throw new Error('POS config of largpeami not found – stopping, nothing written');
  console.log('--- לפני ---\n' + show(S.eff({ sa: s0.data() || null, main: m0.data() || null }).cfg));
  let changed = [];
  await db.runTransaction(async (tx) => {
    const [m, s] = await tx.getAll(R.main, R.sa);
    const st = { main: m.exists ? m.data() : null, sa: s.exists ? s.data() : null, br: null };
    const res = S.patch(st, { scope: 'main', set: VALS }, 'sa');
    changed = res.changes.map((c) => c.k);
    if (!res.changes.length) return;
    if (res.sa) throw new Error('unexpected sa change');
    const now = Date.now();
    const ver = (st.main && Number.isInteger(st.main.ver) ? st.main.ver : 0) + 1;
    tx.set(R.main, Object.assign({}, res.main, { ver, upd: now, by: 'script' }));
    for (const c of res.changes) tx.set(db.collection(P + 'poscfglog').doc(), { key: c.k, old: c.old, new: c.new, had: c.old !== null, scope: 'main', by: 'script', role: 'sa', src: 'script', at: now, appr: 'owner-chat' });
    const sens = res.changes.filter((c) => c.sens).map((c) => c.k);
    if (sens.length) tx.set(db.collection(P + 'poslog').doc(), { act: 'cfg', keys: sens, by: 'script', role: 'sa', at: now });
  });
  console.log('שונו: ' + (changed.join(', ') || 'כלום (כבר היה זהה)'));
  const [m1, s1] = await db.getAll(R.main, R.sa);
  const after = S.eff({ sa: s1.data() || null, main: m1.data() || null }).cfg;
  console.log('--- אחרי ---\n' + show(after));
  for (const k of KEYS) if (JSON.stringify(after[k]) !== JSON.stringify(VALS[k])) throw new Error('mismatch after write: ' + k);
  console.log('OK');
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
