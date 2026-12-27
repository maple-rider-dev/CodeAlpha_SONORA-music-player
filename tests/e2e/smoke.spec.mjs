/** The core loop, run in Chrome and Firefox. */
import { createPlaylist, expect, go, importFiles, playRow, row, test, waitForPlaying } from './helpers.mjs';

test('import, play, visualize, persist', async ({ page, browserName }) => {
  await importFiles(page, ['tagged.wav', 'tagged.flac']);
  await expect(page.locator('#import-status h2')).toHaveText('2 songs added');
  await go(page, 'library');
  await playRow(page, 'Wav Song');
  await waitForPlaying(page, 'Wav Song');
  await page.locator('#dock [aria-label="Expand player"]').click();
  await expect(page.locator('#np-title')).toBeVisible();
  await page.keyboard.press('Escape');
  await createPlaylist(page, `Made in ${browserName}`, ['Wav Song']);
  await page.reload();
  await go(page, 'library');
  await expect(row(page, 'Flac Song')).toBeVisible();
  await playRow(page, 'Flac Song');
  await waitForPlaying(page, 'Flac Song');
  await expect(page.locator('#sidebar-playlists')).toContainText(`Made in ${browserName}`);
});

test('demo tracks are synthesised and play', async ({ page }) => {
  await page.locator('[data-action="play-demo"]').click();
  await waitForPlaying(page, 'Harbour Lights');
});
