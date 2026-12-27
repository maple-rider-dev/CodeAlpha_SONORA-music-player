/**
 * User intents. Markup declares `data-action="name"`; one delegated listener looks the
 * handler up here. Handlers coordinate the stores and the engine, and report the outcome.
 */
import { artImg, hydrateArt } from './artwork.js';
import { engine } from './audio-engine.js';
import { getList, href, mosaic } from './components.js';
import { DEMO_TRACKS } from './demo.js';
import { exportLibrary, exportPlaylist, exportPlaylistFolder, exportTrack } from './file-export.js';
import { ACCEPT_AUDIO } from './file-import.js';
import { UNKNOWN_ALBUM, UNKNOWN_ARTIST, library } from './library.js';
import { getMix } from './mixes.js';
import {
  closeNowPlaying, closeOverlays, isQueueOpen, openNowPlaying, setQueueOpen, setSidebarOpen,
} from './player-ui.js';
import { playlists } from './playlist.js';
import { currentRoute, refreshView } from './router.js';
import { prefs } from './storage.js';
import { transition } from './transitions.js';
import { confirmDialog, field, openDialog, openMenu, syncRange, toast } from './ui.js';
import { $, $$, debounce, esc, normalize, plural } from './utils.js';
import { cancelImport, importSimilar, startImport } from './views/import.js';
import { exportOptions } from './views/playlists.js';
import { sortedSongs } from './views/library.js';

/** Wrap async work so a failure always reaches the user instead of the console only. */
const attempt = (work, failure) => work().catch((error) => {
  console.error(error);
  toast(`${failure} ${error.message ?? ''}`.trim(), { type: 'error', duration: 7000 });
});

/* ---------------------------------------------------------------- Playback */

/** Turn a source key such as "album:..." into track IDs and a label. */
function resolveSource(key) {
  const split = key.indexOf(':');
  const [type, id] = split < 0 ? [key, ''] : [key.slice(0, split), key.slice(split + 1)];
  const make = (tracks, label, url) => ({ ids: tracks.filter((t) => t.available).map((t) => t.id), source: { key, label, href: url } });
  switch (type) {
    case 'album': return make(library.album(id)?.tracks ?? [], library.album(id)?.title, href.album(id));
    case 'artist': return make(library.artist(id)?.tracks ?? [], library.artist(id)?.name, href.artist(id));
    case 'playlist': return { ids: playlists.playableIds(id), source: { key, label: playlists.get(id)?.name, href: href.playlist(id) } };
    case 'mix': { const mix = getMix(id); return make(mix?.tracks ?? [], mix?.title, href.mix(id)); }
    case 'favorites': return make(library.favorites(), 'Favorites', '#/favorites');
    default: return make(sortedSongs(), 'Your Library', '#/library');
  }
}

function playSource(key, options) {
  if (options === undefined && engine.source?.key === key && engine.currentEntry) { engine.toggle(); return; }
  const { ids, source } = resolveSource(key);
  if (!ids.length) { toast('There is nothing playable here.'); return; }
  engine.playList(ids, 0, source, options);
}

/** Play one song from a rendered list and queue the rest of that list around it. */
function playFromList(listKey, trackId, index) {
  const list = getList(listKey);
  if (!list) return;
  const entries = list.items.map((item) => (list.options.entries ? item : { track: item, playable: item.available }));
  const target = entries[index ?? entries.findIndex((e) => e.track?.id === trackId)];
  if (!target?.playable) {
    toast('This song is unavailable. Import its audio file to play it.', { type: 'error', action: { label: 'Import', run: () => { location.hash = '#/import'; } } });
    return;
  }
  const playable = entries.filter((e) => e.playable);
  engine.playList(playable.map((e) => e.track.id), playable.indexOf(target), list.options.source);
}

/* --------------------------------------------------------- Playlist dialogs */

async function createPlaylist(trackIds = [], suggestedName = '') {
  const data = await openDialog({
    title: 'New playlist', confirm: 'Create',
    body: field({ label: 'Name', name: 'name', value: suggestedName, required: true, autofocus: true, max: 100 }) + field({ label: 'Description (optional)', name: 'description', max: 200 }),
  });
  if (!data) return;
  await attempt(async () => {
    const list = await playlists.create(data.get('name'), { description: data.get('description').trim(), trackIds });
    toast(trackIds.length ? `\u201c${list.name}\u201d created with ${plural(list.items.length, 'song')}.` : `\u201c${list.name}\u201d created.`, { type: 'success' });
    location.hash = href.playlist(list.id);
  }, 'The playlist could not be created.');
}

