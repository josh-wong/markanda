import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openFixtureThroughFolderInput } from './openFolder';

async function openObsidianFixture(page: Page) {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
}

// A box that is wholly on or off screen would let the scroll tests pass without the drawer ever needing to move.
async function expectToRunBehindActionBar(field: Locator) {
  const { topPx, bottomPx, actionBarTopPx } = await field.evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    const actionBarTop = element.closest('dialog')!.querySelector('.dialog-actions')!.getBoundingClientRect().top;
    return { topPx: top, bottomPx: bottom, actionBarTopPx: actionBarTop };
  });
  expect(topPx).toBeLessThan(actionBarTopPx);
  expect(bottomPx).toBeGreaterThan(actionBarTopPx);
}

async function pickTheme(page: Page, themeName: 'Light' | 'Dark') {
  const themeButton = page.getByRole('button', { name: /^Theme:/ });
  if (!(await themeButton.getAttribute('aria-label'))?.startsWith(`Theme: ${themeName}`)) {
    await themeButton.click();
  }
}

test('the Overview passes axe in the light and the dark theme', async ({ page }) => {
  await openObsidianFixture(page);
  await expect(page.getByRole('group', { name: 'Notes per top-level folder' })).toBeVisible();

  for (const themeName of ['Light', 'Dark'] as const) {
    await pickTheme(page, themeName);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations, themeName).toEqual([]);
  }
});

test('the Notes tab passes axe', async ({ page }) => {
  await openObsidianFixture(page);
  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Notes' })).toBeVisible();

  const { violations } = await new AxeBuilder({ page }).analyze();

  expect(violations).toEqual([]);
});

