import { defineConfig } from '@playwright/test';

// Browser tests of the web UI (test/ui/*.ui.ts). `npm run test:ui` builds the
// app first; Playwright then starts dist/main.js on its own port with an
// in-memory database, so the tests never touch data/assets.sqlite.
//
//   npm run test:ui                         every browser
//   npm run test:ui -- --project=firefox    one browser
//   npx playwright show-report              the HTML report of the last run
//
// Environment:
//   UI_PORT         the port for the test app (default 3999)
//   UI_SCREENSHOTS  a folder to save screenshots of a few states into

const port = Number(process.env.UI_PORT ?? 3999);
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: './test/ui',
  // Not *.spec.ts: Vitest runs those.
  testMatch: '**/*.ui.ts',
  // Every test empties the shared database first, so they run one at a time.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    viewport: { width: 1100, height: 680 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    // The Edge installed on this machine.
    { name: 'edge', use: { browserName: 'chromium', channel: 'msedge' } },
    // Playwright's own Firefox build: `npx playwright install firefox`.
    { name: 'firefox', use: { browserName: 'firefox' } },
  ],
  webServer: {
    command: 'node dist/main.js',
    url: `${baseURL}/api/categories`,
    env: { PORT: String(port), DB_PATH: ':memory:' },
    // Never test against an app that is already running: it may hold real data.
    reuseExistingServer: false,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
