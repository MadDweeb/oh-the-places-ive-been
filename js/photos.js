// Photos live in IndexedDB on the phone (localStorage is far too small for them).
// Each photo is shrunk before saving: a full view (longest side 1600px) and a
// small thumbnail for lists.

const DB_NAME = 'otpib';
const STORE = 'photos';
let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return db().then(d => new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(out && 'result' in out ? out.result : out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

async function resize(source, maxSide, quality) {
  const bitmap = source instanceof Blob
    ? await createImageBitmap(source, { imageOrientation: 'from-image' })
    : source;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
}

const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** Shrink and save a picked image file. Returns the new photo id. */
export async function addPhoto(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const blob = await resize(bitmap, 1600, 0.82);
  const thumb = await resize(bitmap, 360, 0.75);
  bitmap.close?.();
  const id = newId();
  await tx('readwrite', s => s.put({ id, blob, thumb, createdAt: Date.now() }));
  return id;
}

/** Save an already-shrunk photo blob (used by restore). */
export async function putPhoto(id, blob) {
  const thumb = await resize(blob, 360, 0.75);
  await tx('readwrite', s => s.put({ id, blob, thumb, createdAt: Date.now() }));
}

export function getPhoto(id) {
  return tx('readonly', s => s.get(id));
}

export function allPhotoIds() {
  return tx('readonly', s => s.getAllKeys());
}

export function deletePhotos(ids) {
  if (!ids.length) return Promise.resolve();
  return tx('readwrite', s => ids.forEach(id => s.delete(id)));
}

export function clearPhotos() {
  return tx('readwrite', s => s.clear());
}

/* ---------- Object URLs for <img>, cached so lists don't flicker ---------- */

const urlCache = new Map(); // `${id}:${kind}` -> url
export async function photoUrl(id, kind = 'thumb') {
  const k = `${id}:${kind}`;
  if (urlCache.has(k)) return urlCache.get(k);
  const rec = await getPhoto(id);
  if (!rec) return null;
  const url = URL.createObjectURL(kind === 'thumb' ? rec.thumb : rec.blob);
  urlCache.set(k, url);
  return url;
}

/** Remove photos no visit points to any more (left behind by deletes and cancelled edits). */
export async function cleanUpPhotos(usedIds) {
  const used = new Set(usedIds);
  const all = await allPhotoIds();
  await deletePhotos(all.filter(id => !used.has(id)));
}
