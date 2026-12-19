import { expect, test, vi } from 'vitest';
import { toSourceFile, type FileSource, type SourceFile } from '../ingestion/fileSource';
import { buildFile, type FolderTree } from '../ingestion/fakeFolders';
import { NoteIndex, type NoteRecord } from '../indexing/noteIndex';
import { parseBatch, type BatchFile } from '../parsing/parseBatch';
import type { ParseOptions } from '../parsing/parseNote';
import { createMemoryCacheBackend, type CacheBackend } from './cacheBackend';
import { NoteCache, parseSettingsKey } from './noteCache';

const OPTIONS: ParseOptions = { dialect: 'plain', tagKeys: ['tags', 'tag'], createdDateKey: '', modifiedDateKey: '' };
const SETTINGS_KEY = parseSettingsKey(OPTIONS);

const GARDEN: FolderTree = {
  'Welcome.md': '# Welcome\n\nThe garden needs water. #plants',
  'Daily/2026-01-05.md': 'Planted tomatoes and basil today.',
  'Daily/2026-01-06.md': 'Watered the tomatoes again.',
  'Projects/Shed.md': '---\nstatus: draft\n---\nBuild a shed for the tools.',
};

function withoutPaths(tree: FolderTree, ...paths: string[]): FolderTree {
  return Object.fromEntries(Object.entries(tree).filter(([path]) => !paths.includes(path)));
}

function filesOf(tree: FolderTree): SourceFile[] {
  return Object.entries(tree).map(([path, content]) => toSourceFile(path, buildFile(path, content)));
}

function folderNamed(rootName: string, directoryHandle?: FileSystemDirectoryHandle): FileSource {
  return {
    rootName,
    kind: directoryHandle ? 'picker' : 'input',
    directoryHandle,
    async *list() {},
    probe: async () => [],
  };
}

/** A handle that only `isSameEntry` can tell apart, the one check the cache makes. */
function fakeHandle(name: string): FileSystemDirectoryHandle {
  const handle = { kind: 'directory', name, isSameEntry: async (other: unknown) => other === handle };
  return handle as unknown as FileSystemDirectoryHandle;
}

async function toBatchFiles(files: SourceFile[]): Promise<BatchFile[]> {
  return Promise.all(
    files.map(async ({ path, size, lastModified, file }) => {
      try {
        return { path, size, lastModified, file: await file() };
      } catch {
        return { path, size, lastModified, file: null, readError: 'unreadable' };
      }
    }),
  );
}

/** Runs a scan the way the store does: reuse, parse the rest, then save. */
async function scanWithCache(cache: NoteCache, source: FileSource, files: SourceFile[], settingsKey = SETTINGS_KEY) {
  const plan = await cache.planScan(source, files, settingsKey);
  const index = new NoteIndex(plan.vocabulary);
  index.addCachedBatch(plan.reusedNotes);
  index.addBatch(await parseBatch(await toBatchFiles(plan.filesToParse), OPTIONS));
  index.reassignIdsByPath();
  if (plan.target) {
    await cache.saveScan(plan.target, index.notes);
  }
  return {
    reusedPaths: plan.reusedNotes.map((note) => note.path),
    parsedPaths: plan.filesToParse.map((file) => file.path),
    index,
  };
}

function wordsOf(index: NoteIndex, record: NoteRecord): string[] {
  const words: string[] = [];
  for (let position = 0; position < record.terms.length; position += 2) {
    words.push(`${index.termOf(record.terms[position] as number)}×${record.terms[position + 1]}`);
  }
  return words.sort();
}

test('a second scan of an unchanged folder reuses every note and parses none', async () => {
  const cache = new NoteCache(createMemoryCacheBackend());
  const files = filesOf(GARDEN);
  await scanWithCache(cache, folderNamed('Garden'), files);

  const secondScan = await scanWithCache(cache, folderNamed('Garden'), files);

  expect([secondScan.reusedPaths.length, secondScan.parsedPaths]).toEqual([4, []]);
});

