// Things that open on top of the map (sheets, the search, the photo viewer)
// register here, which gives them three things:
//
// - The phone's back button (and Escape) closes the one on top instead of
//   leaving the app. While anything is open there's one extra history entry;
//   back pops it, and closing the last layer from a button pops it too.
// - Focus moves into a layer when it opens and back to the button that opened
//   it when it closes, so screen readers and keyboards follow along.
// - While a full-screen layer is open, everything under it is inert, so a
//   screen reader can't wander onto the map or a hidden sheet.

const layers = []; // highest first
const BASE = ['.topbar', '.stats', '.map-wrap'];

/**
 * el: the layer's element. isOpen(): whether it's showing. back(): what back
 * does. modal(): false while it only covers part of the screen (default true).
 * z: stacking order; higher layers get back first.
 */
export function registerLayer({ el, isOpen, back, modal = () => true, z = 0 }) {
  if (!el.hasAttribute('tabindex')) el.tabIndex = -1; // so it can take focus
  layers.push({ el, isOpen, back, modal, z });
  layers.sort((a, b) => b.z - a.z);
  new MutationObserver(scheduleSync).observe(el, { attributes: true, attributeFilter: ['hidden', 'class'] });
}

const topLayer = () => layers.find(l => l.isOpen());

/** Close (or step back from) whatever is on top. */
export function goBack() {
  const top = topLayer();
  if (top) top.back();
}

/* ----- History ----- */

let ignorePop = false;
window.addEventListener('popstate', () => {
  if (ignorePop) { ignorePop = false; return; }
  goBack();
  scheduleSync();
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && topLayer()) { e.preventDefault(); goBack(); }
});

/* ----- Keeping history, focus and inert in step ----- */

let pending = false;
function scheduleSync() {
  if (pending) return;
  pending = true;
  // After a tick, so a layer that closes and straight away reopens another
  // (like Cancel in the visit editor) counts as one change.
  setTimeout(() => { pending = false; sync(); }, 0);
}

const openers = new Map(); // layer -> element that had focus when it opened
const visible = el => el && el.isConnected && el.getClientRects().length > 0 && !el.closest('[inert]');

function sync() {
  const open = layers.filter(l => l.isOpen());
  const top = open[0];

  // History: one entry while anything is open.
  const ours = Boolean(history.state && history.state.otpib);
  if (top && !ours) history.pushState({ otpib: true }, '');
  else if (!top && ours) { ignorePop = true; history.back(); }

  // Inert: everything under a modal layer.
  const modal = top && top.modal();
  BASE.forEach(sel => { const el = document.querySelector(sel); if (el) el.inert = Boolean(modal); });
  layers.forEach(l => { l.el.inert = Boolean(modal) && l !== top && l.isOpen(); });

  // Focus: back to the opener of anything that closed...
  for (const [layer, opener] of [...openers]) {
    if (layer.isOpen()) continue;
    openers.delete(layer);
    const lost = !document.activeElement || document.activeElement === document.body || !visible(document.activeElement);
    if (lost && visible(opener)) opener.focus({ preventScroll: true });
  }
  // ...and into anything that opened.
  for (const layer of open) {
    if (openers.has(layer)) continue;
    openers.set(layer, document.activeElement);
    if (layer === top && !layer.el.contains(document.activeElement)) layer.el.focus({ preventScroll: true });
  }
}

// After a reload with a layer's history entry still there, step back off it.
scheduleSync();
