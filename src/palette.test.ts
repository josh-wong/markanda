import { describe, expect, test } from 'vitest';
import { loadPalette, PALETTE_STORAGE_KEY, savePalette } from './palette';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

const blockedStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('full');
  },
};

describe('loadPalette', () => {
  test('defaults to petrol when nothing is saved', () => {
    expect(loadPalette(memoryStorage())).toBe('petrol');
  });

  test('defaults to petrol when storage is unavailable', () => {
    expect(loadPalette(undefined)).toBe('petrol');
  });

  test('ignores a saved value that is not a palette', () => {
    expect(loadPalette(memoryStorage({ [PALETTE_STORAGE_KEY]: 'neon' }))).toBe('petrol');
  });

  test('returns what savePalette stored', () => {
    const storage = memoryStorage();

    savePalette(storage, 'paper');

    expect(loadPalette(storage)).toBe('paper');
  });

  test('defaults to petrol when storage throws on read', () => {
    expect(loadPalette(blockedStorage)).toBe('petrol');
  });
});

describe('savePalette', () => {
  test('does not throw when storage is full or blocked', () => {
    expect(() => savePalette(blockedStorage, 'slate')).not.toThrow();
  });

  test('keeps the palette under its own key, apart from the light and dark theme', () => {
    const storage = memoryStorage();

    savePalette(storage, 'classic');

    expect(storage.getItem('markanda.theme')).toBeNull();
    expect(storage.getItem(PALETTE_STORAGE_KEY)).toBe('classic');
  });
});
