import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { openFixtureThroughFolderInput } from './openFolder';

async function openTimeTab(page: Page) {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Time', exact: true }).click();
}

function createdChart(page: Page) {
  return page.getByRole('figure').filter({ has: page.getByRole('heading', { name: 'Notes created per month' }) });
}

test('the Time tab shows how many notes have a reliable created date', async ({ page }) => {
  await openTimeTab(page);

  // Welcome and Garden have frontmatter dates and the daily note has one in its name. Reading list has only its file date.
  await expect(page.getByText('3 of 4 notes have a reliable created date')).toBeVisible();
});

test('the created chart leaves out a note whose created date is its file date', async ({ page }) => {
  await openTimeTab(page);
  const chart = createdChart(page);

  await chart.getByRole('button', { name: 'Show data table' }).click();

  await expect(chart.getByRole('row')).toHaveText(['MonthNotes', 'January 20262', 'February 20261']);
  await expect(page.getByRole('region', { name: 'Newest notes' })).not.toContainText('Reading list');
});

test('the file-dates toggle adds file dates to the created chart and lists, marked as file dates', async ({ page }) => {
  await openTimeTab(page);

  await page.getByRole('checkbox', { name: 'Include file dates as created dates' }).check();

  const chart = createdChart(page);
  await chart.getByRole('button', { name: 'Show data table' }).click();
  await expect(chart.getByRole('columnheader')).toHaveText(['Month', 'Reliable date', 'File date']);
  await expect(page.getByRole('region', { name: 'Newest notes' }).getByRole('listitem').filter({ hasText: 'Reading list' })).toContainText(
    '(file date)',
  );
});

test('Clear all in the filter bar leaves the file-dates toggle on', async ({ page }) => {
  await openTimeTab(page);
  const toggle = page.getByRole('checkbox', { name: 'Include file dates as created dates' });
  await toggle.check();
  await page.getByRole('searchbox', { name: 'Search words in notes' }).fill('garden');

  await page.getByRole('button', { name: 'Clear all' }).click();

  await expect(page.getByRole('searchbox', { name: 'Search words in notes' })).toHaveValue('');
  await expect(toggle).toBeChecked();
});

test('a list entry opens the note in the detail drawer', async ({ page }) => {
  await openTimeTab(page);

  await page.getByRole('region', { name: 'Oldest notes' }).getByRole('button', { name: 'Welcome' }).click();

  await expect(page.getByRole('dialog')).toContainText('Welcome.md');
});

test('the Time tab does not warn about copied file dates on a small folder', async ({ page }) => {
  await openTimeTab(page);

  await expect(page.getByRole('region', { name: 'File dates look copied' })).toHaveCount(0);
});

test.describe('on a folder whose files all share one modified time', () => {
  const COPIED_NOTE_COUNT = 24;
  let folder = '';

  test.beforeAll(async () => {
    folder = path.join(await mkdtemp(path.join(os.tmpdir(), 'markanda-copied-')), 'copied');
    await mkdir(folder);
    const copiedAt = new Date('2026-06-01T12:00:00Z');
    for (let position = 0; position < COPIED_NOTE_COUNT; position++) {
      const notePath = path.join(folder, `note-${position}.md`);
      await writeFile(notePath, `# Note ${position}\n`);
      await utimes(notePath, copiedAt, copiedAt);
    }
  });

  test.afterAll(async () => {
    await rm(path.dirname(folder), { recursive: true, force: true });
  });

  test('the Time tab warns that the file dates look copied', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Folder input').setInputFiles(folder);
    await expect(page.getByRole('status').filter({ hasText: new RegExp(`^${COPIED_NOTE_COUNT} of ${COPIED_NOTE_COUNT} notes match$`) })).toBeVisible();
    await page.getByRole('button', { name: 'Time', exact: true }).click();

    const warning = page.getByRole('region', { name: 'File dates look copied' });
    const explanation = warning.getByText(`${COPIED_NOTE_COUNT} of ${COPIED_NOTE_COUNT} notes have file dates`);
    const toggle = warning.getByText(`Charts built from file dates may be wrong for ${COPIED_NOTE_COUNT} of ${COPIED_NOTE_COUNT} notes. Why?`);
    await expect(warning.getByRole('heading', { name: 'File dates look copied' })).toBeVisible();
    await expect(explanation).toBeHidden();
    await toggle.click();
    await expect(explanation).toBeVisible();
    await expect(warning).toContainText(
      `${COPIED_NOTE_COUNT} of ${COPIED_NOTE_COUNT} notes have file dates within one minute of each other, on 2026-06-01`,
    );
    await toggle.click();
    await expect(explanation).toBeHidden();
  });

  test('the last modified chart becomes one sentence that points to the copied dates warning', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Folder input').setInputFiles(folder);
    await page.getByRole('button', { name: 'Time', exact: true }).click();

    const panel = page.getByRole('region', { name: 'Notes by month last modified' });
    await expect(panel).toContainText(`Every note (${COPIED_NOTE_COUNT}) was last modified in June 2026, so there is no spread to chart.`);
    await expect(panel).toContainText('The file dates look copied');
    await expect(panel.getByRole('button', { name: 'Show data table' })).toHaveCount(0);
  });

  test('opening the copied dates explanation leaves the toggle where it was', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Folder input').setInputFiles(folder);
    await page.getByRole('button', { name: 'Time', exact: true }).click();
    const toggle = page.getByRole('region', { name: 'File dates look copied' }).locator('summary');
    const closedBox = await toggle.boundingBox();

    await toggle.click();

    const openBox = await toggle.boundingBox();
    expect({ x: openBox?.x, y: openBox?.y }).toEqual({ x: closedBox?.x, y: closedBox?.y });
  });

  test('the copied dates toggle is a full-size tap target and nothing scrolls sideways at 390 px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/');
    await page.getByLabel('Folder input').setInputFiles(folder);
    await page.getByRole('button', { name: 'Time', exact: true }).click();

    const warning = page.getByRole('region', { name: 'File dates look copied' });
    await warning.getByText(/^Charts built from file dates may be wrong/).click();
    await expect(warning.getByText(/have file dates within one minute/)).toBeVisible();

    const toggleHeightPx = await warning.locator('summary').evaluate((summary) => summary.getBoundingClientRect().height);
    const remPx = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    expect(toggleHeightPx).toBeGreaterThanOrEqual(2.5 * remPx - 1);
    const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflowPx).toBeLessThanOrEqual(0);
  });
});

test('the Time tab passes axe, with the file dates included', async ({ page }) => {
  await openTimeTab(page);
  await page.getByRole('checkbox', { name: 'Include file dates as created dates' }).check();
  await expect(createdChart(page)).toBeVisible();

  const { violations } = await new AxeBuilder({ page }).analyze();

  expect(violations).toEqual([]);
});
