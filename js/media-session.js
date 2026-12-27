/** Hardware media keys, lock screen controls and system "now playing" information. */
import { artUrl } from './artwork.js';
import { engine } from './audio-engine.js';

export function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const session = navigator.mediaSession;

  const handlers = {
    play: () => engine.play(),
    pause: () => engine.pause(),
    previoustrack: () => engine.previous(),
    nexttrack: () => engine.next(),
    seekbackward: ({ seekOffset }) => engine.seekBy(-(seekOffset || 10)),
    seekforward: ({ seekOffset }) => engine.seekBy(seekOffset || 10),
    seekto: ({ seekTime }) => engine.seek(seekTime),
    stop: () => engine.pause(),
  };
  for (const [action, handler] of Object.entries(handlers)) {
    try { session.setActionHandler(action, handler); } catch { /* not every browser knows every action */ }
  }

  engine.on('track', async () => {
    const { track } = engine;
    if (!track) { session.metadata = null; return; }
    const url = track.artId ? await artUrl(track.artId, 'full').catch(() => null) : null;
    if (engine.track?.id !== track.id) return;
    session.metadata = new MediaMetadata({
      title: track.title, artist: track.artist, album: track.album,
      artwork: url ? [{ src: new URL(url, location.href).href }] : [],
    });
  });

  engine.on('status', () => { session.playbackState = engine.track ? (engine.isPlaying ? 'playing' : 'paused') : 'none'; });

  engine.on('time', () => {
    const { position, duration } = engine;
    if (!session.setPositionState || !(duration > 0)) return;
    try { session.setPositionState({ duration, position: Math.min(position, duration), playbackRate: 1 }); } catch { /* transient while loading */ }
  });
}
