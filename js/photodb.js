/* photodb.js – fotky jsou v IndexedDB (localStorage má jen ~5 MB) + komprese v prohlížeči.
   Každá fotka se ukládá dvakrát: img (max 1100 px) a thumb (360 px do mřížky). */

const DB_NAME = 'cipisek-photos';
const STORE = 'photos';
let dbp;

const open = () => (dbp ??= new Promise((res, rej) => {
  const r = indexedDB.open(DB_NAME, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
}));

async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => res(req?.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export function savePhoto(id, img, thumb, video = null) {
  revoke(id); // zahodí starý blob: URL, kdyby se fotka nahrazovala
  return tx('readwrite', (s) => s.put(video ? { id, img, thumb, video } : { id, img, thumb }));
}
export const loadPhoto = (id) => tx('readonly', (s) => s.get(id));
export const allPhotos = () => tx('readonly', (s) => s.getAll());
export const hasPhoto = async (id) => !!(await loadPhoto(id));
export function removePhoto(id) {
  revoke(id);
  return tx('readwrite', (s) => s.delete(id));
}
export const clearPhotos = () => { for (const k of [...urls.keys()]) revoke(k.split(':')[0]); return tx('readwrite', (s) => s.clear()); };

// ---------- object URL cache ----------
const urls = new Map();
/** Vrátí blob: URL fotky ('thumb' nebo 'img'); null, pokud fotka v zařízení není. */
export async function photoUrl(id, kind = 'thumb') {
  const k = id + ':' + kind;
  if (urls.has(k)) return urls.get(k);
  const p = await loadPhoto(id);
  if (!p) return null;
  if (kind === 'video' && !p.video) return null;
  const u = URL.createObjectURL(kind === 'video' ? p.video : kind === 'thumb' ? p.thumb || p.img : p.img);
  urls.set(k, u);
  return u;
}
function revoke(id) {
  for (const k of [...urls.keys()]) {
    if (k.startsWith(id + ':')) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); }
  }
}

// ---------- komprese ----------
async function decode(file) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fallback níž */ }
  }
  return new Promise((res, rej) => {
    const img = new Image();
    const u = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(u); res(img); };
    img.onerror = () => rej(new Error('Fotku se nepodařilo načíst'));
    img.src = u;
  });
}
function scaleTo(src, max, q, badge = false) {
  const w = src.naturalWidth || src.videoWidth || src.width, h = src.naturalHeight || src.videoHeight || src.height;
  const k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  if (src.__blank) { g.fillStyle = '#2a2f36'; g.fillRect(0, 0, c.width, c.height); } else g.drawImage(src, 0, 0, c.width, c.height);
  if (badge) {   // kolečko s ▶, aby bylo na první pohled vidět, že jde o video
    const r = Math.max(14, Math.min(c.width, c.height) * 0.13), x = c.width / 2, y = c.height / 2;
    g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x - r * 0.3, y - r * 0.45); g.lineTo(x - r * 0.3, y + r * 0.45); g.lineTo(x + r * 0.5, y); g.closePath(); g.fill();
  }
  return new Promise((r) => c.toBlob(r, 'image/jpeg', q));
}

/** Zmenší fotku z foťáku/galerie na rozumnou velikost (typicky 100–250 kB). */
export const MAX_VIDEO_MB = 150;
export const isVideo = (f) => !!f && (f.type?.startsWith('video/') || /\.(mp4|mov|m4v|webm|3gp)$/i.test(f.name || ''));

/** Video se uloží beze změny (v telefonu zůstane jen lokálně); náhled je snímek s ▶. */
async function compressVideo(file) {
  if (file.size > MAX_VIDEO_MB * 1024 * 1024) throw new Error(`Video je moc velké (max ${MAX_VIDEO_MB} MB). Zkus kratší.`);
  const u = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  let frame = { __blank: true, width: 640, height: 360 };
  try {
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('timeout')), 8000);
      v.onloadeddata = () => { clearTimeout(t); res(); };
      v.onerror = () => { clearTimeout(t); rej(new Error('nejde přehrát')); };
      v.src = u;
    });
    await new Promise((res) => {
      const t = setTimeout(res, 3000);
      v.onseeked = () => { clearTimeout(t); res(); };
      try { v.currentTime = Math.min(1, (v.duration || 2) / 4); } catch { clearTimeout(t); res(); }
    });
    if (v.videoWidth) frame = v;
  } catch (e) { console.warn('Náhled videa se nepodařilo vytvořit', e); }
  const img = await scaleTo(frame, 1100, 0.78, true);
  const thumb = await scaleTo(frame, 360, 0.72, true);
  URL.revokeObjectURL(u);
  return { img, thumb, video: file };
}

export async function compress(file, { max = 1100, quality = 0.78 } = {}) {
  if (isVideo(file)) return compressVideo(file);
  const src = await decode(file);
  let q = quality;
  let img = await scaleTo(src, max, q);
  // strop ~450 kB: po převodu na base64 (sdílení přes Firestore) se vejde do limitu 1 MiB na dokument
  while (img.size > 450 * 1024 && q > 0.45) { q -= 0.08; img = await scaleTo(src, max, q); }
  if (img.size > 450 * 1024) img = await scaleTo(src, 900, 0.6);
  const thumb = await scaleTo(src, 360, 0.72);
  src.close?.();
  return { img, thumb };
}
export async function thumbFromBlob(blob) {
  const src = await decode(blob);
  const t = await scaleTo(src, 360, 0.72);
  src.close?.();
  return t;
}

export const blobToDataURL = (b) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});
export const dataURLToBlob = async (u) => (await fetch(u)).blob();
