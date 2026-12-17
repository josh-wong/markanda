import { expect, test, type Page } from '@playwright/test';
import { openFixtureThroughFolderInput } from './openFolder';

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
  await expect(page.getByText('Parsed 4 notes.')).toBeVisible();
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

test('Clear cache deletes every stored record', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect.poll(async () => (await readCache(page)).valueCount).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Clear cache' }).click();

  await expect(page.getByText('Cache cleared.')).toBeVisible();
  expect((await readCache(page)).valueCount).toBe(0);
});