async function addToPlaylist(trackIds) {
  const lists = playlists.all();
  if (!lists.length) { createPlaylist(trackIds); return; }
  const title = trackIds.length === 1 ? 'Add to playlist' : `Add ${plural(trackIds.length, 'song')} to playlist`;
  await openDialog({
    title, confirm: '', cancel: 'Cancel',
    body: `<button class="btn btn--ghost" type="button" data-new>New playlist</button><div class="picker">${lists.map((list) => `<button class="picker__item" type="button" data-pick="${list.id}">${mosaic(playlists.covers(list.id))}<span><strong>${esc(list.name)}</strong><small>${plural(list.items.length, 'song')}</small></span></button>`).join('')}</div>`,
    onOpen: (dialog) => {
      hydrateArt(dialog);
      $('.dialog__actions', dialog).previousElementSibling.addEventListener('click', (event) => {
        const id = event.target.closest('[data-pick]')?.dataset.pick;
        if (!id) return;
        dialog.close();
        attempt(async () => {
          const added = await playlists.addTracks(id, trackIds);
          const { name } = playlists.get(id);
          const skipped = trackIds.length - added;
          if (!added) toast(trackIds.length === 1 ? `This song is already in \u201c${name}\u201d.` : `These songs are already in \u201c${name}\u201d.`);
          else toast(`${plural(added, 'song')} added to \u201c${name}\u201d.${skipped ? ` ${skipped} already there.` : ''}`, { type: 'success', action: { label: 'Open', run: () => { location.hash = href.playlist(id); } } });
        }, 'The songs could not be added.');
      });
      $('[data-new]', dialog).addEventListener('click', () => { dialog.close(); setTimeout(() => createPlaylist(trackIds)); });
    },
  });
}

async function addSongs(id) {
  const existing = new Set(playlists.get(id).items.map((item) => item.trackId));
  const candidates = library.sort(library.all().filter((t) => t.available && !existing.has(t.id)), 'title');
  if (!candidates.length) { toast('Every song in your library is already in this playlist.'); return; }
  const row = (t) => `<label class="picker__item" data-search="${esc(t.searchText)}">${artImg(t)}<span><strong>${esc(t.title)}</strong><small>${esc(t.artist)}, ${esc(t.album)}</small></span><input type="checkbox" name="track" value="${esc(t.id)}"></label>`;
  const data = await openDialog({
    title: 'Add songs', confirm: 'Add selected',
    body: `<input class="input" type="search" placeholder="Filter songs" aria-label="Filter songs" autofocus data-filter><div class="picker">${candidates.slice(0, 1000).map(row).join('')}</div>`,
    onOpen: (dialog) => {
      const confirm = $('[value="confirm"]', dialog);
      const update = () => {
        const count = $$('input:checked', dialog).length;
        confirm.disabled = !count;
        confirm.textContent = count ? `Add ${plural(count, 'song')}` : 'Add selected';
      };
      update();
      dialog.querySelector('form').addEventListener('change', update);
      $('[data-filter]', dialog).addEventListener('input', (event) => {
        const words = normalize(event.target.value).split(' ');
        $$('.picker__item', dialog).forEach((el) => { el.hidden = !words.every((word) => el.dataset.search.includes(word)); });
      });
      hydrateArt(dialog);
    },
  });
  if (!data) return;
  await attempt(async () => {
    const added = await playlists.addTracks(id, data.getAll('track'));
    toast(`${plural(added, 'song')} added.`, { type: 'success' });
  }, 'The songs could not be added.');
}

/* ------------------------------------------------------------- Track actions */

async function editTrack(track) {
  const plain = (value, unknown) => (value === unknown ? '' : value);
  const data = await openDialog({
    title: 'Edit details',
    body: field({ label: 'Title', name: 'title', value: track.title, required: true, autofocus: true })
      + field({ label: 'Artist', name: 'artist', value: plain(track.artist, UNKNOWN_ARTIST) })
      + field({ label: 'Album', name: 'album', value: plain(track.album, UNKNOWN_ALBUM) })
      + field({ label: 'Genre', name: 'genre', value: track.genre ?? '' })
      + '<p>Changes apply inside SONORA. The audio file itself is not rewritten.</p>',
  });
  if (!data) return;
  const changes = Object.fromEntries(['title', 'artist', 'album', 'genre'].map((key) => [key, data.get(key).trim()]));
  if (changes.artist !== plain(track.artist, UNKNOWN_ARTIST)) changes.albumArtist = '';
  await attempt(async () => { await library.edit(track.id, changes); toast('Details saved.', { type: 'success' }); }, 'The details could not be saved.');
}

