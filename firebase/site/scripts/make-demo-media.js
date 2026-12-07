#!/usr/bin/env node
'use strict';
// node scripts/make-demo-media.js --out <תיקייה מחוץ למאגר>
// יוצר במחשב תמונות "ממלא" (דמה) לשלבים 3–5, בלי הורדה מהאינטרנט ובלי שירות חיצוני:
//   - סדרת שולחן ממלא: 36 "מהצד" (side), 12 "מגובה האורח" (guest), 2 "מלמעלה" (top) = 50.
//   - 15 בסיסי שולחן ריק (3 צורות × 5 צבעי מפה).
//   - גזירי מוצרים (רקע שקוף) ופריטי השלמה, בצורות פשוטות.
//   - תמונת חדר ממלא אחת.
// על כל תמונה יש פס תחתון קבוע עם הכיתוב "תמונת דמה" (הנחה ב1: לא מציגים דמה כאילו הוא אמיתי).
// הגופן: Heebo מתוך firebase/functions/assets/fonts (רישיון SIL OFL 1.1), כדי שהכיתוב ייראה אותו דבר בכל מחשב.
// הספרייה: sharp, שכבר מותקנת ב-firebase/functions. אין ספרייה חדשה.
// בטיחות: לא כותב לתוך המאגר. התיקייה חייבת להיות מחוץ לו (למשל בתוך TMPDIR).

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const FUNCTIONS_DIR = path.join(ROOT, 'functions');
const FONT_FILE = path.join(FUNCTIONS_DIR, 'assets', 'fonts', 'Heebo-wght.ttf');

const CAPTION = 'תמונת דמה';
const CAPTION_HEIGHT = 64;
const CAPTION_BG = { r: 17, g: 17, b: 17 }; // #111111
const GOLD = '#c9a227';

const SERIES = [
  { view: 'side', count: 36, label: 'מהצד' },
  { view: 'guest', count: 12, label: 'מגובה האורח' },
  { view: 'top', count: 2, label: 'מלמעלה' },
];
const BASE_SHAPES = ['round', 'rect', 'square'];
const CLOTH_COLORS = [
  { id: 'white', hex: '#f4f1ea' }, { id: 'gold', hex: '#d8b65a' }, { id: 'black', hex: '#2a2a2a' },
  { id: 'silver', hex: '#c7c9cc' }, { id: 'navy', hex: '#26355c' },
];
const CUTOUTS = ['plate', 'cup', 'bowl', 'tray', 'napkin', 'tablecloth'];
const STAGING = ['candle', 'vase', 'bread-basket', 'bottle'];

function loadSharp() {
  try {
    return require(require.resolve('sharp', { paths: [FUNCTIONS_DIR] }));
  } catch {
    console.error('עצירה: sharp לא מותקנת. מריצים קודם: npm --prefix firebase ci (ההתקנה מתקינה גם את firebase/functions).');
    process.exit(1);
  }
}

function parseOut(argv) {
  const i = argv.indexOf('--out');
  const out = i >= 0 ? argv[i + 1] : '';
  if (!out) {
    console.error('עצירה: חסרה תיקיית פלט. שימוש: node scripts/make-demo-media.js --out <תיקייה מחוץ למאגר>');
    process.exit(1);
  }
  const abs = path.resolve(out);
  const rootReal = fs.realpathSync(ROOT);
  const inside = (p) => p === rootReal || p.startsWith(rootReal + path.sep) || p === ROOT || p.startsWith(ROOT + path.sep);
  const stop = (p) => {
    console.error(`עצירה: תיקיית הפלט ${p} נמצאת בתוך המאגר. תמונות דמה לא נכנסות למאגר.`);
    process.exit(1);
  };
  // בודקים לפני שיוצרים תיקייה, ושוב אחרי (קישור סמלי שמוביל לתוך המאגר)
  if (inside(abs)) stop(abs);
  fs.mkdirSync(abs, { recursive: true });
  const absReal = fs.realpathSync(abs);
  if (inside(absReal)) stop(absReal);
  return absReal;
}

