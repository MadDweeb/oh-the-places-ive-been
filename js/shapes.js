// City outlines from OpenStreetMap (Nominatim), fetched once per city and kept
// on the phone. Places without an outline (many towns and villages are just a
// point in OpenStreetMap) are remembered too, so we don't keep asking.

import { tx } from './db.js';
import { fold } from './places.js';

const RETRY_NONE_AFTER_MS = 30 * 24 * 3600 * 1000; // look again for missing outlines after 30 days
const GAP_MS = 1100;                                 // Nominatim allows one request per second

const cache = new Map();   // key -> { geometry, bounds } | null (no outline)
const queued = new Set();
const queue = [];
let running = false;
let onShape = () => {};

/** Load everything saved so far. Call once at start. */
export async function initShapes(callback) {
  onShape = callback;
  const all = await tx('shapes', 'readonly', s => s.getAll());
  for (const rec of all) cache.set(rec.key, rec.geometry ? withBounds(rec.geometry) : null);
  return all.length;
}

export const shapeFor = key => cache.get(key) || null;

function withBounds(geometry) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of polygons(geometry)) for (const [x, y] of poly[0]) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { geometry, bounds: [[minY, minX], [maxY, maxX]] };
}

const polygons = g => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

function ringContains(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const contains = (g, lon, lat) => polygons(g).some(p => ringContains(p[0], lon, lat));
const area = g => polygons(g).reduce((sum, p) => {
  let a = 0;
  const r = p[0];
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return sum + Math.abs(a / 2);
}, 0);

const CITY_TYPES = new Set(['city', 'town', 'village', 'municipality', 'hamlet', 'suburb', 'borough', 'city_district', 'island']);

/** Ask OpenStreetMap for the city's outline. Returns a geometry, or null if it has none. */
async function fetchOutline(city) {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', city.name);
  if (/^[A-Z]{2}$/.test(city.country)) url.searchParams.set('countrycodes', city.country.toLowerCase());
  url.searchParams.set('format', 'geojson');
  url.searchParams.set('polygon_geojson', '1');
  url.searchParams.set('polygon_threshold', '0.001'); // ~100 m detail keeps outlines small
  url.searchParams.set('limit', '8');
  url.searchParams.set('accept-language', 'en');
  const res = await fetch(url, { headers: { Accept: 'application/geo+json, application/json' } });
  if (!res.ok) throw new Error('lookup failed');
  const fc = await res.json();
  const want = fold(city.name);
  const candidates = (fc.features || [])
    .filter(f => f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'))
    .filter(f => contains(f.geometry, city.lon, city.lat))
    .map(f => {
      const p = f.properties || {};
      const nameMatch = fold(p.name || String(p.display_name || '').split(',')[0]) === want;
      const typeMatch = CITY_TYPES.has(p.addresstype) || CITY_TYPES.has(p.type);
      return { f, score: (nameMatch ? 0 : 2) + (typeMatch ? 0 : 1), area: area(f.geometry) };
    })
    // Best name/type match first; among equals the smallest area, so "Kyoto" wins over Kyoto Prefecture.
    .sort((a, b) => a.score - b.score || a.area - b.area);
  return candidates.length ? candidates[0].f.geometry : null;
}

/** Make sure we have (or are fetching) the outline for each city. */
export async function ensureShapes(cities) {
  const saved = new Map((await tx('shapes', 'readonly', s => s.getAll())).map(r => [r.key, r]));
  for (const c of cities) {
    const rec = saved.get(c.key);
    if (rec && (rec.geometry || Date.now() - rec.fetchedAt < RETRY_NONE_AFTER_MS)) continue;
    if (queued.has(c.key)) continue;
    queued.add(c.key);
    queue.push(c);
  }
  run();
}

async function run() {
  if (running) return;
  running = true;
  while (queue.length && navigator.onLine !== false) {
    const city = queue.shift();
    try {
      const geometry = await fetchOutline(city);
      await tx('shapes', 'readwrite', s => s.put({ key: city.key, geometry, fetchedAt: Date.now() }));
      cache.set(city.key, geometry ? withBounds(geometry) : null);
      queued.delete(city.key);
      if (geometry) onShape(city.key);
    } catch (e) {
      // Offline or the service is busy: try again later.
      queued.delete(city.key);
      queue.length = 0;
      queued.clear();
      break;
    }
    await new Promise(r => setTimeout(r, GAP_MS));
  }
  running = false;
}
