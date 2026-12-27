/**
 * File formats SONORA reads and writes: playlist JSON, library backup JSON and M3U8.
 * Pure functions with no DOM or storage access, so they can be unit tested in Node.
 */

const FORMAT_VERSION = 1;
const MAX_ENTRIES = 100000;

export class FormatError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FormatError';
  }
}

const oneLine = (text) => String(text ?? '').replace(/[\r\n]+/g, ' ').trim();

/* ------------------------------------------------------------------- Writing */

const envelope = (type, payload) =>
  JSON.stringify({ app: 'SONORA', type, version: FORMAT_VERSION, exportedAt: new Date().toISOString(), ...payload }, null, 2);

const playlistPayload = ({ name, description, references }) => ({
  name,
  description: description || '',
  trackCount: references.length,
  tracks: references.map((ref, index) => ({ position: index + 1, ...ref })),
});

export const playlistToJson = (playlist) => envelope('playlist', { playlist: playlistPayload(playlist) });

export const libraryToJson = ({ tracks, playlists }) => envelope('library', {
  note: 'Metadata only. Audio files are not included in this backup.',
  trackCount: tracks.length,
  tracks,
  playlists: playlists.map(playlistPayload),
});

/**
 * Extended M3U in UTF-8. Entries are plain filenames, which players resolve relative to the
 * playlist file. Browsers never reveal absolute paths, and blob: URLs die with the page,
 * so neither is ever written.
 */
export function playlistToM3u({ name, references }) {
  const lines = [
    '#EXTM3U',
    `#PLAYLIST:${oneLine(name)}`,
    '# Exported by SONORA. Keep this file in the same folder as the audio files listed below.',
  ];
  for (const ref of references) {
    const label = [ref.artist, ref.title].map(oneLine).filter(Boolean).join(' - ');
    lines.push(`#EXTINF:${ref.duration ? Math.round(ref.duration) : -1},${label}`);
    if (ref.album) lines.push(`#EXTALB:${oneLine(ref.album)}`);
    lines.push(oneLine(ref.fileName) || `${label || 'Unknown'}.mp3`);
  }
  return `${lines.join('\n')}\n`;
}

/* ------------------------------------------------------------------- Reading */

// Imported files are untrusted: every field is coerced to the type the app expects.
const text = (value, limit = 500) => (typeof value === 'string' ? value.slice(0, limit) : '');
const number = (value) => (Number.isFinite(value) && value >= 0 ? value : null);

function readReference(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const ref = {
    title: text(raw.title), artist: text(raw.artist), album: text(raw.album), albumArtist: text(raw.albumArtist),
    trackNo: number(raw.trackNo), year: number(raw.year), genre: text(raw.genre, 100), duration: number(raw.duration),
    format: text(raw.format, 40), fileName: text(raw.fileName), fileSize: number(raw.fileSize), fingerprint: text(raw.fingerprint, 128) || null,
  };
  if (!ref.title) ref.title = ref.fileName.replace(/\.[^.]+$/, '');
  return ref.title ? ref : null;
}

function readTracks(raw) {
  if (!Array.isArray(raw)) throw new FormatError('The file has no track list.');
  if (raw.length > MAX_ENTRIES) throw new FormatError('The file lists more tracks than SONORA can import.');
  return raw;
}

const readPlaylist = (raw) => ({
  name: text(raw?.name, 120).trim() || 'Imported playlist',
  description: text(raw?.description, 300),
  references: readTracks(raw?.tracks).map(readReference).filter(Boolean),
});

/** Parse a SONORA export. Returns { type: 'playlist', playlist } or { type: 'library', tracks, playlists }. */
export function parseSonoraJson(source) {
  let data;
  try {
    data = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    throw new FormatError('This file is not valid JSON.');
  }
  if (data?.app !== 'SONORA') throw new FormatError('This JSON file was not exported from SONORA.');
  if (!(data.version <= FORMAT_VERSION)) throw new FormatError('This file comes from a newer version of SONORA.');
  if (data.type === 'playlist') return { type: 'playlist', playlist: readPlaylist(data.playlist) };
  if (data.type === 'library') {
    return {
      type: 'library',
      tracks: readTracks(data.tracks).map((raw) => {
        const ref = readReference(raw);
        return ref && {
          ...ref,
          favorite: raw.favorite === true,
          playCount: Math.floor(number(raw.playCount) ?? 0),
          addedAt: number(raw.addedAt),
          lastPlayedAt: number(raw.lastPlayedAt),
        };
      }).filter(Boolean),
      playlists: (Array.isArray(data.playlists) ? data.playlists : []).map(readPlaylist),
    };
  }
  throw new FormatError('This SONORA file has an unknown type.');
}

/** Parse M3U/M3U8 into references. Matching relies on the EXTINF label and the filename. */
export function parseM3u(source, fallbackName) {
  const references = [];
  let name = fallbackName;
  let pending = {};
  for (const raw of source.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#PLAYLIST:')) name = line.slice(10).trim() || name;
    else if (line.startsWith('#EXTALB:')) pending.album = line.slice(8).trim();
    else if (line.startsWith('#EXTINF:')) {
      const [, seconds, label] = /^#EXTINF:\s*(-?[\d.]+)[^,]*,?(.*)$/.exec(line) ?? [];
      const split = (label ?? '').split(/\s+-\s+/);
      pending = {
        duration: Number(seconds) > 0 ? Number(seconds) : null,
        artist: split.length > 1 ? split[0].trim() : '',
        title: (split.length > 1 ? split.slice(1).join(' - ') : label ?? '').trim(),
      };
    } else if (!line.startsWith('#')) {
      const ref = readReference({ ...pending, fileName: line.split(/[\\/]/).pop() });
      if (ref) references.push(ref);
      pending = {};
    }
  }
  if (!references.length) throw new FormatError('No tracks were found in this M3U file.');
  return { name, description: '', references };
}
