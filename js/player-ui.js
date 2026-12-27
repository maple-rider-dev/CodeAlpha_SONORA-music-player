/**
 * Everything on screen that mirrors the engine: dock, queue panel, Now Playing and the
 * "currently playing" markers inside views. The engine is the only source of truth; these
 * functions read it and never keep playback state of their own.
 */
import { artColor, artImg, artUrl, hydrateArt, placeholder, setArt } from './artwork.js';
import { engine } from './audio-engine.js';
import { href } from './components.js';
import { library } from './library.js';
import { prefs } from './storage.js';
import { transition } from './transitions.js';
import { makeSortable, syncRange } from './ui.js';
import { $, $$, esc, formatDuration, formatTime, icon } from './utils.js';
import { Visualizer } from './visualizer.js';
import { WaveformSeek, getPeaks } from './waveform.js';

const WIDE = matchMedia('(min-width: 1280px)');
const PHONE = matchMedia('(max-width: 767px)');
const QUEUE_ROWS = 100;

let waves = [];
let visualizer;
let shownTrackKey = null;

/* --------------------------------------------------------------- Transport */

const transportMarkup = `
  <button class="icon-btn" type="button" data-action="toggle-shuffle" data-tip="Shuffle" aria-label="Shuffle">${icon('shuffle')}</button>
  <button class="icon-btn" type="button" data-action="previous" data-tip="Previous (P)" aria-label="Previous song">${icon('prev')}</button>
  <button class="play-btn" type="button" data-action="toggle-play" aria-label="Play">${icon('play')}</button>
  <button class="icon-btn" type="button" data-action="next" data-tip="Next (N)" aria-label="Next song">${icon('next')}</button>
  <button class="icon-btn" type="button" data-action="cycle-repeat" data-tip="Repeat" aria-label="Repeat">${icon('repeat')}</button>`;

function renderStatus() {
  const loading = engine.status === 'loading' && engine.isPlaying;
  for (const button of $$('[data-action="toggle-play"]')) {
    button.disabled = !engine.currentEntry;
    button.setAttribute('aria-label', engine.isPlaying ? 'Pause' : 'Play');
    button.setAttribute('aria-busy', String(loading));
    button.innerHTML = loading ? '<span class="spinner"></span>' : icon(engine.isPlaying ? 'pause' : 'play');
  }
  $('#np').classList.toggle('is-playing', engine.isPlaying);
  syncPlayingMarkers();
}

function renderModes() {
  const repeatLabel = { off: 'Repeat is off', all: 'Repeating the list', one: 'Repeating this song' }[engine.repeat];
  for (const button of $$('.transport [data-action="toggle-shuffle"]')) {
    button.classList.toggle('is-on', engine.shuffle);
    button.setAttribute('aria-pressed', String(engine.shuffle));
    button.dataset.tip = engine.shuffle ? 'Shuffle is on' : 'Shuffle';
  }
  for (const button of $$('.transport [data-action="cycle-repeat"]')) {
    button.classList.toggle('is-on', engine.repeat !== 'off');
    button.setAttribute('aria-label', repeatLabel);
    button.dataset.tip = repeatLabel;
    button.innerHTML = icon(engine.repeat === 'one' ? 'repeat-one' : 'repeat');
  }
  for (const button of $$('.switch[data-pref="shuffle"]')) button.setAttribute('aria-checked', String(engine.shuffle));
  renderEnds();
}

function renderEnds() {
  $$('.transport [data-action="next"]').forEach((button) => { button.disabled = !engine.hasNext; });
  $$('.transport [data-action="previous"]').forEach((button) => { button.disabled = !engine.currentEntry; });
}

function renderVolume() {
  const percent = engine.muted ? 0 : Math.round(engine.volume * 100);
  $$('[data-volume]').forEach((input) => syncRange(input, percent));
  for (const button of $$('[data-mute]')) {
    button.innerHTML = icon(percent === 0 ? 'mute' : percent < 50 ? 'volume-low' : 'volume');
    button.setAttribute('aria-label', engine.muted ? 'Unmute' : 'Mute');
    button.dataset.tip = engine.muted ? 'Unmute' : 'Mute';
  }
}

