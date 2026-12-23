'use strict';
// בדיקה זמנית, לקריאה בלבד: GET בלבד מול Meta, קריאה בלבד מ-Firestore. הפלט מוצפן.
const crypto = require('node:crypto');
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const S = require('../firebase/functions/lib/sec-sens');
initializeApp({ credential: applicationDefault() });
const APP = '750650710649586', G = 'https://graph.facebook.com/v23.0/', K = (process.env.K || '').trim(), AS = (process.env.AS || '').trim();
const out = {};
let hide = [];
const clean = (x) => { let s = JSON.stringify(x === undefined ? null : x); for (const h of hide) if (h) s = s.split(h).join('<x>'); return JSON.parse(s.replace(/EAA[A-Za-z0-9]{10,}/g, '<tok>')); };
async function get(path, token, q) {
  const u = new URL(G + path); for (const [k, v] of Object.entries(q || {})) u.searchParams.set(k, v);
  try { const r = await fetch(u, { method: 'GET', headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(20000) }); const j = await r.json();
    if (j.error) { const e = j.error; return { err: [r.status, e.code, e.error_subcode, e.message, e.error_user_msg].filter(Boolean).join(' | ') }; } return j; } catch (e) { return { err: e.name }; }
}
async function fields(id, token, list) { const o = {}; for (const f of list) { const r = await get(id, token, { fields: f }); o[f] = r.err ? 'ERR ' + r.err : r[f] === undefined ? '(none)' : r[f]; } return o; }
(async () => {
  const db = getFirestore(), biz = await db.doc('b/largpeami').get();
  const pre = !biz.exists || biz.get('dataRoot') === 'legacy' ? '' : 'b/largpeami/';
  const [wa, tk, mb] = await Promise.all(['sec_cfg/wa', 'private/sec_wa_tok', 'sec_cfg/mbx'].map((p) => db.doc(pre + p).get()));
  const c = wa.data() || {};
  out.cfg = { exists: wa.exists, pnid: !!c.pnid, waba: !!c.waba, link: c.link || '', es: c.es ? { at: c.es.at, mode: c.es.mode } : null, tok: tk.exists, tokAt: tk.exists ? tk.get('at') : null, hs: mb.exists ? mb.get('hs') || null : null, esTpl: Object.values(c.esTpl || {}).map((x) => x.st) };
  const N = '1607504002437685', WB = '1745769743558798';
  out.cfg.isNew = c.pnid === N; out.cfg.num = String(c.num || '').slice(-4); out.cfg.stop = c.stop || null;
  const r = await db.doc('sec_route/' + N).get(); out.route = r.exists ? r.get('biz') : null;
  out.bizF = biz.exists ? { st: biz.get('status'), sec: (biz.get('features') || {}).secretary } : null;
  const cut = Date.now() - 3 * 3600000;
  for (const col of ['sec_in', 'wac', 'wam']) { const q = await db.collection(pre + col).get().catch((e) => ({ err: e.code })); out[col] = q.err ? q : { n: q.size, last: q.docs.filter((d) => d.updateTime.toMillis() > cut).map((d) => [d.updateTime.toDate().toISOString(), d.get('st') || '', d.get('type') || '', d.get('own') || '']).slice(-5) }; }
  const at = APP + '|' + AS; hide = [AS, K];
  const s = await get(APP + '/subscriptions', at); out.appSubs = s.err ? s : (s.data || []).filter((x) => x.object !== 'user').map((x) => [x.active, x.callback_url, (x.fields || []).map((f) => f.name + ':' + f.version)]);
  const sa = await get(WB + '/subscribed_apps', at); out.wabaApps = sa.err ? sa : (sa.data || []).map((x) => ({ ours: (x.whatsapp_business_api_data || {}).id === APP }));
  out.phone = await fields(N, at, ['status', 'platform_type', 'health_status']);
  out.vers = process.env.VERS; out.used = process.env.USED;
  const ut = (process.env.AT || '').trim(); hide.push(ut); out.at = { len: ut.length, looks: /^EAA/.test(ut) };
  if (/^EAA/.test(ut)) {
    const d = await get('debug_token', at, { input_token: ut }), x = d.data || {}; out.at.dbg = d.err ? d : { valid: x.is_valid, type: x.type, app: x.app_id === APP, exp: x.expires_at, scopes: x.scopes, g: (x.granular_scopes || []).map((g) => [g.scope, (g.target_ids || []).length, (g.target_ids || []).includes(WB)]), e: x.error && x.error.message };
    const sb = await get(WB + '/subscribed_apps', ut); out.wabaApps = sb.err ? sb : (sb.data || []).map((x) => ({ ours: (x.whatsapp_business_api_data || {}).id === APP, name: (x.whatsapp_business_api_data || {}).name, ov: x.override_callback_uri || null }));
    out.phone = await fields(N, ut, ['status', 'platform_type', 'account_mode', 'code_verification_status', 'name_status', 'webhook_configuration', 'health_status']);
  }
  out.logs = (process.env.LOGS || '').split('\n').slice(0, 60);
  const k = crypto.randomBytes(32), iv = crypto.randomBytes(12), ci = crypto.createCipheriv('aes-256-gcm', k, iv);
  const e = Buffer.concat([ci.update(JSON.stringify(clean(out))), ci.final(), ci.getAuthTag()]);
  console.log('RESULT ' + [crypto.publicEncrypt({ key: Buffer.from(process.env.PUB, 'base64').toString(), oaepHash: 'sha256' }, k), iv, e].map((b) => b.toString('base64')).join('.'));
})().catch((e) => { console.log('failed: ' + e.name + ' ' + (e.code || '')); process.exit(1); });
