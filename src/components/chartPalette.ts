import { useMemo } from 'react';
import { useAppStore } from '../appStore';

/** The colours a chart needs, read from the theme's CSS tokens. */
export interface ChartPalette {
  /** Colour-blind-safe categorical colours, in the order a chart should use them. */
  series: string[];
  text: string;
  grid: string;
}

const SERIES_TOKENS = ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--chart-6'];

function readPalette(): ChartPalette {
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string) => styles.getPropertyValue(name).trim();
  return {
    series: SERIES_TOKENS.map(token),
    text: token('--chart-text'),
    grid: token('--chart-grid'),
  };
}

/**
 * The tokens are `light-dark()` expressions, which `getPropertyValue` returns unresolved. Plot
 * writes them into SVG attributes, where the browser resolves them against `color-scheme`, so a
 * chart follows light and dark mode without drawing again. The colour theme changes the
 * token values themselves, so the palette is read again when the colour theme changes.
 */
export function useChartPalette(): ChartPalette {
  const colorTheme = useAppStore((state) => state.palette);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- colorTheme is a trigger, not an input of readPalette
  return useMemo(() => readPalette(), [colorTheme]);
}
