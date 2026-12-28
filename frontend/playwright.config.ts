import { defineConfig, devices } from '@playwright/test';

const WEB_PORT = 5273;
const API_PORT = 3101;
const isCI = Boolean(process.env.CI);

/**
 * Drives the built app against the built backend and a disposable PostgreSQL named by
 * TEST_DATABASE_URL. See README.md for how to start one.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  // A retry would hide a flaky test; the trace below shows why one failed instead.
  retries: 0,
  // Creating a project provisions a real database, which is slow on a shared CI machine.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: isCI ? 2 : 4,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${WEB_PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /phone/ },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: /phone/ },
  ],
  webServer: [
    {
      command: 'node e2e/start-backend.mjs',
      url: `http://127.0.0.1:${API_PORT}/api/health/ready`,
      env: { PORT: String(API_PORT) },
      reuseExistingServer: false,
    },
    {
      command: `npm run build && npm run preview -- --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      env: { API_TARGET: `http://127.0.0.1:${API_PORT}` },
      reuseExistingServer: false,
    },
  ],
});
