// One IndexedDB database for things too big for localStorage:
//   photos: visit photos (photos.js)
//   shapes: city outlines from OpenStreetMap (shapes.js)

const DB_NAME = 'otpib';
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('photos')) d.createObjectStore('photos', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('shapes')) d.createObjectStore('shapes', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

/** Run fn(objectStore) in a transaction; resolves with the request's result, if any. */
export function tx(storeName, mode, fn) {
  return open().then(d => new Promise((resolve, reject) => {
    const t = d.transaction(storeName, mode);
    const out = fn(t.objectStore(storeName));
    t.oncomplete = () => resolve(out && 'result' in out ? out.result : out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}
