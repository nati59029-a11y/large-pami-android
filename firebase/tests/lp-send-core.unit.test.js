'use strict';
// שליחה כשהאפליקציה סגורה (22.12.2026): LpSendCore.java מול שרת מקומי מדומה. דורש javac (Java 17). הרצה: node --test tests/lp-send-core.unit.test.js
const test = require('node:test'); const assert = require('node:assert'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const { execFileSync, execFile } = require('child_process');
const SRC = path.join(__dirname, '../../app-source/android-plugin/LpSendCore.java');
const MAIN = `package com.largepami.finance;
import java.io.File; import java.util.*;
public class T { public static void main(String[] a) throws Exception {
  LpSendCore.ALLOWED = new String[]{a[1]}; LpSendCore c = new LpSendCore(new File(a[0])); String B = a[1];
  for (int n = 2; n < a.length; n++) { String x = a[n];
    if (x.equals("auth")) c.auth("w1", "R1", B + "/token?key=k");
    else if (x.equals("run")) { StringBuilder s = new StringBuilder(); boolean r = c.run(() -> false, id -> s.append(id).append(' ')); System.out.println("RUN " + r + " " + s.toString().trim()); }
    else if (x.equals("stop")) System.out.println("RUN " + c.run(() -> true, null));
    else if (x.equals("list")) for (LpSendCore.Item i : c.list()) System.out.println("ITEM " + i.id + "|" + i.st + "|" + i.msg + "|" + i.step + "|" + i.sig);
    else if (x.equals("clear")) c.clear();
    else if (x.startsWith("half:")) { c.begin(x.substring(5)); c.body(x.substring(5), 0, "{}"); }
    else if (x.equals("bad")) { c.begin("z"); c.body("z", 0, "{}"); try { c.commit("z", "w1", "s", Arrays.asList("POST\\t\\thttps://evil.example/x")); System.out.println("BAD accepted"); } catch (java.io.IOException e) { System.out.println("BAD refused"); } try { c.begin("../x"); System.out.println("BAD accepted"); } catch (java.io.IOException e) { System.out.println("BAD refused"); } }
    else { String[] p = x.split("~"); c.begin(p[0]); List<String> s = new ArrayList<>(); // id~uid~sig~METHOD,flags,path,body~...
      for (int k = 3; k < p.length; k++) { String[] q = p[k].split(",", 4); c.body(p[0], k - 3, q[3]); s.add(q[0] + "\\t" + q[1] + "\\t" + B + q[2]); }
      c.commit(p[0], p[1], p[2], s); } } } }`;
let tmp, cls;
test.before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lps-')); cls = path.join(tmp, 'c'); fs.mkdirSync(cls); const m = path.join(tmp, 'T.java'); fs.writeFileSync(m, MAIN); execFileSync('javac', ['-nowarn', '-d', cls, SRC, m], { stdio: 'pipe' }); });
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
async function env(h) {
  const log = []; const s = http.createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => {
    const m = q.headers['x-http-method-override'] || q.method; log.push([m, q.url, b, q.headers.authorization || '']);
    let a = h ? h(m, q.url, b, log) : null; if (a === 'drop') return q.socket.destroy();
    if (!a) a = /^\/token/.test(q.url) ? [200, { id_token: 'ID', refresh_token: 'R1' }] : [200, {}];
    r.writeHead(a[0], Object.assign({ 'Content-Type': 'application/json' }, a[2] || {})); r.end(JSON.stringify(a[1] || {})); }); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); s.unref(); const base = 'http://127.0.0.1:' + s.address().port, dir = fs.mkdtempSync(path.join(tmp, 'd-'));
  return { log, dir, close: () => s.close(), j: (...a) => new Promise((ok, no) => execFile('java', ['-cp', cls, 'com.largepami.finance.T', dir, base, ...a], { env: Object.assign({}, process.env, { LC_ALL: 'C.UTF-8' }) }, (e, o, se) => (e ? no(new Error(se)) : ok(o.trim().split('\n').map((l) => l.trim()))))) };
}
const sent = (e) => e.log.filter((x) => x[1] !== '/token?key=k').map((x) => x[0] + ' ' + x[1]);
const OB = 'ob-w1~w1~s1~POST,O,/chunks?documentId=w1_0,{"d":"אב"}~POST,TO,/inbox?documentId=w1,{"t":"__LP_NOW__"}';

