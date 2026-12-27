import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FormatError, libraryToJson, parseM3u, parseSonoraJson, playlistToJson, playlistToM3u } from '../../js/interchange.js';
import { formatDuration, formatTime, safeFilename, shuffled } from '../../js/utils.js';

const references = [
  { title: 'One', artist: 'A', album: 'X', duration: 61.4, fileName: 'one.mp3', fingerprint: 'sha-1' },
  { title: 'Two - Part 2', artist: 'B', album: '', duration: null, fileName: 'two\n#EXTINF.mp3', fingerprint: null },
];

test('playlist JSON round-trips order and metadata', () => {
  const { playlist } = parseSonoraJson(playlistToJson({ name: 'Mix', description: 'd', references }));
  assert.equal(playlist.name, 'Mix');
  assert.deepEqual(playlist.references.map((r) => [r.title, r.artist, r.duration, r.fingerprint]), [['One', 'A', 61.4, 'sha-1'], ['Two - Part 2', 'B', null, null]]);
});

test('library JSON round-trips favorites and playlists', () => {
  const data = parseSonoraJson(libraryToJson({ tracks: [{ ...references[0], favorite: true, playCount: 3 }], playlists: [{ name: 'P', references }] }));
  assert.equal(data.tracks[0].favorite, true);
  assert.equal(data.tracks[0].playCount, 3);
  assert.equal(data.playlists[0].references.length, 2);
});

test('hostile or foreign JSON is refused or coerced', () => {
  for (const source of ['', '{', 'null', '[]', '{"app":"other"}', '{"app":"SONORA","version":99,"type":"playlist"}', '{"app":"SONORA","version":1,"type":"playlist","playlist":{}}']) {
    assert.throws(() => parseSonoraJson(source), FormatError, source);
  }
  const odd = { app: 'SONORA', version: 1, type: 'playlist', playlist: { name: 5, tracks: [null, 3, { title: 'ok', duration: 'NaN', artist: {} }, {}] } };
  const { playlist } = parseSonoraJson(JSON.stringify(odd));
  assert.equal(playlist.name, 'Imported playlist');
  assert.equal(playlist.references.length, 1);
  assert.deepEqual([playlist.references[0].duration, playlist.references[0].artist], [null, '']);
});

test('M3U output cannot be broken by line breaks in names and parses back', () => {
  const text = playlistToM3u({ name: 'Mix\nEvil', references });
  assert.ok(text.startsWith('#EXTM3U\n#PLAYLIST:Mix Evil\n'));
  assert.ok(text.includes('#EXTINF:61,A - One\n#EXTALB:X\none.mp3'));
  assert.ok(text.includes('#EXTINF:-1,B - Two - Part 2'));
  const parsed = parseM3u(text, 'fallback');
  assert.equal(parsed.name, 'Mix Evil');
  assert.deepEqual(parsed.references.map((r) => [r.artist, r.title]), [['A', 'One'], ['B', 'Two - Part 2']]);
});

test('M3U from other players: Windows paths, CRLF, no EXTINF', () => {
  const parsed = parseM3u('\uFEFFC:\\Music\\Album\\song.mp3\r\n../other/tune.flac\r\n', 'fallback');
  assert.deepEqual(parsed.references.map((r) => [r.title, r.fileName]), [['song', 'song.mp3'], ['tune', 'tune.flac']]);
  assert.throws(() => parseM3u('#EXTM3U\n', 'x'), FormatError);
});

test('utilities', () => {
  assert.deepEqual([formatTime(83.9), formatTime(3723), formatTime(NaN)], ['1:23', '1:02:03', '0:00']);
  assert.deepEqual([formatDuration(4980), formatDuration(3600), formatDuration(0)], ['1 hr 23 min', '1 hr', '0 min']);
  assert.deepEqual([safeFilename('AC/DC: Live?.'), safeFilename('CON.mp3'), safeFilename('...')], ['AC_DC_ Live_', '_CON.mp3', 'untitled']);
  assert.deepEqual(shuffled([1, 2, 3, 4]).sort(), [1, 2, 3, 4]);
});
