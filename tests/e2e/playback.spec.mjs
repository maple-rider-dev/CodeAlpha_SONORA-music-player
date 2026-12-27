import { expect, go, importFiles, playRow, row, state, test, waitForPlaying } from './helpers.mjs';

const FILES = ['tagged.mp3', 'tagged.flac', 'tagged.ogg', 'tagged.wav'];
const dock = (page, action) => page.locator(`#dock [data-action="${action}"]`);

async function ready(page, files = FILES) {
  await importFiles(page, files);
  await page.evaluate(async () => { const { library } = await import('/js/library.js'); await library.removeDemo(); });
  await go(page, 'library');
  await page.locator('select[data-change="sort"]').selectOption('title');
  await expect(page.locator('#view .track__title')).toHaveText(['Flac Song', 'Første Lys', 'Ogg Song', 'Wav Song'].filter((t) => files.length === 4 || t === 'Første Lys'));
}

test('play, pause, resume, next and previous', async ({ page }) => {
  await ready(page);
  await playRow(page, 'Første Lys');
  await waitForPlaying(page, 'Første Lys');
  await expect(row(page, 'Første Lys')).toHaveClass(/is-playing/);
  await dock(page, 'toggle-play').click();
  const paused = await state(page);
  expect(paused.status).toBe('paused');
  await page.waitForTimeout(400);
  expect((await state(page)).position).toBeCloseTo(paused.position, 1);
  await dock(page, 'toggle-play').click();
  await expect.poll(async () => (await state(page)).position).toBeGreaterThan(paused.position);
  await dock(page, 'next').click();
  await waitForPlaying(page, 'Ogg Song');
  await dock(page, 'previous').click();
  await waitForPlaying(page, 'Første Lys');
});

test('seeking by pointer and by keyboard', async ({ page }) => {
  await ready(page);
  await playRow(page, 'Første Lys');
  await waitForPlaying(page, 'Første Lys');
  await dock(page, 'toggle-play').click();
  const box = await page.locator('#dock-wave').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(async () => (await state(page)).position).toBeGreaterThan(1.8);
  expect((await state(page)).position).toBeLessThan(2.3);
  await expect(page.locator('#dock-wave')).toHaveAttribute('aria-valuetext', '0:02 of 0:04');
  await page.locator('#dock-wave').focus();
  await page.keyboard.press('Home');
  await expect.poll(async () => (await state(page)).position).toBe(0);
});

test('autoplay advances through the queue, and can be turned off', async ({ page }) => {
  await ready(page);
  await playRow(page, 'Første Lys');
  await waitForPlaying(page, 'Første Lys');
  await waitForPlaying(page, 'Ogg Song');
  await go(page, 'settings');
  await page.locator('[data-pref="autoplay"]').click();
  await expect.poll(async () => { const s = await state(page); return `${s.title} ${s.status} ${s.position}`; }, { timeout: 9000 }).toBe('Ogg Song paused 0');
});

test('repeat one replays, repeat all wraps, off stops at the end', async ({ page }) => {
  await ready(page);
  await playRow(page, 'Wav Song');
  await waitForPlaying(page, 'Wav Song');
  await expect(dock(page, 'next')).toBeDisabled();
  await dock(page, 'cycle-repeat').click();
  await expect(dock(page, 'next')).toBeEnabled();
  await dock(page, 'next').click();
  await waitForPlaying(page, 'Flac Song');
  await dock(page, 'cycle-repeat').click();
  expect((await state(page)).repeat).toBe('one');
  await page.evaluate(async () => { const { engine } = await import('/js/audio-engine.js'); engine.seek(3.6); });
  await expect.poll(async () => { const s = await state(page); return s.title === 'Flac Song' && s.status === 'playing' && s.position < 2; }).toBe(true);
});

test('shuffle keeps every song once and restores the original order', async ({ page }) => {
  await ready(page);
  await playRow(page, 'Første Lys');
  await waitForPlaying(page, 'Første Lys');
  const before = await state(page);
  await dock(page, 'toggle-shuffle').click();
  const during = await state(page);
  expect(during.title).toBe('Første Lys');
  expect([...during.queue].sort()).toEqual([...before.queue].sort());
  await dock(page, 'toggle-shuffle').click();
  const after = await state(page);
  expect(after.queue).toEqual(before.queue);
  expect(after.index).toBe(before.index);
});

