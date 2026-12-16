// תוסף כספית – החלון הקופץ
'use strict';
let timer = null;
async function load() {
  const s = await send({ t: 'status' });
  if (!s || !s.ok) { $('stT').textContent = 'שגיאה בטעינה'; return; }
  const v = view(s);
  $('dot').className = 'dot ' + v.cls;
  $('stT').textContent = v.t;
  $('stN').textContent = v.n;
  $('biz').textContent = (s.biz && s.biz.name) || '—';
  $('last').textContent = s.st && s.st.lastOkDay ? dayHe(s.st.lastOkDay) : '—';
  $('next').textContent = s.connected ? when(s.next) : '—';
  $('impN').classList.toggle('hide', s.imp !== false);
  $('upd').textContent = updTxt(s);
  $('today').textContent = todayTxt(s);
  $('prod').textContent = prodTxt(s);
  $('promo').textContent = promoTxt(s);
  $('pp').textContent = ppTxt(s.pp);
  $('ppb').textContent = s.pp && s.pp.on ? 'עצירת ההאזנה ושליחת הדוח' : 'האזנה למסוף אשראי';
  $('ppdl').classList.toggle('hide', !(s.pp && (s.pp.n || s.pp.other)));
  $('nm').textContent = s.nm ? nmTxt(s.nm.code) + ' (' + new Date(s.nm.at).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ')' : 'לא נבדק';
  $('nmdl').classList.toggle('hide', !s.nm);
  $('stn').textContent = stnTxt(s.stn, s.stnPend) + (s.term ? ' · מסוף ' + s.term : ' · חסר מספר המסוף') + (s.stn && s.stn.on && s.wp && s.wp.ok ? ' · המסוף מוכן (חיבור מהיר)' : '');
  $('stnb').textContent = s.stn && s.stn.on ? 'כיבוי עמדת מסוף האשראי' : 'הפעלת עמדת מסוף אשראי';
  $('sync').disabled = !s.connected || s.busy;
  $('disc').disabled = s.busy;
  $('ppush').disabled = !s.connected || s.busy;
  $('dl').classList.toggle('hide', !s.disc);
  $('send').classList.toggle('hide', !s.disc || !s.connected);
  // 0.1.28: אזעקה בהיכרות טופסי המבצע – הודעה בולטת (גם אם יש הודעה אחרת)
  if (s.promo && s.promo.st === 'alarm' && !s.busy) msg(self.CxPlan.msgOf('promo-push-alarm'), 'bad'); // 0.1.31
  else if (s.discSt && s.discSt.st === 'promo-alarm' && !s.busy) msg(self.CxPlan.msgOf('promo-alarm'), 'bad');
  else if (s.disc && s.discSt && s.discSt.st !== 'run' && !$('msg').textContent) {
    msg(s.disc.login ? 'כספית ביקשה התחברות. התחברו בלשונית של כספית ולחצו שוב "מצב היכרות".' : 'דוח היכרות מוכן (' + Math.ceil(s.disc.size / 1024) + ' KB). אפשר להוריד ולבדוק לפני שליחה.', s.disc.login ? 'bad' : 'ok');
  }
  clearTimeout(timer);
  if (s.busy) timer = setTimeout(load, 2000);
}
$('sync').addEventListener('click', async () => {
  const r = await send({ t: 'syncNow' });
  msg(r.ok ? 'הסנכרון התחיל. אפשר לסגור את החלון – הוא ימשיך ברקע.' : self.CxPlan.msgOf(r.code), r.ok ? 'ok' : 'bad');
  setTimeout(load, 600);
});
$('disc').addEventListener('click', async () => {
  const r = await send({ t: 'disc' });
  msg(r.ok ? 'מצב היכרות התחיל: נפתחת לשונית של כספית, והתוסף עובר על המסכים בלי לשנות כלום.' : self.CxPlan.msgOf(r.code), r.ok ? 'ok' : 'bad');
  setTimeout(load, 600);
});
// 0.1.31: העברת מבצעים חדשים לכספית – רק בלחיצה כאן, אחרי אישור עם מספר המבצעים
$('ppush').addEventListener('click', async () => {
  $('ppush').disabled = true;
  const q = await send({ t: 'promoPeek' });
  if (q && q.code === 'promo-halted') { msg(self.CxPlan.msgOf('promo-halted'), 'bad'); $('ppush').disabled = false; return; } // סבב בדיקה 1: עצירה אחרי אזעקה
  if (!q || !q.ok) { msg('לא הצלחנו לבדוק מול האפליקציה: ' + self.CxPlan.msgOf(q && q.code), 'bad'); $('ppush').disabled = false; return; }
  const extra = (q.man ? '\n' + q.man + ' מבצעים דורשים טיפול ידני (לא יועברו).' : '') + (q.manL && q.manL.length ? '\n' + q.manL.join('\n') : '') + (q.ed ? '\n' + q.ed + ' מבצעים שכבר הועברו ושונו אחר כך – לא יועברו (לעדכן ידנית בכספית).' : '')
    + (q.busy ? '\n' + q.busy + ' מבצעים באמצע העברה בריצה אחרת – לא ייגעו בהם.' : '');
  const cl = q.cl && q.cl.length ? '\n\nבדיקה בלבד (העברה קודמת נעצרה באמצע – התוסף יחפש בשם בכספית ולא ייצור):\n' + q.cl.join('\n') : '';
  if (!q.n && !cl) { msg('אין מבצעים חדשים להעברה לכספית.' + extra.replace(/\n/g, ' '), 'ok'); $('ppush').disabled = false; return; }
  // 0.1.32: בלי מגבלת מספר (מה שלא נכנס בתקציב הזמן – בריצה האוטומטית הבאה); עד 15 שמות בחלון
  const pa = q.pauto, au = !pa ? '' : pa.on ? '\n\nהעברה אוטומטית: פועלת (כל 30 דקות).' : pa.off ? '\n\nהעברה אוטומטית: נעצרה באזעקה – מפעילים מחדש באפליקציה (כרטיס "רובוט").' : '\n\nהעברה אוטומטית: כבויה באפליקציה.';
  const ok = confirm('להעביר לכספית ' + q.n + ' מבצעים חדשים?\n\n' + q.names.join('\n') + (q.n > q.names.length ? '\nועוד ' + (q.n - q.names.length) + '…' : '') + cl + '\n' + extra + au
    + '\n\nהתוסף ימלא בכספית את טופס "הוסף מבצע" וילחץ "שמור מבצע" לבד. לא לגעת בלשונית של כספית עד הסוף.');
  if (!ok) { $('ppush').disabled = false; return; }
  const r = await send({ t: 'promoPush', ids: q.ids }); // בדיוק מה שהוצג ואושר – שום מבצע אחר
  msg(r.ok ? 'ההעברה התחילה. אפשר לסגור את החלון – המצב יוצג כאן בשורה "מבצעים לכספית".' : self.CxPlan.msgOf(r.code), r.ok ? 'ok' : 'bad');
  setTimeout(load, 600);
});
// מצב ההעברה האחרונה (promoSt)
function promoTxt(s) {
  const p = s.promo;
  const hl = s.promoHalt ? ' · ⚠ העברה אוטומטית עצורה (אזעקה) עד הפעלה מחדש באפליקציה' : ''; // 0.1.32
  if (!p || !p.st) return 'עוד לא רץ' + hl;
  const at = new Date(p.end || p.at).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const n = p.n || {}, man = (p.man || []).length + (n.exists || 0) + (n.unsure || 0) + (n.item || 0) + (n.claimed || 0);
  const pre = p.auto ? 'אוטומטי · ' : '';
  const tail = (p.left ? ' · נשארו לריצה הבאה ' + p.left : '') + (n.ok ? ' · הועברו ' + n.ok : '') + (n.rec ? ' · אומתו ' + n.rec : '') + (man ? ' · לטיפול ידני ' + man : '') + (n.form ? ' · לא נשמרו (אי-התאמה) ' + n.form : '');
  if (p.st === 'run') return pre + 'רץ עכשיו (' + (p.recs || []).length + ' עד כה)' + tail + hl;
  if (p.st === 'off') return 'העברה אוטומטית כבויה (באפליקציה) · ' + at + hl;
  if (p.st === 'none') return pre + 'אין מבצעים חדשים · ' + at + (man ? ' · לטיפול ידני ' + man : '') + hl;
  if (p.st === 'ok') return pre + 'הסתיים · ' + at + tail + hl;
  return pre + (p.st === 'alarm' ? 'אזעקה – נעצר: ' : 'נכשל: ') + self.CxPlan.msgOf(p.code) + ' · ' + at + tail + hl;
}
// 0.1.36: האזנה למסוף האשראי – הקשבה בלבד בדף הקופה של כספית, עד 12 שעות או 80 הודעות
function ppTxt(p) {
  const f = (t) => new Date(t).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  if (!p) return 'כבויה';
  const n = 'נרשמו ' + (p.n || 0) + ' הודעות של המסוף' + (p.other ? ' (+' + p.other + ' אחרות)' : '');
  if (p.on) return 'פועלת עד ' + f(p.until) + ' · ' + n;
  const why = p.why === 'max' ? 'הגיעה למספר ההודעות המרבי' : p.why === 'time' ? 'נגמר הזמן' : 'נעצרה';
  const sent = p.sent && p.sent.at ? 'הדוח נשלח לאפליקציה' : p.sent && p.sent.err ? 'הדוח עוד לא נשלח (' + self.CxPlan.msgOf(p.sent.err) + ') – ננסה שוב' : '';
  return why + ' · ' + f(p.end) + ' · ' + n + (sent ? ' · ' + sent : '');
}
$('ppb').addEventListener('click', async () => {
  $('ppb').disabled = true;
  const s = await send({ t: 'status' });
  if (s && s.pp && s.pp.on) {
    const r = await send({ t: 'ppStop' });
    msg(r.ok ? 'ההאזנה נעצרה והדוח נשלח לאפליקציה.' : 'ההאזנה נעצרה. השליחה לאפליקציה נכשלה (' + self.CxPlan.msgOf(r.code) + ') – אפשר להוריד את הדוח כאן.', r.ok ? 'ok' : 'bad');
  } else {
    const ok = confirm('להפעיל האזנה למסוף האשראי?\n\nהתוסף רק ירשום את ההודעות שהקופה של כספית מחליפה עם המסוף, כדי שנוכל לחבר אותו לקופה של האפליקציה. הוא לא לוחץ, לא משנה ולא מעכב שום דבר בקופה.\nמספרי כרטיס, מספר מסוף וכל מספר של 5 ספרות ומעלה לא נרשמים.\n\nאחרי ההפעלה: לעשות בקופה של כספית עסקת אשראי רגילה (אפשר קטנה). ההאזנה נעצרת לבד אחרי 12 שעות או 80 הודעות, והדוח נשלח לאפליקציה.');
    if (ok) { const r = await send({ t: 'ppStart' }); msg(r.ok ? 'ההאזנה פועלת' + (r.tabs ? ' (' + r.tabs + ' לשוניות של כספית)' : '') + '. אם הקופה של כספית כבר פתוחה – כדאי לרענן אותה פעם אחת (F5), ואז לעשות עסקת אשראי.' : self.CxPlan.msgOf(r.code), r.ok ? 'ok' : 'bad'); }
  }
  $('ppb').disabled = false;
  setTimeout(load, 600);
});
$('ppdl').addEventListener('click', async () => {
  const r = await send({ t: 'getPP' });
  if (!r.ok || !r.rep) return msg('אין עדיין דוח האזנה', 'bad');
  const url = URL.createObjectURL(new Blob([JSON.stringify(r.rep, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'caspit-pinpad-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  msg('דוח ההאזנה נשמר בתיקיית ההורדות', 'ok');
});
$('dl').addEventListener('click', downloadDisc);
$('send').addEventListener('click', async () => {
  $('send').disabled = true;
  const r = await send({ t: 'sendDisc' });
  $('send').disabled = false;
  msg(r.ok ? 'הדוח נשלח לאפליקציה' : 'השליחה נכשלה: ' + self.CxPlan.msgOf(r.code), r.ok ? 'ok' : 'bad');
});
$('opt').addEventListener('click', () => chrome.runtime.openOptionsPage());
// 0.1.19: העדכון השעתי של מכירות היום (todaySt) – עד עכשיו לא הוצג בשום מקום
function todayTxt(s) {
  if (s.capsToday === false) return 'כבוי – השרת עוד לא אישר (נבדק כל דקה)';
  const t = s.today;
  if (!t || !t.st) return 'עוד לא רץ';
  const at = new Date(t.at).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const h = typeof t.slot === 'string' ? t.slot.slice(11) + ':00' : '';
  if (t.st === 'ok') return 'עודכן עד ' + (t.hm || h) + (t.n === 0 ? ' (אין מכירות היום)' : '') + ' · ' + at;
  if (t.st === 'run') return 'רץ עכשיו (' + h + ') · התחיל ' + at;
  return 'נכשל' + (h ? ' ב-' + h : '') + ': ' + self.CxPlan.msgOf(t.code) + (t.msg ? ' (' + t.msg + ')' : '') + ' · ' + at;
}
// 0.1.23: המוצרים (קטלוג, פריטים חדשים, מחירים, עדכוני פריטים) – נפרד מהמכירות. סונכרנו לאחרונה + ריצת 30 הדקות האחרונה
function prodTxt(s) {
  const f = (t) => new Date(t).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const ok = s.st && s.st.prodAt ? f(s.st.prodAt) : '—', p = s.prod;
  if (!p || !p.st || p.st === 'ok') return ok;
  if (p.st === 'run') return ok + ' · רץ עכשיו';
  if (p.st === 'skip') return ok + ' · ממתין לסנכרון קטלוג ראשון באפליקציה';
  return ok + ' · הניסיון האחרון (' + f(p.at) + ') נכשל: ' + self.CxPlan.msgOf(p.code);
}
// גרסה + מצב העדכון האוטומטי (upd.json שהסקריפט במחשב כותב)
function updTxt(s) {
  const u = s.upd && s.upd.upd, t = 'גרסה ' + s.ver;
  if (!u) return t + ' · עדכון אוטומטי לא מותקן';
  const at = new Date(u.at).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  if (!u.ok) return t + ' · העדכון נכשל (' + at + ')' + (u.err ? ': ' + u.err : '');
  return t + (s.upd.disk && s.upd.disk !== s.ver ? ' · גרסה ' + s.upd.disk + ' הורדה וממתינה לטעינה' : ' · עדכון אוטומטי תקין') + ' (נבדק ' + at + ')';
}
load();

// 0.1.39: בדיקת הגשר למסוף – פקודת "מצב המסוף" אחת (003), בלי חיוב
const NM_TXT = {
  ok: 'המסוף ענה – החיבור עובד',
  'nm-missing': 'הגשר לא מותקן – יש להפעיל את install-pinpad-bridge.cmd מתיקיית התוסף',
  'nm-forbidden': 'Chrome חסם את הגשר (ההרשאה לתוסף לא תקינה)',
  'nm-exited': 'תוכנת המסוף נסגרה מיד – כנראה לא מסכימה לעבוד מול התוסף שלנו',
  'nm-comm': 'תוכנת המסוף לא ענתה – כנראה הקופה של כספית פתוחה ותופסת את המסוף. סגרו אותה ונסו שוב',
  'nm-timeout': 'אין תשובה מהמסוף (75 שניות)',
  'nm-fail': 'הבדיקה נכשלה',
};
const nmTxt = (c) => NM_TXT[c] || NM_TXT['nm-fail'];
$('nmb').addEventListener('click', async () => {
  if (!confirm('בדיקת חיבור למסוף האשראי.\n\nהרובוט ישלח למסוף רק בקשת "מצב המסוף" – בלי חיוב ובלי שום פעולה כספית.\nלפני כן: לסגור את הקופה של כספית (הלשונית שלה), ולוודא שהגשר הותקן (install-pinpad-bridge.cmd).\n\nלהמשיך?')) return;
  $('nmb').disabled = true;
  msg('בודק את החיבור למסוף… (עד דקה וחצי)', 'ok');
  const r = await send({ t: 'nmTest' });
  $('nmb').disabled = false;
  if (!r || !r.ok) { msg(self.CxPlan.msgOf(r && r.code), 'bad'); return; }
  msg(nmTxt(r.res.code) + (r.res.ok && !r.res.term ? ' · חסר מספר המסוף – לחצו "מספר המסוף"' : '') + (r.res.sent ? ' · התוצאה נשלחה לאפליקציה' : ''), r.res.ok ? 'ok' : 'bad');
  load();
});
$('nmdl').addEventListener('click', async () => {
  const r = await send({ t: 'getNM' });
  if (!r || !r.ok) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(r.rep, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'caspit-pinpad-bridge-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});

// 0.1.39: עמדת מסוף אשראי – חיובים מהקופה של האפליקציה (גם מהטאבלט) עוברים למסוף שמחובר למחשב הזה
const STN_ST = { ok: 'אושר', no: 'לא אושר', cancel: 'בוטל', unk: 'לא ודאי' };
function stnTxt(t, pend) {
  if (!t || !t.on) return 'כבויה';
  const f = (x) => new Date(x).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
  let s = t.err ? 'פועלת · אין חיבור לשרת (' + t.err + ')' : t.off ? 'פועלת · בקופה לא נבחר "המסוף שמחובר למחשב החנות"' : 'פועלת · מחוברת' + (t.beat ? ' (' + f(t.beat) + ')' : '');
  if (t.last) s += (t.last.kind === 'ref' ? ' · זיכוי אחרון ' : ' · חיוב אחרון ') + f(t.last.at) + ': ' + (STN_ST[t.last.st] || t.last.st) + ' ' + (t.last.amt / 100).toFixed(2) + ' ₪' + (t.last.via === 'cx' ? ' (דרך הקופה של כספית)' : t.last.via === 'wp' ? ' (חיבור מהיר)' : '');
  if (pend) s += ' · ' + pend + ' תוצאות ממתינות לשליחה';
  return s;
}
$('stnb').addEventListener('click', async () => {
  const s = await send({ t: 'status' });
  const on = !!(s && s.stn && s.stn.on);
  if (!on && !confirm('הפעלת עמדת מסוף אשראי.\n\nמעכשיו חיוב "אשראי במסוף" מהקופה של האפליקציה (גם מהטאבלט) יישלח למסוף שמחובר למחשב הזה.\nהמחשב ו-Chrome צריכים להישאר פתוחים. לא לחייב באותו רגע גם מהקופה של כספית.\n\nלהפעיל?')) return;
  $('stnb').disabled = true;
  const r = await send({ t: on ? 'stnOff' : 'stnOn' });
  $('stnb').disabled = false;
  if (!r || !r.ok) { msg(r && r.code === 'stn-nm' ? 'קודם צריך "בדיקת חיבור למסוף" שמצליחה.' : self.CxPlan.msgOf(r && r.code), 'bad'); return; }
  msg(on ? 'עמדת מסוף האשראי כובתה.' : 'עמדת מסוף האשראי פועלת.', 'ok');
  load();
});

// 0.1.48: מספר המסוף (TerminalId) – המסוף לא עונה בלעדיו. נשמר רק במחשב הזה
$('termb').addEventListener('click', async () => {
  const s = await send({ t: 'status' });
  const v = prompt('מספר המסוף (TerminalId) – ספרות בלבד.\nמופיע בקובץ C:\\valu\\pinpad_addon\\log.txt בשורה <TerminalId>, או אצל כספית.\nריק = מחיקה.', (s && s.term) || '');
  if (v === null) return;
  const r = await send({ t: 'setTerm', term: v.trim() });
  if (!r || !r.ok) { msg(r && r.code === 'bad-term' ? 'מספר המסוף – ספרות בלבד (עד 12).' : self.CxPlan.msgOf(r && r.code), 'bad'); return; }
  msg(r.term ? 'מספר המסוף נשמר: ' + r.term : 'מספר המסוף נמחק.', 'ok');
  load();
});
