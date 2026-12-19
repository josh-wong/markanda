import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createIdleScan, useAppStore } from './appStore';
import { createMemoryCacheBackend } from './caching/cacheBackend';
import { NoteCache } from './caching/noteCache';
import { asFolderInputFiles, asPickerHandle, SAMPLE_TREE } from './ingestion/fakeFolders';
import { createFolderInputSource } from './ingestion/folderInputSource';
import { createPickerSource } from './ingestion/pickerSource';
import type { FilterEngine, MatchedNotes } from './filtering/filterEngine';
import { EMPTY_FILTER } from './filtering/filterState';
import { DEFAULT_SCAN_SETTINGS } from './ingestion/scanSettings';
import { MAX_PARSED_FILE_BYTES } from './parsing/parseNote';
import { createInProcessBatchParser } from './parsing/workerPool';

beforeEach(() => {
  useAppStore.setState({
    activeTab: 'Overview',
    hideStopwords: true,
    showPhrases: false,
    scanSettings: DEFAULT_SCAN_SETTINGS,
    openedFolder: null,
    isOpeningFolder: false,
    openFolderError: null,
    isOpenedFolderStale: false,
    filter: EMPTY_FILTER,
    filterLink: null,
    linkNotice: null,
    savedViews: [],
    scan: createIdleScan(),
    createBatchParser: createInProcessBatchParser,
  });
});

async function waitForScan(): Promise<void> {
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).not.toBe('scanning'));
}

test('starts on the Overview tab', () => {
  expect(useAppStore.getState().activeTab).toBe('Overview');
});

test('selectTab switches the active tab', () => {
  useAppStore.getState().selectTab('Frontmatter');

  expect(useAppStore.getState().activeTab).toBe('Frontmatter');
});

test('the stopword choice survives a switch to another tab and back', () => {
  useAppStore.getState().setHideStopwords(false);
  useAppStore.getState().selectTab('Tags');
  useAppStore.getState().selectTab('Words');

  expect(useAppStore.getState().hideStopwords).toBe(false);
});

test('openSource keeps only the files the ignore rules allow', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));

  expect(useAppStore.getState().openedFolder?.files).toHaveLength(3);
});

test('openSource reports an error and stays closed when listing fails', async () => {
  const unreadableSource = {
    rootName: 'Vault',
    kind: 'picker' as const,
    list: () => {
      throw new Error('permission denied');
    },
    probe: () => Promise.resolve([]),
  };

  await useAppStore.getState().openSource(unreadableSource);

  expect(useAppStore.getState().openedFolder).toBeNull();
  expect(useAppStore.getState().openFolderError).toBe('Could not read that folder: permission denied');
});

test('updateScanSettings lists the open folder again under the new rules', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));

  await useAppStore.getState().updateScanSettings({ ...DEFAULT_SCAN_SETTINGS, ignoredFolders: ['Daily'] });

  expect(useAppStore.getState().openedFolder?.files.map((file) => file.path)).toEqual(['Welcome.md']);
});

test('openSource ignores a listing that finishes after a newer one started', async () => {
  let releaseSlowListing = () => {};
  const slowSource = {
    rootName: 'Slow',
    kind: 'picker' as const,
    async *list() {
      await new Promise<void>((resolve) => {
        releaseSlowListing = resolve;
      });
      yield { path: 'Old.md', size: 0, lastModified: 0, file: () => Promise.resolve(new File([], 'Old.md')) };
    },
    probe: () => Promise.resolve([]),
  };
  const slowOpen = useAppStore.getState().openSource(slowSource);

  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Fast', SAMPLE_TREE)));
  releaseSlowListing();
  await slowOpen;

  expect(useAppStore.getState().openedFolder?.source.rootName).toBe('Fast');
});

test('openSource ignores the error of a listing that a newer one replaced', async () => {
  let failSlowListing = () => {};
  const slowFailingSource = {
    rootName: 'Slow',
    kind: 'picker' as const,
    // eslint-disable-next-line require-yield -- never yields: it only rejects
    async *list() {
      await new Promise<void>((_resolve, reject) => {
        failSlowListing = () => reject(new Error('permission denied'));
      });
    },
    probe: () => Promise.resolve([]),
  };
  const slowOpen = useAppStore.getState().openSource(slowFailingSource);

  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Fast', SAMPLE_TREE)));
  failSlowListing();
  await slowOpen;

  expect(useAppStore.getState().openFolderError).toBeNull();
});

