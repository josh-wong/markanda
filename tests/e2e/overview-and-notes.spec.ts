import { expect, test, type Page } from '@playwright/test';
import { openFixtureThroughFolderInput } from './openFolder';

async function openObsidianFixture(page: Page) {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
}

test('the Overview totals follow the filter', async ({ page }) => {
  await openObsidianFixture(page);
  await expect(page.getByText('of 4 in the folder')).toBeVisible();
  const noteCard = page.locator('.stat-card', { hasText: 'Notes' }).first();
  await expect(noteCard.locator('.stat-value')).toHaveText('4');

  await page.getByRole('button', { name: '+ Add filter' }).click();
  await page.getByRole('combobox', { name: 'Search folders' }).press('Enter');

  await expect(noteCard.locator('.stat-value')).toHaveText('1');
});

test('the Notes tab lists every note and a row opens the detail drawer', async ({ page }) => {
  await openObsidianFixture(page);
  await page.getByRole('button', { name: 'Notes', exact: true }).click();

  await expect(page.getByRole('row')).toHaveCount(5);
  await page.getByRole('row').nth(1).getByRole('button').click();

  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText('Path')).toBeVisible();
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(drawer).toBeHidden();
});

test('the drawer close button stays in view while a long note scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 300 });
  await openObsidianFixture(page);
  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  await page.getByRole('row').nth(1).getByRole('button').click();
  const drawer = page.getByRole('dialog');

  await drawer.evaluate((element) => element.scrollTo(0, element.scrollHeight));

  await expect(drawer.getByRole('button', { name: 'Close' })).toBeInViewport();
});

test('the drawer fits the window, so the end of a long note can be scrolled into view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 300 });
  await openObsidianFixture(page);
  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  await page.getByRole('row').nth(1).getByRole('button').click();
  const drawer = page.getByRole('dialog');

  const drawerBottom = await drawer.evaluate((element) => element.getBoundingClientRect().bottom);

  expect(drawerBottom).toBeLessThanOrEqual(300);
});

test('clicking the backdrop closes the drawer', async ({ page }) => {
  await openObsidianFixture(page);
  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  await page.getByRole('row').nth(1).getByRole('button').click();
  await expect(page.getByRole('dialog')).toBeVisible();

  await page.mouse.click(20, 400);

  await expect(page.getByRole('dialog')).toBeHidden();
});

test('clicking a column header sorts the notes and marks the sort direction', async ({ page }) => {
  await openObsidianFixture(page);
  await page.getByRole('button', { name: 'Notes', exact: true }).click();

  const wordsHeader = page.getByRole('columnheader', { name: /Words/ });
  await wordsHeader.getByRole('button').click();
  await expect(wordsHeader).toHaveAttribute('aria-sort', 'ascending');
  await wordsHeader.getByRole('button').click();

  await expect(wordsHeader).toHaveAttribute('aria-sort', 'descending');
});

test('the open note drawer comes back after a rescan, because it is kept by path', async ({ page }) => {
  await openObsidianFixture(page);
  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  await page.getByRole('row').nth(1).getByRole('button').click();
  const drawer = page.getByRole('dialog');
  const openTitle = await drawer.getByRole('heading', { level: 2 }).innerText();

  // The modal drawer blocks pointer clicks, but a rescan can still start from a dropped folder.
  await page.getByRole('button', { name: 'Rescan' }).evaluate((button: HTMLElement) => button.click());

  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
  await expect(drawer.getByRole('heading', { level: 2 })).toHaveText(openTitle);
});

test('Escape closes the drawer and forgets the note', async ({ page }) => {
  await openObsidianFixture(page);
  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  await page.getByRole('row').nth(1).getByRole('button').click();
  await expect(page.getByRole('dialog')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  await page.getByRole('button', { name: 'Rescan' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
});
