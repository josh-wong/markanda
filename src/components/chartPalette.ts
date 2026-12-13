import { useMemo } from 'react';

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
 * chart follows the theme without drawing again and the palette is read once.
 */
export function useChartPalette(): ChartPalette {
  return useMemo(() => readPalette(), []);
}
