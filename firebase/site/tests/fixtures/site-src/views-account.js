// דפי הקנייה והלקוח: קופה, דף ההזמנה (אחרי התשלום), כניסה, אזור אישי, שירות לקוחות.
// כל סכום מוצג מתוך תשובת השרת. הדפדפן לא מחשב ולא שולח מחיר.
import { h, fill, shekel, toAgorot } from './util.js';
import { getPublicSettings } from './data.js';
import { cartLines, clearCart, addToCart, cartOrigin, clearCartDesign } from './cart.js'; // שלב 4.3: cartOrigin, clearCartDesign
import * as API from './api.js';
import { favoritesBox } from './favorites.js'; // שלב 3.5

const SITE = "לארג' פעמי";
const setTitle = (t) => { document.title = `${t} – ${SITE}`; };
const say = (msg) => { const l = document.getElementById('live'); l.textContent = ''; setTimeout(() => { l.textContent = msg; }, 50); };
const ag = (shekels) => toAgorot(shekels); // השרת מחזיר שקלים; מציגים דרך shekel() שמקבל אגורות
const money = (v) => (v === null || v === undefined ? '—' : shekel(ag(v)));
const ADDRESS = 'יהודה הנשיא 2, מרכז מסחרי רמת נוף, בית שמש';

// שדה עם תווית מעל, כמו בשפת העיצוב. ltr לטלפון ולמייל, אבל מיושר לימין.
function field(id, label, attrs = {}, hint = null) {
  const input = h('input', { id, name: id, class: attrs.dir === 'ltr' ? 'ltr' : null, ...attrs });
  const err = h('p', { class: 'field-error', id: `${id}-err`, hidden: true });
  input.setAttribute('aria-describedby', `${id}-err`);
  input.addEventListener('input', () => { if (!err.hidden) { err.hidden = true; err.textContent = ''; input.removeAttribute('aria-invalid'); } });
  return { wrap: h('div', { class: 'field' }, h('label', { for: id }, label), hint ? h('p', { class: 'note' }, hint) : null, input, err), input, err };
}
function setErr(f, msg) {
  f.err.textContent = msg || '';
  f.err.hidden = !msg;
  if (msg) f.input.setAttribute('aria-invalid', 'true'); else f.input.removeAttribute('aria-invalid');
}
function checkbox(id, label, checked) {
  const input = h('input', { type: 'checkbox', id, checked: checked ? true : null });
  return { wrap: h('div', { class: 'check' }, input, h('label', { for: id }, label)), input };
}
// הודעת שגיאה מהשרת. אם החיבור במכשיר פג – גם כפתור "שלחו לי קישור".
export function errorBlock(e) {
  return h('div', { class: 'form-error', role: 'alert' }, h('p', null, API.errorText(e)),
    API.needsLogin(e) ? h('a', { class: 'btn btn-secondary btn-sm', href: '#/login' }, 'שלחו לי קישור') : null);
}
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const PHONE_RE = /^[0-9+\-\s]{9,20}$/;

// ---------- קופה ----------
let pendingOrder = null; // { token, paymentUrl, orderNumber } – בזיכרון בלבד, לא נשמר במכשיר

