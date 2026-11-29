import { store, cityKey, countryPlace, cityPlace } from './store.js';
import { addPhoto, photoUrl, cleanUpPhotos } from './photos.js';
import { saveBackup, readBackup, restoreBackup, lastBackup } from './backup.js';
import { COUNTED_COUNTRIES, TOTAL_COUNTRIES, flagFor } from './countries.js';
import { gradientAt, cssVar } from './color.js';
import { getPreference, setPreference, onThemeChange } from './theme.js';
import { initShapes, shapeFor, ensureShapes } from './shapes.js';
import {
  initCountries, countryName, countryInfo, loadCities, searchLocal, searchOnline, resolveList,
} from './places.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- Map ---------------- */

const map = L.map('map', {
  preferCanvas: true,
  zoomControl: false,
  attributionControl: true,
  worldCopyJump: false,
  minZoom: 0,
  maxZoom: 10,
  zoomSnap: 0,
  zoomDelta: 0.5,
  maxBounds: [[-75, -220], [88, 220]],
  maxBoundsViscosity: 0.8,
});
map.attributionControl.setPrefix(false);
map.attributionControl.addAttribution(
  'Borders: <a href="https://www.naturalearthdata.com/">Natural Earth</a> · Cities: <a href="https://www.geonames.org/">GeoNames</a>'
);

const WORLD = [[-56, -168], [80, 190]];
// Fit the whole world across the screen width, centred a little north of the
// equator where most of the land is.
function fitWorld() {
  map.invalidateSize();
  const zoom = map.getBoundsZoom(WORLD, false, L.point(8, 8));
  map.setView([20, 11], zoom, { animate: false });
}
fitWorld();

// Countries and city outlines share one canvas (a second canvas on top would
// swallow taps meant for countries). City outlines are drawn last so they sit
// on top. No extra tap tolerance: at world view it let tiny countries like
// Andorra steal taps meant for France. Cities are pins, which have their own.
const renderer = L.canvas();
const cityLayer = L.layerGroup().addTo(map);

let countryLayer = null;
const featuresByCode = new Map();

// Position along the gradient comes from the country's longitude, so the map
// sweeps from ocean blue in the Americas to sunset coral across Asia and Oceania.
function gradientT(code, fallbackLon = 0) {
  const lon = countryInfo(code)?.lon ?? fallbackLon;
  return Math.min(1, Math.max(0, (lon + 125) / 275));
}
const countryColor = code => gradientAt(cssVar('--grad-a'), cssVar('--grad-b'), gradientT(code));
// Cities: a darker shade of their country's colour.
const cityColor = (code, lon) => gradientAt(cssVar('--grad-a'), cssVar('--grad-b'), gradientT(code, lon), 0.17);

// When filtering by a travel partner, only places visited with them are coloured.
let personFilter = null;      // name or null
let withPerson = null;        // { countries: Set, cities: Set } for personFilter

function styleFor(feature) {
  const visited = withPerson ? withPerson.countries.has(feature.id) : store.isVisited(feature.id);
  return {
    color: cssVar('--border'),
    weight: 0.6,
    fillOpacity: 1,
    fillColor: visited ? countryColor(feature.id) : cssVar('--land'),
  };
}


// A city is drawn as its real outline once that outline is big enough on screen
// to see (and we have one); otherwise as a dot.
const MIN_SHAPE_PX = 14;

function shapeOnScreenPx(bounds) {
  const a = map.latLngToContainerPoint(bounds[0]);
  const b = map.latLngToContainerPoint(bounds[1]);
  return Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
}

/* ----- Pins ----- */

const markerLayer = L.layerGroup().addTo(map);
const lineLayer = L.layerGroup().addTo(map);

function ballPinIcon(color) {
  return L.divIcon({
    className: 'ball-pin',
    iconSize: [22, 34],
    iconAnchor: [11, 33],
    html: `<svg width="22" height="34" viewBox="0 0 22 34" aria-hidden="true">
      <line class="needle" x1="11" y1="17" x2="11" y2="33" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="11" cy="10" r="8.5" fill="${color}" stroke="#fff" stroke-width="1.5"/>
      <circle cx="8" cy="7" r="2.8" fill="#fff" opacity=".55"/>
    </svg>`,
  });
}

function homePinIcon() {
  const a = cssVar('--grad-a'), b = cssVar('--grad-b');
  return L.divIcon({
    className: 'home-pin',
    iconSize: [36, 44],
    iconAnchor: [18, 42],
    html: `<svg width="36" height="44" viewBox="0 0 36 44" aria-hidden="true">
      <defs><linearGradient id="home-grad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
      <path d="M18 43C18 43 3 27.5 3 17a15 15 0 1 1 30 0C33 27.5 18 43 18 43Z" fill="url(#home-grad)" stroke="#fff" stroke-width="2"/>
      <path d="M18 9.5 10 16v9h5.5v-5.5h5V25H26v-9l-8-6.5Z" fill="#fff"/>
    </svg>`,
  });
}

/* ----- Lines from home ----- */

const LINES_KEY = 'otpib.lines';
function linesEnabled() {
  try { return localStorage.getItem(LINES_KEY) !== 'off'; } catch (e) { return true; }
}

// A gentle curve from home to a place, computed in the map's flat projection so
// it never runs off the edge of the world. The dash pattern is in screen pixels,
// so it looks the same at every zoom while the curve follows the map.
function arc(from, to) {
  const crs = map.options.crs;
  const a = crs.latLngToPoint(L.latLng(from), 0);
  const b = crs.latLngToPoint(L.latLng(to), 0);
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.05) return null;
  let nx = -dy / len, ny = dx / len;
  if (ny > 0) { nx = -nx; ny = -ny; } // always bow northwards
  const c = L.point((a.x + b.x) / 2 + nx * len * 0.2, (a.y + b.y) / 2 + ny * len * 0.2);
  const pts = [];
  for (let i = 0; i <= 48; i++) {
    const t = i / 48, u = 1 - t;
    pts.push(crs.pointToLatLng(L.point(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y), 0));
  }
  return pts;
}

function drawLines(destinations) {
  lineLayer.clearLayers();
  const home = store.home;
  if (!home || !linesEnabled()) return;
  for (const d of destinations) {
    const pts = arc([home.lat, home.lon], [d.lat, d.lon]);
    if (!pts) continue;
    L.polyline(pts, {
      renderer,
      color: d.color,
      weight: 2.2,
      opacity: 0.9,
      dashArray: '0.5 7',
      lineCap: 'round',
      interactive: false,
    }).addTo(lineLayer);
  }
}