test('the data table toggle swaps the chart for a table of the same numbers', async ({ page }) => {
  await openObsidianFixture(page);

  await page.getByRole('button', { name: 'Show data table' }).click();

  await expect(page.getByRole('table', { name: 'Notes per top-level folder' })).toBeVisible();
  await expect(page.getByRole('row', { name: 'Daily 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Show chart' }).click();
  await expect(page.getByRole('group', { name: 'Notes per top-level folder' })).toBeVisible();
});

test('the theme button pins the colour scheme and keeps the choice after a reload', async ({ page }) => {
  await openObsidianFixture(page);

  await pickTheme(page, 'Dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('a filter added with the keyboard narrows the match count and a chip removes it', async ({ page }) => {
  await openObsidianFixture(page);
  await expect(page.getByText('4 of 4 notes match')).toBeVisible();

  await page.getByRole('button', { name: '+ Add filter' }).click();
  await page.getByRole('combobox', { name: 'Search folders' }).press('ArrowDown');
  await page.getByRole('combobox', { name: 'Search folders' }).press('Enter');

  await expect(page.getByText('1 of 4 notes match')).toBeVisible();
  await page.getByRole('button', { name: /^Remove filter: Folder:/ }).click();
  await expect(page.getByText('4 of 4 notes match')).toBeVisible();
});

test('the filter dialog lists each folder with the notes it would leave', async ({ page }) => {
  await openObsidianFixture(page);

  await page.getByRole('button', { name: '+ Add filter' }).click();

  await expect(page.getByRole('option', { name: 'Daily 1' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Projects 1' })).toBeVisible();
});

test('a failed rescan keeps its error until dismissed and marks the file count out of date', async ({ page }) => {
  await page.addInitScript(() => {
    const state = window as unknown as { permissionRevoked: boolean };
    const welcomeFile = new File(['# Welcome'], 'Welcome.md');
    const vaultHandle = {
      kind: 'directory',
      name: 'Vault',
      async *entries() {
        if (state.permissionRevoked) {
          throw new Error('permission revoked');
        }
        yield ['Welcome.md', { kind: 'file', getFile: () => Promise.resolve(welcomeFile) }];
      },
    };
    window.showDirectoryPicker = () => Promise.resolve(vaultHandle as unknown as FileSystemDirectoryHandle);
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose folder' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^1 of 1 notes match$/ })).toBeVisible();

  await page.evaluate(() => {
    (window as unknown as { permissionRevoked: boolean }).permissionRevoked = true;
  });
  await page.getByRole('button', { name: 'Rescan' }).click();

  await expect(page.getByRole('alert')).toContainText('permission revoked');
  await expect(page.getByRole('status').filter({ hasText: 'out of date: the last attempt to read the folder failed' })).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(page.getByText(/out of date/)).toBeVisible();
});

test('Open another folder replaces the notes and clears the filter', async ({ page }) => {
  await openObsidianFixture(page);
  await page.getByRole('button', { name: '+ Add filter' }).click();
  await page.getByRole('combobox', { name: 'Search folders' }).press('Enter');
  await expect(page.getByText('1 of 4 notes match')).toBeVisible();

  await page.getByLabel('Folder input').setInputFiles('fixtures/plain');

  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Remove filter:/ })).toHaveCount(0);
});

test('the header buttons keep their names, and the source link opens the repository in a new tab', async ({ page }) => {
  await openObsidianFixture(page);

  for (const name of ['Rescan', 'Open another folder', 'Settings']) {
    await expect(page.getByRole('banner').getByRole('button', { name })).toBeVisible();
  }
  const sourceLink = page.getByRole('banner').getByRole('link', { name: 'Source on GitHub' });
  await expect(sourceLink).toHaveAttribute('href', 'https://github.com/josh-wong/markanda');
  await expect(sourceLink).toHaveAttribute('target', '_blank');
  await expect(sourceLink).toHaveAttribute('rel', 'noopener noreferrer');
});

test('the theme toggle pins the scheme that matches the system', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openObsidianFixture(page);
  const themeButton = page.getByRole('button', { name: /^Theme:/ });

  await themeButton.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await themeButton.click();

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(themeButton).toHaveAccessibleName('Theme: Light. Switch to Dark');
});

test('charts take the new theme\'s colors as soon as the theme changes', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openObsidianFixture(page);
  const chart = page.locator('.chart-plot').first();
  const readChartColors = () =>
    chart.evaluate((plotBox) => ({
      bar: getComputedStyle(plotBox.querySelector('rect')!).fill,
      axisLabel: getComputedStyle(plotBox.querySelector('text')!).fill,
    }));
  const lightColors = { bar: 'rgb(0, 114, 178)', axisLabel: 'rgb(29, 31, 35)' };
  const darkColors = { bar: 'rgb(86, 180, 233)', axisLabel: 'rgb(230, 232, 236)' };
  await expect.poll(readChartColors).toEqual(lightColors);

  await pickTheme(page, 'Dark');
  await expect.poll(readChartColors).toEqual(darkColors);
  await pickTheme(page, 'Light');
  await expect.poll(readChartColors).toEqual(lightColors);

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('group', { name: 'Appearance' }).getByRole('radio', { name: 'System' }).check();
  await page.keyboard.press('Escape');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(readChartColors).toEqual(darkColors);
});

test('the Settings drawer radios show and change the theme preference', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openObsidianFixture(page);
  await page.getByRole('button', { name: /^Theme:/ }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  const appearance = page.getByRole('group', { name: 'Appearance' });
  await expect(appearance.getByRole('radio', { name: 'Dark', exact: true })).toBeChecked();

  await appearance.getByRole('radio', { name: 'System' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'system');
  await expect(page.getByRole('button', { name: /^Theme:/ })).toHaveAccessibleName('Theme: Light. Switch to Dark');
  await appearance.getByRole('radio', { name: 'Light', exact: true }).check();

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('the Markanda title reports disabled on Overview and returns to it from another view', async ({ page }) => {
  await openObsidianFixture(page);
  const title = page.getByRole('button', { name: 'Markanda, back to Overview' });
  await expect(title).toHaveAttribute('aria-disabled', 'true');

  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  await expect(title).not.toHaveAttribute('aria-disabled', 'true');

  await title.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
  await expect(title).toBeFocused();
});

test('the Settings drawer opens over the current view and leaves it in place when it closes', async ({ page }) => {
  await openObsidianFixture(page);
  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  const notesTable = page.getByRole('table', { name: 'Notes' });

  await page.getByRole('button', { name: 'Settings' }).click();

  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await expect(notesTable).toBeVisible();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
  await expect(notesTable).toBeVisible();
});

test('the Settings drawer closes from its Close button and Escape without saving edits, and ignores a backdrop click', async ({ page }) => {
  await openObsidianFixture(page);
  const drawer = page.getByRole('dialog', { name: 'Settings' });
  const ignoreList = drawer.getByLabel('Folders to ignore, one per line');

  await page.getByRole('button', { name: 'Settings' }).click();
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(drawer).toBeHidden();

  await page.getByRole('button', { name: 'Settings' }).click();
  await ignoreList.fill('drafts');
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(ignoreList).not.toHaveValue('drafts');

  await ignoreList.fill('drafts');
  await page.mouse.click(10, 300);
  await expect(drawer).toBeVisible();
  await expect(ignoreList).toHaveValue('drafts');
});

test('the Settings drawer and the header pass axe in the light and the dark theme', async ({ page }) => {
  await openObsidianFixture(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const appearance = page.getByRole('group', { name: 'Appearance' });

  for (const themeName of ['Light', 'Dark'] as const) {
    await appearance.getByRole('radio', { name: themeName, exact: true }).check();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations, themeName).toEqual([]);
  }
});

test('the Settings drawer keeps Cancel and Save on screen from top to bottom of a short window', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await openObsidianFixture(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const drawer = page.getByRole('dialog', { name: 'Settings' });
  const cancel = drawer.getByRole('button', { name: 'Cancel' });
  const save = drawer.getByRole('button', { name: 'Save and rescan' });

  await expect(cancel).toBeInViewport({ ratio: 1 });
  await expect(save).toBeInViewport({ ratio: 1 });
  await drawer.evaluate((dialog) => dialog.scrollTo(0, dialog.scrollHeight));

  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(drawer.getByRole('button', { name: 'Clear cache' })).toBeInViewport({ ratio: 1 });
});

// Enlarged text is how a reader with low vision meets the narrowest layout.
for (const rootFontPx of [16, 24]) {
  test(`the Settings action bar stays fully on screen at 320 px with ${rootFontPx} px text`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await openObsidianFixture(page);
    await page.evaluate((fontPx) => (document.documentElement.style.fontSize = `${fontPx}px`), rootFontPx);
    await page.getByRole('button', { name: 'Settings' }).click();
    const drawer = page.getByRole('dialog', { name: 'Settings' });
    await drawer.getByLabel('Frontmatter key for the created date').fill('born');

    await expect(drawer.getByText('Unsaved changes')).toBeInViewport({ ratio: 1 });
    await expect(drawer.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
    await expect(drawer.getByRole('button', { name: 'Save and rescan' })).toBeInViewport({ ratio: 1 });
  });
}

test('focusing a pinned button in the Settings drawer leaves the scroll position alone', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await openObsidianFixture(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const drawer = page.getByRole('dialog', { name: 'Settings' });
  const scrollTopPx = () => drawer.evaluate((dialog) => dialog.scrollTop);

  for (const name of ['Cancel', 'Save and rescan', 'Close']) {
    await drawer.getByRole('button', { name: 'Clear cache' }).focus();
    await drawer.evaluate((dialog) => dialog.scrollTo(0, 200));
    await drawer.getByRole('button', { name }).focus();

    expect(await scrollTopPx(), name).toBe(200);
  }
});

// The action bar's status takes its own line at 360 px, which makes the bar taller.
for (const widthPx of [390, 360]) {
  test(`tabbing through the Settings drawer keeps each field clear of the pinned header and action bar at ${widthPx} px`, async ({ page }) => {
    await page.setViewportSize({ width: widthPx, height: 500 });
    await openObsidianFixture(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    const drawer = page.getByRole('dialog', { name: 'Settings' });
    const hiddenFieldsAfterPressing = async (key: string, pressCount: number) => {
      const hiddenFields: string[] = [];
      for (let press = 0; press < pressCount; press += 1) {
        await page.keyboard.press(key);
        const hiddenField = await drawer.evaluate((dialog) => {
          const field = document.activeElement;
          if (!field?.closest('fieldset, form')) {
            return null;
          }
          const { top, bottom } = field.getBoundingClientRect();
          const headerBottom = dialog.querySelector('.dialog-header')!.getBoundingClientRect().bottom;
          const actionBarTop = dialog.querySelector('.dialog-actions')!.getBoundingClientRect().top;
          return top >= headerBottom && bottom <= actionBarTop ? null : field.outerHTML;
        });
        if (hiddenField) {
          hiddenFields.push(`${key}: ${hiddenField}`);
        }
      }
      return hiddenFields;
    };

    expect(await hiddenFieldsAfterPressing('Tab', 10)).toEqual([]);
    expect(await hiddenFieldsAfterPressing('Shift+Tab', 10)).toEqual([]);
  });
}

// Scrolls the drawer so the field's top half is behind the pinned header, then checks that it got there.
async function scrollHalfUnderHeader(field: Locator) {
  const [fieldTopPx, fieldBottomPx, headerBottomPx] = await field.evaluate((box) => {
    const dialog = box.closest('dialog')!;
    const headerBottom = dialog.querySelector('.dialog-header')!.getBoundingClientRect().bottom;
    const { top, height } = box.getBoundingClientRect();
    dialog.scrollBy(0, top + height / 2 - headerBottom);
    const moved = box.getBoundingClientRect();
    return [moved.top, moved.bottom, headerBottom];
  });

  expect(fieldTopPx).toBeLessThan(headerBottomPx);
  expect(fieldBottomPx).toBeGreaterThan(headerBottomPx);
}

// Window heights where the box starts on screen and runs behind the action bar.
for (const { widthPx, heightPx } of [
  { widthPx: 390, heightPx: 844 },
  { widthPx: 1280, heightPx: 840 },
]) {
  test(`tabbing to the ignore list shows the whole box at ${widthPx} by ${heightPx} px`, async ({ page }) => {
    await page.setViewportSize({ width: widthPx, height: heightPx });
    await openObsidianFixture(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    const drawer = page.getByRole('dialog', { name: 'Settings' });
    const ignoreList = drawer.getByLabel('Folders to ignore, one per line');
    // Gives up after 20 presses, so the caller has to assert where focus landed.
    const tabToIgnoreList = async (key: 'Tab' | 'Shift+Tab') => {
      for (let press = 0; press < 20; press += 1) {
        await page.keyboard.press(key);
        if (await ignoreList.evaluate((box) => box === document.activeElement)) {
          return;
        }
      }
    };
    const hiddenPx = () =>
      ignoreList.evaluate((box) => {
        const dialog = box.closest('dialog')!;
        const { top, bottom } = box.getBoundingClientRect();
        const { outlineWidth, outlineOffset } = getComputedStyle(box);
        const focusRingPx = parseFloat(outlineWidth) + parseFloat(outlineOffset);
        const headerBottom = dialog.querySelector('.dialog-header')!.getBoundingClientRect().bottom;
        const actionBarTop = dialog.querySelector('.dialog-actions')!.getBoundingClientRect().top;
        return Math.max(0, headerBottom - (top - focusRingPx)) + Math.max(0, bottom + focusRingPx - actionBarTop);
      });

    await expectToRunBehindActionBar(ignoreList);
    await tabToIgnoreList('Tab');
    await expect(ignoreList).toBeFocused();
    expect(await hiddenPx()).toBe(0);

    await page.keyboard.press('Tab');
    // The taller window cannot scroll the drawer far enough to put the box under the header.
    await page.setViewportSize({ width: widthPx, height: 600 });
    await scrollHalfUnderHeader(ignoreList);
    await tabToIgnoreList('Shift+Tab');
    await expect(ignoreList).toBeFocused();
    expect(await hiddenPx()).toBe(0);
  });
}

// Large text on a short window leaves less room between the header and the action bar than the box's six rows.
for (const { widthPx, heightPx } of [
  { widthPx: 390, heightPx: 360 },
  { widthPx: 390, heightPx: 400 },
  { widthPx: 1280, heightPx: 240 },
]) {
  test(`with large text, the ignore list cursor line stays visible at ${widthPx} by ${heightPx} px`, async ({ page }) => {
    await page.setViewportSize({ width: widthPx, height: heightPx });
    await openObsidianFixture(page);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '24px';
    });
    await page.getByRole('button', { name: 'Settings' }).click();
    const drawer = page.getByRole('dialog', { name: 'Settings' });
    await expect(drawer).toHaveCSS('translate', '0px');
    const ignoreList = drawer.getByLabel('Folders to ignore, one per line');
    await ignoreList.fill('one\ntwo\nthree\nfour\nfive\nsix');

    for (const lineIndex of [0, 2, 4]) {
      for (const key of ['Tab', 'Shift+Tab'] as const) {
        for (const scrolledTo of [0, 0.25, 0.5, 0.75, 1]) {
          await ignoreList.evaluate(
            (box: HTMLTextAreaElement, { lineIndex, key, scrolledTo }) => {
              const caret = box.value.split('\n').slice(0, lineIndex).join('\n').length + (lineIndex ? 1 : 0);
              box.focus();
              box.setSelectionRange(caret, caret);
              const dialog = box.closest('dialog')!;
              // The controls just before and after the box in tab order.
              const neighbor =
                key === 'Tab'
                  ? dialog.querySelector<HTMLElement>('input[name="palette"]:checked')!
                  : dialog.querySelector<HTMLElement>('#scan-settings-form input[type="checkbox"]')!;
              neighbor.focus({ preventScroll: true });
              dialog.scrollTop = scrolledTo * (dialog.scrollHeight - dialog.clientHeight);
            },
            { lineIndex, key, scrolledTo },
          );
          await page.keyboard.press(key);
          await expect(ignoreList).toBeFocused();

          const hiddenPx = await ignoreList.evaluate((box: HTMLTextAreaElement, lineIndex) => {
            const dialog = box.closest('dialog')!;
            const { paddingTop, paddingBottom, borderTopWidth } = getComputedStyle(box);
            const lineHeightPx = (box.scrollHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)) / 6;
            const { top, bottom } = box.getBoundingClientRect();
            const lineTop = top + parseFloat(borderTopWidth) + parseFloat(paddingTop) + lineIndex * lineHeightPx - box.scrollTop;
            const visibleTop = Math.max(top, dialog.querySelector('.dialog-header')!.getBoundingClientRect().bottom);
            const visibleBottom = Math.min(bottom, dialog.querySelector('.dialog-actions')!.getBoundingClientRect().top);
            const visiblePx = Math.min(lineTop + lineHeightPx, visibleBottom) - Math.max(lineTop, visibleTop);
            return lineHeightPx - Math.max(0, visiblePx);
          }, lineIndex);
          expect(hiddenPx, `line ${lineIndex + 1}, ${key}, scrolled ${scrolledTo}`).toBeLessThanOrEqual(2);
        }
      }
    }
  });
}

// How far the ignore list and its focus ring exceed the space between the pinned header and action bar.
// Zero or less when they fit.
function cappedOverflowPx(ignoreList: Locator): Promise<number> {
  return ignoreList.evaluate((box) => {
    const dialog = box.closest('dialog')!;
    const { outlineWidth, outlineOffset } = getComputedStyle(box);
    const focusRingPx = parseFloat(outlineWidth) + parseFloat(outlineOffset);
    const headerPx = dialog.querySelector('.dialog-header')!.getBoundingClientRect().height;
    const actionBarPx = dialog.querySelector('.dialog-actions')!.getBoundingClientRect().height;
    const spacePx = dialog.clientHeight - headerPx - actionBarPx;
    return box.getBoundingClientRect().height + 2 * focusRingPx - spacePx;
  });
}

// Short enough for the height cap to apply, and tall enough to stay above the one-line minimum.
for (const { widthPx, heightPx } of [
  { widthPx: 390, heightPx: 400 },
  { widthPx: 1280, heightPx: 300 },
]) {
  test(`with large text, the capped ignore list fits with its focus ring at ${widthPx} by ${heightPx} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: widthPx, height: heightPx });
    await openObsidianFixture(page);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '24px';
    });
    await page.getByRole('button', { name: 'Settings' }).click();
    const drawer = page.getByRole('dialog', { name: 'Settings' });
    const ignoreList = drawer.getByLabel('Folders to ignore, one per line');
    await ignoreList.focus();

    // Polls because the stylesheet gets the pinned heights from a ResizeObserver.
    await expect.poll(() => cappedOverflowPx(ignoreList)).toBeLessThanOrEqual(0.5);
  });
}

test('with fractional pinned heights, the capped ignore list still fits with its focus ring', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 400 });
  await openObsidianFixture(page);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '24px';
  });
  await page.getByRole('button', { name: 'Settings' }).click();
  const drawer = page.getByRole('dialog', { name: 'Settings' });
  const ignoreList = drawer.getByLabel('Folders to ignore, one per line');
  await ignoreList.focus();
  // Zoom levels can give the pinned areas fractional heights, which this forces.
  await drawer.evaluate((dialog) => {
    for (const pinned of dialog.querySelectorAll<HTMLElement>('.dialog-header, .dialog-actions')) {
      const heightPx = Math.ceil(pinned.getBoundingClientRect().height) + 0.4;
      pinned.style.boxSizing = 'border-box';
      pinned.style.blockSize = `${heightPx}px`;
    }
  });

  await expect.poll(() => cappedOverflowPx(ignoreList)).toBeLessThanOrEqual(0.5);
});

test('clicking into the ignore list leaves the Settings drawer where it is', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openObsidianFixture(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const drawer = page.getByRole('dialog', { name: 'Settings' });
  const ignoreList = drawer.getByLabel('Folders to ignore, one per line');
  // Waits for the drawer to finish sliding in, so the click lands where the box comes to rest.
  await expect(drawer).toHaveCSS('translate', '0px');
  const scrollTopBeforePx = await drawer.evaluate((dialog) => dialog.scrollTop);

  await expectToRunBehindActionBar(ignoreList);
  await ignoreList.click({ position: { x: 20, y: 10 } });

  await expect(ignoreList).toBeFocused();
  expect(await drawer.evaluate((dialog) => dialog.scrollTop)).toBe(scrollTopBeforePx);
});

test('the ignore list uses a monospace font', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();

  await expect(page.getByLabel('Folders to ignore, one per line')).toHaveCSS('font-family', /monospace/);
});

// 385 px is the narrowest width that shows the mark beside the title, so it has the least room to spare.
for (const widthPx of [390, 385, 375, 360]) {
  test(`the header controls stay on one row at ${widthPx} px and do not scroll sideways`, async ({ page }) => {
    await page.setViewportSize({ width: widthPx, height: 844 });
    await openObsidianFixture(page);

    const buttonTops = await page
      .getByRole('banner')
      .locator('button, a')
      .evaluateAll((controls) => controls.map((control) => Math.round(control.getBoundingClientRect().top)));

    expect(new Set(buttonTops).size).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(widthPx);
    await expect(page.locator('.app-mark')).toBeVisible({ visible: widthPx >= 385 });
  });
}

test('the start screen shows the mark beside the title at 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto('/');

  await expect(page.locator('.app-mark')).toBeVisible();
});

test('the folder chip stays inside the viewport at 360 px while a scan is stale or running', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await openObsidianFixture(page);
  // A long name and a long status are the widest the chip gets; the name must truncate instead of widening the page.
  await page.locator('.folder-name').evaluate((name) => {
    name.textContent = 'a-very-long-folder-name-'.repeat(8);
    name.nextElementSibling!.textContent = 'Parsing 12,345 of 50,000 notes…';
  });

  const chipRightPx = await page.locator('.folder-status').evaluate((chip) => chip.getBoundingClientRect().right);

  expect(chipRightPx).toBeLessThanOrEqual(360);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('the color theme chosen in Settings applies at once and survives a reload', async ({ page }) => {
  await openObsidianFixture(page);
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'petrol');
  await page.getByRole('button', { name: 'Settings' }).click();

  await page.getByRole('group', { name: 'Color theme' }).getByRole('radio', { name: 'Paper' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'paper');
  await page.reload();

  await expect(page.locator('html')).toHaveAttribute('data-palette', 'paper');
});

test('every color theme passes axe in the light and the dark theme', async ({ page }) => {
  await openObsidianFixture(page);
  await expect(page.getByRole('group', { name: 'Notes per top-level folder' })).toBeVisible();

  for (const palette of ['petrol', 'slate', 'paper', 'classic']) {
    await page.evaluate((name) => (document.documentElement.dataset.palette = name), palette);
    for (const themeName of ['Light', 'Dark'] as const) {
      await pickTheme(page, themeName);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations, `${palette} ${themeName}`).toEqual([]);
    }
  }
});

test('the saved color theme and scheme are on the page before the app bundle runs', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('markanda.palette', 'paper');
    localStorage.setItem('markanda.theme', 'dark');
  });
  await page.route('**/assets/*.js', (route) => route.abort());

  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('data-palette', 'paper');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
