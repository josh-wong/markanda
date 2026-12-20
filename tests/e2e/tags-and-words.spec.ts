import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openFixtureThroughFolderInput } from './openFolder';

async function openTab(page: Page, tabName: 'Tags' | 'Words') {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
  await page.getByRole('button', { name: tabName, exact: true }).click();
}

test('the Tags tab lists the most used tags with their note counts', async ({ page }) => {
  await openTab(page, 'Tags');

  const topTags = page.getByRole('region', { name: 'Most used tags' });
  await expect(topTags.getByText('onboarding')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tag tree' })).toBeVisible();
});

test('the Words tab hides English stopwords until the toggle is cleared', async ({ page }) => {
  await openTab(page, 'Words');
  const wordTable = page.getByRole('table', { name: 'Most used words with their counts' });

  await expect(wordTable).toBeVisible();
  await expect(wordTable.getByRole('button', { name: 'Add word the to the text search' })).toHaveCount(0);

  await page.getByLabel(/Hide common English words/).uncheck();

  await expect(wordTable.getByRole('button', { name: 'Add word the to the text search' })).toBeVisible();
});

test('the Tags and Words tabs pass axe', async ({ page }) => {
  await openTab(page, 'Tags');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole('button', { name: 'Words', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Most used words with their counts' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