function createGatedSource(rootName: string, paths: string[]) {
  let openGate = () => {};
  const gate = new Promise<void>((resolve) => {
    openGate = resolve;
  });
  const source = {
    rootName,
    kind: 'picker' as const,
    async *list() {
      await gate;
      for (const path of paths) {
        yield { path, size: 0, lastModified: 0, file: () => Promise.resolve(new File([], path)) };
      }
    },
    probe: () => Promise.resolve([]),
  };
  return { source, openGate };
}

test('updateScanSettings keeps the folder being opened instead of re-listing the open one', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Open', SAMPLE_TREE)));
  const { source: slowSource, openGate } = createGatedSource('Slow', ['Note.md']);
  const slowOpen = useAppStore.getState().openSource(slowSource);

  const settingsSaved = useAppStore.getState().updateScanSettings(DEFAULT_SCAN_SETTINGS);
  openGate();
  await Promise.all([slowOpen, settingsSaved]);

  expect(useAppStore.getState().openedFolder?.source.rootName).toBe('Slow');
});

test('updateScanSettings applies to a first folder that is still being listed', async () => {
  const { source, openGate } = createGatedSource('Vault', ['drafts/idea.md', 'Note.md']);
  const firstOpen = useAppStore.getState().openSource(source);

  const settingsSaved = useAppStore
    .getState()
    .updateScanSettings({ ...DEFAULT_SCAN_SETTINGS, ignoredFolders: ['drafts'] });
  openGate();
  await Promise.all([firstOpen, settingsSaved]);

  expect(useAppStore.getState().openedFolder?.files.map((file) => file.path)).toEqual(['Note.md']);
});

test('openSource clears the previous error as soon as a new attempt starts', async () => {
  useAppStore.getState().reportOpenFolderError('Drop one folder, not files.');
  const { source, openGate } = createGatedSource('Vault', ['Note.md']);

  const open = useAppStore.getState().openSource(source);

  expect(useAppStore.getState().openFolderError).toBeNull();
  openGate();
  await open;
});

test('openSource reports that it is opening until the listing finishes', async () => {
  const { source, openGate } = createGatedSource('Vault', ['Note.md']);

  const open = useAppStore.getState().openSource(source);
  const isOpeningWhileListing = useAppStore.getState().isOpeningFolder;
  openGate();
  await open;

  expect([isOpeningWhileListing, useAppStore.getState().isOpeningFolder]).toEqual([true, false]);
});

test('openSource keeps reporting that it is opening while a newer listing is still running', async () => {
  const { source: slowSource, openGate: finishSlowListing } = createGatedSource('Slow', ['Old.md']);
  const { source: newerSource, openGate: finishNewerListing } = createGatedSource('Newer', ['New.md']);
  const slowOpen = useAppStore.getState().openSource(slowSource);
  const newerOpen = useAppStore.getState().openSource(newerSource);

  finishSlowListing();
  await slowOpen;
  const isOpeningAfterSlowFinished = useAppStore.getState().isOpeningFolder;
  finishNewerListing();
  await newerOpen;

  expect([isOpeningAfterSlowFinished, useAppStore.getState().isOpeningFolder]).toEqual([true, false]);
});

test('openSource scans the listed files and indexes one record per note, with ids in path order', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));
  await waitForScan();

  const { scan } = useAppStore.getState();
  expect(scan.status).toBe('done');
  expect(scan.filesParsed).toBe(3);
  expect(scan.noteIndex.notes.map((note) => [note.id, note.path])).toEqual([
    [0, 'Daily/2026-01-05.md'],
    [1, 'Daily/Archive/2025-12-31.md'],
    [2, 'Welcome.md'],
  ]);
});

test('a finished scan answers filters through the filter engine', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));
  await waitForScan();

  const { filterEngine } = useAppStore.getState().scan;
  expect(filterEngine.match({ ...EMPTY_FILTER, folders: ['Daily'] }).ids.size).toBe(2);
});

test('a match memoised on the engine and indexGeneration stays aggregatable through every batch and the final id reassignment', async () => {
  // Mirrors a view's useMemo keyed on [filterEngine, indexGeneration, filter]; the engine's identity is unchanged throughout.
  let memo: { engine: FilterEngine; generation: number; matched: MatchedNotes } | null = null;
  const unsubscribe = useAppStore.subscribe(({ scan }) => {
    if (memo?.engine !== scan.filterEngine || memo.generation !== scan.indexGeneration) {
      memo = { engine: scan.filterEngine, generation: scan.indexGeneration, matched: scan.filterEngine.match(EMPTY_FILTER) };
    }
  });
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));
  await waitForScan();
  unsubscribe();

  const { filterEngine } = useAppStore.getState().scan;
  const memoisedMatch = memo!.matched;
  expect(() => filterEngine.aggregate('tagCounts', memoisedMatch)).not.toThrow();
});