test('a new visit reuses notes whose term ids still name the same words', async () => {
  const backend = createMemoryCacheBackend();
  const files = filesOf(GARDEN);
  const firstVisit = await scanWithCache(new NoteCache(backend), folderNamed('Garden'), files);

  // A new NoteCache over the same stores is what a reload gets.
  const secondVisit = await scanWithCache(new NoteCache(backend), folderNamed('Garden'), files);

  expect(secondVisit.parsedPaths).toEqual([]);
  const wordsByVisit = [firstVisit, secondVisit].map(({ index }) => index.notes.map((note) => wordsOf(index, note)));
  expect(wordsByVisit[1]).toEqual(wordsByVisit[0]);
});

test('a file whose size changed is parsed again and the others are reused', async () => {
  const cache = new NoteCache(createMemoryCacheBackend());
  await scanWithCache(cache, folderNamed('Garden'), filesOf(GARDEN));

  const edited = { ...GARDEN, 'Welcome.md': '# Welcome\n\nThe garden needs more water.' };
  const scan = await scanWithCache(cache, folderNamed('Garden'), filesOf(edited));

  expect([scan.parsedPaths, scan.reusedPaths.length]).toEqual([['Welcome.md'], 3]);
});

test('a file whose modified time changed is parsed again', async () => {
  const cache = new NoteCache(createMemoryCacheBackend());
  await scanWithCache(cache, folderNamed('Garden'), filesOf(GARDEN));

  const touched = filesOf(GARDEN).map((file) => (file.path === 'Projects/Shed.md' ? { ...file, lastModified: 1 } : file));
  const scan = await scanWithCache(cache, folderNamed('Garden'), touched);

  expect(scan.parsedPaths).toEqual(['Projects/Shed.md']);
});

test('changed parse settings parse every file again', async () => {
  const cache = new NoteCache(createMemoryCacheBackend());
  await scanWithCache(cache, folderNamed('Garden'), filesOf(GARDEN));

  const otherKey = parseSettingsKey({ ...OPTIONS, createdDateKey: 'planted' });
  const scan = await scanWithCache(cache, folderNamed('Garden'), filesOf(GARDEN), otherKey);

  expect([scan.parsedPaths.length, scan.reusedPaths]).toEqual([4, []]);
});

test('a file no longer listed is deleted from the cache', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await scanWithCache(cache, folderNamed('Garden'), filesOf(GARDEN));
  const { identity } = (await backend.listFolders())[0] as { identity: string };

  await scanWithCache(cache, folderNamed('Garden'), filesOf(withoutPaths(GARDEN, 'Daily/2026-01-06.md')));

  expect((await backend.readPaths(identity)).sort()).toEqual(['Daily/2026-01-05.md', 'Projects/Shed.md', 'Welcome.md']);
});

test('a note that could not be read is not stored, so the next scan reads it again', async () => {
  const cache = new NoteCache(createMemoryCacheBackend());
  const files = filesOf(GARDEN).map((file) =>
    file.path === 'Welcome.md' ? { ...file, file: () => Promise.reject(new Error('locked')) } : file,
  );
  await scanWithCache(cache, folderNamed('Garden'), files);

  const scan = await scanWithCache(cache, folderNamed('Garden'), filesOf(GARDEN));

  expect(scan.parsedPaths).toEqual(['Welcome.md']);
});

test('a folder of the same name sharing under half the cached paths is a new folder, and its save deletes the old one', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await scanWithCache(cache, folderNamed('Notes'), filesOf(GARDEN));

  const otherFolder = { 'Welcome.md': GARDEN['Welcome.md'] as string, 'Recipes/Soup.md': 'Onion soup.' };
  const scan = await scanWithCache(cache, folderNamed('Notes'), filesOf(otherFolder));

  const [folder, ...otherFolders] = await backend.listFolders();
  const { notes, terms } = await backend.readFolder(folder!.identity);
  expect([scan.reusedPaths, otherFolders, notes.length, terms.includes('tomatoes')]).toEqual([[], [], 2, false]);
});

test('a folder input scan that matches no folder keeps a picker folder of the same name', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await scanWithCache(cache, folderNamed('Notes', fakeHandle('Notes')), filesOf(GARDEN));

  await scanWithCache(cache, folderNamed('Notes'), filesOf({ 'Recipes/Soup.md': 'Onion soup.' }));

  expect(await backend.listFolders()).toHaveLength(2);
});

const DAY_MS = 24 * 60 * 60 * 1000;

