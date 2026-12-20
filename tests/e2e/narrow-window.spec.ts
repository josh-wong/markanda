import { expect, test, type Page } from '@playwright/test';
import { TAB_NAMES } from '../../src/tabs';
import { openFixtureThroughFolderInput } from './openFolder';

test.use({ viewport: { width: 390, height: 844 } });

async function expandEveryTreeBranch(page: Page): Promise<void> {
  const closedToggles = page.locator('.tree-toggle[aria-expanded="false"]');
  while ((await closedToggles.count()) > 0) {
    // A handle, because a locator would re-resolve to the next closed toggle once this one opens.
    const toggle = (await closedToggles.first().elementHandle())!;
    await toggle.click();
    // Fails fast on a toggle that does not open, instead of looping until the test times out.
    await expect.poll(() => toggle.getAttribute('aria-expanded')).toBe('true');
  }
}

/** Elements that stick out past the window and are not clipped by a scrolling or hidden ancestor. */
async function listUnclippedOverflowingElements(page: Page): Promise<{ scrollWidth: number; innerWidth: number; culprits: string[] }> {
  return page.evaluate(() => {
    const isClipped = (element: Element) => {
      for (let ancestor = element.parentElement; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
        if (getComputedStyle(ancestor).overflowX !== 'visible') return true;
      }
      return false;
    };
    const culprits = [...document.body.querySelectorAll('*')]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.right > window.innerWidth && !isClipped(element);
      })
      .map((element) => `${element.tagName}.${element.className}`);
    return { scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, culprits };
  });
}

for (const tabName of TAB_NAMES) {
  test(`the ${tabName} tab fits a 390 px window without scrolling sideways, with a deep tree open`, async ({ page }) => {
    await page.goto('/');
    await openFixtureThroughFolderInput(page, 'deep-tree');
    await expect(page.getByRole('status').filter({ hasText: /^1 of 1 notes? match/ })).toBeVisible();
    await page.getByRole('button', { name: tabName, exact: true }).click();
    await expect(page.getByRole('heading', { name: tabName, exact: true, level: 1 })).toBeVisible();
    // The view loads lazily; measuring before it arrives would only measure the fallback.
    await expect(page.getByRole('status').filter({ hasText: /^Loading the .* view/ })).toHaveCount(0);
    await expandEveryTreeBranch(page);

    const { scrollWidth, innerWidth, culprits } = await listUnclippedOverflowingElements(page);

    // The culprits are the failure message: scrollWidth alone doesn't say which one to fix.
    expect(scrollWidth, culprits.slice(0, 10).join(', ')).toBeLessThanOrEqual(innerWidth);
  });
}
