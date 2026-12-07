'use strict';
// שלב 1: בדיקות "תיקייה × תפקיד × פעולה" ל-Storage, לפי permissions-matrix.json (stage1.storage).

const { describe, it, before } = require('node:test');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const matrix = require('./permissions-matrix.json');
const H = require('./helpers');
const { UID, seedStage1, ctx } = require('./60-store-matrix');

const M = matrix.stage1;
const JPG = { contentType: 'image/jpeg' };
const MB = 1024 * 1024;
let seq = 0;
const fresh = (ext = 'jpg') => `f_${Date.now()}_${++seq}.${ext}`;
const up = (ref, data, meta) => new Promise((res, rej) => ref.put(data, meta).then(res, rej));
const PUBLIC = ['products/', 'inspirations/', 'staging_items/', 'table_bases/', 'categories/', 'site/banners/'];
const SAMPLE = {
  'products/': 'products/p_on/v1/front_1.webp', 'inspirations/': 'inspirations/i_now/frames/side/1.webp',
  'staging_items/': 'staging_items/s_on.png', 'table_bases/': 'table_bases/rect/1.webp',
  'categories/': 'categories/cat_on.webp', 'site/banners/': 'site/banners/b1.webp',
};

// שלב 2.3: לכל משתמש חשבונית משלו (מסמך ב-invoices עם buyerUid) וקובץ PDF שלה. מנהל ועובדים – גם הם, כדי שתנאי
// "רק שלו" ייבדק גם עליהם. המזהה: {docType}_{number}, כמו שהשרת יוצר.
const INV_UIDS = ['nobody', 'c_priv', 'c_whl', 'c_whl_off', 'u_off', 'u_emp', 'u_mgr', 'c_whl2'];
const INV_OF = (uid) => 'tax_invoice_receipt_' + (100 + INV_UIDS.indexOf(uid));
const OTHER_C = 'c_whl2';

async function seedFiles(env) {
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    for (const u of INV_UIDS) await db.doc('invoices/' + INV_OF(u)).set({ buyerUid: u, number: 100 + INV_UIDS.indexOf(u), docType: 'tax_invoice_receipt', total: 10, locked: true });
    const stInv = c.storage();
    for (const u of INV_UIDS) await stInv.ref(`invoices/2026/${INV_OF(u)}.pdf`).put(new Uint8Array([37, 80, 68, 70]), { contentType: 'application/pdf' });
    const st = c.storage();
    const files = [...Object.values(SAMPLE), 'product_photos_raw/p_on/raw_1.jpg', 'orders/o_open_c_priv/delivery/d1.jpg',
      'orders/o_open_c_priv/packing/p1.jpg', 'invoices/2026/1.pdf', 'customer_tables/td_c_priv/a.jpg', 'product_requests/pr_c_priv/a.jpg',
      'site/other/x.jpg', 'unlisted/x.jpg',
      // === שלב 3.2 – התחלה ===
      'inspiration_frames_raw/insp_a/raw_1.jpg',
      // === שלב 3.2 – סוף ===
      // === שלב 4.3 – התחלה === תמונות עיצוב: הזמנה פתוחה של כל לקוח, הזמנה סגורה של לקוח אחר, ושם קובץ אחר
      ...['c_priv', 'c_whl', 'c_whl_off', OTHER_C].map((u) => `orders/o_open_${u}/design/design.png`),
      `orders/o_done_${OTHER_C}/design/design.png`, `orders/o_open_${OTHER_C}/design/other.png`,
      // === שלב 4.3 – סוף ===
      // === שלב 4.6 – התחלה ===
      'models/pending/mj1/model.gltf', 'models/approved/mj1/model.gltf',
      // === שלב 4.6 – סוף ===
    ];
    for (const f of files) await st.ref(f).put(new Uint8Array([1, 2]), JPG);
    // === שלב 4.4 – התחלה ===
    // אישורי העלאה ל-customer_tables/: לכל משתמש (גם לצוות – כדי שהחסימה שלהם תיבדק עם אישור על שמם) עיצוב נפרד לכל פעולה
    const db44 = c.firestore();
    const soon = new Date(Date.now() + 3600 * 1000); const past = new Date(Date.now() - 60 * 1000);
    for (const u of [...CT_UIDS, OTHER_C]) {
      for (const k of CT_KINDS) {
        await db44.doc(`table_designs/${k}_${u}`).set({ ownerUid: u, photoUpload: { id: CT_TICKET(u), uid: u, expiresAt: k === 'tdupx' ? past : soon } });
      }
      await st.ref(`customer_tables/tdow_${u}/upload_${CT_TICKET(u)}`).put(new Uint8Array([1, 2]), JPG);
      await st.ref(`customer_tables/tdow_${u}/photo_${CT_TICKET(u)}.webp`).put(new Uint8Array([1, 2]), { contentType: 'image/webp' });
    }
    // === שלב 4.4 – סוף ===
  });
}

