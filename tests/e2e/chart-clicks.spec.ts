import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openFixtureThroughFolderInput } from './openFolder';

async function openObsidianFixture(page: Page, tabName?: string) {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
  if (tabName) {
    await page.getByRole('button', { name: tabName, exact: true }).click();
  }
}

function appliedFilters(page: Page) {
  return page.getByRole('list', { name: 'Applied filters' }).getByRole('listitem');
}

test('clicking a tag adds a tag chip', async ({ page }) => {
  await openObsidianFixture(page, 'Tags');

  await page.getByRole('region', { name: 'Most used tags' }).getByRole('button', { name: 'Add tag onboarding to the filter' }).click();

  await expect(appliedFilters(page)).toHaveText([/onboarding/]);
});

test('clicking a word adds it to the text search', async ({ page }) => {
  await openObsidianFixture(page, 'Words');
  await page.getByLabel(/Hide common English words/).uncheck();

  await page.getByRole('button', { name: 'Add word the to the text search' }).click();

  await expect(page.getByRole('searchbox', { name: 'Search words in notes' })).toHaveValue('the');
});

test('clicking a folder in the tree adds a folder chip', async ({ page }) => {
  await openObsidianFixture(page);

  await page.getByRole('button', { name: 'Add folder Daily to the filter' }).first().click();

  await expect(appliedFilters(page)).toHaveText([/Folder: Daily/]);
});

test('a bar of the folders chart is a button that Enter and Space activate from the keyboard', async ({ page }) => {
  await openObsidianFixture(page);
  const bar = page.getByRole('group', { name: 'Notes per top-level folder' }).getByRole('button').first();

  await bar.focus();
  await expect(bar).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(appliedFilters(page)).toHaveCount(1);
  await expect(appliedFilters(page).first()).toContainText('Folder:');
  await expect(page.getByRole('group', { name: 'Notes per top-level folder' }).locator('[role="button"]:focus')).toHaveCount(1);

  await page.getByRole('button', { name: /Remove filter/ }).click();
  await expect(appliedFilters(page)).toHaveCount(0);
  const redrawnBar = page.getByRole('group', { name: 'Notes per top-level folder' }).getByRole('button').first();
  await redrawnBar.focus();
  await page.keyboard.press('Space');

  await expect(appliedFilters(page)).toHaveCount(1);
});

test('a month bar of the created chart adds a created date range', async ({ page }) => {
  await openObsidianFixture(page, 'Time');

  await page
    .getByRole('group', { name: 'Notes created per month' })
    .getByRole('button', { name: 'Set the created date filter to January 2026' })
    .click();

  await expect(appliedFilters(page)).toHaveText([/2026-01-01/]);
  await expect(page.getByText('2 of 2 notes have a reliable created date')).toBeVisible();
});

test('the Overview and Time tabs with chart choices pass axe', async ({ page }) => {
  await openObsidianFixture(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole('button', { name: 'Time', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Notes created per month' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('a folder branch opens with its chevron and its subfolder adds the whole path', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'hugo');
  await expect(page.getByRole('status').filter({ hasText: /^\d+ of \d+ notes match$/ })).toBeVisible();

  await page.getByRole('button', { name: 'Expand content' }).click();
  await page.getByRole('button', { name: 'Add folder content/posts to the filter' }).click();

  await expect(appliedFilters(page)).toHaveText([/Folder: content\/posts/]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