test('openSource detects the dialect from the top-level names before the ignore rules drop them', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));

  expect(useAppStore.getState().openedFolder?.dialect).toBe('obsidian');
});

test('a scan of a folder with no Markdown files finishes with no notes', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', { 'image.png': 'x' })));
  await waitForScan();

  expect(useAppStore.getState().scan).toMatchObject({ status: 'done', filesTotal: 0 });
  expect(useAppStore.getState().scan.noteIndex.noteCount).toBe(0);
});

test('a newer scan replaces the notes of the one before it', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('First', SAMPLE_TREE)));
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Second', { 'Only.md': 'one' })));
  await waitForScan();

  expect(useAppStore.getState().scan.noteIndex.notes.map((note) => note.path)).toEqual(['Only.md']);
});

test('a scan that cannot start reports its error instead of throwing', async () => {
  useAppStore.setState({
    createBatchParser: () => {
      throw new Error('workers are blocked');
    },
  });

  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));
  await waitForScan();

  expect(useAppStore.getState().scan).toMatchObject({
    status: 'failed',
    error: 'Could not parse the notes: workers are blocked',
  });
});

test('scan counts the notes that could not be read', async () => {
  const brokenSource = {
    rootName: 'Vault',
    kind: 'picker' as const,
    list: async function* () {
      yield { path: 'Broken.md', size: 3, lastModified: 1, file: () => Promise.reject(new Error('gone')) };
    },
    probe: () => Promise.resolve([]),
  };

  await useAppStore.getState().openSource(brokenSource);
  await waitForScan();

  expect(useAppStore.getState().scan.unreadableCount).toBe(1);
});

test('scan counts the notes over the size limit apart from the unreadable ones', async () => {
  const oversizedSource = {
    rootName: 'Vault',
    kind: 'picker' as const,
    list: async function* () {
      yield { path: 'Huge.md', size: MAX_PARSED_FILE_BYTES + 1, lastModified: 1, file: () => Promise.reject(new Error('never read')) };
    },
    probe: () => Promise.resolve([]),
  };

  await useAppStore.getState().openSource(oversizedSource);
  await waitForScan();

  const { oversizedCount, unreadableCount } = useAppStore.getState().scan;
  expect({ oversizedCount, unreadableCount }).toEqual({ oversizedCount: 1, unreadableCount: 0 });
});

const brokenListingSource = {
  rootName: 'Vault',
  kind: 'picker' as const,
  list: () => {
    throw new Error('permission denied');
  },
  probe: () => Promise.resolve([]),
};

test('a failed rescan keeps the open folder and marks its file count as stale', async () => {
  const source = createPickerSource(asPickerHandle('Vault', SAMPLE_TREE));
  await useAppStore.getState().openSource(source);
  await waitForScan();

  await useAppStore.getState().openSource(brokenListingSource);

  const { openedFolder, isOpenedFolderStale, openFolderError } = useAppStore.getState();
  expect({ isOpen: openedFolder !== null, isOpenedFolderStale, openFolderError }).toEqual({
    isOpen: true,
    isOpenedFolderStale: true,
    openFolderError: 'Could not read that folder: permission denied',
  });
});

test('a failed first open leaves nothing stale', async () => {
  await useAppStore.getState().openSource(brokenListingSource);

  expect(useAppStore.getState().isOpenedFolderStale).toBe(false);
});

test('a rescan that works clears the stale mark', async () => {
  const source = createPickerSource(asPickerHandle('Vault', SAMPLE_TREE));
  await useAppStore.getState().openSource(source);
  await useAppStore.getState().openSource(brokenListingSource);

  await useAppStore.getState().openSource(source);

  expect(useAppStore.getState().isOpenedFolderStale).toBe(false);
});

test('dismissing the error hides it but the file count stays marked stale', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));
  await useAppStore.getState().openSource(brokenListingSource);

  useAppStore.getState().dismissOpenFolderError();

  const { openFolderError, isOpenedFolderStale } = useAppStore.getState();
  expect({ openFolderError, isOpenedFolderStale }).toEqual({ openFolderError: null, isOpenedFolderStale: true });
});

