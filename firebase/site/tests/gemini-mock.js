'use strict';
// שרת דמה מקומי שמחליף את Gemini בבדיקות (127.0.0.1:9799). אין שום פנייה החוצה.
// הפונקציות באמולטור פונות אליו, כי functions/.env.demo-largpeami מגדיר GEMINI_API_BASE=http://127.0.0.1:9799.
// השרת רושם כל בקשה (מודל, מפתח, גוף), ומחזיר תשובה במבנה של Gemini (candidates[0].content.parts[]).

const http = require('node:http');

// GEMINI_MOCK_PORT – רק כששני סוכנים מריצים בדיקות במקביל (ואז גם GEMINI_API_BASE ב-functions/.env.local, שלא נכנס למאגר)
const PORT = Number(process.env.GEMINI_MOCK_PORT) || 9799;
const MODELS = [
  { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
  { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
  { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
  { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
];

// תשובות דמה – באותו מבנה JSON שההנחיות של האפליקציה מבקשות
const ANSWERS = {
  invoice: { document_type: 'invoice', supplier: 'ספק דמה בע"מ', number: '123456', date: '2026-10-28', total_before_vat: 100, vat_amount: 18, total_with_vat: 118 },
  product: { name: 'כוסות קרטון', details: 'תבניכל, 50 יחידות' },
  // === שלב 3.2 – התחלה === הצעה אחת למוצר שבהשראה, ואחת למוצר שלא קיים בה (השרת צריך לסנן אותו)
  table: { detections: [{ x: 0.42, y: 0.55, label: 'צלחת', productIds: ['insp-p1', 'not-in-insp'] }, { x: 0.7, y: 0.3, label: 'כוס', productIds: ['insp-p2'] }] },
  // === שלב 3.2 – סוף ===
  feedback: { invoice_number: '8247460', purchase_amount: '58.86', liked: 'שירות מעולה', improve: 'עוד קופות', name: 'כהן', phone: '0541234567', address: 'הרצל 12/3', ratings: { availability: 9, service: 10, cleanliness: 8, prices: 7, bakery: null, overall: 9 }, uncertain: ['phone'] },
};

// delayMs: כמה זמן שרת הדמה "חושב" לפני שהוא עונה לבקשת זיהוי (לבדיקת תקציב הזמן)
const state = { mode: 'ok', requests: [], listCalls: 0, split: false, fenced: false, delayMs: 0, listDelayMs: 0 };
// === שלב 3.7 – התחלה === הבדיקה קובעת מה "המודל" עונה – כולל תשובות אסורות בכוונה, כדי להוכיח שהסינון בשרת תופס
state.assistantReply = null;
Object.defineProperty(ANSWERS, 'assistant', { enumerable: true, get: () => state.assistantReply || { text: 'שלום, איך אפשר לעזור?', suggestions: [] } });
// === שלב 3.7 – סוף ===
function reset() { state.mode = 'ok'; state.requests = []; state.listCalls = 0; state.split = false; state.fenced = false; state.delayMs = 0; state.listDelayMs = 0; }

function kindOf(body) {
  // === שלב 3.7 – התחלה === עוזר הצ'אט (ASSISTANT_PROVIDER=mock): ההוראות ב-systemInstruction. התשובה – state.assistantReply
  const sys = (((body.systemInstruction || {}).parts || [])[0] || {}).text || '';
  if (sys.includes('העוזר האישי שלך')) return 'assistant';
  // === שלב 3.7 – סוף ===
  const t = (((body.contents || [])[0] || {}).parts || [])[0];
  const s = (t && t.text) || '';
  // === שלב 3.2 – התחלה === זיהוי מוצרים בצילום שולחן (recognizeTableProducts, RECOGNITION_PROVIDER=mock)
  if (s.includes('בתמונה שולחן ערוך')) return 'table';
  // === שלב 3.2 – סוף ===
  if (s.includes('חשבונית מס')) return 'invoice';
  if (s.includes('טופס משוב לקוחות')) return 'feedback';
  if (s.includes('בתמונה מוצר')) return 'product';
  return 'unknown';
}

// התשובה הגולמית שהשרת מחזיר לבקשה – נחשפת לבדיקה, כדי להשוות לתוצאה של הפונקציה
function rawAnswer(kind) {
  let text = JSON.stringify(ANSWERS[kind] || { ok: true });
  if (state.fenced) text = '```json\n' + text + '\n```';
  const parts = state.split ? [{ text: text.slice(0, 10) }, { text: text.slice(10) }] : [{ text }];
  return { candidates: [{ content: { parts, role: 'model' }, finishReason: 'STOP' }] };
}

let server = null;
function start() {
  if (server) return Promise.resolve();
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const key = req.headers['x-goog-api-key'] || '';
      res.on('error', () => { /* הלקוח ויתר וסגר את החיבור */ });
      const send0 = (code, obj) => { if (res.destroyed || res.writableEnded) return; res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      let send = send0;
      if (req.method === 'GET' && req.url.startsWith('/v1beta/models')) { state.listCalls++; return state.listDelayMs ? setTimeout(() => send0(200, { models: MODELS }), state.listDelayMs) : send(200, { models: MODELS }); }
      const m = /^\/v1beta\/models\/([^:]+):generateContent$/.exec(req.url);
      if (req.method !== 'POST' || !m) return send(404, { error: { message: 'not found' } });
      let body = {};
      try { body = JSON.parse(raw); } catch (e) { /* */ }
      const kind = kindOf(body);
      state.requests.push({ model: m[1], key, body, kind, at: Date.now() });
      // השרת קיבל את כל הבקשה – ואז מנתק את החיבור בלי לענות
      if (state.mode === 'hangup') { req.socket.destroy(); return; }
      // שגיאה 400 שהכותרות שלה מגיעות מיד, אבל הגוף שלה מגיע לאט (delayMs)
      if (state.mode === 'slowErrorBody') {
        res.writeHead(400, { 'Content-Type': 'application/json' }); res.write('{"error":');
        setTimeout(() => { if (!res.destroyed && !res.writableEnded) res.end('{"message":"bad request"}}'); }, state.delayMs);
        return;
      }
      if (state.delayMs) { const d = state.delayMs; send = (code, obj) => setTimeout(() => send0(code, obj), d); }
      if (state.mode === 'badkey') return send(400, { error: { message: 'API key not valid. Please pass a valid API key.' } });
      if (state.mode === 'quota') return send(429, { error: { message: 'quota' } });
      if (state.mode === 'overloaded') return send(503, { error: { message: 'overloaded' } });
      return send(200, rawAnswer(kind));
    });
  });
  return new Promise((ok, no) => { server.once('error', no); server.listen(PORT, '127.0.0.1', ok); });
}
function stop() { if (!server) return Promise.resolve(); const s = server; server = null; return new Promise((ok) => s.close(ok)); }

module.exports = { start, stop, reset, state, rawAnswer, ANSWERS, MODELS, PORT };
