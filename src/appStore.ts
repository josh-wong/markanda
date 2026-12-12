import { create } from 'zustand';
import type { FileSource, SourceFile } from './ingestion/fileSource';
import { listUnignoredFiles } from './ingestion/ignoreRules';
import {
  browserLocalStorage,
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
  openFolderError: string | null;
  openSource: (source: FileSource) => Promise<void>;
  reportOpenFolderError: (message: string) => void;
}

// Listing a large folder can outlast a newer request, so only the latest one may publish.
let latestOpenRequestId = 0;

export const useAppStore = create<AppState>((set, get) => ({
  activeTab: 'Overview',
  selectTab: (tab) => set({ activeTab: tab }),

  scanSettings: loadScanSettings(browserLocalStorage()),
  updateScanSettings: async (settings) => {
    saveScanSettings(browserLocalStorage(), settings);
    set({ scanSettings: settings });
    const { openedFolder, openSource } = get();
    if (openedFolder) {
      await openSource(openedFolder.source);
    }
  },

  openedFolder: null,
  openFolderError: null,
  openSource: async (source) => {
    const openRequestId = ++latestOpenRequestId;
    try {
      const files = await listUnignoredFiles(source, get().scanSettings);
      if (openRequestId === latestOpenRequestId) {
        set({ openedFolder: { source, files }, openFolderError: null });
      }
    } catch (error) {
      if (openRequestId !== latestOpenRequestId) {
        return;
      }
      const reason = error instanceof Error ? error.message : 'Unknown error';
      set({ openFolderError: `Could not read that folder: ${reason}` });
    }
  },
  reportOpenFolderError: (message) => set({ openFolderError: message }),
}));
