import { describe, expect, test } from 'vitest';
import { loadThemePreference, nextThemePreference, saveThemePreference, THEME_STORAGE_KEY } from './theme';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe('loadThemePreference', () => {
  test('defaults to system when nothing is saved', () => {
    expect(loadThemePreference(memoryStorage())).toBe('system');
  });

  test('defaults to system when storage is unavailable', () => {
    expect(loadThemePreference(undefined)).toBe('system');
  });

  test('ignores a saved value that is not a theme', () => {
    expect(loadThemePreference(memoryStorage({ [THEME_STORAGE_KEY]: 'sepia' }))).toBe('system');
  });

  test('returns what saveThemePreference stored', () => {
    const storage = memoryStorage();

    saveThemePreference(storage, 'dark');

    expect(loadThemePreference(storage)).toBe('dark');
  });

  test('survives storage that throws on read', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => undefined,
    };

    expect(loadThemePreference(blocked)).toBe('system');
  });
});

test('nextThemePreference cycles through system, light and dark', () => {
  expect(nextThemePreference('system')).toBe('light');
  expect(nextThemePreference('light')).toBe('dark');
  expect(nextThemePreference('dark')).toBe('system');
});
