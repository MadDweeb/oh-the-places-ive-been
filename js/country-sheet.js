// The country card. Tapping a country on the map zooms to it and shows a small
// card at the bottom; drag (or tap) it up for visits, cities and options.

import { $, esc, plural } from './dom.js';
import { store, countryPlace } from './store.js';
import { COUNTED_COUNTRIES, flagFor } from './countries.js';
import { countryName } from './places.js';
import { countryColor, cityColor } from './palette.js';
import { highlightCountry, focusCountry } from './map.js';
import { configureSheet, closeSheet, closeOtherSheets } from './sheets.js';
import { toast } from './toast.js';
import { renderVisitCards } from './visit-cards.js';
import { openVisitEditor } from './visit-editor.js';
import { openSearch } from './search.js';
import { setHome, homeFromCountry, isHomeCountry, renderHomeButton } from './home.js';

const sheet = $('country-sheet');
let state = 'closed'; // 'closed' | 'peek' | 'open'
let current = null;   // country code

export const countryCardState = () => state;

configureSheet('country', {
  // Back folds the full card down to the peek, then puts it away.
  back: () => setCountryState(state === 'open' ? 'peek' : 'closed'),
  // While it only peeks, the map stays in use.
  modal: () => state === 'open',
  onClose() {
    state = 'closed';
    sheet.classList.remove('peek', 'dragging');
    sheet.style.transform = '';
    highlightCountry(null);
  },
});

/* ----- Peek and drag ----- */

/** Height of the card's top part: handle, flag, name and visited line. */
export function peekHeight() {
  const head = sheet.querySelector('.country-head');
  const wasHidden = sheet.hidden;
  if (wasHidden) { sheet.style.visibility = 'hidden'; sheet.hidden = false; }
  const safe = parseFloat(getComputedStyle(sheet).paddingBottom) - 16 || 0;
  const h = head.offsetTop + head.offsetHeight + 14 + Math.max(0, safe);
  if (wasHidden) { sheet.hidden = true; sheet.style.visibility = ''; }
  return h;
}
const peekOffset = () => Math.max(0, sheet.offsetHeight - peekHeight());
const keepPeekSize = () => { if (state === 'peek') sheet.style.transform = `translateY(${peekOffset()}px)`; };

export function setCountryState(next) {
  if (next === 'closed') { closeSheet('country'); return; }
  if (sheet.hidden) {
    closeOtherSheets('country');
    sheet.hidden = false;
    sheet.style.transform = 'translateY(100%)';
    void sheet.offsetHeight; // start the slide from below the screen
  }
  state = next;
  sheet.classList.toggle('peek', next === 'peek');
  sheet.setAttribute('aria-modal', String(next === 'open'));
  $('country-backdrop').hidden = next !== 'open';
  $('country-expand').setAttribute('aria-expanded', String(next === 'open'));
  if (next === 'peek') sheet.scrollTop = 0;
  // Buttons hidden below the screen while peeking shouldn't be reachable by keyboard or screen reader.
  for (const el of sheet.children) if (!el.matches('.sheet-handle, .country-head')) el.inert = next === 'peek';
  sheet.style.transform = next === 'open' ? 'translateY(0)' : `translateY(${peekOffset()}px)`;
}

$('country-backdrop').addEventListener('click', () => setCountryState('peek'));
$('country-expand').addEventListener('click', e => {
  e.stopPropagation();
  setCountryState(state === 'open' ? 'peek' : 'open');
});

// Dragging by the handle or the header.
let drag = null;
sheet.addEventListener('pointerdown', e => {
  if (state === 'closed' || e.button > 0) return;
  if (!e.target.closest('.sheet-handle, .country-head') || e.target.closest('button')) return;
  if (state === 'open' && sheet.scrollTop > 0) return;
  const start = state === 'open' ? 0 : peekOffset();
  drag = { id: e.pointerId, y0: e.clientY, start, offset: start, t: performance.now(), lastY: e.clientY, v: 0, moved: false };
  sheet.setPointerCapture(e.pointerId);
});
sheet.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dy = e.clientY - drag.y0;
  if (!drag.moved && Math.abs(dy) < 6) return;
  if (!drag.moved) { drag.moved = true; sheet.classList.add('dragging'); }
  const now = performance.now();
  drag.v = (e.clientY - drag.lastY) / Math.max(1, now - drag.t); // px per ms, + is down
  drag.t = now; drag.lastY = e.clientY;
  drag.offset = Math.min(sheet.offsetHeight, Math.max(0, drag.start + dy));
  sheet.style.transform = `translateY(${drag.offset}px)`;
});
function endDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  sheet.classList.remove('dragging');
  if (!d.moved) { if (state === 'peek') setCountryState('open'); return; } // a tap opens it
  // Settle on the nearest stop, nudged by how fast it was flicked (a drag that
  // paused before letting go isn't a flick).
  const v = performance.now() - d.t > 80 ? 0 : d.v;
  const projected = d.offset + v * 180;
  const stops = [['open', 0], ['peek', peekOffset()], ['closed', sheet.offsetHeight]];
  const [nearest] = stops.reduce((best, s) => (Math.abs(s[1] - projected) < Math.abs(best[1] - projected) ? s : best));
  setCountryState(nearest);
}
sheet.addEventListener('pointerup', endDrag);
sheet.addEventListener('pointercancel', endDrag);
window.addEventListener('resize', keepPeekSize);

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
  keepPeekSize();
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
