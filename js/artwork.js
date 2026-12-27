/**
 * Album artwork: embedded pictures, generated placeholders, lazy loading and colour extraction.
 */
import { storage } from './storage.js';
import { esc, hash53, seededRandom } from './utils.js';

const THUMB_SIZE = 360;
const FULL_SIZE = 1100;
const MAX_CACHED_URLS = 400;

/* --------------------------------------------------- Generated placeholder art */

const PALETTES = [
  ['#1d1b3a', '#5b4bd6', '#c9bcff', '#f4a48a'],
  ['#0f2a33', '#1f7a84', '#a8dfd2', '#f2c879'],
  ['#2b1420', '#a63d57', '#f3b7a4', '#f7e3c5'],
  ['#14233f', '#3566b8', '#a9cdf5', '#f0e2c2'],
  ['#1f2417', '#667a3a', '#d3d9a0', '#e98f5a'],
  ['#2a1a12', '#b8642f', '#f1c27d', '#8fb7b3'],
  ['#1b1626', '#74508f', '#e2a9c4', '#ffe0ac'],
  ['#10261f', '#2f8a66', '#b9e6c0', '#e6b1d0'],
];

const MOTIFS = [
  // Rings radiating from a corner, like a dropped needle.
  (r, c) => {
    const [x, y] = [r() > 0.5 ? 60 : 340, r() > 0.5 ? 70 : 330];
    return Array.from({ length: 9 }, (_, i) =>
      `<circle cx="${x}" cy="${y}" r="${330 - i * 36}" fill="${c[i % 2 ? 0 : 1]}" fill-opacity="${0.35 + i * 0.07}"/>`,
    ).join('') + `<circle cx="${x}" cy="${y}" r="30" fill="${c[3]}"/>`;
  },
  // A wide equaliser.
  (r, c) => Array.from({ length: 11 }, (_, i) => {
    const h = 70 + r() * 240;
    return `<rect x="${28 + i * 32}" y="${200 - h / 2}" width="18" height="${h}" rx="9" fill="${c[i % 4 === 2 ? 3 : 2]}" fill-opacity="${0.55 + r() * 0.45}"/>`;
  }).join(''),
  // Two overlapping discs.
  (r, c) => {
    const s = 95 + r() * 30;
    return `<circle cx="${200 - s / 1.8}" cy="200" r="${s}" fill="${c[1]}"/><circle cx="${200 + s / 1.8}" cy="200" r="${s}" fill="${c[3]}" style="mix-blend-mode:screen"/><path d="M0 ${290 + r() * 40}H400V400H0Z" fill="${c[0]}" fill-opacity=".55"/>`;
  },
  // Stacked waves.
  (r, c) => Array.from({ length: 6 }, (_, i) => {
    const y = 110 + i * 48;
    const a = 20 + r() * 46;
    return `<path d="M0 ${y}C100 ${y - a} 130 ${y + a} 220 ${y}S340 ${y - a} 400 ${y + a / 3}V400H0Z" fill="${c[(i + 1) % 4]}" fill-opacity="${0.35 + i * 0.1}"/>`;
  }).join(''),
  // Half discs on a shelf.
  (r, c) => Array.from({ length: 4 }, (_, row) => Array.from({ length: 4 }, (__, col) => {
    const flip = r() > 0.5 ? 180 : 0;
    const [x, y] = [50 + col * 100, 50 + row * 100];
    return `<path transform="rotate(${flip + (r() > 0.6 ? 90 : 0)} ${x} ${y})" d="M${x - 50} ${y}a50 50 0 0 1 100 0z" fill="${c[1 + Math.floor(r() * 3)]}" fill-opacity="${0.6 + r() * 0.4}"/>`;
  }).join('')).join(''),
];

const placeholderCache = new Map();

