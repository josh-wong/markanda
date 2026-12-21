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

/** Left padding in px of every folder list, in document order, keyed by how many folder lists enclose it (the root is depth 1). */
async function readIndentByDepth(page: Page): Promise<Map<number, number>> {
  const entries = await page.evaluate(() =>
    [...document.querySelectorAll('.folder-tree')].map((list) => {
      let depth = 0;
      for (let ancestor: Element | null = list; ancestor; ancestor = ancestor.parentElement) {
        if (ancestor.matches('.folder-tree')) depth += 1;
      }
      return [depth, parseFloat(getComputedStyle(list).paddingLeft)] as const;
    }),
  );
  return new Map(entries);
}

async function openDeepTreeOnOverview(page: Page): Promise<void> {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'deep-tree');
  await expect(page.getByRole('status').filter({ hasText: /^1 of 1 notes? match/ })).toBeVisible();
  await expandEveryTreeBranch(page);
}

test('at 390 px a tree indents its first seven nested levels and stops indenting after that', async ({ page }) => {
  await openDeepTreeOnOverview(page);

  const indentByDepth = await readIndentByDepth(page);

  expect(indentByDepth.get(1)).toBe(0);
  for (let depth = 2; depth <= 8; depth += 1) expect(indentByDepth.get(depth), `depth ${depth}`).toBeGreaterThan(0);
  for (let depth = 9; depth <= 20; depth += 1) expect(indentByDepth.get(depth), `depth ${depth}`).toBe(0);
});

test.describe('on a desktop window', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('a deep tree keeps indenting at every level', async ({ page }) => {
    await openDeepTreeOnOverview(page);

    const indentByDepth = await readIndentByDepth(page);

    for (let depth = 2; depth <= 20; depth += 1) expect(indentByDepth.get(depth), `depth ${depth}`).toBeGreaterThan(0);
  });
});

test('at 390 px the tab bar stays on one row and scrolls the current tab into view', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'deep-tree');
  const lastTab = page.getByRole('button', { name: TAB_NAMES[TAB_NAMES.length - 1], exact: true });
  // A script click, because Playwright's own click would scroll the tab into view and hide a missing effect.
  await lastTab.evaluate((button) => (button as HTMLElement).click());

  const tabList = page.locator('.tab-list');
  const tabTops = await tabList.locator('button').evaluateAll((buttons) => new Set(buttons.map((button) => button.getBoundingClientRect().top)).size);
  expect(tabTops).toBe(1);
  await expect(lastTab).toBeInViewport();
  await expect.poll(() => tabList.evaluate((list) => list.scrollLeft)).toBeGreaterThan(0);
});

test('at 390 px a picked middle tab sits clear of the edge fades, and the first tab scrolls back', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'deep-tree');
  const tabList = page.locator('.tab-list');
  const readFadeClearance = (tabName: string) =>
    tabList.evaluate((list, name) => {
      const tab = [...list.querySelectorAll('button')].find((button) => button.textContent === name)!;
      const fadeSizePx = parseFloat(getComputedStyle(list).scrollPaddingInlineStart);
      const tabBox = tab.getBoundingClientRect();
      const listBox = list.getBoundingClientRect();
      return { fromStart: tabBox.left - listBox.left - fadeSizePx, fromEnd: listBox.right - fadeSizePx - tabBox.right };
    }, tabName);
  // Script clicks, because Playwright's own click would scroll the tab into view and hide a missing effect.
  const middleName = TAB_NAMES[Math.floor(TAB_NAMES.length / 2)] as string;
  await page.getByRole('button', { name: middleName, exact: true }).evaluate((button) => (button as HTMLElement).click());

  const middleClearance = await readFadeClearance(middleName);
  expect(middleClearance.fromStart).toBeGreaterThanOrEqual(-1);
  expect(middleClearance.fromEnd).toBeGreaterThanOrEqual(-1);

  await page.getByRole('button', { name: TAB_NAMES[0], exact: true }).evaluate((button) => (button as HTMLElement).click());
  await expect.poll(() => tabList.evaluate((list) => list.scrollLeft)).toBe(0);
});

test('at 390 px the mouse wheel over the tab bar scrolls it sideways, not the page', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'deep-tree');
  const tabList = page.locator('.tab-list');
  // Hovering waits for the strip to stop moving while the page settles.
  await tabList.hover();
  await page.mouse.wheel(0, 120);

  await expect.poll(() => tabList.evaluate((list) => list.scrollLeft)).toBeGreaterThan(0);
});

test('at 390 px a wheel notch reported in lines still scrolls the tab bar by a usable distance', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'deep-tree');
  const tabList = page.locator('.tab-list');
  await tabList.hover();
  await tabList.evaluate((list) => {
    list.dispatchEvent(new WheelEvent('wheel', { deltaY: 3, deltaMode: WheelEvent.DOM_DELTA_LINE, bubbles: true, cancelable: true }));
  });

  await expect.poll(() => tabList.evaluate((list) => list.scrollLeft)).toBeGreaterThan(20);
});
