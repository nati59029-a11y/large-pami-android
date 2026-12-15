'use strict';
// ב1 (14.12.2026): עזר לבדיקה site-align-cloud-guard.test.js – נטען עם node -r לפני scripts/site-align-cloud.js.
// מחליף את האסימון (firebase-admin/app) ואת fetch בתשובות קבועות, ורושם כל קריאה ל-MOCK_LOG (שורת JSON לכל קריאה). אין שום פנייה החוצה.
// MOCK_SECRETS: JSON {שם: קוד HTTP} לבדיקת קיום סוד (ברירת מחדל 200).
const fs = require('fs');
const Module = require('module');
const LOG = process.env.MOCK_LOG;
const SECRETS = JSON.parse(process.env.MOCK_SECRETS || '{}');
const log = (o) => { if (LOG) fs.appendFileSync(LOG, JSON.stringify(o) + '\n'); };

const orig = Module._load;
Module._load = function (req, parent, isMain) {
  const m = orig.apply(this, arguments);
  if (/firebase-admin[\\/]lib[\\/]app[\\/]index\.js$/.test(req)) {
    return Object.assign({}, m, { applicationDefault: () => ({ getAccessToken: async () => ({ access_token: 'mock-token' }) }) });
  }
  return m;
};

const reply = (status, j) => ({ status, json: async () => j });
global.fetch = async (url, opts = {}) => {
  const method = opts.method || 'GET';
  const u = String(url);
  log({ method, url: u });
  if (u.endsWith('/databases') && method === 'GET') {
    return reply(200, { databases: [
      { name: 'projects/x/databases/(default)', locationId: 'eur3', type: 'FIRESTORE_NATIVE', pointInTimeRecoveryEnablement: 'POINT_IN_TIME_RECOVERY_DISABLED' },
      { name: 'projects/x/databases/site', locationId: 'eur3', type: 'FIRESTORE_NATIVE' },
    ] });
  }
  if (u.includes(':runQuery')) {
    const doc = { document: { fields: { status: { stringValue: 'received' } } } };
    return reply(200, [doc, doc, doc]);
  }
  if (u.includes(':runAggregationQuery')) return reply(200, [{ result: { aggregateFields: { n: { integerValue: '7' } } } }]);
  if (u.includes('/backupSchedules')) return reply(200, { backupSchedules: [{ dailyRecurrence: {}, retention: '1209600s' }] });
  const sm = u.match(/\/secrets\/([A-Z0-9_]+)(\/versions\?|:addVersion)?/);
  if (sm && method === 'GET' && sm[2]) return reply(200, { versions: [{ name: 'projects/x/secrets/' + sm[1] + '/versions/4', state: 'ENABLED' }, { name: 'projects/x/secrets/' + sm[1] + '/versions/2', state: 'ENABLED' }] });
  if (sm && method === 'GET') { const c = SECRETS[sm[1]] || 200; return reply(c, c === 200 ? { name: sm[1] } : { error: {} }); }
  if (method === 'POST' && /\/secrets\?secretId=/.test(u)) return reply(200, {});
  if (sm && sm[2] === ':addVersion') return reply(200, {});
  if (/\/sites\/[a-z0-9-]+$/.test(u) && method === 'GET') return reply(200, { defaultUrl: 'https://x.web.app' });
  return reply(404, {});
};