// === שלב 4.4 – התחלה ===
const CT_UIDS = ['nobody', 'c_priv', 'c_whl', 'c_whl_off', 'u_off', 'u_emp', 'u_mgr'];
const CT_KINDS = ['tdup', 'tdedge', 'tdupx', 'tdbig', 'tdpdf', 'tdow', 'tdname'];
const CT_TICKET = (u) => require('node:crypto').createHash('sha256').update('ticket-' + u).digest('hex').slice(0, 24);
// === שלב 4.4 – סוף ===
const OPS = {};
for (const k of PUBLIC) {
  OPS[k] = {
    'read':   (st) => st.ref(SAMPLE[k]).getMetadata(),
    'list':   (st) => st.ref(k.replace(/\/$/, '')).listAll(),
    'create': (st) => up(st.ref(k + fresh()), new Uint8Array([1]), JPG),
    'delete': (st) => st.ref(SAMPLE[k]).delete(),
  };
}
Object.assign(OPS, {
  'product_photos_raw/': {
    'read':             (st) => st.ref('product_photos_raw/p_on/raw_1.jpg').getMetadata(),
    'create-image':     (st) => up(st.ref('product_photos_raw/p_on/' + fresh()), new Uint8Array([1, 2, 3]), JPG),
    'create-too-big':   (st) => up(st.ref('product_photos_raw/p_on/' + fresh()), new Uint8Array(15 * MB + 1), JPG),
    'create-not-image': (st) => up(st.ref('product_photos_raw/p_on/' + fresh('pdf')), new Uint8Array([1]), { contentType: 'application/pdf' }),
    'overwrite':        (st) => up(st.ref('product_photos_raw/p_on/raw_1.jpg'), new Uint8Array([9]), JPG),
    'delete':           (st) => st.ref('product_photos_raw/p_on/raw_1.jpg').delete(),
  },
  'orders/{orderId}/packing|delivery/': {
    'read-delivery':         (st) => st.ref('orders/o_open_c_priv/delivery/d1.jpg').getMetadata(),
    'read-packing':          (st) => st.ref('orders/o_open_c_priv/packing/p1.jpg').getMetadata(),
    'create-delivery-image': (st) => up(st.ref('orders/o_open_c_priv/delivery/' + fresh()), new Uint8Array([1]), JPG),
    'create-packing-image':  (st) => up(st.ref('orders/o_open_c_priv/packing/' + fresh()), new Uint8Array([1]), JPG),
    'create-too-big':        (st) => up(st.ref('orders/o_open_c_priv/delivery/' + fresh()), new Uint8Array(5 * MB + 1), JPG),
    'create-not-image':      (st) => up(st.ref('orders/o_open_c_priv/delivery/' + fresh('txt')), new Uint8Array([1]), { contentType: 'text/plain' }),
    'create-other-kind':     (st) => up(st.ref('orders/o_open_c_priv/other/' + fresh()), new Uint8Array([1]), JPG),
    'overwrite':             (st) => up(st.ref('orders/o_open_c_priv/delivery/d1.jpg'), new Uint8Array([9]), JPG),
    'delete':                (st) => st.ref('orders/o_open_c_priv/delivery/d1.jpg').delete(),
  },
  // שלב 2.3: invoices/{year}/{invoiceId}.pdf. 'read' – קובץ בשם הישן (בלי סוג מסמך): אף אחד, גם לא מנהל.
  'invoices/': {
    'read':       (st) => st.ref('invoices/2026/1.pdf').getMetadata(),
    'read-own':   (st, me) => st.ref(`invoices/2026/${INV_OF(me)}.pdf`).getMetadata(),
    'read-other': (st) => st.ref(`invoices/2026/${INV_OF(OTHER_C)}.pdf`).getMetadata(),
    'list':       (st) => st.ref('invoices/2026').listAll(),
    'create':     (st) => up(st.ref('invoices/2026/tax_invoice_receipt_' + (900000 + (++seq)) + '.pdf'), new Uint8Array([1]), { contentType: 'application/pdf' }),
    'overwrite':  (st) => up(st.ref(`invoices/2026/${INV_OF(OTHER_C)}.pdf`), new Uint8Array([9]), { contentType: 'application/pdf' }),
    'delete':     (st) => st.ref(`invoices/2026/${INV_OF(OTHER_C)}.pdf`).delete(),
  },
  'customer_tables/': {
    'read':   (st) => st.ref('customer_tables/td_c_priv/a.jpg').getMetadata(),
    'create': (st) => up(st.ref('customer_tables/td_c_priv/' + fresh()), new Uint8Array([1]), JPG),
    // === שלב 4.4 – התחלה === העלאה רק באישור חד-פעמי מהשרת (table_designs/{id}.photoUpload). כל פעולה על עיצוב משלה,
    // כך שהסיבה היחידה לחסימה היא מה שהפעולה בודקת (create-ticket-own ו-create-ticket-10mb = תנאי הקיום)
    'create-ticket-own':        (st, me) => up(st.ref(`customer_tables/tdup_${me}/upload_${CT_TICKET(me)}`), new Uint8Array([1, 2, 3]), JPG),
    'create-ticket-10mb':       (st, me) => up(st.ref(`customer_tables/tdedge_${me}/upload_${CT_TICKET(me)}`), new Uint8Array(10 * MB), JPG),
    'create-ticket-other':      (st) => up(st.ref(`customer_tables/tdup_${OTHER_C}/upload_${CT_TICKET(OTHER_C)}`), new Uint8Array([1]), JPG),
    'create-ticket-expired':    (st, me) => up(st.ref(`customer_tables/tdupx_${me}/upload_${CT_TICKET(me)}`), new Uint8Array([1]), JPG),
    'create-ticket-wrong-name': (st, me) => up(st.ref(`customer_tables/tdname_${me}/upload_${'0'.repeat(24)}`), new Uint8Array([1]), JPG),
    'create-ticket-too-big':    (st, me) => up(st.ref(`customer_tables/tdbig_${me}/upload_${CT_TICKET(me)}`), new Uint8Array(10 * MB + 1), JPG),
    'create-ticket-not-image':  (st, me) => up(st.ref(`customer_tables/tdpdf_${me}/upload_${CT_TICKET(me)}`), new Uint8Array([1]), { contentType: 'application/pdf' }),
    'overwrite-upload':         (st, me) => up(st.ref(`customer_tables/tdow_${me}/upload_${CT_TICKET(me)}`), new Uint8Array([9]), JPG),
    'read-own-upload':          (st, me) => st.ref(`customer_tables/tdow_${me}/upload_${CT_TICKET(me)}`).getMetadata(),
    'read-own-photo':           (st, me) => st.ref(`customer_tables/tdow_${me}/photo_${CT_TICKET(me)}.webp`).getMetadata(),
    'list-own':                 (st, me) => st.ref(`customer_tables/tdow_${me}`).listAll(),
    'delete-own-upload':        (st, me) => st.ref(`customer_tables/tdow_${me}/upload_${CT_TICKET(me)}`).delete(),
    'delete-own-photo':         (st, me) => st.ref(`customer_tables/tdow_${me}/photo_${CT_TICKET(me)}.webp`).delete(),
    // === שלב 4.4 – סוף ===
  },
  'product_requests/': {
    'read':   (st) => st.ref('product_requests/pr_c_priv/a.jpg').getMetadata(),
    'create': (st) => up(st.ref('product_requests/pr_c_priv/' + fresh()), new Uint8Array([1]), JPG),
  },
  _not_in_table: {
    'read-site-other':   (st) => st.ref('site/other/x.jpg').getMetadata(),
    'create-site-other': (st) => up(st.ref('site/other/' + fresh()), new Uint8Array([1]), JPG),
    'read-unlisted':     (st) => st.ref('unlisted/x.jpg').getMetadata(),
  },
});

