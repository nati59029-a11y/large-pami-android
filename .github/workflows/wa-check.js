'use strict';
// בדיקה זמנית, לקריאה בלבד: GET בלבד מול Meta, קריאה בלבד מ-Firestore. הפלט מוצפן.
const crypto = require('node:crypto');
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const S = require('../../firebase/functions/lib/sec-sens');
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
  out.cfg.isNew = c.pnid === N; out.cfg.wabaNew = c.waba === WB; out.cfg.num = String(c.num || '').slice(-4); out.cfg.stop = c.stop ? { on: c.stop.on, auto: c.stop.auto, why: c.stop.why } : null;
  const rs = await db.collection('sec_route').get(); out.routes = rs.docs.map((d) => [d.id === N ? 'new' : d.id === c.pnid ? 'cfg' : d.id.slice(-4), d.get('biz') === 'largpeami']);
  out.bizF = biz.exists ? { st: biz.get('status'), sec: (biz.get('features') || {}).secretary } : null;
  // ספירה וזמנים בלבד: select לא מביא את תוכן ההודעות או את השולח
  for (const col of ['sec_in', 'wac', 'wam']) { const n = await db.collection(pre + col).count().get().catch((e) => ({ err: e.code })); const q = await db.collection(pre + col).select('rt', 't', 'st', 'type', 'ch', 'pnid').get().catch((e) => ({ err: e.code }));
    out[col] = q.err ? q : { n: n.err || n.data().count, last: q.docs.filter((d) => !d.get('ch') || d.get('ch') === 'wa').sort((x, y) => y.updateTime.toMillis() - x.updateTime.toMillis()).slice(0, 5).map((d) => [d.updateTime.toDate().toISOString(), d.get('st') || '', d.get('type') || '', d.get('pnid') === N ? 'new' : d.get('pnid') ? 'other' : '']) }; }
  const at = APP + '|' + AS; hide = [AS, K];
  const o = tk.exists ? S.open(K, 'largpeami', 'private/sec_wa_tok', tk.get('box')) : null, bt = (o && o.at) || '', ut = (process.env.AT || '').trim();
  hide.push(ut, bt, String(c.num || ''));
  const s = await get(APP + '/subscriptions', at); out.appSubs = s.err ? s : (s.data || []).map((x) => [x.object, x.active, x.callback_url, (x.fields || []).map((f) => f.name)]);
  out.app = await fields(APP, at, ['name', 'category', 'privacy_policy_url', 'restrictions', 'app_type']);
  out.t = {};
  for (const [nm, t] of [['biz', bt], ['global', ut]]) {
    const z = out.t[nm] = { len: t.length, looks: /^EAA/.test(t) }; if (!z.looks) continue;
    const d = await get('debug_token', at, { input_token: t }), x = d.data || {}; z.dbg = d.err ? d : { valid: x.is_valid, type: x.type, app: x.app_id === APP, exp: x.expires_at, scopes: x.scopes, g: (x.granular_scopes || []).map((g) => [g.scope, (g.target_ids || []).length, (g.target_ids || []).includes(WB)]), e: x.error && x.error.message };
    const sb = await get(WB + '/subscribed_apps', t); z.wabaApps = sb.err ? sb : (sb.data || []).map((y) => ({ ours: (y.whatsapp_business_api_data || {}).id === APP, name: (y.whatsapp_business_api_data || {}).name, ov: y.override_callback_uri || null }));
    z.waba = await fields(WB, t, ['name', 'status', 'account_review_status', 'business_verification_status', 'ownership_type', 'health_status']);
    const ph = await get(WB + '/phone_numbers', t, { fields: 'id,status,platform_type,code_verification_status,display_phone_number' }); z.phones = ph.err ? ph : (ph.data || []).map((y) => [y.id === N ? 'new' : y.id === c.pnid ? 'cfg' : 'other', y.status, y.platform_type, y.code_verification_status, String(y.display_phone_number || '').slice(-4)]);
    z.phone = await fields(N, t, ['status', 'platform_type', 'is_on_biz_app', 'account_mode', 'code_verification_status', 'name_status', 'webhook_configuration', 'health_status']);
    if (c.pnid && c.pnid !== N) z.cfgPhone = await fields(c.pnid, t, ['status', 'platform_type', 'is_on_biz_app', 'health_status']);
  }
  // אושר על ידי בעל הפרויקט 27.12.2026: קישור חשבון הווצאפ לאפליקציה, רק אם כל התנאים מתקיימים
  const g = out.t.global, dg = g.dbg || {}, okT = g.looks && dg.valid === true && dg.app === true && ['whatsapp_business_management', 'whatsapp_business_messaging'].every((x) => (dg.scopes || []).includes(x)) && Array.isArray(g.phones) && g.phones.some((x) => x[0] === 'new');
  out.gate = okT;
  if (okT) {
    if (Array.isArray(g.wabaApps) && g.wabaApps.some((x) => x.ours)) out.sub = 'already';
    else { const r = await fetch(G + WB + '/subscribed_apps', { method: 'POST', headers: { Authorization: 'Bearer ' + ut }, signal: AbortSignal.timeout(20000) }); const j = await r.json().catch(() => ({})); out.sub = [r.status, j.success, j.error && [j.error.code, j.error.error_subcode, j.error.message]]; }
    const a = await get(WB + '/subscribed_apps', ut); out.subAfter = a.err ? a : (a.data || []).map((y) => ({ ours: (y.whatsapp_business_api_data || {}).id === APP }));
  }
  out.vers = process.env.VERS; out.used = process.env.USED; out.logs = (process.env.LOGS || '').split('\n').slice(0, 60);
  const k = crypto.randomBytes(32), iv = crypto.randomBytes(12), ci = crypto.createCipheriv('aes-256-gcm', k, iv);
  const e = Buffer.concat([ci.update(JSON.stringify(clean(out))), ci.final(), ci.getAuthTag()]);
  console.log('RESULT ' + [crypto.publicEncrypt({ key: Buffer.from(process.env.PUB, 'base64').toString(), oaepHash: 'sha256' }, k), iv, e].map((b) => b.toString('base64')).join('.'));
})().catch((e) => { console.log('failed: ' + e.name + ' ' + (e.code || '')); process.exit(1); });
