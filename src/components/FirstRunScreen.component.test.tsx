import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { useAppStore } from '../appStore';
import { FirstRunScreen } from './FirstRunScreen';

test('while the permission prompt for a reopened folder is up, a folder counts as being chosen', async () => {
  let answerPrompt: (permission: PermissionState) => void = () => {};
  const directoryHandle = {
    queryPermission: async () => 'prompt',
    requestPermission: () => new Promise<PermissionState>((resolve) => (answerPrompt = resolve)),
  } as unknown as FileSystemDirectoryHandle;
  // The real loader would replace the folder set here with what the empty cache holds.
  useAppStore.setState({ reopenableFolder: { rootName: 'Vault', directoryHandle }, loadReopenableFolder: async () => {} });
  const screen = await render(<FirstRunScreen />);

  await userEvent.click(screen.getByRole('button', { name: 'Reopen Vault' }));

  await vi.waitFor(() => expect(useAppStore.getState().isChoosingFolder).toBe(true));
  answerPrompt('denied');
  await vi.waitFor(() => expect(useAppStore.getState().isChoosingFolder).toBe(false));
});
