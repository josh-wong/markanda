import { expect, test } from 'vitest';
import { asPickerHandle, buildFile } from './fakeFolders';
import { createPickerSource } from './pickerSource';

test('list skips a file whose handle cannot be read instead of stopping', async () => {
  const handle = {
    name: 'Vault',
    kind: 'directory',
    async *entries() {
      yield ['locked.md', { kind: 'file', getFile: () => Promise.reject(new DOMException('gone', 'NotFoundError')) }];
      yield ['ok.md', { kind: 'file', getFile: () => Promise.resolve(buildFile('ok.md', 'hi')) }];
    },
  } as unknown as FileSystemDirectoryHandle;

  const paths: string[] = [];
  for await (const file of createPickerSource(handle).list()) {
    paths.push(file.path);
  }

  expect(paths).toEqual(['ok.md']);
});

test('probe returns an empty list for an empty folder', async () => {
  expect(await createPickerSource(asPickerHandle('Vault', {})).probe()).toEqual([]);
});
