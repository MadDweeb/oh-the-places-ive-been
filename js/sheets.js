// Bottom sheets. Only one is open at a time: opening one closes the others.
// Each sheet is a #<name>-sheet with a #<name>-backdrop and a #<name>-close button.

import { $ } from './dom.js';

const SHEETS = ['country', 'city', 'settings', 'import', 'visit', 'restore', 'people'];
const hooks = {}; // name -> { onClose, dismiss }

/**
 * Optional per-sheet behaviour.
 * onClose: runs whenever the sheet closes.
 * dismiss: what the Close button and the backdrop do (default: close the sheet).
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
export const closeAllSheets = () => SHEETS.forEach(closeSheet);

const dismiss = name => (hooks[name]?.dismiss ? hooks[name].dismiss() : closeSheet(name));

SHEETS.forEach(n => {
  $(n + '-backdrop').addEventListener('click', () => { if (n !== 'country') dismiss(n); });
  $(n + '-close').addEventListener('click', () => dismiss(n));
});
