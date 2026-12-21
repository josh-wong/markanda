import { expect, test, type Page } from '@playwright/test';
import { openFixtureThroughFolderInput } from './openFolder';

test('first-run screen offers to open a folder and links to the source', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1, name: 'Open a folder of Markdown notes' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose folder' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View source' })).toHaveAttribute(
    'href',
    'https://github.com/josh-wong/markanda',
  );
});

test('opening a fixture through the folder input counts its files and skips the .obsidian folder', async ({ page }) => {
  await page.goto('/');

  await openFixtureThroughFolderInput(page, 'obsidian');

  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();
});

test('saving a new ignore list lists the open folder again', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Folders to ignore').fill('Daily\nProjects');
  await page.getByRole('button', { name: 'Save and rescan' }).click();

  await expect(page.getByRole('status').filter({ hasText: /^2 of 2 notes match$/ })).toBeVisible();
});

test('an ignore list that skips every file explains why nothing is left to scan', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'logseq');

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Folders to ignore').fill('logseq\njournals\npages');
  await page.getByRole('button', { name: 'Save and rescan' }).click();

  await expect(page.getByText('Opened logseq: 0 files to scan.')).toBeVisible();
  await expect(page.getByText('Check the ignore list in Settings.')).toBeVisible();
});

test('scan settings survive a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Frontmatter key for the created date').fill('Date Created');
  await page.getByRole('button', { name: 'Save and rescan' }).click();

  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();

  await expect(page.getByLabel('Frontmatter key for the created date')).toHaveValue('Date Created');
});

test('cancelling the settings drawer discards the edits', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Frontmatter key for the modified date').fill('Edited');
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Settings' }).click();

  await expect(page.getByLabel('Frontmatter key for the modified date')).toHaveValue('');
});

test('a failed re-list after saving settings shows its error beside the open folder', async ({ page }) => {
  await page.addInitScript(() => {
    const revocation = window as unknown as { permissionRevoked: boolean };
    const welcomeFile = new File(['# Welcome'], 'Welcome.md');
    const vaultHandle = {
      kind: 'directory',
      name: 'Vault',
      async *entries() {
        if (revocation.permissionRevoked) {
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
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Folders to ignore').fill('Daily');
  await page.getByRole('button', { name: 'Save and rescan' }).click();

  await expect(page.getByRole('alert')).toContainText('Could not read that folder: permission revoked');
});

async function dropFileOnPageMargin(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['# Note'], 'Note.md'));
    const dropEvent = new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true });
    document.querySelector('header')?.dispatchEvent(dropEvent);
    return dropEvent.defaultPrevented;
  });
}

test('a file dropped outside the drop zone does not make the browser navigate', async ({ page }) => {
  await page.goto('/');

  expect(await dropFileOnPageMargin(page)).toBe(true);
});

test('a file dropped after a folder is open does not make the browser navigate', async ({ page }) => {
  await page.goto('/');
  await openFixtureThroughFolderInput(page, 'obsidian');
  await expect(page.getByRole('status').filter({ hasText: /^4 of 4 notes match$/ })).toBeVisible();

  expect(await dropFileOnPageMargin(page)).toBe(true);
});

test('the drop zone stays highlighted while a drag moves over its buttons', async ({ page }) => {
  await page.goto('/');
  const dropZone = page.getByRole('region', { name: 'Open a folder' });
  const chooseFolderButton = page.getByRole('button', { name: 'Choose folder' });

  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['# Note'], 'Note.md'));
    const button = document.querySelector('.drop-zone button') as HTMLElement;
    const zone = button.closest('.drop-zone') as HTMLElement;
    const fire = (type: string, target: HTMLElement, relatedTarget: HTMLElement | null) =>
      target.dispatchEvent(new DragEvent(type, { dataTransfer, relatedTarget, bubbles: true, cancelable: true }));
    // The order a browser fires when the pointer moves from the zone onto a button inside it.
    fire('dragenter', zone, null);
    fire('dragenter', button, zone);
    fire('dragleave', zone, button);
  });

  await expect(dropZone).toHaveClass(/drop-zone-active/);
  await expect(chooseFolderButton).toBeVisible();
});

test('the drop zone does not highlight for a text drag', async ({ page }) => {
  await page.goto('/');
  const dropZone = page.getByRole('region', { name: 'Open a folder' });

  const wasDefaultPrevented = await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/plain', 'a selected paragraph');
    const zone = document.querySelector('.drop-zone') as HTMLElement;
    zone.dispatchEvent(new DragEvent('dragenter', { dataTransfer, bubbles: true, cancelable: true }));
    const overEvent = new DragEvent('dragover', { dataTransfer, bubbles: true, cancelable: true });
    zone.dispatchEvent(overEvent);
    return overEvent.defaultPrevented;
  });

  await expect(dropZone).not.toHaveClass(/drop-zone-active/);
  expect(wasDefaultPrevented).toBe(false);
});

test('the settings drawer is a named dialog and states that folder names ignore letter case', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('button', { name: 'Settings' }).click();

  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await expect(page.getByText('match without regard to letter case')).toBeVisible();
});
