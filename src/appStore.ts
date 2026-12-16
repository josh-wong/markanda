import { create } from 'zustand';
import { noteCountBucket, scanTimeBucket, track, type EventLabel } from './analytics';
import type { FileSource, FileSourceKind, SourceFile } from './ingestion/fileSource';
import { listUnignoredFiles } from './ingestion/ignoreRules';
import { browserLocalStorage } from './ingestion/browserStorage';
import {
  loadScanSettings,
  saveScanSettings,
  type ScanSettings,
} from './ingestion/scanSettings';
import { filterAddedEvents, type FilterSource } from './filtering/filterAddedEvents';
import { createFilterEngine, type FilterEngine } from './filtering/filterEngine';
import { EMPTY_FILTER, type FilterState } from './filtering/filterState';
import { NoteIndex } from './indexing/noteIndex';
import { Vocabulary } from './indexing/vocabulary';
import { detectDialect, type Dialect } from './parsing/dialect';
import { DEFAULT_TAG_KEYS } from './parsing/tags';
import {
  chooseWorkerCount,
  createBrowserBatchParser,
  parseFiles,
  type BatchParser,
} from './parsing/workerPool';
import type { TabName } from './tabs';
import { applyThemePreference, loadThemePreference, saveThemePreference, type ThemePreference } from './theme';

export interface OpenedFolder {
  source: FileSource;
  files: SourceFile[];
  dialect: Dialect;
}

export interface ScanState {
  status: 'idle' | 'scanning' | 'done' | 'failed';
  filesTotal: number;
  filesParsed: number;
  /**
   * Grows batch by batch while the scan runs, so views can render partial data. Its ids
   * follow path order once the scan is done. Views read it only through `filterEngine`.
   */
  noteIndex: NoteIndex;
  filterEngine: FilterEngine;
  /**
   * `noteIndex.generation` when this state was published. The index and engine change in
   * place, so a view keys its memos on this as well as on `filterEngine`: the engine alone
   * misses a new batch, and the generation alone collides across scans, which each count from 0.
   */
  indexGeneration: number;
  /** Notes that came back as error records instead of parsed content. */
  unreadableCount: number;
  /** Notes over the size limit, which are listed by name and size but never read. */
  oversizedCount: number;
  error: string | null;
}

// Term ids stay valid across scans, so every scan in a session interns into one vocabulary.
const sessionVocabulary = new Vocabulary();

/** A scan state with a new, empty index. */
export function createIdleScan(): ScanState {
  const noteIndex = new NoteIndex(sessionVocabulary);
  return {
    status: 'idle',
    filesTotal: 0,
    filesParsed: 0,
    noteIndex,
    filterEngine: createFilterEngine(noteIndex),
    indexGeneration: noteIndex.generation,
    unreadableCount: 0,
    oversizedCount: 0,
    error: null,
  };
}

interface AppState {
  activeTab: TabName;
  selectTab: (tab: TabName) => void;
  /**
   * The note whose detail drawer is open, by path: ids change on every rescan, paths do not.
   * It can name a note a rescan removed, in which case the drawer shows nothing.
   */
  openNotePath: string | null;
  setOpenNotePath: (path: string | null) => void;
  /** The one global filter every view reads. */
  filter: FilterState;
  /** Reports any filter the change adds as coming from `source`. */
  setFilter: (filter: FilterState, source: FilterSource) => void;
  /** The file-dates toggle (F9): when on, file dates stand in for missing created dates in the Time view and the date filter. */
  setIncludeFileDates: (includeFileDates: boolean) => void;
  /** The Words view's stopword toggle. Kept here, not in the view, so it survives a switch to another tab. */
  hideStopwords: boolean;
  setHideStopwords: (hideStopwords: boolean) => void;
  themePreference: ThemePreference;
  setThemePreference: (preference: ThemePreference) => void;
  scanSettings: ScanSettings;
  /** Saves the settings and, if a folder is open, lists it again under the new rules. */
  updateScanSettings: (settings: ScanSettings) => Promise<void>;
  openedFolder: OpenedFolder | null;
  /** True while the newest request is still listing, so the screen can say something is happening. */
  isOpeningFolder: boolean;
  openFolderError: string | null;
  /**
   * True once a request to list a folder failed while an earlier folder was open: the file
   * count on screen then belongs to the earlier listing. Cleared by the next listing that works.
   */
  isOpenedFolderStale: boolean;
  dismissOpenFolderError: () => void;
  scan: ScanState;
  /** Swapped in by tests, which have no module workers. */
  createBatchParser: () => BatchParser;
  /** Listing and scanning the folder on screen again, by kind and name, reports no new folder open. */
  openSource: (source: FileSource) => Promise<void>;
  reportOpenFolderError: (message: string) => void;
}

