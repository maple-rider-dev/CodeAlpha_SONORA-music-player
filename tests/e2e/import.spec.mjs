import { expect, fixture, go, importFiles, playRow, read, row, state, test, waitForPlaying } from './helpers.mjs';

test('imports one file with its embedded tags and artwork', async ({ page }) => {
  await importFiles(page, ['tagged.mp3']);
  await expect(page.locator('#import-status h2')).toHaveText('1 song added');
  await go(page, 'library');
  const song = row(page, 'Første Lys');
  await expect(song).toContainText('Aurora Test');
  await expect(song).toContainText('Fixture Album');
  await expect(song).toContainText('0:04');
  await expect.poll(() => song.locator('img').evaluate((img) => img.src.startsWith('blob:') && img.naturalWidth)).toBe(360);
});

test('imports every supported format, uses filenames for untagged files, reports bad ones', async ({ page }) => {
  await importFiles(page, ['tagged.mp3', 'tagged.flac', 'tagged.ogg', 'tagged.opus', 'tagged.m4a', 'tagged.wav', '03 - Nameless_Tune.mp3', 'corrupt.mp3', 'notes.txt']);
  await expect(page.locator('#import-status h2')).toHaveText('7 songs added');
  await expect(page.locator('#import-status')).toContainText('1 file could not be imported');
  await expect(page.locator('#import-status')).toContainText('corrupt.mp3');
  await expect(page.locator('#import-status')).toContainText('1 file ignored');
  await go(page, 'library');
  for (const title of ['Første Lys', 'Flac Song', 'Ogg Song', 'Opus Song', 'M4A Song', 'Wav Song', 'Nameless Tune']) await expect(row(page, title)).toBeVisible();
  await expect(row(page, 'Nameless Tune')).toContainText('Unknown artist');
  for (const title of ['Flac Song', 'M4A Song', 'Ogg Song', 'Opus Song', 'Wav Song', 'Første Lys']) {
    await playRow(page, title);
    await waitForPlaying(page, title);
  }
});

test('imports a folder, including nested files', async ({ page }) => {
  await go(page, 'import');
  await page.locator('#folder-input').setInputFiles(fixture(''));
  await expect(page.locator('#import-status h2')).toHaveText('7 songs added', { timeout: 25000 });
});

test('imports files dropped on the window', async ({ page }) => {
  const data = await page.evaluateHandle((bytes) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(bytes)], 'dropped.ogg', { type: 'audio/ogg' }));
    return transfer;
  }, [...read('tagged.ogg')]);
  await page.dispatchEvent('body', 'dragenter', { dataTransfer: data });
  await expect(page.locator('#drop-overlay')).toBeVisible();
  await page.dispatchEvent('body', 'drop', { dataTransfer: data });
  await expect(page.locator('#drop-overlay')).toBeHidden();
  await expect(page.locator('#import-status h2')).toHaveText('1 song added');
});

test('skips exact duplicates, even renamed, and holds back likely ones', async ({ page }) => {
  await importFiles(page, ['tagged.mp3']);
  await importFiles(page, [{ name: 'renamed copy.mp3', mimeType: 'audio/mpeg', buffer: read('tagged.mp3') }]);
  await expect(page.locator('#import-status h2')).toHaveText('This song is already in your library');
  await expect(page.locator('#import-status')).toContainText('renamed copy.mp3');

  // Same tags and length, different bytes: a re-encode. Offer it rather than deciding silently.
  const altered = Buffer.concat([read('tagged.mp3'), Buffer.alloc(64)]);
  await importFiles(page, [{ name: 'other rip.mp3', mimeType: 'audio/mpeg', buffer: altered }]);
  await expect(page.locator('#import-status')).toContainText('1 possible duplicate');
  await page.locator('[data-action="import-similar"]').click();
  await expect(page.locator('#import-status h2')).toHaveText('1 song added');
  await go(page, 'library');
  await expect(row(page, 'Første Lys')).toHaveCount(2);
});

test('library, favorites, playlists and queue survive a reload', async ({ page }) => {
  await importFiles(page, ['tagged.mp3', 'tagged.wav']);
  await go(page, 'library');
  await row(page, 'Wav Song').hover();
  await row(page, 'Wav Song').locator('[data-action="favorite"]').click();
  await playRow(page, 'Wav Song');
  await waitForPlaying(page, 'Wav Song');
  await page.keyboard.press('Space');
  await page.reload();
  await page.locator('#app').waitFor();
  const restored = await state(page);
  expect(restored).toMatchObject({ status: 'paused', title: 'Wav Song' });
  expect(restored.position).toBeGreaterThan(0);
  await page.locator('#dock [data-action="toggle-play"]').click();
  await waitForPlaying(page, 'Wav Song');
  await go(page, 'favorites');
  await expect(row(page, 'Wav Song')).toBeVisible();
});

test('stops cleanly when storage runs out', async ({ page }) => {
  await page.evaluate(() => { navigator.storage.estimate = async () => ({ usage: 995, quota: 1000 }); });
  await importFiles(page, ['tagged.mp3', 'tagged.wav']);
  await expect(page.locator('#import-status')).toContainText('ran out of storage space');
  await expect(page.locator('#import-status h2')).toHaveText('No songs were imported');
});
