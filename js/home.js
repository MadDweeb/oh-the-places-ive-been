// Your home: a city or a country that the lines on the map start from.

import { store } from './store.js';
import { countryName, countryInfo } from './places.js';
import { toast } from './toast.js';

/** Two points close enough (about 5 km) to be the same city. */
export const sameSpot = (a, b) => Math.abs(a.lat - b.lat) < 0.05 && Math.abs(a.lon - b.lon) < 0.05;

/** Is this city your home? */
export function isHomeCity(city) {
  const h = store.home;
  return Boolean(h && h.type === 'city' && h.country === city.country && sameSpot(h, city));
}

export function isHomeCountry(code) {
  const h = store.home;
  return Boolean(h && h.type === 'country' && h.country === code);
}

// "Kyoto, Japan", but just "Singapore" when the city and country share a name.
export function homeLabel(h) {
  if (h.type !== 'city' || h.name === countryName(h.country)) return h.name;
  return `${h.name}, ${countryName(h.country)}`;
}

export function homeFromCountry(code) {
  const info = countryInfo(code);
  return { type: 'country', name: countryName(code), country: code, lat: info?.lat ?? 0, lon: info?.lon ?? 0 };
}

export const homeFromCity = c => ({ type: 'city', name: c.name, country: c.country, lat: c.lat, lon: c.lon });

export function setHome(place) {
  const snap = store.snapshot();
  store.setHome(place);
  toast(`Home set to ${homeLabel(place)}`, snap);
}

/** The "Set as home" button on a place's sheet. */
export function renderHomeButton(btn, isHome) {
  btn.textContent = isHome ? '🏠 This is your home' : '🏠 Set as home';
  btn.classList.toggle('is-home', Boolean(isHome));
  btn.disabled = Boolean(isHome);
}
