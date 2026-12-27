/** Regenerates the README screenshots from the running app. Usage: npm start, then npm run screenshots */
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const URL_BASE = process.env.SONORA_URL ?? 'http://localhost:4173';
const output = (name) => fileURLToPath(new URL(`../docs/screenshots/${name}.png`, import.meta.url));
const album = (artist, title) => `album/${encodeURIComponent(`${artist}\u0001${title}`)}`;

const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'] });

async function shoot(viewport, first, scenes) {
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 500 });
  const page = await context.newPage();
  await page.goto(URL_BASE);
  await page.locator('#app').waitFor();
  await page.evaluate(async (id) => {
    const { engine } = await import('/js/audio-engine.js');
    const { playlists } = await import('/js/playlist.js');
    const { library } = await import('/js/library.js');
    await playlists.create('Late shift', { description: 'For the last train home.', trackIds: ['demo-night-ferry-1', 'demo-salt-flats-2', 'demo-rain-on-glass-1', 'demo-totality-2', 'demo-night-ferry-3'] });
    for (const track of ['demo-salt-flats-1', 'demo-totality-2', 'demo-rain-on-glass-3']) await library.toggleFavorite(track);
    for (const track of ['demo-rain-on-glass-1', 'demo-totality-3', 'demo-night-ferry-2', 'demo-salt-flats-3']) await library.markStarted(track);
    await engine.playList([id, 'demo-night-ferry-1', 'demo-totality-2', 'demo-rain-on-glass-1'], 0, { label: 'Late shift' });
    engine.seek(18);
  }, first);
  await page.waitForFunction(() => document.querySelector('#dock .play-btn').getAttribute('aria-label') === 'Pause' && document.querySelector('[data-time-current]').textContent > '0:18', null, { timeout: 20000 });
  await page.mouse.move(viewport.width / 2, 2);
  for (const [name, route, before] of scenes) {
    if (route) await page.evaluate((hash) => { location.hash = hash; }, `#/${route}`);
    await before?.(page);
    await page.waitForTimeout(1100);
    await page.screenshot({ path: output(name) });
  }
  await context.close();
}

const expand = (page) => page.locator('#dock-title').click();
const desktop = { width: 1440, height: 900 };
await Promise.all([
  shoot(desktop, 'demo-salt-flats-1', [['home', 'home'], ['library', 'library'], ['playlist', 'playlists', (page) => page.locator('#sidebar-playlists a').click()], ['now-playing', null, expand]]),
  shoot(desktop, 'demo-night-ferry-3', [['discover', 'discover'], ['import', 'import'], ['daylight', 'settings', async (page) => { await page.locator('.theme').nth(2).click(); await page.evaluate(() => { location.hash = '#/home'; }); }]]),
  shoot({ width: 1024, height: 768 }, 'demo-totality-1', [['tablet', album('umbra unit', 'totality'), (page) => page.locator('#view .actions .play-btn').click()]]),
  shoot({ width: 390, height: 844 }, 'demo-salt-flats-1', [['mobile-home', 'home'], ['mobile-library', 'library'], ['mobile-now-playing', null, expand]]),
]);
await browser.close();