// === שלב 4.3 – התחלה ===
// orders/{orderId}/design/: תמונת העיצוב שהשרת שמר. עובד – רק הזמנה פתוחה. הלקוח – לא, גם לא של ההזמנה שלו. אף אחד לא כותב
const PNG = { contentType: 'image/png' };
OPS['orders/{orderId}/design/'] = {
  'read-own-open':   (st, me) => st.ref(`orders/o_open_${me && me.startsWith('c_') ? me : 'c_priv'}/design/design.png`).getMetadata(),
  'read-other-open': (st) => st.ref(`orders/o_open_${OTHER_C}/design/design.png`).getMetadata(),
  'read-other-done': (st) => st.ref(`orders/o_done_${OTHER_C}/design/design.png`).getMetadata(),
  'read-other-name': (st) => st.ref(`orders/o_open_${OTHER_C}/design/other.png`).getMetadata(),
  'list-open':       (st) => st.ref(`orders/o_open_${OTHER_C}/design`).listAll(),
  'create-open':     (st) => up(st.ref(`orders/o_open_${OTHER_C}/design/` + fresh('png')), new Uint8Array([1]), PNG),
  'overwrite':       (st) => up(st.ref(`orders/o_open_${OTHER_C}/design/design.png`), new Uint8Array([9]), PNG),
  'delete':          (st) => st.ref(`orders/o_open_${OTHER_C}/design/design.png`).delete(),
};
// === שלב 4.3 – סוף ===