function renderTime() {
  const { position, duration } = engine;
  waves.forEach((wave) => wave.setTime(position, duration));
  $$('[data-time-current]').forEach((el) => { el.textContent = formatTime(position); });
  $$('[data-time-total]').forEach((el) => { el.textContent = formatTime(duration); });
}

/* ------------------------------------------------------------- Track change */

export function renderFavoriteState() {
  const { track } = engine;
  for (const button of $$('[data-fav-current]')) {
    button.disabled = !track;
    button.classList.toggle('is-on', Boolean(track?.favorite));
    button.innerHTML = icon(track?.favorite ? 'heart-fill' : 'heart');
    button.setAttribute('aria-pressed', String(Boolean(track?.favorite)));
  }
}

async function renderTrack() {
  const { track } = engine;
  $('#dock').classList.toggle('is-empty', !track);
  $('#dock-title').textContent = track?.title ?? 'Nothing playing';
  const artist = $('#dock-artist');
  artist.textContent = track?.artist ?? 'Pick a song to start';
  if (track) artist.href = href.artist(track.artistKey);
  else artist.removeAttribute('href');
  renderFavoriteState();
  renderEnds();
  if (!track) closeNowPlaying();

  const key = engine.currentEntry?.uid ?? null;
  if (key !== shownTrackKey || !track) {
    shownTrackKey = key;
    waves.forEach((wave) => wave.setPeaks(null));
    if (track) loadPeaks(track, key);
  }
  if (track) {
    setArt($('#dock-art'), track);
    setArt($('#np-art'), track, 'full');
    $('#np-title').textContent = track.title;
    $('#np-artist').innerHTML = `<a href="${href.artist(track.artistKey)}">${esc(track.artist)}</a>, <a href="${href.album(track.albumKey)}">${esc(track.album)}</a>`;
    $('#np-source').textContent = engine.source?.label ? `Playing from ${engine.source.label}` : '';
  } else {
    $('#dock-art').src = placeholder('sonora').url;
  }

  const color = await artColor(track ?? { artSeed: 'sonora' });
  if (engine.track?.id !== track?.id) return;
  document.body.style.setProperty('--ambient', `rgb(${color.join(' ')})`);
  if (visualizer) visualizer.color = color;
  if (track) $('#np-backdrop').src = (track.artId && await artUrl(track.artId)) || placeholder(track.artSeed).url;
}

async function loadPeaks(track, key) {
  try {
    const peaks = await getPeaks(track);
    if (shownTrackKey === key) waves.forEach((wave) => wave.setPeaks(peaks));
  } catch (error) {
    console.warn('No waveform for this file; showing a plain seek bar.', error);
  }
}

/** Mark the playing song and list wherever they appear in the current view. */
export function syncPlayingMarkers() {
  const id = engine.track?.id;
  const { isPlaying } = engine;
  for (const row of $$('#view [data-track-id].track, #view .tile')) {
    const current = Boolean(id) && row.dataset.trackId === id;
    row.classList.toggle('is-current', current);
    row.classList.toggle('is-playing', current && isPlaying);
    const button = $('.track__play', row);
    if (button) {
      const label = button.getAttribute('aria-label').replace(/^(Play|Pause)/, current && isPlaying ? 'Pause' : 'Play');
      button.setAttribute('aria-label', label);
    }
  }
  const hero = $('#view [data-action="resume"]');
  if (hero) {
    const active = hero.dataset.trackId === id;
    hero.innerHTML = `${icon(active && isPlaying ? 'pause' : 'play')}<span>${active && isPlaying ? 'Pause' : active && engine.position > 1 ? 'Resume' : 'Play'}</span>`;
    $('#view [data-hero-state]').textContent = active && isPlaying ? 'Now playing.' : 'Pick up where you left off.';
  }
  for (const button of $$('#view [data-play-source]')) {
    const active = engine.source?.key === button.dataset.playSource && isPlaying;
    button.classList.toggle('is-playing', active);
    button.setAttribute('aria-label', button.getAttribute('aria-label').replace(/^(Play|Pause)/, active ? 'Pause' : 'Play'));
  }
}

/* ------------------------------------------------------------------- Queue */