test('opening a different folder clears the filter, and rescanning the same one keeps it', async () => {
  const source = createPickerSource(asPickerHandle('Vault', SAMPLE_TREE));
  await useAppStore.getState().openSource(source);
  useAppStore.getState().setFilter({ ...EMPTY_FILTER, folders: ['Daily'] }, 'bar');

  await useAppStore.getState().openSource(source);
  const filterAfterRescan = useAppStore.getState().filter.folders;
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Other', { 'a.md': 'x' })));

  expect({ filterAfterRescan, filterAfterNewFolder: useAppStore.getState().filter.folders }).toEqual({
    filterAfterRescan: ['Daily'],
    filterAfterNewFolder: [],
  });
});

test('choosing the same folder again through a folder input keeps the filter', async () => {
  await useAppStore.getState().openSource(createFolderInputSource(asFolderInputFiles('Vault', SAMPLE_TREE)));
  useAppStore.getState().setFilter({ ...EMPTY_FILTER, folders: ['Daily'] }, 'bar');

  await useAppStore.getState().openSource(createFolderInputSource(asFolderInputFiles('Vault', SAMPLE_TREE)));

  expect(useAppStore.getState().filter.folders).toEqual(['Daily']);
});

test('reopening an unchanged folder takes every note from the cache', async () => {
  useAppStore.setState({ noteCache: new NoteCache(createMemoryCacheBackend()) });
  const openVault = () => useAppStore.getState().openSource(createFolderInputSource(asFolderInputFiles('Vault', SAMPLE_TREE)));
  await openVault();
  await waitForScan();
  const firstTitles = useAppStore.getState().scan.noteIndex.notes.map((note) => note.title);

  await openVault();
  await waitForScan();

  const { status, reusedCount, filesParsed, noteIndex } = useAppStore.getState().scan;
  expect({ status, reusedCount, filesParsed, titles: noteIndex.notes.map((note) => note.title) }).toEqual({
    status: 'done',
    reusedCount: 3,
    filesParsed: 3,
    titles: firstTitles,
  });
});

test('clearing the cache forgets the folder offered for reopening', async () => {
  const directoryHandle = asPickerHandle('Vault', SAMPLE_TREE);
  useAppStore.setState({ noteCache: new NoteCache(createMemoryCacheBackend()), reopenableFolder: { rootName: 'Vault', directoryHandle } });

  await useAppStore.getState().clearCache();

  expect(useAppStore.getState().reopenableFolder).toBeNull();
});

const LINKED_FILTER = { ...EMPTY_FILTER, tags: { mode: 'any' as const, values: ['draft'] } };

test('a waiting link applies its filter when the folder it names is opened', async () => {
  useAppStore.setState({ filterLink: { folderName: 'Vault', filter: LINKED_FILTER } });

  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));

  expect(useAppStore.getState().filter).toEqual(LINKED_FILTER);
  expect(useAppStore.getState().filterLink).toBeNull();
  expect(useAppStore.getState().linkNotice).toBeNull();
});

test('a waiting link for another folder applies nothing, stays waiting and shows a notice naming both folders', async () => {
  const journalLink = { folderName: 'Journal', filter: LINKED_FILTER };
  useAppStore.setState({ filterLink: journalLink });

  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));

  expect(useAppStore.getState().filter).toEqual(EMPTY_FILTER);
  expect(useAppStore.getState().filterLink).toEqual(journalLink);
  expect(useAppStore.getState().linkNotice).toContain('"Journal"');
  expect(useAppStore.getState().linkNotice).toContain('"Vault"');
});

test('a link left waiting by another folder applies when the folder it names is opened', async () => {
  useAppStore.setState({ filterLink: { folderName: 'Journal', filter: LINKED_FILTER } });
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));

  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Journal', SAMPLE_TREE)));

  expect(useAppStore.getState().filter).toEqual(LINKED_FILTER);
  expect(useAppStore.getState().filterLink).toBeNull();
  expect(useAppStore.getState().linkNotice).toBeNull();
});

test('a link received with no folder open waits for a folder', () => {
  const link = { folderName: 'Vault', filter: LINKED_FILTER };

  useAppStore.getState().receiveFilterLink(link);

  expect(useAppStore.getState().filterLink).toEqual(link);
  expect(useAppStore.getState().filter).toEqual(EMPTY_FILTER);
});

