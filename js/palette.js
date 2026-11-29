// Colours for places and people, all taken from the two-colour theme gradient.

import { gradientAt, cssVar } from './color.js';
import { countryInfo } from './places.js';

const along = (t, darken = 0) => gradientAt(cssVar('--grad-a'), cssVar('--grad-b'), t, darken);

// Position along the gradient comes from the country's longitude, so the map
// sweeps from ocean blue in the Americas to sunset coral across Asia and Oceania.
function gradientT(code, fallbackLon = 0) {
  const lon = countryInfo(code)?.lon ?? fallbackLon;
  return Math.min(1, Math.max(0, (lon + 125) / 275));
}

export const countryColor = code => along(gradientT(code));

/** Cities: a darker shade of their country's colour. */
export const cityColor = (code, lon) => along(gradientT(code, lon), 0.17);

/** Each travel partner gets a steady colour from the same gradient. */
export function personColor(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return along((h % 1000) / 1000, 0.08);
}
