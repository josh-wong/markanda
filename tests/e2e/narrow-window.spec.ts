import { expect, test } from '@playwright/test';
import { TAB_NAMES } from '../../src/tabs';
import { openFixtureThroughFolderInput } from './openFolder';

test.use({ viewport: { width: 390, height: 844 } });

for (const tabName of TAB_NAMES) {
  test(`the ${tabName} tab fits a 390 px window without scrolling sideways`, async ({ page }) => {
    await page.goto('/');
    await openFixtureThroughFolderInput(page, 'obsidian');
    await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
    await page.getByRole('button', { name: tabName, exact: true }).click();
    await expect(page.getByRole('heading', { name: tabName, exact: true, level: 1 })).toBeVisible();

    const overflowingElements = await page.evaluate(() =>
      [...document.body.querySelectorAll('*')]
        .filter((element) => element.getBoundingClientRect().right > window.innerWidth)
        .map((element) => `${element.tagName}.${element.className}`),
    );
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));

    // The overflowing elements are the failure message: scrollWidth alone doesn't say which one to fix.
    expect(scrollWidth, overflowingElements.slice(0, 10).join(', ')).toBeLessThanOrEqual(innerWidth);
  });
}
