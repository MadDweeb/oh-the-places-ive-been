# Oh, the Places I've Been

A personal travel map for your phone. Countries you've visited light up on a world map, and the header shows how many of the world's 195 countries you've been to.

## Install on Android

1. Open **https://maddweeb.github.io/oh-the-places-ive-been/** in Chrome.
2. Tap the **⋮** menu, then **Add to Home screen** (or **Install app**).
3. Open it from your home screen. It works offline, and your data stays on your phone.

## How it works

- Plain HTML, CSS and JavaScript with no build step. The map uses [Leaflet](https://leafletjs.com/) and country borders from [Natural Earth](https://www.naturalearthdata.com/) (public domain). City outlines are trimmed to the coastline with [polygon-clipping](https://github.com/mfogel/polygon-clipping) (MIT).
- **Adding places:** tap a country on the map, use the search bar (countries and about 56,000 cities, offline), or import a list from Settings. "Search online" looks up smaller towns through OpenStreetMap, and only runs when you tap it.
- Cities are filled in with their real outline (from OpenStreetMap, fetched once per city and saved in IndexedDB) in a darker shade of their country's colour once you zoom in far enough to see them. Zoomed out, or for places without an outline, they show as dots. Adding a city also marks its country.
- **Visits:** each country or city can have visits with dates, notes and photos. Photos are shrunk (longest side 1600px) and kept in the phone's IndexedDB; everything else is in localStorage.
- **Home and travel lines:** set your home (a city or a country) in Settings or from any place's sheet. Visited cities get ball pins, and dotted lines curve from home to every city and country you've been to. Lines can be turned off in Settings.
- **Travel partners:** tag visits with who you went with. The people button on the map filters the map and the counter to the places you've been with one person.
- **Backup:** Settings → Save a backup writes one `.json` file with your places, visits and photos (via the share sheet, so it can go straight to Google Drive). Restore from a backup replaces what's on the phone.
- The counter counts the 193 UN member states plus Vatican City and Palestine. Territories such as Hong Kong or Greenland can still be marked but don't add to the total.
- Visited countries are coloured along a two-colour gradient (ocean blue to sunset coral) by longitude. Change `--grad-a` and `--grad-b` in `css/app.css` to try other colours.
- Code layout: `js/app.js` starts the app and connects the screens, each of which has its own file (`map.js`, `pins.js`, `country-sheet.js`, `city-sheet.js`, `visit-editor.js`, `search.js`, `settings-sheet.js` and so on). `layers.js` makes the phone's back button close whatever is open on top. Saved data lives in `store.js` (localStorage) and IndexedDB (`photos.js`, `shapes.js`).
- Every push to `main` publishes the site with GitHub Pages (`.github/workflows/pages.yml`). When you change any app file, bump `VERSION` in `sw.js` so installed copies update.

## Run it locally

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Data files

- `data/countries.topo.json`: Natural Earth 1:10m countries (the most detailed set), built with `scripts/build-countries.sh`.
- `data/cities.tsv`: places with 5,000+ people from [GeoNames](https://www.geonames.org/) (CC BY 4.0), built with `scripts/build-cities.mjs`.
- `data/country-names.json`: other names for each country (Natural Earth names plus hand-added ones like "USA" and "UK") used by search and import. Edit it by hand to add more.