function buildPlaceholder(seedText) {
  const random = seededRandom(hash53(seedText || 'sonora') % 4294967296);
  const palette = PALETTES[Math.floor(random() * PALETTES.length)];
  const motif = MOTIFS[Math.floor(random() * MOTIFS.length)];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><defs><linearGradient id="g" x1="0" y1="0" x2=".7" y2="1"><stop stop-color="${palette[1]}"/><stop offset="1" stop-color="${palette[0]}"/></linearGradient></defs><rect width="400" height="400" fill="url(#g)"/>${motif(random, palette)}</svg>`;
  const hex = palette[1];
  return {
    url: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    color: [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
  };
}

/** The same album or song always gets the same generated cover. */
export function placeholder(seed) {
  if (!placeholderCache.has(seed)) placeholderCache.set(seed, buildPlaceholder(seed));
  return placeholderCache.get(seed);
}

/* ------------------------------------------------------------- Demo artwork */

const DEMO_COLORS = {
  'demo:night-ferry': [70, 112, 168],
  'demo:salt-flats': [214, 112, 74],
  'demo:totality': [128, 98, 222],
  'demo:rain-on-glass': [58, 138, 132],
};
const demoUrl = (artId, size) => `assets/images/covers/${artId.slice(5)}${size === 'thumb' ? '-sm' : ''}.webp`;

/* ------------------------------------------------- Object URL cache (LRU) */

const urls = new Map(); // "size:artId" -> object URL

function remember(key, url) {
  urls.set(key, url);
  if (urls.size > MAX_CACHED_URLS) {
    const [oldest, oldUrl] = urls.entries().next().value;
    urls.delete(oldest);
    URL.revokeObjectURL(oldUrl); // images that already loaded keep their pixels
  }
}

export async function artUrl(artId, size = 'thumb') {
  if (artId.startsWith('demo:')) return demoUrl(artId, size);
  const key = `${size}:${artId}`;
  if (urls.has(key)) return urls.get(key);
  const record = await storage.get('artwork', artId);
  if (!record) return null;
  if (!urls.has(key)) remember(key, URL.createObjectURL(record[size] ?? record.thumb));
  return urls.get(key);
}

export function releaseArt(artId) {
  for (const size of ['thumb', 'full']) {
    const key = `${size}:${artId}`;
    if (urls.has(key)) URL.revokeObjectURL(urls.get(key));
    urls.delete(key);
  }
}

/* --------------------------------------------------------- Lazy <img> loading */

const observer = 'IntersectionObserver' in globalThis
  ? new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      loadInto(target);
    }
  }, { rootMargin: '300px' })
  : null;

async function loadInto(img) {
  const { art, artSize, artSeed } = img.dataset;
  const fallback = () => { img.src = placeholder(artSeed).url; };
  try {
    const url = await artUrl(art, artSize);
    if (img.dataset.art !== art) return; // the element was reused meanwhile
    if (!url) { fallback(); return; }
    img.onerror = () => { img.onerror = null; fallback(); };
    img.src = url;
  } catch {
    fallback();
  }
}

/** Start lazy loading for every pending artwork image under `root`. */
export function hydrateArt(root = document) {
  for (const img of root.querySelectorAll('img[data-art]:not([src])')) {
    if (observer) observer.observe(img);
    else loadInto(img);
  }
}

/** Markup for a cover. `subject` is anything with { artId, artSeed }. */
export function artImg(subject, { size = 'thumb', className = '', alt = '' } = {}) {
  const seed = subject?.artSeed || 'sonora';
  const common = `class="art ${className}" alt="${esc(alt)}" decoding="async" draggable="false"`;
  if (!subject?.artId) return `<img ${common} src="${placeholder(seed).url}">`;
  const known = subject.artId.startsWith('demo:') ? demoUrl(subject.artId, size) : urls.get(`${size}:${subject.artId}`);
  // While the large version loads, show the thumbnail that is already in memory.
  const thumb = !known && size === 'full' ? urls.get(`thumb:${subject.artId}`) : null;
  return `<img ${common}${thumb ? ` style="background:center/cover url(${thumb})"` : ''} data-art="${esc(subject.artId)}" data-art-size="${size}" data-art-seed="${esc(seed)}"${known ? ` src="${known}" loading="lazy"` : ''}>`;
}

/** Point an existing <img> at a different cover, for the persistent player elements. */
export function setArt(img, subject, size = 'thumb') {
  if (!subject?.artId) {
    delete img.dataset.art;
    img.src = placeholder(subject?.artSeed || 'sonora').url;
    return;
  }
  Object.assign(img.dataset, { art: subject.artId, artSize: size, artSeed: subject.artSeed });
  loadInto(img);
}

/* ------------------------------------------- Processing embedded pictures */

async function resize(bitmap, limit) {
  const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Artwork could not be encoded'))), 'image/jpeg', 0.86);
  });
}

/** Weighted average of the most saturated hue family: a stable, usable ambient tint. */
function dominantColor(bitmap) {
  const size = 28;
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0, size, size);
  const { data } = context.getImageData(0, 0, size, size);
  const buckets = Array.from({ length: 12 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const max = Math.max(r, g, b);
    const delta = max - Math.min(r, g, b);
    if (max < 36) continue;
    let hue = 0;
    if (delta) {
      if (max === r) hue = ((g - b) / delta + 6) % 6;
      else if (max === g) hue = (b - r) / delta + 2;
      else hue = (r - g) / delta + 4;
    }
    const weight = 0.05 + (delta / max) * (max / 255);
    const bucket = buckets[Math.floor(hue * 2) % 12];
    bucket[0] += r * weight; bucket[1] += g * weight; bucket[2] += b * weight; bucket[3] += weight;
  }
  const best = buckets.reduce((a, b) => (b[3] > a[3] ? b : a));
  if (!best[3]) return [96, 90, 120];
  const rgb = best.slice(0, 3).map((value) => value / best[3]);
  const lift = Math.max(1, 130 / Math.max(...rgb));
  return rgb.map((value) => Math.round(Math.min(230, value * lift)));
}

/**
 * Turn an embedded picture into stored artwork. The ID is a content hash, so an album's
 * worth of identical covers is stored once.
 */
export async function processPicture(picture) {
  const id = `art-${hash53(picture.bytes).toString(36)}-${picture.bytes.length.toString(36)}`;
  if (await storage.get('artwork', id)) return { id, record: null };
  const bitmap = await createImageBitmap(new Blob([picture.bytes], { type: picture.mime }));
  try {
    const [thumb, full] = await Promise.all([resize(bitmap, THUMB_SIZE), resize(bitmap, FULL_SIZE)]);
    return { id, record: { thumb, full, color: dominantColor(bitmap) } };
  } finally {
    bitmap.close();
  }
}

export async function artColor(subject) {
  if (!subject?.artId) return placeholder(subject?.artSeed || 'sonora').color;
  if (DEMO_COLORS[subject.artId]) return DEMO_COLORS[subject.artId];
  return (await storage.get('artwork', subject.artId))?.color ?? [96, 90, 120];
}
