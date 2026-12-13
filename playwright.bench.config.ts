import { defineConfig, devices } from '@playwright/test';

// Separate from the e2e config so CI never runs the 5,000-note benchmark, which needs
// `npm run bench:generate` first. The port differs from the e2e one so the two can coexist.
const BENCH_PORT = 4373;

export default defineConfig({
  testDir: 'tests/bench',
  // The index benchmark in the same folder is a Vitest file, run by `npm run bench:index`.
  testMatch: '**/*.spec.ts',
  timeout: 120_000,
  webServer: {
    command: `npm run build && npm run preview -- --port ${BENCH_PORT} --strictPort`,
    url: `http://localhost:${BENCH_PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
  use: { baseURL: `http://localhost:${BENCH_PORT}` },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