const queueItem = (entry, { removable }) => {
  const track = library.get(entry.trackId);
  if (!track) return '';
  return `<li class="queue-item" data-entry="${entry.uid}">
    ${removable ? `<button class="grip" type="button" data-grip aria-label="Reorder ${esc(track.title)}. Use the up and down arrow keys.">${icon('grip')}</button>` : ''}
    <button class="queue-item__main" type="button" data-action="queue-jump" data-entry="${entry.uid}" aria-label="Play ${esc(track.title)} by ${esc(track.artist)}">${artImg(track)}<span><strong>${esc(track.title)}</strong><small>${esc(track.artist)}</small></span></button>
    ${removable ? `<button class="icon-btn" type="button" data-action="queue-remove" data-entry="${entry.uid}" aria-label="Remove ${esc(track.title)} from the queue">${icon('close')}</button>` : ''}
  </li>`;
};

export function renderQueue() {
  const panel = $('#queue');
  const { track, upcoming, source } = engine;
  if (!panel.hidden) {
    const { scrollTop } = panel;
    const sourceText = source?.label ? (source.href ? `<a href="${esc(source.href)}">${esc(source.label)}</a>` : esc(source.label)) : 'Queue';
    const facts = track ? [
      ['From', sourceText],
      ['Format', esc([track.format, track.sampleRate && `${track.sampleRate / 1000} kHz`, track.bitrate && `${track.bitrate} kbps`].filter(Boolean).join(', '))],
      track.genre && ['Genre', esc(track.genre)],
      track.year && ['Year', track.year],
    ].filter(Boolean) : [];
    const remaining = upcoming.reduce((sum, entry) => sum + (library.get(entry.trackId)?.duration ?? 0), 0);
    panel.innerHTML = `<div class="queue__head"><h2>Now playing</h2><button class="icon-btn" type="button" data-action="toggle-queue" aria-label="Close queue">${icon('close')}</button></div>
      ${track ? `<div class="queue__now">${artImg(track, { size: 'full' })}<h3>${esc(track.title)}</h3><p><a href="${href.artist(track.artistKey)}">${esc(track.artist)}</a>, <a href="${href.album(track.albumKey)}">${esc(track.album)}</a></p>
        <dl class="queue__facts">${facts.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join('')}</dl></div>
        <div class="queue__sub"><h3>Next up</h3>${upcoming.length ? '<div><button type="button" data-action="queue-save">Save</button><button type="button" data-action="queue-clear">Clear</button></div>' : ''}</div>
        ${upcoming.length ? `<ol id="queue-list">${upcoming.slice(0, QUEUE_ROWS).map((entry) => queueItem(entry, { removable: true })).join('')}</ol><p class="queue__empty" style="margin-top:12px">${upcoming.length > QUEUE_ROWS ? `and ${upcoming.length - QUEUE_ROWS} more, ` : ''}${formatDuration(remaining)} left</p>`
    : `<p class="queue__empty">${engine.repeat === 'off' ? 'This is the last song in the queue.' : 'The queue starts again after this song.'}</p>`}`
    : '<p class="queue__empty">Play a song, album or playlist and its queue appears here.</p>'}`;
    hydrateArt(panel);
    const list = $('#queue-list', panel);
    if (list) makeSortable(list, (from, to) => engine.moveUpcoming(from, to));
    panel.scrollTop = scrollTop;
  }
  if (!$('#np').hidden) {
    const next = upcoming.slice(0, 3);
    $('.np__queue').hidden = !next.length;
    $('#np-queue').innerHTML = next.map((entry) => queueItem(entry, { removable: false })).join('');
    hydrateArt($('#np-queue'));
  }
  renderEnds();
}

export function setQueueOpen(open, { remember = true } = {}) {
  const panel = $('#queue');
  panel.hidden = !open;
  if (!WIDE.matches) $('#scrim').hidden = !open;
  for (const button of [$('#queue-toggle'), $('#queue-toggle-top')]) {
    button.setAttribute('aria-expanded', String(open));
    button.classList.toggle('is-on', open);
  }
  if (open) {
    renderQueue();
    if (!WIDE.matches) $('[data-action="toggle-queue"]', panel).focus();
  }
  if (remember && WIDE.matches) prefs.set('queueOpen', open);
}

