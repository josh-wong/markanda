import { create } from 'zustand';
import { createIndexedDbBackend } from './caching/indexedDbBackend';
import { NoteCache, parseSettingsKey, type ReopenableFolder } from './caching/noteCache';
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
import { isDefaultFilter } from './filtering/filterChips';
import type { FilterLink } from './filtering/filterLink';
import { EMPTY_FILTER, type FilterState } from './filtering/filterState';
import { deleteSavedView, loadSavedViews, saveSavedView, type SavedView } from './filtering/savedViews';
import { NoteIndex } from './indexing/noteIndex';
import { PhraseIndexBuilder, type PhraseIndex } from './indexing/phraseIndex';
import { Vocabulary } from './indexing/vocabulary';
import { detectDialect, type Dialect } from './parsing/dialect';
import type { ParseOptions } from './parsing/parseNote';
import { DEFAULT_TAG_KEYS } from './parsing/tags';
import {
  chooseWorkerCount,
  createLazyBrowserBatchParser,
  parseFiles,
  type BatchParser,
} from './parsing/workerPool';
import type { TabName } from './tabs';
import { applyPalette, loadPalette, savePalette, type Palette } from './palette';
import { applyThemePreference, loadThemePreference, saveThemePreference, type ThemePreference } from './theme';

export interface OpenedFolder {
  source: FileSource;
  files: SourceFile[];
  dialect: Dialect;
}

/**
 * Phrases of the finished scan. They are built while the Words view shows them or a phrase filter needs
 * them, and live in memory only, so a new scan starts with none.
 */
export type PhraseState =
  | { status: 'off' }
  | { status: 'building'; filesParsed: number; filesTotal: number }
  | { status: 'ready'; index: PhraseIndex }
  | { status: 'failed'; error: string };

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
  /** Notes taken unchanged from the cache instead of parsed. They count towards `filesParsed`. */
  reusedCount: number;
  /** Notes that came back as error records instead of parsed content. */
  unreadableCount: number;
  /** Notes over the size limit, which are listed by name and size but never read. */
  oversizedCount: number;
  error: string | null;
  phrases: PhraseState;
}

/** The phrase index the filter engine matches phrases against, for hooks that memoise a match on it. */
export function selectReadyPhraseIndex(state: { scan: ScanState }): PhraseIndex | null {
  return state.scan.phrases.status === 'ready' ? state.scan.phrases.index : null;
}

