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
  it('רק https: הבדיקה הראשונה בניווט היא isHttps, ו-open דוחה כתובת שאינה של אליאקספרס', () => {
    assert.match(JAVA, /shouldOverrideUrlLoading\(WebView view, WebResourceRequest request\)[\s\S]{0,200}return block\(/);
    assert.match(JAVA, /private boolean block\([^)]*\) \{\s*if \(!isHttps\(u\)\) return true;/);
    assert.match(JAVA, /if \(!isHttps\(u\) \|\| !allowed\(u\.getHost\(\)\)\) \{[^}]*call\.reject\("bad url"\)/);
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
  it('רשימת הדומיינים זהה ב-Java וב-JS', () => {
    const j = JAVA.match(/static final String\[\] ALLOWED = \{([\s\S]*?)\};/)[1].match(/"([^"]+)"/g).map((x) => x.slice(1, -1));
    const s = JS.match(/const HOSTS=\[([^\]]*)\]/)[1].match(/'([^']+)'/g).map((x) => x.slice(1, -1));
    assert.deepEqual(s, j);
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
  it('תבניות "ההזמנה בוצעה" תקינות ב-Java (regex), עד 10', () => {
    const { A } = load(null);
    assert.ok(A.ORDER.length <= 10);
    for (const p of A.ORDER) new RegExp(p, 'i');
  });
});