/** Runs `operation` with the clock at `nowMs`, leaving timers real so the cache's time limit still runs. */
async function at<Value>(nowMs: number, operation: () => Promise<Value>): Promise<Value> {
  vi.useFakeTimers({ toFake: ['Date'], now: nowMs });
  try {
    return await operation();
  } finally {
    vi.useRealTimers();
  }
}

const SHED: FolderTree = { 'Tools.md': 'Hammer and saw.' };

test('opening a folder deletes another folder not opened for over 30 days, with its notes and terms', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await at(0, () => scanWithCache(cache, folderNamed('Garden'), filesOf(GARDEN)));

  await at(30 * DAY_MS + 1, () => scanWithCache(cache, folderNamed('Shed'), filesOf(SHED)));

  const storedJson = JSON.stringify(backend.storedValues());
  expect([(await backend.listFolders()).map((folder) => folder.rootName), storedJson.includes('tomatoes')]).toEqual([['Shed'], false]);
});

test('opening a folder keeps another folder opened exactly 30 days before', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await at(0, () => scanWithCache(cache, folderNamed('Garden'), filesOf(GARDEN)));

  await at(30 * DAY_MS, () => scanWithCache(cache, folderNamed('Shed'), filesOf(SHED)));

  expect(await backend.listFolders()).toHaveLength(2);
});

test('a folder not opened for over 30 days is reused and kept when it is the folder opened', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await at(0, () => scanWithCache(cache, folderNamed('Garden'), filesOf(GARDEN)));

  const scan = await at(90 * DAY_MS, () => scanWithCache(cache, folderNamed('Garden'), filesOf(GARDEN)));

  const [folder] = await backend.listFolders();
  expect([scan.reusedPaths.length, folder?.lastOpenedMs]).toEqual([4, 90 * DAY_MS]);
});

test('a folder that another tab saved after this scan was planned is not deleted', async () => {
  const backend = createMemoryCacheBackend();
  const otherTab = new NoteCache(backend);
  const thisTab = new NoteCache(backend);
  await at(0, () => scanWithCache(otherTab, folderNamed('Garden'), filesOf(GARDEN)));
  const plan = await at(31 * DAY_MS, () => thisTab.planScan(folderNamed('Shed'), filesOf(SHED), SETTINGS_KEY));
  await at(31 * DAY_MS, () => scanWithCache(otherTab, folderNamed('Garden'), filesOf(GARDEN)));

  await thisTab.saveScan(plan.target!, []);

  expect((await backend.listFolders()).map((folder) => folder.rootName).sort()).toEqual(['Garden', 'Shed']);
});

test('a save planned before a clear deletes no folder stored after it', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await at(0, () => scanWithCache(cache, folderNamed('Garden'), filesOf(GARDEN)));
  const plan = await at(31 * DAY_MS, () => cache.planScan(folderNamed('Shed'), filesOf(SHED), SETTINGS_KEY));
  const [garden] = await backend.listFolders();
  await cache.clear();
  // The same entry the plan listed, so only the clear check can keep it.
  await backend.writeFolder({ folder: garden!, notesToPut: [], pathsToDelete: [], expectedWriteCount: 0, expectedVocabularySize: 0, newTerms: [] });

  await cache.saveScan(plan.target!, []);

  expect((await backend.listFolders()).map((folder) => folder.rootName)).toEqual(['Garden']);
});

test('a folder of the same name sharing at least half the cached paths reuses the matching notes', async () => {
  const cache = new NoteCache(createMemoryCacheBackend());
  await scanWithCache(cache, folderNamed('Notes'), filesOf(GARDEN));

  const half = withoutPaths(GARDEN, 'Daily/2026-01-05.md', 'Daily/2026-01-06.md');
  const scan = await scanWithCache(cache, folderNamed('Notes'), filesOf(half));

  expect(scan.reusedPaths.sort()).toEqual(['Projects/Shed.md', 'Welcome.md']);
});

test('a picker folder whose handle differs from the stored one is a new folder, even with the same name and files', async () => {
  const cache = new NoteCache(createMemoryCacheBackend());
  await scanWithCache(cache, folderNamed('Notes', fakeHandle('Notes')), filesOf(GARDEN));

  const scan = await scanWithCache(cache, folderNamed('Notes', fakeHandle('Notes')), filesOf(GARDEN));

  expect(scan.reusedPaths).toEqual([]);
});

