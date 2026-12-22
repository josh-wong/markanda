import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { PALETTE_STORAGE_KEY, PALETTES } from './palette';
import { THEME_PREFERENCES, THEME_STORAGE_KEY } from './theme';

const initScript = readFileSync(new URL('../public/theme-init.js', import.meta.url), 'utf8');

/** Runs the classic script against a fake page and returns the attributes it set on the root element. */
function runInitScript(storage: { getItem: (key: string) => string | null }) {
  const dataset: Record<string, string> = {};
  new Function('document', 'localStorage', initScript)({ documentElement: { dataset } }, storage);
  return dataset;
}

function storageWith(values: Record<string, string>) {
  return { getItem: (key: string) => values[key] ?? null };
}

describe('public/theme-init.js', () => {
  test.each(THEME_PREFERENCES)('applies the saved %s theme', (preference) => {
    expect(runInitScript(storageWith({ [THEME_STORAGE_KEY]: preference })).theme).toBe(preference);
  });

  test.each(PALETTES)('applies the saved %s color theme', (palette) => {
    expect(runInitScript(storageWith({ [PALETTE_STORAGE_KEY]: palette })).palette).toBe(palette);
  });

  test('sets nothing when no value is saved or the saved values are unknown', () => {
    expect(runInitScript(storageWith({}))).toEqual({});
    expect(runInitScript(storageWith({ [THEME_STORAGE_KEY]: 'sepia', [PALETTE_STORAGE_KEY]: 'neon' }))).toEqual({});
  });

  test('does not throw when storage is blocked', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
    };

    expect(runInitScript(blocked)).toEqual({});
  });
});