// הפס התחתון עם "תמונת דמה" – אותו פס בדיוק בכל התמונות (משמש גם כתמונת הייחוס לבדיקה)
async function captionBand(sharp, width) {
  const text = await sharp({
    text: {
      text: `<span foreground="#ffffff">${CAPTION}</span>`,
      font: 'Heebo Bold 30',
      fontfile: FONT_FILE,
      rgba: true,
      dpi: 72,
    },
  }).png().toBuffer();
  const meta = await sharp(text).metadata();
  return sharp({ create: { width, height: CAPTION_HEIGHT, channels: 4, background: { ...CAPTION_BG, alpha: 1 } } })
    .composite([{
      input: text,
      left: Math.max(0, Math.round((width - meta.width) / 2)),
      top: Math.max(0, Math.round((CAPTION_HEIGHT - meta.height) / 2)),
    }])
    .png().toBuffer();
}

async function smallLabel(sharp, label) {
  return sharp({
    text: { text: `<span foreground="${GOLD}">${label}</span>`, font: 'Heebo 20', fontfile: FONT_FILE, rgba: true, dpi: 72 },
  }).png().toBuffer();
}

// שולחן ממלא: אליפסה (מפה) וצלחות סביב, בזווית שמשתנה לפי מספר התמונה
function tableSvg(w, h, { view, angleDeg, cloth = '#f4f1ea', plates = 10, empty = false, shape = 'round' }) {
  const bg = '#1b1b1b';
  const cx = w / 2;
  const cy = (h - CAPTION_HEIGHT) / 2 + 10;
  const rx = view === 'top' ? h * 0.36 : w * 0.38;
  const ry = view === 'top' ? h * 0.36 : view === 'guest' ? h * 0.22 : h * 0.16;
  let table;
  if (shape === 'round') table = `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${cloth}" stroke="${GOLD}" stroke-width="4"/>`;
  else {
    const tw = shape === 'square' ? ry * 2.6 : rx * 2;
    const th = ry * 2;
    table = `<rect x="${cx - tw / 2}" y="${cy - th / 2}" width="${tw}" height="${th}" rx="10" fill="${cloth}" stroke="${GOLD}" stroke-width="4"/>`;
  }
  let items = '';
  if (!empty) {
    for (let k = 0; k < plates; k++) {
      const a = ((angleDeg + (360 / plates) * k) * Math.PI) / 180;
      const px = cx + Math.cos(a) * rx * 0.78;
      const py = cy + Math.sin(a) * ry * 0.78;
      const depth = (Math.sin(a) + 1.4) / 2.4; // רחוק = קטן יותר
      const pr = (view === 'top' ? 26 : 22) * depth;
      const pry = view === 'top' ? pr : pr * (ry / rx) * 1.6;
      items += `<ellipse cx="${px}" cy="${py}" rx="${pr}" ry="${pry}" fill="#ffffff" stroke="${GOLD}" stroke-width="2"/>`;
      items += `<ellipse cx="${px}" cy="${py}" rx="${pr * 0.6}" ry="${pry * 0.6}" fill="none" stroke="#d9d9d9" stroke-width="1.5"/>`;
    }
    // מרכז השולחן: מגש וכוסות
    items += `<ellipse cx="${cx}" cy="${cy}" rx="${rx * 0.22}" ry="${ry * 0.22}" fill="${GOLD}" opacity="0.85"/>`;
  }
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${bg}"/>`
    + `<rect x="0" y="${h - CAPTION_HEIGHT - 6}" width="${w}" height="6" fill="${GOLD}" opacity="0.4"/>${table}${items}</svg>`,
  );
}

