import type { SettingsStorage } from './ingestion/browserStorage';

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export const THEME_STORAGE_KEY = 'markanda.theme';

/** Fired on `window` after the page's colours change, so a chart can read its palette again. */
export const THEME_CHANGE_EVENT = 'markanda-theme-change';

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

/** Cycles system, light, dark and back, so one button reaches every choice. */
export function nextThemePreference(preference: ThemePreference): ThemePreference {
  const position = THEME_PREFERENCES.indexOf(preference);
  return THEME_PREFERENCES[(position + 1) % THEME_PREFERENCES.length] as ThemePreference;
}

/**
 * Pins the page to one scheme through `color-scheme`, which every `light-dark()` token in
 * the stylesheet follows. `system` leaves the scheme to the browser.
 */
export function applyThemePreference(preference: ThemePreference): void {
  document.documentElement.dataset.theme = preference;
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}
