// A bottom card that first only peeks (handle, flag, name and one line), and
// can be dragged or tapped up to show everything. Used for countries and cities.
// The sheet needs a .sheet-handle, a .country-head and a #<name>-expand button.

import { $ } from './dom.js';
import { configureSheet, closeSheet, closeOtherSheets } from './sheets.js';

export function createPeekSheet(name, { onClose } = {}) {
  const sheet = $(name + '-sheet');
  const backdrop = $(name + '-backdrop');
  const expand = $(name + '-expand');
  let state = 'closed'; // 'closed' | 'peek' | 'open'

  configureSheet(name, {
    peek: true,
    // Back folds the full card down to the peek, then puts it away.
    back: () => setState(state === 'open' ? 'peek' : 'closed'),
    // While it only peeks, the map stays in use.
    modal: () => state === 'open',
    onClose() {
      state = 'closed';
      sheet.classList.remove('peek', 'dragging');
      sheet.style.transform = '';
      onClose?.();
    },
  });

  /** Height of the card's top part: handle, flag, name and the line under it. */
  function peekHeight() {
    const head = sheet.querySelector('.country-head');
    const wasHidden = sheet.hidden;
    if (wasHidden) { sheet.style.visibility = 'hidden'; sheet.hidden = false; }
    const safe = parseFloat(getComputedStyle(sheet).paddingBottom) - 16 || 0;
    const h = head.offsetTop + head.offsetHeight + 14 + Math.max(0, safe);
    if (wasHidden) { sheet.hidden = true; sheet.style.visibility = ''; }
    return h;
  }
  const peekOffset = () => Math.max(0, sheet.offsetHeight - peekHeight());
  const keepPeekSize = () => { if (state === 'peek') sheet.style.transform = `translateY(${peekOffset()}px)`; };

  function setState(next) {
    if (next === 'closed') { closeSheet(name); return; }
    if (sheet.hidden) {
      closeOtherSheets(name);
      sheet.hidden = false;
      sheet.style.transform = 'translateY(100%)';
      void sheet.offsetHeight; // start the slide from below the screen
    }
    state = next;
    sheet.classList.toggle('peek', next === 'peek');
    sheet.setAttribute('aria-modal', String(next === 'open'));
    backdrop.hidden = next !== 'open';
    expand.setAttribute('aria-expanded', String(next === 'open'));
    if (next === 'peek') sheet.scrollTop = 0;
    // Buttons hidden below the screen while peeking shouldn't be reachable by keyboard or screen reader.
    for (const el of sheet.children) if (!el.matches('.sheet-handle, .country-head')) el.inert = next === 'peek';
    sheet.style.transform = next === 'open' ? 'translateY(0)' : `translateY(${peekOffset()}px)`;
  }

  backdrop.addEventListener('click', () => setState('peek'));
  expand.addEventListener('click', e => {
    e.stopPropagation();
    setState(state === 'open' ? 'peek' : 'open');
  });

  // Dragging by the handle or the header.
  let drag = null;
  sheet.addEventListener('pointerdown', e => {
    if (state === 'closed' || e.button > 0) return;
    if (!e.target.closest('.sheet-handle, .country-head') || e.target.closest('button')) return;
    if (state === 'open' && sheet.scrollTop > 0) return;
    const start = state === 'open' ? 0 : peekOffset();
    drag = { id: e.pointerId, y0: e.clientY, start, offset: start, t: performance.now(), lastY: e.clientY, v: 0, moved: false };
    sheet.setPointerCapture(e.pointerId);
  });
  sheet.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = e.clientY - drag.y0;
    if (!drag.moved && Math.abs(dy) < 6) return;
    if (!drag.moved) { drag.moved = true; sheet.classList.add('dragging'); }
    const now = performance.now();
    drag.v = (e.clientY - drag.lastY) / Math.max(1, now - drag.t); // px per ms, + is down
    drag.t = now; drag.lastY = e.clientY;
    drag.offset = Math.min(sheet.offsetHeight, Math.max(0, drag.start + dy));
    sheet.style.transform = `translateY(${drag.offset}px)`;
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    sheet.classList.remove('dragging');
    if (!d.moved) { if (state === 'peek') setState('open'); return; } // a tap opens it
    // Settle on the nearest stop, nudged by how fast it was flicked (a drag that
    // paused before letting go isn't a flick).
    const v = performance.now() - d.t > 80 ? 0 : d.v;
    const projected = d.offset + v * 180;
    const stops = [['open', 0], ['peek', peekOffset()], ['closed', sheet.offsetHeight]];
    const [nearest] = stops.reduce((best, s) => (Math.abs(s[1] - projected) < Math.abs(best[1] - projected) ? s : best));
    setState(nearest);
  }
  sheet.addEventListener('pointerup', endDrag);
  sheet.addEventListener('pointercancel', endDrag);
  window.addEventListener('resize', keepPeekSize);

  return { state: () => state, setState, peekHeight, keepPeekSize };
}
