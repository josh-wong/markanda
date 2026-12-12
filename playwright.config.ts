import { defineConfig, devices } from '@playwright/test';

// Not vite preview's default 4173, so a preview server the developer already
// runs doesn't make --strictPort abort the e2e run.
const E2E_PORT = 4273;

export default defineConfig({
  testDir: 'tests/e2e',
  // A committed test.only would otherwise pass CI while skipping every other test.
  forbidOnly: !!process.env.CI,
  webServer: {
    command: `npm run build && npm run preview -- --port ${E2E_PORT} --strictPort`,
    url: `http://localhost:${E2E_PORT}`,
    // A reused server would skip the build and serve a stale dist/.
    reuseExistingServer: false,
    // The command builds first, which can outlast the 60 second default on a cold machine.
    timeout: 120_000,
  },
  use: { baseURL: `http://localhost:${E2E_PORT}` },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
