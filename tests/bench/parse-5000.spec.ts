import { existsSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const BENCH_FOLDER = path.join(import.meta.dirname, '..', '..', 'bench-output', 'notes-5000');
const NOTE_COUNT = 5000;
// Performance budget from the PRD and design doc.
const MAX_PARSE_SECONDS = 10;
const MAX_HEAP_MEGABYTES = 500;
const BYTES_PER_MEGABYTE = 1024 * 1024;

test(`a cold parse of ${NOTE_COUNT} notes stays inside the time and memory budget`, async ({ page }) => {
  test.skip(!existsSync(BENCH_FOLDER), 'Run `npm run bench:generate` first to create the 5,000-note folder.');
  await page.goto('/');

  const startedAt = Date.now();
  await page.getByLabel('Folder input').setInputFiles(BENCH_FOLDER);
  await expect(page.getByRole('status').filter({ hasText: new RegExp(`^${NOTE_COUNT.toLocaleString('en')} of ${NOTE_COUNT.toLocaleString('en')} notes match$`) })).toBeVisible({ timeout: 60_000 });
  const parseSeconds = (Date.now() - startedAt) / 1000;

  // Main thread only: Chromium exposes no per-worker heap, and the workers keep no note text between batches.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('HeapProfiler.collectGarbage');
  const { metrics } = await cdp.send('Performance.getMetrics');
  const heapBytes = metrics.find((metric) => metric.name === 'JSHeapUsedSize')?.value;
  expect(heapBytes, 'Chromium reported no JSHeapUsedSize metric').toBeDefined();
  const heapMegabytes = (heapBytes ?? 0) / BYTES_PER_MEGABYTE;

  console.log(`Parsed ${NOTE_COUNT} notes in ${parseSeconds.toFixed(1)} s; main-thread JS heap ${heapMegabytes.toFixed(0)} MB`);
  expect(parseSeconds).toBeLessThanOrEqual(MAX_PARSE_SECONDS);
  expect(heapMegabytes).toBeLessThan(MAX_HEAP_MEGABYTES);
});
