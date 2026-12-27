/**
 * Getting files out: original audio, playlists and library backups.
 * Uses the File System Access API when the user opts in, and a normal download otherwise.
 */
import { libraryToJson, playlistToJson, playlistToM3u } from './interchange.js';
import { library } from './library.js';
import { playlists, toReference } from './playlist.js';
import { prefs } from './storage.js';
import { safeFilename } from './utils.js';

export const canPickFolder = () => 'showDirectoryPicker' in window;
export const canPickFile = () => 'showSaveFilePicker' in window;

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: name, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000); // the browser needs the URL while it saves
}

/** Save a blob. Returns false when the user closes the save dialog. */
async function save(blob, name) {
  if (prefs.get('askWhereToSave') && canPickFile()) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: name });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return true;
    } catch (error) {
      if (error.name === 'AbortError') return false;
      console.warn('Save dialog failed; using a normal download.', error);
    }
  }
  download(blob, name);
  return true;
}

const today = () => new Date().toISOString().slice(0, 10);

/** Download the original file, byte for byte, under its original name. */
export async function exportTrack(id) {
  const track = library.get(id);
  const audio = await library.getAudio(id);
  if (!audio) throw new Error('The audio file for this song is not stored in this browser.');
  return save(audio, safeFilename(track.fileName, `${track.title}.audio`));
}

const describePlaylist = (id) => {
  const { name, description } = playlists.get(id);
  return { name, description, references: playlists.entries(id).map((e) => (e.track ? toReference(e.track) : e.ref)) };
};

export function exportPlaylist(id, format) {
  const playlist = describePlaylist(id);
  const name = safeFilename(playlist.name, 'playlist');
  return format === 'm3u'
    ? save(new Blob([playlistToM3u(playlist)], { type: 'audio/x-mpegurl' }), `${name}.m3u8`)
    : save(new Blob([playlistToJson(playlist)], { type: 'application/json' }), `${name}.sonora.json`);
}

export function exportLibrary() {
  const tracks = library.sort(library.all(), 'artist').map((track) => ({
    ...toReference(track), favorite: track.favorite, playCount: track.playCount, addedAt: track.addedAt, lastPlayedAt: track.lastPlayedAt,
  }));
  const json = libraryToJson({ tracks, playlists: playlists.all().map((list) => describePlaylist(list.id)) });
  return save(new Blob([json], { type: 'application/json' }), `sonora-library-${today()}.sonora.json`);
}

async function writeFile(folder, name, blob) {
  const handle = await folder.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(blob);
  await writable.close();
}

/**
 * Copy a playlist's audio files plus a matching M3U into a new subfolder the user chooses.
 * This is the one export where the M3U is guaranteed to resolve.
 */
export async function exportPlaylistFolder(id, onProgress = () => {}) {
  let parent;
  try {
    parent = await window.showDirectoryPicker({ mode: 'readwrite' });
  } catch (error) {
    if (error.name === 'AbortError') return null;
    throw error;
  }
  const { name } = playlists.get(id);
  const folder = await parent.getDirectoryHandle(safeFilename(name, 'playlist'), { create: true });
  const entries = playlists.entries(id).filter((e) => e.playable);
  const used = new Set();
  const references = [];
  for (const [index, { track }] of entries.entries()) {
    onProgress(index, entries.length);
    const audio = await library.getAudio(track.id);
    if (!audio) continue;
    const original = safeFilename(track.fileName, `${track.title}.audio`);
    let fileName = original;
    for (let n = 2; used.has(fileName.toLowerCase()); n += 1) fileName = original.replace(/(\.[^.]+)?$/, ` (${n})$1`);
    used.add(fileName.toLowerCase());
    await writeFile(folder, fileName, audio);
    references.push({ ...toReference(track), fileName });
  }
  await writeFile(folder, `${safeFilename(name, 'playlist')}.m3u8`, new Blob([playlistToM3u({ name, references })]));
  return { copied: references.length, folder: folder.name };
}
