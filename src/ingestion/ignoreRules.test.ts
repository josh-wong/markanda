import { describe, expect, test } from 'vitest';
import { createDroppedFolderSource } from './droppedFolderSource';
import type { FileSource } from './fileSource';
import { asFolderInputFiles, asPickerHandle, buildFile, SAMPLE_TREE } from './fakeFolders';
import { createFolderInputSource } from './folderInputSource';
import { listUnignoredFiles } from './ignoreRules';
import { createPickerSource } from './pickerSource';
import { DEFAULT_SCAN_SETTINGS, type ScanSettings } from './scanSettings';

type IgnoreSettings = Pick<ScanSettings, 'ignoredFolders' | 'ignoreDotFolders'>;

/** The folder input reports every file, so only the path rules decide whether this one survives. */
async function isIgnoredPath(path: string, settings: IgnoreSettings): Promise<boolean> {
  const source = createFolderInputSource(asFolderInputFiles('Vault', { [path]: '' }));
  return (await listUnignoredFiles(source, settings)).length === 0;
}

/** Captures the callback the listing hands to the source, which is what keeps `node_modules` unwalked. */
async function isIgnoredFolder(folderPath: string, settings: IgnoreSettings): Promise<boolean> {
  let shouldSkipFolder: ((folderPath: string) => boolean) | undefined;
  const source: FileSource = {
    rootName: 'Vault',
    kind: 'picker',
    list(options) {
      shouldSkipFolder = options?.shouldSkipFolder;
      return (async function* () {})();
    },
    probe: () => Promise.resolve([]),
  };
  await listUnignoredFiles(source, settings);
  return shouldSkipFolder?.(folderPath) ?? false;
}

describe('listUnignoredFiles by path with the default settings', () => {
  test.each(['.git/config', '.obsidian/app.json', '.trash/old.md', 'node_modules/pkg/readme.md', 'logseq/bak/page.md'])(
    'ignores %s',
    async (path) => expect(await isIgnoredPath(path, DEFAULT_SCAN_SETTINGS)).toBe(true),
  );

  test.each(['Welcome.md', 'Daily/2026-01-05.md', 'logseq/pages/page.md', 'bak/page.md'])('keeps %s', async (path) =>
    expect(await isIgnoredPath(path, DEFAULT_SCAN_SETTINGS)).toBe(false),
  );

  test('ignores a listed folder nested at any depth', async () => {
    expect(await isIgnoredPath('docs/site/node_modules/x.md', DEFAULT_SCAN_SETTINGS)).toBe(true);
  });

  test('ignores any dot-folder, not only the listed ones', async () => {
    expect(await isIgnoredPath('notes/.cache/x.md', DEFAULT_SCAN_SETTINGS)).toBe(true);
  });

  test('keeps a note whose file name starts with a dot', async () => {
    expect(await isIgnoredPath('notes/.hidden.md', DEFAULT_SCAN_SETTINGS)).toBe(false);
  });
});

describe('listUnignoredFiles by extension', () => {
  test.each(['page.md', 'page.markdown', 'page.mdx', 'PAGE.MDX'])('reads %s', async (path) =>
    expect(await isIgnoredPath(path, DEFAULT_SCAN_SETTINGS)).toBe(false),
  );

  test.each(['page.txt', 'page.qmd', 'page.mdxx'])('skips %s', async (path) =>
    expect(await isIgnoredPath(path, DEFAULT_SCAN_SETTINGS)).toBe(true),
  );
});

describe('listUnignoredFiles by path with edited settings', () => {
  test('keeps dot-folders when ignoring them is switched off', async () => {
    const settings = { ignoredFolders: [], ignoreDotFolders: false };

    expect(await isIgnoredPath('.notes/x.md', settings)).toBe(false);
  });

  test('ignores a folder the user added to the list', async () => {
    const settings = { ignoredFolders: ['drafts'], ignoreDotFolders: true };

    expect(await isIgnoredPath('drafts/idea.md', settings)).toBe(true);
  });

  test('ignores a listed folder whatever its letter case', async () => {
    const settings = { ignoredFolders: ['Drafts'], ignoreDotFolders: false };

    expect(await isIgnoredPath('drafts/idea.md', settings)).toBe(true);
    expect(await isIgnoredPath('NODE_MODULES/pkg/readme.md', DEFAULT_SCAN_SETTINGS)).toBe(true);
  });

  test('tolerates slashes around a listed folder', async () => {
    const settings = { ignoredFolders: ['/drafts/'], ignoreDotFolders: true };

    expect(await isIgnoredPath('drafts/idea.md', settings)).toBe(true);
  });

  test.each(['./drafts', 'drafts\\', '.\\drafts/'])('reads %j as the drafts folder', async (entry) => {
    const settings = { ignoredFolders: [entry], ignoreDotFolders: false };

    expect(await isIgnoredPath('drafts/idea.md', settings)).toBe(true);
  });

  test('ignores nothing for a blank entry', async () => {
    const settings = { ignoredFolders: ['', '/'], ignoreDotFolders: false };

    expect(await isIgnoredPath('Welcome.md', settings)).toBe(false);
  });
});

test('listUnignoredFiles drops ignored files and keeps the rest', async () => {
  const source = createPickerSource(asPickerHandle('Vault', SAMPLE_TREE));

  const paths = (await listUnignoredFiles(source, DEFAULT_SCAN_SETTINGS)).map((file) => file.path).sort();

  expect(paths).toEqual(['Daily/2026-01-05.md', 'Daily/Archive/2025-12-31.md', 'Welcome.md']);
});

describe('listUnignoredFiles skipping folders', () => {
  test('ignores a listed folder', async () => {
    expect(await isIgnoredFolder('docs/node_modules', DEFAULT_SCAN_SETTINGS)).toBe(true);
  });

  test('ignores the second folder of a two-folder entry only once both are present', async () => {
    expect([await isIgnoredFolder('logseq', DEFAULT_SCAN_SETTINGS), await isIgnoredFolder('logseq/bak', DEFAULT_SCAN_SETTINGS)]).toEqual([
      false,
      true,
    ]);
  });

  test('keeps an ordinary folder', async () => {
    expect(await isIgnoredFolder('Daily/Archive', DEFAULT_SCAN_SETTINGS)).toBe(false);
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

test('listing keeps .md and .markdown files at any depth, in any letter case, and drops other files', async () => {
  const source = createPickerSource(
    asPickerHandle('Vault', {
      'a.md': '',
      'deep/b.MARKDOWN': '',
      'deep/er/c.Md': '',
      'image.png': '',
      'notes.txt': '',
      'md': '',
    }),
  );

  const files = await listUnignoredFiles(source, DEFAULT_SCAN_SETTINGS);

  expect(files.map((file) => file.path).sort()).toEqual(['a.md', 'deep/b.MARKDOWN', 'deep/er/c.Md']);
});
