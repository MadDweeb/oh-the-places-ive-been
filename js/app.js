import { store, cityKey } from './store.js';
import { COUNTED_COUNTRIES, TOTAL_COUNTRIES, flagFor } from './countries.js';
import { gradientAt, cssVar } from './color.js';
import { getPreference, setPreference, onThemeChange } from './theme.js';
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

// Countries and cities share one canvas (a second canvas on top would swallow
// taps meant for countries). Cities are drawn last so they sit on top, and the
// tolerance gives small dots a finger-sized tap area.
const renderer = L.canvas({ tolerance: 6 });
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

function styleFor(feature) {
  const visited = store.isVisited(feature.id);
  return {
    color: cssVar('--border'),
    weight: 0.6,
    fillOpacity: 1,
    fillColor: visited ? countryColor(feature.id) : cssVar('--land'),
  };
}

const cityRadius = () => Math.max(3.5, Math.min(8, 3 + map.getZoom() * 0.9));

function drawCities() {
  cityLayer.clearLayers();
  const stroke = cssVar('--surface');
  for (const city of store.cities()) {
    L.circleMarker([city.lat, city.lon], {
      renderer,
      radius: cityRadius(),
      color: stroke,
      weight: 1.5,
      fillColor: cityColor(city.country, city.lon),
      fillOpacity: 1,
    }).on('click', () => openCity(city.key)).addTo(cityLayer);
  }
}
map.on('zoomend', () => cityLayer.eachLayer(l => l.setRadius(cityRadius())));

function redrawMap() {
  if (countryLayer) countryLayer.setStyle(styleFor);
  drawCities();
}

fetch('data/countries.topo.json')
  .then(r => r.json())
  .then(async topo => {
    const geo = topojson.feature(topo, topo.objects.ne50);
    await initCountries(geo.features);
    countryLayer = L.geoJSON(geo, {
      renderer,
      style: styleFor,
      onEachFeature(feature, lyr) {
        featuresByCode.set(feature.id, lyr);
        lyr.on('click', () => openCountry(feature.id));
      },
    }).addTo(map);
    fitWorld();
    redrawMap();
  })
  .catch(() => {
    $('map-hint').textContent = "Couldn't load the map. Check your connection and reopen the app.";
    $('map-hint').classList.remove('hide');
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

const SHEETS = ['country', 'city', 'settings', 'import'];
function openSheet(name) {
  SHEETS.forEach(n => { if (n !== name) closeSheet(n); });
  $(name + '-backdrop').hidden = false;
  $(name + '-sheet').hidden = false;
}
function closeSheet(name) {
  $(name + '-backdrop').hidden = true;
  $(name + '-sheet').hidden = true;
}
SHEETS.forEach(n => {
  $(n + '-backdrop').addEventListener('click', () => closeSheet(n));
  $(n + '-close').addEventListener('click', () => closeSheet(n));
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
}

function openCountry(code) {
  currentCountry = code;
  renderCountrySheet();
  openSheet('country');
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
  openSheet('city');
}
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
$('settings-btn').addEventListener('click', () => { renderThemeChoice(); openSheet('settings'); });

/* ---------------- Search ---------------- */

let searchCountry = null;
let lastResults = [];
let onlineResults = null;   // null = not searched online for this query
let onlineState = 'idle';   // idle | loading | error

function openSearch({ country = null } = {}) {
  searchCountry = country;
  $('search-input').value = '';
  onlineResults = null; onlineState = 'idle';
  $('search-filter').hidden = !country;
  if (country) $('search-filter-label').textContent = `${flagFor(country)} In ${countryName(country)}`;
  $('search-input').placeholder = country ? `Search cities in ${countryName(country)}` : 'Search countries or cities';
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
    <span class="state" aria-label="${added ? 'Visited' : 'Add'}">${added ? '✓' : '+'}</span>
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
  if (!$('search-panel').hidden) closeSearch();
  else SHEETS.forEach(closeSheet);
});

store.subscribe(() => {
  redrawMap();
  renderStats();
  if (!$('country-sheet').hidden) renderCountrySheet();
});
onThemeChange(() => { redrawMap(); renderThemeChoice(); });
window.addEventListener('resize', () => map.invalidateSize());
renderStats();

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
