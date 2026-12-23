'use strict';
// שרת דמה מקומי שמחליף את ה-Graph API של Meta (ווצאפ) בבדיקות (127.0.0.1:9795). אין שום פנייה ל-Meta.
// הפונקציות באמולטור פונות אליו, כי functions/.env.demo-largpeami מגדיר WA_GRAPH_BASE=http://127.0.0.1:9795.
// רושם כל בקשה (נתיב, כותרת Authorization, גוף). שליחה: POST /<ver>/<pnid>/messages. קובץ: GET /<ver>/<mediaId> ואז GET /file/<mediaId>.
const http = require('node:http');

const PORT = 9795;
const state = { requests: [], mode: 'ok', n: 0, files: {}, es: null };
// חיבור עצמי (Embedded Signup): codes { קוד: אסימון }, tokens { אסימון: { wabas:[...] } }, phones { pnid: { num, name, waba } }, tpls { waba: [{ name, status }] },
// flags: subFail / regFail / upFail – כשלון בשלב המתאים
const freshEs = () => ({ codes: {}, tokens: {}, phones: {}, tpls: {}, subFail: false, regFail: false, upFail: false, tplFail: false });
function reset() { state.requests = []; state.mode = 'ok'; state.n = 0; state.files = {}; state.es = freshEs(); }
reset();
const sends = () => state.requests.filter((r) => r.method === 'POST' && /\/messages$/.test(r.path));

// נתיבי Embedded Signup של Meta (דמה)
function esRoute(req, path, q, body, json) {
  const es = state.es, tokOf = () => (req.headers.authorization || '').replace(/^(Bearer|OAuth) /, '');
  let m;
  if (req.method === 'GET' && /\/oauth\/access_token$/.test(path) && q.grant_type === 'fb_exchange_token') {
    // הארכת אסימון (דמה): refreshFail – כשל; refreshTo – שדות לאסימון החדש (wabas / exp / valid)
    const old = es.tokens[q.fb_exchange_token];
    if (es.refreshFail || !old || !q.client_secret) return json(400, { error: { type: 'OAuthException', code: 190, message: 'cannot refresh' } }), true;
    const nt = 'EAAB-refreshed-' + (++state.n) + '-aaaaaaaaaaaaaaaaaaaa';
    es.tokens[nt] = Object.assign({ wabas: old.wabas.slice(), exp: Math.floor(Date.now() / 1000) + 60 * 86400 }, es.refreshTo || {});
    const reply = () => json(200, { access_token: nt, token_type: 'bearer', expires_in: 5184000 });
    if (es.onRefresh) { Promise.resolve(es.onRefresh()).then(reply, reply); return true; } // לבדיקת מרוץ: פעולה באמצע ההארכה
    return reply(), true;
  }
  if (req.method === 'GET' && /\/oauth\/access_token$/.test(path)) {
    const t = es.codes[q.code];
    return t && q.client_id && q.client_secret ? (json(200, { access_token: t, token_type: 'bearer' }), true) : (json(400, { error: { message: 'bad code' } }), true);
  }
  if (req.method === 'GET' && /\/debug_token$/.test(path)) {
    const t = es.tokens[q.input_token];
    if (!t || !/^\d+\|.+/.test(q.access_token || '')) return json(400, { error: { message: 'bad token' } }), true;
    // app: אפליקציה אחרת (null = בלי app_id); noValid: בלי is_valid
    const d = { app_id: t.app !== undefined ? t.app : q.access_token.split('|')[0], is_valid: t.valid !== false, expires_at: t.exp || 0, granular_scopes: [{ scope: 'whatsapp_business_management', target_ids: t.wabas }, { scope: 'whatsapp_business_messaging', target_ids: t.wabas }] };
    if (t.app === null) delete d.app_id;
    if (t.noValid) delete d.is_valid;
    return json(200, { data: d }), true;
  }
  if (req.method === 'POST' && (m = /^\/v\d+\.\d+\/(\d+)\/uploads$/.exec(path))) return es.upFail ? (json(500, { error: {} }), true) : (json(200, { id: 'upload:MOCK1' }), true);
  if (req.method === 'POST' && /^\/v\d+\.\d+\/upload:/.test(path)) return json(200, { h: '4::mock-handle' }), true;
  if (req.method === 'GET' && (m = /^\/v\d+\.\d+\/(\d+)\/phone_numbers$/.exec(path))) return json(200, { data: Object.entries(es.phones).filter(([, v]) => v.waba === m[1]).map(([id]) => ({ id })) }), true;
  if (req.method === 'DELETE' && /^\/v\d+\.\d+\/\d+\/subscribed_apps$/.test(path)) return json(200, { success: true }), true;
  if (req.method === 'POST' && /^\/v\d+\.\d+\/\d+\/subscribed_apps$/.test(path)) return es.subFail ? (json(400, { error: {} }), true) : (json(200, { success: true }), true);
  if (req.method === 'POST' && /^\/v\d+\.\d+\/\d+\/register$/.test(path)) return es.regFail ? (json(400, { error: {} }), true) : (json(200, { success: true }), true);
  if (/^\/v\d+\.\d+\/(\d+)\/message_templates$/.test(path)) {
    const waba = /\/(\d+)\/message_templates$/.exec(path)[1];
    if (es.tplFail) return json(500, { error: {} }), true;
    if (req.method === 'GET') return json(200, { data: (es.tpls[waba] || []).map((x) => ({ id: '9', name: x.name, status: x.status, language: 'he' })) }), true;
    if (req.method === 'POST') { (es.tpls[waba] = es.tpls[waba] || []).push({ name: body.name, status: 'PENDING', body }); return json(200, { id: 'T' + es.tpls[waba].length, status: 'PENDING', category: 'UTILITY' }), true; }
  }
  if (req.method === 'GET' && (m = /^\/v\d+\.\d+\/(\d+)$/.exec(path)) && es.phones[m[1]]) {
    const t = es.tokens[tokOf()];
    const ph = es.phones[m[1]];
    return t && t.wabas.includes(ph.waba) ? (json(200, { id: m[1], display_phone_number: ph.num, verified_name: ph.name || '', platform_type: ph.pt || 'CLOUD_API', is_on_biz_app: ph.biz !== false }), true) : (json(403, { error: { message: 'no access' } }), true);
  }
  return false;
}

