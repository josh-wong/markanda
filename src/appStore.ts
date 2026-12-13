import { create } from 'zustand';
import type { FileSource, SourceFile } from './ingestion/fileSource';
import { listUnignoredFiles } from './ingestion/ignoreRules';
import { browserLocalStorage } from './ingestion/browserStorage';
import {
  loadScanSettings,
  saveScanSettings,
  type ScanSettings,
} from './ingestion/scanSettings';
import { detectDialect, type Dialect } from './parsing/dialect';
import type { ParsedNote } from './parsing/parsedNote';
import { DEFAULT_TAG_KEYS } from './parsing/tags';
import {
  chooseWorkerCount,
  createBrowserBatchParser,
  parseFiles,
  type BatchParser,
} from './parsing/workerPool';
import type { TabName } from './tabs';

export interface OpenedFolder {
  source: FileSource;
  files: SourceFile[];
  dialect: Dialect;
}

export interface ScanState {
  status: 'idle' | 'scanning' | 'done' | 'failed';
  filesTotal: number;
  filesParsed: number;
  /** Grows batch by batch while the scan runs, so views can render partial data. */
  notes: ParsedNote[];
  /** Notes that came back as error records instead of parsed content. */
  unreadableCount: number;
  /** Notes over the size limit, which are listed by name and size but never read. */
  oversizedCount: number;
  error: string | null;
}

const IDLE_SCAN: ScanState = { status: 'idle', filesTotal: 0, filesParsed: 0, notes: [], unreadableCount: 0, oversizedCount: 0, error: null };

interface AppState {
  activeTab: TabName;
  selectTab: (tab: TabName) => void;
  scanSettings: ScanSettings;
  /** Saves the settings and, if a folder is open, lists it again under the new rules. */
  updateScanSettings: (settings: ScanSettings) => Promise<void>;
  openedFolder: OpenedFolder | null;
  /** True while the newest request is still listing, so the screen can say something is happening. */
  isOpeningFolder: boolean;
  openFolderError: string | null;
  scan: ScanState;
  /** Swapped in by tests, which have no module workers. */
  createBatchParser: () => BatchParser;
  openSource: (source: FileSource) => Promise<void>;
  reportOpenFolderError: (message: string) => void;
}

// A new scan, or a new folder, abandons the scan still running.
let runningScan: AbortController | null = null;

// Listing a large folder can outlast a newer request, so only the latest one may publish.
let latestOpenRequestId = 0;
// The source still being listed, so a settings change re-lists what the user last asked for.
let sourceBeingListed: FileSource | null = null;

export const useAppStore = create<AppState>((set, get) => ({
  activeTab: 'Overview',
  selectTab: (tab) => set({ activeTab: tab }),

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
  scan: IDLE_SCAN,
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
        set({ openedFolder });
        void scanFolder(openedFolder);
      }
    } catch (error) {
      if (openRequestId !== latestOpenRequestId) {
        return;
      }
      const reason = error instanceof Error ? error.message : 'Unknown error';
      set({ openFolderError: `Could not read that folder: ${reason}` });
    } finally {
      if (openRequestId === latestOpenRequestId) {
        sourceBeingListed = null;
        set({ isOpeningFolder: false });
      }
    }
  },
  reportOpenFolderError: (message) => set({ openFolderError: message }),
}));

/** Parses every listed file and publishes each batch as it arrives. Never rejects: a failure lands in `scan.error`. */
async function scanFolder({ files, dialect }: OpenedFolder): Promise<void> {
  runningScan?.abort();
  const thisScan = new AbortController();
  runningScan = thisScan;
  const { scanSettings, createBatchParser } = useAppStore.getState();
  useAppStore.setState({ scan: { ...IDLE_SCAN, status: 'scanning', filesTotal: files.length } });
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
        const { notes, unreadableCount, oversizedCount } = useAppStore.getState().scan;
        useAppStore.setState({
          scan: {
            ...progress,
            status: 'scanning',
            notes: notes.concat(batchNotes),
            unreadableCount: unreadableCount + batchNotes.filter((note) => note.readError !== undefined).length,
            oversizedCount: oversizedCount + batchNotes.filter((note) => note.oversized).length,
            error: null,
          },
        });
      },
    });
    if (!thisScan.signal.aborted) {
      const { scan } = useAppStore.getState();
      useAppStore.setState({ scan: { ...scan, status: 'done', notes: [...scan.notes].sort(byPath) } });
    }
  } catch (error) {
    if (!thisScan.signal.aborted) {
      const reason = error instanceof Error ? error.message : 'Unknown error';
      useAppStore.setState({ scan: { ...IDLE_SCAN, status: 'failed', error: `Could not parse the notes: ${reason}` } });
    }
  }
}

function byPath(first: ParsedNote, second: ParsedNote): number {
  return first.path < second.path ? -1 : first.path > second.path ? 1 : 0;
}