// A new scan, or a new folder, abandons the scan still running.
let runningScan: AbortController | null = null;

// Listing a large folder can outlast a newer request, so only the latest one may publish.
let latestOpenRequestId = 0;
// The source still being listed, so a settings change re-lists what the user last asked for.
let sourceBeingListed: FileSource | null = null;

// A rescan or a settings change can abort a folder's first scan, so a folder is reported by the
// first scan of it that finishes, not only by the scan that put it on screen. An entry is added only
// when a scan starts, and keyed by source, so a listing that fails or goes stale cannot take over an
// open, and an older folder's scan cannot report or clear a newer one.
const unreportedSources = new WeakSet<FileSource>();

/**
 * A folder input or a drop builds a new source object on every choice, so this compares what
 * names the folder. Two folders of the same kind and name count as one.
 */
function isSameFolder(previousSource: FileSource | undefined, source: FileSource): boolean {
  return previousSource?.kind === source.kind && previousSource.rootName === source.rootName;
}

export const useAppStore = create<AppState>((set, get) => ({
  activeTab: 'Overview',
  selectTab: (tab) => {
    if (tab !== get().activeTab) {
      track({ name: 'tab_viewed', tab: tab.toLowerCase() as Lowercase<TabName> });
    }
    set({ activeTab: tab });
  },
  openNotePath: null,
  setOpenNotePath: (path) => set({ openNotePath: path }),
  filter: EMPTY_FILTER,
  setFilter: (filter, source) => {
    filterAddedEvents(get().filter, filter, source).forEach(track);
    set({ filter });
  },
  setIncludeFileDates: (includeFileDates) => {
    // Turning it off is a return to the default, not a use of the feature.
    if (includeFileDates) {
      track({ name: 'feature_used', feature: 'file_dates' });
    }
    set({ filter: { ...get().filter, includeFileDates } });
  },
  hideStopwords: true,
  setHideStopwords: (hideStopwords) => set({ hideStopwords }),
  themePreference: loadThemePreference(browserLocalStorage()),
  setThemePreference: (preference) => {
    saveThemePreference(browserLocalStorage(), preference);
    track({ name: 'feature_used', feature: 'theme' });
    set({ themePreference: preference });
    applyThemePreference(preference);
  },

  scanSettings: loadScanSettings(browserLocalStorage()),
  updateScanSettings: async (settings) => {
    saveScanSettings(browserLocalStorage(), settings);
    set({ scanSettings: settings });
    const { openedFolder, openSource } = get();
    const sourceToList = sourceBeingListed ?? openedFolder?.source;
    if (sourceToList) {
      await openSource(sourceToList);
    }
  },

  openedFolder: null,
  isOpeningFolder: false,
  openFolderError: null,
  isOpenedFolderStale: false,
  dismissOpenFolderError: () => set({ openFolderError: null }),
  scan: createIdleScan(),
  createBatchParser: createBrowserBatchParser,
  openSource: async (source) => {
    const openRequestId = ++latestOpenRequestId;
    sourceBeingListed = source;
    set({ openFolderError: null, isOpeningFolder: true });
    try {
      // Dialect detection reads the top-level names before the ignore rules drop any of them.
      const [files, topLevelNames] = await Promise.all([
        listUnignoredFiles(source, get().scanSettings),
        source.probe(),
      ]);
      if (openRequestId === latestOpenRequestId) {
        const openedFolder = { source, files, dialect: detectDialect(topLevelNames) };
        const sourceOnScreen = get().openedFolder?.source;
        const isRescan = sourceOnScreen !== undefined && isSameFolder(sourceOnScreen, source);
        // A rescan reports no open of its own, but its scan aborts the one running on screen, so it
        // takes over an open that scan has not reported yet.
        const isOpenUnreported = isRescan ? unreportedSources.delete(sourceOnScreen) : true;
        if (isOpenUnreported) {
          unreportedSources.add(source);
        }
        // A filter names folders, tags and keys of one folder, so another folder starts unfiltered.
        set({ openedFolder, isOpenedFolderStale: false, ...(isRescan ? {} : { filter: EMPTY_FILTER, openNotePath: null }) });
        void scanFolder(openedFolder);
      }
    } catch (error) {
      if (openRequestId !== latestOpenRequestId) {
        return;
      }
      track({ name: 'problem_seen', problem: 'scan_failed' });
      const reason = error instanceof Error ? error.message : 'Unknown error';
      set({ openFolderError: `Could not read that folder: ${reason}`, isOpenedFolderStale: get().openedFolder !== null });
    } finally {
      if (openRequestId === latestOpenRequestId) {
        sourceBeingListed = null;
        set({ isOpeningFolder: false });
      }
    }
  },
  reportOpenFolderError: (message) => set({ openFolderError: message }),
}));

