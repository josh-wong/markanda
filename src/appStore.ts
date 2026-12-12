import { create } from 'zustand';
import type { FileSource, SourceFile } from './ingestion/fileSource';
import { listUnignoredFiles } from './ingestion/ignoreRules';
import { browserLocalStorage } from './ingestion/browserStorage';
import {
  loadScanSettings,
  saveScanSettings,
  type ScanSettings,
} from './ingestion/scanSettings';
import type { TabName } from './tabs';

export interface OpenedFolder {
  source: FileSource;
  files: SourceFile[];
}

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
  openSource: (source: FileSource) => Promise<void>;
  reportOpenFolderError: (message: string) => void;
}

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
  openSource: async (source) => {
    const openRequestId = ++latestOpenRequestId;
    sourceBeingListed = source;
    set({ openFolderError: null, isOpeningFolder: true });
    try {
      const files = await listUnignoredFiles(source, get().scanSettings);
      if (openRequestId === latestOpenRequestId) {
        set({ openedFolder: { source, files } });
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