/** A scan state with a new, empty index that interns into the vocabulary. */
export function createIdleScan(vocabulary = new Vocabulary()): ScanState {
  const noteIndex = new NoteIndex(vocabulary);
  return {
    status: 'idle',
    filesTotal: 0,
    filesParsed: 0,
    noteIndex,
    filterEngine: createFilterEngine(noteIndex),
    indexGeneration: noteIndex.generation,
    reusedCount: 0,
    unreadableCount: 0,
    oversizedCount: 0,
    error: null,
    phrases: { status: 'off' },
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
  /**
   * The filter a link carried in the URL hash, waiting for the folder it names. A folder with
   * that name takes it. A folder with another name leaves it waiting and shows a notice.
   */
  filterLink: FilterLink | null;
  /** Takes a link that arrived while the page was open: applies it to the open folder when the names match, else leaves it waiting. */
  receiveFilterLink: (filterLink: FilterLink) => void;
  /** Tells the visitor that the hash looked like a link but held no filter this build can read. */
  reportUnreadableLink: () => void;
  /** Says why the link's filter was not applied. Null when there is nothing to say. */
  linkNotice: string | null;
  dismissLinkNotice: () => void;
  /** The open folder's views, which are saved in local storage under the folder name. */
  savedViews: SavedView[];
  /**
   * Saves the filter as a view of the open folder. Returns false when nothing was stored for good:
   * no folder is open, the name is blank, the filter restores nothing, or storage could not keep it
   * (the view then lasts for this visit only).
   */
  saveCurrentView: (name: string) => boolean;
  /** Replaces the filter with the view's. Reports no filter_added event: the choices were made earlier. */
  applySavedView: (view: SavedView) => void;
  /** Returns false when storage could not keep the removal, so the view comes back next visit. */
  deleteView: (name: string) => boolean;
  /** The Words view's stopword toggle. Kept here, not in the view, so it survives a switch to another tab. */
  hideStopwords: boolean;
  setHideStopwords: (hideStopwords: boolean) => void;
  /**
   * The Words view's phrase switch, off until asked because phrases cost a second read of every file and memory
   * for the whole folder. Turning it on builds them once the scan is done; turning it off frees them unless a
   * phrase filter still needs them.
   */
  showPhrases: boolean;
  setShowPhrases: (showPhrases: boolean) => void;
  /** Builds the phrases again after a failed build, when the Words view or a phrase filter still wants them. */
  retryPhraseBuild: () => void;
  themePreference: ThemePreference;
  setThemePreference: (preference: ThemePreference) => void;
  palette: Palette;
  setPalette: (palette: Palette) => void;
  /** True while the settings drawer is open over the views. */
  isSettingsOpen: boolean;
  setSettingsOpen: (isSettingsOpen: boolean) => void;
  scanSettings: ScanSettings;
  /** Saves the settings and, if a folder is open, lists it again under the new rules. */
  updateScanSettings: (settings: ScanSettings) => Promise<void>;
  openedFolder: OpenedFolder | null;
  /** True while the newest request is still listing, so the screen can say something is happening. */
  isOpeningFolder: boolean;
  /** True while a folder picker, the folder input or a permission prompt waits for the visitor. */
  isChoosingFolder: boolean;
  setChoosingFolder: (isChoosingFolder: boolean) => void;
  openFolderError: string | null;
  /**
   * True once a request to list a folder failed while an earlier folder was open: the file
   * count on screen then belongs to the earlier listing. Cleared by the next listing that works.
   */
  isOpenedFolderStale: boolean;
  dismissOpenFolderError: () => void;
  scan: ScanState;
  /** Swapped in by tests, which have no module workers. */
  createBatchParser: () => BatchParser | Promise<BatchParser>;
  /** Swapped in by tests, which have no IndexedDB. */
  noteCache: NoteCache;
  /** Deletes every cached record, the kept folder handle included. Rejects when the browser fails to delete them. */
  clearCache: () => Promise<void>;
  /** The folder last opened with the directory picker, which the first-run screen offers to reopen. */
  reopenableFolder: ReopenableFolder | null;
  loadReopenableFolder: () => Promise<void>;
  /** Listing and scanning the folder on screen again, by kind and name, reports no new folder open. */
  openSource: (source: FileSource) => Promise<void>;
  reportOpenFolderError: (message: string) => void;
}

/** True when leaving or reloading the page would lose a folder: one on screen, or one still being read. */
export function hasFolderToLose({ openedFolder, isOpeningFolder }: AppState): boolean {
  return openedFolder !== null || isOpeningFolder;
}

/** True when a reload would lose a folder, or throw away the choice of one still being made. */
export function reloadWouldLoseFolder(state: AppState): boolean {
  return hasFolderToLose(state) || state.isChoosingFolder;
}

// A new scan, or a new folder, abandons the scan still running.
let runningScan: AbortController | null = null;

// The second read that builds phrases. A new scan, or turning phrases off, abandons it.
let runningPhraseBuild: AbortController | null = null;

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
    updatePhraseBuild();
  },
  setIncludeFileDates: (includeFileDates) => {
    // Turning it off is a return to the default, not a use of the feature.
    if (includeFileDates) {
      track({ name: 'feature_used', feature: 'file_dates' });
    }
    set({ filter: { ...get().filter, includeFileDates } });
  },
  filterLink: null,
  linkNotice: null,
  receiveFilterLink: (filterLink) => {
    const { openedFolder } = get();
    if (!openedFolder) {
      set({ filterLink, linkNotice: null });
    } else if (filterLink.folderName === openedFolder.source.rootName) {
      set({ filter: filterLink.filter, filterLink: null, linkNotice: null });
      updatePhraseBuild();
    } else {
      set({ filterLink, linkNotice: noticeForOtherFolder(filterLink, openedFolder.source.rootName) });
    }
  },
  reportUnreadableLink: () => set({ linkNotice: 'That link could not be read. It may be cut short, or made by another version of Markanda. No filters were applied.' }),
  dismissLinkNotice: () => set({ linkNotice: null }),
  savedViews: [],
  saveCurrentView: (name) => {
    const { openedFolder, filter, savedViews } = get();
    const viewName = name.trim();
    if (!openedFolder || viewName === '' || isDefaultFilter(filter)) {
      return false;
    }
    const { views, isStored } = saveSavedView(browserLocalStorage(), openedFolder.source.rootName, { name: viewName, filter }, savedViews);
    track({ name: 'feature_used', feature: 'save_view' });
    set({ savedViews: views });
    return isStored;
  },
  applySavedView: (view) => {
    set({ filter: view.filter });
    updatePhraseBuild();
  },
  deleteView: (name) => {
    const { openedFolder, savedViews } = get();
    if (!openedFolder) {
      return false;
    }
    const { views, isStored } = deleteSavedView(browserLocalStorage(), openedFolder.source.rootName, name, savedViews);
    set({ savedViews: views });
    return isStored;
  },
  hideStopwords: true,
  setHideStopwords: (hideStopwords) => set({ hideStopwords }),
  showPhrases: false,
  setShowPhrases: (showPhrases) => {
    set({ showPhrases });
    // Switching phrases off keeps them for a phrase filter, so it must not restart a failed build.
    updatePhraseBuild({ retryFailed: showPhrases });
  },
  retryPhraseBuild: () => updatePhraseBuild({ retryFailed: true }),
  themePreference: loadThemePreference(browserLocalStorage()),
  setThemePreference: (preference) => {
    saveThemePreference(browserLocalStorage(), preference);
    track({ name: 'feature_used', feature: 'theme' });
    set({ themePreference: preference });
    applyThemePreference(preference);
  },
  palette: loadPalette(browserLocalStorage()),
  // Applies at once and has no analytics event, so the choice never reaches Google.
  setPalette: (palette) => {
    savePalette(browserLocalStorage(), palette);
    applyPalette(palette);
    // After the attribute changes, so charts that re-read the tokens on this update see the new theme.
    set({ palette });
  },

  isSettingsOpen: false,
  setSettingsOpen: (isSettingsOpen) => set({ isSettingsOpen }),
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
  isChoosingFolder: false,
  setChoosingFolder: (isChoosingFolder) => set({ isChoosingFolder }),
  openFolderError: null,
  isOpenedFolderStale: false,
  dismissOpenFolderError: () => set({ openFolderError: null }),
  scan: createIdleScan(),
  createBatchParser: createLazyBrowserBatchParser,
  noteCache: new NoteCache(createIndexedDbBackend()),
  clearCache: async () => {
    await get().noteCache.clear();
    set({ reopenableFolder: null });
  },
  reopenableFolder: null,
  loadReopenableFolder: async () => {
    set({ reopenableFolder: await get().noteCache.lastPickerFolder() });
  },
  openSource: async (source) => {
    const openRequestId = ++latestOpenRequestId;
    sourceBeingListed = source;
    // The views show the result of a scan, so the drawer must not stay open over it.
    set({ openFolderError: null, isOpeningFolder: true, isSettingsOpen: false });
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
        set({ openedFolder, isOpenedFolderStale: false, ...(isRescan ? {} : stateForNewFolder(source.rootName, get().filterLink)) });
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

/**
 * A filter names folders, tags and keys of one folder, so another folder starts unfiltered,
 * unless a link made for a folder of this name is waiting. A link for another folder stays
 * waiting, with a notice, since its filters would match nothing here.
 */
function stateForNewFolder(folderName: string, filterLink: FilterLink | null): Partial<AppState> {
  const fresh = {
    filter: EMPTY_FILTER,
    openNotePath: null,
    filterLink: null,
    linkNotice: null,
    savedViews: loadSavedViews(browserLocalStorage(), folderName),
  };
  if (filterLink === null) {
    return fresh;
  }
  if (filterLink.folderName === folderName) {
    return { ...fresh, filter: filterLink.filter };
  }
  return { ...fresh, filterLink, linkNotice: noticeForOtherFolder(filterLink, folderName) };
}

function noticeForOtherFolder(filterLink: FilterLink, folderName: string): string {
  return `That link was made for the folder "${filterLink.folderName}", so its filters were not applied to "${folderName}". Open "${filterLink.folderName}" to apply them.`;
}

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

/**
 * Takes unchanged notes from the cache, parses the rest and publishes each batch as it arrives,
 * then stores the result in the cache. Never rejects: a failure lands in `scan.error`.
 */
async function scanFolder({ source, files, dialect }: OpenedFolder): Promise<void> {
  const startedAtMs = performance.now();
  runningScan?.abort();
  runningPhraseBuild?.abort();
  const thisScan = new AbortController();
  runningScan = thisScan;
  const { scanSettings, createBatchParser, noteCache } = useAppStore.getState();
  useAppStore.setState({ scan: { ...createIdleScan(), status: 'scanning', filesTotal: files.length } });
  const options = parseOptionsFor(dialect, scanSettings);
  try {
    const plan = await noteCache.planScan(source, files, parseSettingsKey(options));
    if (thisScan.signal.aborted) {
      return;
    }
    const reusedScan = createIdleScan(plan.vocabulary);
    const { noteIndex } = reusedScan;
    noteIndex.addCachedBatch(plan.reusedNotes);
    const reusedCount = plan.reusedNotes.length;
    useAppStore.setState({
      scan: {
        ...reusedScan,
        status: 'scanning',
        filesTotal: files.length,
        filesParsed: reusedCount,
        indexGeneration: noteIndex.generation,
        reusedCount,
        oversizedCount: plan.reusedNotes.filter((note) => note.oversized).length,
      },
    });
    await parseFiles({
      files: plan.filesToParse,
      options,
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
            filesParsed: reusedCount + progress.filesParsed,
            filesTotal: files.length,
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
      if (plan.target) {
        void noteCache.saveScan(plan.target, noteIndex.notes);
      }
      updatePhraseBuild();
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

function parseOptionsFor(dialect: Dialect, scanSettings: ScanSettings): ParseOptions {
  return {
    dialect,
    tagKeys: DEFAULT_TAG_KEYS,
    createdDateKey: scanSettings.createdDateKey,
    modifiedDateKey: scanSettings.modifiedDateKey,
  };
}

/**
 * Publishes phrase state, and hands a ready index to the filter engine, only while `noteIndex` still
 * belongs to the scan on screen, so a build that lost its scan changes nothing.
 */
function setPhrases(noteIndex: NoteIndex, phrases: PhraseState): void {
  const { scan } = useAppStore.getState();
  if (scan.noteIndex === noteIndex) {
    scan.filterEngine.setPhraseIndex(phrases.status === 'ready' ? phrases.index : null);
    useAppStore.setState({ scan: { ...scan, phrases } });
  }
}

/**
 * Starts a phrase build when the Words view shows phrases or the filter has one, the scan is done and
 * no phrases were built for it yet. Frees the phrases when neither wants them. A failed build is tried
 * again only with `retryFailed`, which the visitor asks for, so an ordinary filter change, such as each
 * key typed in the search, does not start another read of every file.
 */
function updatePhraseBuild({ retryFailed = false } = {}): void {
  const { showPhrases, filter, scan, openedFolder } = useAppStore.getState();
  const isWanted = showPhrases || (filter.phrases?.length ?? 0) > 0;
  if (!isWanted) {
    if (scan.phrases.status !== 'off') {
      runningPhraseBuild?.abort();
      setPhrases(scan.noteIndex, { status: 'off' });
    }
    return;
  }
  const needsPhraseBuild = scan.phrases.status === 'off' || (retryFailed && scan.phrases.status === 'failed');
  if (scan.status === 'done' && needsPhraseBuild && openedFolder) {
    void buildPhrases(scan.noteIndex, openedFolder);
  }
}

/**
 * Reads every file of the finished scan again with phrase counting on, merges the batches, prunes
 * phrases used fewer than 3 times in the folder, and publishes the result. Never rejects: a failure
 * lands in `phrases`. Phrases are not written to the cache, because pruning depends on the whole folder.
 */
async function buildPhrases(noteIndex: NoteIndex, { files, dialect }: OpenedFolder): Promise<void> {
  runningPhraseBuild?.abort();
  const thisBuild = new AbortController();
  runningPhraseBuild = thisBuild;
  const { scanSettings, createBatchParser } = useAppStore.getState();
  const builder = new PhraseIndexBuilder();
  setPhrases(noteIndex, { status: 'building', filesParsed: 0, filesTotal: files.length });
  try {
    await parseFiles({
      files,
      options: { ...parseOptionsFor(dialect, scanSettings), collectPhrases: true },
      createParser: createBatchParser,
      workerCount: chooseWorkerCount(navigator.hardwareConcurrency),
      signal: thisBuild.signal,
      onBatch: (batchNotes, progress) => {
        builder.addBatch(batchNotes);
        setPhrases(noteIndex, { status: 'building', filesParsed: progress.filesParsed, filesTotal: progress.filesTotal });
      },
    });
    if (!thisBuild.signal.aborted) {
      setPhrases(noteIndex, { status: 'ready', index: builder.finish(noteIndex) });
    }
  } catch (error) {
    if (!thisBuild.signal.aborted) {
      const reason = error instanceof Error ? error.message : 'Unknown error';
      setPhrases(noteIndex, { status: 'failed', error: `Could not read the notes for phrases: ${reason}` });
    }
  }
}
