'use strict';
// תמונות מוצר (27.12.2026): prod/{id}.im = [מזהה,…] (הראשונה = הראשית, עד 5). הקבצים: products/app/{bizId}/{pid}/{מזהה}.jpg (עד 1200px) ו-..._s.jpg (240px).
// הכתובת ציבורית לקריאה של קובץ בודד (storage.rules, products/) – כך ווצאפ והקטלוג מציגים אותה. כתיבה – רק השרת (prod-img.js).
const ID = /^[0-9a-f]{20}$/, MAX = 5;
const bucketName = () => { try { return JSON.parse(process.env.FIREBASE_CONFIG || '{}').storageBucket || 'largpeami.firebasestorage.app'; } catch (e) { return 'largpeami.firebasestorage.app'; } };
const imgs = (p) => (p && Array.isArray(p.im) ? p.im.filter((x) => typeof x === 'string' && ID.test(x)).slice(0, MAX) : []);
const path = (bizId, pid, id, small) => `products/app/${bizId}/${pid}/${id}${small ? '_s' : ''}.jpg`;
const url = (bizId, pid, id, small) => `https://firebasestorage.googleapis.com/v0/b/${bucketName()}/o/${encodeURIComponent(path(bizId, pid, id, small))}?alt=media`;
module.exports = { ID, MAX, imgs, path, url, bucketName };
