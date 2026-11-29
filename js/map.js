// The world map: countries, the selected country's outline, and zooming to it.
// Pins, city outlines and lines from home are drawn by pins.js.

import { $ } from './dom.js';
import { store } from './store.js';
import { cssVar } from './color.js';
import { polygons, ringArea } from './geo.js';
import { countryColor } from './palette.js';
import { filter } from './filter.js';
import { initCountries } from './places.js';

export const map = L.map('map', {
  preferCanvas: true,
  zoomControl: false,
  attributionControl: true,
  worldCopyJump: false,
  minZoom: 0,
  maxZoom: 10,
  zoomSnap: 0,
  zoomDelta: 0.5,
  maxBounds: [[-75, -220], [88, 220]],
  maxBoundsViscosity: 0.8,
});
map.attributionControl.setPrefix(false);
map.attributionControl.addAttribution(
  'Borders: <a href="https://www.naturalearthdata.com/">Natural Earth</a> · Cities: <a href="https://www.geonames.org/">GeoNames</a>'
);

const WORLD = [[-56, -168], [80, 190]];
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let worldZoom = 0;
// Fit the whole world across the screen width, centred a little north of the
// equator where most of the land is.
function fitWorld(animate = false) {
  map.invalidateSize();
  worldZoom = map.getBoundsZoom(WORLD, false, L.point(8, 8));
  map.setView([20, 11], worldZoom, { animate });
}
fitWorld();

/** Back to the whole-world view (the zoom-out button). */
export const zoomToWorld = () => fitWorld(!reducedMotion());

// The zoom-out button only shows once you've zoomed in.
const syncZoomOut = () => { $('zoom-out').hidden = map.getZoom() < worldZoom + 0.3; };
map.on('zoomend', syncZoomOut);

// Countries and city outlines share one canvas (a second canvas on top would
// swallow taps meant for countries). City outlines are drawn last so they sit
// on top. No extra tap tolerance: at world view it let tiny countries like
// Andorra steal taps meant for France. Cities are pins, which have their own.
export const renderer = L.canvas();

let countryLayer = null;
const featuresByCode = new Map();

/** A country's GeoJSON geometry, once the map has loaded. */
export const countryGeometry = code => featuresByCode.get(code)?.feature.geometry;

function styleFor(feature) {
  const visited = filter.places ? filter.places.countries.has(feature.id) : store.isVisited(feature.id);
  return {
    color: cssVar('--border'),
    weight: 0.6,
    fillOpacity: 1,
    fillColor: visited ? countryColor(feature.id) : cssVar('--land'),
  };
}

/* ----- Selected country outline ----- */

// Drawn in its own pane above the countries and city shapes (below the pins),
// and never takes taps, so tapping a neighbour still selects the neighbour.
map.createPane('highlight').style.zIndex = 450;
map.getPane('highlight').style.pointerEvents = 'none';
const highlightRenderer = L.svg({ pane: 'highlight', padding: 0.5 });
const highlightLayer = L.layerGroup().addTo(map);
let highlightedCode = null;

/** Outline one country and dim the rest of the world (null clears it). */
export function highlightCountry(code) {
  highlightedCode = code;
  highlightLayer.clearLayers();
  const geometry = code && countryGeometry(code);
  if (!geometry) return;
  // Focus: dim the rest of the world with a sheet that has the country cut out.
  const WORLD_RING = [[-85, -720], [85, -720], [85, 720], [-85, 720]];
  const holes = polygons(geometry).map(p => p[0].map(([x, y]) => [y, x]));
  L.polygon([WORLD_RING, ...holes], {
    renderer: highlightRenderer, pane: 'highlight', interactive: false, stroke: false,
    fillColor: cssVar('--dim'), fillOpacity: +cssVar('--dim-opacity') || 0.3, fillRule: 'evenodd',
  }).addTo(highlightLayer);
  const base = { renderer: highlightRenderer, pane: 'highlight', fill: false, interactive: false, lineJoin: 'round', lineCap: 'round' };
  // A soft halo under a crisp line keeps the border readable on any fill colour.
  L.geoJSON(geometry, { ...base, style: { color: cssVar('--surface'), weight: 6, opacity: 0.85 } }).addTo(highlightLayer);
  L.geoJSON(geometry, { ...base, style: { color: cssVar('--text'), weight: 2.4, opacity: 1 } }).addTo(highlightLayer);
}

// Bounds of a country's biggest piece, so France means mainland France rather
// than a box stretching to French Guiana, and the US isn't stretched across the
// date line by the Aleutians.
function mainBounds(geometry) {
  let best = null, bestArea = -1;
  for (const p of polygons(geometry)) {
    const a = ringArea(p[0]);
    if (a > bestArea) { bestArea = a; best = p[0]; }
  }
  return best ? L.latLngBounds(best.map(([x, y]) => [y, x])) : null;
}

/**
 * Zoom so the country's main landmass fills the map between the search bar
 * and the card covering the bottom `coveredPx` pixels of the screen.
 */
export function focusCountry(code, coveredPx) {
  const geometry = countryGeometry(code);
  const bounds = geometry && mainBounds(geometry);
  if (!bounds) return;
  const mapRect = map.getContainer().getBoundingClientRect();
  const bar = $('search-open').getBoundingClientRect();
  const top = Math.max(12, bar.bottom - mapRect.top + 12);
  const bottom = Math.max(12, mapRect.bottom - (window.innerHeight - coveredPx) + 12);
  if (mapRect.height - top - bottom < 80) return;
  map.fitBounds(bounds, {
    paddingTopLeft: [20, top],
    paddingBottomRight: [20, bottom],
    maxZoom: 9,
    animate: !reducedMotion(),
  });
}

/** Recolour the countries (after a change, a new filter or a new theme). */
export function restyleCountries() {
  if (countryLayer) countryLayer.setStyle(styleFor);
  if (highlightedCode) highlightCountry(highlightedCode); // theme colours may have changed
}

/* ----- Taps ----- */

let onCountryTap = () => {};
let onSeaTap = () => {};
let lastFeatureTap = 0;

/** What happens when a country, or the sea around it, is tapped. */
export function onMapTap({ country, sea }) {
  if (country) onCountryTap = country;
  if (sea) onSeaTap = sea;
}

// Tapping the sea (not a country, city or pin) fires straight after a
// feature's own tap too, so ignore it right after one.
export const noteFeatureTap = () => { lastFeatureTap = Date.now(); };
map.on('click', () => {
  if (Date.now() - lastFeatureTap < 300) return;
  onSeaTap();
});

/** Load and draw the countries. Resolves once they're on the map. */
export async function loadCountries() {
  const topo = await (await fetch('data/countries.topo.json')).json();
  const geo = topojson.feature(topo, topo.objects.countries);
  await initCountries(geo.features);
  countryLayer = L.geoJSON(geo, {
    renderer,
    style: styleFor,
    onEachFeature(feature, lyr) {
      featuresByCode.set(feature.id, lyr);
      lyr.on('click', () => { noteFeatureTap(); onCountryTap(feature.id); });
    },
  }).addTo(map);
  fitWorld();
  syncZoomOut();
}

window.addEventListener('resize', () => map.invalidateSize());
