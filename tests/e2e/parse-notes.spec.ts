import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { openFixtureThroughFolderInput } from './openFolder';

test('opening the Obsidian fixture parses every note in a worker and reports completion', async ({ page }) => {
  await page.goto('/');

  await openFixtureThroughFolderInput(page, 'obsidian');

  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
  // A worker that cannot run the parser reports every file as unreadable, so this catches a broken worker bundle.
  await expect(page.getByText(/could not be read/)).toHaveCount(0);
});

test('opening a folder of one note says "1 note" in the singular', async ({ page }, testInfo) => {
  const folderPath = testInfo.outputPath('one-note');
  await mkdir(folderPath, { recursive: true });
  await writeFile(path.join(folderPath, 'Only.md'), '# Only note\n');
  await page.goto('/');

  await page.getByLabel('Folder input').setInputFiles(folderPath);

  await expect(page.getByRole('status').filter({ hasText: /^1 of 1 notes match$/ })).toBeVisible();
});

test('an empty ignore result shows no progress line', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'logseq');

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Folders to ignore').fill('logseq\njournals\npages');
  await page.getByRole('button', { name: 'Save and rescan' }).click();

  await expect(page.getByText('Opened logseq: 0 files to scan.')).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await expect(page.getByText(/^Parsed /)).toHaveCount(0);
});

test('a parser worker that fails to start leaves an error instead of a stuck progress bar', async ({ page }) => {
  await page.addInitScript(() => {
    window.Worker = class {
      constructor() {
        throw new Error('workers are blocked');
      }
    } as unknown as typeof Worker;
  });
  await page.goto('/');

  await openFixtureThroughFolderInput(page, 'obsidian');

  await expect(page.getByRole('alert')).toHaveText('Could not parse the notes: workers are blocked');
});
