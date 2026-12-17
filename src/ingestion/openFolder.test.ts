import { afterEach, expect, test, vi } from 'vitest';
import { asDroppedEntry } from './fakeFolders';
import { pickFolderWithPicker, reopenWithHandle, sourceFromDrop, sourceFromFolderInput } from './openFolder';

afterEach(() => {
  vi.unstubAllGlobals();
});

function dropOf(entries: Array<unknown>): DataTransfer {
  return { items: entries.map((entry) => ({ webkitGetAsEntry: () => entry })) } as unknown as DataTransfer;
}

test('sourceFromDrop opens a single dropped folder', () => {
  const source = sourceFromDrop(dropOf([asDroppedEntry('Vault', {})]));

  expect(source).toMatchObject({ kind: 'dropped', rootName: 'Vault' });
});

test('sourceFromDrop rejects a dropped file', () => {
  expect(sourceFromDrop(dropOf([{ isDirectory: false, isFile: true, name: 'a.md' }]))).toBeNull();
});

test('sourceFromDrop rejects several dropped items', () => {
  expect(sourceFromDrop(dropOf([asDroppedEntry('A', {}), asDroppedEntry('B', {})]))).toBeNull();
});

test('sourceFromFolderInput returns null when the folder has no files', () => {
  expect(sourceFromFolderInput([] as unknown as FileList)).toBeNull();
});

test('pickFolderWithPicker asks for read-only access', async () => {
  const showDirectoryPicker = vi.fn().mockResolvedValue({ name: 'Vault', entries: async function* () {} });
  vi.stubGlobal('window', { showDirectoryPicker });

  await pickFolderWithPicker();

  expect(showDirectoryPicker).toHaveBeenCalledWith({ mode: 'read' });
});

test('pickFolderWithPicker returns null when the user cancels', async () => {
  vi.stubGlobal('window', { showDirectoryPicker: () => Promise.reject(new DOMException('cancelled', 'AbortError')) });

  expect(await pickFolderWithPicker()).toBeNull();
});

test('pickFolderWithPicker passes other errors on to the caller', async () => {
  vi.stubGlobal('window', { showDirectoryPicker: () => Promise.reject(new DOMException('blocked', 'SecurityError')) });

  await expect(pickFolderWithPicker()).rejects.toThrow('blocked');
});

function keptHandle(queried: PermissionState, requested: PermissionState) {
  const queryPermission = vi.fn().mockResolvedValue(queried);
  const requestPermission = vi.fn().mockResolvedValue(requested);
  const handle = { name: 'Vault', queryPermission, requestPermission } as unknown as FileSystemDirectoryHandle;
  return { handle, queryPermission, requestPermission };
}

test('reopenWithHandle opens a kept folder without asking when read access is still granted', async () => {
  const { handle, requestPermission } = keptHandle('granted', 'denied');

  const source = await reopenWithHandle(handle);

  expect([source?.rootName, requestPermission.mock.calls.length]).toEqual(['Vault', 0]);
});

test('reopenWithHandle asks for read-only access again and opens the folder once it is granted', async () => {
  const { handle, requestPermission } = keptHandle('prompt', 'granted');

  const source = await reopenWithHandle(handle);

  expect([source?.kind, requestPermission.mock.calls]).toEqual(['picker', [[{ mode: 'read' }]]]);
});

test('reopenWithHandle returns null when the user refuses access', async () => {
  const { handle } = keptHandle('prompt', 'denied');

  expect(await reopenWithHandle(handle)).toBeNull();
});
