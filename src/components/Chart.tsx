import * as Plot from '@observablehq/plot';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useChartPalette, type ChartPalette } from './chartPalette';

export interface ChartTable {
  columns: string[];
  /** Cells render as text, so a note title or frontmatter value never becomes markup. */
  rows: (string | number)[][];
}

interface ChartProps {
  title: string;
  /** What the chart shows in a sentence or two. It is the chart's text alternative, so write the finding, not the chart type. */
  description: string;
  /** The same numbers as the chart, for the data table toggle. */
  table: ChartTable;
  /**
   * Plot options without `width` or colours, which the chart supplies from its box and the
   * theme. Wrap it in `useCallback`: a new function each render draws the chart again.
   */
  plotOptions: (palette: ChartPalette) => Plot.PlotOptions;
  /** The plot's height, which the box keeps while the chart draws so the page does not jump. */
  heightPx?: number;
  /** Inputs that change what the chart shows, such as a year picker, placed under the description. */
  controls?: ReactNode;
}

const MIN_CHART_WIDTH_PX = 240;
const CHART_HEIGHT_PX = 240;

/**
 * The one way a view draws a chart: a titled figure whose picture has a text alternative
 * and whose numbers are one button away as a table.
 */
export function Chart({ title, description, table, plotOptions, heightPx = CHART_HEIGHT_PX, controls }: ChartProps) {
  const palette = useChartPalette();
  const [isTableShown, setIsTableShown] = useState(false);
  const plotBoxRef = useRef<HTMLDivElement>(null);
  const [widthPx, setWidthPx] = useState(0);
  const ids = useId();
  const titleId = `${ids}-title`;
  const descriptionId = `${ids}-description`;
  const tableId = `${ids}-table`;

  useEffect(() => {
    const plotBox = plotBoxRef.current;
    if (!plotBox) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => setWidthPx(entry?.contentRect.width ?? 0));
    observer.observe(plotBox);
    return () => observer.disconnect();
  }, [isTableShown]);

  useEffect(() => {
    const plotBox = plotBoxRef.current;
    if (!plotBox || isTableShown || widthPx === 0) {
      return;
    }
    const plot = Plot.plot({
      height: heightPx,
      style: { background: 'transparent', color: palette.text, fontSize: '12px' },
      color: { range: palette.series },
      ...plotOptions(palette),
      width: Math.max(widthPx, MIN_CHART_WIDTH_PX),
    });
    // The wrapper is role="img", which makes its children presentational, so Plot's own labels
    // would only be prohibited ARIA attributes on elements with no role.
    for (const labelled of [plot, ...plot.querySelectorAll('[aria-label]')]) {
      labelled.removeAttribute('aria-label');
    }
    plotBox.replaceChildren(plot);
    return () => plot.remove();
  }, [palette, plotOptions, heightPx, widthPx, isTableShown]);

  return (
    <figure className="chart">
      <figcaption>
        <h2 id={titleId}>{title}</h2>
        <p id={descriptionId} className="chart-description">
          {description}
        </p>
        {controls}
      </figcaption>
      {isTableShown ? (
        <div className="chart-table-scroll" id={tableId} tabIndex={0} role="region" aria-labelledby={titleId}>
          <table>
            <caption className="visually-hidden">{title}</caption>
            <thead>
              <tr>
                {table.columns.map((column) => (
                  <th key={column} scope="col">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, rowPosition) => (
                <tr key={rowPosition}>
                  {row.map((cell, cellPosition) =>
                    cellPosition === 0 ? (
                      <th key={cellPosition} scope="row">
                        {cell}
                      </th>
                    ) : (
                      <td key={cellPosition}>{typeof cell === 'number' ? cell.toLocaleString('en') : cell}</td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={plotBoxRef} className="chart-plot" style={{ minHeight: heightPx }} role="img" aria-labelledby={titleId} aria-describedby={descriptionId} />
      )}
      <button
        type="button"
        className="link-button chart-toggle"
        aria-controls={isTableShown ? tableId : undefined}
        onClick={() => setIsTableShown((current) => !current)}
      >
        {isTableShown ? 'Show chart' : 'Show data table'}
      </button>
    </figure>
  );
}
