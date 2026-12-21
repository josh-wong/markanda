import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openFixtureThroughFolderInput } from './openFolder';

async function openObsidianFixture(page: Page, url = '/') {
  await page.goto(url);
  await openFixtureThroughFolderInput(page, 'obsidian');
  // A link in the URL may filter the notes, so the match count isn't always "4 of 4". The scan summary is, and a rescan that reuses the cache only appends to it.
  await expect(page.getByText('Parsed 4 notes.')).toBeAttached();
}

function appliedFilters(page: Page) {
  return page.getByRole('list', { name: 'Applied filters' }).getByRole('listitem');
}

async function addDailyFolderFilter(page: Page) {
  await page.getByRole('button', { name: 'Add folder Daily to the filter' }).first().click();
  await expect(appliedFilters(page)).toHaveText([/Folder: Daily/]);
}

function viewsDialog(page: Page) {
  return page.getByRole('dialog', { name: 'Saved views' });
}

test('the hash holds a versioned copy of the filter while a filter is applied and goes away when it is cleared', async ({ page }) => {
  await openObsidianFixture(page);

  await addDailyFolderFilter(page);
  await expect.poll(() => new URL(page.url()).hash).toMatch(/^#v1\.[A-Za-z0-9_-]+$/);
  expect(page.url()).not.toContain('Daily');

  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect.poll(() => new URL(page.url()).hash).toBe('');
});

test('opening a copied link in a new tab and loading the same folder restores the filters', async ({ page, context }) => {
  await openObsidianFixture(page);
  await addDailyFolderFilter(page);
  await expect.poll(() => new URL(page.url()).hash).not.toBe('');
  const link = page.url();

  const newTab = await context.newPage();
  await openObsidianFixture(newTab, link);

  await expect(appliedFilters(newTab)).toHaveText([/Folder: Daily/]);
});

test('opening a link and loading another folder shows a notice and applies no filters', async ({ page, context }) => {
  await openObsidianFixture(page);
  await addDailyFolderFilter(page);
  await expect.poll(() => new URL(page.url()).hash).not.toBe('');
  const link = page.url();

  const newTab = await context.newPage();
  await newTab.goto(link);
  await openFixtureThroughFolderInput(newTab, 'plain');

  await expect(newTab.getByRole('status').filter({ hasText: 'That link was made for the folder "obsidian"' })).toBeVisible();
  await expect(appliedFilters(newTab)).toHaveCount(0);
  expect(newTab.url()).toBe(link);
});

test('filtering another folder drops the waiting link and its notice', async ({ page, context }) => {
  await openObsidianFixture(page);
  await addDailyFolderFilter(page);
  await expect.poll(() => new URL(page.url()).hash).not.toBe('');
  const link = page.url();

  const newTab = await context.newPage();
  await newTab.goto(link);
  await openFixtureThroughFolderInput(newTab, 'plain');
  const notice = newTab.getByRole('status').filter({ hasText: 'That link was made for the folder "obsidian"' });
  await expect(notice).toBeVisible();

  await newTab.getByRole('searchbox', { name: 'Search words in notes' }).fill('todo');

  await expect(notice).toBeHidden();
  await expect.poll(() => new URL(newTab.url()).hash).not.toBe(new URL(link).hash);
});

test('pasting a link for another folder into a filtered page keeps the address on the filter shown', async ({ page, context }) => {
  await openObsidianFixture(page);
  await addDailyFolderFilter(page);
  await expect.poll(() => new URL(page.url()).hash).not.toBe('');
  const otherFolderHash = new URL(page.url()).hash;

  const newTab = await context.newPage();
  await newTab.goto('/');
  await openFixtureThroughFolderInput(newTab, 'plain');
  await newTab.getByRole('searchbox', { name: 'Search words in notes' }).fill('todo');
  await expect.poll(() => new URL(newTab.url()).hash).toMatch(/^#v1\./);
  const shownFilterHash = new URL(newTab.url()).hash;

  await newTab.evaluate((linkHash) => {
    window.location.hash = linkHash;
  }, otherFolderHash);

  await expect(newTab.getByRole('status').filter({ hasText: 'That link was made for the folder "obsidian"' })).toBeVisible();
  await expect.poll(() => new URL(newTab.url()).hash).toBe(shownFilterHash);
});

test('clearing the filter while a link for another folder waits puts that link back in the address', async ({ page, context }) => {
  await openObsidianFixture(page);
  await addDailyFolderFilter(page);
  await expect.poll(() => new URL(page.url()).hash).not.toBe('');
  const otherFolderHash = new URL(page.url()).hash;

  const newTab = await context.newPage();
  await newTab.goto('/');
  await openFixtureThroughFolderInput(newTab, 'plain');
  await newTab.getByRole('searchbox', { name: 'Search words in notes' }).fill('todo');
  await expect.poll(() => new URL(newTab.url()).hash).toMatch(/^#v1\./);
  await newTab.evaluate((linkHash) => {
    window.location.hash = linkHash;
  }, otherFolderHash);
  await expect(newTab.getByRole('status').filter({ hasText: 'That link was made for the folder "obsidian"' })).toBeVisible();

  await newTab.getByRole('button', { name: 'Clear all' }).click();

  await expect.poll(() => new URL(newTab.url()).hash).toBe(otherFolderHash);
});

test('listing the folder again after a settings change keeps a link for another folder waiting', async ({ page, context }) => {
  await openObsidianFixture(page);
  await addDailyFolderFilter(page);
  await expect.poll(() => new URL(page.url()).hash).not.toBe('');
  const otherFolderHash = new URL(page.url()).hash;

  const newTab = await context.newPage();
  await newTab.goto('/');
  await openFixtureThroughFolderInput(newTab, 'plain');
  await newTab.getByRole('searchbox', { name: 'Search words in notes' }).fill('todo');
  await expect.poll(() => new URL(newTab.url()).hash).toMatch(/^#v1\./);
  await newTab.evaluate((linkHash) => {
    window.location.hash = linkHash;
  }, otherFolderHash);
  const notice = newTab.getByRole('status').filter({ hasText: 'That link was made for the folder "obsidian"' });
  await expect(notice).toBeVisible();

  await newTab.getByRole('button', { name: 'Settings' }).click();
  await newTab.getByLabel('Folders to ignore, one per line').fill('archive');
  await newTab.getByRole('button', { name: 'Save and rescan' }).click();

  // The folder has four notes, so three means it was listed again without the ignored folder.
  await expect(newTab.getByText('Parsed 3 notes.')).toBeAttached();
  await expect(notice).toBeVisible();
});

test('pasting a link into a page that already has the same folder open applies its filters', async ({ page, context }) => {
  await openObsidianFixture(page);
  await addDailyFolderFilter(page);
  await expect.poll(() => new URL(page.url()).hash).not.toBe('');
  const { hash } = new URL(page.url());

  const newTab = await context.newPage();
  await openObsidianFixture(newTab);
  await expect(appliedFilters(newTab)).toHaveCount(0);
  await newTab.evaluate((linkHash) => {
    window.location.hash = linkHash;
  }, hash);

  await expect(appliedFilters(newTab)).toHaveText([/Folder: Daily/]);
});

test('a hash that is not a link survives opening a folder', async ({ page }) => {
  await openObsidianFixture(page, '/#section');

  expect(new URL(page.url()).hash).toBe('#section');
});

test('opening a link that was cut short says it could not be read', async ({ page }) => {
  await page.goto('/#v1.AAAA');

  await expect(page.getByRole('status').filter({ hasText: 'That link could not be read' })).toBeVisible();
});

test('a hash shaped like a link that does not decode survives opening a folder', async ({ page }) => {
  await openObsidianFixture(page, '/#v1.AAAA');

  expect(new URL(page.url()).hash).toBe('#v1.AAAA');
});

test('Copy view link puts a link that restores the filter on the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openObsidianFixture(page);
  await addDailyFolderFilter(page);

  await page.getByRole('button', { name: 'Saved views' }).click();
  await viewsDialog(page).getByRole('button', { name: 'Copy view link' }).click();
  await expect(viewsDialog(page).getByRole('status')).toContainText('Link copied');
  const copiedLink = await page.evaluate(() => navigator.clipboard.readText());

  const newTab = await context.newPage();
  await openObsidianFixture(newTab, copiedLink);
  await expect(appliedFilters(newTab)).toHaveText([/Folder: Daily/]);
});

test('a saved view survives a reload and applies its filter', async ({ page }) => {
  await openObsidianFixture(page);
  await addDailyFolderFilter(page);
  await page.getByRole('button', { name: 'Saved views' }).click();
  await viewsDialog(page).getByLabel('Name for this view').fill('Daily only');
  await viewsDialog(page).getByRole('button', { name: 'Save view' }).click();
  await expect(viewsDialog(page).getByRole('status')).toHaveText('Saved "Daily only".');

  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
  await expect(appliedFilters(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Saved views' }).click();
  await viewsDialog(page).getByRole('button', { name: 'Apply view: Daily only' }).click();

  await expect(appliedFilters(page)).toHaveText([/Folder: Daily/]);
});

test('saving under a name that is already saved says it replaced that view', async ({ page }) => {
  await openObsidianFixture(page);
  await addDailyFolderFilter(page);
  await page.getByRole('button', { name: 'Saved views' }).click();
  await viewsDialog(page).getByLabel('Name for this view').fill('Daily only');
  await viewsDialog(page).getByRole('button', { name: 'Save view' }).click();

  await viewsDialog(page).getByLabel('Name for this view').fill('Daily only');
  await viewsDialog(page).getByRole('button', { name: 'Save view' }).click();

  await expect(viewsDialog(page).getByRole('status')).toHaveText('Replaced the view "Daily only" with the filters on screen.');
  await expect(viewsDialog(page).getByRole('button', { name: 'Apply view: Daily only' })).toHaveCount(1);
});

test('a deleted view is gone after a reload', async ({ page }) => {
  await openObsidianFixture(page);
  await addDailyFolderFilter(page);
  await page.getByRole('button', { name: 'Saved views' }).click();
  await viewsDialog(page).getByLabel('Name for this view').fill('Daily only');
  await viewsDialog(page).getByRole('button', { name: 'Save view' }).click();
  await viewsDialog(page).getByRole('button', { name: 'Delete view: Daily only' }).click();

  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Saved views' }).click();

  await expect(viewsDialog(page).getByText('No saved views for this folder yet.')).toBeVisible();
});

test('the open Saved views dialog passes axe', async ({ page }) => {
  await openObsidianFixture(page);
  await addDailyFolderFilter(page);
  await page.getByRole('button', { name: 'Saved views' }).click();
  await viewsDialog(page).getByLabel('Name for this view').fill('Daily only');
  await viewsDialog(page).getByRole('button', { name: 'Save view' }).click();

  const results = await new AxeBuilder({ page }).analyze();

  expect(results.violations).toEqual([]);
});

test('opening Saved views focuses the name field, and Close returns focus to the button', async ({ page }) => {
  await openObsidianFixture(page);
  const openButton = page.getByRole('button', { name: 'Saved views' });

  await openButton.click();
  await expect(viewsDialog(page).getByRole('textbox', { name: 'Name for this view' })).toBeFocused();
  await viewsDialog(page).getByRole('button', { name: 'Close' }).click();

  await expect(viewsDialog(page)).toBeHidden();
  await expect(openButton).toBeFocused();
});
