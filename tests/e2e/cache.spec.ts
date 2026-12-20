import { cp, rm } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FIXTURES_DIR, openFixtureThroughFolderInput } from './openFolder';

/**
 * Every value in the cache database, as lowercase JSON with term counts spelled out. Never
 * creates the database, because one created here without the app's stores would break the app.
 */
function readCache(page: Page): Promise<{ valueCount: number; json: string }> {
  return page.evaluate(async () => {
    const databases = await indexedDB.databases();
    if (!databases.some((database) => database.name === 'markanda-cache')) {
      return { valueCount: 0, json: '[]' };
    }
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('markanda-cache');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const storeNames = [...database.objectStoreNames];
    const transaction = database.transaction(storeNames);
    const values = await Promise.all(
      storeNames.map(
        (storeName) =>
          new Promise<unknown[]>((resolve, reject) => {
            const request = transaction.objectStore(storeName).getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          }),
      ),
    );
    database.close();
    const allValues = values.flat();
    const json = JSON.stringify(allValues, (_key, value: unknown) => (value instanceof Uint32Array ? [...value] : value));
    return { valueCount: allValues.length, json: json.toLowerCase() };
  });
}

test('reopening an unchanged folder after a reload takes every note from the cache', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
  // The cache is written after the scan finishes, so wait for it before leaving the page.
  await expect.poll(async () => (await readCache(page)).valueCount).toBeGreaterThan(0);

  await page.reload();
  await openFixtureThroughFolderInput(page, 'obsidian');

  await expect(page.getByText('Parsed 4 notes. 4 were unchanged since the last scan, so they came from the cache.')).toBeVisible();
  await page.getByRole('button', { name: 'Tags' }).click();
  await expect(page.getByRole('main')).toContainText('getting-started');
});

test('the cache in the browser holds no sentence of a note', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect.poll(async () => (await readCache(page)).valueCount).toBeGreaterThan(0);

  const { json } = await readCache(page);

  // A sentence from Welcome.md, and its title and a tag, which the cache is meant to keep.
  expect([json.includes('this vault tests obsidian conventions'), json.includes('welcome'), json.includes('getting-started')]).toEqual([
    false,
    true,
    true,
  ]);
});

test('reopening a folder after notes with most of its words were deleted drops those words from the cache', async ({ page }, testInfo) => {
  const folderPath = testInfo.outputPath('obsidian');
  await cp(path.join(FIXTURES_DIR, 'obsidian'), folderPath, { recursive: true });
  await page.goto('/');
  await page.getByLabel('Folder input').setInputFiles(folderPath);
  // "standup" is a word only the daily note uses.
  await expect.poll(async () => (await readCache(page)).json).toContain('"standup"');

  // Two of four, because a folder input folder that keeps under half its cached paths is cached as a new folder.
  await Promise.all(['Projects/Garden.md', 'Daily/2026-01-05.md'].map((notePath) => rm(path.join(folderPath, notePath))));
  await page.getByLabel('Folder input').setInputFiles(folderPath);

  await expect.poll(async () => (await readCache(page)).json).not.toContain('"standup"');
  expect((await readCache(page)).json).toContain('"pick"');
});

test('reopening a folder after three of its four notes were deleted keeps only the remaining note in the cache', async ({ page }, testInfo) => {
  const folderPath = testInfo.outputPath('obsidian');
  await cp(path.join(FIXTURES_DIR, 'obsidian'), folderPath, { recursive: true });
  await page.goto('/');
  await page.getByLabel('Folder input').setInputFiles(folderPath);
  await expect.poll(async () => (await readCache(page)).json).toContain('"standup"');

  // Under half of the cached paths stay listed, so the scan is cached as a new folder.
  await Promise.all(['Projects/Garden.md', 'Daily/2026-01-05.md', 'Welcome.md'].map((notePath) => rm(path.join(folderPath, notePath))));
  await page.getByLabel('Folder input').setInputFiles(folderPath);

  await expect.poll(async () => (await readCache(page)).json).not.toContain('"standup"');
  const { json } = await readCache(page);
  // "onboarding" is a tag only Welcome.md has, and "pick" a word of the remaining note.
  expect([json.match(/"rootname"/g)?.length, json.includes('"onboarding"'), json.includes('"pick"')]).toEqual([1, false, true]);
});

test('Clear cache deletes every stored record', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect.poll(async () => (await readCache(page)).valueCount).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Clear cache' }).click();

  await expect(page.getByText('Cache cleared.')).toBeVisible();
  expect((await readCache(page)).valueCount).toBe(0);
});
