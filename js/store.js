// Visited places, saved on the device.
// Shape:
// {
//   version: 1,
//   countries: { [code]: { addedAt } },
//   cities:    { [key]:  { name, country, lat, lon, addedAt } }
// }
// Later steps add visit dates, notes and photos (photos will move to IndexedDB).

const KEY = 'otpib.data';
const listeners = new Set();

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && typeof data.countries === 'object') {
        data.cities = data.cities || {};
        return data;
      }
    }
  } catch (e) { /* storage blocked or corrupt: start empty */ }
  return { version: 1, countries: {}, cities: {} };
}

let data = read();

function write() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignore */ }
  listeners.forEach(fn => fn(data));
}

const now = () => new Date().toISOString();

/** Stable key for a city, so the same place found two ways isn't added twice. */
export function cityKey(city) {
  const name = city.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  return `${city.country}:${name}:${Math.round(city.lat * 5) / 5},${Math.round(city.lon * 5) / 5}`;
}

export const store = {
  get data() { return data; },

  isVisited(code) { return Boolean(data.countries[code]); },
  visitedCodes() { return Object.keys(data.countries); },

  setVisited(code, visited) {
    if (visited) {
      data.countries[code] = data.countries[code] || { addedAt: now() };
    } else {
      delete data.countries[code];
      // A country you haven't been to can't have cities you've been to.
      for (const [k, c] of Object.entries(data.cities)) if (c.country === code) delete data.cities[k];
    }
    write();
  },

  hasCity(city) { return Boolean(data.cities[cityKey(city)]); },
  cities() { return Object.entries(data.cities).map(([key, c]) => ({ key, ...c })); },
  citiesIn(code) { return this.cities().filter(c => c.country === code).sort((a, b) => a.name.localeCompare(b.name)); },

  addCity(city) {
    const key = cityKey(city);
    if (!data.cities[key]) {
      data.cities[key] = { name: city.name, country: city.country, lat: city.lat, lon: city.lon, addedAt: now() };
    }
    data.countries[city.country] = data.countries[city.country] || { addedAt: now() };
    write();
    return key;
  },

  removeCity(key) {
    delete data.cities[key];
    write();
  },

  /** Add many places in one save. Each item is {type:'country', code} or {type:'city', ...city}. */
  addMany(items) {
    for (const it of items) {
      if (it.type === 'country') {
        data.countries[it.code] = data.countries[it.code] || { addedAt: now() };
      } else {
        const key = cityKey(it);
        data.cities[key] = data.cities[key] || { name: it.name, country: it.country, lat: it.lat, lon: it.lon, addedAt: now() };
        data.countries[it.country] = data.countries[it.country] || { addedAt: now() };
      }
    }
    write();
  },

  /** Put back an earlier snapshot (used by Undo). */
  restore(snapshot) {
    data = JSON.parse(snapshot);
    write();
  },
  snapshot() { return JSON.stringify(data); },

  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};

// Ask the browser not to evict our data when space runs low.
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}