// === שלב 3.2 – התחלה ===
// inspiration_frames_raw/: רק מנהל קורא ומעלה; רק JPG, PNG או WebP (HEIC נחסם), עד 15MB; בלי דריסה ובלי מחיקה
OPS['inspiration_frames_raw/'] = {
  'read':             (st) => st.ref('inspiration_frames_raw/insp_a/raw_1.jpg').getMetadata(),
  'create-image':     (st) => up(st.ref('inspiration_frames_raw/insp_a/' + fresh()), new Uint8Array([1, 2, 3]), JPG),
  'create-too-big':   (st) => up(st.ref('inspiration_frames_raw/insp_a/' + fresh()), new Uint8Array(15 * MB + 1), JPG),
  'create-not-image': (st) => up(st.ref('inspiration_frames_raw/insp_a/' + fresh('pdf')), new Uint8Array([1]), { contentType: 'application/pdf' }),
  'create-heic':      (st) => up(st.ref('inspiration_frames_raw/insp_a/' + fresh('heic')), new Uint8Array([1]), { contentType: 'image/heic' }),
  'overwrite':        (st) => up(st.ref('inspiration_frames_raw/insp_a/raw_1.jpg'), new Uint8Array([9]), JPG),
  'delete':           (st) => st.ref('inspiration_frames_raw/insp_a/raw_1.jpg').delete(),
};
// === שלב 3.2 – סוף ===

// === שלב 4.6 – התחלה ===
// models/: pending – רק מנהל קורא; approved – כולם קוראים קובץ בודד, רשימה רק לצוות; כתיבה, דריסה ומחיקה – אף אחד (רק השרת)
OPS['models/pending/'] = {
  'read':      (st) => st.ref('models/pending/mj1/model.gltf').getMetadata(),
  'list':      (st) => st.ref('models/pending/mj1').listAll(),
  'create':    (st) => up(st.ref('models/pending/mj1/' + fresh('gltf')), new Uint8Array([1]), { contentType: 'model/gltf+json' }),
  'overwrite': (st) => up(st.ref('models/pending/mj1/model.gltf'), new Uint8Array([9]), { contentType: 'model/gltf+json' }),
  'delete':    (st) => st.ref('models/pending/mj1/model.gltf').delete(),
};
OPS['models/approved/'] = {
  'read':      (st) => st.ref('models/approved/mj1/model.gltf').getMetadata(),
  'list':      (st) => st.ref('models/approved/mj1').listAll(),
  'create':    (st) => up(st.ref('models/approved/mj1/' + fresh('gltf')), new Uint8Array([1]), { contentType: 'model/gltf+json' }),
  'overwrite': (st) => up(st.ref('models/approved/mj1/model.gltf'), new Uint8Array([9]), { contentType: 'model/gltf+json' }),
  'delete':    (st) => st.ref('models/approved/mj1/model.gltf').delete(),
};
// === שלב 4.6 – סוף ===

describe('שלב 1 – Storage: תיקייה × תפקיד × פעולה (טבלאות 3.3 ו-20.3)', () => {
  let env;
  // הפעולות המותרות כאן הן קריאות והעלאות בשם חדש בלבד (מחיקה ודריסה נחסמות), ולכן מספיק לטעון פעם אחת
  before(async () => { env = await H.getEnv(); await seedStage1(env); await seedFiles(env); });

  for (const [folder, spec] of Object.entries(M.storage)) {
    for (const [op, flags] of Object.entries(spec.ops)) {
      if (!OPS[folder] || !OPS[folder][op]) throw new Error(`חסר מימוש לפעולה ${folder}/${op}`);
      M.roles.forEach((role, i) => {
        const expected = flags[i] === 'A' ? 'allow' : 'deny';
        const key = `stage1-storage|${folder}|${role}|${op}`;
        it(`${folder} | ${M.roleNames[role]} | ${op} → ${expected === 'allow' ? 'מותר' : 'נחסם'}`, async () => {
          const st = ctx(env, role).storage();
          const p = OPS[folder][op](st, UID[role] || 'nobody');
          if (expected === 'allow') await assertSucceeds(p); else await assertFails(p);
          H.record('matrix', { key, expected });
        });
      });
    }
  }
});
