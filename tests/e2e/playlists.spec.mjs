import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createPlaylist, expect, fixture, go, importFiles, menu, read, row, state, test, waitForPlaying } from './helpers.mjs';

const titles = (page) => page.locator('#view .track__title').allTextContents();
const exportAs = async (page, item) => {
  await page.locator('[data-action="export-menu"]').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#menu').getByRole('menuitem', { name: item }).click()]);
  return { name: download.suggestedFilename(), text: await readFile(await download.path(), 'utf8') };
};
const importData = (page, name, text) => page.locator('#data-input').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });

test('create, rename, add, reorder, remove, play and delete', async ({ page }) => {
  await importFiles(page, ['tagged.mp3', 'tagged.flac', 'tagged.wav']);
  await createPlaylist(page, 'Road <b>Trip</b>', ['Flac Song', 'Første Lys', 'Wav Song']);
  await expect(page.locator('#sidebar-playlists')).toContainText('Road <b>Trip</b>');
  await page.locator('[data-action="edit-playlist"]').click();
  await page.locator('#dialog [name="name"]').fill('Night drive');
  await page.keyboard.press('Enter');
  await expect(page.locator('#view h1')).toHaveText('Night drive');

  await menu(page, 'Wav Song', 'Move up');
  await expect.poll(() => titles(page)).toEqual(['Flac Song', 'Wav Song', 'Første Lys']);
  const grip = page.locator('#view [data-grip]');
  await grip.nth(0).focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => titles(page)).toEqual(['Wav Song', 'Flac Song', 'Første Lys']);
  await expect(grip.nth(1)).toBeFocused();

  await page.locator('#view .actions .play-btn').click();
  await waitForPlaying(page, 'Wav Song');
  expect((await state(page)).queue).toHaveLength(3);
  await menu(page, 'Flac Song', 'Remove from this playlist');
  await expect.poll(() => titles(page)).toEqual(['Wav Song', 'Første Lys']);

  await page.reload();
  await expect.poll(() => titles(page)).toEqual(['Wav Song', 'Første Lys']);
  await page.locator('[data-action="delete-playlist"]').click();
  await page.locator('#dialog [value="cancel"]').click();
  await expect(page.locator('#view h1')).toHaveText('Night drive');
  await page.locator('[data-action="delete-playlist"]').click();
  await page.locator('#dialog [value="confirm"]').click();
  await expect(page.locator('#view h1')).toHaveText('Playlists');
  await expect(page.locator('#sidebar-playlists li')).toHaveCount(0);
});

test('JSON export restores in a new browser, marks missing songs and reconnects them', async ({ page, browser }) => {
  await importFiles(page, ['tagged.mp3', 'tagged.wav']);
  await createPlaylist(page, 'Transfer', ['Wav Song', 'Første Lys']);
  const file = await exportAs(page, 'SONORA JSON');
  expect(file.name).toBe('Transfer.sonora.json');
  const json = JSON.parse(file.text);
  expect(json.playlist.tracks.map((t) => [t.position, t.title, t.artist, t.album])).toEqual([[1, 'Første Lys', 'Aurora Test', 'Fixture Album'], [2, 'Wav Song', 'Cobalt Test', 'Unknown album']]);

  const context = await browser.newContext({ baseURL: 'http://localhost:4173' });
  const other = await context.newPage();
  await other.goto('/');
  await other.locator('#app').waitFor();
  await importFiles(other, ['tagged.mp3']);
  await importData(other, file.name, file.text);
  await expect(other.locator('.toast')).toContainText('1 of 2 songs found');
  await other.locator('.toast [data-toast-action]').click();
  await expect(row(other, 'Wav Song')).toContainText('Unavailable');
  await expect(row(other, 'Første Lys')).not.toContainText('Unavailable');
  await importFiles(other, ['tagged.wav']);
  await other.locator('#sidebar-playlists a').click();
  await expect(row(other, 'Wav Song')).not.toContainText('Unavailable');
  await context.close();
});

