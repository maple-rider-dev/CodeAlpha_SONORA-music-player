/**
 * Playback engine: one <audio> element, one queue, one source of truth.
 *
 * Every load gets a token. If the user skips again while a file is still loading, the older
 * load sees a stale token and stops, so two tracks can never fight over the element.
 *
 * Events: track, status, queue, time, volume, mode, notice, listened
 */
import { library } from './library.js';
import { prefs } from './storage.js';
import { Emitter, clamp, debounce, shuffled, uid } from './utils.js';

const RESTART_THRESHOLD = 3; // "previous" restarts the song after this many seconds

class AudioEngine extends Emitter {
  #audio = new Audio();

  #url = null;

  #token = 0;

  #failures = 0;

  #resumeAt = 0;

  #listened = 0;

  #lastTick = null;

  #counted = false;

  #wantsToPlay = false;

  #context = null;

  #analyser = null;

  #channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('sonora-playback') : null;

  /** Queue entries: { uid, trackId, order }. `order` is the unshuffled position. */
  queue = [];

  index = -1;

  source = null; // { label, href } of the list being played

  status = 'idle'; // idle | loading | playing | paused

  shuffle = prefs.get('shuffle');

  repeat = prefs.get('repeat'); // off | all | one

  volume = prefs.get('defaultVolume');

  muted = false;

