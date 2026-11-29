// The country card. Tapping a country on the map zooms to it and shows a small
// card at the bottom; drag (or tap) it up for visits, cities and options.

import { $, esc, plural } from './dom.js';
import { store, countryPlace } from './store.js';
import { COUNTED_COUNTRIES, flagFor } from './countries.js';
import { countryName } from './places.js';
import { countryColor, cityColor } from './palette.js';
import { highlightCountry, focusCountry } from './map.js';
import { closeSheet } from './sheets.js';
import { createPeekSheet } from './peek-sheet.js';
import { toast } from './toast.js';
import { renderVisitCards } from './visit-cards.js';
import { openVisitEditor } from './visit-editor.js';
import { openSearch } from './search.js';
import { setHome, homeFromCountry, isHomeCountry, renderHomeButton } from './home.js';

let current = null;   // country code

const card = createPeekSheet('country', { onClose: () => highlightCountry(null) });
export const countryCardState = card.state;
export const setCountryState = card.setState;
export const peekHeight = card.peekHeight;

/* ----- Contents ----- */

export function renderCountrySheet() {
  const code = current;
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
  list.style.setProperty('--chip', cityColor(code));
  list.innerHTML = store.citiesIn(code).map(c =>
    `<li class="chip"><span>${esc(c.name)}</span><button data-key="${esc(c.key)}" aria-label="Remove ${esc(c.name)}">✕</button></li>`
  ).join('');
  $('country-add-city').textContent = `+ Add a city in ${countryName(code)}`;
  renderHomeButton($('country-home'), isHomeCountry(code));

  const visits = $('country-visits');
  visits.style.setProperty('--chip', countryColor(code));
  renderVisitCards(visits, store.visitsInCountry(code));
  // The card's height may have changed; keep just the top part showing.
  card.keepPeekSize();
}

/**
 * Show a country. From the map it peeks at the bottom and the map zooms to the
 * country; coming back from a visit it reopens fully where it was.
 */
export function openCountry(code, { open = false, focus = !open } = {}) {
  current = code;
  renderCountrySheet();
  setCountryState(open ? 'open' : 'peek');
  highlightCountry(code);
  if (focus) focusCountry(code, peekHeight());
}

const reopen = code => () => openCountry(code, { open: true });

$('country-toggle').addEventListener('click', () => {
  const code = current;
  if (!code) return;
  if (store.isVisited(code)) {
    const snap = store.snapshot();
    const n = store.citiesIn(code).length;
    store.setVisited(code, false);
    toast(`Removed ${countryName(code)}${n ? ` and ${plural(n, 'city', 'cities')}` : ''}`, snap);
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
  openVisitEditor(countryPlace(current), null, { back: reopen(current) });
});
$('country-visits').addEventListener('click', e => {
  const card = e.target.closest('.visit-card');
  if (card) openVisitEditor(card.dataset.place, card.dataset.id, { back: reopen(current) });
});
$('country-add-city').addEventListener('click', () => {
  const code = current;
  closeSheet('country');
  openSearch({ country: code });
});
$('country-home').addEventListener('click', () => {
  if (!current) return;
  setHome(homeFromCountry(current));
  renderCountrySheet();
});
