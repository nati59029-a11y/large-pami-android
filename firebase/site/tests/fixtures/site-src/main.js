// נקודת הכניסה של האתר: מסגרת הדף (כותרת, ניווט, כותרת תחתונה), ניתוב בין הדפים, ופס "נתוני דמו".
// הדפים עצמם נמצאים ב-views.js.
import '@fontsource/ibm-plex-sans-hebrew/hebrew-400.css';
import '@fontsource/ibm-plex-sans-hebrew/hebrew-600.css';
import '@fontsource/ibm-plex-sans-hebrew/hebrew-700.css';
import '@fontsource/ibm-plex-sans-hebrew/latin-400.css';
import '@fontsource/ibm-plex-sans-hebrew/latin-700.css';
import './style.css';
import { h, icon } from './util.js';
import { getCategories, getPublicSettings } from './data.js';
import { cartCount, onCartChange } from './cart.js';
import * as V from './views.js';
import * as VA from './views-account.js';
import * as VL from './views-legal.js';
import * as VI from './views-inspirations.js'; // שלב 3.3
import { initSession } from './api.js';

const $ = (id) => document.getElementById(id);
const main = $('main');

// ---------- ניתוב: כתובות מסוג #/p/<מזהה> ----------
function parseRoute() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const params = new URLSearchParams(qs);
  return { name: parts[0] || 'home', arg: parts[1] ? decodeURIComponent(parts[1]) : '', params };
}

const ROUTES = {
  home: () => V.homeView(),
  shelf: () => V.shelfView(),
  c: (r) => V.listView({ categoryId: r.arg }),
  all: () => V.listView({}),
  search: (r) => V.listView({ q: r.params.get('q') || '' }),
  p: (r) => V.productView(r.arg),
  cart: () => V.cartView(),
  tables: () => VI.tablesView(), // שלב 3.3
  i: (r) => VI.inspirationView(r.arg), // שלב 3.3: דף השראה
  list: () => V.soonView('list'),
  me: () => VA.meView(),
  login: () => VA.loginView(),
  checkout: () => VA.checkoutView(),
  order: () => VA.orderView(),
  help: () => VA.helpView(),
  ideas: () => VA.ideasView(),
  request: () => VA.requestView(),
  terms: () => VL.termsView(),
  privacy: () => VL.privacyView(),
  accessibility: () => VL.accessibilityView(),
  assistant: () => V.soonView('assistant'),
};

// === שלב 3.6 – התחלה ===
// #/list – רשימה לעגלה (במקום דף "בקרוב"). ה-import עולה לראש המודול בכל מקרה (כך עובד import ב-JavaScript)
import { listToCartView } from './views-list.js';
ROUTES.list = () => listToCartView();
// === שלב 3.6 – סוף ===

// === שלב 4.2א – התחלה ===
// #/editor – עורך השולחן (תצוגת תכנון). נטען רק בדף העורך (ייבוא דינמי), כדי שגולש שלא נכנס אליו לא יוריד אותו
ROUTES.editor = async (r) => (await import('./views-editor.js')).editorView(r);
// === שלב 4.2א – סוף ===

// === שלב 4.5 – התחלה ===
// #/photo – "השולחן שלי בצילום". נטען רק בדף הזה (ייבוא דינמי)
ROUTES.photo = async (r) => (await import('./views-photo.js')).photoView(r);
// === שלב 4.5 – סוף ===

// === שלב 3.8 – התחלה ===
// #/assistant – "העוזר האישי שלך" (במקום דף "בקרוב"). נטען רק בכניסה לדף (ייבוא דינמי), כדי שגולש שלא נכנס אליו לא יוריד אותו
ROUTES.assistant = async () => (await import('./views-assistant.js')).assistantView();
// === שלב 3.8 – סוף ===

// איזו לשונית מודגשת בכל דף
const TAB_OF = { home: 'home', shelf: 'home', c: 'home', all: 'home', search: 'home', p: 'home', cart: 'cart', checkout: 'cart', order: 'cart', tables: 'tables', i: 'tables', me: 'me', login: 'me', assistant: 'assistant', list: 'home', help: 'home', ideas: 'home', request: 'home', terms: 'cart', privacy: 'cart', accessibility: 'cart' };
// === שלב 4.2א – התחלה ===
TAB_OF.editor = 'tables';
// === שלב 4.2א – סוף ===
// === שלב 4.5 – התחלה ===
TAB_OF.photo = 'tables';
// === שלב 4.5 – סוף ===

let firstRender = true;
let renderSeq = 0;
async function render() {
  const r = parseRoute();
  const view = ROUTES[r.name] || (() => V.notFoundView());
  const seq = ++renderSeq;
  main.replaceChildren(V.loadingBox());
  let node;
  try {
    node = await view(r);
  } catch (e) {
    console.error(e);
    node = V.errorBox(render);
  }
  if (seq !== renderSeq) return; // המשתמש כבר עבר לדף אחר
  main.replaceChildren(node);
  markNav(TAB_OF[r.name]);
  updateCartCount();
  const input = $('search-input');
  input.value = r.name === 'search' ? r.params.get('q') || '' : '';
  if (!firstRender) {
    window.scrollTo(0, 0);
    // קורא מסך: מעבירים את המיקוד לכותרת הדף החדש
    const h1 = main.querySelector('h1');
    if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
  }
  firstRender = false;
}

// ---------- מסגרת הדף ----------
const TABS = [
  { id: 'home', href: '#/', label: 'בית', icon: 'home' },
  { id: 'tables', href: '#/tables', label: 'שולחנות', icon: 'table' },
  { id: 'cart', href: '#/cart', label: 'עגלה', icon: 'cart' },
  { id: 'me', href: '#/me', label: 'האזור שלי', icon: 'user' },
  { id: 'assistant', href: '#/assistant', label: 'העוזר האישי שלך', icon: 'chat' },
];

