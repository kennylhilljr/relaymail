import { defineConfig, devices } from '@playwright/test';

const URL = 'http://localhost:4173';
const viewport = { width: 1440, height: 900 };

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // Every test starts by storing the 10,000 conversations of the demo, which takes a busy computer a while.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  // Playwright can't answer requests that a service worker makes, so only offline.spec.ts has it.
  use: { baseURL: URL, trace: 'retain-on-failure', serviceWorkers: 'block' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport } },
    // The Mac app shows mail in WebKit, so the reader has to work there too.
    { name: 'webkit', testMatch: 'reader.spec.ts', use: { ...devices['Desktop Safari'], viewport } },
  ],
  webServer: {
    // The real build, because only that has the content security policy.
    command: 'pnpm --filter @relaymail/web build && pnpm --filter @relaymail/web preview',
    cwd: '..',
    url: URL,
    reuseExistingServer: !process.env.CI,
  },
});
