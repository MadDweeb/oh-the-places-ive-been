// The city card. Tapping a city zooms to its country (like tapping the country)
// and shows a small card; drag (or tap) it up for visits and options.

import { $ } from './dom.js';
import { store, cityPlace } from './store.js';
import { flagFor } from './countries.js';
import { countryName } from './places.js';
import { cityColor } from './palette.js';
import { closeSheet, isSheetOpen } from './sheets.js';
import { createPeekSheet } from './peek-sheet.js';
import { highlightCountry, focusCountry } from './map.js';
import { toast } from './toast.js';
import { renderVisitCards } from './visit-cards.js';
import { openVisitEditor } from './visit-editor.js';
import { openCountry } from './country-sheet.js';
import { setHome, homeFromCity, isHomeCity, renderHomeButton } from './home.js';

let current = null; // city key

const card = createPeekSheet('city', { onClose: () => highlightCountry(null) });
export const cityCardState = card.state;

function render() {
  const c = store.data.cities[current];
  $('city-flag').textContent = flagFor(c.country);
  $('city-name').textContent = c.name;
  $('city-sub').textContent = `City in ${countryName(c.country)}`;
  $('city-country').textContent = `See ${countryName(c.country)}`;
  renderHomeButton($('city-home'), isHomeCity(c));
  const visits = $('city-visits');
  visits.style.setProperty('--chip', cityColor(c.country, c.lon));
  renderVisitCards(visits, store.visitsFor(cityPlace(current)).map(v => ({ ...v, place: cityPlace(current) })));
  card.keepPeekSize(); // the card's height may have changed
}

/**
 * Show a city. From the map it peeks at the bottom and the map zooms to the
 * city's country; coming back from a visit it reopens fully where it was.
 */
export function openCity(key, { open = false, focus = !open } = {}) {
  const c = store.data.cities[key];
  if (!c) return;
  current = key;
  render();
  card.setState(open ? 'open' : 'peek');
  highlightCountry(c.country);
  if (focus) focusCountry(c.country, card.peekHeight());
}

/** Keep the open sheet up to date after a change (or close it if the city's gone). */
export function refreshCitySheet() {
  if (!isSheetOpen('city') || !current) return;
  if (store.data.cities[current]) render(); else closeSheet('city');
}

const reopen = key => () => openCity(key, { open: true });

$('city-add-visit').addEventListener('click', () => {
  openVisitEditor(cityPlace(current), null, { back: reopen(current) });
});
$('city-visits').addEventListener('click', e => {
  const card = e.target.closest('.visit-card');
  if (card) openVisitEditor(card.dataset.place, card.dataset.id, { back: reopen(current) });
});
$('city-remove').addEventListener('click', () => {
  const c = store.data.cities[current];
  if (!c) return;
  const snap = store.snapshot();
  store.removeCity(current);
  closeSheet('city');
  toast(`Removed ${c.name}`, snap);
});
$('city-country').addEventListener('click', () => {
  const c = store.data.cities[current];
  if (c) openCountry(c.country);
});
$('city-home').addEventListener('click', () => {
  const c = store.data.cities[current];
  if (!c) return;
  setHome(homeFromCity(c));
  render();
});