function buildTabbar() {
  $('tabbar').replaceChildren(...TABS.map((t) => h('a', { href: t.href, 'data-tab': t.id, class: `tab tab-${t.id}` },
    icon(t.icon), h('span', null, t.label),
    t.id === 'cart' ? h('span', { class: 'badge', 'data-cart-count': true, hidden: true }) : null)));
}

function buildTopNav(categories) {
  const baking = categories.find((c) => c.isBakingProduct);
  const items = [
    h('a', { href: '#/tables', 'data-tab': 'tables' }, 'שולחנות מוכנים'),
    h('a', { href: '#/shelf', 'data-tab': 'shelf' }, 'כלים לשולחן'),
    baking ? h('a', { href: `#/c/${baking.id}` }, 'מוצרי אפייה') : null,
    h('a', { href: '#/list' }, 'יש לכם רשימה?'),
    h('a', { href: '#/assistant', 'data-tab': 'assistant' }, 'העוזר האישי שלך'),
    h('a', { href: '#/me', 'data-tab': 'me' }, 'האזור שלי'),
    h('a', { href: '#/cart', class: 'nav-cart', 'data-tab': 'cart' }, 'עגלה', h('span', { 'data-cart-count-text': true })),
  ];
  $('top-nav').replaceChildren(...items.filter(Boolean));
  markNav(TAB_OF[parseRoute().name]);
  updateCartCount();
}

function markNav(tab) {
  for (const a of document.querySelectorAll('[data-tab]')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

function updateCartCount() {
  const n = cartCount();
  for (const b of document.querySelectorAll('[data-cart-count]')) {
    b.textContent = String(n);
    b.hidden = n === 0;
  }
  for (const s of document.querySelectorAll('[data-cart-count-text]')) s.textContent = n ? `\u00A0· ${n}` : '';
  const tab = document.querySelector('.tab-cart');
  if (tab) tab.setAttribute('aria-label', n ? `עגלה, ${n} חבילות` : 'עגלה ריקה');
}

function buildFooter(settings) {
  const sup = settings.support || {};
  // הכתובת מההגדרות. כל עוד לא הוגדרה – הכתובת שבאפיון (פרק 4.5).
  const address = settings.store?.address || 'יהודה הנשיא 2, מרכז מסחרי רמת נוף, בית שמש';
  const digits = (x) => String(x || '').replace(/[^\d]/g, '');
  const wa = digits(sup.whatsapp);
  const links = [
    sup.whatsapp ? h('a', { href: `https://wa.me/972${wa.replace(/^0/, '')}`, rel: 'noopener', target: '_blank' }, `וואטסאפ: ${sup.whatsapp}`) : null,
    sup.phone ? h('a', { href: `tel:${digits(sup.phone)}` }, `טלפון: ${sup.phone}`) : null,
    sup.email ? h('a', { href: `mailto:${sup.email}` }, h('span', { dir: 'ltr' }, sup.email)) : null,
  ].filter(Boolean);
  $('site-foot').replaceChildren(h('div', { class: 'wrap foot-grid' },
    h('div', { class: 'foot-brand' }, h('img', { src: '/logo.jpg', alt: '', width: 72, height: 72, class: 'foot-logo' }),
      h('p', null, h('strong', null, "לארג' פעמי"), h('br'), address)),
    h('div', null, h('h2', null, 'נשמח לעזור – איך נוח לכם?'), h('div', { class: 'foot-links' }, links)),
    h('div', null, h('h2', null, 'ביטול או שינוי הזמנה'), h('p', null, 'נעשים דרך שירות הלקוחות בלבד. אנחנו כאן בשבילכם.'),
      h('div', { class: 'foot-links' }, h('a', { href: '#/help' }, 'שירות לקוחות'), h('a', { href: '#/request' }, 'לא מצאתם מוצר? בקשו אותו'), h('a', { href: '#/ideas' }, 'יש לכם רעיון לשיפור?'), h('a', { href: '#/terms' }, 'תקנון'), h('a', { href: '#/privacy' }, 'מדיניות פרטיות'), h('a', { href: '#/accessibility' }, 'הצהרת נגישות'))),
    h('p', { class: 'foot-legal' }, 'המחירים ללקוחות פרטיים כוללים מע"מ, ומחירי סיטונאים מוצגים לפני מע"מ. המחיר הוא לחבילה, והמחיר ליחידה מופיע לידו.')));
}

// ---------- הפעלה ----------
// קישור כניסה מהמייל: /login?t=<קוד>. מוציאים את הקוד מהכתובת מיד (כדי שלא יישאר בהיסטוריה), ושומרים אותו בזיכרון בלבד.
{
  const m = location.pathname.match(/^\/login(\.html)?\/?$/);
  if (m) {
    const t = new URLSearchParams(location.search).get('t');
    if (t && /^[A-Za-z0-9_-]{20,100}$/.test(t)) VA.setLoginToken(t);
    history.replaceState(null, '', '/#/login');
  }
}
initSession();
buildTabbar();
onCartChange(updateCartCount);
updateCartCount();

$('search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('search-input').value.trim().slice(0, 80);
  location.hash = q ? `#/search?q=${encodeURIComponent(q)}` : '#/all';
});

window.addEventListener('hashchange', render);
render();

getPublicSettings().then((s) => {
  // הפס נשאר תמיד, אלא אם ההגדרות אומרות במפורש שהאתר "live"
  $('demo-bar').hidden = s.siteMode === 'live';
  buildFooter(s);
}).catch(() => buildFooter({}));
getCategories().then(buildTopNav).catch(() => buildTopNav([]));