test('a picker folder with the same handle reuses its notes', async () => {
  const cache = new NoteCache(createMemoryCacheBackend());
  const handle = fakeHandle('Notes');
  await scanWithCache(cache, folderNamed('Notes', handle), filesOf(GARDEN));

  const scan = await scanWithCache(cache, folderNamed('Notes', handle), filesOf(GARDEN));

  expect(scan.reusedPaths).toHaveLength(4);
});

test('clear deletes every stored value', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await scanWithCache(cache, folderNamed('Garden', fakeHandle('Garden')), filesOf(GARDEN));

  await cache.clear();

  expect(backend.storedValues()).toEqual([]);
});

test('a scan planned before a clear saves nothing after it', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  const plan = await cache.planScan(folderNamed('Garden'), filesOf(GARDEN), SETTINGS_KEY);
  const index = new NoteIndex(plan.vocabulary);
  index.addBatch(await parseBatch(await toBatchFiles(plan.filesToParse), OPTIONS));

  await cache.clear();
  await cache.saveScan(plan.target!, index.notes);

  expect(backend.storedValues()).toEqual([]);
});

test('a save planned before another tab saved the same folder writes nothing, and the next scan reads the right words', async () => {
  const backend = createMemoryCacheBackend();
  const otherTab = new NoteCache(backend);
  const thisTab = new NoteCache(backend);
  await scanWithCache(otherTab, folderNamed('Garden'), filesOf(withoutPaths(GARDEN, 'Projects/Shed.md')));
  const plan = await thisTab.planScan(folderNamed('Garden'), filesOf({ ...GARDEN, 'Projects/Shed.md': 'Paint the fence.' }), SETTINGS_KEY);
  const index = new NoteIndex(plan.vocabulary);
  index.addCachedBatch(plan.reusedNotes);
  index.addBatch(await parseBatch(await toBatchFiles(plan.filesToParse), OPTIONS));
  // The other tab stores different terms under the ids this tab just gave "paint" and "fence".
  await scanWithCache(otherTab, folderNamed('Garden'), filesOf(GARDEN));
  await thisTab.saveScan(plan.target!, index.notes);

  const rescan = await scanWithCache(thisTab, folderNamed('Garden'), filesOf(GARDEN));

  const shed = rescan.index.noteAtPath('Projects/Shed.md')!;
  expect([rescan.parsedPaths, wordsOf(rescan.index, shed)]).toEqual([[], ['a×1', 'build×1', 'for×1', 'shed×1', 'the×1', 'tools×1']]);
});

test('a save planned before another tab stored the folder under other settings, with no new terms, writes nothing', async () => {
  const backend = createMemoryCacheBackend();
  const otherTab = new NoteCache(backend);
  const thisTab = new NoteCache(backend);
  await scanWithCache(thisTab, folderNamed('Garden'), filesOf(GARDEN));
  const plan = await thisTab.planScan(folderNamed('Garden'), filesOf(GARDEN), SETTINGS_KEY);
  const otherKey = parseSettingsKey({ ...OPTIONS, createdDateKey: 'planted' });
  await scanWithCache(otherTab, folderNamed('Garden'), filesOf(GARDEN), otherKey);
  const index = new NoteIndex(plan.vocabulary);
  index.addCachedBatch(plan.reusedNotes);
  await thisTab.saveScan(plan.target!, index.notes);

  const rescan = await scanWithCache(thisTab, folderNamed('Garden'), filesOf(GARDEN));

  expect(rescan.parsedPaths).toHaveLength(4);
});

test('a folder that another tab cleared and stored again is read with its own terms', async () => {
  const backend = createMemoryCacheBackend();
  const otherTab = new NoteCache(backend);
  const thisTab = new NoteCache(backend);
  await scanWithCache(thisTab, folderNamed('Garden'), filesOf(GARDEN));
  await otherTab.clear();
  const shed = { 'Tools.md': 'Hammer and saw.' };
  await scanWithCache(otherTab, folderNamed('Shed'), filesOf(shed));

  const scan = await scanWithCache(thisTab, folderNamed('Shed'), filesOf(shed));

  expect([scan.reusedPaths, wordsOf(scan.index, scan.index.notes[0]!)]).toEqual([['Tools.md'], ['and×1', 'hammer×1', 'saw×1']]);
});