function drawCities() {
  cityLayer.clearLayers();
  markerLayer.clearLayers();
  const destinations = [];
  const home = store.home;
  const citiesByCountry = new Set();

  for (const city of store.cities()) {
    if (withPerson && !withPerson.cities.has(city.key)) continue;
    citiesByCountry.add(city.country);
    const color = cityColor(city.country, city.lon);
    const shape = shapeFor(city.key);
    if (shape && shapeOnScreenPx(shape.bounds) >= MIN_SHAPE_PX) {
      L.geoJSON(shape.geometry, {
        renderer,
        style: { color, weight: 1, opacity: 1, fillColor: color, fillOpacity: 0.92 },
      }).on('click', () => openCity(city.key)).addTo(cityLayer);
    }
    L.marker([city.lat, city.lon], { icon: ballPinIcon(color), title: city.name, riseOnHover: true })
      .on('click', () => openCity(city.key)).addTo(markerLayer);
    const isHomeCity = home && home.type === 'city' && Math.abs(home.lat - city.lat) < 0.05 && Math.abs(home.lon - city.lon) < 0.05;
    if (!isHomeCity) destinations.push({ lat: city.lat, lon: city.lon, color });
  }

  // Countries you've been to without any cities saved get a line to their middle.
  const codes = withPerson ? [...withPerson.countries] : store.visitedCodes();
  for (const code of codes) {
    if (citiesByCountry.has(code) || (home && home.country === code)) continue;
    const info = countryInfo(code);
    if (info && Number.isFinite(info.lat)) destinations.push({ lat: info.lat, lon: info.lon, color: countryColor(code) });
  }
  drawLines(destinations);

  if (home) {
    L.marker([home.lat, home.lon], { icon: homePinIcon(), title: `Home: ${home.name}`, zIndexOffset: 1000 })
      .on('click', () => (home.type === 'country' ? openCountry(home.country) : toast(`Home: ${homeLabel(home)}`)))
      .addTo(markerLayer);
  }
}
map.on('zoomend', () => drawCities());

/* ----- Selected country outline ----- */

// Drawn in its own pane above the countries and city shapes (below the pins),
// and never takes taps, so tapping a neighbour still selects the neighbour.
map.createPane('highlight').style.zIndex = 450;
map.getPane('highlight').style.pointerEvents = 'none';
const highlightRenderer = L.svg({ pane: 'highlight', padding: 0.5 });
const highlightLayer = L.layerGroup().addTo(map);
let highlightedCode = null;

function highlightCountry(code) {
  highlightedCode = code;
  highlightLayer.clearLayers();
  const lyr = code && featuresByCode.get(code);
  if (!lyr) return;
  const geometry = lyr.feature.geometry;
  // Focus: dim the rest of the world with a sheet that has the country cut out.
  const WORLD_RING = [[-85, -720], [85, -720], [85, 720], [-85, 720]];
  const holes = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map(p => p[0].map(([x, y]) => [y, x]));
  L.polygon([WORLD_RING, ...holes], {
    renderer: highlightRenderer, pane: 'highlight', interactive: false, stroke: false,
    fillColor: cssVar('--dim'), fillOpacity: +cssVar('--dim-opacity') || 0.3, fillRule: 'evenodd',
  }).addTo(highlightLayer);
  const base = { renderer: highlightRenderer, pane: 'highlight', fill: false, interactive: false, lineJoin: 'round', lineCap: 'round' };
  // A soft halo under a crisp line keeps the border readable on any fill colour.
  L.geoJSON(geometry, { ...base, style: { color: cssVar('--surface'), weight: 6, opacity: 0.85 } }).addTo(highlightLayer);
  L.geoJSON(geometry, { ...base, style: { color: cssVar('--text'), weight: 2.4, opacity: 1 } }).addTo(highlightLayer);
}

// Bounds of a country's biggest piece, so France means mainland France rather
// than a box stretching to French Guiana, and the US isn't stretched across the
// date line by the Aleutians.
function mainBounds(geometry) {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  let best = null, bestArea = -1;
  for (const p of polys) {
    const r = p[0];
    let a = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
    if (Math.abs(a) > bestArea) { bestArea = Math.abs(a); best = r; }
  }
  return best ? L.latLngBounds(best.map(([x, y]) => [y, x])) : null;
}

// Zoom so the country's main landmass fills the map between the search bar
// and the country card at the bottom.
function focusCountry(code) {
  const lyr = featuresByCode.get(code);
  const bounds = lyr && mainBounds(lyr.feature.geometry);
  if (!bounds) return;
  const mapRect = map.getContainer().getBoundingClientRect();
  const bar = $('search-open').getBoundingClientRect();
  const top = Math.max(12, bar.bottom - mapRect.top + 12);
  const bottom = Math.max(12, mapRect.bottom - (window.innerHeight - peekHeight()) + 12);
  if (mapRect.height - top - bottom < 80) return;
  map.fitBounds(bounds, {
    paddingTopLeft: [20, top],
    paddingBottomRight: [20, bottom],
    maxZoom: 9,
    animate: true,
  });
}

function redrawMap() {
  withPerson = personFilter ? store.placesWith(personFilter) : null;
  if (countryLayer) countryLayer.setStyle(styleFor);
  drawCities();
  if (highlightedCode) highlightCountry(highlightedCode); // theme colours may have changed
}

fetch('data/countries.topo.json')
  .then(r => r.json())
  .then(async topo => {
    const geo = topojson.feature(topo, topo.objects.countries);
    await initCountries(geo.features);
    countryLayer = L.geoJSON(geo, {
      renderer,
      style: styleFor,
      onEachFeature(feature, lyr) {
        featuresByCode.set(feature.id, lyr);
        lyr.on('click', () => { lastFeatureTap = Date.now(); openCountry(feature.id); });
      },
    }).addTo(map);
    fitWorld();
    redrawMap();
    // City outlines: draw the saved ones, then fetch any that are missing.
    initShapes(() => drawCities(), code => featuresByCode.get(code)?.feature.geometry)
      .then(() => { drawCities(); ensureShapes(store.cities()); })
      .catch(() => {});
  })
  .catch(() => {
    $('map-hint').textContent = "Couldn't load the map. Check your connection and reopen the app.";
    $('map-hint').classList.remove('hide');
  });

/* ---------------- Stats ---------------- */

