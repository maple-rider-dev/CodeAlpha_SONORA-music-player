/**
 * Mixes: collections worked out from the local library. Nothing here is a recommendation
 * service; each mix states the plain rule it follows.
 */
import { DEMO_PLAYLISTS } from './demo.js';
import { library } from './library.js';
import { normalize, plural } from './utils.js';

const available = () => library.all().filter((t) => t.available);

const RULES = [
  { id: 'unplayed', title: 'Never played', icon: 'gem', description: 'Songs you own but have not played yet.', pick: () => available().filter((t) => !t.playCount) },
  { id: 'most-played', title: 'On repeat', icon: 'flame', description: 'Your most played songs, highest count first.', pick: () => library.mostPlayed(50) },
  { id: 'quick', title: 'Under two minutes', icon: 'zap', description: 'Short songs, shortest first.', pick: () => library.sort(available().filter((t) => t.duration < 120), 'duration') },
  { id: 'long', title: 'Long listens', icon: 'hourglass', description: 'Songs of six minutes and more, longest first.', pick: () => library.sort(available().filter((t) => t.duration >= 360), 'duration', 'desc') },
  { id: 'recently-added', title: 'Recently added', icon: 'calendar', description: 'The newest arrivals in your library.', pick: () => library.recentlyAdded(100) },
  { id: 'everything', title: 'Everything', icon: 'dice', description: 'Your whole library. Made for shuffle.', pick: () => library.sort(available(), 'artist') },
];

export function genres() {
  const groups = new Map();
  for (const track of available()) {
    if (!track.genre) continue;
    const key = normalize(track.genre);
    if (!groups.has(key)) groups.set(key, { key, name: track.genre, tracks: [] });
    groups.get(key).tracks.push(track);
  }
  return [...groups.values()].sort((a, b) => b.tracks.length - a.tracks.length);
}

/** Resolve a mix by ID: a rule, `genre-<name>` or `demo-<playlist>`. */
export function getMix(id) {
  const rule = RULES.find((r) => r.id === id);
  if (rule) return { ...rule, kind: 'Mix from your library', tracks: rule.pick() };
  if (id.startsWith('genre-')) {
    const genre = genres().find((g) => g.key === id.slice(6));
    return genre ? { id, kind: 'Genre', title: genre.name, description: `Every song tagged ${genre.name}.`, tracks: library.sort(genre.tracks, 'artist') } : null;
  }
  const demo = DEMO_PLAYLISTS.find((list) => `demo-${list.id}` === id);
  if (!demo) return null;
  return { id, kind: 'Demo playlist', title: demo.name, description: demo.description, tracks: demo.tracks.map((trackId) => library.get(trackId)).filter(Boolean) };
}

const coversOf = (tracks) => [...new Map(tracks.map((t) => [t.artId ?? t.artSeed, t])).values()].slice(0, 4);

export const demoMixes = () => DEMO_PLAYLISTS.map((list) => getMix(`demo-${list.id}`)).filter((mix) => mix.tracks.length)
  .map((mix) => ({ ...mix, covers: coversOf(mix.tracks), meta: `Demo, ${plural(mix.tracks.length, 'song')}` }));

export const ruleMixes = () => RULES.map((rule) => ({ ...rule, count: rule.pick().length })).filter((mix) => mix.count);

export { coversOf };