export async function checkoutView() {
  setTitle('תשלום');
  const lines = cartLines();
  if (!lines.length) {
    return h('section', { class: 'wrap state' }, h('h1', null, 'העגלה עוד ריקה'),
      h('a', { class: 'btn btn-primary', href: '#/shelf' }, 'למדף המוצרים'));
  }
  // שלב 5.3: הזיכויים נטענים במקביל, ולא מעכבים את הצגת הקופה (התיבה נוספת כשהם מגיעים)
  const credits53P = API.currentUser().then((u) => (u ? API.myCredits(u.uid) : [])).catch(() => []);
  const [settings, customer, stopReason] = await Promise.all([getPublicSettings(), API.myCustomer().catch(() => null), API.orderStopReason()]);
  // סיטונאי מושבת או כרטיס חסום: רואים הכול, אבל כפתור השליחה חסום (השרת חוסם ממילא ב-createOrder)
  const stopNote = stopReason ? h('p', { class: 'form-error', role: 'status', id: 'stop-note' }, stopReason) : null;
  const zones = (settings.shipping?.zones || []).filter((z) => z && typeof z.id === 'string');
  const shipZones = zones.filter((z) => !z.pickupOnly);
  const leadHours = Number(settings.lead?.minLeadTimeHours) || 48;
  const holdDays = Number(settings.pickup?.holdDays) || 2;
  const state = { fulfillment: shipZones.length ? 'delivery' : 'pickup', zoneId: shipZones[0]?.id || null, quote: null, busy: false, couponCode: null /* שלב 5.2: קוד שהשרת אישר, נשלח שוב רק בשליחת ההזמנה */, useCredit: false /* שלב 5.3 */ };
  // === שלב 5.3 – התחלה === "השתמשו ביתרת זיכוי" – רק ללקוח מחובר שיש לו יתרה. הסכום שינוצל – מהשרת (getCheckoutQuote עם useCredit)
  const creditBox = h('div', { class: 'credit-box', id: 'credit-box', hidden: true });
  credits53P.then((list) => {
    const myCredit = customer ? list.filter((c) => c.customerUid === customer.uid).filter(API.creditUsable).reduce((s, c) => s + ag(c.remaining), 0) : 0;
    if (!(myCredit > 0)) { creditBox.remove(); return; }
    const creditCheck = checkbox('use-credit', `השתמשו ביתרת זיכוי (${shekel(myCredit)})`, false);
    creditCheck.input.addEventListener('change', () => { state.useCredit = creditCheck.input.checked; refreshQuote(); });
    creditBox.append(creditCheck.wrap, h('p', { class: 'note' }, 'היתרה משלמת על המוצרים, לא על דמי המשלוח.'));
    creditBox.hidden = state.quote ? state.quote.paymentTerms === 'deferred' : false;
  });
  // === שלב 5.3 – סוף ===

  // --- איך נעביר את ההזמנה ---
  const optDelivery = h('input', { type: 'radio', name: 'fulfillment', id: 'f-delivery', value: 'delivery', checked: state.fulfillment === 'delivery' ? true : null, disabled: shipZones.length ? null : true });
  const optPickup = h('input', { type: 'radio', name: 'fulfillment', id: 'f-pickup', value: 'pickup', checked: state.fulfillment === 'pickup' ? true : null });
  const zoneSelect = h('select', { id: 'zone' },
    shipZones.map((z) => h('option', { value: z.id }, String(z.name || z.id))),
    zones.some((z) => z.pickupOnly) ? h('option', { value: '__pickup_only' }, 'אזור אחר') : null);
  const zoneNote = h('p', { class: 'note', hidden: true }, 'לאזור הזה אין עדיין משלוח. אפשר לאסוף מהחנות.');
  const street = field('street', 'רחוב ומספר בית', { autocomplete: 'street-address', maxlength: 200 });
  const city = field('city', 'עיר', { autocomplete: 'address-level2', maxlength: 100 });
  const notes = field('notes', 'הערות לכתובת (לא חובה)', { maxlength: 500 }, 'קומה, קוד כניסה וכדומה');
  const deliveryBox = h('div', { class: 'f-sub' },
    h('div', { class: 'field' }, h('label', { for: 'zone' }, 'אזור משלוח'), zoneSelect), zoneNote,
    street.wrap, city.wrap, notes.wrap,
    h('p', { class: 'no-date' }, 'לא צריך לבחור תאריך. יום האספקה יופיע באזור האישי ברגע שנבדוק את ההזמנה.',
      h('br'), `ההזמנה מוכנה לפחות ${leadHours} שעות אחרי שהתקבלה. בתקופות עומס – קצת יותר.`));
  const pickupBox = h('div', { class: 'f-sub', hidden: true },
    h('p', null, h('strong', null, 'איסוף מהחנות: '), settings.store?.address || ADDRESS),
    h('p', { class: 'no-date' }, `ברגע שנבדוק את ההזמנה נתאם איתכם זמן איסוף, והוא יופיע באזור האישי. ההזמנה המוכנה נשמרת עד ${holdDays === 2 ? 'יומיים' : `${holdDays} ימים`}.`));

  // --- פרטים ---
  const name = field('name', 'שם מלא', { autocomplete: 'name', maxlength: 100, value: customer?.name || '' });
  const phone = field('phone', 'טלפון', { type: 'tel', autocomplete: 'tel', inputmode: 'tel', dir: 'ltr', maxlength: 20, value: customer?.phone || '' });
  const email = field('email', 'מייל', { type: 'email', autocomplete: 'email', dir: 'ltr', maxlength: 254, value: customer?.email || '' },
    'לשם נשלח אישור ההזמנה וקישור לאזור האישי');
  const installSelect = h('select', { id: 'installments' }, h('option', { value: '1' }, 'תשלום אחד'));
  const installBox = h('div', { class: 'field' }, h('label', { for: 'installments' }, 'נוח לכם לשלם בתשלומים?'), installSelect,
    h('p', { class: 'note' }, 'בלי ריבית.'));
  const terms = checkbox('terms', 'קראתי ואני מסכימים לתקנון האתר', false);
  terms.input.addEventListener('change', () => { if (terms.input.checked) termsErr.hidden = true; });
  const termsErr = h('p', { class: 'field-error', hidden: true }, 'כדי להמשיך צריך לאשר את התקנון.');
  // === שלב 4.3 – התחלה === העיצוב עם ההזמנה. עיצוב שמור נשלח רק ללקוח מחובר שהוא הבעלים (אחרת – העיצוב עצמו, אם יש).
  // עיצוב מצילום: התמונה מצורפת רק אם הלקוח סימן. ברירת המחדל – לא מסומן. הצילום עצמו לא מצורף לעולם (20.4).
  const origin = cartOrigin();
  let designInfo = null;
  if (origin.designId) designInfo = await API.myPhotoDesign(origin.designId).catch(() => null);
  let sendDesignId = designInfo ? origin.designId : null;
  let sendDesign = sendDesignId ? null : origin.design || null;
  const hasPlan = sendDesign || (designInfo && designInfo.design);
  const attachPhoto = designInfo && designInfo.hasPhoto && designInfo.design ? checkbox('attach-design', 'לצרף את התמונה להזמנה (תרשים העיצוב בלבד – הצילום שלכם לא נשלח ולא נראה לצוות)', false) : null;
  const designText = !hasPlan ? null
    : designInfo && designInfo.hasPhoto ? 'בניתם את השולחן על הצילום שלכם. שורת סידור המקום תצורף להזמנה. תמונת העיצוב – רק אם תסמנו.'
      : 'העיצוב שלכם יצורף להזמנה (תרשים וסידור מקום), כדי שנארוז לפי מה שבחרתם.';
  const designBox = designText ? h('div', { class: 'f-sub', id: 'design-box' }, h('p', { class: 'note', id: 'design-note' }, designText), attachPhoto ? attachPhoto.wrap : null) : null;
  // === שלב 4.3 – סוף ===
  terms.wrap.append(h('a', { href: '#/terms', class: 'btn-link' }, 'לתקנון'));

  // --- קופון (שלב 5.2) ---
  // הקוד נשלח לשרת רק בלחיצה על "החל" ובשליחת ההזמנה, לא בכל רענון (כל ניסיון נספר במגבלה של 5 בשעה).
  const couponInput = h('input', { type: 'text', id: 'coupon', autocomplete: 'off', autocapitalize: 'characters', dir: 'ltr', maxlength: 64, 'aria-describedby': 'coupon-msg' });
  const couponBtn = h('button', { type: 'button', class: 'btn btn-secondary' }, 'החל');
  const couponMsg = h('p', { id: 'coupon-msg', role: 'status', class: 'field-error', hidden: true });
  const couponBox = h('div', { class: 'coupon-box' }, h('label', { for: 'coupon' }, 'יש לכם קוד קופון?'),
    h('div', { class: 'coupon-row' }, couponInput, couponBtn), couponMsg);
  const showCoupon = (text, ok) => { couponMsg.className = ok ? 'coupon-ok' : 'field-error'; couponMsg.textContent = text; couponMsg.hidden = !text; };
  couponBtn.addEventListener('click', applyCoupon);
  couponInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyCoupon(); } });
  async function applyCoupon() {
    const code = couponInput.value.trim();
    if (!code || state.busy || couponBtn.disabled || isPickupOnlyZone()) { if (!code) showCoupon('כתבו את הקוד ולחצו "החל".', false); return; }
    couponBtn.disabled = true;
    showCoupon('בודקים את הקוד…', true);
    try {
      const q = await API.getQuote(cartLines(), state.fulfillment, state.zoneId, code, state.useCredit /* שלב 5.3 */);
      state.quote = q; state.couponCode = code; seq++;
      drawSummary(q);
      showCoupon('הקוד הופעל ✓', true);
    } catch (e) {
      state.couponCode = null;
      showCoupon(API.couponErrorText(e), false); // הודעה אחידה: לא מגלה אם הקוד קיים
      refreshQuote();
    } finally { couponBtn.disabled = false; }
  }

  // --- סיכום ---
  const summary = h('div', { class: 'cart-summary', 'aria-live': 'polite' });
  const payBtn = h('button', { type: 'submit', class: 'btn btn-primary btn-block', disabled: true }, 'מחשבים את הסכום…');
  const formErr = h('div', { class: 'form-error', role: 'alert', hidden: true, tabindex: '-1' });

  const isPickupOnlyZone = () => state.fulfillment === 'delivery' && state.zoneId === '__pickup_only';
  const syncBoxes = () => {
    deliveryBox.hidden = state.fulfillment !== 'delivery';
    pickupBox.hidden = state.fulfillment !== 'pickup';
    zoneNote.hidden = !isPickupOnlyZone();
  };

  let seq = 0;
  async function refreshQuote() {
    const my = ++seq;
    payBtn.disabled = true;
    payBtn.textContent = 'מחשבים את הסכום…';
    if (isPickupOnlyZone()) {
      fill(summary, h('h2', null, 'סיכום'), h('p', null, 'לאזור הזה אפשר רק לאסוף מהחנות.'));
      payBtn.textContent = 'בחרו איסוף מהחנות';
      return;
    }
    if (state.couponCode) { state.couponCode = null; showCoupon('הסכום עודכן. לחצו "החל" שוב כדי להפעיל את הקופון.', false); }
    try {
      const q = await API.getQuote(cartLines(), state.fulfillment, state.zoneId, null, state.useCredit /* שלב 5.3 */);
      if (my !== seq) return;
      state.quote = q;
      drawSummary(q);
    } catch (e) {
      if (my !== seq) return;
      state.quote = null;
      fill(summary, h('h2', null, 'סיכום'), errorBlock(e),
        h('a', { class: 'btn btn-secondary', href: '#/cart' }, 'חזרה לעגלה'));
      payBtn.textContent = 'אי אפשר להמשיך כרגע';
    }
  }

  function drawSummary(q) {
    const manual = q.shippingStatus === 'manual';
    const shipText = q.shippingStatus === 'pickup' ? 'איסוף – בלי תשלום'
      : q.shippingStatus === 'free' ? 'חינם' : manual ? 'נעדכן אתכם במחיר לפני החיוב' : money(q.shippingFee);
    const max = Number.isInteger(q.maxInstallments) && q.maxInstallments > 0 ? q.maxInstallments : 1;
    const cur = Math.min(Number(installSelect.value) || 1, max);
    installSelect.replaceChildren(...Array.from({ length: max }, (_, i) => h('option', { value: String(i + 1), selected: i + 1 === cur ? true : null },
      i === 0 ? 'תשלום אחד' : `${i + 1} תשלומים`)));
    installBox.hidden = q.paymentTerms === 'deferred';
    const deferred = q.paymentTerms === 'deferred';
    const exVat = q.pricesIncludeVat === false;
    fill(summary, 
      h('h2', null, 'סיכום ההזמנה'),
      discountRows(q),
      exVat ? vatSummaryRows(q, shipText, manual ? `${money(q.total)} + משלוח` : null) : [
        h('p', { class: 'sum-row' }, h('span', null, 'המוצרים'), h('strong', null, money(q.subtotal))),
        h('p', { class: 'sum-row' }, h('span', null, 'משלוח'), h('span', { class: q.shippingStatus === 'free' ? 'ok-text' : null }, shipText)),
        h('p', { class: 'sum-row sum-total' }, h('span', null, 'לתשלום'), h('strong', null, manual ? `${money(q.total)} + משלוח` : money(q.total))),
      ],
      creditRows(q), // שלב 5.3
      deferred ? h('p', { class: 'tag-tint' }, 'תשלום בשוטף – החשבונית תישלח במסירה')
        : creditCovers(q) ? h('p', { class: 'note' }, 'יתרת הזיכוי משלמת על כל ההזמנה – אין תשלום בכרטיס.') // שלב 5.3
          : h('p', { class: 'note' }, 'עכשיו רק נשמרת מסגרת בכרטיס. החיוב בפועל – רק אחרי שנבדוק שיש הכול.'),
      q.belowMinimum ? h('p', { class: 'form-error' }, `מינימום הזמנה: ${money(q.minOrderAmount)}`) : null);
    payBtn.disabled = q.belowMinimum === true || !!stopReason;
    // === שלב 5.3 – התחלה === עם זיכוי – הכפתור מראה את מה שנשאר לתשלום בכרטיס. שוטף – בלי יתרת זיכוי (השרת דוחה)
    if (creditBox.firstChild) creditBox.hidden = deferred;
    const due = q.amountDue !== undefined && q.amountDue !== null ? q.amountDue : q.total;
    if (!deferred && creditCovers(q)) { payBtn.textContent = 'לשליחת ההזמנה'; return; }
    // === שלב 5.3 – סוף ===
    payBtn.textContent = deferred ? 'לשליחת ההזמנה' : `לתשלום מאובטח · ${manual ? `${money(due)} + משלוח` : money(due)}`;
  }

  optDelivery.addEventListener('change', () => { state.fulfillment = 'delivery'; state.zoneId = zoneSelect.value; syncBoxes(); refreshQuote(); });
  optPickup.addEventListener('change', () => { state.fulfillment = 'pickup'; syncBoxes(); refreshQuote(); });
  zoneSelect.addEventListener('change', () => { state.zoneId = zoneSelect.value; syncBoxes(); refreshQuote(); });

  function validate() {
    let first = null;
    const need = (f, ok, msg) => { setErr(f, ok ? '' : msg); if (!ok && !first) first = f.input; };
    if (state.fulfillment === 'delivery') {
      need(street, street.input.value.trim().length >= 2, 'כתבו רחוב ומספר בית');
      need(city, city.input.value.trim().length >= 2, 'כתבו עיר');
    }
    need(name, name.input.value.trim().length >= 2, 'כתבו שם מלא');
    need(phone, PHONE_RE.test(phone.input.value.trim()), 'כתבו מספר טלפון, למשל 050-1234567');
    need(email, EMAIL_RE.test(email.input.value.trim()), 'כתבו כתובת מייל תקינה');
    termsErr.hidden = terms.input.checked;
    if (!terms.input.checked && !first) first = terms.input;
    if (first) first.focus();
    return !first;
  }

  const form = h('form', { class: 'checkout-form', novalidate: true });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formErr.hidden = true;
    if (state.busy || stopReason || !state.quote || isPickupOnlyZone() || !validate()) return;
    const deferred = state.quote.paymentTerms === 'deferred';
    // את חלון התשלום פותחים מיד בלחיצה, אחרת הדפדפן חוסם אותו. הכתובת נקבעת אחרי שהשרת יוצר את ההזמנה.
    const win = deferred || creditCovers(state.quote) /* שלב 5.3: אין דף תשלום */ ? null : window.open('', '_blank');
    state.busy = true;
    payBtn.disabled = true;
    payBtn.textContent = 'שולחים…';
    try {
      const r = await API.createOrder(cartLines(), {
        fulfillment: state.fulfillment, zoneId: state.zoneId,
        address: { street: street.input.value.trim(), city: city.input.value.trim(), notes: notes.input.value.trim() },
        contact: { name: name.input.value.trim(), phone: phone.input.value.trim(), email: email.input.value.trim() },
        installments: Number(installSelect.value) || 1, termsAccepted: terms.input.checked,
        couponCode: state.couponCode,
        useCredit: state.useCredit, // שלב 5.3
        designId: sendDesignId, design: sendDesign, attachDesignPhoto: attachPhoto ? attachPhoto.input.checked : false, source: origin.source, // שלב 4.3
      });
      pendingOrder = { orderId: r.orderId, token: r.accessToken, paymentUrl: r.paymentUrl, orderNumber: r.orderNumber, opened: false };
      if (typeof r.designNotice === 'string' && r.designNotice) pendingOrder.designNotice = r.designNotice.slice(0, 300); // שלב 5.6א: התמונה לא צורפה (טקסט בלבד)
      if (win && r.paymentUrl) { win.opener = null; win.location.href = r.paymentUrl; pendingOrder.opened = true; } else if (win) win.close();
      location.hash = '#/order';
    } catch (err) {
      if (win) win.close();
      fill(formErr, ...errorBlock(err).childNodes);
      formErr.hidden = false;
      formErr.focus?.();
      state.busy = false;
      if (state.couponCode) { showCoupon(API.couponErrorText(err), false); }
      state.couponCode = null;
      // === שלב 4.3 – התחלה === עיצוב שלא נמצא או לא תקין: מסירים אותו מהעגלה, והלחיצה הבאה שולחת בלי עיצוב (ההודעה מהשרת אומרת את זה)
      if (['design-not-found', 'bad-design'].includes(API.errorReason(err))) { clearCartDesign(); sendDesignId = null; sendDesign = null; if (designBox) designBox.remove(); }
      // === שלב 4.3 – סוף ===
      refreshQuote();
    }
  });

  form.append(
    h('div', { class: 'checkout-cols' },
      h('div', { class: 'checkout-main' },
        h('fieldset', { class: 'f-group' }, h('legend', null, 'איך נעביר אליכם את ההזמנה?'),
          h('div', { class: 'choice-row' },
            h('label', { class: 'choice', for: 'f-delivery' }, optDelivery, h('span', null, 'משלוח')),
            h('label', { class: 'choice', for: 'f-pickup' }, optPickup, h('span', null, 'איסוף מהחנות'))),
          deliveryBox, pickupBox),
        h('fieldset', { class: 'f-group' }, h('legend', null, 'הפרטים שלכם – רק פעם אחת'),
          h('p', { class: 'tag-tint' }, 'בלי הרשמה, בלי סיסמה ובלי קוד'),
          name.wrap, phone.wrap, email.wrap),
        h('fieldset', { class: 'f-group' }, h('legend', null, 'תשלום'), installBox,
          h('p', { class: 'note' }, 'בלחיצה על "לתשלום" ייפתח דף התשלום המאובטח של חברת הסליקה. פרטי הכרטיס לא עוברים דרכנו ולא נשמרים אצלנו.'),
          designBox /* שלב 4.3 */, terms.wrap, termsErr)),
      h('aside', { class: 'checkout-side' }, couponBox, creditBox /* שלב 5.3 */, summary,
        h('div', { class: 'action-bar' }, stopNote, formErr, payBtn))));

  syncBoxes();
  refreshQuote();
  return h('section', { class: 'wrap checkout-page' }, h('h1', null, 'עוד רגע השולחן שלכם מוכן'), form);
}