function renderStats() {
  const codes = withPerson ? [...withPerson.countries] : store.visitedCodes();
  const counted = codes.filter(c => COUNTED_COUNTRIES.has(c)).length;
  $('count-label').textContent = personFilter ? `countries with ${personFilter}` : 'countries';
  const pct = (counted / TOTAL_COUNTRIES) * 100;
  $('visited-count').textContent = counted;
  $('total-count').textContent = TOTAL_COUNTRIES;
  // Show one decimal under 10% so the first few countries still move the number.
  $('visited-percent').textContent = (pct > 0 && pct < 10 ? pct.toFixed(1) : Math.round(pct)) + '%';
  const fill = $('progress-fill');
  fill.style.width = pct + '%';
  // Stretch the gradient across the whole track, so the bar reveals more coral as it grows.
  fill.style.setProperty('--fill-bg', pct > 0 ? (100 / pct) * 100 + '%' : '100%');
  $('progress').setAttribute('aria-valuenow', Math.round(pct));
  $('map-hint').classList.toggle('hide', store.visitedCodes().length > 0 || Boolean(personFilter));
}

/* ---------------- Toast with undo ---------------- */

let toastTimer = null;
let undoSnapshot = null;
function toast(text, snapshot = null) {
  $('toast-text').textContent = text;
  undoSnapshot = snapshot;
  $('toast-undo').hidden = !snapshot;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4000);
}
$('toast-undo').addEventListener('click', () => {
  if (undoSnapshot) store.restore(undoSnapshot);
  $('toast').hidden = true;
});

/* ---------------- Sheets ---------------- */

const SHEETS = ['country', 'city', 'settings', 'import', 'visit', 'restore', 'people'];
function openSheet(name) {
  SHEETS.forEach(n => { if (n !== name) closeSheet(n); });
  $(name + '-backdrop').hidden = false;
  $(name + '-sheet').hidden = false;
}
function closeSheet(name) {
  $(name + '-backdrop').hidden = true;
  $(name + '-sheet').hidden = true;
  if (name === 'country') {
    countryState = 'closed';
    countrySheet.classList.remove('peek', 'dragging');
    countrySheet.style.transform = '';
    if (highlightedCode) highlightCountry(null);
  }
}
SHEETS.forEach(n => {
  if (n !== 'country') $(n + '-backdrop').addEventListener('click', () => closeSheet(n));
  $(n + '-close').addEventListener('click', () => closeSheet(n));
});

/* ----- Country card: peeks at the bottom, drag (or tap) it up for options ----- */

const countrySheet = $('country-sheet');
let countryState = 'closed'; // 'closed' | 'peek' | 'open'

// Height of the card's top part: handle, flag, name and visited line.
function peekHeight() {
  const head = countrySheet.querySelector('.country-head');
  const wasHidden = countrySheet.hidden;
  if (wasHidden) { countrySheet.style.visibility = 'hidden'; countrySheet.hidden = false; }
  const safe = parseFloat(getComputedStyle(countrySheet).paddingBottom) - 16 || 0;
  const h = head.offsetTop + head.offsetHeight + 14 + Math.max(0, safe);
  if (wasHidden) { countrySheet.hidden = true; countrySheet.style.visibility = ''; }
  return h;
}
const peekOffset = () => Math.max(0, countrySheet.offsetHeight - peekHeight());

function setCountryState(state) {
  if (state === 'closed') { closeSheet('country'); return; }
  const first = countrySheet.hidden;
  if (first) {
    SHEETS.forEach(n => { if (n !== 'country') closeSheet(n); });
    countrySheet.hidden = false;
    countrySheet.style.transform = 'translateY(100%)';
    void countrySheet.offsetHeight; // start the slide from below the screen
  }
  countryState = state;
  countrySheet.classList.toggle('peek', state === 'peek');
  countrySheet.setAttribute('aria-modal', String(state === 'open'));
  $('country-backdrop').hidden = state !== 'open';
  $('country-expand').setAttribute('aria-expanded', String(state === 'open'));
  if (state === 'peek') countrySheet.scrollTop = 0;
  countrySheet.style.transform = state === 'open' ? 'translateY(0)' : `translateY(${peekOffset()}px)`;
}

$('country-backdrop').addEventListener('click', () => setCountryState('peek'));
$('country-expand').addEventListener('click', e => {
  e.stopPropagation();
  setCountryState(countryState === 'open' ? 'peek' : 'open');
});

// Dragging by the handle or the header.
let drag = null;
countrySheet.addEventListener('pointerdown', e => {
  if (countryState === 'closed' || e.button > 0) return;
  if (!e.target.closest('.sheet-handle, .country-head') || e.target.closest('button')) return;
  if (countryState === 'open' && countrySheet.scrollTop > 0) return;
  const start = countryState === 'open' ? 0 : peekOffset();
  drag = { id: e.pointerId, y0: e.clientY, start, offset: start, t: performance.now(), lastY: e.clientY, v: 0, moved: false };
  countrySheet.setPointerCapture(e.pointerId);
});
countrySheet.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dy = e.clientY - drag.y0;
  if (!drag.moved && Math.abs(dy) < 6) return;
  if (!drag.moved) { drag.moved = true; countrySheet.classList.add('dragging'); }
  const now = performance.now();
  drag.v = (e.clientY - drag.lastY) / Math.max(1, now - drag.t); // px per ms, + is down
  drag.t = now; drag.lastY = e.clientY;
  drag.offset = Math.min(countrySheet.offsetHeight, Math.max(0, drag.start + dy));
  countrySheet.style.transform = `translateY(${drag.offset}px)`;
});
function endDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  countrySheet.classList.remove('dragging');
  if (!d.moved) { if (countryState === 'peek') setCountryState('open'); return; } // a tap opens it
  // Settle on the nearest stop, nudged by how fast it was flicked (a drag that
  // paused before letting go isn't a flick).
  const v = performance.now() - d.t > 80 ? 0 : d.v;
  const projected = d.offset + v * 180;
  const stops = [['open', 0], ['peek', peekOffset()], ['closed', countrySheet.offsetHeight]];
  const [state] = stops.reduce((best, s) => (Math.abs(s[1] - projected) < Math.abs(best[1] - projected) ? s : best));
  setCountryState(state);
}
countrySheet.addEventListener('pointerup', endDrag);
countrySheet.addEventListener('pointercancel', endDrag);

// Tapping the sea (not a country, city or pin) puts the card away.
let lastFeatureTap = 0;
map.on('click', () => {
  if (Date.now() - lastFeatureTap < 300) return;
  if (countryState === 'peek') closeSheet('country');
});

/* ----- Country ----- */

let currentCountry = null;