test('נשלח לפי הסדר, עם הרשאה, זמן השרת ותוכן בעברית; ריצה נוספת לא שולחת שוב', async () => {
  const D = new Date(Date.now() + 3600e3); const e = await env((m, u) => (/^\/token/.test(u) ? [200, { id_token: 'ID' }, { Date: D.toUTCString() }] : null));
  const o = await e.j('auth', OB, 'run', 'run', 'list'); e.close();
  assert.deepEqual(sent(e), ['POST /chunks?documentId=w1_0', 'POST /inbox?documentId=w1']);
  assert.equal(e.log[1][2], '{"d":"אב"}'); assert.equal(e.log[1][3], 'Bearer ID');
  assert.ok(Math.abs(+JSON.parse(e.log[2][2]).t - D) < 60e3, 'הזמן לפי שעון השרת גם כשהשעון בטלפון לא נכון');
  assert.deepEqual(o, ['RUN false ob-w1', 'RUN false', 'ITEM ob-w1|done|id w1|2|s1']);
  assert.ok(!fs.readdirSync(path.join(e.dir, 'ob-w1')).some((f) => /body/.test(f)), 'הצילומים נמחקו אחרי השליחה');
});
test('החיבור נפל באמצע (גם אחרי סגירת התהליך): ממשיך מאותו שלב', async () => {
  let n = 0; const e = await env((m, u) => (/inbox/.test(u) && !n++ ? 'drop' : null));
  assert.deepEqual((await e.j('auth', OB, 'run')), ['RUN true']); assert.deepEqual(await e.j('run'), ['RUN false ob-w1']); e.close();
  assert.equal(sent(e).filter((x) => /chunks/.test(x)).length, 1);
});
test('503 – מנסה אחר כך; 409 – כבר קיים, הצלחה', async () => {
  let n = 0; const e = await env((m, u) => (/chunks/.test(u) ? (n++ ? [409] : [503]) : null));
  assert.deepEqual(await e.j('auth', OB, 'run', 'run'), ['RUN true', 'RUN false ob-w1']); e.close();
});
test('403 על מסמך שכבר נשלח (התשובה אבדה): ממשיך רק אם הוא שלי', async () => {
  for (const [ow, st] of [['w1', 'done'], ['w2', 'err']]) { const e = await env((m, u) => (m === 'POST' && /chunks/.test(u) ? [403] : m === 'GET' ? [200, { fields: { owner: { stringValue: ow } } }] : null));
    const o = await e.j('auth', OB, 'run', 'list'); e.close(); assert.match(o[1], new RegExp('\\|' + st + '\\|')); }
});
test('סירוב בפריט אחד לא עוצר את האחרים; שלב רך מדווח', async () => {
  const e = await env((m, u) => (/\/fb/.test(u) || /cashout/.test(u) ? [403] : null));
  const o = await e.j('auth', 'fb-a~w1~s~POST,,/fb?documentId=a,{}', OB + '~POST,TSU,/cashout?documentId=w1,{}', 'run', 'list'); e.close();
  assert.ok(o.some((x) => /^ITEM fb-a\|err\|403 0/.test(x))); assert.ok(o.some((x) => /^ITEM ob-w1\|done\|soft 403/.test(x)));
});
test('מסמך למנהל: עברו 15 דקות באמצע – מתחיל מחדש במזהה חדש; סירוב קבוע – נעצר', async () => {
  const MQ = 'mq-q1~w1~q1~POST,TU,/mq?documentId=__LP_ID__,{}~POST,ER,/mq/__LP_ID__/p?documentId=0,{}';
  let e = await env((m, u) => (/^\/mq\/q1\/p/.test(u) ? [m === 'GET' ? 404 : 403] : null)); let o = await e.j('auth', MQ, 'run', 'list'); e.close();
  assert.match(o[1], /mq-q1\|done\|id q1r/); assert.deepEqual(sent(e).slice(-2), ['POST /mq?documentId=q1r', 'POST /mq/q1r/p?documentId=0']);
  e = await env((m, u) => (/\/p/.test(u) ? [m === 'GET' ? 404 : 403] : null)); o = await e.j('auth', MQ, 'run', 'list'); e.close(); assert.match(o[1], /\|err\|/); assert.ok(e.log.length < 12);
});
test('עדכון (PATCH), כניסה שפגה, משתמש אחר, פריט חלקי, כתובת זרה ויציאה', async () => {
  let e = await env(); await e.j('auth', 'fb-b~w1~s~PATCH,,/fb/b,{}', 'half:fb-h', 'run'); assert.deepEqual(sent(e), ['PATCH /fb/b']); e.close();
  e = await env((m, u) => (/token/.test(u) ? [400, { error: { message: 'TOKEN_EXPIRED' } }] : null)); assert.deepEqual(await e.j('auth', OB, 'run', 'list'), ['RUN false', 'ITEM ob-w1|wait||0|s1']); assert.equal(sent(e).length, 0); e.close();
  e = await env(); assert.match((await e.j('auth', OB.replace('~w1~', '~w9~'), 'run', 'list'))[1], /\|err\|0 user/); assert.equal(e.log.length, 0); e.close();
  e = await env(); assert.deepEqual(await e.j('bad'), ['BAD refused', 'BAD refused']); e.close();
  e = await env(); assert.deepEqual(await e.j('auth', OB, 'stop', 'clear', 'run', 'list'), ['RUN true', 'RUN false']); assert.equal(e.log.length, 0); assert.ok(!fs.existsSync(path.join(e.dir, 'auth'))); e.close();
});
test('משימות: זמן שליחה, זמן יחסי ו"באיחור" לפי היעד', async () => {
  const e = await env(); const past = Date.now() - 5000, fut = Date.now() + 9e6;
  await e.j('auth', 'oq-tasks-a~w1~k1.k2~PATCH,T,/tasks/a?x=1,{"n":"__LP_NOW__","d":"__LP_NOW__+259200000__","l":"__LP_LATE:' + past + '__","m":"__LP_LATE:' + fut + '__"}', 'run'); e.close();
  const b = JSON.parse(e.log[1][2]); assert.ok(Math.abs(b.n - Date.now()) < 60e3); assert.equal(+b.d - +b.n, 259200000); assert.equal(b.l, '1'); assert.equal(b.m, '');
});
test('מחיקה (v2): בלי גוף, 404 = כבר נמחק', async () => {
  const e = await env((m) => (m === 'DELETE' ? [404] : null)); const o = await e.j('auth', 'oq-tasks-d~w1~k~PATCH,T,/tasks/d?x=1,{}~DELETE,T,/tasks/d/p/w1,', 'run', 'list'); e.close();
  assert.deepEqual(sent(e), ['PATCH /tasks/d?x=1', 'DELETE /tasks/d/p/w1']); assert.match(o[1], /\|done\|/);
});