// שלב 5.2: שורות ההנחה כפי שהשרת חישב (מבצע וקופון), בסכום שלילי. בלי הנחה – כלום.
const DISC_LABEL = { promotion: 'הנחת מבצע', coupon: 'הנחת קופון' };
function discountRows(q) {
  if (!Array.isArray(q.discounts) || !q.discounts.length) return null;
  return q.discounts.map((d) => h('p', { class: 'sum-row ok-text discount-row', 'data-source': d.source }, h('span', null, DISC_LABEL[d.source] || 'הנחה'), h('span', null, `−${money(d.amount)}`)));
}

// === שלב 5.3 – התחלה ===
// "תשלום מיתרת זיכוי" ו"לתשלום בכרטיס" – כפי שהשרת חישב (creditApplied / amountDue). בלי זיכוי – כלום.
// סבב 2: משלוח שעוד לא נקבע (shippingPending / shippingStatus manual) – יש עוד מה לשלם, ולכן לא "אין תשלום בכרטיס"
const creditCovers = (q) => !!q && Number(q.creditApplied) > 0 && Number(q.amountDue) === 0 && q.shippingPending !== true && q.shippingStatus !== 'manual';
function creditRows(q) {
  if (!(Number(q.creditApplied) > 0)) return null;
  return [
    h('p', { class: 'sum-row ok-text credit-row' }, h('span', null, 'תשלום מיתרת זיכוי'), h('span', null, `−${money(q.creditApplied)}`)),
    h('p', { class: 'sum-row sum-total credit-due' }, h('span', null, 'לתשלום בכרטיס'), h('strong', null, q.shippingPending === true || q.shippingStatus === 'manual' ? `${money(q.amountDue)} + משלוח` : money(q.amountDue))),
    q.shippingPending === true || q.shippingStatus === 'manual' ? h('p', { class: 'note credit-ship-note' }, 'יתרת הזיכוי משלמת על המוצרים. את המשלוח נגבה בכרטיס אחרי שנעדכן אתכם במחיר.') : null,
  ];
}
// === שלב 5.3 – סוף ===

