import { expect, test } from 'vitest';
import { createDroppedFolderSource, readAllEntries } from './droppedFolderSource';
import { asDroppedEntry, buildFile } from './fakeFolders';
import type { SourceFile } from './fileSource';

function fileNames(count: number): Record<string, string> {
  return Object.fromEntries(Array.from({ length: count }, (_, index) => [`note-${index}.md`, 'text']));
}

test('readAllEntries keeps calling readEntries until a batch comes back empty', async () => {
  const root = asDroppedEntry('Vault', fileNames(7), 3);
  const reader = root.createReader();
  const readEntries = reader.readEntries.bind(reader);
  let callCount = 0;
  reader.readEntries = (...args) => {
    callCount++;
    readEntries(...args);
  };

  const entries = await readAllEntries(reader);

  expect(entries).toHaveLength(7);
  expect(callCount).toBe(4); // batches of 3, 3 and 1, then the empty batch
});

test('readAllEntries returns an empty list for an empty folder', async () => {
  const reader = asDroppedEntry('Vault', {}).createReader();

  expect(await readAllEntries(reader)).toEqual([]);
});

test('readAllEntries rejects when the reader reports an error', async () => {
  const reader = {
    readEntries: (_onBatch: unknown, onError: (error: Error) => void) => onError(new Error('denied')),
  } as unknown as FileSystemDirectoryReader;

  await expect(readAllEntries(reader)).rejects.toThrow('denied');
});

test('list returns files from every batch, including nested folders larger than one batch', async () => {
  const tree = { ...fileNames(5), ...Object.fromEntries(Object.entries(fileNames(5)).map(([name, text]) => [`deep/${name}`, text])) };
  const source = createDroppedFolderSource(asDroppedEntry('Vault', tree, 2));

  const paths: string[] = [];
  for await (const file of source.list()) {
    paths.push(file.path);
  }

  expect(paths.sort()).toEqual(Object.keys(tree).sort());
});

test('list skips a file the browser cannot read instead of stopping', async () => {
  const unreadable = { isFile: true, isDirectory: false, name: 'locked.md', file: (_: unknown, onError: () => void) => onError() };
  const readable = { isFile: true, isDirectory: false, name: 'ok.md', file: (onFile: (file: File) => void) => onFile(buildFile('ok.md', 'hi')) };
  const batches = [[unreadable, readable], []];
  const root = {
    name: 'Vault',
    createReader: () => ({ readEntries: (onBatch: (batch: unknown[]) => void) => onBatch(batches.shift() ?? []) }),
  } as unknown as FileSystemDirectoryEntry;

  const files: SourceFile[] = [];
  for await (const file of createDroppedFolderSource(root).list()) {
    files.push(file);
  }

  expect(files.map((file) => file.path)).toEqual(['ok.md']);
});