export const isQueueOpen = () => !$('#queue').hidden;

export function setSidebarOpen(open) {
  $('#sidebar').classList.toggle('is-open', open);
  $('#scrim').hidden = !open;
  if (open) $('#sidebar a').focus();
}

/** Close whichever temporary panel is open. Returns true if there was one. */
export function closeOverlays() {
  if ($('#sidebar').classList.contains('is-open')) {
    setSidebarOpen(false);
    $('[data-action="open-sidebar"]').focus();
    return true;
  }
  if (!WIDE.matches && isQueueOpen()) {
    setQueueOpen(false, { remember: false });
    (PHONE.matches ? $('#queue-toggle-top') : $('#queue-toggle')).focus();
    return true;
  }
  return false;
}

/* ------------------------------------------------------------- Now Playing */

let returnFocus = null;
let npOpen = false; // the intent; the screen itself follows after a transition frame

const dockArt = () => ($('#dock-art').offsetParent ? $('#dock-art') : null);

export function openNowPlaying() {
  const np = $('#np');
  if (npOpen || !engine.track) return;
  npOpen = true;
  returnFocus = document.activeElement;
  if (prefs.get('visualizer')) engine.getAnalyser(); // opening this screen is the user gesture Web Audio needs
  transition('player', () => {
    if (!npOpen) return null;
    np.hidden = false;
    $('#app').inert = true;
    np.focus();
    renderQueue();
    renderTime();
    if (prefs.get('visualizer')) visualizer.start();
    return $('#np-art');
  }, { name: 'now-art', from: dockArt() });
}

export function closeNowPlaying({ instant = false } = {}) {
  const np = $('#np');
  if (!npOpen) return;
  npOpen = false;
  $('#app').inert = false;
  returnFocus?.focus?.({ preventScroll: true });
  const hide = () => {
    if (npOpen) return null;
    np.hidden = true;
    visualizer.stop();
    return dockArt();
  };
  if (instant) hide();
  else transition('player', hide, { name: 'now-art', from: $('#np-art') });
}

export const isNowPlayingOpen = () => npOpen;

export function toggleNowPlaying() { if (isNowPlayingOpen()) closeNowPlaying(); else openNowPlaying(); }

/** Keep Tab inside the open screen, as a modal dialog must. */
function trapFocus(event) {
  if (event.key !== 'Tab') return;
  const items = $$('button:not(:disabled), a[href], input, [tabindex="0"]', $('#np')).filter((el) => el.offsetParent);
  const [first, last] = [items[0], items.at(-1)];
  if (event.shiftKey && (document.activeElement === first || document.activeElement === $('#np'))) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}

/* ------------------------------------------------------------------- Setup */

export function setupPlayerUi() {
  $('#dock-transport').innerHTML = transportMarkup;
  $('#np-transport').innerHTML = transportMarkup;
  waves = [
    new WaveformSeek($('#dock-wave'), { onSeek: (s) => engine.seek(s) }),
    new WaveformSeek($('#np-wave'), { onSeek: (s) => engine.seek(s), barWidth: 3, gap: 2 }),
  ];
  visualizer = new Visualizer($('#np-visualizer'));

  engine.on('track', renderTrack);
  engine.on('track', renderQueue);
  engine.on('status', renderStatus);
  engine.on('queue', renderQueue);
  engine.on('time', renderTime);
  engine.on('volume', renderVolume);
  engine.on('mode', renderModes);

  document.addEventListener('input', (event) => {
    if (event.target.matches('[data-volume]')) engine.setVolume(event.target.valueAsNumber / 100);
  });
  $('#np').addEventListener('keydown', trapFocus);
  $('#np').addEventListener('click', (event) => { if (event.target.closest('a[href^="#/"]')) closeNowPlaying({ instant: true }); });

  const applyQueueDefault = () => {
    $('#scrim').hidden = true;
    setQueueOpen(WIDE.matches && (prefs.get('queueOpen') ?? innerWidth >= 1440), { remember: false });
  };
  WIDE.addEventListener('change', applyQueueDefault);
  applyQueueDefault();

  renderTrack();
  renderStatus();
  renderModes();
  renderVolume();
  renderTime();
}

export { renderTrack as refreshTrack };
