// Light / Dark / Match phone.
import { clearCssVars, cssVar } from './color.js';

const KEY = 'otpib.theme';
const media = window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set();

export function getPreference() {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch (e) {}
  return 'system';
}

export function isDark() {
  const pref = getPreference();
  return pref === 'dark' || (pref === 'system' && media.matches);
}

function apply() {
  // Always light or dark (never unset), so the CSS only needs one set of dark colours.
  document.documentElement.dataset.theme = isDark() ? 'dark' : 'light';
  clearCssVars();
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = cssVar('--bg');
  listeners.forEach(fn => fn());
}

export function setPreference(pref) {
  try {
    if (pref === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch (e) {}
  apply();
}

export function onThemeChange(fn) { listeners.add(fn); }

media.addEventListener('change', () => { if (getPreference() === 'system') apply(); });
apply();