test('M3U export is valid, uses filenames and imports again', async ({ page }) => {
  await importFiles(page, ['tagged.mp3', 'tagged.wav']);
  await createPlaylist(page, 'Portable', ['Første Lys', 'Wav Song']);
  const file = await exportAs(page, 'M3U playlist');
  expect(file.name).toBe('Portable.m3u8');
  const lines = file.text.split('\n');
  expect(lines[0]).toBe('#EXTM3U');
  expect(lines).toContain('#EXTINF:4,Aurora Test - Første Lys');
  expect(lines).toContain('tagged.mp3');
  expect(file.text).not.toContain('blob:');
  await importData(page, file.name, file.text);
  await expect(page.locator('.toast', { hasText: 'All 2 songs found' })).toBeVisible();
});

test('folder export copies the audio next to a matching M3U', async ({ page }) => {
  await importFiles(page, ['tagged.mp3', 'tagged.wav']);
  await createPlaylist(page, 'To disk', ['Første Lys', 'Wav Song']);
  // The native folder picker cannot be automated. The origin's private file system hands out
  // the same FileSystemDirectoryHandle type, so everything after the picker is the real code.
  await page.evaluate(() => { window.showDirectoryPicker = () => navigator.storage.getDirectory(); });
  await page.locator('[data-action="export-menu"]').click();
  await page.locator('#menu').getByRole('menuitem', { name: 'Folder with audio files' }).click();
  await expect(page.locator('.toast', { hasText: '2 audio files and an M3U' })).toBeVisible();
  const files = await page.evaluate(async () => {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('To disk');
    const result = {};
    for await (const [name, handle] of folder.entries()) result[name] = (await handle.getFile()).size;
    return result;
  });
  expect(Object.keys(files).sort()).toEqual(['To disk.m3u8', 'tagged.mp3', 'tagged.wav']);
  expect(files['tagged.mp3']).toBe(read('tagged.mp3').length);
});

test('downloads the original file byte for byte', async ({ page }) => {
  await importFiles(page, ['tagged.flac']);
  await go(page, 'library');
  const [download] = await Promise.all([page.waitForEvent('download'), menu(page, 'Flac Song', 'Download file')]);
  expect(download.suggestedFilename()).toBe('tagged.flac');
  const hash = (data) => createHash('sha256').update(data).digest('hex');
  expect(hash(await readFile(await download.path()))).toBe(hash(await readFile(fixture('tagged.flac'))));
});

test('library backup survives a full clear, then files reconnect', async ({ page }) => {
  await importFiles(page, ['tagged.mp3', 'tagged.wav']);
  await createPlaylist(page, 'Keep me', ['Wav Song']);
  await go(page, 'library');
  await row(page, 'Wav Song').hover();
  await row(page, 'Wav Song').locator('[data-action="favorite"]').click();
  await go(page, 'settings');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="export-library"]').click()]);
  const backup = await readFile(await download.path(), 'utf8');
  expect(JSON.parse(backup).trackCount).toBe(14);

  await page.locator('[data-action="clear-library"]').click();
  await expect(page.locator('#dialog')).toContainText('14 songs, 1 playlist');
  await page.locator('#dialog [value="confirm"]').click();
  await go(page, 'library');
  await expect(page.locator('#view')).toContainText('Your library is empty');

  await importData(page, 'backup.json', backup);
  await expect(page.locator('.toast', { hasText: 'Backup imported' })).toBeVisible();
  await expect(row(page, 'Wav Song')).toContainText('Unavailable');
  await importFiles(page, ['tagged.wav']);
  await expect(page.locator('#import-status h2')).toHaveText('1 missing song reconnected');
  await go(page, 'favorites');
  await expect(row(page, 'Wav Song')).not.toContainText('Unavailable');
  await page.locator('#sidebar-playlists a').click();
  await expect(row(page, 'Wav Song')).not.toContainText('Unavailable');
});

test('rejects files that are not SONORA exports', async ({ page }) => {
  await importData(page, 'random.json', '{"hello":1}');
  await expect(page.locator('.toast--error')).toContainText('not exported from SONORA');
  await importData(page, 'broken.json', '{oops');
  await expect(page.locator('.toast--error', { hasText: 'not valid JSON' })).toBeVisible();
});
