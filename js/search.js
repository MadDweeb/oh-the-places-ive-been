// The full-screen search: find a country or city to add (or to set as home).

import { $, esc } from './dom.js';
import { store, cityKey } from './store.js';
import { COUNTED_COUNTRIES, flagFor } from './countries.js';
import { countryName, loadCities, searchLocal, searchOnline } from './places.js';
import { toast } from './toast.js';
import { setHome, homeFromCountry, homeFromCity, isHomeCity, isHomeCountry } from './home.js';

let searchCountry = null;
let searchMode = 'add';     // 'add' or 'home'
let lastResults = [];
let onlineResults = null;   // null = not searched online for this query
let onlineState = 'idle';   // idle | loading | error

export const isSearchOpen = () => !$('search-panel').hidden;

/** Open the search, optionally limited to one country, or to pick your home. */
export function openSearch({ country = null, mode = 'add' } = {}) {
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

export function closeSearch(fromHistory = false) {
  if (!isSearchOpen()) return;
  $('search-panel').hidden = true;
  if (!fromHistory && history.state?.search) history.back();
}
// The phone's back button closes the search instead of leaving the app.
window.addEventListener('popstate', () => closeSearch(true));

function isAdded(r) {
  if (searchMode === 'home') return r.type === 'country' ? isHomeCountry(r.code) : isHomeCity(r);
  return r.type === 'country' ? store.isVisited(r.code) : store.hasCity(r);
}

function formatPop(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M people';
  if (n >= 1e3) return Math.round(n / 1e3) + 'k people';
  return n + ' people';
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
  const home = searchMode === 'home';
  return `<li><button class="result${added ? ' is-visited' : ''}" data-i="${i}" data-src="${source}">
    <span class="flag" aria-hidden="true">${flagFor(code)}</span>
    <span class="text"><span class="name">${esc(r.name)}</span><span class="meta">${esc(meta)}</span></span>
    <span class="state" aria-label="${home ? (added ? 'Your home' : 'Set as home') : added ? 'Visited' : 'Add'}">${home ? '🏠' : added ? '✓' : '+'}</span>
  </button></li>`;
}

function runSearch() {
  if (!isSearchOpen()) return;
  const q = $('search-input').value.trim();
  lastResults = q || searchCountry ? searchLocal(q, { country: searchCountry }) : [];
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
  $('search-results').innerHTML = html;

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

/** Add or remove a result (or, when picking a home, set it as home). */
function pick(r) {
  if (searchMode === 'home') {
    setHome(r.type === 'country' ? homeFromCountry(r.code) : homeFromCity(r));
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
  if (r) pick(r);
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