  constructor() {
    super();
    const audio = this.#audio;
    audio.preload = 'auto';
    this.#applyVolume();

    audio.addEventListener('playing', () => this.#setStatus('playing'));
    audio.addEventListener('waiting', () => { if (this.#wantsToPlay && this.#url) this.#setStatus('loading'); });
    audio.addEventListener('pause', () => {
      if (!this.#url || audio.ended || this.status === 'loading') return;
      this.#setStatus('paused');
      this.#saveSession();
    });
    audio.addEventListener('timeupdate', () => this.#tick());
    audio.addEventListener('seeked', () => { this.#lastTick = null; this.emit('time'); });
    audio.addEventListener('ended', () => this.#onEnded());
    audio.addEventListener('error', () => {
      if (this.#url) this.#fail('This file could not be decoded.');
    });

    // Only one tab plays at a time.
    this.#channel?.addEventListener('message', () => this.pause());
    window.addEventListener('pagehide', () => this.#saveSession());
  }

  /* ------------------------------------------------------------------ Reads */

  get currentEntry() { return this.queue[this.index] ?? null; }

  get track() { return library.get(this.currentEntry?.trackId) ?? null; }

  get isPlaying() { return this.status === 'playing' || (this.status === 'loading' && this.#wantsToPlay); }

  get position() { return this.#url && this.#audio.readyState > 0 ? this.#audio.currentTime : this.#resumeAt; }

  get duration() {
    const value = this.#audio.duration;
    return this.#url && Number.isFinite(value) && value > 0 ? value : this.track?.duration ?? 0;
  }

  get upcoming() { return this.queue.slice(this.index + 1); }

  get hasNext() { return this.index + 1 < this.queue.length || (this.repeat !== 'off' && this.queue.length > 0); }

  /* -------------------------------------------------------- Starting playback */

  /** Play a list of track IDs from `start`. */
  playList(trackIds, start = 0, source = null, { shuffle } = {}) {
    if (!trackIds.length) return Promise.resolve();
    if (shuffle !== undefined && shuffle !== this.shuffle) {
      this.shuffle = shuffle;
      prefs.set('shuffle', shuffle);
      this.emit('mode');
    }
    const entries = trackIds.map((trackId, order) => ({ uid: uid(), trackId, order }));
    this.source = source;
    this.#failures = 0;
    if (this.shuffle) {
      const first = shuffle && start === 0 ? Math.floor(Math.random() * entries.length) : start;
      const [current] = entries.splice(first, 1);
      this.queue = [current, ...shuffled(entries)];
      this.index = 0;
    } else {
      this.queue = entries;
      this.index = clamp(start, 0, entries.length - 1);
    }
    this.emit('queue');
    return this.#load(true);
  }

  jumpTo(entryUid) {
    const index = this.queue.findIndex((entry) => entry.uid === entryUid);
    if (index < 0) return;
    this.index = index;
    this.#failures = 0;
    this.emit('queue');
    this.#load(true);
  }

  async #load(autoplay, position = 0) {
    this.#token += 1;
    const token = this.#token;
    this.#releaseSource();
    this.#wantsToPlay = autoplay;
    this.#resumeAt = position;
    this.#listened = 0;
    this.#counted = false;
    this.emit('track');
    this.#setStatus('loading');
    this.emit('time');

    const { track } = this;
    if (!track?.available) { this.#fail('Its audio file is not in this browser.'); return; }
    let audio;
    try {
      audio = await library.getAudio(track.id);
    } catch (error) {
      console.error(error);
    }
    if (token !== this.#token) return;
    if (!audio) { this.#fail('Its audio file is not in this browser.'); return; }

    this.#url = URL.createObjectURL(audio);
    this.#audio.src = this.#url;
    this.#audio.addEventListener('loadedmetadata', () => {
      if (token !== this.#token) return;
      if (this.#resumeAt > 0) this.#audio.currentTime = Math.min(this.#resumeAt, this.#audio.duration || Infinity);
      this.#resumeAt = 0;
      const real = this.#audio.duration;
      if (Number.isFinite(real) && Math.abs(real - track.duration) > 1) library.correctDuration(track.id, real).catch(console.error);
      this.emit('time');
    }, { once: true });

    if (this.#wantsToPlay) await this.#start(token);
    else this.#setStatus('paused');
  }

  async #start(token = this.#token) {
    this.#wantsToPlay = true;
    try {
      if (this.#context && this.#context.state !== 'running') this.#context.resume().catch(() => {});
      await this.#audio.play();
      if (token !== this.#token) return;
      this.#failures = 0;
      this.#channel?.postMessage('playing');
      this.#saveSession();
      const id = this.track?.id;
      if (id && this.#listened === 0) library.markStarted(id).catch(console.error);
    } catch (error) {
      if (token !== this.#token || error.name === 'AbortError') return;
      if (error.name === 'NotAllowedError') {
        this.#wantsToPlay = false;
        this.#setStatus('paused');
        this.emit('notice', { type: 'blocked' });
      }
      // Decoding problems also fire the element's error event, which handles them.
    }
  }

  /** Report a broken track, then move on if there is something else to play. */
  #fail(reason) {
    const entry = this.currentEntry;
    this.#token += 1;
    this.#releaseSource();
    this.#failures += 1;
    this.emit('notice', { type: 'error', title: library.get(entry?.trackId)?.title ?? 'This song', reason });
    const canAdvance = this.#wantsToPlay && this.index + 1 < this.queue.length && this.#failures < this.queue.length;
    this.#wantsToPlay = false;
    if (canAdvance) this.#advance(this.index + 1, true);
    else this.#setStatus('paused');
  }

  #releaseSource() {
    this.#lastTick = null;
    if (!this.#url) return;
    const url = this.#url;
    this.#url = null; // cleared first so the element events below are ignored
    this.#audio.pause();
    this.#audio.removeAttribute('src');
    this.#audio.load();
    URL.revokeObjectURL(url);
  }

  /* --------------------------------------------------------------- Transport */

  play() {
    if (!this.currentEntry) return;
    if (!this.#url) { if (this.status !== 'loading') this.#load(true, this.#resumeAt); else this.#wantsToPlay = true; return; }
    this.#start();
  }

  pause() {
    this.#wantsToPlay = false;
    if (this.#url) {
      this.#audio.pause();
      if (this.status === 'loading') this.#setStatus('paused');
    }
  }

  toggle() { if (this.isPlaying) this.pause(); else this.play(); }

  #advance(index, autoplay) {
    this.index = index;
    this.emit('queue');
    this.#load(autoplay);
  }

  next() {
    if (this.index + 1 < this.queue.length) this.#advance(this.index + 1, true);
    else if (this.repeat !== 'off' && this.queue.length) this.#wrap();
  }

  previous() {
    if (!this.currentEntry) return;
    if (this.position > RESTART_THRESHOLD || this.index === 0) {
      this.seek(0);
      return;
    }
    this.#advance(this.index - 1, true);
  }

  #wrap() {
    if (this.shuffle) this.queue = shuffled(this.queue);
    this.#advance(0, true);
  }

  #onEnded() {
    if (this.repeat === 'one') {
      this.#audio.currentTime = 0;
      this.#listened = 0;
      this.#counted = false;
      this.#start();
    } else if (prefs.get('autoplay') && this.hasNext) {
      this.next();
    } else {
      this.#wantsToPlay = false;
      this.#audio.currentTime = 0;
      this.#setStatus('paused');
    }
  }

  seek(seconds) {
    const target = clamp(seconds, 0, Math.max(0, this.duration - 0.05));
    if (this.#url && this.#audio.readyState > 0) this.#audio.currentTime = target;
    else this.#resumeAt = target;
    this.emit('time');
  }

  seekBy(delta) { if (this.currentEntry) this.seek(this.position + delta); }

  /** Accumulate real listening time, ignoring jumps caused by seeking. */
  #tick() {
    const now = this.#audio.currentTime;
    if (this.#lastTick !== null && !this.#audio.paused) {
      const delta = now - this.#lastTick;
      if (delta > 0 && delta < 2) {
        this.#listened += delta;
        this.emit('listened', delta);
        if (!this.#counted && this.#listened >= Math.min(30, this.duration / 2)) {
          this.#counted = true;
          if (this.track) library.countPlay(this.track.id).catch(console.error);
        }
      }
    }
    this.#lastTick = now;
    this.emit('time');
  }

  /* ------------------------------------------------------- Volume and modes */

  setVolume(value) {
    this.volume = clamp(value, 0, 1);
    this.muted = this.volume === 0;
    this.#applyVolume();
  }

  toggleMute() {
    if (this.volume === 0) this.volume = prefs.get('defaultVolume') || 0.5;
    this.muted = !this.muted;
    this.#applyVolume();
  }

  #applyVolume() {
    this.#audio.volume = this.volume ** 2; // perceived loudness is closer to quadratic than linear
    this.#audio.muted = this.muted;
    this.emit('volume');
  }

  toggleShuffle() {
    this.shuffle = !this.shuffle;
    prefs.set('shuffle', this.shuffle);
    const current = this.currentEntry;
    if (current) {
      if (this.shuffle) {
        this.queue = [current, ...shuffled(this.queue.filter((entry) => entry !== current))];
      } else {
        this.queue = [...this.queue].sort((a, b) => a.order - b.order);
      }
      this.index = this.queue.indexOf(current);
      this.emit('queue');
      this.#saveSession();
    }
    this.emit('mode');
  }

  cycleRepeat() {
    this.repeat = { off: 'all', all: 'one', one: 'off' }[this.repeat];
    prefs.set('repeat', this.repeat);
    this.emit('mode');
  }

  /* ------------------------------------------------------------------- Queue */

  #queueChanged() {
    if (!this.shuffle) this.queue.forEach((entry, order) => { entry.order = order; });
    this.emit('queue');
    this.#saveSession();
  }

  enqueue(trackIds, { next = false } = {}) {
    if (!this.currentEntry) {
      this.queue = trackIds.map((trackId, order) => ({ uid: uid(), trackId, order }));
      this.index = 0;
      this.source = { label: 'Queue' };
      this.#queueChanged();
      this.#load(false);
      return;
    }
    const base = next ? this.currentEntry.order : Math.max(...this.queue.map((entry) => entry.order));
    const entries = trackIds.map((trackId, i) => ({ uid: uid(), trackId, order: base + (i + 1) / (trackIds.length + 1) }));
    this.queue.splice(next ? this.index + 1 : this.queue.length, 0, ...entries);
    this.#queueChanged();
  }

  removeFromQueue(entryUid) {
    const index = this.queue.findIndex((entry) => entry.uid === entryUid);
    if (index < 0 || index === this.index) return;
    this.queue.splice(index, 1);
    if (index < this.index) this.index -= 1;
    this.#queueChanged();
  }

  /** Move an upcoming entry. Positions are relative to the "next up" list. */
  moveUpcoming(from, to) {
    const base = this.index + 1;
    const length = this.queue.length - base;
    if (from === to || from < 0 || to < 0 || from >= length || to >= length) return;
    this.queue.splice(base + to, 0, ...this.queue.splice(base + from, 1));
    this.#queueChanged();
  }

  clearUpcoming() {
    this.queue.length = this.index + 1;
    this.#queueChanged();
  }

  /** Drop queue entries whose tracks were deleted from the library. */
  prune() {
    const current = this.currentEntry;
    if (!current || this.queue.every((entry) => library.get(entry.trackId))) return;
    const keep = this.queue.filter((entry) => library.get(entry.trackId));
    if (keep.includes(current)) {
      this.queue = keep;
      this.index = keep.indexOf(current);
      this.#queueChanged();
    } else this.reset();
  }

  reset() {
    this.#token += 1;
    this.#wantsToPlay = false;
    this.#releaseSource();
    this.queue = [];
    this.index = -1;
    this.source = null;
    this.#resumeAt = 0;
    prefs.set('session', null);
    this.emit('queue');
    this.emit('track');
    this.#setStatus('idle');
    this.emit('time');
  }

  /* ----------------------------------------------------------------- Session */

  #writeSession = debounce(() => this.#saveSession(), 400);

  #saveSession() {
    if (!this.currentEntry) return;
    prefs.set('session', {
      queue: this.queue.slice(0, 2000).map(({ trackId, order }) => [trackId, order]),
      index: this.index, position: this.position, source: this.source,
    });
  }

  /** Bring back the last queue, paused. Browsers do not allow autoplay on page load. */
  restore() {
    const session = prefs.get('session');
    if (!Array.isArray(session?.queue)) return;
    const wanted = session.queue[session.index]?.[0];
    this.queue = session.queue.filter(([id]) => library.get(id)).map(([trackId, order]) => ({ uid: uid(), trackId, order }));
    this.index = this.queue.findIndex((entry) => entry.trackId === wanted);
    if (this.index < 0) { this.queue = []; return; }
    this.source = session.source;
    this.#resumeAt = session.position || 0;
    this.status = 'paused';
    this.emit('queue');
    this.emit('track');
    this.emit('status');
    this.emit('time');
  }

  #setStatus(status) {
    if (this.status === status) return;
    this.status = status;
    this.emit('status');
    if (status === 'playing') this.#writeSession();
  }

  /* --------------------------------------------------------------- Web Audio */

  /**
   * Route playback through an AnalyserNode for the visualizer. Created on first use, inside a
   * user gesture, because the element can only ever be attached to one AudioContext.
   */
  getAnalyser() {
    if (this.#analyser) return this.#analyser;
    const Context = window.AudioContext ?? window.webkitAudioContext;
    if (!Context) return null;
    try {
      const context = new Context();
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.82;
      context.createMediaElementSource(this.#audio).connect(analyser).connect(context.destination);
      context.resume().catch(() => {});
      this.#context = context;
      this.#analyser = analyser;
    } catch (error) {
      console.warn('The visualizer is unavailable.', error);
    }
    return this.#analyser;
  }
}

export const engine = new AudioEngine();
