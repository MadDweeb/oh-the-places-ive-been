// The "x / 195 countries" counter and progress bar above the map.

import { $ } from './dom.js';
import { store } from './store.js';
import { COUNTED_COUNTRIES, TOTAL_COUNTRIES } from './countries.js';
import { filter } from './filter.js';

export function renderStats() {
  const codes = filter.places ? [...filter.places.countries] : store.visitedCodes();
  const counted = codes.filter(c => COUNTED_COUNTRIES.has(c)).length;
  $('count-label').textContent = filter.person ? `countries with ${filter.person}` : 'countries';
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
  $('progress').setAttribute('aria-valuetext', `${counted} of ${TOTAL_COUNTRIES} countries`);
  $('map-hint').classList.toggle('hide', store.visitedCodes().length > 0 || Boolean(filter.person));
}
