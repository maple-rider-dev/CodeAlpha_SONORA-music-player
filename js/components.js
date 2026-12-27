/** HTML templates shared by the views. All user-provided text is escaped here. */
import { artImg } from './artwork.js';
import { engine } from './audio-engine.js';
import { UNKNOWN_ALBUM, UNKNOWN_ARTIST } from './library.js';
import { playlists } from './playlist.js';
import { esc, formatRelativeDate, formatTime, icon, plural } from './utils.js';

export const href = {
  album: (key) => `#/album/${encodeURIComponent(key)}`,
  artist: (key) => `#/artist/${encodeURIComponent(key)}`,
  playlist: (id) => `#/playlist/${id}`,
  mix: (id) => `#/mix/${encodeURIComponent(id)}`,
};

/* ------------------------------------------------------------ Track lists */

const CHUNK = 120;

/**
 * Lists currently on screen. A row only knows its position; the registry knows the whole
 * list, so pressing play on one song queues everything around it.
 */
const registry = new Map();
export const getList = (key) => registry.get(key);
export const clearLists = () => registry.clear();

const bars = '<span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>';
const link = (url, text) => `<a href="${esc(url)}">${esc(text)}</a>`;

function trackRow(item, index, options) {
  // Playlist entries may point at a song that is no longer in the library.
  const entry = options.entries ? item : { track: item, playable: item.available };
  const track = entry.track ?? { ...entry.ref, id: '', artSeed: `${entry.ref.artist}${entry.ref.title}`, artId: null };
  const inLibrary = Boolean(entry.track);
  const current = inLibrary && engine.track?.id === track.id;
  const number = options.album ? track.trackNo ?? index + 1 : index + 1;
  const artist = track.artist || UNKNOWN_ARTIST;
  const album = track.album || UNKNOWN_ALBUM;
  const state = [current && 'is-current', current && engine.isPlaying && 'is-playing', !entry.playable && 'is-unavailable'].filter(Boolean).join(' ');

  return `<li class="track ${state}" data-track-id="${esc(track.id)}" data-index="${index}" ${entry.uid ? `data-entry="${entry.uid}"` : ''}>
    ${options.reorder ? `<button class="grip" type="button" data-grip aria-label="Reorder ${esc(track.title)}. Use the up and down arrow keys." data-tip="Drag to reorder">${icon('grip')}</button>` : ''}
    <button class="track__play" type="button" data-action="play-row" aria-label="Play ${esc(track.title)} by ${esc(artist)}">
      <span class="track__number">${number}</span>${bars}${icon('play', 'icon--play')}${icon('pause', 'icon--pause')}
    </button>
    <div class="track__main">
      ${options.album ? '' : artImg(track)}
      <div class="track__text">
        <div class="track__title" title="${esc(track.title)}">${esc(track.title)}${entry.playable ? '' : ' <span class="badge badge--warn">Unavailable</span>'}</div>
        <div class="track__sub">${inLibrary ? link(href.artist(track.artistKey), artist) : esc(artist)}${track.source === 'demo' ? '<span class="badge">Demo</span>' : ''}</div>
      </div>
    </div>
    <div class="track__album">${inLibrary ? link(href.album(track.albumKey), album) : esc(album)}</div>
    <div class="track__added">${esc(options.showPlayed ? formatRelativeDate(track.lastPlayedAt) : options.album ? track.format ?? '' : formatRelativeDate(track.addedAt))}</div>
    ${inLibrary ? favoriteButton(track, 'track__fav') : '<span></span>'}
    <span class="track__time">${formatTime(track.duration ?? 0)}</span>
    <button class="icon-btn" type="button" data-action="row-menu" aria-haspopup="menu" aria-label="More options for ${esc(track.title)}">${icon('more')}</button>
  </li>`;
}

export const favoriteButton = (track, className = '') =>
  `<button class="icon-btn ${className} ${track.favorite ? 'is-on' : ''}" type="button" data-action="favorite" data-fav="${esc(track.id)}" aria-pressed="${track.favorite}" aria-label="Favorite ${esc(track.title)}">${icon(track.favorite ? 'heart-fill' : 'heart')}</button>`;

/**
 * @param {object[]} items tracks, or playlist entries when `entries` is set
 * @param {{ key: string, source: object, entries?: boolean, reorder?: boolean, compact?: boolean,
 *           album?: boolean, showPlayed?: boolean, playlistId?: string }} options
 */
export function trackList(items, options) {
  registry.set(options.key, { items, options, rendered: Math.min(CHUNK, items.length) });
  const classes = ['tracks', options.compact && 'tracks--compact', options.reorder && 'tracks--reorder', options.album && 'tracks--album'].filter(Boolean).join(' ');
  const third = options.showPlayed ? 'Played' : options.album ? 'Format' : 'Added';
  const head = options.compact ? '' : `<div class="tracks__head" aria-hidden="true">${options.reorder ? '<span></span>' : ''}<span>#</span><span>Title</span><span class="track__album">Album</span><span class="track__added">${third}</span><span></span><span class="track__time">Time</span><span></span></div>`;
  return `<div class="${classes}">${head}<ol data-list="${esc(options.key)}" aria-label="${esc(options.source.label)}">${items.slice(0, CHUNK).map((item, i) => trackRow(item, i, options)).join('')}</ol>${
    items.length > CHUNK ? `<div data-more="${esc(options.key)}" style="height:1px"></div>` : ''}</div>`;
}

