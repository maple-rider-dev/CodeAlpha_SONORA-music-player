/**
 * Playlists. Every entry stores a track ID and a descriptive snapshot (`ref`), so an entry
 * survives when its song is missing: it shows as unavailable and reconnects automatically
 * once a matching file is imported.
 */
import { library } from './library.js';
import { storage } from './storage.js';
import { Emitter, uid } from './utils.js';

const REF_FIELDS = ['title', 'artist', 'album', 'albumArtist', 'trackNo', 'year', 'genre', 'duration', 'format', 'fileName', 'fileSize', 'fingerprint'];

/** Portable description of a track, shared by playlists, exports and backups. */
export const toReference = (track) => Object.fromEntries(REF_FIELDS.map((field) => [field, track[field] ?? null]));

const entryFor = (track) => ({ uid: uid(), trackId: track.id, ref: toReference(track) });

class Playlists extends Emitter {
  #lists = new Map();

  async load() {
    for (const list of await storage.getAll('playlists')) this.#lists.set(list.id, list);
  }

  all() { return [...this.#lists.values()].sort((a, b) => b.updatedAt - a.updatedAt); }

  get(id) { return this.#lists.get(id); }

  /** Entries joined with the live library: { uid, ref, track | null, playable }. */
  entries(id) {
    return (this.#lists.get(id)?.items ?? []).map((item) => {
      const track = library.get(item.trackId) ?? null;
      return { uid: item.uid, ref: item.ref, track, playable: Boolean(track?.available) };
    });
  }

  playableIds(id) { return this.entries(id).filter((e) => e.playable).map((e) => e.track.id); }

  /** Up to four distinct covers for the mosaic. */
  covers(id) {
    const seen = new Map();
    for (const { track } of this.entries(id)) {
      if (track && !seen.has(track.artId ?? track.artSeed)) seen.set(track.artId ?? track.artSeed, track);
      if (seen.size === 4) break;
    }
    return [...seen.values()];
  }

  summary(id) {
    const entries = this.entries(id);
    return {
      count: entries.length,
      missing: entries.filter((e) => !e.playable).length,
      duration: entries.reduce((sum, e) => sum + (e.track?.duration ?? e.ref.duration ?? 0), 0),
    };
  }

  /** How many playlists contain any of these tracks. */
  containing(trackIds) {
    const ids = new Set(trackIds);
    return this.all().filter((list) => list.items.some((item) => ids.has(item.trackId)));
  }

  async #save(list, { touch = true } = {}) {
    const next = touch ? { ...list, updatedAt: Date.now() } : list;
    await storage.put('playlists', next);
    this.#lists.set(next.id, next);
    this.emit('change', { id: next.id });
    return next;
  }

  uniqueName(name) {
    const taken = new Set(this.all().map((list) => list.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    let number = 2;
    while (taken.has(`${name} (${number})`.toLowerCase())) number += 1;
    return `${name} (${number})`;
  }

  create(name, { description = '', trackIds = [] } = {}) {
    const now = Date.now();
    const items = trackIds.map((id) => library.get(id)).filter(Boolean).map(entryFor);
    return this.#save({ id: uid(), name: name.trim() || 'New playlist', description, items, createdAt: now });
  }

  /** Create a playlist from imported references, linking whatever the library already has. */
  async createFromReferences(name, description, references) {
    const items = references.map((ref) => ({ uid: uid(), trackId: library.match(ref)?.id ?? null, ref }));
    const list = await this.#save({ id: uid(), name: this.uniqueName(name), description, items, createdAt: Date.now() });
    return { list, matched: items.filter((item) => library.get(item.trackId)?.available).length, total: items.length };
  }

  rename(id, name, description) {
    const list = this.get(id);
    return this.#save({ ...list, name: name.trim() || list.name, description: description ?? list.description });
  }

  async remove(id) {
    await storage.delete('playlists', id);
    this.#lists.delete(id);
    this.emit('change', { id });
  }

  /** Adds songs that are not in the playlist yet. Returns how many were added. */
  async addTracks(id, trackIds) {
    const list = this.get(id);
    const existing = new Set(list.items.map((item) => item.trackId));
    const fresh = [...new Set(trackIds)].filter((trackId) => !existing.has(trackId)).map((trackId) => library.get(trackId)).filter(Boolean);
    if (fresh.length) await this.#save({ ...list, items: [...list.items, ...fresh.map(entryFor)] });
    return fresh.length;
  }

  removeEntry(id, entryUid) {
    const list = this.get(id);
    return this.#save({ ...list, items: list.items.filter((item) => item.uid !== entryUid) });
  }

  move(id, from, to) {
    const list = this.get(id);
    if (from === to || !list.items[from] || to < 0 || to >= list.items.length) return Promise.resolve(list);
    const items = [...list.items];
    items.splice(to, 0, ...items.splice(from, 1));
    return this.#save({ ...list, items });
  }

  /** Reconnect entries whose track is gone but whose song has since been imported again. */
  async relink() {
    for (const list of this.all()) {
      let changed = false;
      const items = list.items.map((item) => {
        if (library.get(item.trackId)?.available) return item;
        const match = library.match(item.ref);
        if (!match || match.id === item.trackId) return item;
        changed = true;
        return { ...item, trackId: match.id };
      });
      if (changed) await this.#save({ ...list, items }, { touch: false });
    }
  }

  async clear() {
    await storage.clear('playlists');
    this.#lists.clear();
    this.emit('change', {});
  }
}

export const playlists = new Playlists();