// ---------- דף ההזמנה: מחכים לאישור התשלום ----------
const STATUS_TEXT = {
  pending_payment: 'ממתינה לתשלום', received: 'ההזמנה התקבלה', stock_check: 'בודקים שיש הכול', awaiting_packing: 'מכינים לאריזה',
  packing: 'אורזים בשבילך', ready: 'מוכנה', out_for_delivery: 'בדרך אליך', delivered: 'נמסרה', completed: 'הושלמה', cancelled: 'בוטלה',
};
const TIMELINE = ['received', 'stock_check', 'awaiting_packing', 'packing', 'ready', 'out_for_delivery', 'delivered', 'completed'];

function timeline(status, fulfillment) {
  const steps = TIMELINE.filter((s) => s !== 'out_for_delivery' || fulfillment !== 'pickup');
  const at = steps.indexOf(status);
  return h('ol', { class: 'timeline', 'aria-label': 'מצב ההזמנה' }, steps.map((s, i) => h('li', {
    class: i < at ? 'done' : i === at ? 'now' : null, 'aria-current': i === at ? 'step' : null,
  }, s === 'received' ? 'ההזמנה התקבלה · נשמרה מסגרת, עוד לא חויב' : s === 'delivered' && fulfillment === 'pickup' ? 'נאספה' : STATUS_TEXT[s])));
}

// exVat: הזמנה של סיטונאי – כל שורה לפני מע"מ (החלטת המשתמש, סבב שני 29.10)
// שלב 2.7: שורה שהוחלפה או הורדה (stockStatus) מוצגת עם קו, בלי סכום, ועם הסבר
const LINE_GONE = { substituted: 'הוחלף בתחליף', removed: 'הוסר מההזמנה' };
function orderItems(items, exVat = false) {
  return h('ul', { class: 'order-items' }, (items || []).map((it) => {
    const gone = LINE_GONE[it.stockStatus];
    return h('li', { class: gone ? 'line-gone' : null },
      h('span', null, `${it.nameSnapshot || 'מוצר'}${it.colorSnapshot ? ` · ${it.colorSnapshot}` : ''} · ${it.packs === 1 ? 'חבילה אחת' : `${it.packs} חבילות`}`, gone ? h('em', { class: 'gone-note' }, ` (${gone})`) : null),
      gone ? null : h('strong', { class: 'line-sum' }, money(it.lineTotal), exVat ? h('span', { class: 'per' }, ' לפני מע"מ') : null));
  }));
}

// סיכום של סיטונאי: "סה"כ לפני מע"מ", "תוספת מע"מ", (משלוח), ורק בשורה האחרונה "סה"כ כולל מע"מ".
// p: { subtotalExVat, vatAmount, shippingFee?, total }. shipText – טקסט לשורת המשלוח, אם יש.
export function vatSummaryRows(p, shipText = null, totalText = null) {
  return [
    h('p', { class: 'sum-row' }, h('span', null, 'סה"כ לפני מע"מ'), h('strong', null, money(p.subtotalExVat))),
    h('p', { class: 'sum-row' }, h('span', null, 'תוספת מע"מ'), h('span', null, money(p.vatAmount))),
    shipText ? h('p', { class: 'sum-row' }, h('span', null, 'משלוח'), h('span', null, shipText)) : null,
    h('p', { class: 'sum-row sum-total' }, h('span', null, 'סה"כ כולל מע"מ'), h('strong', null, totalText || money(p.total))),
  ];
}

export async function orderView() {
  setTitle('ההזמנה שלכם');
  if (!pendingOrder) {
    return h('section', { class: 'wrap state' }, h('h1', null, 'ההזמנות שלכם נמצאות באזור האישי'),
      h('p', null, 'שלחנו לכם במייל קישור לאזור האישי.'), h('a', { class: 'btn btn-secondary', href: '#/me' }, 'לאזור האישי'));
  }
  const po = pendingOrder;
  const box = h('div', { class: 'order-box', 'aria-live': 'polite' });
  // === שלב 5.6א – התחלה === הודעת השרת כשתמונת העיצוב לא צורפה (מוצגת כטקסט בלבד, מעל מצב ההזמנה)
  const designNote = po.designNotice ? h('p', { class: 'note', role: 'status', 'data-design-notice': true }, po.designNotice) : null;
  const section = h('section', { class: 'wrap order-page' }, h('h1', null, `הזמנה ${po.orderNumber}`), designNote, box);
  // === שלב 5.6א – סוף ===
  let timer = null;
  let tries = 0;

  async function check() {
    let o;
    try { o = await API.getOrderByToken(po.token); } catch (e) {
      fill(box, errorBlock(e), retryBtn());
      return;
    }
    if (o.status === 'pending_payment') {
      fill(box, 
        h('p', { class: 'lead' }, 'דף התשלום נפתח בלשונית חדשה. אחרי האישור שם, ההזמנה תתעדכן כאן לבד.'),
        po.paymentUrl ? h('a', { class: 'btn btn-primary', href: po.paymentUrl, target: '_blank', rel: 'noopener' }, po.opened ? 'פתחו שוב את דף התשלום' : 'לדף התשלום') : null,
        h('p', { class: 'note' }, `סכום לתשלום: ${money(Number(o.creditUsed) > 0 ? o.amountDue : o.total) /* שלב 5.3 */}${o.installments > 1 ? ` ב-${o.installments} תשלומים` : ''}`),
        retryBtn('בדקו שוב'));
      if (++tries < 300 && section.isConnected) timer = setTimeout(check, 3000);
      return;
    }
    if (o.status === 'cancelled') {
      fill(box, h('p', { class: 'form-error' }, o.cancelReason === 'payment_abandoned'
        ? 'עבר הזמן לתשלום, וההזמנה בוטלה. העגלה שלכם עדיין כאן, ואפשר להזמין שוב.' : 'ההזמנה בוטלה.'),
      h('a', { class: 'btn btn-secondary', href: '#/cart' }, 'לעגלה'));
      return;
    }
    // ההזמנה התקבלה
    clearCart();
    say('ההזמנה התקבלה');
    // לקוח מחובר (למשל סיטונאי): הסכומים המלאים מ-order_pricing, כולל "לפני מע"מ"
    const signedIn = !!(await API.myCustomer().catch(() => null));
    const pricing = signedIn ? await API.myOrderPricing(po.orderId) : null;
    const exVat = pricing?.pricesIncludeVat === false;
    const ship = Number(o.shippingFee) > 0 ? money(o.shippingFee) : null;
    fill(box,
      h('p', { class: 'ok-big' }, 'תודה! ההזמנה התקבלה ✓'),
      // שלב 5.3: הזמנה ששולמה כולה ביתרת זיכוי – אין מסגרת בכרטיס
      h('p', null, Number(o.creditUsed) > 0 && Number(o.amountDue) === 0 && o.shippingFee !== null && o.shippingFee !== undefined /* סבב 2: משלוח שעוד לא נקבע */ ? 'ההזמנה שולמה מיתרת הזיכוי שלכם, ולא נדרש תשלום בכרטיס.'
        : o.status === 'received' && pricing?.authorizedAmount == null && pricing ? 'ההזמנה נרשמה בכרטיס שלכם.' : 'נשמרה מסגרת בכרטיס, ועוד לא חויבתם. החיוב יהיה רק אחרי שנבדוק שיש הכול.'),
      timeline(o.status, o.fulfillment),
      orderItems(o.items, exVat),
      exVat ? vatSummaryRows(pricing, ship) : h('p', { class: 'sum-row sum-total' }, h('span', null, 'סך הכול'), h('strong', null, money(o.total))),
      Number(o.creditUsed) > 0 ? creditRows({ creditApplied: o.creditUsed, amountDue: o.amountDue, shippingPending: o.shippingFee === null || o.shippingFee === undefined }) : null, // שלב 5.3
      signedIn ? h('a', { class: 'btn btn-secondary', href: '#/me' }, 'לאזור האישי')
        : h('p', { class: 'eta' }, 'שלחנו לכם קישור למייל, כדי לראות את ההזמנה באזור האישי.',
          o.contact?.email ? [h('br'), h('bdi', { class: 'note' }, o.contact.email)] : null));
    pendingOrder = null;
  }
  const retryBtn = (label = 'נסו שוב') => h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => { clearTimeout(timer); check(); } }, label);

  box.append(h('p', { role: 'status' }, 'בודקים את מצב ההזמנה…'));
  check();
  return section;
}

