/** Entry point: open storage, load the stores, wire modules together, show the first view. */
import { applyTheme, setupActions } from './actions.js';
import { engine } from './audio-engine.js';
import { mosaic } from './components.js';
import { hydrateArt } from './artwork.js';
import { library } from './library.js';
import { setupMediaSession } from './media-session.js';
import { refreshTrack, renderFavoriteState, renderQueue, setupPlayerUi, syncPlayingMarkers } from './player-ui.js';
import { playlists } from './playlist.js';
import { setupPointerLight } from './pointer-light.js';
import { currentRoute, refreshView, startRouter } from './router.js';
import { setupShortcuts } from './shortcuts.js';
import { prefs, storage } from './storage.js';
import { setupUi, toast } from './ui.js';
import { $, $$, esc, icon } from './utils.js';
import { refreshImportStatus, setupDropTarget } from './views/import.js';

function renderSidebarPlaylists() {
  const list = $('#sidebar-playlists');
  const { name, params } = currentRoute() ?? {};
  list.innerHTML = playlists.all().map((item) => `<li><a class="nav__item nav__item--playlist" href="#/playlist/${item.id}" ${name === 'playlist' && params[0] === item.id ? 'aria-current="page"' : ''}>${mosaic(playlists.covers(item.id))}<span>${esc(item.name)}</span></a></li>`).join('');
  hydrateArt(list);
}

/** Favorites change in place: re-rendering a whole list for one heart would be wasteful. */
function onFavorite({ id, favorite }) {
  for (const button of $$('[data-fav]')) {
    if (button.dataset.fav !== id) continue;
    button.classList.toggle('is-on', favorite);
    button.setAttribute('aria-pressed', String(favorite));
    button.innerHTML = icon(favorite ? 'heart-fill' : 'heart');
  }
  renderFavoriteState();
  if (['favorites', 'home'].includes(currentRoute().name)) refreshView();
}

function connect() {
  library.on('change', () => {
    engine.prune();
    refreshTrack();
    renderQueue();
    renderSidebarPlaylists();
    refreshView();
  });
  library.on('favorite', onFavorite);
  engine.on('track', () => { if (currentRoute()?.name === 'home') refreshView(); });
  playlists.on('change', () => { renderSidebarPlaylists(); if (currentRoute().name !== 'home') refreshView(); });

  let unsaved = 0;
  engine.on('listened', (seconds) => {
    unsaved += seconds;
    if (unsaved < 5) return;
    prefs.set('listenedSeconds', prefs.get('listenedSeconds') + unsaved);
    unsaved = 0;
  });
  engine.on('notice', ({ type, title, reason }) => {
    if (type === 'blocked') toast('Your browser blocked playback. Press play to start.');
    else toast(`\u201c${title}\u201d could not be played. ${reason}`, { type: 'error', duration: 6000 });
  });

  document.addEventListener('view:rendered', () => { renderSidebarPlaylists(); syncPlayingMarkers(); refreshImportStatus(); });
}

async function start() {
  await storage.open();
  await library.load();
  await playlists.load();

  setupUi();
  setupPlayerUi();
  setupActions();
  setupShortcuts();
  setupMediaSession();
  setupDropTarget();
  setupPointerLight();
  connect();
  engine.restore();

  $('#boot').remove();
  $('#app').hidden = false;
  startRouter();
  applyTheme();
  if (!storage.persistent) toast('This window blocks permanent storage. Music you import is lost when the tab closes.', { type: 'error', duration: 10000 });
}

start().catch((error) => {
  console.error(error);
  const boot = $('#boot');
  if (boot) boot.innerHTML = `<h1>SONORA could not start</h1><p>${esc(error.message)}</p><button class="btn btn--primary" type="button" onclick="location.reload()">Reload</button>`;
});
