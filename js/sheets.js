// Bottom sheets. Only one is open at a time: opening one closes the others.
// Each sheet is a #<name>-sheet with a #<name>-backdrop and a #<name>-close button.

import { $ } from './dom.js';
import { registerLayer } from './layers.js';

const SHEETS = ['country', 'city', 'settings', 'import', 'visit', 'restore', 'people', 'list'];
const hooks = {}; // name -> { onClose, dismiss }

/**
 * Optional per-sheet behaviour.
 * onClose: runs whenever the sheet closes.
 * dismiss: what the Close button, the backdrop and the back button do (default: close the sheet).
 * back: what the back button does, if different from dismiss.
 * modal: false while the sheet leaves the map usable (default true).
 * peek: true for a card that peeks (its backdrop folds it down instead of closing it).
 */
export function configureSheet(name, opts) { hooks[name] = { ...hooks[name], ...opts }; }

export const isSheetOpen = name => !$(name + '-sheet').hidden;

export function openSheet(name) {
  closeOtherSheets(name);
  $(name + '-backdrop').hidden = false;
  $(name + '-sheet').hidden = false;
}

export function closeSheet(name) {
  $(name + '-backdrop').hidden = true;
  $(name + '-sheet').hidden = true;
  hooks[name]?.onClose?.();
}

export const closeOtherSheets = name => SHEETS.forEach(n => { if (n !== name) closeSheet(n); });

const dismiss = name => (hooks[name]?.dismiss ? hooks[name].dismiss() : closeSheet(name));

SHEETS.forEach(n => {
  $(n + '-backdrop').addEventListener('click', () => { if (!hooks[n]?.peek) dismiss(n); });
  $(n + '-close').addEventListener('click', () => dismiss(n));
  registerLayer({
    el: $(n + '-sheet'),
    isOpen: () => isSheetOpen(n),
    back: () => (hooks[n]?.back ? hooks[n].back() : dismiss(n)),
    modal: () => hooks[n]?.modal?.() ?? true,
    z: n === 'country' || n === 'city' ? 5 : 10,
  });
});
