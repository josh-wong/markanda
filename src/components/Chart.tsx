import * as Plot from '@observablehq/plot';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { useChartPalette, type ChartPalette } from './chartPalette';

export interface ChartTable {
  columns: string[];
  /** Cells render as text, so a note title or frontmatter value never becomes markup. */
  rows: (string | number)[][];
}

/** The class a mark carries to make each of its shapes a choice, in the order of the data the mark was given. */
export const CHART_CHOICE_CLASS = 'chart-choice';

/** Added to the shapes whose choice the filter already holds, for the outline that does not rely on colour. */
const CHOSEN_SHAPE_CLASS = 'chart-chosen';

export interface ChartChoices {
  /**
   * One per shape of the mark with `CHART_CHOICE_CLASS`, in data order. It names what choosing the
   * shape does, for a screen reader, such as "Add folder Daily to the filter". Wrap it in `useMemo`:
   * a new array each render draws the chart again.
   */
  labels: string[];
  /** Runs with the position of the shape clicked, or activated with Enter or Space. */
  onChoose: (position: number) => void;
  /**
   * True for a shape whose choice the filter already holds, so choosing it again undoes it. The shape is
   * marked pressed and outlined, while its label stays the same. Nothing is marked when the drawing has a
   * different number of shapes than `labels`. Wrap it in `useMemo` or `useCallback` so it changes only with
   * the filter: a new function each render draws the chart again.
   */
  isChosen?: (position: number) => boolean;
  /** A header button that clears this chart's own facet of the filter. Leave it out while the facet is not set. */
  reset?: { label: string; onReset: () => void };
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
  /** Makes the shapes of one mark buttons that add what they show to the filter. */
  choices?: ChartChoices;
  /** Inputs that change what the chart shows, such as a year picker, placed under the description. */
  controls?: ReactNode;
  /** Set when there is nothing to plot. It replaces the description, plot, table and toggle, and keeps the title, controls and reset button. */
  emptyMessage?: string;
}

const MIN_CHART_WIDTH_PX = 240;
const CHART_HEIGHT_PX = 240;
const CHOICE_MOVES: Record<string, (position: number, lastPosition: number) => number> = {
  ArrowRight: (position, lastPosition) => Math.min(position + 1, lastPosition),
  ArrowDown: (position, lastPosition) => Math.min(position + 1, lastPosition),
  ArrowLeft: (position) => Math.max(position - 1, 0),
  ArrowUp: (position) => Math.max(position - 1, 0),
  Home: () => 0,
  End: (_position, lastPosition) => lastPosition,
};

function choiceShapes(plotBox: HTMLElement): Element[] {
  return [...plotBox.querySelectorAll(`.${CHART_CHOICE_CLASS} > *`)];
}

/** Leaves one shape in the tab order, so a heatmap of hundreds of days is one stop and the arrow keys move within it. */
function setActiveChoice(shapes: Element[], activePosition: number) {
  shapes.forEach((shape, position) => shape.setAttribute('tabindex', position === activePosition ? '0' : '-1'));
}

/**
 * The one way a view draws a chart: a titled figure whose picture has a text alternative
 * and whose numbers are one button away as a table.
 */
