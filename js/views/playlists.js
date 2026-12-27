import { emptyState, grid, href, mixCard, mosaic, pageHead, playlistCard, playSourceButton, section, shelf, trackList } from '../components.js';
import { canPickFolder } from '../file-export.js';
import { demoMixes } from '../mixes.js';
import { playlists } from '../playlist.js';
import { $, esc, formatDuration, icon, plural } from '../utils.js';
import { makeSortable } from '../ui.js';

const actions = `<button class="btn btn--ghost" type="button" data-action="import-data">${icon('upload')}Import playlist</button><button class="btn btn--primary" type="button" data-action="create-playlist">${icon('plus')}New playlist</button>`;

export const playlistsPage = {
  title: () => 'Playlists',
  render() {
    const lists = playlists.all();
    const demos = demoMixes();
    return [
      pageHead('Playlists', lists.length ? plural(lists.length, 'playlist') : '', actions),
      lists.length ? grid(lists.map(playlistCard)) : emptyState({ inline: Boolean(demos.length), iconName: 'playlist', title: 'Make your first playlist', message: 'Group songs for a mood, a commute or a party. You can also import a SONORA JSON or an M3U file.' }),
      demos.length ? section('Sample playlists', shelf(demos.map(mixCard)), { note: 'Demo content. Save one to make it yours.' }) : '',
    ].join('');
  },
};

export const playlistPage = {
  title: ([id]) => playlists.get(id)?.name ?? 'Playlist not found',
  render([id]) {
    const list = playlists.get(id);
    if (!list) return emptyState({ iconName: 'playlist', title: 'This playlist no longer exists', message: 'It was deleted, or it belongs to another browser.', actions: '<a class="btn btn--ghost" href="#/playlists">All playlists</a>' });
    const { count, missing, duration } = playlists.summary(id);
    const playable = count > missing;
    return `<header class="detail"><div class="detail__cover">${mosaic(playlists.covers(id))}</div><div class="detail__text">
        <p class="detail__kind">Playlist</p><h1>${esc(list.name)}</h1>
        ${list.description ? `<p class="detail__description">${esc(list.description)}</p>` : ''}
        <p class="detail__meta">${plural(count, 'song')}${count ? `, ${formatDuration(duration)}` : ''}${missing ? `. ${missing} unavailable` : ''}</p></div></header>
      <div class="actions">
        ${playable ? `${playSourceButton(`playlist:${id}`, list.name, 'play-btn--lg')}<button class="btn btn--ghost" type="button" data-action="shuffle-source" data-source-only="playlist:${id}">${icon('shuffle')}Shuffle</button>` : ''}
        <button class="btn ${count ? 'btn--ghost' : 'btn--primary'}" type="button" data-action="add-songs" data-id="${id}">${icon('plus')}Add songs</button>
        <button class="btn btn--ghost" type="button" data-action="export-menu" data-id="${id}" aria-haspopup="menu" ${count ? '' : 'disabled'}>${icon('download')}Export</button>
        <button class="icon-btn" type="button" data-action="edit-playlist" data-id="${id}" aria-label="Rename playlist" data-tip="Rename">${icon('edit')}</button>
        <button class="icon-btn" type="button" data-action="delete-playlist" data-id="${id}" aria-label="Delete playlist" data-tip="Delete">${icon('trash')}</button>
      </div>
      ${missing ? `<p class="note" style="margin-bottom:var(--s4)">Unavailable songs have no audio file in this browser. Import the matching files and they reconnect on their own.</p>` : ''}
      ${count
    ? trackList(playlists.entries(id), { key: `playlist-${id}`, entries: true, reorder: count > 1, playlistId: id, source: { key: `playlist:${id}`, label: list.name, href: href.playlist(id) } })
    : emptyState({ iconName: 'music', title: 'No songs yet', message: 'Add songs here, or choose \u201cAdd to playlist\u201d from the menu on any song.' })}`;
  },
  mounted(view, [id]) {
    const list = $('ol[data-list]', view);
    if (list) makeSortable(list, (from, to) => playlists.move(id, from, to));
  },
};

export const exportOptions = (id, run) => [
  { label: 'M3U playlist', icon: 'playlist', run: () => run('m3u') },
  { label: 'SONORA JSON', icon: 'file', run: () => run('json') },
  { label: canPickFolder() ? 'Folder with audio files' : 'Folder export not supported here', icon: 'folder', disabled: !canPickFolder(), run: () => run('folder') },
];