async function removeTrack(track) {
  const used = playlists.containing([track.id]).length;
  const ok = await confirmDialog({
    title: `Remove \u201c${track.title}\u201d?`, confirm: 'Remove',
    message: `This deletes SONORA\u2019s copy of the song.${used ? ` It stays listed as unavailable in ${plural(used, 'playlist')}.` : ''} Your original file is not touched.`,
  });
  if (ok) await attempt(async () => { await library.remove([track.id]); toast(`\u201c${track.title}\u201d removed.`); }, 'The song could not be removed.');
}

const downloadTrack = (track) => attempt(async () => {
  if (await exportTrack(track.id)) toast(`Saving \u201c${track.fileName}\u201d.`, { type: 'success' });
}, 'The song could not be downloaded.');

function trackMenu(track) {
  const missing = !track.available;
  return [
    { label: 'Play next', icon: 'list-start', disabled: missing, run: () => { engine.enqueue([track.id], { next: true }); toast(`\u201c${track.title}\u201d plays next.`); } },
    { label: 'Add to queue', icon: 'list-end', disabled: missing, run: () => { engine.enqueue([track.id]); toast(`\u201c${track.title}\u201d added to the queue.`); } },
    { label: 'Add to playlist', icon: 'list-plus', run: () => addToPlaylist([track.id]) },
    '-',
    { label: 'Go to album', icon: 'disc', run: () => { closeNowPlaying({ instant: true }); location.hash = href.album(track.albumKey); } },
    { label: 'Go to artist', icon: 'mic', run: () => { closeNowPlaying({ instant: true }); location.hash = href.artist(track.artistKey); } },
    '-',
    { label: 'Edit details', icon: 'edit', run: () => editTrack(track) },
    { label: 'Download file', icon: 'download', disabled: missing, run: () => downloadTrack(track) },
    { label: 'Remove from library', icon: 'trash', danger: true, run: () => removeTrack(track) },
  ];
}

function rowMenu(row) {
  const { options, items } = getList(row.closest('[data-list]').dataset.list);
  const track = library.get(row.dataset.trackId);
  const { playlistId } = options;
  if (!playlistId) return trackMenu(track);
  const index = Number(row.dataset.index);
  const entryItems = [
    { label: 'Move up', icon: 'up', disabled: index === 0, run: () => playlists.move(playlistId, index, index - 1) },
    { label: 'Move down', icon: 'down', disabled: index === items.length - 1, run: () => playlists.move(playlistId, index, index + 1) },
    { label: 'Remove from this playlist', icon: 'close', run: () => attempt(() => playlists.removeEntry(playlistId, row.dataset.entry), 'The song could not be removed.') },
  ];
  return track ? [...entryItems, '-', ...trackMenu(track)] : entryItems;
}

/* ----------------------------------------------------------------- Registry */

function pick(input, accept) {
  const element = $(input);
  if (accept) element.accept = accept;
  element.value = '';
  element.click();
}

