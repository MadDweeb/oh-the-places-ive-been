// The list view: every country you've been to, newest trip first (or A–Z),
// with its visits (dates, city, who with, notes) and cities. Follows the
// travel-partner filter. Tap a country to see it on the map, or a visit to edit it.

import { $, esc, plural, formatRange } from './dom.js';
import { store } from './store.js';
import { flagFor } from './countries.js';
import { countryName } from './places.js';
import { countryColor } from './palette.js';
import { filter } from './filter.js';
import { openSheet, closeSheet, isSheetOpen } from './sheets.js';
import { openVisitEditor } from './visit-editor.js';
import { openCountry } from './country-sheet.js';

const SORT_KEY = 'otpib.listSort';
let sort = 'recent'; // 'recent' | 'az'
try { if (localStorage.getItem(SORT_KEY) === 'az') sort = 'az'; } catch (e) { /* private mode */ }

const lastDay = v => v.end || v.start || '';

function groups() {
  const person = filter.person;
  const codes = filter.places ? [...filter.places.countries] : store.visitedCodes();
  return codes.map(code => {
    let visits = store.visitsInCountry(code);
    if (person) visits = visits.filter(v => (v.with || []).includes(person));
    visits.sort((a, b) => lastDay(b).localeCompare(lastDay(a)));
    let cities = store.citiesIn(code);
    if (filter.places) cities = cities.filter(c => filter.places.cities.has(c.key));
    return { code, name: countryName(code), visits, cities, latest: visits.reduce((m, v) => (lastDay(v) > m ? lastDay(v) : m), '') };
  }).sort((a, b) => (sort === 'recent' ? b.latest.localeCompare(a.latest) : 0) || a.name.localeCompare(b.name));
}

function render() {
  const list = groups();
  const nVisits = list.reduce((n, g) => n + g.visits.length, 0);
  const nCities = list.reduce((n, g) => n + g.cities.length, 0);
  $('list-summary').textContent = [
    plural(list.length, 'country', 'countries'), plural(nCities, 'city', 'cities'), plural(nVisits, 'visit', 'visits'),
  ].join(' · ') + (filter.person ? ` with ${filter.person}` : '');
  document.querySelectorAll('[data-list-sort]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.listSort === sort)));

  $('list-places').innerHTML = list.map(g => {
    const visitedCities = new Set(g.visits.map(v => v.cityName).filter(Boolean));
    const others = g.cities.filter(c => !visitedCities.has(c.name)).map(c => c.name);
    const meta = [g.visits.length ? plural(g.visits.length, 'visit', 'visits') : 'No visits added', g.cities.length ? plural(g.cities.length, 'city', 'cities') : '']
      .filter(Boolean).join(' · ');
    return `<li class="place-group" style="--chip:${countryColor(g.code)}">
      <button class="place-head" data-country="${esc(g.code)}">
        <span class="flag" aria-hidden="true">${flagFor(g.code)}</span>
        <span class="text"><span class="name">${esc(g.name)}</span><span class="meta">${esc(meta)}</span></span>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      ${g.visits.length ? `<ul class="place-visits">${g.visits.map(v => `<li><button class="place-visit" data-place="${esc(v.place)}" data-id="${esc(v.id)}">
          <span class="line"><span class="when">${esc(formatRange(v.start, v.end))}</span>${v.cityName ? `<span class="where">${esc(v.cityName)}</span>` : ''}</span>
          ${v.with && v.with.length ? `<span class="with">with ${esc(v.with.join(', '))}</span>` : ''}
          ${v.note ? `<span class="note">${esc(v.note)}</span>` : ''}
          ${v.photos.length ? `<span class="photos">${plural(v.photos.length, 'photo', 'photos')}</span>` : ''}
        </button></li>`).join('')}</ul>` : ''}
      ${others.length ? `<p class="place-cities">${g.visits.length ? 'Also ' : ''}${esc(others.join(', '))}</p>` : ''}
    </li>`;
  }).join('');
}

export function openList() {
  render();
  openSheet('list');
}

/** Keep the list up to date after a change. */
export function refreshList() { if (isSheetOpen('list')) render(); }

$('list-open').addEventListener('click', openList);
document.querySelectorAll('[data-list-sort]').forEach(b => b.addEventListener('click', () => {
  sort = b.dataset.listSort;
  try { localStorage.setItem(SORT_KEY, sort); } catch (e) { /* private mode */ }
  render();
}));
$('list-places').addEventListener('click', e => {
  const visit = e.target.closest('.place-visit');
  if (visit) { openVisitEditor(visit.dataset.place, visit.dataset.id, { back: openList }); return; }
  const head = e.target.closest('.place-head');
  if (head) { closeSheet('list'); openCountry(head.dataset.country); }
});
