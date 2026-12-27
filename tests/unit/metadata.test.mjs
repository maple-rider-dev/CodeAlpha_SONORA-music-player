import assert from 'node:assert/strict';
import { openAsBlob, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseFilename, readMetadata } from '../../js/metadata.js';

const fixture = (name) => new URL(`../fixtures/${name}`, import.meta.url);
const load = async (name) => readMetadata(await openAsBlob(fixture(name)), name);

test('MP3: ID3v2 text, numbers and artwork', async () => {
  const tags = await load('tagged.mp3');
  assert.equal(tags.title, 'Første Lys');
  assert.equal(tags.artist, 'Aurora Test');
  assert.equal(tags.album, 'Fixture Album');
  assert.equal(tags.trackNo, 1);
  assert.equal(tags.year, 2021);
  assert.equal(tags.genre, 'Ambient');
  assert.deepEqual(Buffer.from(tags.picture.bytes), readFileSync(fixture('cover.jpg')));
});

test('FLAC, Ogg, Opus, M4A and WAV', async () => {
  const flac = await load('tagged.flac');
  assert.deepEqual([flac.title, flac.trackNo, flac.format, flac.sampleRate, flac.picture.mime], ['Flac Song', 2, 'FLAC', 44100, 'image/jpeg']);
  const ogg = await load('tagged.ogg');
  assert.deepEqual([ogg.title, ogg.artist, ogg.format, ogg.sampleRate], ['Ogg Song', 'Boreal Test', 'Ogg Vorbis', 44100]);
  assert.deepEqual([(await load('tagged.opus')).title, (await load('tagged.opus')).format], ['Opus Song', 'Opus']);
  const m4a = await load('tagged.m4a');
  assert.deepEqual([m4a.title, m4a.album, m4a.trackNo, m4a.format, m4a.picture.mime], ['M4A Song', 'Second Album', 2, 'AAC', 'image/jpeg']);
  const wav = await load('tagged.wav');
  assert.deepEqual([wav.title, wav.artist, wav.sampleRate], ['Wav Song', 'Cobalt Test', 22050]);
});

test('damaged input falls back to the filename instead of throwing', async () => {
  assert.equal((await load('corrupt.mp3')).title, 'corrupt');
  for (const name of ['tagged.mp3', 'tagged.flac', 'tagged.ogg', 'tagged.m4a', 'tagged.wav']) {
    const bytes = readFileSync(fixture(name));
    for (const length of [0, 3, 11, 40, 200, 3000]) {
      assert.ok((await readMetadata(new Blob([bytes.subarray(0, length)]), name)).title, `${name} cut to ${length}`);
    }
  }
});

test('filename parsing', () => {
  assert.deepEqual(parseFilename('03 - Nameless_Tune.mp3'), { artist: '', title: 'Nameless Tune', trackNo: 3 });
  assert.deepEqual(parseFilename('Artist - Title.flac'), { artist: 'Artist', title: 'Title', trackNo: null });
  assert.deepEqual(parseFilename('07. Artist - Title.flac'), { artist: 'Artist', title: 'Title', trackNo: 7 });
  assert.deepEqual(parseFilename('04 Song.mp3'), { artist: '', title: 'Song', trackNo: 4 });
  assert.equal(parseFilename('99 Problems.mp3').title, '99 Problems');
  assert.equal(parseFilename('1999.mp3').title, '1999');
});
