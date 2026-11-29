// Visit cards in the country and city sheets.

import { esc, formatRange } from './dom.js';
import { photoUrl } from './photos.js';

/** Fill a list with cards for visits ({ place, id, start, end, note, photos, with, cityName? }). */
export function renderVisitCards(list, visits) {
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
export function fillPhotos(el, kind = 'thumb') {
  el.querySelectorAll('img[data-photo]').forEach(img => {
    photoUrl(img.dataset.photo, kind).then(url => { if (url) img.src = url; });
  });
}
