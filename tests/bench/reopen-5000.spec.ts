import { existsSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const BENCH_FOLDER = path.join(import.meta.dirname, '..', '..', 'bench-output', 'notes-5000');
const NOTE_COUNT = 5000;
// Performance budget from the PRD and design doc.
const MAX_REOPEN_SECONDS = 3;

/** How many notes the cache holds. Zero before the app has created its database. */
function cachedNoteCount(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const databases = await indexedDB.databases();
    if (!databases.some((database) => database.name === 'markanda-cache')) {
      return 0;
    }
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('markanda-cache');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const count = await new Promise<number>((resolve, reject) => {
      const request = database.transaction('notes').objectStore('notes').count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    return count;
  });
}

test(`reopening an unchanged folder of ${NOTE_COUNT} notes stays inside the time budget`, async ({ page }) => {
  test.skip(!existsSync(BENCH_FOLDER), 'Run `npm run bench:generate` first to create the 5,000-note folder.');
  const noteCountText = NOTE_COUNT.toLocaleString('en');
  await page.goto('/');
  await page.getByLabel('Folder input').setInputFiles(BENCH_FOLDER);
  await expect(page.getByRole('status').filter({ hasText: new RegExp(`^${noteCountText} of ${noteCountText} notes match$`) })).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => cachedNoteCount(page), { timeout: 60_000 }).toBe(NOTE_COUNT);
  await page.reload();

  const startedAt = Date.now();
  await page.getByLabel('Folder input').setInputFiles(BENCH_FOLDER);
  await expect(page.getByText(`Parsed ${noteCountText} notes. ${noteCountText} were unchanged`)).toBeVisible({ timeout: 60_000 });
  const reopenSeconds = (Date.now() - startedAt) / 1000;

  console.log(`Reopened ${NOTE_COUNT} unchanged notes in ${reopenSeconds.toFixed(1)} s`);
  expect(reopenSeconds).toBeLessThanOrEqual(MAX_REOPEN_SECONDS);
});
