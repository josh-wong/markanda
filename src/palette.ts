import type { SettingsStorage } from './ingestion/browserStorage';

/** The colour themes of the interface chrome. Each works in light and dark mode; the chart colours never change. */
export const PALETTES = ['petrol', 'slate', 'paper', 'classic'] as const;
export type Palette = (typeof PALETTES)[number];

export const DEFAULT_PALETTE: Palette = 'petrol';

export const PALETTE_STORAGE_KEY = 'markanda.palette';

/** The saved palette, or Petrol when nothing valid is saved or storage is blocked. */
export function loadPalette(storage: SettingsStorage | undefined): Palette {
  try {
    const saved = storage?.getItem(PALETTE_STORAGE_KEY);
    return PALETTES.find((palette) => palette === saved) ?? DEFAULT_PALETTE;
  } catch {
    return DEFAULT_PALETTE;
  }
}

/** Storage can be blocked or full; the palette then lasts only this visit. */
export function savePalette(storage: SettingsStorage | undefined, palette: Palette): void {
  try {
    storage?.setItem(PALETTE_STORAGE_KEY, palette);
  } catch {
    // Not saving is harmless: the in-memory palette still applies.
  }
}

/** Selects the token set in `styles.css` that matches `data-palette`. */
export function applyPalette(palette: Palette): void {
  document.documentElement.dataset.palette = palette;
}