test('reporting an unreadable link shows a notice and leaves the filter alone', () => {
  useAppStore.getState().reportUnreadableLink();

  expect(useAppStore.getState().linkNotice).toContain('could not be read');
  expect(useAppStore.getState().filter).toEqual(EMPTY_FILTER);
});

test('a link received for the open folder applies its filter at once', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));

  useAppStore.getState().receiveFilterLink({ folderName: 'Vault', filter: LINKED_FILTER });

  expect(useAppStore.getState().filter).toEqual(LINKED_FILTER);
  expect(useAppStore.getState().filterLink).toBeNull();
});

test('a link received for another folder than the open one waits with a notice and leaves the filter alone', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));
  const journalLink = { folderName: 'Journal', filter: LINKED_FILTER };

  useAppStore.getState().receiveFilterLink(journalLink);

  expect(useAppStore.getState().filter).toEqual(EMPTY_FILTER);
  expect(useAppStore.getState().filterLink).toEqual(journalLink);
  expect(useAppStore.getState().linkNotice).toContain('"Journal"');
});

test('a rescan keeps the filter and leaves a waiting link alone', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));
  const journalLink = { folderName: 'Journal', filter: LINKED_FILTER };
  useAppStore.setState({ filter: LINKED_FILTER, filterLink: journalLink });

  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));

  expect(useAppStore.getState().filter).toEqual(LINKED_FILTER);
  expect(useAppStore.getState().filterLink).toEqual(journalLink);
});

test('opening a folder without a link starts it unfiltered', async () => {
  useAppStore.setState({ filter: LINKED_FILTER });

  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));

  expect(useAppStore.getState().filter).toEqual(EMPTY_FILTER);
});

test('applySavedView replaces the filter with the view\'s', () => {
  useAppStore.getState().applySavedView({ name: 'Drafts', filter: LINKED_FILTER });

  expect(useAppStore.getState().filter).toEqual(LINKED_FILTER);
});

test.each([
  ['a blank name', '   ', LINKED_FILTER],
  ['a filter that restores nothing', 'Drafts', EMPTY_FILTER],
])('saving a view with %s stores nothing', async (_description, name, filter) => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));
  useAppStore.setState({ filter });

  expect(useAppStore.getState().saveCurrentView(name)).toBe(false);

  expect(useAppStore.getState().savedViews).toEqual([]);
});

test('saving a view under a name with spaces around it stores the trimmed name', async () => {
  await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', SAMPLE_TREE)));
  useAppStore.setState({ filter: LINKED_FILTER });

  useAppStore.getState().saveCurrentView('  Drafts ');

  expect(useAppStore.getState().savedViews.map((view) => view.name)).toEqual(['Drafts']);
});

test('saving a view with no folder open stores nothing', () => {
  expect(useAppStore.getState().saveCurrentView('Drafts')).toBe(false);
  expect(useAppStore.getState().savedViews).toEqual([]);
});

