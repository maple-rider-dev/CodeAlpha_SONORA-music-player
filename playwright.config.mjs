import { defineConfig } from '@playwright/test';

const chromeArgs = ['--mute-audio', '--autoplay-policy=no-user-gesture-required'];

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 40000,
  expect: { timeout: 8000 },
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173', viewport: { width: 1440, height: 900 }, acceptDownloads: true, actionTimeout: 6000 },
  webServer: { command: 'node scripts/serve.mjs 4173', url: 'http://localhost:4173', reuseExistingServer: true },
  projects: [
    // Installed Chrome rather than bundled Chromium: only the former has the MP3 and AAC decoders.
    { name: 'chrome', use: { channel: 'chrome', launchOptions: { args: chromeArgs } } },
    { name: 'firefox', testMatch: /smoke/, use: { browserName: 'firefox', launchOptions: { firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.volume_scale': '0.0' } } } },
    // Playwright's WebKit build for Windows cannot play blob: audio or store Blobs in IndexedDB,
    // so it only checks rendering and layout. It is not a substitute for testing real Safari.
    { name: 'webkit', testMatch: /responsive/, grep: /overflows|accessible/, use: { browserName: 'webkit' } },
  ],
});