test("a folder's vocabulary holds only its own notes' terms, not another folder's", async () => {
  const backend = createMemoryCacheBackend();
  await scanWithCache(new NoteCache(backend), folderNamed('Garden'), filesOf(GARDEN));
  await scanWithCache(new NoteCache(backend), folderNamed('Shed'), filesOf({ 'Tools.md': 'Hammer and saw.' }));

  const plan = await new NoteCache(backend).planScan(folderNamed('Shed'), filesOf({ 'Tools.md': 'Hammer and saw.' }), SETTINGS_KEY);

  expect(plan.vocabulary.termsFrom(0)).toEqual(['and', 'hammer', 'saw']);
});

/** The stored terms and each stored note's term id and count pairs, in the order they are stored. */
function storedTermOrder(backend: ReturnType<typeof createMemoryCacheBackend>): unknown[] {
  return backend.storedValues().flatMap((value) => {
    if (Array.isArray(value)) {
      return [value];
    }
    const { terms } = value as { terms?: unknown };
    return terms instanceof Uint32Array ? [[...terms]] : [];
  });
}

test('the stored vocabulary and term ids are the same whatever order the words are in, so they keep no prose', async () => {
  const storedOrders = await Promise.all(
    ['Seeds came before the rain.', 'rain the before came Seeds.'].map(async (text) => {
      const backend = createMemoryCacheBackend();
      await scanWithCache(new NoteCache(backend), folderNamed('Garden'), filesOf({ 'Soil.md': 'Water the soil.', 'Seeds.md': text }));
      return storedTermOrder(backend);
    }),
  );

  expect(storedOrders[1]).toEqual(storedOrders[0]);
});

/** One word per note, listed out of code-unit order so a rebuilt vocabulary's order shows. */
const BEDS: FolderTree = {
  'Beans.md': 'beans',
  'Peas.md': 'peas',
  'Leeks.md': 'leeks',
  'Kale.md': 'kale',
};

async function storedTerms(backend: CacheBackend): Promise<string[]> {
  const [folder] = await backend.listFolders();
  return (await backend.readFolder(folder!.identity)).terms;
}

test('a save that leaves over a quarter of the stored terms unused keeps only the used ones, in code-unit order', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await scanWithCache(cache, folderNamed('Beds'), filesOf(BEDS));

  await scanWithCache(cache, folderNamed('Beds'), filesOf(withoutPaths(BEDS, 'Beans.md', 'Peas.md')));

  expect(await storedTerms(backend)).toEqual(['kale', 'leeks']);
});

test('a save that leaves exactly a quarter of the stored terms unused keeps the stored vocabulary', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await scanWithCache(cache, folderNamed('Beds'), filesOf(BEDS));

  await scanWithCache(cache, folderNamed('Beds'), filesOf(withoutPaths(BEDS, 'Beans.md')));

  expect(await storedTerms(backend)).toEqual(['beans', 'peas', 'leeks', 'kale']);
});

test('an edit that drops words counts them as unused, and the rebuild drops them', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await scanWithCache(cache, folderNamed('Beds'), filesOf(BEDS));

  await scanWithCache(cache, folderNamed('Beds'), filesOf({ ...BEDS, 'Beans.md': 'kale', 'Peas.md': 'leeks' }));

  expect(await storedTerms(backend)).toEqual(['kale', 'leeks']);
});

test('terms a save adds do not count toward the quarter, so half the stored terms unused rebuilds', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await scanWithCache(cache, folderNamed('Beds'), filesOf(BEDS));

  const replanted = { ...withoutPaths(BEDS, 'Beans.md', 'Peas.md'), 'Rows.md': 'chard onion garlic spinach' };
  await scanWithCache(cache, folderNamed('Beds'), filesOf(replanted));

  expect(await storedTerms(backend)).toEqual(['chard', 'garlic', 'kale', 'leeks', 'onion', 'spinach']);
});

