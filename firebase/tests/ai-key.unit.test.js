// 30.12.2026: "החזרה לעוזרת" נכשלה תמיד, כי secWaOrd קוראת ל-AI בלי להצהיר על המפתח. בבדיקות ה-AI מדומה, ולכן זה לא נתפס
const test = require('node:test');
const assert = require('node:assert');
const load = (f) => require('../functions/' + f);
const keys = (fn) => ((fn.__endpoint && fn.__endpoint.secretEnvironmentVariables) || []).map((s) => s.key);
for (const [file, name] of [['secretary-wa-ord', 'secWaOrd'], ['secretary-wa', 'secWaWork'], ['secretary-wa-bot', 'secWaBot'], ['secretary-remind', 'secRemind'], ['secretary', 'secChat']]) {
  test(name + ' מצהירה על מפתח ה-AI', () => { const fns = [].concat(load(file)[name]); assert.ok(fns.every((f) => keys(f).includes('GEMINI_API_KEY')), name + ': ' + JSON.stringify(fns.map(keys))); });
}
