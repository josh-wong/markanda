import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openFixtureThroughFolderInput } from './openFolder';

async function openFrontmatterTab(page: Page) {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Frontmatter', exact: true }).click();
}

test('the Frontmatter tab lists each key with its type and coverage', async ({ page }) => {
  await openFrontmatterTab(page);

  const tagsRow = page.getByRole('row', { name: /^tags/ });
  await expect(tagsRow).toContainText('list');
  await expect(tagsRow).toContainText('50%');
  await expect(page.getByRole('row', { name: /^created/ })).toContainText('date');
});

test('the Frontmatter tab flags tag against tags without merging them', async ({ page }) => {
  await openFrontmatterTab(page);

  await expect(page.getByRole('region', { name: 'Possible duplicate keys' })).toContainText('tags');
  await expect(page.getByRole('row', { name: /^tags/ })).toContainText('1 variant key');
  await expect(page.getByRole('row', { name: /^tag / })).toContainText('1 variant key');
});

test('selecting a key shows its values, and the missing-notes button filters to the notes without it', async ({ page }) => {
  await openFrontmatterTab(page);

  await page.getByRole('row', { name: /^status/ }).getByRole('button').click();
  const detail = page.getByRole('region', { name: 'status' });
  await expect(detail.getByText('active')).toBeVisible();
  await expect(detail.getByText('draft')).toBeVisible();

  await detail.getByRole('button', { name: /without it/ }).click();

  await expect(page.getByText('of 4 notes match')).toBeVisible();
});

test('the Frontmatter tab passes axe', async ({ page }) => {
  await openFrontmatterTab(page);
  await expect(page.getByRole('table', { name: 'Frontmatter keys' })).toBeVisible();

  const { violations } = await new AxeBuilder({ page }).analyze();

  expect(violations).toEqual([]);
});

test('choosing a frontmatter value again removes it, from the keyboard, and the tab passes axe in both themes', async ({ page }) => {
  await openFrontmatterTab(page);
  await page.getByRole('row', { name: /^status/ }).getByRole('button').click();
  const detail = page.getByRole('region', { name: 'status' });
  const appliedFilters = page.getByRole('list', { name: 'Applied filters' }).getByRole('listitem');

  await detail.getByRole('button', { name: 'Add status draft to the filter' }).focus();
  await page.keyboard.press('Enter');
  await expect(appliedFilters).toHaveCount(1);
  const chosen = detail.getByRole('button', { name: 'Remove status draft from the filter' });
  await expect(chosen).toHaveAttribute('aria-pressed', 'true');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }

  await chosen.focus();
  await page.keyboard.press('Space');

  await expect(appliedFilters).toHaveCount(0);
  await expect(detail.getByRole('button', { name: 'Add status draft to the filter' })).toHaveAttribute('aria-pressed', 'false');
});