const actions = {
  'skip-to-content': (el, event) => { event.preventDefault(); $('#main').focus(); },
  'open-sidebar': () => setSidebarOpen(true),
  'close-overlays': () => closeOverlays(),
  'toggle-queue': () => setQueueOpen(!isQueueOpen()),
  'open-now-playing': () => openNowPlaying(),
  'close-now-playing': () => closeNowPlaying(),
  'current-menu': (el) => { if (engine.track) openMenu(el, trackMenu(engine.track)); },

  'toggle-play': () => engine.toggle(),
  next: () => engine.next(),
  previous: () => engine.previous(),
  'toggle-shuffle': () => engine.toggleShuffle(),
  'cycle-repeat': () => engine.cycleRepeat(),
  'toggle-mute': () => engine.toggleMute(),

  'play-row': (el) => {
    const row = el.closest('.track');
    if (row.dataset.trackId && row.dataset.trackId === engine.track?.id) engine.toggle();
    else playFromList(row.closest('[data-list]').dataset.list, row.dataset.trackId, Number(row.dataset.index));
  },
  'play-card': (el) => {
    if (el.dataset.trackId === engine.track?.id) engine.toggle();
    else playFromList(el.dataset.listKey, el.dataset.trackId);
  },
  'play-source': (el) => playSource(el.dataset.playSource ?? el.dataset.sourceOnly),
  'shuffle-source': (el) => playSource(el.dataset.sourceOnly, { shuffle: true }),
  'play-demo': () => engine.playList(DEMO_TRACKS.map((t) => t.id).filter((id) => library.get(id)), 0, { label: 'Demo albums', href: '#/library' }),
  resume: (el) => {
    if (engine.track?.id === el.dataset.trackId) engine.toggle();
    else {
      const track = library.get(el.dataset.trackId);
      const { ids, source } = resolveSource(`album:${track.albumKey}`);
      if (track.available) engine.playList(ids, ids.indexOf(track.id), source);
      else toast('This song is unavailable. Import its audio file to play it.', { type: 'error' });
    }
  },
  favorite: (el) => attempt(() => library.toggleFavorite(el.dataset.fav), 'The favorite could not be saved.'),
  'favorite-current': () => { if (engine.track) attempt(() => library.toggleFavorite(engine.track.id), 'The favorite could not be saved.'); },
  'row-menu': (el) => openMenu(el, rowMenu(el.closest('.track'))),

  'queue-jump': (el) => engine.jumpTo(el.dataset.entry),
  'queue-remove': (el) => engine.removeFromQueue(el.dataset.entry),
  'queue-clear': () => engine.clearUpcoming(),
  'queue-save': () => createPlaylist(engine.queue.map((entry) => entry.trackId), engine.source?.label ?? 'Queue'),

  'sort-direction': () => { prefs.set('songSortDir', prefs.get('songSortDir') === 'asc' ? 'desc' : 'asc'); refreshView(); },
  'song-view': (el) => { prefs.set('songView', el.dataset.view); refreshView(); },
  'clear-history': async () => {
    if (await confirmDialog({ title: 'Clear listening history?', message: 'This resets recently played and all play counts. Songs, favorites and playlists stay.', confirm: 'Clear history' })) {
      await attempt(() => library.clearHistory(), 'The history could not be cleared.');
    }
  },

  'create-playlist': () => { setSidebarOpen(false); createPlaylist(); },
  'add-songs': (el) => addSongs(el.dataset.id),
  'add-source-to-playlist': (el) => addToPlaylist(resolveSource(el.dataset.sourceOnly).ids),
  'save-mix': (el) => { const mix = getMix(el.dataset.id); createPlaylist(mix.tracks.map((t) => t.id), playlists.uniqueName(mix.title)); },
  'edit-playlist': async (el) => {
    const list = playlists.get(el.dataset.id);
    const data = await openDialog({ title: 'Edit playlist', body: field({ label: 'Name', name: 'name', value: list.name, required: true, autofocus: true, max: 100 }) + field({ label: 'Description', name: 'description', value: list.description, max: 200 }) });
    if (data) await attempt(() => playlists.rename(list.id, data.get('name'), data.get('description').trim()), 'The playlist could not be renamed.');
  },
  'delete-playlist': async (el) => {
    const list = playlists.get(el.dataset.id);
    if (!await confirmDialog({ title: `Delete \u201c${list.name}\u201d?`, message: 'The playlist is deleted. Its songs stay in your library.', confirm: 'Delete' })) return;
    await attempt(async () => { await playlists.remove(list.id); location.hash = '#/playlists'; toast(`\u201c${list.name}\u201d deleted.`); }, 'The playlist could not be deleted.');
  },
  'export-menu': (el) => openMenu(el, exportOptions(el.dataset.id, (format) => attempt(async () => {
    const id = el.dataset.id;
    if (format !== 'folder') {
      if (await exportPlaylist(id, format)) toast(format === 'm3u' ? 'Playlist saved. Keep it in the same folder as the audio files so other players can find them.' : 'Playlist saved as JSON. Audio files are not included.', { type: 'success', duration: 7000 });
      return;
    }
    const result = await exportPlaylistFolder(id, (done, total) => { if (total > 3 && done % 5 === 0) toast(`Copying ${done + 1} of ${total}`); });
    if (result) toast(`${plural(result.copied, 'audio file')} and an M3U saved to \u201c${result.folder}\u201d.`, { type: 'success' });
  }, 'The playlist could not be exported.'))),

  'pick-files': () => pick('#file-input', ACCEPT_AUDIO),
  'pick-folder': () => pick('#folder-input'),
  'import-data': () => pick('#data-input'),
  'cancel-import': () => cancelImport(),
  'import-similar': (el) => importSimilar(Number(el.dataset.index)),

  'toggle-pref': (el) => {
    const key = el.dataset.pref;
    if (key === 'shuffle') { engine.toggleShuffle(); return; }
    prefs.set(key, !prefs.get(key));
    el.setAttribute('aria-checked', String(prefs.get(key)));
  },
  'export-library': () => attempt(async () => { if (await exportLibrary()) toast('Backup saved. It holds song details and playlists, not audio.', { type: 'success', duration: 6000 }); }, 'The backup could not be saved.'),
  'install-demo': () => attempt(async () => { await library.installDemo(); await playlists.relink(); toast('Demo albums restored.', { type: 'success' }); }, 'The demo could not be restored.'),
  'remove-demo': async () => {
    if (await confirmDialog({ title: 'Remove the demo albums?', message: 'You can restore them here at any time. Your own music is not affected.', confirm: 'Remove' })) {
      await attempt(async () => { await library.removeDemo(); toast('Demo albums removed.'); }, 'The demo could not be removed.');
    }
  },
  'clear-library': async () => {
    const { songs } = library.stats();
    const count = playlists.all().length;
    if (!await confirmDialog({ title: 'Clear the whole library?', message: `This permanently deletes ${plural(songs, 'song')}, ${plural(count, 'playlist')} and your listening history from this browser. It cannot be undone. Consider exporting a backup first.`, confirm: 'Clear library' })) return;
    await attempt(async () => {
      engine.reset();
      await playlists.clear();
      await library.clear();
      prefs.set('listenedSeconds', 0);
      toast('Library cleared.');
    }, 'The library could not be cleared.');
  },
};

