/**
 * The music library: an in-memory index over the `tracks` store.
 * Audio bytes are never held here; they are fetched one file at a time by getAudio().
 *
 * Events: `change` (tracks added/removed/edited), `favorite` ({ id, favorite }), `played` ({ id }).
 */
import { releaseArt } from './artwork.js';
import { DEMO_TRACKS, renderDemo } from './demo.js';
import { prefs, storage } from './storage.js';
import { Emitter, normalize } from './utils.js';

export const UNKNOWN_ARTIST = 'Unknown artist';
export const UNKNOWN_ALBUM = 'Unknown album';

/** "Artist feat. Guest" files under "Artist". */
const primaryArtist = (artist) => artist.replace(/\s*[([]?\b(feat\.?|ft\.?|featuring)\s.*$/i, '').trim() || artist;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const SORTERS = {
  title: (a, b) => collator.compare(a.title, b.title),
  artist: (a, b) => collator.compare(a.artist, b.artist) || collator.compare(a.album, b.album) || albumOrder(a, b),
  album: (a, b) => collator.compare(a.album, b.album) || albumOrder(a, b),
  duration: (a, b) => a.duration - b.duration,
  added: (a, b) => a.addedAt - b.addedAt || albumOrder(b, a),
};

function albumOrder(a, b) {
  return (a.discNo ?? 1) - (b.discNo ?? 1) || (a.trackNo ?? 999) - (b.trackNo ?? 999) || collator.compare(a.title, b.title);
}

class Library extends Emitter {
  #tracks = new Map();

  #derived = null; // memoised groupings, dropped on every structural change

  async load() {
    for (const record of await storage.getAll('tracks')) this.#tracks.set(record.id, this.#decorate(record));
    if (!prefs.get('demoInstalled')) await this.installDemo();
  }

  /** Attach computed, non-persisted fields used for display, grouping and search. */
  #decorate(record) {
    const artist = record.artist || UNKNOWN_ARTIST;
    const albumArtist = record.albumArtist || primaryArtist(artist);
    const album = record.album || UNKNOWN_ALBUM;
    const albumKey = normalize(`${albumArtist}\u0001${album}`);
    return {
      ...record,
      artist,
      album,
      albumArtist,
      albumKey,
      artistKey: normalize(albumArtist),
      artSeed: record.album ? albumKey : `${artist}${record.title}`,
      searchText: normalize(`${record.title} ${artist} ${album} ${record.albumArtist ?? ''} ${record.genre ?? ''}`),
    };
  }

  #strip({ albumKey, artistKey, artSeed, searchText, ...track }) {
    return {
      ...track,
      artist: track.artist === UNKNOWN_ARTIST ? '' : track.artist,
      album: track.album === UNKNOWN_ALBUM ? '' : track.album,
      albumArtist: normalize(primaryArtist(track.artist)) === artistKey ? '' : track.albumArtist,
    };
  }

  #changed() {
    this.#derived = null;
    this.emit('change');
  }

  notify() { this.#changed(); }

  /* ------------------------------------------------------------------ Reads */

  get size() { return this.#tracks.size; }

  get(id) { return this.#tracks.get(id); }

  all() { return [...this.#tracks.values()]; }

  recentlyAdded(limit = Infinity) { return this.sort(this.all(), 'added', 'desc').slice(0, limit); }

  recentlyPlayed(limit = Infinity) {
    return this.all().filter((t) => t.lastPlayedAt).sort((a, b) => b.lastPlayedAt - a.lastPlayedAt).slice(0, limit);
  }

  favorites() {
    return this.all().filter((t) => t.favorite).sort((a, b) => (b.favoritedAt ?? 0) - (a.favoritedAt ?? 0));
  }

  mostPlayed(limit = Infinity) {
    return this.all().filter((t) => t.playCount).sort((a, b) => b.playCount - a.playCount).slice(0, limit);
  }

  sort(tracks, key, direction = 'asc') {
    const compare = SORTERS[key] ?? SORTERS.title;
    const sign = direction === 'desc' ? -1 : 1;
    return [...tracks].sort((a, b) => sign * compare(a, b) || collator.compare(a.title, b.title));
  }

  /** Every word must match somewhere in title, artist, album or genre. */
  search(query) {
    const words = normalize(query).split(' ').filter(Boolean);
    if (!words.length) return [];
    const phrase = words.join(' ');
    const score = (t) => (normalize(t.title).startsWith(phrase) ? 0 : normalize(t.title).includes(phrase) ? 1 : 2);
    return this.all()
      .filter((track) => words.every((word) => track.searchText.includes(word)))
      .sort((a, b) => score(a) - score(b) || collator.compare(a.title, b.title));
  }

  #groups() {
    if (this.#derived) return this.#derived;
    const albums = new Map();
    const artists = new Map();
    const fingerprints = new Map();
    const names = new Map();
    for (const track of this.#tracks.values()) {
      if (!albums.has(track.albumKey)) {
        albums.set(track.albumKey, { key: track.albumKey, title: track.album, artist: track.albumArtist, artistKey: track.artistKey, tracks: [], duration: 0, plays: 0, addedAt: 0, year: null });
      }
      const album = albums.get(track.albumKey);
      album.tracks.push(track);
      album.duration += track.duration;
      album.plays += track.playCount;
      album.year ??= track.year;
      album.addedAt = Math.max(album.addedAt, track.addedAt);
      album.demo = track.source === 'demo';

      if (!artists.has(track.artistKey)) artists.set(track.artistKey, { key: track.artistKey, name: track.albumArtist, tracks: [], albumKeys: new Set() });
      const artist = artists.get(track.artistKey);
      artist.tracks.push(track);
      artist.albumKeys.add(track.albumKey);

      if (track.fingerprint) fingerprints.set(track.fingerprint, track);
      const name = this.#nameKey(track);
      if (!names.has(name)) names.set(name, []);
      names.get(name).push(track);
    }
    for (const group of [...albums.values(), ...artists.values()]) {
      group.tracks.sort(albumOrder);
      const cover = group.tracks.find((t) => t.artId) ?? group.tracks[0];
      group.artId = cover.artId;
      group.artSeed = cover.artSeed;
    }
    this.#derived = { albums, artists, fingerprints, names };
    return this.#derived;
  }

  #nameKey({ title, artist }) {
    return normalize(`${title}\u0001${artist === UNKNOWN_ARTIST ? '' : artist ?? ''}`);
  }

  albums() { return [...this.#groups().albums.values()].sort((a, b) => collator.compare(a.title, b.title)); }

  album(key) { return this.#groups().albums.get(key); }

  artists() { return [...this.#groups().artists.values()].sort((a, b) => collator.compare(a.name, b.name)); }

  artist(key) { return this.#groups().artists.get(key); }

  stats() {
    const tracks = this.all();
    return {
      songs: tracks.length,
      albums: this.#groups().albums.size,
      artists: this.#groups().artists.size,
      duration: tracks.reduce((sum, t) => sum + t.duration, 0),
      bytes: tracks.reduce((sum, t) => sum + (t.source === 'import' && t.available ? t.fileSize : 0), 0),
      listened: prefs.get('listenedSeconds'),
    };
  }

  /* --------------------------------------------------------------- Matching */

  findByFingerprint(fingerprint) { return this.#groups().fingerprints.get(fingerprint); }

  /** Same title and artist, and close enough in length to be the same recording. */
  findSimilar({ title, artist, duration }, tolerance = 2) {
    const candidates = this.#groups().names.get(this.#nameKey({ title, artist })) ?? [];
    return candidates.find((t) => !duration || !t.duration || Math.abs(t.duration - duration) <= tolerance);
  }

  /** Match a reference from a playlist or backup to a track the user already has. */
  match(reference) {
    if (reference.fingerprint) {
      const exact = this.findByFingerprint(reference.fingerprint);
      if (exact) return exact;
    }
    return reference.title ? this.findSimilar(reference, 3) : undefined;
  }

  /* ----------------------------------------------------------------- Writes */

  /**
   * Persist one track with its audio and artwork in a single transaction.
   * `silent` lets bulk imports batch their UI updates.
   */
  async add(record, { audio, artwork, silent = false } = {}) {
    const track = this.#decorate({
      addedAt: Date.now(), favorite: false, playCount: 0, lastPlayedAt: null, source: 'import', available: true, artId: null, ...record,
    });
    const operations = [{ store: 'tracks', type: 'put', value: this.#strip(track) }];
    if (audio) operations.push({ store: 'audio', type: 'put', key: track.id, value: audio });
    if (artwork) operations.push({ store: 'artwork', type: 'put', key: track.artId, value: artwork });
    await storage.write(operations);
    this.#tracks.set(track.id, track);
    this.#derived = null;
    if (!silent) this.emit('change');
    return track;
  }

  async addMany(records) {
    const tracks = records.map((record) => this.#decorate({ addedAt: Date.now(), favorite: false, playCount: 0, lastPlayedAt: null, source: 'import', available: false, artId: null, ...record }));
    await storage.write(tracks.map((track) => ({ store: 'tracks', type: 'put', value: this.#strip(track) })));
    tracks.forEach((track) => this.#tracks.set(track.id, track));
    this.#changed();
    return tracks;
  }

  async #patch(id, changes) {
    const current = this.#tracks.get(id);
    if (!current) return null;
    const next = this.#decorate({ ...this.#strip(current), ...changes });
    await storage.put('tracks', this.#strip(next));
    if (this.#tracks.has(id)) this.#tracks.set(id, next);
    this.#derived = null;
    return next;
  }

  async edit(id, changes) {
    const track = await this.#patch(id, changes);
    this.#changed();
    return track;
  }

  async toggleFavorite(id) {
    const track = this.#tracks.get(id);
    if (!track) return false;
    const favorite = !track.favorite;
    await this.#patch(id, { favorite, favoritedAt: favorite ? Date.now() : null });
    this.emit('favorite', { id, favorite });
    return favorite;
  }

  async markStarted(id) {
    await this.#patch(id, { lastPlayedAt: Date.now() });
    this.emit('played', { id });
  }

  async countPlay(id) {
    await this.#patch(id, { playCount: (this.#tracks.get(id)?.playCount ?? 0) + 1 });
    this.emit('played', { id });
  }

  /** Metadata probed on import can be an estimate; the decoder has the last word. */
  async correctDuration(id, duration) { await this.#patch(id, { duration }); }

  async clearHistory() {
    const played = this.all().filter((t) => t.lastPlayedAt || t.playCount);
    const next = played.map((t) => ({ ...t, lastPlayedAt: null, playCount: 0 }));
    await storage.write(next.map((t) => ({ store: 'tracks', type: 'put', value: this.#strip(t) })));
    next.forEach((t) => this.#tracks.set(t.id, t));
    this.#changed();
  }

  async remove(ids) {
    const removed = ids.map((id) => this.#tracks.get(id)).filter(Boolean);
    const gone = new Set(removed.map((t) => t.id));
    const artInUse = new Set(this.all().filter((t) => !gone.has(t.id)).map((t) => t.artId));
    const orphanedArt = [...new Set(removed.map((t) => t.artId))].filter((id) => id && !id.startsWith('demo:') && !artInUse.has(id));
    await storage.write([
      ...removed.flatMap(({ id }) => ['tracks', 'audio', 'peaks'].map((store) => ({ store, type: 'delete', key: id }))),
      ...orphanedArt.map((key) => ({ store: 'artwork', type: 'delete', key })),
    ]);
    gone.forEach((id) => this.#tracks.delete(id));
    orphanedArt.forEach(releaseArt);
    this.#changed();
  }

  async clear() {
    const art = new Set(this.all().map((t) => t.artId).filter(Boolean));
    await storage.clear('tracks', 'audio', 'artwork', 'peaks');
    this.#tracks.clear();
    art.forEach(releaseArt);
    this.#changed();
  }

  /* ------------------------------------------------------------------- Demo */

  hasDemo() { return DEMO_TRACKS.some((t) => this.#tracks.has(t.id)); }

  async installDemo() {
    const missing = DEMO_TRACKS.filter((t) => !this.#tracks.has(t.id));
    const now = Date.now();
    await this.addMany(missing.map((t, index) => ({ ...t, addedAt: now - index })));
    prefs.set('demoInstalled', true);
  }

  async removeDemo() { await this.remove(DEMO_TRACKS.map((t) => t.id)); }

  /* ------------------------------------------------------------------ Audio */

  /** The original bytes of a track, or null when this browser does not have them. */
  async getAudio(id) {
    const track = this.#tracks.get(id);
    if (!track || !track.available) return null;
    if (track.source === 'demo') return renderDemo(id);
    return (await storage.get('audio', id)) ?? null;
  }
}

export const library = new Library();
