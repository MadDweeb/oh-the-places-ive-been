// Finding countries and cities by name: offline from the bundled lists,
// and online from OpenStreetMap when you ask for it.

export const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[’'`.]/g, '').replace(/[-_/]/g, ' ').replace(/\s+/g, ' ').trim();

/* ---------- Countries ---------- */

let countries = [];          // [{ code, name, names: [folded...] }]
const countryByCode = new Map();

/** Called once the map's country shapes are loaded. */
export async function initCountries(features) {
  let extra = {};
  try { extra = await (await fetch('data/country-names.json')).json(); } catch (e) {}
  countries = features.map(f => {
    const names = new Set([fold(f.properties.name), fold(f.id)]);
    (extra[f.id] || []).forEach(n => names.add(fold(n)));
    return { code: f.id, name: f.properties.name, names: [...names].filter(Boolean), lon: f.properties.lon, lat: f.properties.lat };
  });
  countries.forEach(c => countryByCode.set(c.code, c));
}

export const countryName = code => countryByCode.get(code)?.name || code;
export const countryInfo = code => countryByCode.get(code);

/** Exact country match for a piece of text such as "japan", "USA" or "GB". */
export function findCountry(text) {
  const q = fold(text);
  if (!q) return null;
  return countries.find(c => c.names.includes(q)) || null;
}

/* ---------- Cities ---------- */

let cities = null;            // [{ name, country, lat, lon, population, key }]
let loading = null;

export function loadCities() {
  if (cities) return Promise.resolve(cities);
  if (!loading) {
    loading = fetch('data/cities.tsv')
      .then(r => { if (!r.ok) throw new Error('cities'); return r.text(); })
      .then(text => {
        const lines = text.split('\n');
        const out = [];
        for (let i = 1; i < lines.length; i++) {
          const p = lines[i].split('\t');
          if (p.length < 5) continue;
          out.push({ name: p[0], country: p[1], lat: +p[2], lon: +p[3], population: +p[4], f: fold(p[0]) });
        }
        cities = out;
        return out;
      })
      .catch(e => { loading = null; throw e; });
  }
  return loading;
}

function score(folded, q) {
  if (folded === q) return 0;
  if (folded.startsWith(q)) return 1;
  if (folded.includes(' ' + q)) return 2;
  if (q.length >= 3 && folded.includes(q)) return 3;
  return -1;
}

/**
 * Search countries and cities. "Paris, France" or "Paris France" narrows to that country.
 * Returns [{ type: 'country', code, name } | { type: 'city', name, country, lat, lon, population }].
 */
export function searchLocal(query, { country = null, limit = 40 } = {}) {
  let q = fold(query.replace(/,/g, ' , '));
  let onlyCountry = country;

  // Trailing country name ("kyoto japan", "kyoto, japan"), unless the whole
  // query is itself a country name ("south korea").
  const wholeIsCountry = countries.some(c => c.names.some(n => n.startsWith(q.replace(/ ,/g, ''))));
  if (!onlyCountry && !wholeIsCountry && q.includes(' ')) {
    const parts = q.split(' , ').length > 1 ? q.split(' , ') : null;
    if (parts) {
      const c = findCountry(parts[parts.length - 1]);
      if (c) { onlyCountry = c.code; q = fold(parts.slice(0, -1).join(' ')); }
    } else {
      const words = q.split(' ');
      for (let n = Math.min(3, words.length - 1); n >= 1; n--) {
        const c = findCountry(words.slice(-n).join(' '));
        if (c) { onlyCountry = c.code; q = words.slice(0, -n).join(' '); break; }
      }
    }
  }
  q = q.replace(/ ,/g, '').trim();

  const results = [];
  if (!onlyCountry && q) {
    for (const c of countries) {
      let best = -1;
      for (const n of c.names) {
        const s = score(n, q);
        if (s >= 0 && (best < 0 || s < best)) best = s;
      }
      if (best >= 0) results.push({ type: 'country', code: c.code, name: c.name, s: best, population: Infinity });
    }
  }

  if (cities && (q || onlyCountry)) {
    for (const c of cities) {
      if (onlyCountry && c.country !== onlyCountry) continue;
      const s = q ? score(c.f, q) : 1;
      if (s >= 0) results.push({ type: 'city', ...c, s });
    }
  }

  results.sort((a, b) => a.s - b.s || b.population - a.population);
  return results.slice(0, limit).map(({ s, f, ...r }) => r);
}

/* ---------- Online (OpenStreetMap Nominatim) ---------- */

/** A Nominatim search URL in English for the given parameters (country: ISO code to limit to). */
export function nominatimUrl(params, country = null) {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('accept-language', 'en');
  if (country && /^[A-Z]{2}$/.test(country)) url.searchParams.set('countrycodes', country.toLowerCase());
  return url;
}

/**
 * Looks up towns, villages and other places that aren't in the offline list.
 * Only runs when the user taps "Search online", so typing never leaves the phone.
 */
export async function searchOnline(query, { country = null } = {}) {
  const url = nominatimUrl({ q: query, format: 'jsonv2', addressdetails: '1', limit: '10', featureType: 'settlement' }, country);
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('Search failed');
  const rows = await res.json();
  const seen = new Set();
  return rows
    .filter(r => r.address && r.address.country_code)
    .map(r => {
      const a = r.address;
      const name = r.name || a.city || a.town || a.village || a.hamlet || r.display_name.split(',')[0];
      return {
        type: 'city',
        name,
        country: a.country_code.toUpperCase(),
        lat: +(+r.lat).toFixed(3),
        lon: +(+r.lon).toFixed(3),
        region: a.state || a.province || a.region || a.county || '',
        online: true,
      };
    })
    .filter(r => { const k = r.name + r.country + r.region; if (seen.has(k)) return false; seen.add(k); return true; });
}

/* ---------- Import ---------- */

/**
 * Turns pasted text or a CSV into places. Each line can be a country ("Japan"),
 * a city ("Kyoto"), or both in any order ("Kyoto, Japan", "Japan;Kyoto", tab separated).
 * Returns [{ line, match | null }].
 */
export async function resolveList(text) {
  await loadCities();
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  // Skip a CSV header such as "city,country".
  if (lines.length && /^(city|town|place|name|country)\b/i.test(lines[0]) && !findCountry(lines[0])) {
    const cells = lines[0].split(/[,;\t]/).map(fold);
    if (cells.every(c => ['city', 'town', 'place', 'name', 'country', 'date', 'notes', 'visited', ''].includes(c))) lines.shift();
  }
  return lines.map(line => {
    const cells = line.replace(/^"|"$/g, '').split(/\s*[,;\t|]\s*/).map(c => c.replace(/^"|"$/g, '').trim()).filter(Boolean);
    let country = null;
    const rest = [];
    for (const c of cells) {
      const found = !country && findCountry(c);
      if (found) country = found; else rest.push(c);
    }
    if (!rest.length && country) return { line, match: { type: 'country', code: country.code, name: country.name } };
    const cityText = rest[0];
    if (!cityText) return { line, match: null };
    const q = fold(cityText);
    let best = null;
    for (const c of cities) {
      if (c.f !== q) continue;
      if (country && c.country !== country.code) continue;
      if (!best || c.population > best.population) best = c;
    }
    if (!best) return { line, match: null };
    const { f, ...city } = best;
    return { line, match: { type: 'city', ...city } };
  });
}
