import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { useAppStore } from '../appStore';
import { SettingsDrawer } from './SettingsDrawer';

const updateScanSettings = vi.fn();

beforeEach(() => {
  updateScanSettings.mockClear();
  useAppStore.setState({ isSettingsOpen: true, updateScanSettings });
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