const changes = {
  sort: (el) => {
    prefs.set('songSort', el.value);
    prefs.set('songSortDir', el.value === 'added' ? 'desc' : 'asc');
    refreshView();
  },
  theme: (el) => {
    prefs.set('theme', el.value);
    const box = el.closest('.theme').getBoundingClientRect();
    document.documentElement.style.setProperty('--vt-x', `${box.left + box.width / 2}px`);
    document.documentElement.style.setProperty('--vt-y', `${box.top + box.height / 2}px`);
    transition('theme', () => { applyTheme(); });
  },
  name: (el) => prefs.set('displayName', el.value),
  'default-volume': (el) => {
    prefs.set('defaultVolume', el.valueAsNumber / 100);
    syncRange(el, el.valueAsNumber);
    engine.setVolume(el.valueAsNumber / 100);
  },
};

export function applyTheme() {
  document.documentElement.dataset.theme = prefs.get('theme');
  $('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  engine.emit('time'); // canvases read their colours from CSS, so repaint them
}

export function setupActions() {
  document.addEventListener('click', (event) => {
    const el = event.target.closest('[data-action]');
    if (el && !el.disabled) actions[el.dataset.action]?.(el, event);
    if (event.target.closest('#sidebar a')) setSidebarOpen(false);
    if (event.target.closest('#queue a') && !matchMedia('(min-width: 1280px)').matches) closeOverlays();
  });

  document.addEventListener('dblclick', (event) => {
    const row = event.target.closest('.track');
    if (row && !event.target.closest('button, a')) playFromList(row.closest('[data-list]').dataset.list, row.dataset.trackId, Number(row.dataset.index));
  });

  document.addEventListener('contextmenu', (event) => {
    const row = event.target.closest('.track');
    if (!row || event.target.closest('a')) return;
    event.preventDefault();
    openMenu($('[data-action="row-menu"]', row), rowMenu(row), { x: event.clientX, y: event.clientY });
  });

  const onChange = (event) => {
    const type = event.target.dataset?.change;
    if (type) changes[type]?.(event.target);
  };
  document.addEventListener('change', onChange);
  document.addEventListener('input', (event) => { if (event.target.matches('[type="range"][data-change], [data-change="name"]')) onChange(event); });

  for (const id of ['#file-input', '#folder-input', '#data-input']) {
    $(id).addEventListener('change', (event) => {
      const files = [...event.target.files];
      if (files.length) startImport(files);
    });
  }

  /* Search: typing filters live; clearing returns to where the search began. */
  const input = $('#search');
  let origin = '#/home';
  const run = debounce(() => {
    const query = input.value.trim();
    const searching = currentRoute().name === 'search';
    if (!query) { if (searching) location.hash = origin; return; }
    const target = `#/search/${encodeURIComponent(query)}`;
    if (searching) location.replace(target);
    else { origin = location.hash; location.hash = target; }
  }, 140);
  input.addEventListener('input', run);
  $('#search-form').addEventListener('submit', (event) => { event.preventDefault(); $('#view a, #view button')?.focus(); });
  document.addEventListener('view:rendered', ({ detail }) => {
    if (detail.name !== 'search') { if (document.activeElement !== input || input.value) input.value = ''; } else if (document.activeElement !== input) [input.value] = detail.params;
  });
}
