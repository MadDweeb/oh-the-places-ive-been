# Oh, the Places We've Been

## Install on Android

1. Open **https://maddweeb.github.io/oh-the-places-weve-been/** in Chrome.
2. Tap the **⋮** menu, then **Add to Home screen** (or **Install app**).
3. Open it from your home screen.

The app works offline, and your data stays on your phone. New versions install themselves the next time you open the app while online. If you don't see a change, close the app fully and open it again.

---

A personal travel map for your phone. Countries you've been to light up on a world map, cities show in a darker shade of the same colour, and the header counts how many of the world's 195 countries you've visited.

## Features

- **Adding places:** tap a country on the map, search (countries and about 56,000 cities, works offline), or import a list from Settings. **Search online** finds smaller towns through OpenStreetMap, and only runs when you tap it.
- **Focus on a country or city:** tapping one zooms the map to fit the country and dims the rest of the world. A small card at the bottom shows the name and whether you've been there. Drag it up, or tap it, for visits, cities and options. The zoom-out button goes back to the whole world.
- **City outlines:** cities fill in with their real shape (from OpenStreetMap, trimmed to the coastline) once you zoom in far enough. Otherwise they show as ball pins.
- **Visits:** add dates, notes, photos and who you went with. A visit can belong to a whole country or to one of its cities, and you can move it between them.
- **List view:** the list button shows all your places, most recent trip first or A to Z, with each visit's dates, city, people and notes.
- **Home and travel lines:** set your home (a city or a country). Dotted lines curve from home to everywhere you've been. You can turn them off in Settings.
- **Travel partners:** the people button filters the map, the counter and the list to the places you've been with one person.
- **Backup:** Settings → Save a backup writes one `.json` file with your places, visits and photos. It goes through the share sheet, so you can send it straight to Google Drive. Restoring a backup replaces what's on the phone.
- **Themes:** light, dark, or match the phone.

The counter counts the 193 UN member states plus Vatican City and Palestine. Territories such as Hong Kong or Greenland can still be marked, but they don't add to the total.

## For developers

### How it's built

- Plain HTML, CSS and JavaScript (ES modules) with no build step. The map uses [Leaflet](https://leafletjs.com/), and country borders come from [Natural Earth](https://www.naturalearthdata.com/) (public domain). City outlines are trimmed with [polygon-clipping](https://github.com/mfogel/polygon-clipping) (MIT).
- Places and visits are stored in localStorage (`otpib.data`). Photos (shrunk to 1600 px on the longest side) and city outlines are stored in IndexedDB.
- `js/app.js` starts the app and connects the screens. Each screen has its own file:
  - `map.js` and `pins.js`: the map, pins and lines
  - `country-sheet.js` and `city-sheet.js`: the cards, which share `peek-sheet.js`
  - `visit-editor.js`, `list-sheet.js`, `search.js`, `settings-sheet.js` and so on
- `layers.js` makes the phone's back button close whatever is open on top. Saved data lives in `store.js`, `photos.js` and `shapes.js`.
- Visited countries are coloured along a two-colour gradient (ocean blue to sunset coral) by longitude. To try other colours, change `--grad-a` and `--grad-b` in `css/app.css`.

### Run it locally

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000.

### Publishing

Every push to `main` publishes the site with GitHub Pages (`.github/workflows/pages.yml`).

When you change any app file, bump `VERSION` in `sw.js` so installed copies update. When you add a new file, also add it to the `FILES` list there.

### Data files

- `data/countries.topo.json`: Natural Earth 1:10m countries, built with `scripts/build-countries.sh`.
- `data/cities.tsv`: places with 5,000+ people from [GeoNames](https://www.geonames.org/) (CC BY 4.0), built with `scripts/build-cities.mjs`.
- `data/country-names.json`: other names for each country, used by search and import. These are the Natural Earth names plus hand-added ones such as "USA" and "UK". Edit the file by hand to add more.
