import { expect, test } from '@playwright/test';
import { TAB_NAMES } from '../../src/tabs';
import { openFixtureThroughFolderInput } from './openFolder';

// The e2e server runs `vite build` without GA_MEASUREMENT_ID, so these run under the
// offline policy that a clone or self-hosted copy ships with.

test('the app opens a folder and shows every tab without a policy violation', async ({ page }) => {
  // Chromium reports each violation, in the page or a worker, as a console error.
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Content Security Policy')) {
      violations.push(message.text());
    }
  });

  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  for (const tabName of TAB_NAMES) {
    await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: tabName }).click();
    await expect(page.getByRole('heading', { level: 1, name: tabName })).toBeVisible();
  }

  expect(violations).toEqual([]);
});

test('the policy blocks a request to another origin', async ({ page }) => {
  await page.goto('/');

  const outcome = await page.evaluate(() =>
    fetch('https://example.com/').then(
      () => 'sent',
      () => 'blocked',
    ),
  );

  expect(outcome).toBe('blocked');
});
