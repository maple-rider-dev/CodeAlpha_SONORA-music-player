/** Global keyboard shortcuts. They step aside for text fields, open menus and dialogs. */
import { engine } from './audio-engine.js';
import { library } from './library.js';
import { closeNowPlaying, closeOverlays, isNowPlayingOpen } from './player-ui.js';
import { $ } from './utils.js';

const SEEK_STEP = 5;
const VOLUME_STEP = 0.05;

const isTyping = (el) => Boolean(el?.closest?.('input:not([type=range]):not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable="true"]'));

const KEYS = {
  ArrowLeft: () => engine.seekBy(-SEEK_STEP),
  ArrowRight: () => engine.seekBy(SEEK_STEP),
  ArrowUp: () => engine.setVolume(Math.round((engine.volume + VOLUME_STEP) * 100) / 100),
  ArrowDown: () => engine.setVolume(Math.round((engine.volume - VOLUME_STEP) * 100) / 100),
  n: () => engine.next(),
  p: () => engine.previous(),
  m: () => engine.toggleMute(),
  f: () => { if (engine.track) library.toggleFavorite(engine.track.id).catch(console.error); },
  '/': () => { if (!isNowPlayingOpen()) $('#search').focus(); },
};

export function setupShortcuts() {
  // Space should press a button reached with Tab, but toggle playback after a mouse click on one.
  let keyboardFocus = false;
  addEventListener('pointerdown', () => { keyboardFocus = false; }, true);
  addEventListener('keydown', (event) => { if (event.key === 'Tab') keyboardFocus = true; }, true);
  // Firefox activates buttons on keyup, so the matching keyup must be cancelled as well.
  let swallowKeyup = false;
  addEventListener('keyup', (event) => { if (event.key === ' ' && swallowKeyup) { event.preventDefault(); swallowKeyup = false; } }, true);

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if ($('#dialog').open || !$('#menu').hidden) return;
    const { target } = event;

    if (event.key === 'Escape') {
      if (target === $('#search')) { target.value = ''; target.dispatchEvent(new Event('input', { bubbles: true })); target.blur(); }
      else if (isNowPlayingOpen()) closeNowPlaying();
      else closeOverlays();
      return;
    }
    if (isTyping(target)) return;

    if (event.key === ' ') {
      if (keyboardFocus && target.closest('button, a, input, summary')) return;
      event.preventDefault();
      swallowKeyup = true;
      if (!event.repeat) engine.toggle();
      return;
    }
    // Arrow keys already have a job on sliders and radio groups.
    if (event.key.startsWith('Arrow') && target.matches('input')) return;
    const run = KEYS[event.key] ?? (event.shiftKey ? undefined : KEYS[event.key.toLowerCase()]);
    if (!run) return;
    event.preventDefault();
    run();
  });
}
