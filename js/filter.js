// The travel-partner filter: when it's on, the map and the counter only show
// places you've been with that person.

import { store } from './store.js';

let name = null;        // the person, or null for everyone
let places = null;      // { countries: Set, cities: Set } visited with them
const listeners = new Set();

export const filter = {
  get person() { return name; },
  /** Places visited with the person, or null when not filtering. */
  get places() { return places; },
};

/** Recalculate which places count (after the data changes). */
export function refreshFilter() {
  places = name ? store.placesWith(name) : null;
}

export function setPersonFilter(person) {
  name = person || null;
  refreshFilter();
  listeners.forEach(fn => fn());
}

export function onFilterChange(fn) { listeners.add(fn); }
