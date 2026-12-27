'use strict';
// זמני, קריאה בלבד: מצב האישור של התבניות (בקשת בעל הפרויקט 27.12.2026).
const crypto = require('node:crypto');
const WE = require('../../firebase/functions/lib/wa-es');
const APP = '750650710649586', WB = '1745769743558798', N = '1607504002437685';
const tok = (process.env.AT || '').trim(), out = { res: [] };
const clean = (s) => (tok ? s.split(tok).join('<x>') : s).replace(/EAA[A-Za-z0-9]{10,}/g, '<tok>');
const eOf = (r) => { const e = (r.j && r.j.error) || {}; return [r.status, e.code, e.error_subcode, e.message, e.error_user_title, e.error_user_msg]; };
(async () => {
  if (!/^EAA/.test(tok)) throw new Error('no-token');
  const ph = await WE.wabaPhones(tok, WB);
  if (!ph || !ph.includes(N)) throw new Error('wrong-account');
  const l = await WE.gcall('GET', WB + '/message_templates', { token: tok, query: { fields: 'name,status,category,rejected_reason,language', limit: 100 } });
  out.after = l.ok ? l.j.data.map((x) => [x.name, x.status, x.category, x.rejected_reason]) : eOf(l);
})().catch((e) => { out.err = e.message; }).finally(() => {
  const k = crypto.randomBytes(32), iv = crypto.randomBytes(12), ci = crypto.createCipheriv('aes-256-gcm', k, iv);
  const e = Buffer.concat([ci.update(clean(JSON.stringify(out))), ci.final(), ci.getAuthTag()]);
  console.log('RESULT ' + [crypto.publicEncrypt({ key: Buffer.from(process.env.PUB, 'base64').toString(), oaepHash: 'sha256' }, k), iv, e].map((b) => b.toString('base64')).join('.'));
});
