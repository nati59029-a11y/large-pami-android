'use strict';
// התאמה בין טבלת המיפוי (app-operations.json) לקריאות ל-Firestore בקוד האפליקציה, לפי תוכן ולא לפי מספר שורה (16.12.2026):
// קודם כל תוספת שורה ב-index.html הפילה את בדיקת הכיסוי. line בטבלה = רק לתצוגה, ולקיבוץ (שורות מיפוי עם אותו line = אותה שורת קוד).
// הבדיקה קפדנית כמו קודם: כל שורת קוד עם fsx( מותאמת לקבוצה אחת משלה, וכל קבוצה לשורת קוד אחת שיש בה כל הקטעים שלה.
// לכן קריאה חדשה נתפסת גם כשהיא זהה לקריאה שכבר במיפוי.
const DEF = 'async function fsx(';
function matchFsx(lines, rows) {
  const groups = new Map();
  for (const r of rows) { if (!groups.has(r.line)) groups.set(r.line, []); groups.get(r.line).push(r); }
  const G = [...groups.entries()].map(([line, rs]) => ({ line, rows: rs }));
  const calls = []; lines.forEach((l, i) => { if (l.replace(DEF, '').includes('fsx(')) calls.push(i); });
  const isCall = new Set(calls);
  // מועמדים: שורות שיש בהן כל הקטעים; קודם שורות עם קריאה, ואז הקרובות ביותר
  for (const g of G) {
    g.cand = []; lines.forEach((l, i) => { if (g.rows.every((r) => l.includes(r.snippet))) g.cand.push(i); });
    g.cand.sort((a, b) => (isCall.has(b) - isCall.has(a)) || Math.abs(a + 1 - g.line) - Math.abs(b + 1 - g.line));
  }
  const owner = new Map(); // שורת קוד -> קבוצה
  const take = (g, seen) => { for (const i of g.cand) { if (seen.has(i)) continue; seen.add(i); if (!owner.has(i) || take(owner.get(i), seen)) { owner.set(i, g); return true; } } return false; };
  const missing = G.filter((g) => !take(g, new Set()));
  return { owner, calls, missing, unmapped: calls.filter((i) => !owner.has(i)) };
}
module.exports = { matchFsx, DEF };
