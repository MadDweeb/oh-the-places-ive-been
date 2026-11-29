// Color helpers for the two-colour map gradient.

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, c => c + c) : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toLinear = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const fromLinear = c => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
};

function rgbToOklab([r, g, b]) {
  r = toLinear(r); g = toLinear(g); b = toLinear(b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

function oklabToHex([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ].map(fromLinear);
  return '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');
}

/** Color at position t (0..1) between two hex colors, optionally darkened.
 *  Blends in OKLCH along the shorter hue path, so the middle keeps its colour
 *  (blue -> violet -> pink -> coral) instead of fading to grey. */
const memo = new Map();
export function gradientAt(hexA, hexB, t, darken = 0) {
  const k = `${hexA}|${hexB}|${t}|${darken}`;
  let hex = memo.get(k);
  if (!hex) { hex = blend(hexA, hexB, t, darken); memo.set(k, hex); }
  return hex;
}

function blend(hexA, hexB, t, darken) {
  const toLch = ([L, a, b]) => [L, Math.hypot(a, b), Math.atan2(b, a)];
  const [La, Ca, Ha] = toLch(rgbToOklab(hexToRgb(hexA)));
  const [Lb, Cb, Hb] = toLch(rgbToOklab(hexToRgb(hexB)));
  let dH = Hb - Ha;
  if (dH > Math.PI) dH -= 2 * Math.PI;
  if (dH < -Math.PI) dH += 2 * Math.PI;
  const L = Math.max(0, La + (Lb - La) * t - darken);
  const C = Ca + (Cb - Ca) * t;
  const H = Ha + dH * t;
  return oklabToHex([L, C * Math.cos(H), C * Math.sin(H)]);
}

// Reading a CSS variable makes the browser work out styles, and the map asks
// for the same few hundreds of times per redraw, so they're kept until the
// theme changes (theme.js calls clearCssVars).
const vars = new Map();
export function cssVar(name) {
  if (!vars.has(name)) vars.set(name, getComputedStyle(document.documentElement).getPropertyValue(name).trim());
  return vars.get(name);
}
export const clearCssVars = () => vars.clear();
