import { expect, test as base } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
export const read = (name) => readFileSync(fixture(name));
export { expect };

/** Every test fails if the page logs an error or throws, not only when an assertion does. */
export const test = base.extend({
  page: async ({ page }, use) => {
    const problems = [];
    page.on('pageerror', (error) => problems.push(`exception: ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') problems.push(`console: ${message.text()}`); });
    await page.goto('/');
    await page.locator('#app').waitFor();
    await use(page);
    expect(problems, 'browser errors').toEqual([]);
  },
});

/** Navigate and wait until the new view is on screen. */
export const go = (page, route) => page.evaluate((hash) => new Promise((resolve) => {
  if (location.hash === hash) { resolve(); return; }
  document.addEventListener('view:rendered', () => resolve(), { once: true });
  location.hash = hash;
}), `#/${route}`);

export async function importFiles(page, names) {
  await go(page, 'import');
  await page.locator('#file-input').setInputFiles(names.map((name) => (typeof name === 'string' ? fixture(name) : name)));
  await expect(page.locator('#import-status h2')).not.toContainText(/Importing|Reading/, { timeout: 25000 });
}

/** The live engine and library, reached through the same module instances the app uses. */
export const state = (page) => page.evaluate(async () => {
  const { engine } = await import('/js/audio-engine.js');
  return {
    status: engine.status, title: engine.track?.title ?? null, position: engine.position, duration: engine.duration, index: engine.index,
    queue: engine.queue.map((e) => e.trackId), volume: engine.volume, muted: engine.muted, shuffle: engine.shuffle, repeat: engine.repeat,
  };
});

export const row = (page, title) => page.locator('#view .track', { has: page.locator('.track__title', { hasText: title }) });
export const playRow = async (page, title) => { await row(page, title).hover(); await row(page, title).locator('.track__play').click(); };
export const waitForPlaying = (page, title) => expect.poll(async () => { const s = await state(page); return s.status === 'playing' && s.position > 0.05 ? s.title : s.status; }, { timeout: 10000 }).toBe(title);
export const menu = async (page, title, item) => { await row(page, title).hover(); await row(page, title).locator('[data-action="row-menu"]').click(); await page.locator('#menu').getByRole('menuitem', { name: item }).click(); };

export async function createPlaylist(page, name, titles = []) {
  await page.locator('#sidebar [data-action="create-playlist"]').click();
  await page.locator('#dialog [name="name"]').fill(name);
  await page.locator('#dialog [value="confirm"]').click();
  await expect(page.locator('#view h1')).toHaveText(name);
  if (!titles.length) return;
  await page.locator('#view [data-action="add-songs"]').first().click();
  for (const title of titles) await page.locator('#dialog .picker__item', { hasText: title }).first().click();
  await page.locator('#dialog [value="confirm"]').click();
  await expect(page.locator('#view .track')).toHaveCount(titles.length);
}
