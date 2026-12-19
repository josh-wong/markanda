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
import type { FileSource } from './ingestion/fileSource';
import { createInProcessBatchParser, type BatchParser } from './parsing/workerPool';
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
  store.setIncludeFileDates(true);
  store.saveCurrentView('zqmarkview');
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

test('saving a view reports save_view and carries no view name', async () => {
  await openAndScan(SOURCES.picker());
  trackedEvents.length = 0;
  useAppStore.getState().setFilter(addTag(EMPTY_FILTER, 'zqmarktag', 'all'), 'bar');
  trackedEvents.length = 0;

  useAppStore.getState().saveCurrentView('zqmarkview');

  expect(trackedEvents).toEqual([{ name: 'feature_used', feature: 'save_view' }]);
});

test.each(['export_csv', 'export_json'] as const)('the %s event is a fixed label that analytics allows', (feature) => {
  const event: AnalyticsEvent = { name: 'feature_used', feature };

  expect(isAllowedEvent(event)).toBe(true);
  expect(JSON.stringify(event)).not.toMatch(NOTE_DERIVED_TEXT);
});

test('refusing to save a view reports no save_view event', async () => {
  await openAndScan(SOURCES.picker());
  trackedEvents.length = 0;

  useAppStore.getState().saveCurrentView('zqmarkview');

  expect(trackedEvents).toEqual([]);
});

test('every tab change reports the tab, and selecting the open tab reports nothing', () => {
  useAppStore.getState().selectTab('Overview');
  useAppStore.getState().selectTab('Frontmatter');

  expect(trackedEvents).toEqual([{ name: 'tab_viewed', tab: 'frontmatter' }]);
});

test('turning file dates on reports file_dates, and turning them off reports nothing', () => {
  useAppStore.getState().setIncludeFileDates(true);
  useAppStore.getState().setIncludeFileDates(false);

  expect(trackedEvents).toEqual([{ name: 'feature_used', feature: 'file_dates' }]);
  expect(useAppStore.getState().filter.includeFileDates).toBe(false);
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

/** A promise that stays pending until `open` is called. */
function createGate(): { gate: Promise<void>; open: () => void } {
  let open = () => {};
  const gate = new Promise<void>((resolve) => (open = resolve));
  return { gate, open };
}

/** Parses in process, but holds every batch until `gate` resolves. */
function createGatedBatchParser(gate: Promise<void>): () => BatchParser {
  return () => {
    const parser = createInProcessBatchParser();
    return {
      parse: async (files, options) => {
        await gate;
        return parser.parse(files, options);
      },
      terminate: () => parser.terminate(),
    };
  };
}

function withProbe(source: FileSource, probe: () => Promise<string[]>): FileSource {
  return { rootName: source.rootName, kind: source.kind, list: (options) => source.list(options), probe };
}

test('an older folder whose scan finishes while a newer one is listed leaves the newer open to its own scan', async () => {
  const { gate: firstScanGate, open: releaseFirstScan } = createGate();
  const { gate: secondListingGate, open: releaseSecondListing } = createGate();
  const secondSource = SOURCES.dropped();
  useAppStore.setState({ createBatchParser: createGatedBatchParser(firstScanGate) });
  await useAppStore.getState().openSource(SOURCES.picker());
  useAppStore.setState({ createBatchParser: createInProcessBatchParser });

  const secondOpen = useAppStore
    .getState()
    .openSource(withProbe(secondSource, () => secondListingGate.then(() => secondSource.probe())));
  releaseFirstScan();
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));
  releaseSecondListing();
  await secondOpen;
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));

  expect(trackedEvents.map((event) => event.name === 'folder_opened' && event.method)).toEqual(['picker', 'drop']);
});

test('a settings change that cannot re-list a folder still being scanned leaves that scan to report the open', async () => {
  const { gate: firstScanGate, open: releaseFirstScan } = createGate();
  const pickerSource = SOURCES.picker();
  let probeCount = 0;
  const revokedAfterFirstProbe = withProbe(pickerSource, () =>
    ++probeCount === 1 ? pickerSource.probe() : Promise.reject(new Error('handle revoked')),
  );
  useAppStore.setState({ createBatchParser: createGatedBatchParser(firstScanGate) });
  await useAppStore.getState().openSource(revokedAfterFirstProbe);

  await useAppStore.getState().updateScanSettings({ ...DEFAULT_SCAN_SETTINGS, createdDateKey: 'date' });
  releaseFirstScan();
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));

  expect(trackedEvents.map((event) => event.name)).toEqual(['problem_seen', 'folder_opened']);
});