const SOURCE_KIND_LABELS: Record<FileSourceKind, EventLabel<'folder_opened', 'method'>> = {
  picker: 'picker',
  input: 'input',
  dropped: 'drop',
};

const DIALECT_LABELS: Record<Dialect, EventLabel<'folder_opened', 'dialect'>> = {
  obsidian: 'obsidian',
  logseq: 'logseq',
  'site-generator': 'site_generator',
  plain: 'plain',
};

/** Parses every listed file and publishes each batch as it arrives. Never rejects: a failure lands in `scan.error`. */
async function scanFolder({ source, files, dialect }: OpenedFolder): Promise<void> {
  const startedAtMs = performance.now();
  runningScan?.abort();
  const thisScan = new AbortController();
  runningScan = thisScan;
  const { scanSettings, createBatchParser } = useAppStore.getState();
  const emptyScan = createIdleScan();
  const { noteIndex } = emptyScan;
  useAppStore.setState({ scan: { ...emptyScan, status: 'scanning', filesTotal: files.length } });
  try {
    await parseFiles({
      files,
      options: {
        dialect,
        tagKeys: DEFAULT_TAG_KEYS,
        createdDateKey: scanSettings.createdDateKey,
        modifiedDateKey: scanSettings.modifiedDateKey,
      },
      createParser: createBatchParser,
      workerCount: chooseWorkerCount(navigator.hardwareConcurrency),
      signal: thisScan.signal,
      onBatch: (batchNotes, progress) => {
        noteIndex.addBatch(batchNotes);
        const { scan } = useAppStore.getState();
        const { unreadableCount, oversizedCount } = scan;
        useAppStore.setState({
          scan: {
            ...scan,
            ...progress,
            status: 'scanning',
            indexGeneration: noteIndex.generation,
            unreadableCount: unreadableCount + batchNotes.filter((note) => note.readError !== undefined).length,
            oversizedCount: oversizedCount + batchNotes.filter((note) => note.oversized).length,
            error: null,
          },
        });
      },
    });
    if (!thisScan.signal.aborted) {
      noteIndex.reassignIdsByPath();
      const { scan } = useAppStore.getState();
      useAppStore.setState({ scan: { ...scan, status: 'done', indexGeneration: noteIndex.generation } });
      if (unreportedSources.delete(source)) {
        track({
          name: 'folder_opened',
          method: SOURCE_KIND_LABELS[source.kind],
          notes: noteCountBucket(noteIndex.noteCount),
          scan: scanTimeBucket(performance.now() - startedAtMs),
          dialect: DIALECT_LABELS[dialect],
        });
        if (scan.unreadableCount + scan.oversizedCount > 0) {
          track({ name: 'problem_seen', problem: 'unsupported_file' });
        }
      }
    }
  } catch (error) {
    if (!thisScan.signal.aborted) {
      unreportedSources.delete(source);
      track({ name: 'problem_seen', problem: 'scan_failed' });
      const reason = error instanceof Error ? error.message : 'Unknown error';
      useAppStore.setState({ scan: { ...createIdleScan(), status: 'failed', error: `Could not parse the notes: ${reason}` } });
    }
  }
}
