import { describe, expect, test } from 'vitest';
import { createDroppedFolderSource } from './droppedFolderSource';
import { asPickerHandle, buildFile, SAMPLE_TREE } from './fakeFolders';
import { isIgnoredFolder, isIgnoredPath, listUnignoredFiles } from './ignoreRules';
import { createPickerSource } from './pickerSource';
import { DEFAULT_SCAN_SETTINGS } from './scanSettings';

describe('isIgnoredPath with the default settings', () => {
  test.each(['.git/config', '.obsidian/app.json', '.trash/old.md', 'node_modules/pkg/readme.md', 'logseq/bak/page.md'])(
    'ignores %s',
    (path) => expect(isIgnoredPath(path, DEFAULT_SCAN_SETTINGS)).toBe(true),
  );

  test.each(['Welcome.md', 'Daily/2026-01-05.md', 'logseq/pages/page.md', 'bak/page.md'])('keeps %s', (path) =>
    expect(isIgnoredPath(path, DEFAULT_SCAN_SETTINGS)).toBe(false),
  );

  test('ignores a listed folder nested at any depth', () => {
    expect(isIgnoredPath('docs/site/node_modules/x.md', DEFAULT_SCAN_SETTINGS)).toBe(true);
  });

  test('ignores any dot-folder, not only the listed ones', () => {
    expect(isIgnoredPath('notes/.cache/x.md', DEFAULT_SCAN_SETTINGS)).toBe(true);
  });

  test('keeps a note whose file name starts with a dot', () => {
    expect(isIgnoredPath('notes/.hidden.md', DEFAULT_SCAN_SETTINGS)).toBe(false);
  });
});

describe('isIgnoredPath with edited settings', () => {
  test('keeps dot-folders when ignoring them is switched off', () => {
    const settings = { ignoredFolders: [], ignoreDotFolders: false };

    expect(isIgnoredPath('.notes/x.md', settings)).toBe(false);
  });

  test('ignores a folder the user added to the list', () => {
    const settings = { ignoredFolders: ['drafts'], ignoreDotFolders: true };

    expect(isIgnoredPath('drafts/idea.md', settings)).toBe(true);
  });

  test('ignores a listed folder whatever its letter case', () => {
    const settings = { ignoredFolders: ['Drafts'], ignoreDotFolders: false };

    expect(isIgnoredPath('drafts/idea.md', settings)).toBe(true);
    expect(isIgnoredPath('NODE_MODULES/pkg/readme.md', DEFAULT_SCAN_SETTINGS)).toBe(true);
  });

  test('tolerates slashes around a listed folder', () => {
    const settings = { ignoredFolders: ['/drafts/'], ignoreDotFolders: true };

    expect(isIgnoredPath('drafts/idea.md', settings)).toBe(true);
  });

  test.each(['./drafts', 'drafts\\', '.\\drafts/'])('reads %j as the drafts folder', (entry) => {
    const settings = { ignoredFolders: [entry], ignoreDotFolders: false };

    expect(isIgnoredPath('drafts/idea.md', settings)).toBe(true);
  });

  test('ignores nothing for a blank entry', () => {
    const settings = { ignoredFolders: ['', '/'], ignoreDotFolders: false };

    expect(isIgnoredPath('Welcome.md', settings)).toBe(false);
  });
});

test('listUnignoredFiles drops ignored files and keeps the rest', async () => {
  const source = createPickerSource(asPickerHandle('Vault', SAMPLE_TREE));

  const paths = (await listUnignoredFiles(source, DEFAULT_SCAN_SETTINGS)).map((file) => file.path).sort();

  expect(paths).toEqual(['Daily/2026-01-05.md', 'Daily/Archive/2025-12-31.md', 'Welcome.md']);
});

describe('isIgnoredFolder', () => {
  test('ignores a listed folder', () => {
    expect(isIgnoredFolder('docs/node_modules', DEFAULT_SCAN_SETTINGS)).toBe(true);
  });

  test('ignores the second folder of a two-folder entry only once both are present', () => {
    expect([isIgnoredFolder('logseq', DEFAULT_SCAN_SETTINGS), isIgnoredFolder('logseq/bak', DEFAULT_SCAN_SETTINGS)]).toEqual([
      false,
      true,
    ]);
  });

  test('keeps an ordinary folder', () => {
    expect(isIgnoredFolder('Daily/Archive', DEFAULT_SCAN_SETTINGS)).toBe(false);
  });
});

describe('listUnignoredFiles never enters an ignored folder', () => {
  const failIfEntered = () => {
    throw new Error('walked into an ignored folder');
  };

  test('picker source', async () => {
    const ignoredFolder = { kind: 'directory', name: 'node_modules', entries: failIfEntered };
    const readableFile = { kind: 'file', getFile: () => Promise.resolve(buildFile('ok.md', 'hi')) };
    const root = {
      kind: 'directory',
      name: 'Vault',
      async *entries() {
        yield ['node_modules', ignoredFolder];
        yield ['ok.md', readableFile];
      },
    } as unknown as FileSystemDirectoryHandle;

    const files = await listUnignoredFiles(createPickerSource(root), DEFAULT_SCAN_SETTINGS);

    expect(files.map((file) => file.path)).toEqual(['ok.md']);
  });

  test('dropped folder source', async () => {
    const ignoredFolder = { isDirectory: true, name: 'node_modules', createReader: failIfEntered };
    const readableFile = { isDirectory: false, name: 'ok.md', file: (onFile: (file: File) => void) => onFile(buildFile('ok.md', 'hi')) };
    const batches = [[ignoredFolder, readableFile], []];
    const root = {
      name: 'Vault',
      createReader: () => ({ readEntries: (onBatch: (batch: unknown[]) => void) => onBatch(batches.shift() ?? []) }),
    } as unknown as FileSystemDirectoryEntry;

    const files = await listUnignoredFiles(createDroppedFolderSource(root), DEFAULT_SCAN_SETTINGS);

    expect(files.map((file) => file.path)).toEqual(['ok.md']);
  });
});