function renderCountrySheet() {
  const code = currentCountry;
  if (!code) return;
  const visited = store.isVisited(code);
  const counts = COUNTED_COUNTRIES.has(code);
  $('country-flag').textContent = flagFor(code);
  $('country-name').textContent = countryName(code);
  $('country-sub').textContent = visited
    ? (counts ? 'Visited' : "Visited · territory, doesn't count toward the total")
    : (counts ? 'Not visited yet' : "Territory · doesn't count toward the total");
  const btn = $('country-toggle');
  btn.textContent = visited ? 'Remove from visited' : 'Mark as visited';
  btn.classList.toggle('is-visited', visited);

  const list = $('country-cities');
  const cities = store.citiesIn(code);
  list.style.setProperty('--chip', cityColor(code));
  list.innerHTML = cities.map(c =>
    `<li class="chip"><span>${esc(c.name)}</span><button data-key="${esc(c.key)}" aria-label="Remove ${esc(c.name)}">✕</button></li>`
  ).join('');
  $('country-add-city').textContent = `+ Add a city in ${countryName(code)}`;
  renderHomeButton($('country-home'), store.home && store.home.type === 'country' && store.home.country === code);

  const visits = $('country-visits');
  visits.style.setProperty('--chip', countryColor(code));
  renderVisitCards(visits, store.visitsInCountry(code));
  // The card's height may have changed; keep just the top part showing.
  if (countryState === 'peek') countrySheet.style.transform = `translateY(${peekOffset()}px)`;
}
window.addEventListener('resize', () => {
  if (countryState === 'peek') countrySheet.style.transform = `translateY(${peekOffset()}px)`;
});

/**
 * Show a country. From the map it peeks at the bottom and the map zooms to the
 * country; coming back from a visit it reopens fully where it was.
 */
function openCountry(code, { open = false, focus = !open } = {}) {
  currentCountry = code;
  renderCountrySheet();
  setCountryState(open ? 'open' : 'peek');
  highlightCountry(code);
  if (focus) focusCountry(code);
}

$('country-toggle').addEventListener('click', () => {
  const code = currentCountry;
  if (!code) return;
  if (store.isVisited(code)) {
    const snap = store.snapshot();
    const n = store.citiesIn(code).length;
    store.setVisited(code, false);
    toast(`Removed ${countryName(code)}${n ? ` and ${n} ${n === 1 ? 'city' : 'cities'}` : ''}`, snap);
    closeSheet('country');
  } else {
    store.setVisited(code, true);
    renderCountrySheet();
  }
});
$('country-cities').addEventListener('click', e => {
  const btn = e.target.closest('button[data-key]');
  if (!btn) return;
  const snap = store.snapshot();
  const name = store.data.cities[btn.dataset.key]?.name;
  store.removeCity(btn.dataset.key);
  toast(`Removed ${name}`, snap);
});
$('country-add-visit').addEventListener('click', () => {
  const code = currentCountry;
  openVisitEditor(countryPlace(code), null, { back: () => openCountry(code, { open: true }) });
});
$('country-visits').addEventListener('click', e => {
  const card = e.target.closest('.visit-card');
  if (!card) return;
  const code = currentCountry;
  openVisitEditor(card.dataset.place, card.dataset.id, { back: () => openCountry(code, { open: true }) });
});
$('country-add-city').addEventListener('click', () => {
  const code = currentCountry;
  closeSheet('country');
  openSearch({ country: code });
});

/* ----- City ----- */

let currentCity = null;
function openCity(key) {
  const c = store.data.cities[key];
  if (!c) return;
  currentCity = key;
  $('city-flag').textContent = flagFor(c.country);
  $('city-name').textContent = c.name;
  $('city-sub').textContent = `City in ${countryName(c.country)}`;
  $('city-country').textContent = `See ${countryName(c.country)}`;
  const h = store.home;
  renderHomeButton($('city-home'), h && h.type === 'city' && h.country === c.country && Math.abs(h.lat - c.lat) < 0.05 && Math.abs(h.lon - c.lon) < 0.05);
  const visits = $('city-visits');
  visits.style.setProperty('--chip', cityColor(c.country, c.lon));
  renderVisitCards(visits, store.visitsFor(cityPlace(key)).map(v => ({ ...v, place: cityPlace(key) })));
  openSheet('city');
}
$('city-add-visit').addEventListener('click', () => {
  const key = currentCity;
  openVisitEditor(cityPlace(key), null, { back: () => openCity(key) });
});
$('city-visits').addEventListener('click', e => {
  const card = e.target.closest('.visit-card');
  if (!card) return;
  const key = currentCity;
  openVisitEditor(card.dataset.place, card.dataset.id, { back: () => openCity(key) });
});
$('city-remove').addEventListener('click', () => {
  const c = store.data.cities[currentCity];
  if (!c) return;
  const snap = store.snapshot();
  store.removeCity(currentCity);
  closeSheet('city');
  toast(`Removed ${c.name}`, snap);
});
$('city-country').addEventListener('click', () => {
  const c = store.data.cities[currentCity];
  if (c) openCountry(c.country);
});

/* ----- Settings ----- */

function renderThemeChoice() {
  const pref = getPreference();
  document.querySelectorAll('[data-theme-choice]').forEach(b => {
    b.setAttribute('aria-checked', String(b.dataset.themeChoice === pref));
  });
}
document.querySelectorAll('[data-theme-choice]').forEach(b => {
  b.addEventListener('click', () => setPreference(b.dataset.themeChoice));
});
$('settings-btn').addEventListener('click', () => { renderThemeChoice(); renderLastBackup(); renderHomeSettings(); openSheet('settings'); });

/* ---------------- Visits ---------------- */

const fmtDay = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const parseDay = d => { const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day); };

function formatRange(start, end) {
  if (!start && !end) return 'No dates';
  if (!start || !end || start === end) return fmtDay.format(parseDay(start || end));
  // formatRange gives "12–20 Mar 2024" or "Mar 12 – 20, 2024" depending on the phone's language.
  return fmtDay.formatRange(parseDay(start), parseDay(end));
}

function placeLabel(place) {
  if (place.startsWith('country:')) return countryName(place.slice(8));
  const c = store.data.cities[place.slice(5)];
  return c ? `${c.name}, ${countryName(c.country)}` : '';
}

function renderVisitCards(list, visits) {
  list.innerHTML = visits.map(v => {
    const more = v.photos.length > 4 ? `<span>+${v.photos.length - 4}</span>` : '';
    const thumbs = v.photos.length
      ? `<span class="thumbs">${v.photos.slice(0, 4).map(id => `<img data-photo="${esc(id)}" alt="">`).join('')}${more}</span>`
      : '';
    return `<li><button class="visit-card" data-place="${esc(v.place)}" data-id="${esc(v.id)}">
      <span class="when">${esc(formatRange(v.start, v.end))}${v.cityName ? ` <span class="where">· ${esc(v.cityName)}</span>` : ''}</span>
      ${v.with && v.with.length ? `<span class="with">with ${esc(v.with.join(', '))}</span>` : ''}
      ${v.note ? `<span class="note">${esc(v.note)}</span>` : ''}
      ${thumbs}
    </button></li>`;
  }).join('');
  fillPhotos(list);
}

