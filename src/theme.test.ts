import { describe, expect, test } from 'vitest';
import { effectiveColorScheme, loadThemePreference, saveThemePreference, THEME_STORAGE_KEY, toggleThemePreference } from './theme';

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

describe('effectiveColorScheme', () => {
  test('follows the system when the preference is system', () => {
    expect(effectiveColorScheme('system', 'dark')).toBe('dark');
    expect(effectiveColorScheme('system', 'light')).toBe('light');
  });

  test('ignores the system when a scheme is pinned', () => {
    expect(effectiveColorScheme('light', 'dark')).toBe('light');
  });
});

describe('toggleThemePreference', () => {
  test('pins the opposite scheme when it differs from the system', () => {
    expect(toggleThemePreference('system', 'light')).toBe('dark');
    expect(toggleThemePreference('light', 'light')).toBe('dark');
  });

  test('returns to system when the opposite scheme is the system scheme', () => {
    expect(toggleThemePreference('dark', 'light')).toBe('system');
    expect(toggleThemePreference('light', 'dark')).toBe('system');
  });

  test('flips a system preference that currently shows dark to light and pins it', () => {
    expect(toggleThemePreference('system', 'dark')).toBe('light');
  });
});