/** Render the next rows of a long list. Returns the new <li> elements. */
export function appendChunk(sentinel) {
  const list = registry.get(sentinel.dataset.more);
  const container = sentinel.previousElementSibling;
  if (!list || !container) return false;
  const next = list.items.slice(list.rendered, list.rendered + CHUNK);
  container.insertAdjacentHTML('beforeend', next.map((item, i) => trackRow(item, list.rendered + i, list.options)).join(''));
  list.rendered += next.length;
  if (list.rendered >= list.items.length) { sentinel.remove(); return false; }
  return true;
}

/* ------------------------------------------------------------------ Cards */

export const playSourceButton = (key, label, className = '') => {
  const playing = engine.source?.key === key && engine.isPlaying;
  return `<button class="play-btn ${className} ${playing ? 'is-playing' : ''}" type="button" data-action="play-source" data-play-source="${esc(key)}" aria-label="Play ${esc(label)}">${icon('play')}${icon('pause')}</button>`;
};

export const albumCard = (album) => `<article class="card">
  <div class="card__art"><div class="card__cover">${artImg(album)}</div>${playSourceButton(`album:${album.key}`, album.title)}</div>
  <a class="card__title" href="${href.album(album.key)}">${esc(album.title)}</a>
  <p class="card__meta">${esc(album.artist)}</p>
</article>`;

export const artistCard = (artist) => `<article class="card card--round">
  <div class="card__art"><div class="card__cover">${artImg(artist)}</div></div>
  <a class="card__title" href="${href.artist(artist.key)}">${esc(artist.name)}</a>
  <p class="card__meta">${plural(artist.tracks.length, 'song')}</p>
</article>`;

export function mosaic(covers) {
  if (!covers.length) return `<div class="mosaic mosaic--empty">${icon('playlist')}</div>`;
  const shown = covers.length === 4 ? covers : covers.slice(0, 1);
  return `<div class="mosaic ${shown.length === 1 ? 'mosaic--single' : ''}">${shown.map((cover) => artImg(cover)).join('')}</div>`;
}

export function playlistCard(list) {
  const { count, missing } = playlists.summary(list.id);
  return `<article class="card">
    <div class="card__art"><div class="card__cover">${mosaic(playlists.covers(list.id))}</div>${count > missing ? playSourceButton(`playlist:${list.id}`, list.name) : ''}</div>
    <a class="card__title" href="${href.playlist(list.id)}">${esc(list.name)}</a>
    <p class="card__meta">${plural(count, 'song')}${missing ? `, ${missing} unavailable` : ''}</p>
  </article>`;
}

export const mixCard = (mix) => `<article class="card">
  <div class="card__art"><div class="card__cover">${mosaic(mix.covers)}</div>${playSourceButton(`mix:${mix.id}`, mix.title)}</div>
  <a class="card__title" href="${href.mix(mix.id)}">${esc(mix.title)}</a>
  <p class="card__meta">${esc(mix.meta)}</p>
</article>`;

export const songCard = (track, key) => `<article class="card ${track.available ? '' : 'is-unavailable'}" data-track-id="${esc(track.id)}">
  <div class="card__art"><div class="card__cover">${artImg(track)}</div></div>
  <button class="card__title" type="button" data-action="play-card" data-list-key="${esc(key)}" data-track-id="${esc(track.id)}" aria-label="Play ${esc(track.title)} by ${esc(track.artist)}" style="width:100%">${esc(track.title)}</button>
  <p class="card__meta">${esc(track.artist)}</p>
</article>`;

export const songTile = (track, key) => `<div class="tile ${engine.track?.id === track.id ? 'is-current' : ''}" data-track-id="${esc(track.id)}">
  ${artImg(track)}
  <button class="tile__text" type="button" data-action="play-card" data-list-key="${esc(key)}" data-track-id="${esc(track.id)}" aria-label="Play ${esc(track.title)} by ${esc(track.artist)}"><strong>${esc(track.title)}</strong><span>${esc(track.artist)}</span></button>
</div>`;

/** Make a list playable without rendering rows (used by cards and tiles). */
export function registerList(key, items, source) {
  registry.set(key, { items, options: { key, source }, rendered: items.length });
  return key;
}

/* --------------------------------------------------------------- Sections */

export const section = (title, content, { note = '', url = '', linkText = 'See all' } = {}) => `<section class="section">
  <div class="section__head"><div><h2>${esc(title)}</h2>${note ? `<p>${esc(note)}</p>` : ''}</div>${url ? `<a href="${url}" aria-label="${esc(linkText)}: ${esc(title)}">${esc(linkText)}</a>` : ''}</div>
  ${content}
</section>`;

export const shelf = (cards) => `<div class="shelf">${cards.join('')}</div>`;
export const grid = (cards) => `<div class="grid">${cards.join('')}</div>`;

export const pageHead = (title, description, actions = '') => `<header class="page-head"><div><h1>${esc(title)}</h1>${description ? `<p>${esc(description)}</p>` : ''}</div>${actions ? `<div class="page-head__actions">${actions}</div>` : ''}</header>`;

export const emptyState = ({ iconName, title, message, actions = '', inline = false }) => `<div class="empty ${inline ? 'empty--inline' : ''}">${icon(iconName)}<h2>${esc(title)}</h2><p>${esc(message)}</p>${actions ? `<div class="empty__actions">${actions}</div>` : ''}</div>`;

export const importButton = (className = 'btn--primary') => `<a class="btn ${className}" href="#/import">${icon('import')}Import music</a>`;