/** Load thumbnails into any <img data-photo> inside el. */
function fillPhotos(el, kind = 'thumb') {
  el.querySelectorAll('img[data-photo]').forEach(img => {
    photoUrl(img.dataset.photo, kind).then(url => { if (url) img.src = url; });
  });
}

// place: where the visit is saved now; target: where it will be saved (the
// "Where" picker can move it between the country and its cities); newCity: a
// city picked in the editor that isn't saved yet (added only on Save).
let editing = null; // { place, target, country, newCity, visit, isNew, back }

const countryOfPlace = place => (place.startsWith('country:') ? place.slice(8) : store.data.cities[place.slice(5)]?.country);

function openVisitEditor(place, id, { back } = {}) {
  const existing = id ? store.visitsFor(place).find(v => v.id === id) : null;
  const today = new Date().toISOString().slice(0, 10);
  editing = {
    place,
    target: place,
    country: countryOfPlace(place),
    newCity: null,
    isNew: !existing,
    back,
    visit: existing
      ? { ...existing, photos: [...existing.photos] }
      : { id: 'v' + Date.now().toString(36), start: today, end: '', note: '', photos: [], with: personFilter ? [personFilter] : [] },
  };
  editing.visit.with = [...(editing.visit.with || [])];
  $('visit-title').textContent = existing ? 'Edit visit' : 'New visit';
  $('visit-where-search').hidden = true;
  $('visit-where-input').value = '';
  $('visit-where-results').innerHTML = '';
  renderWhere();
  $('visit-start').value = editing.visit.start;
  $('visit-end').value = editing.visit.end;
  $('visit-note').value = editing.visit.note;
  $('visit-delete').hidden = !existing;
  $('visit-with-input').value = '';
  $('people-list').innerHTML = store.people().map(p => `<option value="${esc(p.name)}">`).join('');
  renderWith();
  renderVisitPhotos();
  openSheet('visit');
}

function targetLabel() {
  const t = editing.target;
  if (editing.newCity && t === cityPlace(cityKey(editing.newCity))) return `${editing.newCity.name}, ${countryName(editing.country)}`;
  return placeLabel(t);
}

function renderWhere() {
  const code = editing.country;
  $('visit-place').textContent = `${flagFor(code)} ${targetLabel()}`;
  const options = [{ place: countryPlace(code), label: `All of ${countryName(code)}` }];
  for (const c of store.citiesIn(code)) options.push({ place: cityPlace(c.key), label: c.name });
  if (editing.newCity) {
    const p = cityPlace(cityKey(editing.newCity));
    if (!options.some(o => o.place === p)) options.push({ place: p, label: editing.newCity.name });
  }
  const list = $('visit-where');
  list.style.setProperty('--chip', cityColor(code));
  list.innerHTML = options.map(o =>
    `<li><button type="button" class="${o.place === editing.target ? 'selected' : ''}" data-place="${esc(o.place)}" aria-pressed="${o.place === editing.target}">${esc(o.label)}</button></li>`
  ).join('') + '<li><button type="button" class="other" id="visit-where-other">+ Another city</button></li>';
}

$('visit-where').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || !editing) return;
  if (b.id === 'visit-where-other') {
    const box = $('visit-where-search');
    box.hidden = !box.hidden;
    $('visit-where-results').innerHTML = '';
    if (!box.hidden) {
      $('visit-where-input').placeholder = `Search a city in ${countryName(editing.country)}`;
      $('visit-where-input').value = '';
      $('visit-where-input').focus();
      loadCities().catch(() => {});
    }
    return;
  }
  editing.target = b.dataset.place;
  renderWhere();
});

let whereResults = [];
async function runWhereSearch() {
  const q = $('visit-where-input').value.trim();
  const out = $('visit-where-results');
  if (!q || !editing) { out.innerHTML = ''; return; }
  try { await loadCities(); } catch (e) { out.innerHTML = `<li class="none">Couldn't load the cities list.</li>`; return; }
  if (q !== $('visit-where-input').value.trim() || !editing) return; // typed on meanwhile
  whereResults = searchLocal(q, { country: editing.country, limit: 6 }).filter(r => r.type === 'city');
  out.innerHTML = whereResults.length
    ? whereResults.map((r, i) => `<li><button type="button" data-i="${i}">${esc(r.name)}</button></li>`).join('')
    : `<li class="none">No cities found in ${esc(countryName(editing.country))}.</li>`;
}
$('visit-where-input').addEventListener('input', runWhereSearch);
$('visit-where-results').addEventListener('click', e => {
  const b = e.target.closest('button[data-i]');
  if (!b || !editing) return;
  const r = whereResults[+b.dataset.i];
  const key = cityKey(r);
  if (!store.data.cities[key]) editing.newCity = { name: r.name, country: r.country, lat: r.lat, lon: r.lon };
  editing.target = cityPlace(key);
  $('visit-where-search').hidden = true;
  $('visit-where-input').value = '';
  $('visit-where-results').innerHTML = '';
  renderWhere();
});

function renderVisitPhotos(pending = 0) {
  const grid = $('visit-photos');
  grid.innerHTML = editing.visit.photos.map((id, i) => `<li>
      <button class="view" data-i="${i}" aria-label="View photo ${i + 1}"><img data-photo="${esc(id)}" alt=""></button>
      <button class="remove" data-i="${i}" aria-label="Remove photo ${i + 1}">✕</button>
    </li>`).join('') + '<li><span class="loading"></span></li>'.repeat(pending);
  fillPhotos(grid);
}

function renderWith() {
  $('visit-with').innerHTML = editing.visit.with.map((n, i) =>
    `<li class="chip" style="--chip:${personColor(n)}"><span>${esc(n)}</span><button data-i="${i}" aria-label="Remove ${esc(n)}">✕</button></li>`
  ).join('');
}
function addWithFromInput() {
  if (!editing) return;
  const names = $('visit-with-input').value.split(',').map(n => n.trim().replace(/\s+/g, ' ')).filter(Boolean);
  for (const n of names) {
    // Reuse the existing spelling if it only differs in capitals.
    const known = store.people().find(p => p.name.toLowerCase() === n.toLowerCase());
    const name = known ? known.name : n;
    if (!editing.visit.with.some(w => w.toLowerCase() === name.toLowerCase())) editing.visit.with.push(name);
  }
  $('visit-with-input').value = '';
  renderWith();
}
$('visit-with-add').addEventListener('click', addWithFromInput);
$('visit-with-input').addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addWithFromInput(); }
});
// Picking a suggestion from the list adds it straight away.
$('visit-with-input').addEventListener('input', e => {
  if ((!e.inputType || e.inputType === 'insertReplacementText') && e.target.value.trim()) addWithFromInput();
});
$('visit-with').addEventListener('click', e => {
  const b = e.target.closest('button[data-i]');
  if (!b) return;
  editing.visit.with.splice(+b.dataset.i, 1);
  renderWith();
});

