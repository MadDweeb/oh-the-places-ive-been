// The little message at the bottom of the screen, with an optional Undo.

import { $ } from './dom.js';
import { store } from './store.js';

let timer = null;
let undoSnapshot = null;

/** Show a message. Pass a store snapshot to offer Undo back to it. */
export function toast(text, snapshot = null) {
  $('toast-text').textContent = text;
  undoSnapshot = snapshot;
  $('toast-undo').hidden = !snapshot;
  $('toast').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { $('toast').hidden = true; }, 4000);
}

$('toast-undo').addEventListener('click', () => {
  if (undoSnapshot) store.restore(undoSnapshot);
  $('toast').hidden = true;
});