test.each(Object.keys(SOURCES) as (keyof typeof SOURCES)[])(
  'choosing the open folder again through the %s rescans it and reports no new open',
  async (sourceKind) => {
    await openAndScan(SOURCES[sourceKind]());
    trackedEvents.length = 0;

    await openAndScan(SOURCES[sourceKind]());

    expect(trackedEvents).toEqual([]);
  },
);

test('choosing a folder with another name reports a new open', async () => {
  await openAndScan(SOURCES.picker());
  trackedEvents.length = 0;

  await openAndScan(createPickerSource(asPickerHandle('another-folder', tree)));

  expect(trackedEvents.map((event) => event.name)).toEqual(['folder_opened']);
});

test('a rescan that aborts the first scan of a folder reports that open once', async () => {
  const { gate: firstScanGate } = createGate();
  const pickerSource = SOURCES.picker();
  useAppStore.setState({ createBatchParser: createGatedBatchParser(firstScanGate) });
  await useAppStore.getState().openSource(pickerSource);
  useAppStore.setState({ createBatchParser: createInProcessBatchParser });

  await openAndScan(pickerSource);

  expect(trackedEvents.map((event) => event.name)).toEqual(['folder_opened']);
});

test('a rescan that cannot list a folder still being scanned leaves that scan to report the open', async () => {
  const { gate: firstScanGate, open: releaseFirstScan } = createGate();
  const pickerSource = SOURCES.picker();
  let probeCount = 0;
  const revokedAfterFirstProbe = withProbe(pickerSource, () =>
    ++probeCount === 1 ? pickerSource.probe() : Promise.reject(new Error('handle revoked')),
  );
  useAppStore.setState({ createBatchParser: createGatedBatchParser(firstScanGate) });
  await useAppStore.getState().openSource(revokedAfterFirstProbe);

  await useAppStore.getState().openSource(revokedAfterFirstProbe);
  releaseFirstScan();
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));

  expect(trackedEvents.map((event) => event.name)).toEqual(['problem_seen', 'folder_opened']);
});

test('a rescan through a drop that cannot list a folder still being scanned leaves that scan to report the open', async () => {
  const { gate: firstScanGate, open: releaseFirstScan } = createGate();
  useAppStore.setState({ createBatchParser: createGatedBatchParser(firstScanGate) });
  await useAppStore.getState().openSource(SOURCES.dropped());
  useAppStore.setState({ createBatchParser: createInProcessBatchParser });

  await useAppStore.getState().openSource(withProbe(SOURCES.dropped(), () => Promise.reject(new Error('folder moved'))));
  releaseFirstScan();
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));

  expect(trackedEvents.map((event) => event.name)).toEqual(['problem_seen', 'folder_opened']);
});

test('a rescan that another folder overtakes while it is listed leaves the first scan to report the open', async () => {
  const { gate: firstScanGate, open: releaseFirstScan } = createGate();
  const { gate: rescanListingGate, open: releaseRescanListing } = createGate();
  const { gate: otherListingGate, open: releaseOtherListing } = createGate();
  const rescanSource = SOURCES.dropped();
  const otherSource = createPickerSource(asPickerHandle('another-folder', tree));
  useAppStore.setState({ createBatchParser: createGatedBatchParser(firstScanGate) });
  await useAppStore.getState().openSource(SOURCES.dropped());
  useAppStore.setState({ createBatchParser: createInProcessBatchParser });

  const rescan = useAppStore
    .getState()
    .openSource(withProbe(rescanSource, () => rescanListingGate.then(() => rescanSource.probe())));
  const otherOpen = useAppStore
    .getState()
    .openSource(withProbe(otherSource, () => otherListingGate.then(() => otherSource.probe())));
  releaseFirstScan();
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));
  releaseRescanListing();
  releaseOtherListing();
  await Promise.all([rescan, otherOpen]);
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));

  expect(trackedEvents.map((event) => event.name === 'folder_opened' && event.method)).toEqual(['drop', 'picker']);
});

test('a settings change while a chosen folder is first listed still reports that open once', async () => {
  const { gate: listingGate, open: releaseListing } = createGate();
  const pickerSource = SOURCES.picker();
  const firstOpen = useAppStore
    .getState()
    .openSource(withProbe(pickerSource, () => listingGate.then(() => pickerSource.probe())));

  const settingsChange = useAppStore.getState().updateScanSettings({ ...DEFAULT_SCAN_SETTINGS, createdDateKey: 'date' });
  releaseListing();
  await Promise.all([firstOpen, settingsChange]);
  await vi.waitFor(() => expect(useAppStore.getState().scan.status).toBe('done'));

  expect(trackedEvents.map((event) => event.name)).toEqual(['folder_opened']);
});
