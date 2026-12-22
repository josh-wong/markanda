import { expect, test } from '@playwright/test';
import { TAB_NAMES, TAB_SUMMARIES } from '../../src/tabs';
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

test('every tab shows its plain-language summary under the heading', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'plain');

  for (const tabName of TAB_NAMES) {
    await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: tabName, exact: true }).click();
    await expect(page.getByText(TAB_SUMMARIES[tabName], { exact: true })).toBeVisible();
  }
});

test('a finished scan hides the opened line', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'plain');

  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
  await expect(page.getByText(/^Opened plain: /)).toHaveCount(0);
});

test('the page links an SVG favicon that the server returns, with no failing request', async ({ page }) => {
  const failedUrls: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 400) {
      failedUrls.push(response.url());
    }
  });
  await page.goto('/');

  const iconUrl = await page.locator('link[rel="icon"]').evaluate((link: HTMLLinkElement) => link.href);
  const icon = await page.request.get(iconUrl);

  expect(icon.status()).toBe(200);
  expect(icon.headers()['content-type']).toContain('image/svg+xml');
  expect(failedUrls).toEqual([]);
});
