import { defineConfig } from '@playwright/test';

// E2E_REUSE=1 keeps servers you started yourself between runs; PW_CHANNEL=chrome uses the installed Chrome.
const reuseExistingServer = !!process.env.E2E_REUSE;

// The apps open in Bangla. The tests find things by their English names, so they start with English chosen; language.spec.ts covers the default.
const english = [{ name: 'bb-lang', value: 'en' }];
const storageState = { cookies: [], origins: ['http://localhost:3000', 'http://localhost:3002'].map((origin) => ({ origin, localStorage: english })) };

export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: 'line',
  use: { storageState, channel: process.env.PW_CHANNEL, trace: 'retain-on-failure', screenshot: 'only-on-failure', actionTimeout: 15_000, navigationTimeout: 60_000 },
  webServer: [
    { command: 'node start-api.mjs', url: 'http://localhost:4000/gateway/health', timeout: 180_000, reuseExistingServer },
    { command: 'pnpm --filter @albarakah/store exec next dev --port 3000', url: 'http://localhost:3000', timeout: 120_000, reuseExistingServer },
    { command: 'pnpm --filter @albarakah/staff exec next dev --port 3001', url: 'http://localhost:3001', timeout: 120_000, reuseExistingServer },
    { command: 'pnpm --filter @albarakah/partner exec next dev --port 3002', url: 'http://localhost:3002/partner/favicon.svg', timeout: 120_000, reuseExistingServer },
  ],
});