test('a save over 30 days after the last rebuild drops even one unused term', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await at(0, () => scanWithCache(cache, folderNamed('Beds'), filesOf(BEDS)));

  await at(30 * DAY_MS + 1, () => scanWithCache(cache, folderNamed('Beds'), filesOf(withoutPaths(BEDS, 'Beans.md'))));

  expect(await storedTerms(backend)).toEqual(['kale', 'leeks', 'peas']);
});

test('a save exactly 30 days after the folder was first stored keeps a quarter of its terms unused', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await at(0, () => scanWithCache(cache, folderNamed('Beds'), filesOf(BEDS)));

  await at(30 * DAY_MS, () => scanWithCache(cache, folderNamed('Beds'), filesOf(withoutPaths(BEDS, 'Beans.md'))));

  expect(await storedTerms(backend)).toEqual(['beans', 'peas', 'leeks', 'kale']);
});

test('a rebuild restarts the 30 days, so a term unused a day later stays', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  const fiveBeds = { ...BEDS, 'Chard.md': 'chard' };
  await at(0, () => scanWithCache(cache, folderNamed('Beds'), filesOf(fiveBeds)));
  await at(31 * DAY_MS, () => scanWithCache(cache, folderNamed('Beds'), filesOf(withoutPaths(fiveBeds, 'Beans.md'))));

  await at(32 * DAY_MS, () => scanWithCache(cache, folderNamed('Beds'), filesOf(withoutPaths(fiveBeds, 'Beans.md', 'Peas.md'))));

  expect(await storedTerms(backend)).toEqual(['chard', 'kale', 'leeks', 'peas']);
});

test('a rebuild that another tab got to first leaves the unused term for the next save over 30 days, which drops it', async () => {
  const backend = createMemoryCacheBackend();
  const otherTab = new NoteCache(backend);
  const thisTab = new NoteCache(backend);
  await at(0, () => scanWithCache(thisTab, folderNamed('Beds'), filesOf(BEDS)));
  const remaining = withoutPaths(BEDS, 'Beans.md');
  const plan = await at(31 * DAY_MS, () => thisTab.planScan(folderNamed('Beds'), filesOf(remaining), SETTINGS_KEY));
  await at(31 * DAY_MS, () => scanWithCache(otherTab, folderNamed('Beds'), filesOf(BEDS)));
  const index = new NoteIndex(plan.vocabulary);
  index.addCachedBatch(plan.reusedNotes);
  await thisTab.saveScan(plan.target!, index.notes);
  const termsAfterSkippedSave = await storedTerms(backend);

  await at(32 * DAY_MS, () => scanWithCache(thisTab, folderNamed('Beds'), filesOf(remaining)));

  expect([termsAfterSkippedSave, await storedTerms(backend)]).toEqual([
    ['beans', 'peas', 'leeks', 'kale'],
    ['kale', 'leeks', 'peas'],
  ]);
});

test('after a rebuild, the next visit reuses every note and reads the same words as before', async () => {
  const backend = createMemoryCacheBackend();
  const remaining = withoutPaths(GARDEN, 'Projects/Shed.md', 'Daily/2026-01-05.md');
  const beforeRebuild = await scanWithCache(new NoteCache(backend), folderNamed('Garden'), filesOf(GARDEN));
  await scanWithCache(new NoteCache(backend), folderNamed('Garden'), filesOf(remaining));
  const storedCount = (await storedTerms(backend)).length;

  const afterRebuild = await scanWithCache(new NoteCache(backend), folderNamed('Garden'), filesOf(remaining));

  const wordsBefore = Object.keys(remaining).map((path) => wordsOf(beforeRebuild.index, beforeRebuild.index.noteAtPath(path)!));
  const wordsAfter = Object.keys(remaining).map((path) => wordsOf(afterRebuild.index, afterRebuild.index.noteAtPath(path)!));
  expect([storedCount < beforeRebuild.index.vocabularySize, afterRebuild.parsedPaths, wordsAfter]).toEqual([true, [], wordsBefore]);
});

