// Visited places, saved on the device.
// Shape:
// {
//   version: 1,
//   countries: { [code]: { addedAt } },
//   cities:    { [key]:  { name, country, lat, lon, addedAt } },
//   visits:    { [placeKey]: [{ id, start, end, note, photos: [photoId] }] }
// }
// placeKey is "country:JP" or "city:<city key>". Photo files live in IndexedDB (photos.js).

const KEY = 'otpib.data';
const listeners = new Set();

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && typeof data.countries === 'object') {
        data.cities = data.cities || {};
        data.visits = data.visits || {};
        return data;
      }
    }
  } catch (e) { /* storage blocked or corrupt: start empty */ }
  return { version: 1, countries: {}, cities: {}, visits: {} };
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

export const countryPlace = code => `country:${code}`;
export const cityPlace = key => `city:${key}`;
const byDate = (a, b) => (b.start || '').localeCompare(a.start || '') || b.id.localeCompare(a.id);

export const store = {
  get data() { return data; },

  isVisited(code) { return Boolean(data.countries[code]); },
  visitedCodes() { return Object.keys(data.countries); },

  setVisited(code, visited) {
    if (visited) {
      data.countries[code] = data.countries[code] || { addedAt: now() };
    } else {
      delete data.countries[code];
      delete data.visits[countryPlace(code)];
      // A country you haven't been to can't have cities you've been to.
      for (const [k, c] of Object.entries(data.cities)) {
        if (c.country === code) { delete data.cities[k]; delete data.visits[cityPlace(k)]; }
      }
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
    delete data.visits[cityPlace(key)];
    write();
  },

  /* ----- Visits (dates, notes, photos) ----- */

  visitsFor(place) { return (data.visits[place] || []).slice().sort(byDate); },

  /** All visits in a country, including its cities' visits, newest first. */
  visitsInCountry(code) {
    const out = this.visitsFor(countryPlace(code)).map(v => ({ ...v, place: countryPlace(code) }));
    for (const c of this.citiesIn(code)) {
      for (const v of this.visitsFor(cityPlace(c.key))) out.push({ ...v, place: cityPlace(c.key), cityName: c.name });
    }
    return out.sort(byDate);
  },

  saveVisit(place, visit) {
    const list = data.visits[place] || (data.visits[place] = []);
    const i = list.findIndex(v => v.id === visit.id);
    const clean = { id: visit.id, start: visit.start || '', end: visit.end || '', note: visit.note || '', photos: visit.photos || [] };
    if (i >= 0) list[i] = clean; else list.push(clean);
    // Saving a visit to a country marks it visited.
    if (place.startsWith('country:')) {
      const code = place.slice(8);
      data.countries[code] = data.countries[code] || { addedAt: now() };
    }
    write();
  },

  deleteVisit(place, id) {
    data.visits[place] = (data.visits[place] || []).filter(v => v.id !== id);
    if (!data.visits[place].length) delete data.visits[place];
    write();
  },

  usedPhotoIds() {
    return Object.values(data.visits).flat().flatMap(v => v.photos || []);
  },

  /** Replace everything (used by restore from backup). */
  replaceAll(newData) {
    data = { version: 1, countries: {}, cities: {}, visits: {}, ...newData };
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
    data.visits = data.visits || {};
    write();
  },
  snapshot() { return JSON.stringify(data); },

  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};

// Ask the browser not to evict our data when space runs low.
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}