function cutoutSvg(kind, s) {
  const c = s / 2;
  const cy = (s - CAPTION_HEIGHT) / 2;
  const shapes = {
    plate: `<ellipse cx="${c}" cy="${cy}" rx="${s * 0.36}" ry="${s * 0.3}" fill="#ffffff" stroke="${GOLD}" stroke-width="6"/><ellipse cx="${c}" cy="${cy}" rx="${s * 0.22}" ry="${s * 0.18}" fill="none" stroke="#d0d0d0" stroke-width="3"/>`,
    cup: `<path d="M ${c - 70} ${cy - 110} L ${c + 70} ${cy - 110} L ${c + 45} ${cy + 110} L ${c - 45} ${cy + 110} Z" fill="#ffffff" fill-opacity="0.85" stroke="${GOLD}" stroke-width="5"/>`,
    bowl: `<path d="M ${c - 150} ${cy - 40} A 150 120 0 0 0 ${c + 150} ${cy - 40} Z" fill="#f0f0f0" stroke="${GOLD}" stroke-width="5"/>`,
    tray: `<rect x="${c - 170}" y="${cy - 80}" width="340" height="160" rx="18" fill="${GOLD}" stroke="#8a6d12" stroke-width="5"/>`,
    napkin: `<path d="M ${c} ${cy - 140} L ${c + 120} ${cy + 100} L ${c - 120} ${cy + 100} Z" fill="#e9d8a6" stroke="${GOLD}" stroke-width="4"/>`,
    tablecloth: `<path d="M ${c - 190} ${cy - 120} L ${c + 190} ${cy - 120} L ${c + 170} ${cy + 130} L ${c - 170} ${cy + 130} Z" fill="#f4f1ea" stroke="${GOLD}" stroke-width="4"/>`,
    candle: `<rect x="${c - 25}" y="${cy - 80}" width="50" height="190" fill="#fff6dc" stroke="${GOLD}" stroke-width="4"/><ellipse cx="${c}" cy="${cy - 110}" rx="14" ry="26" fill="#ffb020"/>`,
    vase: `<path d="M ${c - 50} ${cy - 130} L ${c + 50} ${cy - 130} L ${c + 90} ${cy + 120} L ${c - 90} ${cy + 120} Z" fill="#9fb8a0" stroke="${GOLD}" stroke-width="4"/>`,
    'bread-basket': `<path d="M ${c - 160} ${cy} A 160 90 0 0 0 ${c + 160} ${cy} Z" fill="#a8743a" stroke="${GOLD}" stroke-width="4"/>`,
    bottle: `<rect x="${c - 45}" y="${cy - 60}" width="90" height="180" rx="20" fill="#3d6b4a" stroke="${GOLD}" stroke-width="4"/><rect x="${c - 15}" y="${cy - 140}" width="30" height="80" fill="#3d6b4a"/>`,
  };
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}">${shapes[kind]}</svg>`);
}

function roomSvg(w, h) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#2b2622"/>`
    + `<rect x="0" y="${h * 0.62}" width="${w}" height="${h * 0.38}" fill="#3a3129"/>`
    + `<rect x="${w * 0.1}" y="${h * 0.12}" width="${w * 0.22}" height="${h * 0.32}" fill="#47515c" stroke="${GOLD}" stroke-width="5"/>`
    + `<rect x="${w * 0.68}" y="${h * 0.12}" width="${w * 0.22}" height="${h * 0.32}" fill="#47515c" stroke="${GOLD}" stroke-width="5"/>`
    + `<ellipse cx="${w / 2}" cy="${h * 0.7}" rx="${w * 0.25}" ry="${h * 0.08}" fill="#5a4a3a"/></svg>`,
  );
}

async function render(sharp, { svg, width, height, label, file, format, transparent }) {
  const band = await captionBand(sharp, width);
  const lab = await smallLabel(sharp, label);
  let img = sharp(svg).resize(width, height);
  const layers = [{ input: lab, left: 16, top: 12 }, { input: band, left: 0, top: height - CAPTION_HEIGHT }];
  img = img.composite(layers);
  if (format === 'png') await img.png().toFile(file);
  else await img.flatten({ background: '#1b1b1b' }).jpeg({ quality: 88 }).toFile(file);
  return { file: path.basename(file), width, height, label, transparent: !!transparent };
}

