import { expect, test } from '@playwright/test';
import { openFixtureThroughFolderInput } from './openFolder';

test('app shell shows the title and every view tab once a folder is open', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'plain');

  await expect(page.getByText('Markanda', { exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Views' }).getByRole('button')).toHaveCount(9);
});

test('selecting a tab marks it as the current view', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'plain');

  await page.getByRole('button', { name: 'Frontmatter' }).click();

  await expect(page.getByRole('button', { name: 'Frontmatter' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 1, name: 'Frontmatter' })).toBeVisible();
});
