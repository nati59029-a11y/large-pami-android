'use strict';
// 2.12.2026 – גיטי כסוכנת כללית: רשימת מודולי הכלים של הסוכנת. sec-tools.js מחבר כל מודול כאן באופן כללי – מודול חדש = שורה אחת ברשימה.
// ממשק כל מודול: NAMES, DECL, SCREEN, LABEL, WHERE?, namesFor(p) ([] כשהדגל כבוי – p.agent !== true), declFor?(name, p), run(name, a, ctx)
//   (בודק שוב את ההרשאות ואת ctx.agent בעצמו), srcOf?(name, a, ctx, at0) → { where, at }, PROMPT? (שורות להנחיה – רק כשהדגל דלוק).
module.exports = require('./sec-agent-staff').wrap([require('./sec-agent-doc'), require('./sec-agent-mem'), require('./sec-agent-act'), require('./sec-agent-job'), require('./sec-agent-data'), require('./sec-agent-web')]); // 3.12.2026 (שלב 8): wrap – לעובד namesFor/run נבדקים שוב מול STAFF (lib/sec-agent-staff.js); מנהל – המודולים כמו שהם // sec-agent-doc (שלב 4) ראשון – כך שהסדר של data/web בסוף הרשימה לא זז // sec-agent-mem (שלב 5) אחרי sec-agent-doc // sec-agent-act (שלב 7) אחרי sec-agent-mem // sec-agent-job (שלב 6) אחרי sec-agent-act
