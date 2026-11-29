// Starts the app and connects the pieces. Each screen lives in its own file:
//   map.js, pins.js       the map, city outlines, pins and lines from home
//   country-sheet.js      the country card (peek, drag up, visits, cities)
//   city-sheet.js         a city's visits and options
//   visit-editor.js       adding and editing a visit
//   search.js             searching for places to add (or your home)
//   people-sheet.js       the travel-partner filter
//   list-sheet.js         the list of your places
//   settings-sheet.js     theme, home, import, backup and restore
//   import-sheet.js       importing a list of places
// The data itself is in store.js (localStorage) and IndexedDB (photos.js, shapes.js).

import { $ } from './dom.js';
import { store } from './store.js';
import { cleanUpPhotos } from './photos.js';
import { onThemeChange } from './theme.js';
import { initShapes, ensureShapes } from './shapes.js';
import { map, loadCountries, countryGeometry, onMapTap, restyleCountries, zoomToWorld } from './map.js';
import { drawCities, drawShapes, onPinTap } from './pins.js';
import { filter, refreshFilter, setPersonFilter, onFilterChange } from './filter.js';
import { renderStats } from './stats.js';
import { toast } from './toast.js';
import { homeLabel } from './home.js';
import { closeSheet, isSheetOpen } from './sheets.js';
import { openCountry, renderCountrySheet, countryCardState } from './country-sheet.js';
import { openCity, refreshCitySheet, cityCardState } from './city-sheet.js';
import { editingPhotoIds } from './visit-editor.js';
import './people-sheet.js';
import { refreshList } from './list-sheet.js';
import './settings-sheet.js';

function redrawMap() {
  refreshFilter();
  restyleCountries();
  drawCities();
}

onMapTap({
  country: code => openCountry(code),
  // Tapping the sea puts a peeking card away.
  sea: () => {
    if (countryCardState() === 'peek') closeSheet('country');
    if (cityCardState() === 'peek') closeSheet('city');
  },
});
$('zoom-out').addEventListener('click', () => {
  closeSheet('country');
  closeSheet('city');
  zoomToWorld();
});
onPinTap({
  city: key => openCity(key),
  home: home => (home.type === 'country' ? openCountry(home.country) : toast(`Home: ${homeLabel(home)}`)),
});

loadCountries()
  .then(() => {
    redrawMap();
    // City outlines: draw the saved ones, then fetch any that are missing.
    initShapes(() => drawShapes(), countryGeometry)
      .then(() => { drawCities(); ensureShapes(store.cities()); })
      .catch(() => {});
  })
  .catch(() => {
    $('map-hint').textContent = "Couldn't load the map. Check your connection and reopen the app.";
    $('map-hint').classList.remove('hide');
  });

store.subscribe(() => {
  ensureShapes(store.cities()).catch(() => {});
  // Drop the filter if that person no longer appears on any visit.
  if (filter.person && !store.people().some(p => p.name === filter.person)) setPersonFilter(null);
  redrawMap();
  renderStats();
  if (isSheetOpen('country')) renderCountrySheet();
  refreshCitySheet();
  refreshList();
});
onFilterChange(() => { redrawMap(); renderStats(); refreshList(); });
onThemeChange(redrawMap);

window.addEventListener('online', () => ensureShapes(store.cities()).catch(() => {}));
renderStats();

// Tidy away photos that no visit uses any more (from deleted visits or cancelled edits).
setTimeout(() => cleanUpPhotos([...store.usedPhotoIds(), ...editingPhotoIds()]).catch(() => {}), 3000);

if ('serviceWorker' in navigator) {
  // When a new version of the app takes over, reload once so it shows straight away.
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then(reg => {
        // Check for a new version whenever the app comes back to the foreground.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  });
}

// Exposed for quick checks from the browser console.
window.otpib = { map, store };
