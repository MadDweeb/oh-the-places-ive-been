// Everything drawn on top of the countries: city outlines, ball pins, the home
// pin and the dotted lines from home.

import { store } from './store.js';
import { cssVar } from './color.js';
import { countryInfo } from './places.js';
import { shapeFor } from './shapes.js';
import { map, renderer, noteFeatureTap } from './map.js';
import { countryColor, cityColor } from './palette.js';
import { filter } from './filter.js';
import { isHomeCity } from './home.js';

const cityLayer = L.layerGroup().addTo(map);
const markerLayer = L.layerGroup().addTo(map);
const lineLayer = L.layerGroup().addTo(map);

let handlers = { city: () => {}, home: () => {} };
/** What tapping a city (its pin or outline) or the home pin does. */
export function onPinTap(h) { handlers = { ...handlers, ...h }; }

// A city is drawn as its real outline once that outline is big enough on screen
// to see (and we have one); otherwise as a dot.
const MIN_SHAPE_PX = 14;

function shapeOnScreenPx(bounds) {
  const a = map.latLngToContainerPoint(bounds[0]);
  const b = map.latLngToContainerPoint(bounds[1]);
  return Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
}

/* ----- Pins ----- */

const ballIcons = new Map(); // colour -> icon, so redraws reuse them
function ballPinIcon(color) {
  if (!ballIcons.has(color)) ballIcons.set(color, makeBallPinIcon(color));
  return ballIcons.get(color);
}
function makeBallPinIcon(color) {
  return L.divIcon({
    className: 'ball-pin',
    iconSize: [22, 34],
    iconAnchor: [11, 33],
    html: `<svg width="22" height="34" viewBox="0 0 22 34" aria-hidden="true">
      <line class="needle" x1="11" y1="17" x2="11" y2="33" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="11" cy="10" r="8.5" fill="${color}" stroke="#fff" stroke-width="1.5"/>
      <circle cx="8" cy="7" r="2.8" fill="#fff" opacity=".55"/>
    </svg>`,
  });
}

function homePinIcon() {
  const a = cssVar('--grad-a'), b = cssVar('--grad-b');
  return L.divIcon({
    className: 'home-pin',
    iconSize: [27, 33],
    iconAnchor: [13.5, 31.5],
    html: `<svg width="27" height="33" viewBox="0 0 36 44" aria-hidden="true">
      <defs><linearGradient id="home-grad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
      <path d="M18 43C18 43 3 27.5 3 17a15 15 0 1 1 30 0C33 27.5 18 43 18 43Z" fill="url(#home-grad)" stroke="#fff" stroke-width="2"/>
      <path d="M18 9.5 10 16v9h5.5v-5.5h5V25H26v-9l-8-6.5Z" fill="#fff"/>
    </svg>`,
  });
}

/* ----- Lines from home ----- */

const LINES_KEY = 'otpib.lines';
export function linesEnabled() {
  try { return localStorage.getItem(LINES_KEY) !== 'off'; } catch (e) { return true; }
}
export function setLinesEnabled(on) {
  try { localStorage.setItem(LINES_KEY, on ? 'on' : 'off'); } catch (e) {}
  drawCities();
}

// A gentle curve from home to a place, computed in the map's flat projection so
// it never runs off the edge of the world. The dash pattern is in screen pixels,
// so it looks the same at every zoom while the curve follows the map.
function arc(from, to) {
  const crs = map.options.crs;
  const a = crs.latLngToPoint(L.latLng(from), 0);
  const b = crs.latLngToPoint(L.latLng(to), 0);
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.05) return null;
  let nx = -dy / len, ny = dx / len;
  if (ny > 0) { nx = -nx; ny = -ny; } // always bow northwards
  const c = L.point((a.x + b.x) / 2 + nx * len * 0.2, (a.y + b.y) / 2 + ny * len * 0.2);
  const pts = [];
  for (let i = 0; i <= 48; i++) {
    const t = i / 48, u = 1 - t;
    pts.push(crs.pointToLatLng(L.point(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y), 0));
  }
  return pts;
}

function drawLines(destinations) {
  lineLayer.clearLayers();
  const home = store.home;
  if (!home || !linesEnabled()) return;
  for (const d of destinations) {
    const pts = arc([home.lat, home.lon], [d.lat, d.lon]);
    if (!pts) continue;
    L.polyline(pts, {
      renderer,
      color: d.color,
      weight: 2.2,
      opacity: 0.9,
      dashArray: '0.5 7',
      lineCap: 'round',
      interactive: false,
    }).addTo(lineLayer);
  }
}

/** The cities to draw (all of them, or only those visited with the filtered person). */
function shownCities() {
  const only = filter.places;
  return store.cities().filter(c => !only || only.cities.has(c.key));
}

/**
 * City outlines big enough to see at this zoom. Cheap enough to run on every
 * zoom; pins and lines don't change with zoom, so they're left alone.
 */
export function drawShapes() {
  const had = cityLayer.getLayers().length;
  cityLayer.clearLayers();
  for (const city of shownCities()) {
    const shape = shapeFor(city.key);
    if (!shape || shapeOnScreenPx(shape.bounds) < MIN_SHAPE_PX) continue;
    const color = cityColor(city.country, city.lon);
    L.geoJSON(shape.geometry, {
      renderer,
      style: { color, weight: 1, opacity: 1, fillColor: color, fillOpacity: 0.92 },
    }).on('click', () => { noteFeatureTap(); handlers.city(city.key); }).addTo(cityLayer);
  }
  // Outlines share a canvas with the lines; keep the lines on top, as they were drawn.
  if (cityLayer.getLayers().length || had) lineLayer.eachLayer(l => l.bringToFront());
}

/** Redraw city outlines, pins and lines (after a change or a new theme). */
export function drawCities() {
  drawShapes();
  markerLayer.clearLayers();
  const destinations = [];
  const home = store.home;
  const citiesByCountry = new Set();
  const only = filter.places;

  for (const city of shownCities()) {
    citiesByCountry.add(city.country);
    const color = cityColor(city.country, city.lon);
    L.marker([city.lat, city.lon], { icon: ballPinIcon(color), title: city.name, riseOnHover: true })
      .on('click', () => handlers.city(city.key)).addTo(markerLayer);
    if (!isHomeCity(city)) destinations.push({ lat: city.lat, lon: city.lon, color });
  }

  // Countries you've been to without any cities saved get a line to their middle.
  const codes = only ? [...only.countries] : store.visitedCodes();
  for (const code of codes) {
    if (citiesByCountry.has(code) || (home && home.country === code)) continue;
    const info = countryInfo(code);
    if (info && Number.isFinite(info.lat)) destinations.push({ lat: info.lat, lon: info.lon, color: countryColor(code) });
  }
  drawLines(destinations);

  if (home) {
    L.marker([home.lat, home.lon], { icon: homePinIcon(), title: `Home: ${home.name}`, zIndexOffset: 1000 })
      .on('click', () => handlers.home(home))
      .addTo(markerLayer);
  }
}
map.on('zoomend', drawShapes);
