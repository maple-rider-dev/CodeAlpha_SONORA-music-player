/** Hash router: maps `#/route/param` to a view, renders it and manages focus, title and scroll. */
import { hydrateArt } from './artwork.js';
import { appendChunk, clearLists } from './components.js';
import { discover, mixPage } from './views/discover.js';
import home from './views/home.js';
import { importPage } from './views/import.js';
import { albumPage, albumsPage, artistPage, artistsPage, favoritesPage, libraryPage, recentPage, searchPage } from './views/library.js';
import { playlistPage, playlistsPage } from './views/playlists.js';
import { settingsPage } from './views/settings.js';
import { transition } from './transitions.js';
import { $, $$ } from './utils.js';

const ROUTES = {
  home, discover, mix: mixPage, library: libraryPage, recent: recentPage, favorites: favoritesPage, albums: albumsPage, album: albumPage,
  artists: artistsPage, artist: artistPage, playlists: playlistsPage, playlist: playlistPage, search: searchPage, import: importPage, settings: settingsPage,
};
const NAV_PARENT = { album: 'albums', artist: 'artists', playlist: 'playlists', mix: 'discover', search: 'library' };

const scrollPositions = new Map();
let current = null; // { name, params, hash }
let refreshFrame = 0;
let chunkObserver;

function parse(hash) {
  const [name = 'home', ...rest] = hash.replace(/^#\/?/, '').split('/');
  const params = rest.map((part) => { try { return decodeURIComponent(part); } catch { return part; } });
  return ROUTES[name] ? { name, params, hash } : { name: 'home', params: [], hash: '#/home' };
}

function draw({ entering }) {
  const { name, params } = current;
  const route = ROUTES[name];
  const old = $('#view');
  // A fresh node drops every listener the previous view attached.
  const view = old.cloneNode(false);
  view.className = `view${entering ? ' is-entering' : ''}`;
  clearLists();
  view.innerHTML = route.render(params);
  old.replaceWith(view);
  hydrateArt(view);
  Promise.resolve(route.mounted?.(view, params)).catch(console.error);

  chunkObserver?.disconnect();
  chunkObserver = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      const more = appendChunk(target);
      hydrateArt(view);
      chunkObserver.unobserve(target);
      if (more) chunkObserver.observe(target); // observing again re-fires if it is still in range
    }
  }, { root: $('#main'), rootMargin: '900px' });
  $$('[data-more]', view).forEach((el) => chunkObserver.observe(el));

  document.title = `${route.title(params)} | SONORA`;
  const active = NAV_PARENT[name] ?? name;
  for (const link of $$('[data-nav]')) {
    if (link.dataset.nav === active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.dispatchEvent(new CustomEvent('view:rendered', { detail: { name, params } }));
}

const decode = (hash) => { try { return decodeURIComponent(hash); } catch { return hash; } };

/** The cover that stands for `hash` on this screen: a detail page's own, or the card linking to it. */
function coverFor(hash, isDetailPage) {
  if (isDetailPage) return $('#view .detail__cover > .art, #view .detail__cover > .mosaic');
  const link = $$('#view .card__title[href]').find((el) => decode(el.getAttribute('href')) === decode(hash));
  const cover = link?.closest('.card').querySelector('.card__cover').firstElementChild;
  const box = cover?.getBoundingClientRect();
  return box && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth ? cover : null;
}

const isDetail = (name) => ['album', 'artist', 'playlist', 'mix'].includes(name);

function navigate({ restoreScroll }) {
  const main = $('#main');
  if (current) scrollPositions.set(current.hash, main.scrollTop);
  const next = parse(location.hash);
  const stayingInSearch = current?.name === 'search' && next.name === 'search';
  const previous = current;
  current = next;
  const update = () => {
    draw({ entering: !stayingInSearch });
    main.scrollTop = restoreScroll ? scrollPositions.get(current.hash) ?? 0 : 0;
    // Move screen reader and keyboard focus to the new page, unless the user is typing a search.
    if (document.activeElement !== $('#search')) main.focus({ preventScroll: true });
  };
  if (!previous || next.name === 'search') { update(); return; }

  // Opening a card grows its cover into the page header; going back shrinks it into the card.
  const opening = isDetail(next.name);
  const from = opening ? coverFor(next.hash, false) : isDetail(previous.name) ? coverFor(previous.hash, true) : null;
  transition('page', () => {
    update();
    return from && current === next ? coverFor(opening ? next.hash : previous.hash, opening) : null;
  }, { from });
}

export const currentRoute = () => current;

/** Re-render the current view after a data change, keeping scroll and focus where they were. */
export function refreshView() {
  if (refreshFrame || !current) return;
  refreshFrame = setTimeout(() => {
    refreshFrame = 0;
    const main = $('#main');
    const { scrollTop } = main;
    const focused = document.activeElement?.closest?.('#view [data-action]');
    const row = focused?.closest('[data-track-id]')?.dataset.trackId;
    const { action, id } = focused?.dataset ?? {};
    draw({ entering: false });
    main.scrollTop = scrollTop;
    if (focused) {
      const match = $$(`#view [data-action="${CSS.escape(action)}"]`).find((el) => el.dataset.id === id && el.closest('[data-track-id]')?.dataset.trackId === row);
      (match ?? main).focus({ preventScroll: true });
    }
  }, 16);
}

export function startRouter() {
  let viaLink = false;
  document.addEventListener('click', (event) => { if (event.target.closest('a[href^="#/"]')) viaLink = true; }, true);
  addEventListener('hashchange', () => {
    navigate({ restoreScroll: !viaLink }); // Back and Forward return to the old position
    viaLink = false;
  });
  if (!location.hash.startsWith('#/')) history.replaceState(null, '', '#/home');
  navigate({ restoreScroll: false });
}
