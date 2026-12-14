'use strict';
// 14.12.2026 (בעל העסק): PDF שמגיע במייל מודפס לבד – כל עמוד הופך לתמונה (PNG, 200dpi, רקע לבן) ונכנס להדפסה הישירה כמו תמונה רגילה.
// pdfjs-dist (ESM – import דינמי) עם @napi-rs/canvas שכבר בתלויות. בלי eval, בלי גופני מערכת; עמוד שנכשל – כל הקובץ נכשל (null).
const path = require('path');
const DPI = 200, MAX_PX = 4000;
let PJ = null;
const pj = () => {
  if (!PJ) { // pdfjs משתמש ב-Path2D / DOMMatrix / ImageData הגלובליים – אותם של @napi-rs/canvas (אחרת אותיות נכשלות)
    const C = require('@napi-rs/canvas');
    for (const k of ['Path2D', 'DOMMatrix', 'ImageData']) if (C[k]) globalThis[k] = C[k];
    PJ = import('pdfjs-dist/legacy/build/pdf.mjs');
  }
  return PJ;
};
class CF {
  create(w, h) { const canvas = require('@napi-rs/canvas').createCanvas(w, h); return { canvas, context: canvas.getContext('2d') }; }
  reset(o, w, h) { o.canvas.width = w; o.canvas.height = h; }
  destroy(o) { o.canvas.width = 0; o.canvas.height = 0; }
}
// buf – הקובץ; max – תקרת העמודים (יותר – null, בלי לרנדר). מחזיר מערך PNG או null
async function pdfImgs(buf, max) {
  let doc = null;
  try {
    const P = await pj(), cf = new CF();
    const fonts = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts') + path.sep;
    doc = await P.getDocument({ data: new Uint8Array(buf), canvasFactory: cf, isEvalSupported: false, useSystemFonts: false, standardFontDataUrl: fonts, verbosity: 0 }).promise;
    if (!doc.numPages || doc.numPages > max) return null;
    const out = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i), v0 = pg.getViewport({ scale: 1 });
      const sc = Math.min(DPI / 72, MAX_PX / Math.max(v0.width, v0.height)), vp = pg.getViewport({ scale: sc });
      const o = cf.create(Math.ceil(vp.width), Math.ceil(vp.height));
      o.context.fillStyle = '#fff'; o.context.fillRect(0, 0, o.canvas.width, o.canvas.height);
      await pg.render({ canvasContext: o.context, viewport: vp, canvasFactory: cf }).promise;
      out.push(o.canvas.toBuffer('image/png')); cf.destroy(o); pg.cleanup();
    }
    return out;
  } catch (e) { if (process.env.EDB_PDF_DBG) console.error(e); return null; } finally { if (doc) try { await doc.destroy(); } catch (e) { /* */ } }
}
module.exports = { pdfImgs };