export function Chart({ title, description, table, plotOptions, heightPx = CHART_HEIGHT_PX, choices, controls, emptyMessage }: ChartProps) {
  const palette = useChartPalette();
  const choiceLabels = choices?.labels;
  const isChosen = choices?.isChosen;
  const [isTableShown, setIsTableShown] = useState(false);
  const plotBoxRef = useRef<HTMLDivElement>(null);
  const [widthPx, setWidthPx] = useState(0);
  const activeChoiceLabelRef = useRef<string | undefined>(undefined);
  const plotHadFocusRef = useRef(false);
  const isFocusOwedRef = useRef(false);
  const tableRegionRef = useRef<HTMLDivElement>(null);
  const emptyMessageRef = useRef<HTMLParagraphElement>(null);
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
  }, [isTableShown, emptyMessage]);

  useEffect(() => {
    const plotBox = plotBoxRef.current;
    // A reset removes its button and a choice can remove the whole plot, both while holding focus.
    const hadFocus = plotHadFocusRef.current || isFocusOwedRef.current;
    // Called once focus has somewhere to go, so a redraw that waits for the plot box width still has it.
    const forgetFocus = () => {
      plotHadFocusRef.current = false;
      isFocusOwedRef.current = false;
    };
    if (emptyMessage !== undefined) {
      forgetFocus();
      if (hadFocus) {
        emptyMessageRef.current?.focus();
      }
      return;
    }
    if (isTableShown) {
      forgetFocus();
      // The table has no bars to take focus, so it keeps focus in the chart where the reset button was.
      if (hadFocus) {
        tableRegionRef.current?.focus();
      }
      return;
    }
    if (!plotBox || widthPx === 0) {
      return;
    }
    forgetFocus();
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
    const shapes = choiceLabels ? choiceShapes(plotBox) : [];
    // A shape stands for the label at its position, so a drawing with another count would filter on the wrong bar.
    if (choiceLabels && shapes.length === choiceLabels.length) {
      shapes.forEach((shape, position) => {
        shape.setAttribute('role', 'button');
        shape.setAttribute('aria-label', choiceLabels[position]!);
        if (isChosen) {
          const isShapeChosen = isChosen(position);
          shape.setAttribute('aria-pressed', String(isShapeChosen));
          shape.classList.toggle(CHOSEN_SHAPE_CLASS, isShapeChosen);
        }
      });
      // A filter change draws the chart again, and focus would fall to the page without this.
      // The same bar keeps focus by its label, because a filter can reorder or drop bars.
      const activePosition = Math.max(0, choiceLabels.indexOf(activeChoiceLabelRef.current ?? ''));
      setActiveChoice(shapes, activePosition);
      if (hadFocus && shapes[activePosition] instanceof SVGElement) {
        shapes[activePosition].focus();
      }
    }
    return () => {
      // React runs this before the next draw, and removing the plot is what drops focus to the page.
      plotHadFocusRef.current = plotBox.contains(document.activeElement);
      plot.remove();
    };
  }, [palette, plotOptions, heightPx, widthPx, isTableShown, choiceLabels, isChosen, emptyMessage]);

  function choicePositionOf(target: EventTarget): number {
    const plotBox = plotBoxRef.current;
    const shape = target instanceof Element ? target.closest('[role="button"]') : null;
    // Shapes only get the button role when the drawing matched the labels, so a bare shape is never a choice.
    return plotBox && shape ? choiceShapes(plotBox).indexOf(shape) : -1;
  }

  /** Notes whether the plot has focus now, because an emptied chart removes it before the effect cleanup can look. */
  function choose(position: number) {
    if (!choices) {
      return;
    }
    isFocusOwedRef.current = plotBoxRef.current?.contains(document.activeElement) ?? false;
    activeChoiceLabelRef.current = choices.labels[position];
    choices.onChoose(position);
  }

  function handleChoiceKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const plotBox = plotBoxRef.current;
    const position = choicePositionOf(event.target);
    const hasShortcutModifier = event.altKey || event.ctrlKey || event.metaKey;
    if (!plotBox || !choices || position === -1 || hasShortcutModifier) {
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(position);
      return;
    }
    const shapes = choiceShapes(plotBox);
    const movedTo = CHOICE_MOVES[event.key]?.(position, shapes.length - 1);
    if (movedTo !== undefined) {
      event.preventDefault();
      activeChoiceLabelRef.current = choices.labels[movedTo];
      setActiveChoice(shapes, movedTo);
      (shapes[movedTo] as SVGElement).focus();
    }
  }

  function handleReset() {
    isFocusOwedRef.current = true;
    choices?.reset?.onReset();
  }

  function handleChoiceClick(event: MouseEvent<HTMLDivElement>) {
    const position = choicePositionOf(event.target);
    if (position !== -1) {
      choose(position);
    }
  }

  return (
    <figure className="chart" aria-labelledby={titleId}>
      <figcaption>
        <h2 id={titleId}>{title}</h2>
        {emptyMessage === undefined && (
          <p id={descriptionId} className="chart-description">
            {description}
          </p>
        )}
        {controls}
        {choices?.reset && (
          <button type="button" className="chart-reset" onClick={handleReset}>
            {choices.reset.label}
          </button>
        )}
      </figcaption>
      {emptyMessage === undefined ? (
        <>
          {isTableShown ? (
            <div ref={tableRegionRef} className="chart-table-scroll" id={tableId} tabIndex={0} role="region" aria-labelledby={titleId}>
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
            // A role="img" box would make the choices inside it presentational, so a chart with choices is a group of buttons.
            <div
              ref={plotBoxRef}
              className="chart-plot"
              style={{ minHeight: heightPx }}
              role={choices ? 'group' : 'img'}
              aria-labelledby={titleId}
              aria-describedby={descriptionId}
              onClick={choices && handleChoiceClick}
              onKeyDown={choices && handleChoiceKeyDown}
            />
          )}
          <button
            type="button"
            className="link-button chart-toggle"
            aria-controls={isTableShown ? tableId : undefined}
            onClick={() => setIsTableShown((current) => !current)}
          >
            {isTableShown ? 'Show chart' : 'Show data table'}
          </button>
        </>
      ) : (
        <p ref={emptyMessageRef} tabIndex={-1}>
          {emptyMessage}
        </p>
      )}
    </figure>
  );
}
