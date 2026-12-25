import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { useAppStore } from '../appStore';
import { DEFAULT_SCAN_SETTINGS } from '../ingestion/scanSettings';
import { SettingsDrawer } from './SettingsDrawer';

const updateScanSettings = vi.fn();

beforeEach(() => {
  updateScanSettings.mockClear();
  useAppStore.setState({
    isSettingsOpen: true,
    scanSettings: DEFAULT_SCAN_SETTINGS,
    isOpenedFolderStale: false,
    scan: { ...useAppStore.getState().scan, status: 'idle' },
    updateScanSettings,
  });
});

test('choosing a color theme sets data-palette at once without rescanning', async () => {
  const screen = await render(<SettingsDrawer />);

  await screen.getByRole('radio', { name: 'Slate' }).click();

  expect(document.documentElement.dataset.palette).toBe('slate');
  expect(useAppStore.getState().palette).toBe('slate');
  expect(updateScanSettings).not.toHaveBeenCalled();
});

test('the color theme group lists the four themes', async () => {
  const screen = await render(<SettingsDrawer />);
  const group = screen.getByRole('group', { name: 'Color theme' });

  for (const name of ['Petrol', 'Slate', 'Paper', 'Classic']) {
    await expect.element(group.getByRole('radio', { name })).toBeVisible();
  }
});

test('the System radio says which scheme the system is set to', async () => {
  const screen = await render(<SettingsDrawer />);
  const systemScheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

  await expect.element(screen.getByRole('radio', { name: `System (currently ${systemScheme})` })).toBeVisible();
});

test('the stopword language is read-only text, not a dropdown', async () => {
  const screen = await render(<SettingsDrawer />);

  await expect.element(screen.getByText('Stopword language: English')).toBeVisible();
  expect(screen.getByRole('combobox').elements()).toHaveLength(0);
});

test('an edit changes the form status from No scan changes to Unsaved changes, and undoing it changes it back', async () => {
  const screen = await render(<SettingsDrawer />);
  const createdKey = screen.getByLabelText('Frontmatter key for the created date');
  await expect.element(screen.getByText('No scan changes')).toBeVisible();

  await createdKey.fill('born');
  await expect.element(screen.getByText('Unsaved changes')).toBeVisible();
  await createdKey.fill('');

  await expect.element(screen.getByText('No scan changes')).toBeVisible();
});

test('saving without a change closes the drawer and does not rescan', async () => {
  const screen = await render(<SettingsDrawer />);

  await screen.getByRole('button', { name: 'Save and rescan' }).click();

  expect(useAppStore.getState().isSettingsOpen).toBe(false);
  expect(updateScanSettings).not.toHaveBeenCalled();
});

test('saving without a change rescans again when the last rescan failed', async () => {
  useAppStore.setState({ isOpenedFolderStale: true });
  const screen = await render(<SettingsDrawer />);

  await screen.getByRole('button', { name: 'Save and rescan' }).click();

  expect(updateScanSettings).toHaveBeenCalledWith(DEFAULT_SCAN_SETTINGS);
});

test('saving without a change rescans again when the notes could not be parsed', async () => {
  useAppStore.setState({ scan: { ...useAppStore.getState().scan, status: 'failed' } });
  const screen = await render(<SettingsDrawer />);

  await screen.getByRole('button', { name: 'Save and rescan' }).click();

  expect(updateScanSettings).toHaveBeenCalledWith(DEFAULT_SCAN_SETTINGS);
});

test('reopening after a cancelled edit never shows the drawer with the old status', async () => {
  const screen = await render(<SettingsDrawer />);
  await screen.getByLabelText('Frontmatter key for the created date').fill('born');
  await screen.getByRole('button', { name: 'Cancel' }).click();
  const statusWhenShown: (string | null | undefined)[] = [];
  const showModal = HTMLDialogElement.prototype.showModal;
  const showModalSpy = vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function (this: HTMLDialogElement) {
    statusWhenShown.push(this.querySelector('.dialog-actions [role="status"]')?.textContent);
    showModal.call(this);
  });

  useAppStore.getState().setSettingsOpen(true);

  await expect.poll(() => statusWhenShown).toEqual(['No scan changes']);
  showModalSpy.mockRestore();
});

test('a blank line added to the ignore list is not a change', async () => {
  const screen = await render(<SettingsDrawer />);
  const ignoreList = screen.getByRole('textbox', { name: 'Folders to ignore, one per line' });

  await ignoreList.fill(`${DEFAULT_SCAN_SETTINGS.ignoredFolders.join('\n')}\n  `);
  await expect.element(screen.getByText('No scan changes')).toBeVisible();
  await screen.getByRole('button', { name: 'Save and rescan' }).click();

  expect(updateScanSettings).not.toHaveBeenCalled();
});

test('saving a change rescans with the trimmed settings', async () => {
  const screen = await render(<SettingsDrawer />);

  await screen.getByLabelText('Frontmatter key for the created date').fill(' born ');
  await screen.getByRole('button', { name: 'Save and rescan' }).click();

  expect(updateScanSettings).toHaveBeenCalledWith({ ...DEFAULT_SCAN_SETTINGS, createdDateKey: 'born' });
});

test('the offline build has no privacy and analytics section', async () => {
  const screen = await render(<SettingsDrawer />);

  expect(screen.container.textContent).not.toMatch(/analytics|privacy/i);
});