// ---------- כניסה ----------
let loginToken = null; // הקוד מהקישור במייל – בזיכרון בלבד
export const setLoginToken = (t) => { loginToken = t; };

export async function loginView() {
  setTitle('כניסה לאזור האישי');
  if (await API.currentUser().catch(() => null)) { location.hash = '#/me'; return h('p', null, ''); }
  const parts = [];
  if (loginToken) {
    const remember = checkbox('remember-link', 'לזכור אותי במכשיר הזה', true);
    const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const btn = h('button', { type: 'submit', class: 'btn btn-primary' }, 'כניסה לאזור האישי');
    const f = h('form', { class: 'login-box' }, h('h2', null, 'הקישור מהמייל'), remember.wrap, err, btn);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true;
      try {
        await API.redeemLoginLink(loginToken, remember.input.checked);
        loginToken = null;
        location.hash = '#/me';
      } catch (ex) {
        loginToken = null;
        err.textContent = API.errorText(ex);
        err.hidden = false;
        btn.disabled = false;
      }
    });
    parts.push(f);
  }

  // קישור כניסה במייל
  const em = field('login-email', 'המייל שאיתו הזמנתם', { type: 'email', autocomplete: 'email', dir: 'ltr', maxlength: 254 });
  const msg = h('p', { role: 'status', class: 'ok-text' });
  const sendBtn = h('button', { type: 'submit', class: loginToken ? 'btn btn-secondary' : 'btn btn-primary' }, 'שלחו לי קישור כניסה');
  const linkForm = h('form', { class: 'login-box', novalidate: true }, h('h2', null, loginToken ? 'או: קישור חדש' : 'לקוחות פרטיים: כניסה בקישור למייל'),
    h('p', null, 'בלי סיסמה ובלי קוד: נשלח לכם קישור, והוא תקף לזמן קצר.'), em.wrap, msg, sendBtn);
  linkForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = '';
    if (!EMAIL_RE.test(em.input.value.trim())) { setErr(em, 'כתבו כתובת מייל תקינה'); em.input.focus(); return; }
    setErr(em, '');
    sendBtn.disabled = true;
    try {
      const r = await API.sendLoginLink(em.input.value.trim());
      msg.textContent = r?.message || 'אם המייל רשום אצלנו, שלחנו אליו קישור כניסה.';
    } catch (ex) { setErr(em, API.errorText(ex)); }
    sendBtn.disabled = false;
  });
  parts.push(linkForm);

  // כניסת סיטונאים
  const wEmail = field('w-email', 'מייל', { type: 'email', autocomplete: 'username', dir: 'ltr', maxlength: 254 });
  const wPass = field('w-pass', 'סיסמה', { type: 'password', autocomplete: 'current-password', maxlength: 200 });
  const wRemember = checkbox('w-remember', 'לזכור אותי במכשיר הזה', true);
  const wErr = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const wBtn = h('button', { type: 'submit', class: 'btn btn-secondary' }, 'כניסת סיטונאים');
  const wForm = h('form', { class: 'login-box', novalidate: true }, h('h2', null, 'לקוחות סיטונאיים'),
    h('p', { class: 'note' }, 'כניסה לסיטונאים בסיסמה בלבד (בלי קישור במייל). את פרטי הכניסה שלחנו לכם כשפתחנו את הכרטיס.'), wEmail.wrap, wPass.wrap, wRemember.wrap, wErr, wBtn);
  wForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    wErr.hidden = true;
    if (!EMAIL_RE.test(wEmail.input.value.trim()) || !wPass.input.value) { wErr.textContent = 'כתבו מייל וסיסמה.'; wErr.hidden = false; return; }
    wBtn.disabled = true;
    try {
      await API.signInWholesale(wEmail.input.value.trim(), wPass.input.value, wRemember.input.checked);
      wPass.input.value = '';
      location.hash = '#/me';
    } catch (ex) {
      wPass.input.value = '';
      // לא מגלים אם המייל קיים: אותה הודעה לכל כישלון
      wErr.textContent = String(ex?.code || '').includes('too-many') ? 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.' : 'המייל או הסיסמה לא נכונים.';
      wErr.hidden = false;
    }
    wBtn.disabled = false;
  });
  parts.push(wForm);

  // שלב 3.5: גולש שיש לו מועדפים במכשיר רואה אותם גם כאן (אחרי הכניסה מוצעת "העברה לכרטיס")
  return h('section', { class: 'wrap login-page' }, h('h1', null, 'האזור שלי'), h('div', { class: 'login-cols' }, parts), favoritesBox({ onlyIfAny: true }));
}

// ---------- אזור אישי ----------
// ---------- שלב 2.7: האזור האישי – אישור שינוי, חשבוניות, שוטף ובקשות ----------
const DOC_LABEL = { tax_invoice_receipt: 'חשבונית מס/קבלה', tax_invoice: 'חשבונית מס', credit_invoice: 'חשבונית זיכוי', receipt: 'קבלה' };
const PAY_LABEL = { open: 'פתוחה', to_collect: 'עבר המועד', paid: 'שולמה' };
const REQ_LABEL = { new: 'התקבלה', checking: 'בבדיקה', available: 'אפשר להשיג', unavailable: 'לא אפשרי כרגע', added_to_order: 'נוספה להזמנה' };
const IL = 'Asia/Jerusalem';
const dmy = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(String(iso)) ? String(iso).split('-').reverse().join('.') : new Date(iso).toLocaleDateString('he-IL', { timeZone: IL }));
// "28.10 14:05", בשעון ישראל
const dayTime = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', timeZone: IL })} ${d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: IL })}`;
};
const lineName = (it) => (it ? `${it.nameSnapshot || 'מוצר'}${it.colorSnapshot ? ` · ${it.colorSnapshot}` : ''}` : 'מוצר');

