/**
 * Bringing files in: audio files, folders, drag-and-drop, playlists and library backups.
 *
 * Each audio file goes through: type check -> fingerprint -> decode probe -> tags -> storage.
 * Work runs through a small pool, and files are handled as Blobs backed by disk, so importing
 * a large folder never loads the whole folder into memory.
 */
import { processPicture } from './artwork.js';
import { DEMO_TRACKS } from './demo.js';
import { parseM3u, parseSonoraJson } from './interchange.js';
import { library } from './library.js';
import { readMetadata } from './metadata.js';
import { playlists } from './playlist.js';
import { QuotaError, storage } from './storage.js';
import { hash53, uid } from './utils.js';

const PARALLEL_FILES = 3;
const PROBE_TIMEOUT = 20000;
const SAMPLE_BYTES = 128 * 1024;

export const FORMATS = [
  { label: 'MP3', extensions: ['mp3'], mime: 'audio/mpeg', test: 'audio/mpeg' },
  { label: 'WAV', extensions: ['wav', 'wave'], mime: 'audio/wav', test: 'audio/wav; codecs="1"' },
  { label: 'M4A / AAC', extensions: ['m4a', 'aac', 'mp4'], mime: 'audio/mp4', test: 'audio/mp4; codecs="mp4a.40.2"' },
  { label: 'FLAC', extensions: ['flac'], mime: 'audio/flac', test: 'audio/flac' },
  { label: 'Ogg Vorbis', extensions: ['ogg', 'oga'], mime: 'audio/ogg', test: 'audio/ogg; codecs="vorbis"' },
  { label: 'Opus', extensions: ['opus'], mime: 'audio/ogg', test: 'audio/ogg; codecs="opus"' },
  { label: 'WebM audio', extensions: ['webm', 'weba'], mime: 'audio/webm', test: 'audio/webm; codecs="opus"' },
];

const extensionOf = (name) => (name.includes('.') ? name.split('.').pop().toLowerCase() : '');
const formatOf = (file) => FORMATS.find((format) => format.extensions.includes(extensionOf(file.name)));

export const ACCEPT_AUDIO = `audio/*,${FORMATS.flatMap((f) => f.extensions.map((e) => `.${e}`)).join(',')}`;

/** What this particular browser says it can decode. */
export function formatSupport() {
  const probe = document.createElement('audio');
  return FORMATS.map((format) => ({ label: format.label, supported: probe.canPlayType(format.test) !== '' }));
}

export const isPlaylistFile = (file) => ['json', 'm3u', 'm3u8'].includes(extensionOf(file.name));
// M3U files report an audio/* type, so the extension decides first.
export const isAudioFile = (file) => !isPlaylistFile(file) && (Boolean(formatOf(file)) || file.type.startsWith('audio/'));

/* ----------------------------------------------------------- Dropped folders */

const readEntries = (reader) => new Promise((resolve, reject) => { reader.readEntries(resolve, reject); });
const entryFile = (entry) => new Promise((resolve, reject) => { entry.file(resolve, reject); });

async function walk(entry, files) {
  try {
    if (entry.isFile) files.push(await entryFile(entry));
    else {
      const reader = entry.createReader();
      let batch = await readEntries(reader); // returns at most 100 entries per call
      while (batch.length) {
        for (const child of batch) await walk(child, files);
        batch = await readEntries(reader);
      }
    }
  } catch (error) {
    console.warn(`"${entry.name}" could not be read.`, error);
  }
}

/** Files from a drop event, including the contents of dropped folders. */
export async function filesFromDrop(dataTransfer) {
  // Entries must be collected synchronously: the item list is emptied after the event.
  const entries = [...dataTransfer.items].map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return [...dataTransfer.files];
  const files = [];
  for (const entry of entries) await walk(entry, files);
  return files;
}

/* -------------------------------------------------------- Per-file processing */

/**
 * Content fingerprint: SHA-256 over the size plus samples from the start, middle and end.
 * Renamed copies are still recognised, and huge files stay cheap to check.
 */
