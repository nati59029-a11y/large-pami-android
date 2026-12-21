'use strict';
// 21.12.2026 – אליאקספרס סבב 1 שלב A: מסך התשלום בתוך האפליקציה (android-plugin/ShopBrowserPlugin.java + www/aex-browser.js).
//   בדיקה סטטית מהירה של האבטחה בקוד ה-Java, הרישום ב-patch-android.sh, ובדיקת התנהגות של העטיפה ב-JS (בלי אמולטור ובלי דפדפן).
// שימוש: node --test tests/aex-browser.unit.test.js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', '..', 'app-source');
const rd = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const JAVA_RAW = rd('android-plugin/ShopBrowserPlugin.java');
const JAVA = JAVA_RAW.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n"]*$/gm, ''); // בלי הערות
const PATCH = rd('scripts/patch-android.sh');
const JS = rd('www/aex-browser.js');
const count = (s, x) => s.split(x).length - 1;
const cleanupBody = JAVA.slice(JAVA.indexOf('private void cleanup()'), JAVA.indexOf('protected void handleOnDestroy()'));

describe('ShopBrowserPlugin.java – אבטחה', () => {
  it('בלי גשר JS, בלי קבצים, בלי תוכן מעורב, בלי שמירת טפסים, מוחרג מ-Autofill', () => {
    assert.equal(JAVA.includes('addJavascriptInterface'), false);
    for (const x of ['setAllowFileAccess(false)', 'setAllowContentAccess(false)', 'setAllowFileAccessFromFileURLs(false)',
      'setAllowUniversalAccessFromFileURLs(false)', 'MIXED_CONTENT_NEVER_ALLOW', 'setSaveFormData(false)',
      'setSupportMultipleWindows(false)', 'IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS', 'FLAG_SECURE', 'setGeolocationEnabled(false)']) {
      assert.ok(JAVA.includes(x), x);
    }
    assert.equal(JAVA.includes('setDownloadListener'), false);
  });
  it('רק https: nav חוסם כל סכמה אחרת, ו-open דוחה כתובת שאינה של אליאקספרס', () => {
    assert.match(JAVA, /shouldOverrideUrlLoading\(WebView view, WebResourceRequest request\)[\s\S]{0,200}return block\(/);
    assert.match(JAVA, /static int nav\([^)]*\) \{\s*if \(!"https"\.equalsIgnoreCase\(scheme\)[^\n]*return BLOCK;/);
    assert.match(JAVA, /if \(!isHttps\(u\) \|\| !allowed\(u\.getHost\(\)\)\) \{[^}]*call\.reject\("bad url"\)/);
  });
  it('logout: כל הדומיינים המותרים + הדפים שנפתחו, אחסון ומטמון, ומחזיר כמה נמחק/נשאר', () => {
    const lo = JAVA.slice(JAVA.indexOf('public void logout('), JAVA.indexOf('private java.util.Set<String> logoutUrls()'));
    for (const x of ['logoutUrls()', 'deleteOrigin', 'clearCache(true)', 'r.put("n"', 'r.put("left"', 'parentDomains(host)']) assert.ok(lo.includes(x), x);
    assert.match(JAVA, /for \(String a : ALLOWED\) for \(String sub : LOGOUT_SUBS\)/);
    assert.match(JAVA, /r\.addAll\(pages\(\)\)/);
    assert.match(JAVA, /if \(ok\) track\(u\);/);
  });
  it('בסגירה העוגיות לא נמחקות (ההתחברות נשמרת), רק flush; המחיקה רק ב-logout', () => {
    assert.ok(cleanupBody.length > 50);
    assert.ok(cleanupBody.includes('flush()'));
    for (const x of ['removeAllCookies', 'removeSessionCookies', 'setCookie', 'deleteOrigin', 'deleteAllData']) assert.equal(cleanupBody.includes(x), false, x);
    assert.equal(JAVA.includes('removeAllCookies'), false); // לא נוגעים בעוגיות של האפליקציה עצמה
  });
  it('כותרת "תשלום – אליאקספרס" ואירוע order', () => {
    assert.ok(JAVA.includes('"תשלום – אליאקספרס"'));
    assert.ok(JAVA.includes('notifyListeners("order"'));
  });
  it('רשימות הדומיינים ותבנית דף התשלום זהות ב-Java וב-JS, ורק אליאקספרס / עליפיי / התחברות עליבאבא', () => {
    const jl = (n) => JAVA.match(new RegExp('static final String\\[\\] ' + n + ' = \\{([\\s\\S]*?)\\};'))[1].match(/"([^"]+)"/g).map((x) => x.slice(1, -1));
    const sl = (n) => JS.match(new RegExp('const ' + n + '=\\[([^\\]]*)\\]'))[1].match(/'([^']+)'/g).map((x) => x.slice(1, -1));
    assert.deepEqual(jl('ALLOWED'), ['aliexpress.com', 'aliexpress.us', 'aliexpress.ru', 'alipay.com', 'alipayplus.com']);
    assert.deepEqual(sl('HOSTS'), jl('ALLOWED'));
    assert.deepEqual(jl('ALLOWED_EXACT'), ['login.alibaba.com', 'passport.alibaba.com']);
    assert.deepEqual(sl('EXACT'), jl('ALLOWED_EXACT'));
    assert.equal(JS.match(/const PAY_RE='([^']+)'/)[1], JAVA.match(/static final String PAY_RE = "([^"]+)"/)[1]);
    for (const x of ['aliyuncs', 'aliyun.com', 'alicdn', 'mmstat', 'taobao']) assert.equal(JAVA.includes(x) || JS.includes(x), false, x);
  });
  it('הניווט עובר דרך הפונקציות הטהורות nav/arrive; אין היתר כללי להפניה', () => {
    assert.match(JAVA, /private boolean block\([^)]*\) \{\s*(boolean live = flowLive\([^;]*;\s*)?int r = nav\(/);
    assert.match(JAVA, /int a = arrive\(host, curHost, curPath, live\);/);
    assert.equal(/if \(redirect \|\| !gesture\) return false;/.test(JAVA), false);
    assert.match(JAVA, /p\.matcher\(path\)\.find\(\)/); // "ההזמנה בוצעה" – מול הנתיב בלבד
    assert.equal(/url\.equals\(stopped\)\) return/.test(JAVA), false); // כל BLOCK עוצר שוב
    assert.equal(/if \(!isHttps\(u\)\) return;/.test(JAVA), false);  // לא https – לא מדלגים (נחסם)
    assert.match(JAVA, /static final int FLOW_MAX_PAGES = 8;/);
    assert.match(JAVA, /static final long FLOW_MAX_MS = 15L \* 60 \* 1000;/);
    assert.match(JS, /FLOW_MAX_PAGES=8,FLOW_MAX_MS=15\*60\*1000/);
  });
});

describe('patch-android.sh – רישום', () => {
  it('הקובץ מועתק ונרשם פעם אחת בדיוק, PayBrowser נשאר', () => {
    assert.equal(count(PATCH, 'cp android-plugin/ShopBrowserPlugin.java $J/ShopBrowserPlugin.java'), 1);
    assert.equal(count(PATCH, 'registerPlugin(ShopBrowserPlugin.class);'), 1);
    assert.equal(count(PATCH, 'registerPlugin(PayBrowserPlugin.class);'), 1);
  });
  it('index.html טוען את aex-browser.js פעם אחת', () => {
    assert.equal(count(rd('www/index.html'), '<script src="aex-browser.js"></script>'), 1);
  });
});

function load(plugin) {
  const msgs = [];
  const window = {};
  if (plugin !== undefined) window.Capacitor = { isNativePlatform: () => true, isPluginAvailable: () => !!plugin, Plugins: plugin ? { ShopBrowser: plugin } : {} };
  vm.runInNewContext(JS, { window, toast: (t) => msgs.push(t), URL, console });
  return { A: window.AexBrowser, msgs };
}

describe('aex-browser.js – התנהגות', () => {
  it('בלי תוסף (דפדפן / גרסה ישנה) – הודעה בעברית, לא נפתח שום דבר', async () => {
    for (const p of [undefined, null]) {
      const { A, msgs } = load(p);
      assert.equal(await A.open('https://www.aliexpress.com/item/1.html'), null);
      assert.match(msgs[0], /זמין רק באפליקציה המעודכנת/);
    }
  });
  it('כתובת חובה, https ושל אליאקספרס בלבד', async () => {
    let calls = 0;
    const { A, msgs } = load({ open: async () => { calls++; return { closed: true }; } });
    for (const u of [undefined, '', 'http://www.aliexpress.com/', 'https://evil.com/?aliexpress.com', 'https://aliexpress.com.evil.com/', 'intent://x']) {
      assert.equal(await A.open(u), null, String(u));
    }
    assert.equal(calls, 0);
    assert.ok(msgs.every((m) => m === 'כתובת אליאקספרס לא תקינה'));
  });
  it('פתיחה מעבירה כתובת ותבניות, אירוע order מגיע ל-onOrder, המאזין מוסר בסגירה', async () => {
    let got, removed = 0, fire;
    const P = {
      addListener: async (n, cb) => { assert.equal(n, 'order'); fire = cb; return { remove: async () => { removed++; } }; },
      open: async (o) => { got = o; fire({ url: 'https://www.aliexpress.com/p/trade/payresult' }); return { closed: true, order: true, seen: ['x'] }; },
    };
    const { A } = load(P);
    const seen = [];
    const r = await A.open(' https://he.aliexpress.com/p/shoppingcart/index.html ', { onOrder: (u) => seen.push(u) });
    assert.equal(got.url, 'https://he.aliexpress.com/p/shoppingcart/index.html');
    assert.ok(Array.isArray(got.watch) && got.watch.length > 0);
    assert.equal(r.order, true);
    assert.deepEqual(seen, ['https://www.aliexpress.com/p/trade/payresult']);
    assert.equal(removed, 1);
  });
  it('תבניות "ההזמנה בוצעה" תקינות (regex), עד 10, ו"ההזמנות שלי" לא נחשב', () => {
    const { A } = load(null);
    assert.ok(A.ORDER.length <= 10);
    const hit = (path) => A.ORDER.some((p) => new RegExp(p, 'i').test(path));
    assert.equal(hit('/p/order/index.html'), false);
    assert.equal(hit('/p/trade/payresult.html'), true);
  });
  it('טבלת מקרי הניווט (aex-nav-cases.json) – העותק ב-JS', () => {
    const { A } = load(null);
    const C = JSON.parse(fs.readFileSync(path.join(__dirname, 'aex-nav-cases.json'), 'utf8')).cases;
    assert.ok(C.length >= 20);
    for (const c of C) assert.equal(A[c.fn](...c.a), typeof c.want === 'boolean' ? c.want : A.R[c.want], c.why);
  });
  it('urlOk: רק אליאקספרס / עליפיי / התחברות עליבאבא', () => {
    const { A } = load(null);
    for (const u of ['https://he.aliexpress.com/item/1.html', 'https://global.alipay.com/x', 'https://login.alibaba.com/']) assert.equal(A.urlOk(u), true, u);
    for (const u of ['https://x.oss-cn-hangzhou.aliyuncs.com/a.html', 'https://www.alibaba.com/', 'https://ae01.alicdn.com/a.html', 'https://world.taobao.com/']) assert.equal(A.urlOk(u), false, u);
  });
  it('הודעת "התנתק" לפי התוצאה בפועל', async () => {
    const msg = async (r) => { const { A, msgs } = load({ logout: async () => r }); await A.logout(); return msgs[0]; };
    assert.match(await msg({ ok: true, n: 3, left: 0 }), /התנתקת מאליאקספרס.*נמחקו 3/);
    assert.match(await msg({ ok: true, n: 0, left: 0 }), /לא נמצאה/);
    assert.match(await msg({ ok: false, n: 3, left: 1 }), /לא נמחקו \(1\)/);
    assert.match(await msg({ ok: false, n: 3, left: -1 }), /אי אפשר לוודא/);
    const { A, msgs } = load({ logout: async () => { throw new Error('x'); } });
    assert.equal(await A.logout(), null);
    assert.match(msgs[0], /נכשלה/);
  });
});