// מה השתנה בהזמנה, במילים: מתוך order_items ו-order_pricing בלבד (אין חישוב בדפדפן)
function changeRows(o) {
  const byId = new Map((o.items || []).map((x) => [x.id, x]));
  const plById = new Map((o.pricing?.items || []).map((x) => [x.itemId, x]));
  const rows = [];
  let substitution = false;
  for (const pl of o.pricing?.items || []) {
    if (pl.removed === true) {
      const sub = pl.substitutedBy ? byId.get(pl.substitutedBy) : null;
      if (sub) { substitution = true; rows.push(`${lineName(byId.get(pl.itemId))} לא היה במלאי. במקומו: ${lineName(sub)} (${sub.packs === 1 ? 'חבילה אחת' : `${sub.packs} חבילות`}, ${money(plById.get(pl.substitutedBy)?.lineTotal)})`); } else rows.push(`${lineName(byId.get(pl.itemId))} לא היה במלאי, והוסר מההזמנה`);
    } else if (pl.addedFromRequestId) {
      rows.push(`השגנו את המוצר שביקשתם: ${lineName(byId.get(pl.itemId))} (${pl.packs === 1 ? 'חבילה אחת' : `${pl.packs} חבילות`}, ${money(pl.lineTotal)}). להוסיף להזמנה?`);
    }
  }
  if (o.pricing?.shippingFeeSetBy && o.pricing.shippingFeeSetBy !== 'auto') rows.push(`מחיר המשלוח נקבע: ${money(o.pricing.shippingFee)}`);
  if (!rows.length) rows.push('הסכום להזמנה עודכן');
  return { rows, substitution };
}

// בקשת אישור: בראש העמוד. הסכום מגיע מהשרת (order_pricing.customerApproval.amount); השרת בודק שהוא עדיין הנוכחי.
function approvalCard(o, support) {
  const { rows, substitution } = changeRows(o);
  const amount = o.pricing.customerApproval.amount;
  const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const help = h('div', { class: 'note help-box', hidden: true, id: `rm-${o.id}` },
    h('p', null, 'רוצים שנוריד את המוצר במקום התחליף? התקשרו או כתבו לנו, ונעדכן את ההזמנה והסכום.'),
    h('div', { class: 'help-links' }, supportLinks(support)));
  const yes = h('button', { type: 'button', class: 'btn btn-primary', onclick: async () => {
    yes.disabled = true; yes.textContent = 'שולחים…'; err.hidden = true;
    try {
      await API.approveChange(o.id, amount);
      say('אישרתם את הסכום החדש');
      window.dispatchEvent(new HashChangeEvent('hashchange')); // טוענים את הדף מחדש מהשרת
    } catch (e) {
      fill(err, ...errorBlock(e).childNodes, h('button', { type: 'button', class: 'btn btn-quiet btn-sm', onclick: () => window.dispatchEvent(new HashChangeEvent('hashchange')) }, 'רענון הסכום'));
      err.hidden = false; yes.disabled = false; yes.textContent = 'מאשר את הסכום החדש';
    }
  } }, 'מאשר את הסכום החדש');
  const instead = substitution ? h('button', { type: 'button', class: 'btn btn-secondary', 'aria-expanded': 'false', 'aria-controls': help.id, onclick: (ev) => {
    help.hidden = !help.hidden; ev.currentTarget.setAttribute('aria-expanded', String(!help.hidden));
  } }, 'תורידו את המוצר במקום תחליף') : null;
  return h('article', { class: 'order-card approval-card', 'aria-label': `בקשת אישור להזמנה ${o.orderNumber || ''}` },
    h('h3', null, `הזמנה ${o.orderNumber || ''} – צריך את האישור שלכם`),
    h('p', null, 'לפני שנחייב, יש שינוי בהזמנה:'),
    h('ul', { class: 'change-list' }, rows.map((r) => h('li', null, r))),
    h('p', { class: 'sum-row sum-total' }, h('span', null, 'הסכום החדש'), h('strong', null, money(amount))),
    err, h('div', { class: 'approval-actions' }, yes, instead), help);
}
function supportLinks(sup) {
  const digits = (x) => String(x || '').replace(/[^\d]/g, '');
  return [
    sup?.phone ? h('a', { href: `tel:${digits(sup.phone)}` }, `טלפון: ${sup.phone}`) : null,
    sup?.whatsapp ? h('a', { href: `https://wa.me/972${digits(sup.whatsapp).replace(/^0/, '')}`, rel: 'noopener', target: '_blank' }, `וואטסאפ: ${sup.whatsapp}`) : null,
    h('a', { href: '#/help' }, 'שירות לקוחות'),
  ].filter(Boolean);
}

// "איך ומתי אישרת" (אפיון 4.7). שם העובד לא מגיע ללקוח (אין לו גישה לפרטי עובדים), ולכן "הצוות שלנו".
function approvalRecord(o) {
  const a = o.customerApproval;
  if (!a || a.answer !== 'approved') return null;
  const when = dayTime(a.answeredAt);
  const amt = o.pricing?.customerApproval?.amount;
  return h('p', { class: 'note approval-record' }, `${a.method === 'phone' ? 'אישרתם בשיחת טלפון עם הצוות שלנו' : 'אישרתם את הסכום החדש באתר'}${amt != null ? ` (${money(amt)})` : ''}, ${when}`);
}

function invoiceRow(inv) {
  const status = inv.paymentStatus ? PAY_LABEL[inv.paymentStatus] : null;
  const btn = h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: async () => {
    // החלון נפתח מיד בלחיצה (אחרת הדפדפן חוסם), והכתובת נקבעת כשהשרת עונה
    const win = window.open('', '_blank');
    btn.disabled = true;
    try {
      const url = await API.invoiceDownloadUrl(inv.pdfPath);
      if (win) { win.opener = null; win.location.href = url; } else location.href = url;
    } catch (e) {
      if (win) win.close();
      msg.textContent = API.errorText(e);
    }
    btn.disabled = false;
  } }, 'הורדה (PDF)');
  const msg = h('span', { class: 'form-error', role: 'status' });
  return h('li', { class: 'invoice-row' },
    h('span', null, `${DOC_LABEL[inv.docType] || 'חשבונית'} מס' ${inv.number}`,
      h('span', { class: 'order-date' }, ` · ${inv.issuedAt ? dmy(inv.issuedAt) : ''}${inv.orderNumber ? ` · הזמנה ${inv.orderNumber}` : ''}`),
      inv.dueDate ? h('span', { class: 'note' }, ` · לתשלום עד ${dmy(inv.dueDate)}${status ? ` (${status})` : ''}`) : null),
    h('strong', { class: 'line-sum' }, money(inv.total)),
    inv.pdfPath ? btn : h('span', { class: 'note' }, 'הקובץ בדרך'), msg);
}

