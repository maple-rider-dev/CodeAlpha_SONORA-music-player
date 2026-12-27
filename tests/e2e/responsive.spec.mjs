import { expect, go, state, test, waitForPlaying } from './helpers.mjs';

const ROUTES = ['home', 'discover', 'library', `album/${encodeURIComponent('ines corvo\u0001salt flats')}`, 'albums', 'artists', 'playlists', 'import', 'settings', 'favorites'];

for (const [width, height] of [[1920, 1080], [1440, 900], [1024, 768], [768, 1024], [390, 844], [320, 640]]) {
  test(`no page overflows at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const route of ROUTES) {
      await go(page, route);
      await expect(page.locator('#view')).not.toBeEmpty();
      const overflow = await page.evaluate(() => {
        const main = document.querySelector('#main');
        const wide = [...document.querySelectorAll('.topbar > *, .dock > *, #view > *')].filter((el) => el.offsetParent && el.getBoundingClientRect().right > innerWidth + 1);
        const dock = document.querySelector('.dock').getBoundingClientRect();
        const spilled = [...document.querySelectorAll('.dock > *')].filter((el) => el.offsetParent && el.getBoundingClientRect().bottom > dock.bottom + 1).map((el) => el.className);
        const wrapped = [...document.querySelectorAll('#view .track')].filter((el) => el.offsetHeight > 72).length; // a grid that ran out of columns
        return { spilled, wrapped, page: document.documentElement.scrollWidth - innerWidth, main: main.scrollWidth - main.clientWidth, wide: wide.map((el) => el.className) };
      });
      expect(overflow, route).toEqual({ spilled: [], wrapped: 0, page: 0, main: 0, wide: [] });
    }
  });
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('tap a row, open the drawer, use Now Playing', async ({ page }) => {
    await go(page, 'library');
    // The play button covers the whole row on phones, so it is what a tap on the title hits.
    const title = await page.locator('#view .track__title', { hasText: 'Harbour Lights' }).boundingBox();
    await page.touchscreen.tap(title.x + 20, title.y + 8);
    await waitForPlaying(page, 'Harbour Lights');
    await page.locator('#dock-title').click();
    await expect(page.locator('#np')).toBeVisible();
    for (const action of ['toggle-shuffle', 'previous', 'toggle-play', 'next', 'cycle-repeat']) await expect(page.locator(`#np-transport [data-action="${action}"]`)).toBeInViewport();
    await page.locator('#np-transport [data-action="toggle-play"]').click();
    expect((await state(page)).status).toBe('paused');
    await page.locator('[data-action="close-now-playing"]').click();
    await page.locator('[data-action="open-sidebar"]').click();
    await page.locator('#sidebar [data-nav="settings"]').click();
    await expect(page.locator('#view h1')).toHaveText('Settings');
    await expect(page.locator('#sidebar')).not.toHaveClass(/is-open/);
  });
});

test('every button and field has an accessible name', async ({ page }) => {
  for (const route of ROUTES) {
    await go(page, route);
    await page.waitForTimeout(100);
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('button, a[href], input:not([hidden]), select')].filter((el) => el.offsetParent && !(el.getAttribute('aria-label') || el.textContent.trim() || el.labels?.length)).map((el) => el.outerHTML.slice(0, 120)));
    expect(unnamed, route).toEqual([]);
  }
});
