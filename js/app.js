import { store } from './store.js';
import { COUNTED_COUNTRIES, TOTAL_COUNTRIES, flagFor } from './countries.js';
import { gradientAt, cssVar } from './color.js';
import { getPreference, setPreference, onThemeChange } from './theme.js';

const $ = id => document.getElementById(id);

/* ---------------- Map ---------------- */

const map = L.map('map', {
  preferCanvas: true,
  zoomControl: false,
  attributionControl: true,
  worldCopyJump: false,
  minZoom: 0,
  maxZoom: 8,
  zoomSnap: 0,
  zoomDelta: 0.5,
  maxBounds: [[-75, -220], [88, 220]],
  maxBoundsViscosity: 0.8,
});
map.attributionControl.setPrefix(false);
map.attributionControl.addAttribution('Borders: <a href="https://www.naturalearthdata.com/">Natural Earth</a>');

const WORLD = [[-56, -168], [80, 190]];
// Fit the whole world across the screen width, centred a little north of the
// equator where most of the land is.
function fitWorld() {
  map.invalidateSize();
  const zoom = map.getBoundsZoom(WORLD, false, L.point(8, 8));
  map.setView([20, 11], zoom, { animate: false });
}
fitWorld();

let layer = null;
const layersByCode = new Map();

// Position along the gradient comes from the country's longitude, so the map
// sweeps from teal in the Americas to coral across Asia and Oceania.
function gradientPosition(props) {
  return Math.min(1, Math.max(0, (props.lon + 125) / 275));
}

function styleFor(feature) {
  const visited = store.isVisited(feature.id);
  return {
    color: cssVar('--border'),
    weight: 0.6,
    fillOpacity: 1,
    fillColor: visited
      ? gradientAt(cssVar('--grad-a'), cssVar('--grad-b'), gradientPosition(feature.properties))
      : cssVar('--land'),
  };
}

function restyleAll() {
  if (layer) layer.setStyle(styleFor);
}

fetch('data/countries.topo.json')
  .then(r => r.json())
  .then(topo => {
    const geo = topojson.feature(topo, topo.objects.ne50);
    layer = L.geoJSON(geo, {
      style: styleFor,
      onEachFeature(feature, lyr) {
        layersByCode.set(feature.id, lyr);
        lyr.on('click', () => openCountry(feature));
      },
    }).addTo(map);
    fitWorld();
  })
  .catch(() => {
    $('map-hint').textContent = "Couldn't load the map. Check your connection and reopen the app.";
  });

/* ---------------- Stats ---------------- */

function renderStats() {
  const counted = store.visitedCodes().filter(c => COUNTED_COUNTRIES.has(c)).length;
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
  $('map-hint').classList.toggle('hide', store.visitedCodes().length > 0);
}

/* ---------------- Sheets ---------------- */

function openSheet(name) {
  $(name + '-backdrop').hidden = false;
  $(name + '-sheet').hidden = false;
}
function closeSheet(name) {
  $(name + '-backdrop').hidden = true;
  $(name + '-sheet').hidden = true;
}

let currentCountry = null;

function renderCountrySheet() {
  if (!currentCountry) return;
  const { id, properties } = currentCountry;
  const visited = store.isVisited(id);
  $('country-flag').textContent = flagFor(id);
  $('country-name').textContent = properties.name;
  const counts = COUNTED_COUNTRIES.has(id);
  $('country-sub').textContent = visited
    ? (counts ? 'Visited' : "Visited · territory, doesn't count toward the total")
    : (counts ? 'Not visited yet' : "Territory · doesn't count toward the total");
  const btn = $('country-toggle');
  btn.textContent = visited ? 'Remove from visited' : 'Mark as visited';
  btn.classList.toggle('is-visited', visited);
}

function openCountry(feature) {
  currentCountry = feature;
  renderCountrySheet();
  openSheet('country');
}

$('country-toggle').addEventListener('click', () => {
  if (!currentCountry) return;
  store.setVisited(currentCountry.id, !store.isVisited(currentCountry.id));
  closeSheet('country');
});
$('country-close').addEventListener('click', () => closeSheet('country'));
$('country-backdrop').addEventListener('click', () => closeSheet('country'));

function renderThemeChoice() {
  const pref = getPreference();
  document.querySelectorAll('[data-theme-choice]').forEach(b => {
    b.setAttribute('aria-checked', String(b.dataset.themeChoice === pref));
  });
}
document.querySelectorAll('[data-theme-choice]').forEach(b => {
  b.addEventListener('click', () => setPreference(b.dataset.themeChoice));
});
$('settings-btn').addEventListener('click', () => { renderThemeChoice(); openSheet('settings'); });
$('settings-close').addEventListener('click', () => closeSheet('settings'));
$('settings-backdrop').addEventListener('click', () => closeSheet('settings'));

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeSheet('country'); closeSheet('settings'); }
});

/* ---------------- Wire up ---------------- */

store.subscribe(() => { restyleAll(); renderStats(); });
onThemeChange(() => { restyleAll(); renderThemeChoice(); });
window.addEventListener('resize', () => map.invalidateSize());
renderStats();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