async function main() {
  const out = parseOut(process.argv.slice(2));
  const sharp = loadSharp();
  if (!fs.existsSync(FONT_FILE)) {
    console.error(`עצירה: חסר הגופן ${path.relative(ROOT, FONT_FILE)}`);
    process.exit(1);
  }
  const dirs = { series: 'inspiration-series', bases: 'table-bases', cutouts: 'product-cutouts', staging: 'staging-items', room: 'room' };
  for (const d of Object.values(dirs)) fs.mkdirSync(path.join(out, d), { recursive: true });
  const manifest = { caption: CAPTION, captionHeight: CAPTION_HEIGHT, captionBg: CAPTION_BG, isDemo: true, series: [], bases: [], cutouts: [], staging: [], room: [] };

  // 1. סדרת שולחן ממלא (50)
  for (const s of SERIES) {
    for (let i = 1; i <= s.count; i++) {
      const n = String(i).padStart(2, '0');
      const angleDeg = s.view === 'side' ? (i - 1) * 10 : s.view === 'guest' ? (i - 1) * 30 : (i - 1) * 90;
      manifest.series.push({
        view: s.view,
        ...(await render(sharp, {
          svg: tableSvg(960, 720, { view: s.view, angleDeg }), width: 960, height: 720,
          label: `${s.label} ${n}/${s.count}`, file: path.join(out, dirs.series, `${s.view}-${n}.jpg`), format: 'jpg',
        })),
      });
    }
  }
  // 2. בסיסי שולחן ריק (15)
  for (const shape of BASE_SHAPES) {
    for (const color of CLOTH_COLORS) {
      manifest.bases.push({
        shape, cloth: color.id,
        ...(await render(sharp, {
          svg: tableSvg(960, 720, { view: 'guest', angleDeg: 0, cloth: color.hex, empty: true, shape }), width: 960, height: 720,
          label: `בסיס ${shape} ${color.id}`, file: path.join(out, dirs.bases, `base-${shape}-${color.id}.jpg`), format: 'jpg',
        })),
      });
    }
  }
  // 3. גזירי מוצרים ופריטי השלמה (רקע שקוף)
  for (const [list, dir, key] of [[CUTOUTS, dirs.cutouts, 'cutouts'], [STAGING, dirs.staging, 'staging']]) {
    for (const kind of list) {
      manifest[key].push({
        kind,
        ...(await render(sharp, {
          svg: cutoutSvg(kind, 512), width: 512, height: 512, label: kind,
          file: path.join(out, dir, `${kind}.png`), format: 'png', transparent: true,
        })),
      });
    }
  }
  // 4. תמונת חדר
  manifest.room.push(await render(sharp, {
    svg: roomSvg(1280, 800), width: 1280, height: 800, label: 'חדר', file: path.join(out, dirs.room, 'room-01.jpg'), format: 'jpg',
  }));

  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  const total = ['series', 'bases', 'cutouts', 'staging', 'room'].reduce((a, k) => a + manifest[k].length, 0);
  const byView = SERIES.map((s) => `${s.view}=${manifest.series.filter((x) => x.view === s.view).length}`).join(', ');
  console.log(`נוצרו ${total} תמונות דמה ב-${out}`);
  console.log(`סדרה: ${manifest.series.length} (${byView}); בסיסים: ${manifest.bases.length}; גזירים: ${manifest.cutouts.length}; השלמה: ${manifest.staging.length}; חדר: ${manifest.room.length}`);
}

main().catch((e) => {
  console.error('שגיאה ביצירת תמונות הדמה:', e && e.message ? e.message : e);
  process.exit(1);
});
