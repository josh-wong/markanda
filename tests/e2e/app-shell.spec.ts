import { expect, test } from '@playwright/test';

test('empty app shell shows the title and every view tab', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1, name: 'Markanda' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Views' }).getByRole('button')).toHaveCount(9);
});

test('selecting a tab marks it as the current view', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('button', { name: 'Frontmatter' }).click();

  await expect(page.getByRole('button', { name: 'Frontmatter' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 2, name: 'Frontmatter' })).toBeVisible();
});
