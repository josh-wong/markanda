import { useMemo, useSyncExternalStore } from 'react';
import { THEME_CHANGE_EVENT } from '../theme';

/** The colours a chart needs, resolved from the active theme's CSS tokens. */
export interface ChartPalette {
  /** Colour-blind-safe categorical colours, in the order a chart should use them. */
  series: string[];
  text: string;
  grid: string;
}

const SERIES_TOKENS = ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--chart-6'];

function readPaletteJson(): string {
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string) => styles.getPropertyValue(name).trim();
  const palette: ChartPalette = {
    series: SERIES_TOKENS.map(token),
    text: token('--chart-text'),
    grid: token('--chart-grid'),
  };
  return JSON.stringify(palette);
}

function subscribeToColorChanges(onChange: () => void): () => void {
  const systemScheme = window.matchMedia('(prefers-color-scheme: dark)');
  systemScheme.addEventListener('change', onChange);
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  return () => {
    systemScheme.removeEventListener('change', onChange);
    window.removeEventListener(THEME_CHANGE_EVENT, onChange);
  };
}

/**
 * Plot writes colours into SVG attributes, which cannot hold `var()`, so a chart reads the
 * resolved tokens and draws again when the theme or the system scheme changes.
 */
export function useChartPalette(): ChartPalette {
  const paletteJson = useSyncExternalStore(subscribeToColorChanges, readPaletteJson);
  return useMemo(() => JSON.parse(paletteJson) as ChartPalette, [paletteJson]);
}
