// תוסף כספית – 0.1.36: נרשם (chrome.scripting.registerContentScripts) רק בזמן שההאזנה למסוף האשראי דלוקה, ונמחק בכיבוי.
// מתקין את המאזינים הפסיביים של hook-main.js כבר בטעינת הדף (בלי לרשום שום דבר החוצה עד שה-service worker מדליק עם nonce).
(() => { try { if (window.__cxHook && window.__cxHook.ppEarly) window.__cxHook.ppEarly(); } catch (e) { /* לא מפריעים לדף */ } })();
