// Settings: theme, home and lines, import, and backup / restore.

import { $, plural, formatDay } from './dom.js';
import { store } from './store.js';
import { flagFor } from './countries.js';
import { getPreference, setPreference, onThemeChange } from './theme.js';
import { saveBackup, readBackup, restoreBackup, lastBackup } from './backup.js';
import { linesEnabled, setLinesEnabled } from './pins.js';
import { homeLabel } from './home.js';
import { openSheet, closeSheet } from './sheets.js';
import { toast } from './toast.js';
import { openSearch } from './search.js';
import { openImport } from './import-sheet.js';

/* ----- Appearance ----- */

function renderThemeChoice() {
  const pref = getPreference();
  document.querySelectorAll('[data-theme-choice]').forEach(b => {
    b.setAttribute('aria-checked', String(b.dataset.themeChoice === pref));
  });
}
document.querySelectorAll('[data-theme-choice]').forEach(b => {
  b.addEventListener('click', () => setPreference(b.dataset.themeChoice));
});
onThemeChange(renderThemeChoice);

/* ----- Home ----- */

function renderHome() {
  const h = store.home;
  $('home-current').textContent = h
    ? `${flagFor(h.country)} ${homeLabel(h)}`
    : 'Not set yet. Lines to the places you\'ve been start from here.';
  $('home-set').textContent = h ? 'Change home' : 'Set your home';
  $('lines-toggle').checked = linesEnabled();
  $('lines-toggle').disabled = !h;
}
$('home-set').addEventListener('click', () => { closeSheet('settings'); openSearch({ mode: 'home' }); });
$('lines-toggle').addEventListener('change', e => setLinesEnabled(e.target.checked));

$('import-open').addEventListener('click', openImport);

/* ----- Backup ----- */

function renderLastBackup() {
  const last = lastBackup();
  $('backup-last').textContent = last ? `Last backup: ${formatDay(last)}` : 'No backup saved yet.';
}
$('backup-save').addEventListener('click', async () => {
  const btn = $('backup-save');
  btn.disabled = true; btn.textContent = 'Preparing backup…';
  try {
    const how = await saveBackup();
    if (how !== 'cancelled') toast(how === 'shared' ? 'Backup shared' : 'Backup saved to Downloads');
  } catch (e) {
    toast("Couldn't create the backup");
  }
  btn.disabled = false; btn.textContent = 'Save a backup';
  renderLastBackup();
});

let pendingRestore = null;
$('backup-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const info = await readBackup(file);
    pendingRestore = info.payload;
    const when = info.exportedAt ? formatDay(info.exportedAt) : 'an unknown date';
    $('restore-summary').textContent = `Backup from ${when}: ${plural(info.countries, 'country', 'countries')}, ${plural(info.cities, 'city', 'cities')}, ${plural(info.visits, 'visit', 'visits')} and ${plural(info.photos, 'photo', 'photos')}.`;
    openSheet('restore');
  } catch (err) {
    toast(err.message);
  }
});
$('restore-confirm').addEventListener('click', async () => {
  if (!pendingRestore) return;
  const btn = $('restore-confirm');
  btn.disabled = true; btn.textContent = 'Restoring…';
  try {
    await restoreBackup(pendingRestore);
    toast('Backup restored');
  } catch (e) {
    toast("Couldn't restore that backup");
  }
  pendingRestore = null;
  btn.disabled = false; btn.textContent = 'Restore';
  closeSheet('restore');
});

$('settings-btn').addEventListener('click', () => {
  renderThemeChoice();
  renderLastBackup();
  renderHome();
  openSheet('settings');
});