test('volume, mute and keyboard shortcuts', async ({ page }) => {
  await ready(page);
  await playRow(page, 'Flac Song');
  await waitForPlaying(page, 'Flac Song');
  await page.keyboard.press('ArrowDown');
  expect((await state(page)).volume).toBeCloseTo(0.75);
  await page.keyboard.press('ArrowUp');
  expect((await state(page)).volume).toBeCloseTo(0.8);
  await page.locator('.dock__volume').fill('30');
  expect((await state(page)).volume).toBeCloseTo(0.3);
  await dock(page, 'toggle-mute').click();
  expect((await state(page)).muted).toBe(true);
  await expect(page.locator('.dock__volume')).toHaveValue('0');
  await dock(page, 'toggle-mute').click();
  await expect(page.locator('.dock__volume')).toHaveValue('30');
  await page.keyboard.press('n');
  await waitForPlaying(page, 'Første Lys');
  await page.keyboard.press('p');
  await waitForPlaying(page, 'Flac Song');
  // Space right after a mouse click must control playback, not press the clicked button again.
  await page.keyboard.press('Space');
  expect((await state(page)).status).toBe('paused');
  // Typing must never trigger shortcuts.
  await page.locator('#search').click();
  await page.keyboard.type('n p m');
  expect(await state(page)).toMatchObject({ title: 'Flac Song', status: 'paused', muted: false });
});

test('rapid skipping leaves exactly one song playing', async ({ page }) => {
  await ready(page);
  await playRow(page, 'Flac Song');
  await page.evaluate(async () => { const { engine } = await import('/js/audio-engine.js'); engine.next(); engine.next(); engine.previous(); engine.next(); });
  await waitForPlaying(page, 'Ogg Song');
});

test('a song whose file vanished is reported and skipped', async ({ page }) => {
  await ready(page);
  await page.evaluate(async () => {
    const { library } = await import('/js/library.js');
    const { storage } = await import('/js/storage.js');
    await storage.delete('audio', library.all().find((t) => t.title === 'Første Lys').id);
  });
  await playRow(page, 'Første Lys');
  await expect(page.locator('.toast--error')).toContainText('Første Lys');
  await waitForPlaying(page, 'Ogg Song');
});

test('Now Playing screen, visualizer data and Media Session', async ({ page }) => {
  await ready(page);
  await playRow(page, 'Første Lys');
  await waitForPlaying(page, 'Første Lys');
  await dock(page, 'cycle-repeat').click();
  await dock(page, 'cycle-repeat').click();
  await page.locator('#dock [aria-label="Expand player"]').click();
  await expect(page.locator('#np')).toBeVisible();
  await expect(page.locator('#np-title')).toHaveText('Første Lys');
  await expect(page.locator('#app')).toHaveJSProperty('inert', true);
  const lit = () => page.locator('#np-visualizer').evaluate((canvas) => {
    if (!canvas.width || !canvas.height) return false; // not laid out yet
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, Math.floor(canvas.height * 0.8));
    return data.some((value) => value > 0);
  });
  await expect.poll(lit).toBe(true); // bars reach above the resting line, so real audio is analysed
  expect(await page.evaluate(() => [navigator.mediaSession.metadata.title, navigator.mediaSession.playbackState])).toEqual(['Første Lys', 'playing']);
  await page.keyboard.press('Escape');
  await expect(page.locator('#np')).toBeHidden();
  await expect(page.locator('#app')).toHaveJSProperty('inert', false);
});

test('queue: play next, reorder, remove and clear', async ({ page }) => {
  await ready(page);
  await playRow(page, 'Flac Song');
  const names = () => page.locator('#queue-list strong').allTextContents();
  await expect.poll(names).toEqual(['Første Lys', 'Ogg Song', 'Wav Song']);
  const grip = page.locator('#queue-list [data-grip]').nth(2);
  const from = await grip.boundingBox();
  const to = await page.locator('#queue-list [data-grip]').first().boundingBox();
  await page.mouse.move(from.x + 8, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(to.x + 8, to.y + 20, { steps: 8 });
  await page.mouse.up();
  await expect.poll(names).toEqual(['Wav Song', 'Første Lys', 'Ogg Song']);
  await page.locator('#queue-list li').nth(1).hover();
  await page.locator('#queue-list [data-action="queue-remove"]').nth(1).click();
  await expect.poll(names).toEqual(['Wav Song', 'Ogg Song']);
  await page.locator('[data-action="queue-clear"]').click();
  await expect(page.locator('#queue')).toContainText('last song in the queue');
});