export async function meView() {
  const user = await API.currentUser().catch(() => null);
  if (!user) return loginView();
  setTitle('האזור שלי');
  const c = await API.myCustomer();
  const actions = accountActions();
  if (!c) {
    return h('section', { class: 'wrap state' }, h('h1', null, 'החשבון הזה אינו כרטיס לקוח'),
      h('p', null, 'אפשר להזמין באתר גם בלי כרטיס.'), actions);
  }
  const wholesale = c.type === 'customer_wholesale';
  const [orders, invoices, terms, requests, settings] = await Promise.all([
    API.myOrders(c.uid),
    API.myInvoices(c.uid).catch(() => []),
    wholesale ? API.myWholesaleTerms(c.uid) : Promise.resolve(null),
    API.myProductRequests(c.uid),
    getPublicSettings().catch(() => ({})),
  ]);
  const credits = await API.myCredits(c.uid); // שלב 5.3
  const open = orders.filter((o) => !['completed', 'cancelled'].includes(o.status));
  const past = orders.filter((o) => ['completed', 'cancelled'].includes(o.status));
  const first = String(c.name || '').replace(/^דמו – /, '').split(/\s+/)[0];
  const stop = await API.orderStopReason();
  const waiting = open.filter((o) => o.hold === 'awaiting_customer_approval' && o.pricing?.customerApproval && o.pricing.customerApproval.answer == null && o.pricing.customerApproval.amount != null);
  const invoicesOf = (o) => invoices.filter((i) => i.orderId === o.id);

  const orderCard = (o, isOpen) => h('article', { class: 'order-card' },
    h('h3', null, `הזמנה ${o.orderNumber || ''}`, h('span', { class: 'order-date' }, o.createdAt ? ` · ${new Date(o.createdAt).toLocaleDateString('he-IL')}` : '')),
    h('p', { class: 'order-status' }, STATUS_TEXT[o.status] || o.status),
    o.hold === 'awaiting_customer_approval' ? h('p', { class: 'tag-tint' }, 'מחכים לאישור שלכם') : null,
    o.hold === 'payment_retry' ? h('p', { class: 'tag-tint' }, 'ממתינים להשלמת התשלום בקישור שנשלח למייל שלכם') : null,
    isOpen && o.status !== 'pending_payment' ? timeline(o.status, o.fulfillment) : null,
    isOpen ? h('p', { class: 'eta' }, o.estimatedDate ? `צפי אספקה (עודכן על ידי הצוות שלנו): ${new Date(o.estimatedDate).toLocaleDateString('he-IL')}`
      : 'צפי האספקה יופיע כאן ברגע שנבדוק את ההזמנה.') : null,
    // שלב 2.13: זמן האיסוף שתואם (או שונה) – כפי שהשרת שמר. date ו-start כבר בשעון ישראל, ולכן בלי המרה של Date
    isOpen && o.fulfillment === 'pickup' && o.pickupSlot && o.pickupSlot.date ? h('p', { class: 'eta pickup-slot' }, `זמן איסוף: ${dmy(o.pickupSlot.date)}${o.pickupSlot.start ? `, ${o.pickupSlot.start}` : ''}`) : null,
    o.paymentTerms === 'deferred' ? h('p', { class: 'note' }, 'תשלום בשוטף – החשבונית תישלח במסירה') : null,
    approvalRecord(o),
    orderItems((o.items || []).map((it) => ({ ...it, lineTotal: (o.pricing?.items || []).find((p) => p.itemId === it.id)?.lineTotal })), o.pricing?.pricesIncludeVat === false),
    o.pricing?.pricesIncludeVat === false
      ? vatSummaryRows(o.pricing, Number(o.pricing.shippingFee) > 0 ? money(o.pricing.shippingFee) : null)
      : h('p', { class: 'sum-row sum-total' }, h('span', null, 'סך הכול'), h('strong', null, money(o.pricing?.total))),
    Number(o.pricing?.creditUsed) > 0 ? h('p', { class: 'sum-row ok-text credit-row' }, h('span', null, o.pricing.creditReturnedAt ? 'תשלום מיתרת זיכוי (הוחזר ליתרה)' : 'תשלום מיתרת זיכוי'), h('span', null, `−${money(o.pricing.creditUsed)}`)) : null, // שלב 5.3
    invoicesOf(o).length ? h('ul', { class: 'invoice-list' }, invoicesOf(o).map(invoiceRow)) : null,
    h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => {
      let n = 0;
      for (const it of o.items || []) if (it.productId && it.variantId && it.packs && !LINE_GONE[it.stockStatus]) { addToCart(it.productId, it.variantId, it.packs); n++; }
      say(n ? 'המוצרים מההזמנה נוספו לעגלה' : 'אין מוצרים להוספה');
      location.hash = '#/cart';
    } }, 'הזמינו שוב בלחיצה'));

  // סיטונאי בשוטף: המספרים כפי שהשרת שמר (wholesale_terms), בלי חישוב בדפדפן
  const deferredBox = wholesale && terms && terms.openBalance !== undefined ? h('section', { class: 'order-card deferred-box', 'aria-label': 'תשלום בשוטף' },
    h('h2', null, 'תשלום בשוטף'),
    h('p', { class: 'sum-row sum-total' }, h('span', null, 'יתרה לתשלום'), h('strong', { 'data-balance': true }, money(terms.openBalance))),
    terms.nextDueDate ? h('p', { class: 'sum-row' }, h('span', null, 'המועד הקרוב לתשלום'), h('span', null, dmy(terms.nextDueDate))) : null,
    Number(terms.overdueBalance) > 0 ? h('p', { class: 'form-error' }, `מתוך היתרה, ${money(terms.overdueBalance)} עברו את המועד. נשמח לעזור – צרו קשר עם שירות הלקוחות.`) : null) : null;

  const requestsBox = h('div', null,
    h('h2', null, 'בקשות למוצרים שאין באתר'),
    requests.length ? h('ul', { class: 'order-items' }, requests.map((r) => h('li', null,
      h('span', null, `${r.text}${r.qty > 1 ? ` · ${r.qty}` : ''}`), h('strong', null, `${REQ_LABEL[r.status] || r.status}${r.status === 'available' && r.price != null ? ` · ${money(r.price)}` : ''}`)))) : h('p', null, 'עוד לא ביקשתם מוצר שאין באתר.'),
    h('a', { class: 'btn btn-secondary btn-sm', href: '#/request' }, 'לא מצאתם מוצר? בקשו אותו'));

  return h('section', { class: 'wrap me-page' },
    h('h1', null, first ? `שמחים לראות אותך שוב, ${first}` : 'האזור שלי'),
    wholesale ? h('p', { class: 'tag-tint' }, 'לקוח סיטונאי: בדף המוצר ובעגלה מוצגים המחירים האישיים שלכם, לפני מע"מ') : null,
    stop ? h('p', { class: 'form-error', role: 'status' }, stop) : null,
    waiting.length ? h('div', { class: 'approval-area', role: 'region', 'aria-label': 'בקשות אישור' }, waiting.map((o) => approvalCard(o, settings.support))) : null,
    deferredBox,
    creditBalanceBox(credits), // שלב 5.3
    h('div', { class: 'me-cols' },
      h('div', null,
        h('h2', null, 'ההזמנות הפתוחות'),
        open.length ? open.map((o) => orderCard(o, true)) : h('p', null, 'אין כרגע הזמנות פתוחות.'),
        h('p', { class: 'note' }, 'צריכים עזרה עם הזמנה קיימת? ', h('a', { href: '#/help' }, 'שירות הלקוחות שלנו ישמח לעזור'), '.')),
      h('div', null,
        h('h2', null, 'הזמנות קודמות'),
        past.length ? past.map((o) => orderCard(o, false)) : h('p', null, 'עוד אין הזמנות קודמות.'),
        h('h2', null, 'החשבוניות שלי'),
        invoices.length ? h('ul', { class: 'invoice-list' }, invoices.map(invoiceRow)) : h('p', null, 'חשבוניות יופיעו כאן אחרי החיוב.'),
        requestsBox,
        favoritesBox(), // שלב 3.5: "המועדפים שלך"
        h('p', { class: 'note' }, 'שולחנות שמורים יופיעו כאן בהמשך.'),
        actions)));
}

// === שלב 5.3 – התחלה === "יתרת זיכוי" באזור האישי: הסכום הכולל שאפשר להשתמש בו, וכל זיכוי עם היתרה והתוקף שלו.
// מוצג רק כשיש זיכויים. הנתונים כפי שהשרת שמר (credits), בלי חישוב של סכום לתשלום.
const CREDIT_STATUS = { active: 'בתוקף', used: 'נוצל', expired: 'פג תוקף', revoked: 'בוטל' };
function creditBalanceBox(credits) {
  if (!Array.isArray(credits) || !credits.length) return null;
  const usable = credits.filter(API.creditUsable);
  const total = usable.reduce((s, c) => s + ag(c.remaining), 0);
  return h('section', { class: 'order-card credit-balance', id: 'credit-balance', 'aria-label': 'יתרת זיכוי' },
    h('h2', null, 'יתרת זיכוי'),
    h('p', { class: 'sum-row sum-total' }, h('span', null, 'אפשר להשתמש עכשיו'), h('strong', { 'data-credit-balance': true }, shekel(total))),
    h('ul', { class: 'order-items' }, credits.map((c) => h('li', { 'data-credit': c.id },
      h('span', null, `${c.reason || 'זיכוי'} · ${API.creditUsable(c) ? `בתוקף עד ${dmy(c.expiresAt)}` : c.status === 'active' && Number(c.remaining) > 0 ? CREDIT_STATUS.expired : (CREDIT_STATUS[c.status] || c.status)}`),
      h('strong', null, API.creditUsable(c) ? `${money(c.remaining)} מתוך ${money(c.amount)}` : money(c.amount))))),
    total > 0 ? h('p', { class: 'note' }, 'בקופה אפשר לסמן "השתמשו ביתרת זיכוי". היתרה משלמת על המוצרים, לא על דמי המשלוח.') : null);
}
// === שלב 5.3 – סוף ===