test("after a rebuild, every stored note's term ids are in the vocabulary and in ascending order", async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  await scanWithCache(cache, folderNamed('Garden'), filesOf(GARDEN));

  await scanWithCache(cache, folderNamed('Garden'), filesOf(withoutPaths(GARDEN, 'Projects/Shed.md', 'Daily/2026-01-05.md')));

  const [folder] = await backend.listFolders();
  const { notes, terms } = await backend.readFolder(folder!.identity);
  const termIdLists = notes.map((note) => [...note.terms].filter((_value, position) => position % 2 === 0));
  const isValidAndAscending = (termIds: number[]) =>
    termIds.every((termId, index) => termId < terms.length && (index === 0 || termId > (termIds[index - 1] as number)));
  expect([termIdLists.length, termIdLists.every(isValidAndAscending)]).toEqual([2, true]);
});

test('a rebuild planned before another tab saved the same folder writes nothing, and the next scan reads the right words', async () => {
  const backend = createMemoryCacheBackend();
  const otherTab = new NoteCache(backend);
  const thisTab = new NoteCache(backend);
  await scanWithCache(thisTab, folderNamed('Beds'), filesOf(BEDS));
  const plan = await thisTab.planScan(folderNamed('Beds'), filesOf(withoutPaths(BEDS, 'Beans.md', 'Peas.md')), SETTINGS_KEY);
  const index = new NoteIndex(plan.vocabulary);
  index.addCachedBatch(plan.reusedNotes);
  await scanWithCache(otherTab, folderNamed('Beds'), filesOf({ ...BEDS, 'Chard.md': 'chard' }));
  await thisTab.saveScan(plan.target!, index.notes);

  const rescan = await scanWithCache(thisTab, folderNamed('Beds'), filesOf(BEDS));

  const words = Object.keys(BEDS).map((path) => wordsOf(rescan.index, rescan.index.noteAtPath(path)!));
  expect([rescan.parsedPaths, words]).toEqual([[], [['beans×1'], ['peas×1'], ['leeks×1'], ['kale×1']]]);
});

test('a backend that fails gives a plan that parses every file and saves nothing', async () => {
  const failing = new Proxy({} as CacheBackend, { get: () => () => Promise.reject(new Error('blocked')) });
  const cache = new NoteCache(failing);

  const plan = await cache.planScan(folderNamed('Garden'), filesOf(GARDEN), SETTINGS_KEY);

  expect([plan.filesToParse.length, plan.target]).toEqual([4, null]);
});

test('a backend that never answers gives, after the time limit, a plan that parses every file, and later calls still run', async () => {
  const silent = new Proxy({} as CacheBackend, { get: () => () => new Promise(() => {}) });
  const cache = new NoteCache(silent, 20);

  const plan = await cache.planScan(folderNamed('Garden'), filesOf(GARDEN), SETTINGS_KEY);
  const lastFolder = await cache.lastPickerFolder();

  expect([plan.filesToParse.length, plan.target, lastFolder]).toEqual([4, null, null]);
});

test('clear rejects when the backend never answers, and the next plan still runs', async () => {
  const silent = new Proxy({} as CacheBackend, { get: () => () => new Promise(() => {}) });
  const cache = new NoteCache(silent, 20);

  await expect(cache.clear()).rejects.toThrow('did not answer in time');
  const plan = await cache.planScan(folderNamed('Garden'), filesOf(GARDEN), SETTINGS_KEY);

  expect(plan.filesToParse).toHaveLength(4);
});

test('lastPickerFolder returns the picker folder opened most recently, and null when none was', async () => {
  const backend = createMemoryCacheBackend();
  const cache = new NoteCache(backend);
  const emptyAnswer = await cache.lastPickerFolder();
  await scanWithCache(cache, folderNamed('Old', fakeHandle('Old')), filesOf(GARDEN));
  await new Promise((resolve) => setTimeout(resolve, 2));
  await scanWithCache(cache, folderNamed('New', fakeHandle('New')), filesOf(GARDEN));
  await scanWithCache(cache, folderNamed('Dropped'), filesOf(GARDEN));

  expect([emptyAnswer, (await cache.lastPickerFolder())?.rootName]).toEqual([null, 'New']);
});

test('lastPickerFolder returns null when the latest picker folder was not opened for over 30 days', async () => {
  const cache = new NoteCache(createMemoryCacheBackend());
  await at(0, () => scanWithCache(cache, folderNamed('Garden', fakeHandle('Garden')), filesOf(GARDEN)));

  const lastFolder = await at(30 * DAY_MS + 1, () => cache.lastPickerFolder());

  expect(lastFolder).toBeNull();
});
