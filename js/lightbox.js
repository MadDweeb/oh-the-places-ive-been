// Full-screen photo viewer: swipe or use the arrows to move between photos.

import { $ } from './dom.js';
import { photoUrl } from './photos.js';

let lb = { ids: [], i: 0 };

function show() {
  const img = $('lightbox-img');
  img.removeAttribute('src');
  photoUrl(lb.ids[lb.i], 'full').then(url => { if (url) img.src = url; });
  $('lightbox-count').textContent = lb.ids.length > 1 ? `${lb.i + 1} / ${lb.ids.length}` : '';
  $('lightbox-prev').hidden = $('lightbox-next').hidden = lb.ids.length < 2;
}

export function openLightbox(ids, i) {
  lb = { ids, i };
  $('lightbox').hidden = false;
  show();
}

export const isLightboxOpen = () => !$('lightbox').hidden;
export function closeLightbox() { $('lightbox').hidden = true; }

const step = d => { lb.i = (lb.i + d + lb.ids.length) % lb.ids.length; show(); };
$('lightbox-close').addEventListener('click', closeLightbox);
$('lightbox-prev').addEventListener('click', () => step(-1));
$('lightbox-next').addEventListener('click', () => step(1));

let touchX = null;
$('lightbox').addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
$('lightbox').addEventListener('touchend', e => {
  if (touchX === null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  touchX = null;
  if (Math.abs(dx) > 50 && lb.ids.length > 1) step(dx < 0 ? 1 : -1);
});
