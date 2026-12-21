import type { SettingsStorage } from './ingestion/browserStorage';

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export const THEME_STORAGE_KEY = 'markanda.theme';

/** The saved preference, or `system` when nothing valid is saved or storage is blocked. */
export function loadThemePreference(storage: SettingsStorage | undefined): ThemePreference {
  try {
    const saved = storage?.getItem(THEME_STORAGE_KEY);
    return THEME_PREFERENCES.find((preference) => preference === saved) ?? 'system';
  } catch {
    return 'system';
  }
}

/** Storage can be blocked or full; the preference then lasts only this visit. */
export function saveThemePreference(storage: SettingsStorage | undefined, preference: ThemePreference): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Not saving is harmless: the in-memory preference still applies.
  }
}

export type ColorScheme = 'light' | 'dark';

/** The scheme the page shows: the pinned one, or the system's when the preference is `system`. */
export function effectiveColorScheme(preference: ThemePreference, systemScheme: ColorScheme): ColorScheme {
  return preference === 'system' ? systemScheme : preference;
}

/** The scheme the header toggle switches to: always the opposite of the one in force. */
export function oppositeColorScheme(preference: ThemePreference, systemScheme: ColorScheme): ColorScheme {
  return effectiveColorScheme(preference, systemScheme) === 'dark' ? 'light' : 'dark';
}

/**
 * The preference after the header toggle flips the scheme. Flipping to the system's own scheme
 * returns to `system`, so a visitor is not left pinned to what the system already shows.
 */
export function preferenceAfterToggle(preference: ThemePreference, systemScheme: ColorScheme): ThemePreference {
  const nextScheme = oppositeColorScheme(preference, systemScheme);
  return nextScheme === systemScheme ? 'system' : nextScheme;
}

/**
 * Pins the page to one scheme through `color-scheme`, which every `light-dark()` token in
 * the stylesheet follows. `system` leaves the scheme to the browser.
 */
export function applyThemePreference(preference: ThemePreference): void {
  document.documentElement.dataset.theme = preference;
}
