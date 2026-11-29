// Import a list of places: paste text or pick a file, check the matches, add them.

import { $, esc, plural } from './dom.js';
import { store } from './store.js';
import { flagFor } from './countries.js';
import { countryName, resolveList } from './places.js';
import { openSheet, closeSheet } from './sheets.js';
import { toast } from './toast.js';

let matches = [];

function showStep(step) {
  $('import-step-edit').hidden = step !== 'edit';
  $('import-step-review').hidden = step !== 'review';
}

export function openImport() {
  showStep('edit');
  openSheet('import');
}

function reviewRow({ line, match }, i) {
  if (!match) {
    return `<li><span class="flag">❔</span><span class="text miss">${esc(line)}<span class="meta">Not found. Try searching for it instead.</span></span></li>`;
  }
  const code = match.type === 'country' ? match.code : match.country;
  const label = match.type === 'country' ? match.name : `${match.name}, ${countryName(match.country)}`;
  return `<li><span class="flag">${flagFor(code)}</span><span class="text">${esc(label)}<span class="meta">${match.type === 'country' ? 'Country' : 'City'} · from "${esc(line)}"</span></span>
    <input type="checkbox" data-i="${i}" checked aria-label="Include ${esc(label)}"></li>`;
}

function updateAddButton() {
  const n = $('import-review').querySelectorAll('input:checked').length;
  $('import-add').textContent = n ? `Add ${plural(n, 'place', 'places')}` : 'Nothing to add';
  $('import-add').disabled = !n;
}

$('import-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try { $('import-text').value = await file.text(); } catch (err) { toast("Couldn't read that file"); }
});
$('import-check').addEventListener('click', async () => {
  const text = $('import-text').value;
  if (!text.trim()) { $('import-text').focus(); return; }
  const btn = $('import-check');
  btn.textContent = 'Checking…';
  btn.disabled = true; // a second tap would check the list twice
  try {
    matches = await resolveList(text);
  } catch (err) {
    toast("Couldn't load the cities list. Try again when you're online.");
    return;
  } finally {
    btn.textContent = 'Check list';
    btn.disabled = false;
  }
  $('import-review').innerHTML = matches.map(reviewRow).join('');
  updateAddButton();
  showStep('review');
});
$('import-review').addEventListener('change', updateAddButton);
$('import-edit').addEventListener('click', () => showStep('edit'));
$('import-add').addEventListener('click', () => {
  const picked = [...$('import-review').querySelectorAll('input:checked')].map(i => matches[+i.dataset.i].match);
  if (!picked.length) return;
  const snap = store.snapshot();
  store.addMany(picked);
  closeSheet('import');
  $('import-text').value = '';
  toast(`Added ${plural(picked.length, 'place', 'places')}`, snap);
});