function closeVisitEditor() {
  const back = editing?.back;
  editing = null;
  closeSheet('visit');
  if (back) back();
}

$('visit-start').addEventListener('change', e => {
  // Keep "to" from landing before "from".
  if ($('visit-end').value && $('visit-end').value < e.target.value) $('visit-end').value = e.target.value;
  $('visit-end').min = e.target.value;
});
$('visit-photo-input').addEventListener('change', async e => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!editing || !files.length) return;
  const ed = editing;
  let left = files.length;
  renderVisitPhotos(left);
  for (const f of files) {
    try {
      const id = await addPhoto(f);
      ed.visit.photos.push(id);
    } catch (err) {
      toast(`Couldn't add ${f.name || 'a photo'}`);
    }
    left--;
    if (editing === ed) renderVisitPhotos(left);
  }
});
$('visit-photos').addEventListener('click', e => {
  const rm = e.target.closest('button.remove');
  if (rm) { editing.visit.photos.splice(+rm.dataset.i, 1); renderVisitPhotos(); return; }
  const view = e.target.closest('button.view');
  if (view) openLightbox(editing.visit.photos, +view.dataset.i);
});
$('visit-save').addEventListener('click', () => {
  if (!editing) return;
  const v = editing.visit;
  v.start = $('visit-start').value;
  v.end = $('visit-end').value;
  if (v.start && v.end && v.end < v.start) [v.start, v.end] = [v.end, v.start];
  v.note = $('visit-note').value.trim();
  if ($('visit-with-input').value.trim()) addWithFromInput();
  const { target, newCity } = editing;
  if (newCity && target === cityPlace(cityKey(newCity))) store.addCity(newCity);
  const moved = !editing.isNew && target !== editing.place;
  if (moved) store.deleteVisit(editing.place, v.id);
  store.saveVisit(target, v);
  const where = target.startsWith('city:') ? ` to ${store.data.cities[target.slice(5)]?.name}` : '';
  toast(editing.isNew ? `Visit saved${where}` : moved ? `Visit moved${where || ` to all of ${countryName(editing.country)}`}` : 'Changes saved');
  closeVisitEditor();
});
$('visit-delete').addEventListener('click', () => {
  if (!editing) return;
  const snap = store.snapshot();
  store.deleteVisit(editing.place, editing.visit.id);
  toast('Visit deleted', snap);
  closeVisitEditor();
});
// Cancel goes back to the place without saving.
$('visit-close').addEventListener('click', () => { if (editing?.back) setTimeout(editing.back, 0); });
$('visit-backdrop').addEventListener('click', () => { if (editing?.back) setTimeout(editing.back, 0); });

/* ---------------- Travel partners ---------------- */

// Each person gets a steady colour from the same two-colour gradient.
function personColor(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return gradientAt(cssVar('--grad-a'), cssVar('--grad-b'), (h % 1000) / 1000, 0.08);
}

function renderPeople() {
  const people = store.people();
  const all = `<li><button class="person${personFilter ? '' : ' selected'}" data-name="">
      <span class="avatar" style="background:linear-gradient(135deg in oklch, var(--grad-a), var(--grad-b))">★</span>
      <span class="text"><span class="name">Everyone</span><span class="meta">All your places</span></span>
    </button></li>`;
  $('people-list-ui').innerHTML = people.length ? all + people.map(p => `<li><button class="person${p.name === personFilter ? ' selected' : ''}" data-name="${esc(p.name)}">
      <span class="avatar" style="background:${personColor(p.name)}">${esc([...p.name][0].toUpperCase())}</span>
      <span class="text"><span class="name">${esc(p.name)}</span><span class="meta">${p.places} ${p.places === 1 ? 'place' : 'places'} together</span></span>
    </button></li>`).join('') : '';
}

function setPersonFilter(name) {
  personFilter = name || null;
  $('filter-banner').hidden = !personFilter;
  $('filter-label').textContent = personFilter ? `With ${personFilter}` : '';
  $('people-open').classList.toggle('active', Boolean(personFilter));
  redrawMap();
  renderStats();
}

$('people-open').addEventListener('click', () => { renderPeople(); openSheet('people'); });
$('people-list-ui').addEventListener('click', e => {
  const b = e.target.closest('.person');
  if (!b) return;
  setPersonFilter(b.dataset.name);
  closeSheet('people');
});
$('filter-clear').addEventListener('click', () => setPersonFilter(null));

/* ---------------- Photo viewer ---------------- */

let lb = { ids: [], i: 0 };
function showLightboxPhoto() {
  const img = $('lightbox-img');
  img.removeAttribute('src');
  photoUrl(lb.ids[lb.i], 'full').then(url => { if (url) img.src = url; });
  $('lightbox-count').textContent = lb.ids.length > 1 ? `${lb.i + 1} / ${lb.ids.length}` : '';
  $('lightbox-prev').hidden = $('lightbox-next').hidden = lb.ids.length < 2;
}
function openLightbox(ids, i) {
  lb = { ids, i };
  $('lightbox').hidden = false;
  showLightboxPhoto();
}
const stepLightbox = d => { lb.i = (lb.i + d + lb.ids.length) % lb.ids.length; showLightboxPhoto(); };
$('lightbox-close').addEventListener('click', () => { $('lightbox').hidden = true; });
$('lightbox-prev').addEventListener('click', () => stepLightbox(-1));
$('lightbox-next').addEventListener('click', () => stepLightbox(1));
let touchX = null;
$('lightbox').addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
$('lightbox').addEventListener('touchend', e => {
  if (touchX === null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  touchX = null;
  if (Math.abs(dx) > 50 && lb.ids.length > 1) stepLightbox(dx < 0 ? 1 : -1);
});

/* ---------------- Backup ---------------- */

function renderLastBackup() {
  const last = lastBackup();
  $('backup-last').textContent = last ? `Last backup: ${fmtDay.format(new Date(last))}` : 'No backup saved yet.';
}
$('backup-save').addEventListener('click', async () => {
  const btn = $('backup-save');
  btn.disabled = true; btn.textContent = 'Preparing backup…';
  try {
    const how = await saveBackup();
    if (how !== 'cancelled') toast(how === 'shared' ? 'Backup shared' : 'Backup saved to Downloads');
  } catch (e) {
    toast("Couldn't create the backup");
  }
  btn.disabled = false; btn.textContent = 'Save a backup';
  renderLastBackup();
});

let pendingRestore = null;
$('backup-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const info = await readBackup(file);
    pendingRestore = info.payload;
    const when = info.exportedAt ? fmtDay.format(new Date(info.exportedAt)) : 'an unknown date';
    const n = (x, one, many) => `${x} ${x === 1 ? one : many}`;
    $('restore-summary').textContent = `Backup from ${when}: ${n(info.countries, 'country', 'countries')}, ${n(info.cities, 'city', 'cities')}, ${n(info.visits, 'visit', 'visits')} and ${n(info.photos, 'photo', 'photos')}.`;
    openSheet('restore');
  } catch (err) {
    toast(err.message);
  }
});
$('restore-confirm').addEventListener('click', async () => {
  if (!pendingRestore) return;
  const btn = $('restore-confirm');
  btn.disabled = true; btn.textContent = 'Restoring…';
  try {
    await restoreBackup(pendingRestore);
    toast('Backup restored');
  } catch (e) {
    toast("Couldn't restore that backup");
  }
  pendingRestore = null;
  btn.disabled = false; btn.textContent = 'Restore';
  closeSheet('restore');
});

