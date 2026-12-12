import { afterEach, expect, test, vi } from 'vitest';
import { asDroppedEntry } from './fakeFolders';
import { pickFolderWithPicker, sourceFromDrop, sourceFromFolderInput } from './openFolder';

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