describe('phrases', () => {
  const REPEATED_PHRASE_TREE = {
    'a.md': 'graph database notes. graph database again.',
    'b.md': 'a graph database appears here.',
    'c.md': 'nothing shared',
  };

  async function openRepeatedPhraseFolder(): Promise<void> {
    await useAppStore.getState().openSource(createPickerSource(asPickerHandle('Vault', REPEATED_PHRASE_TREE)));
    await waitForScan();
  }

  test('a finished scan has no phrases until they are switched on', async () => {
    await openRepeatedPhraseFolder();

    expect(useAppStore.getState().scan.phrases).toEqual({ status: 'off' });
  });

  test('switching phrases on after the scan builds them and prunes by folder count', async () => {
    await openRepeatedPhraseFolder();

    useAppStore.getState().setShowPhrases(true);

    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));
    const { phrases } = useAppStore.getState().scan;
    expect(phrases.status === 'ready' && phrases.index.phraseOf(0)).toBe('graph database');
    expect(phrases.status === 'ready' && phrases.index.phraseCount).toBe(1);
  });

  test('switching phrases on before a scan builds them when it finishes', async () => {
    useAppStore.getState().setShowPhrases(true);

    await openRepeatedPhraseFolder();

    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));
  });

  test('switching phrases on again after a failed build builds them', async () => {
    await openRepeatedPhraseFolder();
    useAppStore.getState().setShowPhrases(true);
    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));
    const { scan } = useAppStore.getState();
    useAppStore.setState({ scan: { ...scan, phrases: { status: 'failed', error: 'Could not read a file' } } });

    useAppStore.getState().setShowPhrases(true);

    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));
  });

  test('switching phrases off frees them', async () => {
    await openRepeatedPhraseFolder();
    useAppStore.getState().setShowPhrases(true);
    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));

    useAppStore.getState().setShowPhrases(false);

    expect(useAppStore.getState().scan.phrases).toEqual({ status: 'off' });
  });

  test('a new scan starts without the earlier scan phrases and builds them again', async () => {
    await openRepeatedPhraseFolder();
    useAppStore.getState().setShowPhrases(true);
    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));
    const firstIndex = (useAppStore.getState().scan.phrases as { index: unknown }).index;

    await useAppStore.getState().updateScanSettings({ ...DEFAULT_SCAN_SETTINGS, ignoredFolders: ['other'] });
    await waitForScan();

    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));
    expect((useAppStore.getState().scan.phrases as { index: unknown }).index).not.toBe(firstIndex);
  });

  const GRAPH_DATABASE_FILTER = { ...EMPTY_FILTER, phrases: ['graph database'] };

  function matchedPaths(): string[] {
    const { scan, filter } = useAppStore.getState();
    return [...scan.filterEngine.match(filter).ids.toArray()].map((id) => scan.noteIndex.notes[id]?.path as string);
  }

  test('a phrase filter matches no note until its phrases are built, then the notes that use the phrase', async () => {
    await openRepeatedPhraseFolder();

    useAppStore.getState().setFilter(GRAPH_DATABASE_FILTER, 'chart');

    expect(matchedPaths()).toEqual([]);
    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));
    expect(matchedPaths()).toEqual(['a.md', 'b.md']);
  });

  test('switching phrases off keeps them while a phrase filter needs them', async () => {
    await openRepeatedPhraseFolder();
    useAppStore.getState().setShowPhrases(true);
    useAppStore.getState().setFilter(GRAPH_DATABASE_FILTER, 'chart');
    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));

    useAppStore.getState().setShowPhrases(false);

    expect(useAppStore.getState().scan.phrases.status).toBe('ready');
    expect(matchedPaths()).toEqual(['a.md', 'b.md']);
  });

  test('removing the last phrase filter frees the phrases when they are switched off', async () => {
    await openRepeatedPhraseFolder();
    useAppStore.getState().setFilter(GRAPH_DATABASE_FILTER, 'chart');
    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));

    useAppStore.getState().setFilter(EMPTY_FILTER, 'bar');

    expect(useAppStore.getState().scan.phrases).toEqual({ status: 'off' });
  });

  test('a link with a phrase filter builds the phrases once the folder scan finishes', async () => {
    useAppStore.getState().receiveFilterLink({ folderName: 'Vault', filter: GRAPH_DATABASE_FILTER });

    await openRepeatedPhraseFolder();

    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));
    expect(matchedPaths()).toEqual(['a.md', 'b.md']);
  });

  async function failPhraseBuildForFilter(): Promise<void> {
    await openRepeatedPhraseFolder();
    useAppStore.getState().setFilter(GRAPH_DATABASE_FILTER, 'chart');
    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));
    const { scan } = useAppStore.getState();
    useAppStore.setState({ scan: { ...scan, phrases: { status: 'failed', error: 'Could not read a file' } } });
  }

  test('a filter change after a failed phrase build leaves it failed instead of reading every file again', async () => {
    await failPhraseBuildForFilter();

    useAppStore.getState().setFilter({ ...GRAPH_DATABASE_FILTER, text: 'q' }, 'bar');

    expect(useAppStore.getState().scan.phrases.status).toBe('failed');
  });

  test('switching phrases off after a failed build that a phrase filter needs leaves it failed', async () => {
    await failPhraseBuildForFilter();

    useAppStore.getState().setShowPhrases(false);

    expect(useAppStore.getState().scan.phrases.status).toBe('failed');
  });

  test('retrying a failed phrase build that a phrase filter needs builds the phrases', async () => {
    await failPhraseBuildForFilter();

    useAppStore.getState().retryPhraseBuild();

    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));
    expect(matchedPaths()).toEqual(['a.md', 'b.md']);
  });

  test('a saved view with a phrase filter builds the phrases', async () => {
    await openRepeatedPhraseFolder();

    useAppStore.getState().applySavedView({ name: 'Graphs', filter: GRAPH_DATABASE_FILTER });

    await vi.waitFor(() => expect(useAppStore.getState().scan.phrases.status).toBe('ready'));
    expect(matchedPaths()).toEqual(['a.md', 'b.md']);
  });
});
