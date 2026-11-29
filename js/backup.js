// Backup and restore: one .json file holding your places, visits and photos.

import { store } from './store.js';
import { getPhoto, putPhoto, cleanUpPhotos } from './photos.js';

const APP = 'oh-the-places-ive-been';
const LAST_KEY = 'otpib.lastBackup';

const blobToBase64 = blob => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1]);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

const base64ToBlob = (b64, type) => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
};

export function lastBackup() {
  try { return localStorage.getItem(LAST_KEY); } catch (e) { return null; }
}

/** Build the backup file. */
export async function createBackup() {
  const ids = [...new Set(store.usedPhotoIds())];
  const photos = [];
  for (const id of ids) {
    const rec = await getPhoto(id);
    if (rec) photos.push({ id, type: rec.blob.type || 'image/jpeg', data: await blobToBase64(rec.blob) });
  }
  const payload = { app: APP, format: 1, exportedAt: new Date().toISOString(), data: store.data, photos };
  const date = new Date().toISOString().slice(0, 10);
  return new File([JSON.stringify(payload)], `places-backup-${date}.json`, { type: 'application/json' });
}

/**
 * Save the backup: the share sheet where the phone supports it (so it can go
 * straight to Google Drive or Files), otherwise a normal download.
 * Returns 'shared', 'downloaded' or 'cancelled'.
 */
export async function saveBackup() {
  const file = await createBackup();
  let how = 'downloaded';
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Places backup' });
      how = 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled';
      download(file);
    }
  } else {
    download(file);
  }
  try { localStorage.setItem(LAST_KEY, new Date().toISOString()); } catch (e) {}
  return how;
}

function download(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Read a backup file and describe it, without changing anything yet. */
export async function readBackup(file) {
  let payload;
  try { payload = JSON.parse(await file.text()); } catch (e) { throw new Error("That file isn't a backup from this app."); }
  if (!payload || payload.app !== APP || !payload.data || typeof payload.data.countries !== 'object') {
    throw new Error("That file isn't a backup from this app.");
  }
  const d = payload.data;
  return {
    payload,
    exportedAt: payload.exportedAt,
    countries: Object.keys(d.countries || {}).length,
    cities: Object.keys(d.cities || {}).length,
    visits: Object.values(d.visits || {}).flat().length,
    photos: (payload.photos || []).length,
  };
}

/**
 * Replace everything on this phone with the backup's contents. The photos go in
 * first and the old ones are only removed at the end, so if anything fails
 * part-way nothing on the phone is lost.
 */
export async function restoreBackup(payload) {
  for (const p of payload.photos || []) {
    await putPhoto(p.id, base64ToBlob(p.data, p.type || 'image/jpeg'));
  }
  store.replaceAll(payload.data);
  await cleanUpPhotos(store.usedPhotoIds()).catch(() => {});
}
