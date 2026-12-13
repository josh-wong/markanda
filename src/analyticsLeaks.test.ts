import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { isAllowedEvent, type AnalyticsEvent } from './analytics';
import { createIdleScan, useAppStore } from './appStore';
import { addFolder, addFrontmatterValue, addTag, withDateRange, withWordRange } from './filtering/filterEdits';
import { EMPTY_FILTER } from './filtering/filterState';
import { asDroppedEntry, asFolderInputFiles, asPickerHandle, type FolderTree } from './ingestion/fakeFolders';
import { createDroppedFolderSource } from './ingestion/droppedFolderSource';
import { createFolderInputSource } from './ingestion/folderInputSource';
import { createPickerSource } from './ingestion/pickerSource';
import { DEFAULT_SCAN_SETTINGS } from './ingestion/scanSettings';
import { createInProcessBatchParser } from './parsing/workerPool';
import { TAB_NAMES } from './tabs';

// Drives the store through every action that reports an event, on a folder whose every
// name and word holds a marker, and checks no event carries one (see fixtures/README.md).

const trackedEvents = vi.hoisted((): AnalyticsEvent[] => []);

vi.mock('./analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./analytics')>()),
  track: (event: AnalyticsEvent) => trackedEvents.push(event),
}));

const FIXTURE_NAME = 'analytics-markers';
const NOTE_DERIVED_TEXT = new RegExp(`zqmark|${FIXTURE_NAME}`, 'i');

function readFixtureTree(): FolderTree {
  const fixtureDir = path.join(import.meta.dirname, '..', 'fixtures', FIXTURE_NAME);
  const tree: FolderTree = {};
  for (const entry of readdirSync(fixtureDir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const filePath = path.join(entry.parentPath, entry.name);
      tree[path.relative(fixtureDir, filePath).split(path.sep).join('/')] = readFileSync(filePath, 'utf8');
    }
  }
  return tree;
}

const tree = readFixtureTree();

const SOURCES = {
  picker: () => createPickerSource(asPickerHandle(FIXTURE_NAME, tree)),
  input: () => createFolderInputSource(asFolderInputFiles(FIXTURE_NAME, tree)),
  dropped: () => createDroppedFolderSource(asDroppedEntry(FIXTURE_NAME, tree)),
};

beforeEach(() => {
  trackedEvents.length = 0;
  // The theme switch writes to the page root, which Node does not have.
  vi.stubGlobal('document', { documentElement: { dataset: {} } });
  useAppStore.setState({
    activeTab: 'Overview',
    scanSettings: DEFAULT_SCAN_SETTINGS,
    openedFolder: null,
    filter: EMPTY_FILTER,
    scan: createIdleScan(),
    createBatchParser: createInProcessBatchParser,
  });
});

async function openAndScan(source: ReturnType<(typeof SOURCES)['picker']>): Promise<void> {
  await useAppStore.getState().openSource(source);
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));
}

function useEveryTrackedAction(): void {
  const store = useAppStore.getState();
  for (const tabName of [...TAB_NAMES].reverse()) store.selectTab(tabName);
  const filters = [
    (filter = useAppStore.getState().filter) => addFolder(filter, 'zqmarkfolder'),
    (filter = useAppStore.getState().filter) => addTag(filter, 'zqmarktag', 'all'),
    (filter = useAppStore.getState().filter) => addFrontmatterValue(filter, 'zqmarkkey', 'zqmarkvalue'),
    (filter = useAppStore.getState().filter) => withDateRange(filter, 'created', '2026-01-01', '2026-12-31'),
    (filter = useAppStore.getState().filter) => withWordRange(filter, '1', '500'),
    (filter = useAppStore.getState().filter) => ({ ...filter, text: 'zqmarksearch' }),
  ];
  for (const nextFilter of filters) store.setFilter(nextFilter(), 'bar');
  store.setFilter(addTag(useAppStore.getState().filter, 'zqmarkinline', 'all'), 'chart');
  store.setThemePreference('dark');
}

describe.each(Object.keys(SOURCES) as (keyof typeof SOURCES)[])('opening the marker folder through the %s', (sourceKind) => {
  test('every event holds only fixed labels and nothing from the notes', async () => {
    await openAndScan(SOURCES[sourceKind]());
    useEveryTrackedAction();

    expect(new Set(trackedEvents.map((event) => event.name))).toEqual(
      new Set(['folder_opened', 'tab_viewed', 'filter_added', 'feature_used']),
    );
    for (const event of trackedEvents) {
      expect(isAllowedEvent(event), JSON.stringify(event)).toBe(true);
      expect(JSON.stringify(event)).not.toMatch(NOTE_DERIVED_TEXT);
    }
  });
});

test('a folder open reports the method, buckets and dialect', async () => {
  await openAndScan(SOURCES.dropped());

  expect(trackedEvents).toEqual([{ name: 'folder_opened', method: 'drop', notes: '<100', scan: '<2s', dialect: 'plain' }]);
});

test('every tab change reports the tab, and selecting the open tab reports nothing', () => {
  useAppStore.getState().selectTab('Overview');
  useAppStore.getState().selectTab('Frontmatter');

  expect(trackedEvents).toEqual([{ name: 'tab_viewed', tab: 'frontmatter' }]);
});

test('a scan that fails reports scan_failed', async () => {
  useAppStore.setState({
    createBatchParser: () => {
      throw new Error('workers are blocked');
    },
  });

  await useAppStore.getState().openSource(SOURCES.picker());
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('failed'));

  expect(trackedEvents).toEqual([{ name: 'problem_seen', problem: 'scan_failed' }]);
});

test('a scan with notes it could not read reports unsupported_file once, after the folder open', async () => {
  useAppStore.setState({
    createBatchParser: () => ({ parse: () => Promise.reject(new Error('worker crashed')), terminate: () => {} }),
  });

  await openAndScan(SOURCES.picker());

  expect(trackedEvents.map((event) => event.name)).toEqual(['folder_opened', 'problem_seen']);
  expect(trackedEvents[1]).toEqual({ name: 'problem_seen', problem: 'unsupported_file' });
});

test('a scan settings change rescans the open folder and reports neither the open nor its unsupported files again', async () => {
  useAppStore.setState({
    createBatchParser: () => ({ parse: () => Promise.reject(new Error('worker crashed')), terminate: () => {} }),
  });
  await openAndScan(SOURCES.picker());
  trackedEvents.length = 0;

  await useAppStore.getState().updateScanSettings({ ...DEFAULT_SCAN_SETTINGS, createdDateKey: 'date' });
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));

  expect(trackedEvents).toEqual([]);
});

test('a folder whose scan a settings change aborts is still reported once', async () => {
  // Holds every batch of the first scan until the abort terminates its parsers.
  useAppStore.setState({
    createBatchParser: () => {
      let rejectBatch = () => {};
      return {
        parse: () => new Promise((_, reject) => (rejectBatch = () => reject(new Error('terminated')))),
        terminate: () => rejectBatch(),
      };
    },
  });
  await useAppStore.getState().openSource(SOURCES.picker());
  useAppStore.setState({ createBatchParser: createInProcessBatchParser });

  await useAppStore.getState().updateScanSettings({ ...DEFAULT_SCAN_SETTINGS, createdDateKey: 'date' });
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));

  expect(trackedEvents.map((event) => event.name)).toEqual(['folder_opened']);
});
