import { expect, test } from 'vitest';
import {
  DEFAULT_SCAN_SETTINGS,
  loadScanSettings,
  SCAN_SETTINGS_STORAGE_KEY,
  saveScanSettings,
} from './scanSettings';
import type { SettingsStorage } from './browserStorage';

function memoryStorage(initial: Record<string, string> = {}): SettingsStorage & { saved: Record<string, string> } {
  const saved = { ...initial };
  return {
    saved,
    getItem: (key) => saved[key] ?? null,
    setItem: (key, value) => {
      saved[key] = value;
    },
  };
}

test('loads the defaults when nothing was saved', () => {
  expect(loadScanSettings(memoryStorage())).toEqual(DEFAULT_SCAN_SETTINGS);
});

test('loads the defaults when storage is unavailable', () => {
  expect(loadScanSettings(undefined)).toEqual(DEFAULT_SCAN_SETTINGS);
});

test('loads settings that were saved earlier', () => {
  const storage = memoryStorage();
  const edited = { ignoredFolders: ['drafts'], ignoreDotFolders: false, createdDateKey: 'Created', modifiedDateKey: 'Edited' };

  saveScanSettings(storage, edited);

  expect(loadScanSettings(storage)).toEqual(edited);
});

test('loads the defaults when the saved text is not JSON', () => {
  const storage = memoryStorage({ [SCAN_SETTINGS_STORAGE_KEY]: '{not json' });

  expect(loadScanSettings(storage)).toEqual(DEFAULT_SCAN_SETTINGS);
});

test('replaces only the fields that have the wrong type', () => {
  const storage = memoryStorage({
    [SCAN_SETTINGS_STORAGE_KEY]: JSON.stringify({ ignoredFolders: 'drafts', ignoreDotFolders: false, createdDateKey: 5 }),
  });

  expect(loadScanSettings(storage)).toEqual({ ...DEFAULT_SCAN_SETTINGS, ignoreDotFolders: false });
});

test('saving does not throw when storage rejects the write', () => {
  const fullStorage: SettingsStorage = {
    getItem: () => null,
    setItem: () => {
      throw new DOMException('quota', 'QuotaExceededError');
    },
  };

  expect(() => saveScanSettings(fullStorage, DEFAULT_SCAN_SETTINGS)).not.toThrow();
});
