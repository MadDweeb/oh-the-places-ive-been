// Travel partners: pick someone to see only the places you've been with them.

import { $, esc, plural } from './dom.js';
import { store } from './store.js';
import { personColor } from './palette.js';
import { filter, setPersonFilter, onFilterChange } from './filter.js';
import { openSheet, closeSheet } from './sheets.js';

function render() {
  const people = store.people();
  const all = `<li><button class="person${filter.person ? '' : ' selected'}" data-name="">
      <span class="avatar" style="background:linear-gradient(135deg in oklch, var(--grad-a), var(--grad-b))">★</span>
      <span class="text"><span class="name">Everyone</span><span class="meta">All your places</span></span>
    </button></li>`;
  $('people-list-ui').innerHTML = people.length ? all + people.map(p => `<li><button class="person${p.name === filter.person ? ' selected' : ''}" data-name="${esc(p.name)}">
      <span class="avatar" style="background:${personColor(p.name)}">${esc([...p.name][0].toUpperCase())}</span>
      <span class="text"><span class="name">${esc(p.name)}</span><span class="meta">${plural(p.places, 'place', 'places')} together</span></span>
    </button></li>`).join('') : '';
}

// The banner on the map while filtering, and the button's "on" look.
onFilterChange(() => {
  $('filter-banner').hidden = !filter.person;
  $('filter-label').textContent = filter.person ? `With ${filter.person}` : '';
  $('people-open').classList.toggle('active', Boolean(filter.person));
});

$('people-open').addEventListener('click', () => { render(); openSheet('people'); });
$('people-list-ui').addEventListener('click', e => {
  const b = e.target.closest('.person');
  if (!b) return;
  setPersonFilter(b.dataset.name);
  closeSheet('people');
});
$('filter-clear').addEventListener('click', () => setPersonFilter(null));