function accountActions() {
  const msg = h('p', { role: 'status', class: 'note' });
  const confirm = h('div', { class: 'confirm', hidden: true, role: 'group', 'aria-label': 'להתנתק מכל המכשירים?' },
    h('span', null, 'להתנתק בכל המכשירים, כולל זה?'),
    h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: async () => {
      try { await API.signOutEverywhere(); location.hash = '#/'; say('התנתקתם מכל המכשירים'); } catch (e) { msg.textContent = API.errorText(e); }
    } }, 'כן, התנתקו מהכול'),
    h('button', { type: 'button', class: 'btn btn-quiet btn-sm', onclick: () => { confirm.hidden = true; allBtn.focus(); } }, 'ביטול'));
  confirm.addEventListener('keydown', (e) => { if (e.key === 'Escape') { confirm.hidden = true; allBtn.focus(); } });
  const allBtn = h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => { confirm.hidden = false; confirm.querySelector('button').focus(); } }, 'התנתק מכל המכשירים');
  return h('div', { class: 'account-actions' },
    h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: async () => { await API.signOut(); location.hash = '#/'; say('התנתקתם'); } }, 'התנתק'),
    allBtn, confirm, msg);
}

// ---------- שלב 2.7: בקשה למוצר שאין באתר ----------
export async function requestView() {
  setTitle('בקשה למוצר');
  const c = await API.myCustomer().catch(() => null);
  const orders = c ? (await API.myOrders(c.uid).catch(() => [])).filter((o) => !['completed', 'cancelled', 'delivered', 'pending_payment'].includes(o.status)) : [];
  const what = field('rq-text', 'מה המוצר?', { maxlength: 200, required: true, autocomplete: 'off' });
  const qty = field('rq-qty', 'כמה?', { type: 'number', min: 1, max: 9999, step: 1, value: 1, inputmode: 'numeric' });
  const details = field('rq-details', 'פרטים שיעזרו לנו למצוא אותו (לא חובה)', { maxlength: 500, autocomplete: 'off' });
  const link = field('rq-link', 'קישור למוצר (לא חובה)', { type: 'url', dir: 'ltr', maxlength: 300, autocomplete: 'off' });
  const email = c ? null : field('rq-email', 'לאן לשלוח עדכון? כתובת מייל', { type: 'email', dir: 'ltr', maxlength: 254, autocomplete: 'email' });
  const orderSel = orders.length ? h('select', { id: 'rq-order', name: 'rq-order' }, h('option', { value: '' }, 'בלי קישור להזמנה'),
    orders.map((o) => h('option', { value: o.id }, `הזמנה ${o.orderNumber || ''}`))) : null;
  const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const form = h('form', { class: 'checkout-form request-form', novalidate: true });
  const done = h('div', { class: 'state', role: 'status', hidden: true },
    h('p', { class: 'ok-big' }, 'קיבלנו, תודה!'),
    h('p', null, 'נבדוק אם אפשר להשיג את המוצר ונעדכן אתכם בהודעה. זה תהליך ידני: אין התחייבות להשיג את המוצר או לזמן.'),
    h('a', { class: 'btn btn-secondary', href: '#/shelf' }, 'חזרה לחנות'));
  const send = h('button', { type: 'submit', class: 'btn btn-primary' }, 'שליחת הבקשה');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    let first = null;
    const need = (f, ok, msg) => { setErr(f, ok ? '' : msg); if (!ok && !first) first = f.input; };
    need(what, what.input.value.trim().length >= 2, 'כתבו מה המוצר');
    need(qty, Number.isInteger(Number(qty.input.value)) && Number(qty.input.value) >= 1 && Number(qty.input.value) <= 9999, 'כתבו מספר שלם, 1 ומעלה');
    if (email) need(email, EMAIL_RE.test(email.input.value.trim()), 'כתבו כתובת מייל תקינה');
    if (link.input.value.trim()) need(link, /^https?:\/\/\S+$/i.test(link.input.value.trim()), 'כתבו כתובת שמתחילה ב-http או https');
    if (first) { first.focus(); return; }
    send.disabled = true; send.textContent = 'שולחים…';
    try {
      await API.submitProductRequest({
        text: what.input.value.trim(), qty: Number(qty.input.value),
        ...(details.input.value.trim() ? { details: details.input.value.trim() } : {}),
        ...(link.input.value.trim() ? { link: link.input.value.trim() } : {}),
        ...(email ? { contact: { email: email.input.value.trim() } } : {}),
        ...(orderSel && orderSel.value ? { orderId: orderSel.value } : {}),
      });
      form.hidden = true; done.hidden = false; say('הבקשה נשלחה');
    } catch (ex) {
      fill(err, ...errorBlock(ex).childNodes); err.hidden = false; err.focus?.();
      send.disabled = false; send.textContent = 'שליחת הבקשה';
    }
  });
  form.append(what.wrap, qty.wrap, details.wrap, link.wrap, email ? email.wrap : null,
    orderSel ? h('div', { class: 'field' }, h('label', { for: 'rq-order' }, 'לקשר להזמנה פתוחה? (לא חובה)'), orderSel) : null,
    err, h('div', { class: 'action-bar' }, send));
  return h('section', { class: 'wrap request-page' }, h('h1', null, 'לא מצאתם מוצר? בקשו אותו'),
    h('p', null, 'ספרו לנו מה חיפשתם, ונבדוק אם אפשר להשיג. אם הבקשה קשורה להזמנה פתוחה שעוד לא חויבה, נוסיף את המוצר להזמנה ותאשרו את הסכום החדש לפני החיוב.'),
    form, done);
}

// ---------- שירות לקוחות, רעיונות ותקנון ----------
export async function helpView() {
  setTitle('שירות לקוחות');
  const s = await getPublicSettings();
  const sup = s.support || {};
  const digits = (x) => String(x || '').replace(/[^\d]/g, '');
  const card = (cls, title, value, href) => h('a', { class: `help-card ${cls}`, href, rel: 'noopener', target: href.startsWith('http') ? '_blank' : null },
    h('span', { class: 'help-title' }, title), h('span', { class: 'help-value', dir: 'ltr' }, value));
  return h('section', { class: 'wrap help-page' },
    h('h1', null, 'נשמח לעזור – איך נוח לכם?'),
    h('div', { class: 'help-cards' },
      sup.whatsapp ? card('wa', 'וואטסאפ', sup.whatsapp, `https://wa.me/972${digits(sup.whatsapp).replace(/^0/, '')}`) : null,
      sup.phone ? card('tel', 'טלפון', sup.phone, `tel:${digits(sup.phone)}`) : null,
      sup.email ? card('mail', 'מייל', sup.email, `mailto:${sup.email}`) : null),
    h('p', { class: 'tag-tint' }, 'ביטול או שינוי הזמנה נעשים דרך שירות הלקוחות בלבד'),
    sup.hours ? h('p', null, `שעות: ${sup.hours}`) : null,
    h('p', null, `החנות: ${s.store?.address || ADDRESS}`),
    h('p', null, h('a', { href: '#/ideas' }, 'יש לכם רעיון לשיפור? נשמח לשמוע')));
}

export function ideasView() {
  setTitle('רעיונות לשיפור');
  return h('section', { class: 'wrap state' }, h('h1', null, 'יש לכם רעיון? נשמח לשמוע'),
    h('p', null, 'הטופס לשליחת רעיון ייפתח בקרוב. בינתיים אפשר לכתוב לנו דרך שירות הלקוחות.'),
    h('a', { class: 'btn btn-secondary', href: '#/help' }, 'לשירות הלקוחות'));
}

export function termsView() {
  setTitle('תקנון');
  return h('section', { class: 'wrap state' }, h('h1', null, 'תקנון האתר'),
    h('p', null, 'התקנון נמצא בהכנה ויעבור בדיקה של עורך דין לפני שהאתר ייפתח ללקוחות. זה אתר בדיקה עם נתוני דמו.'),
    h('a', { class: 'btn btn-secondary', href: '#/checkout' }, 'חזרה לתשלום'));
}
