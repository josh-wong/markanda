/** The colours a chart needs, as references to the theme's CSS tokens. */
export interface ChartPalette {
  /** Colour-blind-safe categorical colours, in the order a chart should use them. */
  series: string[];
  text: string;
  grid: string;
}

/**
 * `var()` references, so CSS keeps a drawn chart in step with the light or dark scheme and the
 * color theme. Don't read the token values with `getComputedStyle`: the build rewrites
 * `light-dark()` for older browsers, so that returns one scheme's color and the chart keeps it.
 */
export const CHART_PALETTE: ChartPalette = {
  series: [1, 2, 3, 4, 5, 6].map((position) => `var(--chart-${position})`),
  text: 'var(--chart-text)',
  grid: 'var(--chart-grid)',
};