/* ---------------- Home ---------------- */

function renderHomeButton(btn, isHome) {
  btn.textContent = isHome ? '🏠 This is your home' : '🏠 Set as home';
  btn.classList.toggle('is-home', Boolean(isHome));
  btn.disabled = Boolean(isHome);
}

// "Kyoto, Japan", but just "Singapore" when the city and country share a name.
function homeLabel(h) {
  if (h.type !== 'city' || h.name === countryName(h.country)) return h.name;
  return `${h.name}, ${countryName(h.country)}`;
}

function setHome(place) {
  const snap = store.snapshot();
  store.setHome(place);
  toast(`Home set to ${homeLabel(place)}`, snap);
}

function homeFromCountry(code) {
  const info = countryInfo(code);
  return { type: 'country', name: countryName(code), country: code, lat: info?.lat ?? 0, lon: info?.lon ?? 0 };
}

$('country-home').addEventListener('click', () => {
  if (!currentCountry) return;
  setHome(homeFromCountry(currentCountry));
  renderCountrySheet();
});
$('city-home').addEventListener('click', () => {
  const c = store.data.cities[currentCity];
  if (!c) return;
  setHome({ type: 'city', name: c.name, country: c.country, lat: c.lat, lon: c.lon });
  openCity(currentCity);
});

function renderHomeSettings() {
  const h = store.home;
  $('home-current').textContent = h
    ? `${flagFor(h.country)} ${homeLabel(h)}`
    : 'Not set yet. Lines to the places you\'ve been start from here.';
  $('home-set').textContent = h ? 'Change home' : 'Set your home';
  $('lines-toggle').checked = linesEnabled();
  $('lines-toggle').disabled = !h;
}
$('home-set').addEventListener('click', () => { closeSheet('settings'); openSearch({ mode: 'home' }); });
$('lines-toggle').addEventListener('change', e => {
  try { localStorage.setItem(LINES_KEY, e.target.checked ? 'on' : 'off'); } catch (err) {}
  drawCities();
});

/* ---------------- Search ---------------- */

let searchCountry = null;
let searchMode = 'add';     // 'add' or 'home'
let lastResults = [];
let onlineResults = null;   // null = not searched online for this query
let onlineState = 'idle';   // idle | loading | error

function openSearch({ country = null, mode = 'add' } = {}) {
  searchCountry = country;
  searchMode = mode;
  $('search-input').value = '';
  onlineResults = null; onlineState = 'idle';
  $('search-filter').hidden = !country && mode !== 'home';
  if (mode === 'home') $('search-filter-label').textContent = '🏠 Choose your home city or country';
  else if (country) $('search-filter-label').textContent = `${flagFor(country)} In ${countryName(country)}`;
  $('search-input').placeholder = mode === 'home' ? 'Search your home city or country'
    : country ? `Search cities in ${countryName(country)}` : 'Search countries or cities';
  $('search-panel').hidden = false;
  history.pushState({ search: true }, '');
  setTimeout(() => $('search-input').focus(), 50);
  runSearch();
  loadCities().then(runSearch).catch(() => {
    $('search-foot').innerHTML = "<p>Couldn't load the cities list. Countries still work.</p>";
  });
}

function closeSearch(fromHistory = false) {
  if ($('search-panel').hidden) return;
  $('search-panel').hidden = true;
  if (!fromHistory && history.state?.search) history.back();
}
// The phone's back button closes the search instead of leaving the app.
window.addEventListener('popstate', () => closeSearch(true));

function isAdded(r) {
  if (searchMode === 'home') {
    const h = store.home;
    if (!h) return false;
    return r.type === 'country'
      ? h.type === 'country' && h.country === r.code
      : h.type === 'city' && h.country === r.country && Math.abs(h.lat - r.lat) < 0.05 && Math.abs(h.lon - r.lon) < 0.05;
  }
  return r.type === 'country' ? store.isVisited(r.code) : store.hasCity(r);
}

function resultRow(r, i, source) {
  const code = r.type === 'country' ? r.code : r.country;
  const added = isAdded(r);
  let meta;
  if (r.type === 'country') meta = COUNTED_COUNTRIES.has(r.code) ? 'Country' : 'Territory';
  else {
    const bits = [];
    if (r.region) bits.push(r.region);
    if (!searchCountry || r.country !== searchCountry) bits.push(countryName(r.country));
    if (r.population) bits.push(formatPop(r.population));
    meta = bits.join(' · ') || 'City';
  }
  return `<li><button class="result${added ? ' is-visited' : ''}" data-i="${i}" data-src="${source}">
    <span class="flag" aria-hidden="true">${flagFor(code)}</span>
    <span class="text"><span class="name">${esc(r.name)}</span><span class="meta">${esc(meta)}</span></span>
    <span class="state" aria-label="${searchMode === 'home' ? (added ? 'Your home' : 'Set as home') : added ? 'Visited' : 'Add'}">${searchMode === 'home' ? '🏠' : added ? '✓' : '+'}</span>
  </button></li>`;
}

function formatPop(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M people';
  if (n >= 1e3) return Math.round(n / 1e3) + 'k people';
  return n + ' people';
}

