import { expect, test } from 'vitest';
import { asFolderInputFiles } from './fakeFolders';
import { createFolderInputSource } from './folderInputSource';

test('takes the root name from the first segment of webkitRelativePath', () => {
  const source = createFolderInputSource(asFolderInputFiles('My Vault', { 'a.md': 'x' }));

  expect(source.rootName).toBe('My Vault');
});

test('probe lists each top-level name once even when a folder holds many files', async () => {
  const source = createFolderInputSource(asFolderInputFiles('Vault', { 'Daily/a.md': 'x', 'Daily/b.md': 'y', 'c.md': 'z' }));

  expect((await source.probe()).sort()).toEqual(['Daily', 'c.md']);
});

test('uses the file name when the browser gives no relative path', async () => {
  const looseFile = new File(['x'], 'loose.md');
  Object.defineProperty(looseFile, 'webkitRelativePath', { value: '' });
  const source = createFolderInputSource([looseFile]);

  const paths: string[] = [];
  for await (const file of source.list()) {
    paths.push(file.path);
  }

  expect(paths).toEqual(['loose.md']);
});
