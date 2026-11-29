// Visited places, saved on the device.
// Shape: { version: 1, countries: { [code]: { addedAt: ISOString } } }
// Later steps add cities, visit dates, notes and photos (photos will move to IndexedDB).

const KEY = 'otpib.data';
const listeners = new Set();

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && typeof data.countries === 'object') return data;
    }
  } catch (e) { /* storage blocked or corrupt: start empty */ }
  return { version: 1, countries: {} };
}

let data = read();

function write() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignore */ }
  listeners.forEach(fn => fn(data));
}

export const store = {
  get data() { return data; },
  isVisited(code) { return Boolean(data.countries[code]); },
  setVisited(code, visited) {
    if (visited) data.countries[code] = data.countries[code] || { addedAt: new Date().toISOString() };
    else delete data.countries[code];
    write();
  },
  visitedCodes() { return Object.keys(data.countries); },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};

// Ask the browser not to evict our data when space runs low.
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}
