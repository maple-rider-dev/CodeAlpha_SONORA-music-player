import { expect, go, state, test, waitForPlaying } from './helpers.mjs';

const morph = (page, name) => page.evaluate((n) => new Promise((resolve) => {
  const start = document.startViewTransition.bind(document);
  document.startViewTransition = (update) => {
    const result = start(update);
    result.ready.then(() => resolve(document.getAnimations().some((a) => a.effect.pseudoElement === `::view-transition-group(${n})`)), () => resolve('skipped'));
    return result;
  };
}), name);

test('covers morph into the album page and back', async ({ page }) => {
  await go(page, 'albums');
  await page.waitForTimeout(500);
  let morphed = morph(page, 'cover');
  await page.locator('.card__title', { hasText: 'Totality' }).click();
  expect(await morphed).toBe(true);
  await expect(page.locator('#view h1')).toHaveText('Totality');
  await page.waitForTimeout(500);
  morphed = morph(page, 'cover');
  await page.goBack();
  expect(await morphed).toBe(true);
  await expect(page.locator('html')).not.toHaveAttribute('data-vt', /.+/);
  expect(await page.locator('[style*="view-transition-name"]').count()).toBe(0);
});

test('the record comes out and spins only while its album plays', async ({ page }) => {
  await go(page, `album/${encodeURIComponent('ines corvo\u0001salt flats')}`);
  const spin = () => page.locator('.vinyl__disc').evaluate((el) => getComputedStyle(el).animationPlayState);
  expect(await spin()).toBe('paused');
  await page.locator('#view .actions .play-btn').click();
  await waitForPlaying(page, 'Mirage Season');
  expect(await spin()).toBe('running');
  await page.locator('#view .actions .play-btn').click();
  await expect.poll(spin).toBe('paused');
});

test('rapid navigation and player toggling settle in the right state', async ({ page }) => {
  await page.evaluate(() => { for (const r of ['albums', 'artists', 'library', 'settings']) location.hash = `#/${r}`; });
  await expect(page.locator('#view h1')).toHaveText('Settings');
  await page.evaluate(async () => {
    const { engine } = await import('/js/audio-engine.js');
    const ui = await import('/js/player-ui.js');
    engine.playList(['demo-totality-1']);
    ui.openNowPlaying(); ui.closeNowPlaying(); ui.openNowPlaying(); ui.closeNowPlaying();
  });
  await expect(page.locator('#np')).toBeHidden();
  await expect(page.locator('#app')).toHaveJSProperty('inert', false);
  expect((await state(page)).title).toBe('First Contact');
});

test('reduced motion skips transitions and keeps the record still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => { document.startViewTransition = () => { throw new Error('should not run'); }; });
  await go(page, `album/${encodeURIComponent('umbra unit\u0001totality')}`);
  await page.locator('#view .actions .play-btn').click();
  await waitForPlaying(page, 'First Contact');
  expect(await page.locator('.vinyl__disc').evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
});

test('a click in the middle of a transition is not lost', async ({ page }) => {
  await go(page, 'library');
  await page.waitForTimeout(500);
  const button = await page.locator('.segmented [data-view="grid"]').boundingBox();
  const nav = await page.locator('#sidebar [data-nav="settings"]').boundingBox();
  for (const [from, box, check] of [
    ['albums', nav, () => expect(page.locator('#view h1')).toHaveText('Settings')],
    ['library', button, () => expect(page.locator('#view .card')).toHaveCount(12)],
  ]) {
    await go(page, from);
    await page.waitForFunction(() => document.getAnimations().some((a) => a.effect.pseudoElement?.startsWith('::view-transition')), null, { polling: 'raf' });
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await check();
    await page.waitForTimeout(500);
  }
});
