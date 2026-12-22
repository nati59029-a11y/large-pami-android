'use strict';
// 0.1.58 (שלב 3): תשובות מומצאות של כספית המדומה ל-GET /bo/promotions/{id} ו-/get_barcodes – במבנה המפתחות האמיתי (דוח ההיכרות 0.1.40:
// { promotion:{ …, data:{ is_item_groups_promotion, salim:[[ { selectAllMode, filter, manualySelectedRows:[…] } ]] } } }). כל הערכים מומצאים.
// בשורות הפריט ובמבצע יש גם שדות שאסור שיגיעו לשרת (שם פריט, ספק, קבוצת לקוחות, משתמש) – SECRET.
const SECRET = ['פריט סודי', 'ספק דמה בע"מ', 'יוסי המשתמש', 'tok_promo_xyz', 'קבוצת זהב'];
const pad = (n) => String(n).padStart(2, '0');
// id → מבצע. רוב המבצעים: "X ב-Y ₪" פשוט, פעיל, רמה אחת, שני אובייקטים ב-salim[0]. חריגים (כמו בכספית האמיתית):
//   505 – is_active false · 507 – promotion_as_discount · 510 – פריט במשקל · 511 – פעם אחת בעסקה · 512 – מדרגות (discount_percent2) ·
//   513 – כמות 3.01 · 514 – קבוצת לקוחות · 515 – selectAllMode · 509 – יש ברקוד מבצע (get_barcodes) · 516 – קוד פריט ארוך / אובייקט במקום קוד
function promo(id) {
  const k = id - 500, q = 1 + (k % 5);
  const row = (c, b) => ({ code: c, barcode: b, name: 'פריט סודי ' + c, search: c, primary_category: 'משקאות', secondary_category: null, supplier: 'ספק דמה בע"מ', locked: false, no_vat: false, hide_from_menu: false, has_weight: id === 510 });
  const P = {
    id, name: 'מבצע ' + k + ' – ' + q + ' ב-' + (q * 5), is_active: id !== 505, discount_type: 'Fix', discount_value: (q * 5).toFixed(2), minimum_buy_quantity: id === 513 ? 3.01 : q,
    minimum_buy_amount: 1, allow_multiple_times_same_sale: id !== 511, allow_with_other_promotions: true, priority: 1, promotion_as_discount: id === 507, has_barcode: false,
    from_date: '2026-12-01 00:00:00', to_date: '2027-01-' + pad(1 + (k % 28)) + ' 23:59:00',
    start_hour: 0, end_hour: 0, start_minute: 0, end_minute: 0, is_happy_hour: null, happy_hour_days: null, happy_hour_starting_minutes: 0,
    customer_group_id: id === 514 ? 7 : null, customer_group: id === 514 ? { id: 7, name: 'קבוצת זהב' } : null, is_club_member_only: null, club_memeber_promotion_type: null,
    discount_percent1: null, discount_percent2: id === 512 ? 10 : null, discount_percent3: null, discount_percent4: null, quantity_sal2: null, quantity_sal3: null, quantity_sal4: null,
    created_by: { id: 3, name: 'יוסי המשתמש' }, api_token: 'tok_promo_xyz',
    data: {
      is_item_groups_promotion: false,
      salim: [[
        { selectAllMode: id === 515, filter: { by_code: '', by_barcode: '' }, manualySelectedRows: [row(String(100 + k), '72900' + String(id).padStart(8, '0')), row(String(200 + k), '')] },
        { selectAllMode: false, filter: { by_code: '', by_barcode: '' }, manualySelectedRows: id === 516 ? [row('X'.repeat(40), '1'), row({ name: 'פריט סודי' }, null)] : [row(String(100 + k), '72900' + String(id).padStart(8, '0'))] },
      ]],
    },
  };
  return { promotion: P };
}
const barcodes = (id) => ({ promotion_barcodes: id === 509 ? [{ id: 1, promotion_id: id, barcode: '7299999' + String(id).padStart(6, '0') }] : [] });
module.exports = { promo, barcodes, SECRET };
