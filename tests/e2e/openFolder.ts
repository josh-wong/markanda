import path from 'node:path';
import type { Page } from '@playwright/test';

export const FIXTURES_DIR = path.join(import.meta.dirname, '..', '..', 'fixtures');

/** Loads a fixture folder through the folder input, the path every browser supports. */
export async function openFixtureThroughFolderInput(page: Page, fixtureName: string): Promise<void> {
  await page.getByLabel('Folder input').setInputFiles(path.join(FIXTURES_DIR, fixtureName));
}
