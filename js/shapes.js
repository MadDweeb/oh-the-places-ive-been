// City outlines from OpenStreetMap (Nominatim), fetched once per city and kept
// on the phone. Places without an outline (many towns and villages are just a
// point in OpenStreetMap) are remembered too, so we don't keep asking.
//
// Many coastal cities' official boundaries reach out to sea (Da Nang's even
// takes in the Paracel Islands), so each outline is trimmed to its country's
// land before drawing. The untrimmed outline is what's saved, so the trim can
// change later without fetching again.

import { tx } from './db.js';
import { fold, nominatimUrl } from './places.js';
import { polygons, bbox, overlaps, ringArea, ringContains } from './geo.js';

const RETRY_NONE_AFTER_MS = 30 * 24 * 3600 * 1000; // look again for missing outlines after 30 days
const GAP_MS = 1100;                                 // Nominatim allows one request per second

const cache = new Map();   // key -> { geometry, bounds } | null (no outline)
const saved = new Map();   // key -> { fetchedAt, found }: what's in the database
let ready;                   // resolves once initShapes has loaded what's saved
const loaded = new Promise(resolve => { ready = resolve; });
const queued = new Set();
const queue = [];
let running = false;
let onShape = () => {};
let landFor = () => null;

/**
 * Load everything saved so far. Call once at start, after the countries.
 * land(countryCode) returns that country's GeoJSON geometry, used to trim outlines.
 */
export async function initShapes(callback, land) {
  onShape = callback;
  if (land) landFor = land;
  try {
    const all = await tx('shapes', 'readonly', s => s.getAll());
    for (const rec of all) {
      cache.set(rec.key, prepare(rec.key, rec.geometry));
      saved.set(rec.key, { fetchedAt: rec.fetchedAt, found: Boolean(rec.geometry) });
    }
    return all.length;
  } finally {
    ready();
  }
}

const countryOf = key => key.split(':')[0];

function prepare(key, geometry) {
  if (!geometry) return null;
  const trimmed = trimToLand(geometry, landFor(countryOf(key)));
  return trimmed ? withBounds(trimmed) : null;
}

/** The part of a city outline that's on land. Null if none of it is. */
function trimToLand(geometry, land) {
  const pc = globalThis.polygonClipping;
  if (!land || !pc) return geometry;
  const city = polygons(geometry);
  const box = bbox(city.flatMap(p => p[0]));
  // Only the country's pieces near the city (keeps big countries fast).
  const near = polygons(land).filter(p => overlaps(bbox(p[0]), box));
  if (!near.length) return null;
  try {
    const out = pc.intersection(city, near);
    if (!out.length) return null;
    return out.length === 1 ? { type: 'Polygon', coordinates: out[0] } : { type: 'MultiPolygon', coordinates: out };
  } catch (e) {
    return geometry; // odd shape the trimmer can't handle: draw it as is
  }
}

export const shapeFor = key => cache.get(key) || null;

function withBounds(geometry) {
  const [minX, minY, maxX, maxY] = bbox(polygons(geometry).flatMap(p => p[0]));
  return { geometry, bounds: [[minY, minX], [maxY, maxX]] };
}

const contains = (g, lon, lat) => polygons(g).some(p => ringContains(p[0], lon, lat));
const area = g => polygons(g).reduce((sum, p) => sum + ringArea(p[0]), 0);

const CITY_TYPES = new Set(['city', 'town', 'village', 'municipality', 'hamlet', 'suburb', 'borough', 'city_district', 'island']);

/** Ask OpenStreetMap for the city's outline. Returns a geometry, or null if it has none. */
async function fetchOutline(city) {
  // polygon_threshold 0.001: ~100 m detail keeps outlines small.
  const url = nominatimUrl({ q: city.name, format: 'geojson', polygon_geojson: '1', polygon_threshold: '0.001', limit: '8' }, city.country);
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
  await loaded; // what's saved is kept in memory, so this doesn't read the database each time
  for (const c of cities) {
    const rec = saved.get(c.key);
    if (rec && (rec.found || Date.now() - rec.fetchedAt < RETRY_NONE_AFTER_MS)) continue;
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
      const rec = { key: city.key, geometry, fetchedAt: Date.now() };
      await tx('shapes', 'readwrite', s => s.put(rec));
      saved.set(city.key, { fetchedAt: rec.fetchedAt, found: Boolean(geometry) });
      const shape = prepare(city.key, geometry);
      cache.set(city.key, shape);
      queued.delete(city.key);
      if (shape) onShape(city.key);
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
