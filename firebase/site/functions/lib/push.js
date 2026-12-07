'use strict';
// שלב 2.5: הודעות Push לצוות (אפיון פרקים 6.3, 7.3). Push = הודעה שקופצת בטלפון גם כשהאפליקציה סגורה.
// הספק נקבע ב-PUSH_PROVIDER:
//   log         – "דמה": ההודעה נכתבת ליומן מקומי (large-pami-push.log בתיקייה הזמנית של המחשב), ולא נשלחת לאף טלפון.
//                 מסרב לרוץ בפרויקט largpeami וב-SITE_ENV=prod (אותו כלל כמו יומן המיילים, mail.js).
//   none / ריק  – לא נשלח כלום ({ sent: false, reason: 'no-provider' }).
//   כל ערך אחר  – מקום שמור לספק אמיתי (FCM דרך firebase-admin). לא מחובר בשלב הזה: { sent: false, reason: 'provider-not-connected' }.
// גוף ההודעה: טקסט כללי בלבד ("הזמנה חדשה #1234"). בלי שם, כתובת, טלפון או מייל של לקוח (מסך נעול).
// כהגנה נוספת, טקסט שנראה כמו מייל או מספר טלפון לא נשלח בכלל (reason: 'pii-blocked').

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/
const { logProviderAllowed } = require('./mail');

const LOG_FILE = path.join(os.tmpdir(), 'large-pami-push.log');
const NOT_CONNECTED = 'ספק Push לא מחובר';

function pushProvider() { return process.env.PUSH_PROVIDER || ''; }
// מצב הספק, בלי לשלוח: { ok: true } או { ok: false, result }
function pushProviderState() {
  const provider = pushProvider();
  if (provider === 'log') return logProviderAllowed() ? { ok: true, provider } : { ok: false, result: { sent: false, provider, reason: 'log-not-allowed-here' } };
  if (provider === '' || provider === 'none') return { ok: false, result: { sent: false, provider: provider || 'none', reason: 'no-provider' } };
  return { ok: false, result: { sent: false, provider, reason: 'provider-not-connected', error: NOT_CONNECTED } };
}

// מייל, או מספר טלפון ישראלי (050-1234567, 0501234567, 02-6737071, +972...). מספר הזמנה (DDMMYY-NNNN) עובר.
const PII_RE = [/@/, /(?:^|\D)(?:\+?972-?|0)(?:5\d|[2-489])-?\d{7}(?!\d)/];
function looksPersonal(s) { return typeof s === 'string' && PII_RE.some((re) => re.test(s)); }

// מי מקבל: 'manager' – כל מי שב-admins; 'staff' – המנהלים וכל עובד פעיל. מחזיר מספר נמענים ומספר טלפונים רשומים.
async function recipients(db, audience) {
  const admins = await db.collection('admins').get();
  const uids = new Set(admins.docs.map((d) => d.id));
  if (audience === 'staff') {
    const st = await db.collection('staff').where('active', '==', true).get();
    for (const d of st.docs) uids.add(d.id);
  }
  const list = [...uids];
  const snaps = list.length ? await db.getAll(...list.map((u) => db.doc('staff/' + u))) : [];
  const tokens = snaps.reduce((n, s) => n + (s.exists && Array.isArray(s.get('pushTokens')) ? s.get('pushTokens').length : 0), 0);
  return { users: list.length, tokens };
}

// push: { audience: 'manager' | 'staff', kind, title, body, data?: { אפשרויות / מזהים כלליים }, isDemo? }
// opts: { db?, at? }. מחזיר { sent, provider, reason?, recipients }
async function sendPush(push, opts) {
  const o = opts || {};
  const p = push || {};
  if (!['manager', 'staff'].includes(p.audience) || typeof p.kind !== 'string' || typeof p.title !== 'string' || typeof p.body !== 'string') {
    return { sent: false, reason: 'bad-push' };
  }
  const dataText = p.data ? JSON.stringify(p.data) : '';
  if (looksPersonal(p.title) || looksPersonal(p.body) || looksPersonal(dataText)) return { sent: false, reason: 'pii-blocked' };
  const st = pushProviderState();
  if (!st.ok) return st.result;
  const db = o.db || getFirestore();
  const r = await recipients(db, p.audience);
  const line = JSON.stringify(Object.assign({
    at: o.at || new Date().toISOString(), provider: st.provider, audience: p.audience, kind: p.kind, title: p.title, body: p.body,
    data: p.data || null, recipients: r.users, tokens: r.tokens,
  }, p.isDemo ? { isDemo: true } : {})) + '\n';
  await fs.promises.appendFile(LOG_FILE, line, { mode: 0o600 });
  return { sent: true, provider: st.provider, recipients: r.users };
}

module.exports = { sendPush, pushProviderState, looksPersonal, LOG_FILE, NOT_CONNECTED };