let server = null;
function start() {
  if (server) return Promise.resolve();
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let body = null; try { body = raw ? JSON.parse(raw) : null; } catch (e) { body = raw; }
      const path = req.url.split('?')[0];
      state.requests.push({ method: req.method, path, query: Object.fromEntries(new URL(req.url, 'http://x').searchParams), auth: req.headers.authorization || '', body, at: Date.now() });
      const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (esRoute(req, path, state.requests[state.requests.length - 1].query, body, json)) return;
      if (req.method === 'POST' && /^\/v\d+\.\d+\/\d+\/messages$/.test(path)) {
        if (state.mode === 'fail') return json(500, { error: { message: 'mock failure', token: req.headers.authorization } });
        state.n++;
        return json(200, { messaging_product: 'whatsapp', contacts: [{ wa_id: body && body.to }], messages: [{ id: 'wamid.OUT' + state.n }] });
      }
      let m = /^\/v\d+\.\d+\/([A-Za-z0-9_-]+)$/.exec(path);
      if (req.method === 'GET' && m && state.files[m[1]]) {
        const f = state.files[m[1]];
        return json(200, { url: f.url || `http://127.0.0.1:${PORT}/file/${m[1]}`, mime_type: f.mime || 'audio/ogg; codecs=opus', file_size: f.size || f.data.length, id: m[1] });
      }
      m = /^\/file\/([A-Za-z0-9_-]+)$/.exec(path);
      if (req.method === 'GET' && m && state.files[m[1]]) { res.writeHead(200, { 'Content-Type': 'audio/ogg' }); return res.end(state.files[m[1]].data); }
      return json(404, { error: { message: 'not found' } });
    });
  });
  return new Promise((ok, no) => { server.once('error', no); server.listen(PORT, '127.0.0.1', ok); });
}
function stop() { if (!server) return Promise.resolve(); const s = server; server = null; return new Promise((ok) => s.close(ok)); }

module.exports = { start, stop, reset, state, sends, PORT };
