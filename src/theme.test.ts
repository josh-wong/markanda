import { describe, expect, test } from 'vitest';
import { effectiveColorScheme, loadThemePreference, oppositeColorScheme, preferenceAfterToggle, saveThemePreference, THEME_STORAGE_KEY } from './theme';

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

describe('oppositeColorScheme', () => {
  test('is the scheme the system does not use when the preference is system', () => {
    expect(oppositeColorScheme('system', 'light')).toBe('dark');
    expect(oppositeColorScheme('system', 'dark')).toBe('light');
  });

  test('is the other scheme when one is pinned, even when it matches the system', () => {
    expect(oppositeColorScheme('dark', 'light')).toBe('light');
    expect(oppositeColorScheme('light', 'dark')).toBe('dark');
  });
});

describe('preferenceAfterToggle', () => {
  test('pins the opposite scheme when following the system', () => {
    expect(preferenceAfterToggle('system', 'light')).toBe('dark');
  });

  test('returns to system when the flip lands on the system scheme', () => {
    expect(preferenceAfterToggle('dark', 'light')).toBe('system');
    expect(preferenceAfterToggle('light', 'dark')).toBe('system');
  });

  test('pins the other scheme when the pinned one already matches the system', () => {
    expect(preferenceAfterToggle('light', 'light')).toBe('dark');
  });
});
