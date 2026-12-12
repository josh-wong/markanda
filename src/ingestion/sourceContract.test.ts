import { describe, expect, test } from 'vitest';
import { createDroppedFolderSource } from './droppedFolderSource';
import { asDroppedEntry, asFolderInputFiles, asPickerHandle, SAMPLE_TREE } from './fakeFolders';
import type { FileSource, SourceFile } from './fileSource';
import { createFolderInputSource } from './folderInputSource';
import { createPickerSource } from './pickerSource';

const sourcesOfSampleFolder: Array<[string, FileSource]> = [
  ['picker', createPickerSource(asPickerHandle('Vault', SAMPLE_TREE))],
  ['folder input', createFolderInputSource(asFolderInputFiles('Vault', SAMPLE_TREE))],
  ['drag and drop', createDroppedFolderSource(asDroppedEntry('Vault', SAMPLE_TREE))],
];

async function collect(source: FileSource): Promise<SourceFile[]> {
  const files: SourceFile[] = [];
  for await (const file of source.list()) {
    files.push(file);
  }
  return files;
}

describe.each(sourcesOfSampleFolder)('%s source', (_name, source) => {
  test('reports the folder name as the root name', () => {
    expect(source.rootName).toBe('Vault');
  });

  test('lists every file with a path relative to the root, dot-folders included', async () => {
    const paths = (await collect(source)).map((file) => file.path).sort();

    expect(paths).toEqual(Object.keys(SAMPLE_TREE).sort());
  });

  test('reports the size and modified time of each file', async () => {
    const welcome = (await collect(source)).find((file) => file.path === 'Welcome.md');

    expect(welcome).toMatchObject({ size: '# Welcome'.length, lastModified: 1_700_000_000_000 });
  });

  test('reads the content of a file on demand', async () => {
    const welcome = (await collect(source)).find((file) => file.path === 'Welcome.md');

    expect(await (await welcome?.file())?.text()).toBe('# Welcome');
  });

  test('probes the top-level entry names, folders included, before any filtering', async () => {
    expect((await source.probe()).sort()).toEqual(['.obsidian', 'Daily', 'Welcome.md']);
  });
});

test('each source reports its own kind', () => {
  expect(sourcesOfSampleFolder.map(([, source]) => source.kind)).toEqual(['picker', 'input', 'dropped']);
});
