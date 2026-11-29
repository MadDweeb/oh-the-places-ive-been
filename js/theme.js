// Light / Dark / Match phone.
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
  const pref = getPreference();
  if (pref === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = pref;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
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
