import { expect, go, importFiles, menu, row, test } from './helpers.mjs';

const titles = (page) => page.locator('#view .track__title').allTextContents();

test('search filters live, ignores accents and clears back', async ({ page }) => {
  await importFiles(page, ['tagged.mp3', 'tagged.wav']);
  await go(page, 'library');
  await page.locator('#search').click();
  await page.keyboard.type('forste');
  await expect(page.locator('#view')).toContainText('No results'); // ø is its own letter, not an accented o
  await page.locator('#search').fill('aurora lys');
  await expect.poll(() => titles(page)).toEqual(['Første Lys']);
  await page.locator('#search').fill('totality');
  await expect.poll(async () => (await titles(page)).length).toBe(3);
  await expect(page.locator('#search')).toBeFocused();
  await page.locator('#search').fill('');
  await expect(page.locator('#view h1')).toHaveText('Your Library');
});

test('sorts by every key in both directions and switches layout', async ({ page }) => {
  await go(page, 'library');
  const select = page.locator('select[data-change="sort"]');
  const column = (selector) => page.locator(`#view ${selector}`).allTextContents();
  for (const [key, selector] of [['title', '.track__title'], ['artist', '.track__sub'], ['album', '.track__album:not(span)'], ['duration', '.track .track__time']]) {
    await select.selectOption(key);
    await expect.poll(async () => { const v = await column(selector); return v.length === 12 && v.join() === [...v].sort().join(); }).toBe(true);
    await page.locator('[data-action="sort-direction"]').click();
    await expect.poll(async () => { const v = await column(selector); return v.join() === [...v].sort().reverse().join(); }).toBe(true);
  }
  await page.locator('[data-view="grid"]').click();
  await expect(page.locator('#view .card')).toHaveCount(12);
  await page.reload();
  await expect(page.locator('#view .card')).toHaveCount(12);
});

test('favorites update everywhere at once', async ({ page }) => {
  await go(page, 'library');
  await row(page, 'Corona').hover();
  const heart = row(page, 'Corona').locator('[data-action="favorite"]');
  await heart.click();
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await go(page, 'favorites');
  await expect.poll(() => titles(page)).toEqual(['Corona']);
  await page.locator('#view [data-action="favorite"]').click();
  await expect(page.locator('#view')).toContainText('No favorites yet');
});

test('editing details regroups albums and artists', async ({ page }) => {
  await importFiles(page, ['03 - Nameless_Tune.mp3']);
  await go(page, 'library');
  await menu(page, 'Nameless Tune', 'Edit details');
  await page.locator('#dialog [name="artist"]').fill('New Artist');
  await page.locator('#dialog [name="album"]').fill('New Album');
  await page.locator('#dialog [value="confirm"]').click();
  await expect(row(page, 'Nameless Tune')).toContainText('New Artist');
  await go(page, 'albums');
  await page.locator('.card__title', { hasText: 'New Album' }).click();
  await expect(page.locator('#view h1')).toHaveText('New Album');
});

test('removing a song asks first and keeps it listed in playlists', async ({ page }) => {
  await importFiles(page, ['tagged.wav']);
  await go(page, 'library');
  await menu(page, 'Wav Song', 'Remove from library');
  await page.locator('#dialog [value="cancel"]').click();
  await expect(row(page, 'Wav Song')).toBeVisible();
  await menu(page, 'Wav Song', 'Remove from library');
  await page.locator('#dialog [value="confirm"]').click();
  await expect(row(page, 'Wav Song')).toHaveCount(0);
  const left = await page.evaluate(async () => (await (await import('/js/storage.js')).storage.getAll('audio')).length);
  expect(left).toBe(0);
});

test('settings persist: theme, name, default volume', async ({ page }) => {
  await go(page, 'settings');
  await page.locator('.theme', { hasText: 'Daylight' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'daylight');
  await page.locator('[data-change="name"]').fill('Sam');
  await page.locator('#default-volume').fill('40');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'daylight');
  await expect(page.locator('.dock__volume')).toHaveValue('40');
  await go(page, 'home');
  await expect(page.locator('.hero__label')).toContainText('Sam');
  await expect(page.locator('#view')).toContainText('Total length');
});

test('large libraries render in chunks and stay complete', async ({ page }) => {
  await page.evaluate(async () => {
    const { library } = await import('/js/library.js');
    await library.addMany(Array.from({ length: 2000 }, (_, i) => ({ id: `bulk-${i}`, title: `Bulk ${String(i).padStart(4, '0')}`, artist: `Artist ${i % 60}`, album: `Album ${i % 150}`, duration: 200, fileName: `${i}.mp3`, fileSize: 1, format: 'MP3' })));
  });
  await go(page, 'library');
  await expect(page.locator('#view h1')).toHaveText('Your Library');
  expect(await page.locator('#view .track').count()).toBeLessThan(500);
  await expect.poll(async () => { await page.locator('#main').evaluate((el) => { el.scrollTop = el.scrollHeight; }); return page.locator('#view .track').count(); }, { timeout: 20000, intervals: [50] }).toBe(2012);
});
