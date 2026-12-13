import { defineConfig, devices } from '@playwright/test';

// Not vite preview's default 4173, so a preview server the developer already
// runs doesn't make --strictPort abort the e2e run.
const E2E_PORT = 4273;
const HOSTED_E2E_PORT = 4274;

// The hosted build under its real hostname, which the browser resolves to 127.0.0.1.
// Google Analytics sends nothing when its pinned cookie domain does not match the page.
const HOSTED_HOSTNAME = 'markanda.080f53.com';
const HOSTED_TEST_MEASUREMENT_ID = 'G-E2ETEST0';
const HOSTED_SPECS = /analytics\.spec\.ts/;

export default defineConfig({
  testDir: 'tests/e2e',
  // A committed test.only would otherwise pass CI while skipping every other test.
  forbidOnly: !!process.env.CI,
  webServer: [
    {
      command: `npm run build && npm run preview -- --port ${E2E_PORT} --strictPort`,
      url: `http://localhost:${E2E_PORT}`,
      // A reused server would skip the build and serve a stale dist/.
      reuseExistingServer: false,
      // The command builds first, which can outlast the 60 second default on a cold machine.
      timeout: 120_000,
    },
    {
      // Vite allows one build and one preview server per project unless told otherwise. Playwright starts
      // both servers at once, so this build can overlap the one above; its own outDir keeps that safe.
      command: `vite build --outDir dist-hosted --emptyOutDir --bypass-lock && vite preview --outDir dist-hosted --port ${HOSTED_E2E_PORT} --strictPort --host 127.0.0.1 --bypass-lock`,
      url: `http://127.0.0.1:${HOSTED_E2E_PORT}`,
      env: { GA_MEASUREMENT_ID: HOSTED_TEST_MEASUREMENT_ID },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
  projects: [
    {
      name: 'chromium',
      testIgnore: HOSTED_SPECS,
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${E2E_PORT}` },
    },
    {
      name: 'chromium-hosted',
      testMatch: HOSTED_SPECS,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://${HOSTED_HOSTNAME}:${HOSTED_E2E_PORT}`,
        launchOptions: { args: [`--host-resolver-rules=MAP ${HOSTED_HOSTNAME} 127.0.0.1`] },
      },
    },
  ],
});
