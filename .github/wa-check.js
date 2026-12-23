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
  if (c.pnid) { const r = await db.doc('sec_route/' + c.pnid).get(); out.cfg.route = r.exists && r.get('biz') === 'largpeami'; }
  const o = tk.exists ? S.open(K, 'largpeami', 'private/sec_wa_tok', tk.get('box')) : null, tok = o && o.at;
  out.tokOpen = !!tok; hide = [tok, AS, K, c.num, String(c.num || '').replace(/\D/g, '')];
  if (AS) {
    const at = APP + '|' + AS, s = await get(APP + '/subscriptions', at);
    out.appSubs = s.err ? s : (s.data || []).map((x) => ({ object: x.object, active: x.active, url: x.callback_url, fields: (x.fields || []).map((f) => f.name) }));
    out.app = await fields(APP, at, ['app_type', 'category', 'privacy_policy_url', 'restrictions']);
    if (tok) { const d = await get('debug_token', at, { input_token: tok }); const x = d.data || {}; out.debug = d.err ? d : { valid: x.is_valid, type: x.type, app: x.app_id === APP, exp: x.expires_at, dataExp: x.data_access_expires_at, scopes: x.scopes, wabaMatch: (x.granular_scopes || []).map((g) => [g.scope, (g.target_ids || []).length, (g.target_ids || []).includes(c.waba)]), error: x.error && x.error.message }; }
  }
  if (tok && c.pnid) out.phone = await fields(c.pnid, tok, ['status', 'platform_type', 'is_on_biz_app', 'account_mode', 'code_verification_status', 'name_status', 'quality_rating', 'health_status', 'webhook_configuration', 'throughput', 'last_onboarded_time']);
  if (tok && c.waba) {
    out.waba = await fields(c.waba, tok, ['status', 'account_review_status', 'business_verification_status', 'ownership_type', 'health_status', 'primary_funding_id', 'currency', 'country']);
    if (typeof out.waba.primary_funding_id === 'string' && /^\d+$/.test(out.waba.primary_funding_id)) out.waba.primary_funding_id = 'exists';
    const sa = await get(c.waba + '/subscribed_apps', tok); out.wabaApps = sa.err ? sa : (sa.data || []).map((x) => ({ ours: (x.whatsapp_business_api_data || {}).id === APP, name: (x.whatsapp_business_api_data || {}).name, override: x.override_callback_uri || null }));
    const ph = await get(c.waba + '/phone_numbers', tok, { fields: 'id,status,platform_type,is_on_biz_app' }); out.wabaPhones = ph.err ? ph : (ph.data || []).map((x) => ({ same: x.id === c.pnid, status: x.status, pt: x.platform_type, biz: x.is_on_biz_app }));
  }
  const k = crypto.randomBytes(32), iv = crypto.randomBytes(12), ci = crypto.createCipheriv('aes-256-gcm', k, iv);
  const e = Buffer.concat([ci.update(JSON.stringify(clean(out))), ci.final(), ci.getAuthTag()]);
  console.log('RESULT ' + [crypto.publicEncrypt({ key: Buffer.from(process.env.PUB, 'base64').toString(), oaepHash: 'sha256' }, k), iv, e].map((b) => b.toString('base64')).join('.'));
})().catch((e) => { console.log('failed: ' + e.name + ' ' + (e.code || '')); process.exit(1); });