function runSearch() {
  if ($('search-panel').hidden) return;
  const q = $('search-input').value.trim();
  lastResults = q || searchCountry ? searchLocal(q, { country: searchCountry }) : [];
  const list = $('search-results');
  let html = lastResults.map((r, i) => resultRow(r, i, 'local')).join('');
  if (onlineResults && onlineResults.length) {
    html += `<li class="empty" style="padding:12px 16px 4px;text-align:left">From OpenStreetMap</li>`;
    html += onlineResults.map((r, i) => resultRow(r, i, 'online')).join('');
  }
  if (!html) {
    html = q
      ? `<li class="empty">No matches in the offline list.</li>`
      : `<li class="empty">Type a country or city name.<br>Add a country after a city to narrow it down, like "Kyoto Japan".</li>`;
  }
  list.innerHTML = html;

  const foot = $('search-foot');
  if (q.length >= 2 && onlineResults === null) {
    foot.innerHTML = onlineState === 'loading'
      ? `<button class="secondary-btn" disabled>Searching online…</button>`
      : `${onlineState === 'error' ? "<p>Couldn't reach the online search. Check your connection.</p>" : ''}
         <button class="secondary-btn" id="search-online">Can't find it? Search online</button>`;
  } else if (onlineResults && !onlineResults.length) {
    foot.innerHTML = '<p>No online results either. Try a different spelling.</p>';
  } else {
    foot.innerHTML = '';
  }
}

$('search-input').addEventListener('input', () => {
  onlineResults = null; onlineState = 'idle';
  runSearch();
});
$('search-foot').addEventListener('click', async e => {
  if (!e.target.closest('#search-online')) return;
  const q = $('search-input').value.trim();
  onlineState = 'loading'; runSearch();
  try {
    const rows = await searchOnline(q, { country: searchCountry });
    if ($('search-input').value.trim() !== q) return;
    onlineResults = rows; onlineState = 'idle';
  } catch (err) {
    onlineState = 'error';
  }
  runSearch();
});
$('search-results').addEventListener('click', e => {
  const btn = e.target.closest('.result');
  if (!btn) return;
  const r = (btn.dataset.src === 'online' ? onlineResults : lastResults)[+btn.dataset.i];
  if (!r) return;
  if (searchMode === 'home') {
    setHome(r.type === 'country' ? homeFromCountry(r.code) : { type: 'city', name: r.name, country: r.country, lat: r.lat, lon: r.lon });
    closeSearch();
    return;
  }
  const snap = store.snapshot();
  if (r.type === 'country') {
    if (store.isVisited(r.code)) {
      store.setVisited(r.code, false);
      toast(`Removed ${r.name}`, snap);
    } else {
      store.setVisited(r.code, true);
      toast(`Added ${r.name}`, snap);
    }
  } else if (store.hasCity(r)) {
    store.removeCity(cityKey(r));
    toast(`Removed ${r.name}`, snap);
  } else {
    store.addCity(r);
    toast(`Added ${r.name}, ${countryName(r.country)}`, snap);
  }
  runSearch();
});
$('search-back').addEventListener('click', () => closeSearch());
$('search-filter-clear').addEventListener('click', () => {
  searchCountry = null;
  searchMode = 'add';
  $('search-filter').hidden = true;
  $('search-input').placeholder = 'Search countries or cities';
  onlineResults = null;
  runSearch();
  $('search-input').focus();
});
$('search-open').addEventListener('click', () => openSearch());

/* ---------------- Import ---------------- */

let importMatches = [];

function showImportStep(step) {
  $('import-step-edit').hidden = step !== 'edit';
  $('import-step-review').hidden = step !== 'review';
}

$('import-open').addEventListener('click', () => {
  showImportStep('edit');
  openSheet('import');
});
$('import-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  $('import-text').value = await file.text();
  e.target.value = '';
});
$('import-check').addEventListener('click', async () => {
  const text = $('import-text').value;
  if (!text.trim()) { $('import-text').focus(); return; }
  $('import-check').textContent = 'Checking…';
  try {
    importMatches = await resolveList(text);
  } catch (err) {
    $('import-check').textContent = 'Check list';
    toast("Couldn't load the cities list. Try again when you're online.");
    return;
  }
  $('import-check').textContent = 'Check list';
  $('import-review').innerHTML = importMatches.map(({ line, match }, i) => {
    if (!match) {
      return `<li><span class="flag">❔</span><span class="text miss">${esc(line)}<span class="meta">Not found. Try searching for it instead.</span></span></li>`;
    }
    const code = match.type === 'country' ? match.code : match.country;
    const label = match.type === 'country' ? match.name : `${match.name}, ${countryName(match.country)}`;
    return `<li><span class="flag">${flagFor(code)}</span><span class="text">${esc(label)}<span class="meta">${match.type === 'country' ? 'Country' : 'City'} · from "${esc(line)}"</span></span>
      <input type="checkbox" data-i="${i}" checked aria-label="Include ${esc(label)}"></li>`;
  }).join('');
  updateImportButton();
  showImportStep('review');
});
function updateImportButton() {
  const n = $('import-review').querySelectorAll('input:checked').length;
  $('import-add').textContent = n ? `Add ${n} ${n === 1 ? 'place' : 'places'}` : 'Nothing to add';
  $('import-add').disabled = !n;
}
$('import-review').addEventListener('change', updateImportButton);
$('import-edit').addEventListener('click', () => showImportStep('edit'));
$('import-add').addEventListener('click', () => {
  const picked = [...$('import-review').querySelectorAll('input:checked')].map(i => importMatches[+i.dataset.i].match);
  if (!picked.length) return;
  const snap = store.snapshot();
  store.addMany(picked);
  closeSheet('import');
  $('import-text').value = '';
  toast(`Added ${picked.length} ${picked.length === 1 ? 'place' : 'places'}`, snap);
});

/* ---------------- Wire up ---------------- */

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('lightbox').hidden) $('lightbox').hidden = true;
  else if (!$('search-panel').hidden) closeSearch();
  else SHEETS.forEach(closeSheet);
});

window.addEventListener('online', () => ensureShapes(store.cities()).catch(() => {}));

store.subscribe(() => {
  ensureShapes(store.cities()).catch(() => {});
  // Drop the filter if that person no longer appears on any visit.
  if (personFilter && !store.people().some(p => p.name === personFilter)) setPersonFilter(null);
  redrawMap();
  renderStats();
  if (!$('country-sheet').hidden) renderCountrySheet();
  if (!$('city-sheet').hidden && currentCity) {
    if (store.data.cities[currentCity]) openCity(currentCity); else closeSheet('city');
  }
});
onThemeChange(() => { redrawMap(); renderThemeChoice(); });
window.addEventListener('resize', () => map.invalidateSize());
renderStats();

// Tidy away photos that no visit uses any more (from deleted visits or cancelled edits).
setTimeout(() => cleanUpPhotos([...store.usedPhotoIds(), ...(editing?.visit.photos || [])]).catch(() => {}), 3000);

if ('serviceWorker' in navigator) {
  // When a new version of the app takes over, reload once so it shows straight away.
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then(reg => {
        // Check for a new version whenever the app comes back to the foreground.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  });
}

// Exposed for quick checks from the browser console.
window.otpib = { map, store };