export async function fingerprint(file) {
  const middle = Math.max(0, Math.floor(file.size / 2) - SAMPLE_BYTES / 2);
  const parts = file.size <= SAMPLE_BYTES * 3
    ? [file]
    : [file.slice(0, SAMPLE_BYTES), file.slice(middle, middle + SAMPLE_BYTES), file.slice(-SAMPLE_BYTES)];
  const bytes = new Uint8Array(await new Blob([`${file.size}:`, ...parts]).arrayBuffer());
  if (!crypto.subtle) return `c53-${hash53(bytes).toString(16)}-${hash53(bytes, 1).toString(16)}`; // plain http
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return `sha-${[...digest.subarray(0, 20)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Ask the real decoder for the duration. This also proves the file is playable. */
function probeDuration(blob) {
  return new Promise((resolve, reject) => {
    const audio = new Audio();
    const url = URL.createObjectURL(blob);
    const finish = (settle, value) => {
      clearTimeout(timer);
      audio.onloadedmetadata = audio.ondurationchange = audio.onerror = null;
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      settle(value);
    };
    const check = () => {
      if (Number.isFinite(audio.duration)) {
        if (audio.duration > 0) finish(resolve, audio.duration);
        else finish(reject, new Error('The file contains no audio.'));
      } else audio.currentTime = 1e7; // some recordings report no length until sought to the end
    };
    const timer = setTimeout(() => finish(reject, new Error('The file took too long to read.')), PROBE_TIMEOUT);
    audio.onloadedmetadata = check;
    audio.ondurationchange = () => { if (Number.isFinite(audio.duration) && audio.readyState > 0) check(); };
    audio.onerror = () => finish(reject, new Error('The file is damaged or uses a codec this browser cannot play.'));
    audio.preload = 'metadata';
    audio.src = url;
  });
}

async function readArtwork(picture) {
  if (!picture) return { id: null, record: null };
  try {
    return await processPicture(picture);
  } catch (error) {
    console.warn('Embedded artwork could not be decoded.', error);
    return { id: null, record: null };
  }
}

/**
 * Import audio files into the library.
 *
 * @param {File[]} files
 * @param {object} options
 * @param {(progress: {done: number, total: number, current: string, report: object}) => void} options.onProgress
 * @param {AbortSignal} [options.signal]
 * @param {boolean} [options.allowSimilar] import songs even when the same title/artist/length exists
 */
export async function importAudio(files, { onProgress = () => {}, signal, allowSimilar = false } = {}) {
  const audioFiles = files.filter(isAudioFile);
  const report = {
    total: audioFiles.length, added: [], relinked: [], duplicates: [], similar: [], failed: [],
    ignored: files.length - audioFiles.length, cancelled: false, quotaReached: false,
  };
  const inFlight = new Set(); // fingerprints being imported right now, to catch copies within one batch
  let done = 0;
  let lastNotify = 0;

  const importOne = async (file) => {
    const format = formatOf(file);
    if (file.size === 0) throw new Error('The file is empty.');

    const print = await fingerprint(file);
    const existing = library.findByFingerprint(print);
    if (existing?.available || inFlight.has(print)) {
      report.duplicates.push({ name: file.name, title: existing?.title ?? file.name });
      return;
    }
    inFlight.add(print);

    // Some systems report no MIME type for FLAC or Opus, which would stop the decoder sniffing it.
    const audio = file.type && file.type !== 'audio/x-m4a' ? file : file.slice(0, file.size, format?.mime ?? 'audio/mpeg');
    const duration = await probeDuration(audio);
    const { picture, ...tags } = await readMetadata(file, file.name);
    const details = {
      ...tags, duration, fileName: file.name, fileSize: file.size, mimeType: audio.type,
      bitrate: Math.round((file.size * 8) / duration / 1000), fingerprint: print, available: true,
    };

    const { usage, quota } = await storage.estimate();
    if (quota && usage + file.size > quota * 0.98) throw new QuotaError();

    // A record restored from a backup has no audio yet: give it its file back.
    const similar = library.findSimilar(details);
    const orphan = existing ?? (similar && !similar.available ? similar : null);
    if (similar?.available && !allowSimilar) {
      report.similar.push({ file, title: details.title, artist: details.artist, match: similar });
      return;
    }
    const art = await readArtwork(picture);
    const record = orphan
      ? { ...details, id: orphan.id, addedAt: orphan.addedAt, favorite: orphan.favorite, favoritedAt: orphan.favoritedAt, playCount: orphan.playCount, lastPlayedAt: orphan.lastPlayedAt }
      : { ...details, id: uid() };
    const track = await library.add({ ...record, artId: art.id }, { audio, artwork: art.record, silent: true });
    (orphan ? report.relinked : report.added).push(track);
  };

  const queue = [...audioFiles];
  const worker = async () => {
    while (queue.length && !signal?.aborted && !report.quotaReached) {
      const file = queue.shift();
      onProgress({ done, total: audioFiles.length, current: file.name, report });
      try {
        await importOne(file);
      } catch (error) {
        if (error instanceof QuotaError || error?.name === 'QuotaExceededError') report.quotaReached = true;
        report.failed.push({ name: file.name, reason: error?.message ?? 'The file could not be read.' });
      }
      done += 1;
      onProgress({ done, total: audioFiles.length, current: file.name, report });
      if (performance.now() - lastNotify > 1200 && done < audioFiles.length) {
        lastNotify = performance.now();
        library.notify(); // let open pages fill in while a long import runs
      }
    }
  };

  await Promise.all(Array.from({ length: PARALLEL_FILES }, worker));
  report.cancelled = Boolean(signal?.aborted) && done < audioFiles.length;
  report.skipped = queue.length;
  if (report.added.length || report.relinked.length) {
    library.notify();
    await playlists.relink();
  }
  return report;
}

/* ------------------------------------------------------ Playlists and backups */

async function restoreLibrary({ tracks, playlists: lists }) {
  const fresh = [];
  let merged = 0;
  for (const entry of tracks) {
    const match = library.match(entry);
    if (match) {
      merged += 1;
      const favorite = match.favorite || entry.favorite;
      const playCount = Math.max(match.playCount, entry.playCount);
      if (favorite !== match.favorite || playCount !== match.playCount) {
        await library.edit(match.id, { favorite, playCount, favoritedAt: match.favoritedAt ?? (favorite ? Date.now() : null) });
      }
    } else {
      const demo = DEMO_TRACKS.find((t) => t.fingerprint === entry.fingerprint);
      fresh.push({
        ...entry, ...demo, id: demo?.id ?? uid(), duration: demo?.duration ?? entry.duration ?? 0,
        addedAt: entry.addedAt ?? Date.now(), available: Boolean(demo),
      });
    }
  }
  if (fresh.length) await library.addMany(fresh);

  let restoredLists = 0;
  const signature = (name, references) => `${name}\u0001${references.map((r) => r.fingerprint ?? r.title).join('\u0001')}`;
  const present = new Set(playlists.all().map((list) => signature(list.name, list.items.map((item) => item.ref))));
  for (const list of lists) {
    if (present.has(signature(list.name, list.references))) continue; // restoring twice is harmless
    await playlists.createFromReferences(list.name, list.description, list.references);
    restoredLists += 1;
  }
  return { type: 'library', merged, added: fresh.length, missing: fresh.filter((t) => !t.available).length, playlists: restoredLists };
}

/** Import a SONORA JSON export (playlist or library backup) or an M3U playlist. */
export async function importDataFile(file) {
  if (file.size > 64 * 1024 * 1024) throw new Error('This file is too large to be a playlist or backup.');
  const source = await file.text();
  if (extensionOf(file.name) !== 'json') {
    const parsed = parseM3u(source, file.name.replace(/\.[^.]+$/, ''));
    return { type: 'playlist', ...(await playlists.createFromReferences(parsed.name, parsed.description, parsed.references)) };
  }
  const data = parseSonoraJson(source);
  if (data.type === 'library') return restoreLibrary(data);
  const { name, description, references } = data.playlist;
  return { type: 'playlist', ...(await playlists.createFromReferences(name, description, references)) };
}
