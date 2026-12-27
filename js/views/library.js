import { artImg } from '../artwork.js';
import {
  albumCard, artistCard, emptyState, grid, href, importButton, pageHead, playSourceButton, playlistCard, registerList, section, shelf, songCard, trackList,
} from '../components.js';
import { library } from '../library.js';
import { playlists } from '../playlist.js';
import { prefs } from '../storage.js';
import { esc, formatDuration, icon, normalize, plural } from '../utils.js';

const SORTS = [['added', 'Recently added'], ['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['duration', 'Duration']];

function toolbar(sourceKey) {
  const [sort, direction, view] = [prefs.get('songSort'), prefs.get('songSortDir'), prefs.get('songView')];
  return `<div class="toolbar">
    <button class="btn btn--primary btn--sm" type="button" data-action="play-source" data-source-only="${esc(sourceKey)}">${icon('play')}Play</button>
    <button class="btn btn--ghost btn--sm" type="button" data-action="shuffle-source" data-source-only="${esc(sourceKey)}">${icon('shuffle')}Shuffle</button>
    <span class="toolbar__spacer"></span>
    <label class="select"><span class="sr-only">Sort songs by</span><select data-change="sort">${SORTS.map(([value, label]) => `<option value="${value}" ${value === sort ? 'selected' : ''}>${label}</option>`).join('')}</select>${icon('collapse')}</label>
    <button class="icon-btn" type="button" data-action="sort-direction" aria-label="${direction === 'asc' ? 'Ascending' : 'Descending'} order. Switch." data-tip="${direction === 'asc' ? 'Ascending' : 'Descending'}">${icon(direction === 'asc' ? 'sort-asc' : 'sort-desc')}</button>
    <div class="segmented" role="group" aria-label="Layout">
      <button type="button" data-action="song-view" data-view="list" aria-pressed="${view === 'list'}" aria-label="List" data-tip="List">${icon('list')}</button>
      <button type="button" data-action="song-view" data-view="grid" aria-pressed="${view === 'grid'}" aria-label="Grid" data-tip="Grid">${icon('grid')}</button>
    </div>
  </div>`;
}

const GRID_LIMIT = 300;

function songs(tracks, source, key = 'songs') {
  if (prefs.get('songView') !== 'grid') return trackList(tracks, { key, source });
  registerList(key, tracks, source);
  return grid(tracks.slice(0, GRID_LIMIT).map((t) => songCard(t, key)))
    + (tracks.length > GRID_LIMIT ? `<p class="note">Showing the first ${GRID_LIMIT} songs. Use the list layout or search to reach the rest.</p>` : '');
}

export const sortedSongs = (tracks = library.all()) => library.sort(tracks, prefs.get('songSort'), prefs.get('songSortDir'));

const emptyLibrary = () => emptyState({
  iconName: 'music', title: 'Your library is empty', message: 'Import songs from your device. They are stored in this browser and never uploaded.',
  actions: `${importButton()}<button class="btn btn--ghost" type="button" data-action="install-demo">Restore demo albums</button>`,
});

export const libraryPage = {
  title: () => 'Your Library',
  render() {
    if (!library.size) return pageHead('Your Library', '') + emptyLibrary();
    const { songs: count, duration } = library.stats();
    return pageHead('Your Library', `${plural(count, 'song')}, ${formatDuration(duration)}`)
      + toolbar('songs') + songs(sortedSongs(), { key: 'songs', label: 'Your Library', href: '#/library' });
  },
};

export const recentPage = {
  title: () => 'Recently Played',
  render() {
    const tracks = library.recentlyPlayed(200);
    if (!tracks.length) return pageHead('Recently Played', '') + emptyState({ iconName: 'clock', title: 'No listening history yet', message: 'Songs you play will show up here, most recent first. The history stays in this browser.', actions: '<a class="btn btn--primary" href="#/library">Go to your library</a>' });
    return pageHead('Recently Played', 'Most recent first', `<button class="btn btn--ghost" type="button" data-action="clear-history">${icon('trash')}Clear history</button>`)
      + trackList(tracks, { key: 'recent', showPlayed: true, source: { key: 'recent', label: 'Recently Played', href: '#/recent' } });
  },
};

export const favoritesPage = {
  title: () => 'Favorites',
  render() {
    const tracks = library.favorites();
    if (!tracks.length) return pageHead('Favorites', '') + emptyState({ iconName: 'heart', title: 'No favorites yet', message: 'Press the heart on a song and it lands here.', actions: '<a class="btn btn--primary" href="#/library">Go to your library</a>' });
    return pageHead('Favorites', `${plural(tracks.length, 'song')}, ${formatDuration(tracks.reduce((sum, t) => sum + t.duration, 0))}`)
      + `<div class="actions">${playSourceButton('favorites', 'Favorites', 'play-btn--lg')}<button class="btn btn--ghost" type="button" data-action="shuffle-source" data-source-only="favorites">${icon('shuffle')}Shuffle</button></div>`
      + trackList(tracks, { key: 'favorites', source: { key: 'favorites', label: 'Favorites', href: '#/favorites' } });
  },
};

export const albumsPage = {
  title: () => 'Albums',
  render() {
    const albums = library.albums();
    return pageHead('Albums', albums.length ? plural(albums.length, 'album') : '') + (albums.length ? grid(albums.map(albumCard)) : emptyLibrary());
  },
};

export const albumPage = {
  title: ([key]) => library.album(key)?.title ?? 'Album not found',
  render([key]) {
    const album = library.album(key);
    if (!album) return emptyState({ iconName: 'disc', title: 'This album is not in your library', message: 'Its songs may have been removed or retagged.', actions: '<a class="btn btn--ghost" href="#/albums">All albums</a>' });
    const facts = [album.year, plural(album.tracks.length, 'song'), formatDuration(album.duration)].filter(Boolean).join(', ');
    return `<header class="detail"><div class="detail__cover"><span class="vinyl" aria-hidden="true"><span class="vinyl__disc">${artImg(album)}</span></span>${artImg(album, { size: 'full', alt: `Cover of ${album.title}` })}</div><div class="detail__text">
        <p class="detail__kind">Album${album.demo ? ' <span class="badge">Demo, synthesised in your browser</span>' : ''}</p><h1>${esc(album.title)}</h1>
        <p class="detail__meta"><a href="${href.artist(album.artistKey)}">${esc(album.artist)}</a>. ${facts}</p></div></header>
      <div class="actions">${playSourceButton(`album:${key}`, album.title, 'play-btn--lg')}
        <button class="btn btn--ghost" type="button" data-action="shuffle-source" data-source-only="album:${esc(key)}">${icon('shuffle')}Shuffle</button>
        <button class="btn btn--ghost" type="button" data-action="add-source-to-playlist" data-source-only="album:${esc(key)}">${icon('list-plus')}Add to playlist</button></div>
      ${trackList(album.tracks, { key: 'album', album: true, source: { key: `album:${key}`, label: album.title, href: href.album(key) } })}`;
  },
};

export const artistsPage = {
  title: () => 'Artists',
  render() {
    const artists = library.artists();
    return pageHead('Artists', artists.length ? plural(artists.length, 'artist') : '') + (artists.length ? grid(artists.map(artistCard)) : emptyLibrary());
  },
};

export const artistPage = {
  title: ([key]) => library.artist(key)?.name ?? 'Artist not found',
  render([key]) {
    const artist = library.artist(key);
    if (!artist) return emptyState({ iconName: 'mic', title: 'This artist is not in your library', message: 'Their songs may have been removed or retagged.', actions: '<a class="btn btn--ghost" href="#/artists">All artists</a>' });
    const albums = [...artist.albumKeys].map((albumKey) => library.album(albumKey));
    return `<header class="detail"><div class="detail__cover detail__cover--round">${artImg(artist, { size: 'full' })}</div><div class="detail__text">
        <p class="detail__kind">Artist</p><h1>${esc(artist.name)}</h1>
        <p class="detail__meta">${plural(albums.length, 'album')}, ${plural(artist.tracks.length, 'song')}</p></div></header>
      <div class="actions">${playSourceButton(`artist:${key}`, artist.name, 'play-btn--lg')}
        <button class="btn btn--ghost" type="button" data-action="shuffle-source" data-source-only="artist:${esc(key)}">${icon('shuffle')}Shuffle</button></div>
      ${trackList(artist.tracks, { key: 'artist', source: { key: `artist:${key}`, label: artist.name, href: href.artist(key) } })}
      ${section('Albums', shelf(albums.map(albumCard)))}`;
  },
};

export const searchPage = {
  title: ([query]) => (query ? `Search: ${query}` : 'Search'),
  render([query = '']) {
    const words = normalize(query).split(' ').filter(Boolean);
    const hit = (text) => words.every((word) => normalize(text).includes(word));
    const tracks = library.search(query);
    const albums = library.albums().filter((a) => hit(`${a.title} ${a.artist}`)).slice(0, 12);
    const artists = library.artists().filter((a) => hit(a.name)).slice(0, 12);
    const lists = playlists.all().filter((p) => hit(p.name)).slice(0, 12);
    if (!words.length) return pageHead('Search', 'Type above to search songs, albums, artists and playlists.');
    if (!tracks.length && !albums.length && !artists.length && !lists.length) {
      return emptyState({ iconName: 'search', title: `No results for \u201c${query}\u201d`, message: 'Check the spelling, or try fewer words. Search covers titles, artists, albums and genres in your library.' });
    }
    return [
      pageHead(`Results for \u201c${query}\u201d`, plural(tracks.length, 'song')),
      tracks.length ? trackList(tracks, { key: 'search', source: { label: `Search: ${query}`, href: `#/search/${encodeURIComponent(query)}` } }) : '',
      albums.length ? section('Albums', shelf(albums.map(albumCard))) : '',
      artists.length ? section('Artists', shelf(artists.map(artistCard))) : '',
      lists.length ? section('Playlists', shelf(lists.map(playlistCard))) : '',
    ].join('');
  },
};
