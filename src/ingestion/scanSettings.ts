export interface ScanSettings {
  /** Folder paths to skip, matched at any depth. `logseq/bak` matches a two-folder sequence. */
  ignoredFolders: string[];
  ignoreDotFolders: boolean;
  /** Frontmatter key that means created date. Empty falls back to the design doc's default keys. */
  createdDateKey: string;
  /** Frontmatter key that means modified date. Empty falls back to the design doc's default keys. */
  modifiedDateKey: string;
}

export const DEFAULT_SCAN_SETTINGS: ScanSettings = {
  ignoredFolders: ['.git', '.obsidian', '.trash', 'node_modules', 'logseq/bak'],
  ignoreDotFolders: true,
  createdDateKey: '',
  modifiedDateKey: '',
};

export const SCAN_SETTINGS_STORAGE_KEY = 'markanda.scanSettings';

export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Reads the saved settings. Any missing, malformed or wrongly typed field falls
 * back to its default, so a corrupt entry never blocks opening a folder.
 */
export function loadScanSettings(storage: SettingsStorage | undefined): ScanSettings {
  const saved = readSavedObject(storage);
  return {
    ignoredFolders: isStringArray(saved.ignoredFolders)
      ? saved.ignoredFolders
      : DEFAULT_SCAN_SETTINGS.ignoredFolders,
    ignoreDotFolders:
      typeof saved.ignoreDotFolders === 'boolean'
        ? saved.ignoreDotFolders
        : DEFAULT_SCAN_SETTINGS.ignoreDotFolders,
    createdDateKey:
      typeof saved.createdDateKey === 'string' ? saved.createdDateKey : DEFAULT_SCAN_SETTINGS.createdDateKey,
    modifiedDateKey:
      typeof saved.modifiedDateKey === 'string' ? saved.modifiedDateKey : DEFAULT_SCAN_SETTINGS.modifiedDateKey,
  };
}

/** Storage can be blocked or full (private windows, strict settings); the settings then last only this visit. */
export function saveScanSettings(storage: SettingsStorage | undefined, settings: ScanSettings): void {
  try {
    storage?.setItem(SCAN_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Not saving is harmless: the in-memory settings still apply.
  }
}

/** Returns undefined where reading `localStorage` throws, as it does when cookies are blocked. */
export function browserLocalStorage(): SettingsStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function readSavedObject(storage: SettingsStorage | undefined): Record<string, unknown> {
  try {
    const savedText = storage?.getItem(SCAN_SETTINGS_STORAGE_KEY);
    const parsed: unknown = savedText ? JSON.parse(savedText) : null;
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}
