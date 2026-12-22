import * as Plot from '@observablehq/plot';
import { useCallback, useMemo, useState } from 'react';
import { useAppStore } from '../appStore';
import { holdsDateRange, toggleDateRange } from '../filtering/filterEdits';
import { describeFilterChips } from '../filtering/filterChips';
import type { CreatedNote, CreatedPeriodCount, DatedNote, ModifiedPeriodCount, SharedFileTime } from '../filtering/timeSummary';
import { formatCount, formatUtcDate } from '../formatting/formatNumbers';
import { useMatchedNotes } from '../useMatchedNotes';
import { Chart, CHART_CHOICE_CLASS, type ChartChoices } from './Chart';
import type { ChartPalette } from './chartPalette';
import { useAddToFilter } from './useAddToFilter';

const MAX_COUNT_TICKS = 8;
const MILLISECONDS_PER_DAY = 86_400_000;
const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LABELLED_WEEKDAYS = [1, 3, 5];
const HEATMAP_HEIGHT_PX = 150;
const MIN_SHOWN_MONTHS = 12;

type CreatedSourceLabel = 'Reliable date' | 'File date';
const CREATED_SOURCE_LABELS: readonly CreatedSourceLabel[] = ['Reliable date', 'File date'];

interface MonthBar {
  monthStart: Date;
  source: CreatedSourceLabel;
  noteCount: number;
}

/** Notes a period counts: reliable dates only, or file dates too when the toggle is on. */
function shownCount(period: CreatedPeriodCount, includeFileDates: boolean): number {
  return period.reliableCount + (includeFileDates ? period.fileDateCount : 0);
}

/** `2026-03` as the first instant of that UTC month. */
function monthStartOf(period: string): Date {
  return new Date(Date.parse(`${period}-01`));
}

/**
 * Midnight UTC on the given day, with a month or day out of range rolling over into the next or previous one.
 * `Date.UTC` would read years 0 to 99 as 1900 to 1999, and a frontmatter typo such as `0026-01-05` is a valid date.
 */
function utcMidnight(year: number, monthIndex: number, day: number): Date {
  const midnight = new Date(0);
  midnight.setUTCFullYear(year, monthIndex, day);
  return midnight;
}

/**
 * From the first month to the end of the last, widened back to `MIN_SHOWN_MONTHS` months so a
 * month or two of notes draws as narrow bars rather than one bar across the chart. Expects ascending periods.
 */
export function monthDomain(ascendingPeriods: readonly string[]): [Date, Date] {
  const first = monthStartOf(ascendingPeriods[0] ?? '1970-01');
  const last = monthStartOf(ascendingPeriods[ascendingPeriods.length - 1] ?? '1970-01');
  const end = utcMidnight(last.getUTCFullYear(), last.getUTCMonth() + 1, 1);
  const earliestStart = utcMidnight(end.getUTCFullYear(), end.getUTCMonth() - MIN_SHOWN_MONTHS, 1);
  return [first < earliestStart ? first : earliestStart, end];
}

/** The first and last day of a UTC month as `YYYY-MM-DD`, for a date filter. Expects a month from `monthStartOf`. */
export function monthBounds(monthStart: Date): { first: string; last: string } {
  const lastDay = utcMidnight(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0);
  return { first: monthStart.toISOString().slice(0, 10), last: lastDay.toISOString().slice(0, 10) };
}

/**
 * The header button that clears the date filter, or undefined while the filter holds no date range on `field`.
 * It runs the date chip's own removal, so the button and the chip cannot drift apart.
 */
function useDateReset(field: 'created' | 'modified'): ChartChoices['reset'] {
  const addToFilter = useAddToFilter();
  const dateField = useAppStore((state) => state.filter.date?.field);
  return useMemo(() => {
    if (dateField !== field) {
      return undefined;
    }
    return {
      label: `Clear ${field} date filter`,
      onReset: () => addToFilter((filter) => describeFilterChips(filter).find((chip) => chip.facet === 'date')?.removeFrom(filter) ?? filter),
    };
  }, [dateField, field, addToFilter]);
}

/**
 * Choices for the bars of a monthly chart, each of which sets the date filter to its month, replacing any
 * date filter already set, and removes it when the month is already the filter. Every segment of a stack
 * acts on the whole month, so labels do not name the segment. `bars` must be in the order of the mark.
 */
function useMonthChoices(bars: readonly { monthStart: Date; source?: CreatedSourceLabel }[], field: 'created' | 'modified'): ChartChoices {
  const addToFilter = useAddToFilter();
  const heldDate = useAppStore((state) => state.filter.date);
  const reset = useDateReset(field);
  return useMemo(() => {
    const hasStackedSegments = new Set(bars.map((bar) => bar.source)).size > 1;
    const boundsOf = bars.map((bar) => monthBounds(bar.monthStart));
    const isChosen = (position: number) => {
      const { first, last } = boundsOf[position]!;
      return holdsDateRange(heldDate, field, first, last);
    };
    return {
      labels: bars.map(({ monthStart, source }) => {
        const month = monthStart.toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
        // Stacked segments of one month do the same thing, so only the name tells them apart.
        const segment = hasStackedSegments ? ` (${source!.toLowerCase()} segment)` : '';
        return `Set the ${field} date filter to ${month}${segment}`;
      }),
      isChosen,
      reset,
      onChoose: (position: number) => {
        const { first, last } = boundsOf[position]!;
        addToFilter((filter) => toggleDateRange(filter, field, first, last));
      },
    };
  }, [bars, field, addToFilter, heldDate, reset]);
}

/** `2026-03` as `March 2026`. */
export function formatMonth(period: string): string {
  return monthStartOf(period).toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function pluralNotes(count: number): string {
  return `${formatCount(count)} ${count === 1 ? 'note' : 'notes'}`;
}

/**
 * One bar segment per month and source, reliable dates first so they sit at the base of each stack.
 * File-date segments appear only when `includeFileDates` is on. Months with no shown notes are left out.
 */
export function createdMonthBars(createdByMonth: readonly CreatedPeriodCount[], includeFileDates: boolean): MonthBar[] {
  const bars: MonthBar[] = [];
  for (const period of createdByMonth) {
    const monthStart = monthStartOf(period.period);
    if (period.reliableCount > 0) {
      bars.push({ monthStart, source: 'Reliable date', noteCount: period.reliableCount });
    }
    if (includeFileDates && period.fileDateCount > 0) {
      bars.push({ monthStart, source: 'File date', noteCount: period.fileDateCount });
    }
  }
  return bars;
}

/** The busiest period, the first one on a tie. Undefined when no period holds a note. */
function busiestOf<Period extends { period: string }>(periods: readonly Period[], countOf: (period: Period) => number): Period | undefined {
  let busiest: Period | undefined;
  for (const period of periods) {
    if (countOf(period) > 0 && (!busiest || countOf(period) > countOf(busiest))) {
      busiest = period;
    }
  }
  return busiest;
}

/** Says how many notes have a reliable created date (F9), and what the chart does with the rest. */
export function describeCoverage(reliableCount: number, noteCount: number, includeFileDates: boolean): string {
  const coverage = `${formatCount(reliableCount)} of ${pluralNotes(noteCount)} ${noteCount === 1 ? 'has' : 'have'} a reliable created date, from frontmatter or a file name.`;
  const fileDateCount = noteCount - reliableCount;
  if (fileDateCount === 0) {
    return coverage;
  }
  const others = fileDateCount === 1 ? 'The other note' : `The other ${pluralNotes(fileDateCount)}`;
  if (!includeFileDates) {
    return `${coverage} ${others} ${fileDateCount === 1 ? 'is' : 'are'} left out of the created charts.`;
  }
  return `${coverage} ${others} ${fileDateCount === 1 ? 'uses its' : 'use their'} file date instead, shown in a separate colour.`;
}

function CoveragePanel({ reliableCount, noteCount }: { reliableCount: number; noteCount: number }) {
  const includeFileDates = useAppStore((state) => state.filter.includeFileDates);
  const setIncludeFileDates = useAppStore((state) => state.setIncludeFileDates);
  return (
    <section className="panel" aria-labelledby="created-coverage-title">
      <h2 id="created-coverage-title">Created date coverage</h2>
      <p>{describeCoverage(reliableCount, noteCount, includeFileDates)}</p>
      <label className="checkbox-label">
        <input type="checkbox" checked={includeFileDates} onChange={(event) => setIncludeFileDates(event.target.checked)} />
        Include file dates as created dates
      </label>
      <p className="hint">
        File dates change when notes are copied, synced or cloned, so they are left out by default. The setting also applies to
        created-date filters. Months and days are in UTC.
      </p>
    </section>
  );
}

function SharedFileTimeWarning({ shared, noteCount }: { shared: SharedFileTime; noteCount: number }) {
  return (
    <section className="callout warning-callout" aria-labelledby="shared-file-time-title">
      <h2 id="shared-file-time-title">File dates look copied</h2>
      <details>
        <summary>
          Charts built from file dates may be wrong for {formatCount(shared.noteCount)} of {pluralNotes(noteCount)}. Why?
        </summary>
        <p>
          {formatCount(shared.noteCount)} of {pluralNotes(noteCount)} have file dates within one minute of each other, on{' '}
          {formatUtcDate(shared.firstMs)}. That usually means the folder was copied, synced or cloned, so those file dates show when that
          happened, not when the notes were written or edited. Modified dates that come from the file, and file dates included as created
          dates, are affected.
        </p>
      </details>
    </section>
  );
}

function describeCreatedChart(createdByMonth: readonly CreatedPeriodCount[], includeFileDates: boolean): string {
  const countOf = (period: CreatedPeriodCount) => shownCount(period, includeFileDates);
  const shown = createdByMonth.filter((period) => countOf(period) > 0);
  const busiest = busiestOf(shown, countOf);
  const first = shown[0];
  const last = shown[shown.length - 1];
  if (!busiest || !first || !last) {
    return '';
  }
  const total = shown.reduce((sum, period) => sum + countOf(period), 0);
  if (first === last) {
    return `${pluralNotes(total)} created, all in ${formatMonth(first.period)}.`;
  }
  return `${pluralNotes(total)} created from ${formatMonth(first.period)} to ${formatMonth(last.period)}. The busiest month is ${formatMonth(busiest.period)}, with ${pluralNotes(countOf(busiest))}.`;
}

function CreatedChart({ createdByMonth, includeFileDates }: { createdByMonth: CreatedPeriodCount[]; includeFileDates: boolean }) {
  const bars = useMemo(() => createdMonthBars(createdByMonth, includeFileDates), [createdByMonth, includeFileDates]);
  const largestMonth = Math.max(1, ...createdByMonth.map((period) => shownCount(period, includeFileDates)));
  const domain = useMemo(
    () => monthDomain(createdByMonth.filter((period) => shownCount(period, includeFileDates) > 0).map((period) => period.period)),
    [createdByMonth, includeFileDates],
  );

  const plotOptions = useCallback(
    (palette: ChartPalette): Plot.PlotOptions => ({
      x: { type: 'utc', label: null, domain },
      // Plot picks ticks like 0.5 for a handful of whole notes, so never ask for more ticks than notes.
      y: { label: 'Notes', grid: true, ticks: Math.min(largestMonth, MAX_COUNT_TICKS) },
      color: { domain: CREATED_SOURCE_LABELS, range: [palette.series[0]!, palette.series[1]!], legend: includeFileDates },
      marks: [
        Plot.ruleY([0], { stroke: palette.grid }),
        Plot.rectY(bars, { x: 'monthStart', y: 'noteCount', fill: 'source', interval: 'month', insetLeft: 1, insetRight: 1, className: CHART_CHOICE_CLASS }),
      ],
    }),
    [bars, largestMonth, domain, includeFileDates],
  );

  const choices = useMonthChoices(bars, 'created');

  if (bars.length === 0) {
    return (
      <section className="panel" aria-labelledby="created-empty-title">
        <h2 id="created-empty-title">Notes created per month</h2>
        <p>No matching note has a reliable created date. Add a created date to the frontmatter, or include file dates above.</p>
      </section>
    );
  }
  const columns = includeFileDates ? ['Month', 'Reliable date', 'File date'] : ['Month', 'Notes'];
  const rows = createdByMonth
    .filter((period) => shownCount(period, includeFileDates) > 0)
    .map((period) =>
      includeFileDates ? [formatMonth(period.period), period.reliableCount, period.fileDateCount] : [formatMonth(period.period), period.reliableCount],
    );
  return (
    <Chart
      title="Notes created per month"
      description={describeCreatedChart(createdByMonth, includeFileDates)}
      table={{ columns, rows }}
      plotOptions={plotOptions}
      choices={choices}
    />
  );
}

function describeModifiedChart(modifiedByMonth: readonly ModifiedPeriodCount[]): string {
  const busiest = busiestOf(modifiedByMonth, (period) => period.noteCount);
  const first = modifiedByMonth[0];
  const last = modifiedByMonth[modifiedByMonth.length - 1];
  if (!busiest || !first || !last) {
    return '';
  }
  if (first === last) {
    return `Every note was last modified in ${formatMonth(first.period)}.`;
  }
  return `Notes were last modified from ${formatMonth(first.period)} to ${formatMonth(last.period)}. The busiest month is ${formatMonth(busiest.period)}, with ${pluralNotes(busiest.noteCount)}.`;
}

/** Stands in for a chart that would be one bar. The sentence holds the month and the count, so nothing the chart showed is lost. */
function SingleMonthModified({
  period,
  noteCount,
  matchedNoteCount,
  hasSharedFileTime,
}: {
  period: string;
  noteCount: number;
  matchedNoteCount: number;
  hasSharedFileTime: boolean;
}) {
  const lastModified =
    noteCount === matchedNoteCount
      ? `Every note (${formatCount(noteCount)}) was last modified in ${formatMonth(period)}`
      : `${formatCount(noteCount)} of ${pluralNotes(matchedNoteCount)} have a modified time, and all were last modified in ${formatMonth(period)}`;
  return (
    <section className="panel" aria-labelledby="modified-single-month-title">
      <h2 id="modified-single-month-title">Notes by month last modified</h2>
      <p>
        {lastModified}, so there is no spread to chart.
        {hasSharedFileTime && ' The file dates look copied, as the warning above explains.'}
      </p>
    </section>
  );
}

function ModifiedChart({
  modifiedByMonth,
  matchedNoteCount,
  hasSharedFileTime,
}: {
  modifiedByMonth: ModifiedPeriodCount[];
  matchedNoteCount: number;
  hasSharedFileTime: boolean;
}) {
  // The chart holds the button that clears this filter, so it stays while the filter narrows the data to one month.
  const modifiedFilterHeld = useAppStore((state) => state.filter.date?.field === 'modified');
  const [onlyMonth] = modifiedByMonth;
  if (onlyMonth && modifiedByMonth.length === 1 && !modifiedFilterHeld) {
    return (
      <SingleMonthModified
        period={onlyMonth.period}
        noteCount={onlyMonth.noteCount}
        matchedNoteCount={matchedNoteCount}
        hasSharedFileTime={hasSharedFileTime}
      />
    );
  }
  return <ModifiedBarChart modifiedByMonth={modifiedByMonth} />;
}

function ModifiedBarChart({ modifiedByMonth }: { modifiedByMonth: ModifiedPeriodCount[] }) {
  const bars = useMemo(
    () => modifiedByMonth.map((period) => ({ monthStart: monthStartOf(period.period), noteCount: period.noteCount })),
    [modifiedByMonth],
  );
  const largestMonth = Math.max(1, ...modifiedByMonth.map((period) => period.noteCount));
  const domain = useMemo(() => monthDomain(modifiedByMonth.map((period) => period.period)), [modifiedByMonth]);

  const plotOptions = useCallback(
    (palette: ChartPalette): Plot.PlotOptions => ({
      x: { type: 'utc', label: null, domain },
      y: { label: 'Notes', grid: true, ticks: Math.min(largestMonth, MAX_COUNT_TICKS) },
      marks: [
        Plot.ruleY([0], { stroke: palette.grid }),
        Plot.rectY(bars, { x: 'monthStart', y: 'noteCount', fill: palette.series[0], interval: 'month', insetLeft: 1, insetRight: 1, className: CHART_CHOICE_CLASS }),
      ],
    }),
    [bars, largestMonth, domain],
  );

  const choices = useMonthChoices(bars, 'modified');

  return (
    <Chart
      title="Notes by month last modified"
      description={describeModifiedChart(modifiedByMonth)}
      table={{ columns: ['Month', 'Notes'], rows: modifiedByMonth.map((period) => [formatMonth(period.period), period.noteCount]) }}
      plotOptions={plotOptions}
      choices={choices}
    />
  );
}

export interface HeatmapCell {
  /** `YYYY-MM-DD` in UTC. */
  day: string;
  /** Column: weeks since the week holding 1 January, weeks starting on Sunday. */
  week: number;
  /** Row: 0 for Sunday to 6 for Saturday. */
  weekday: number;
  noteCount: number;
}

/** Every UTC day of the year, with its column and row in a calendar heatmap and its count, 0 for a day missing from `countsByDay`. */
export function heatmapCells(year: number, countsByDay: ReadonlyMap<string, number>): HeatmapCell[] {
  const firstDayMs = utcMidnight(year, 0, 1).getTime();
  const firstWeekday = new Date(firstDayMs).getUTCDay();
  const cells: HeatmapCell[] = [];
  for (let dayMs = firstDayMs, dayOfYear = 0; new Date(dayMs).getUTCFullYear() === year; dayMs += MILLISECONDS_PER_DAY, dayOfYear++) {
    const day = new Date(dayMs).toISOString().slice(0, 10);
    cells.push({
      day,
      week: Math.floor((dayOfYear + firstWeekday) / 7),
      weekday: (firstWeekday + dayOfYear) % 7,
      noteCount: countsByDay.get(day) ?? 0,
    });
  }
  return cells;
}

/** The column each month starts in, for the heatmap's month labels. */
function monthLabelsByWeek(cells: readonly HeatmapCell[]): Map<number, string> {
  const labels = new Map<number, string>();
  for (const cell of cells) {
    if (cell.day.endsWith('-01')) {
      labels.set(cell.week, monthStartOf(cell.day.slice(0, 7)).toLocaleString('en', { month: 'short', timeZone: 'UTC' }));
    }
  }
  return labels;
}

function describeHeatmap(cells: readonly HeatmapCell[], year: number): string {
  const activeDays = cells.filter((cell) => cell.noteCount > 0);
  const busiest = activeDays.reduce<HeatmapCell | undefined>((best, cell) => (!best || cell.noteCount > best.noteCount ? cell : best), undefined);
  if (!busiest) {
    return `No notes with a reliable created date were created in ${year}.`;
  }
  const total = activeDays.reduce((sum, cell) => sum + cell.noteCount, 0);
  const days = `${formatCount(activeDays.length)} ${activeDays.length === 1 ? 'day' : 'days'}`;
  return `${pluralNotes(total)} with a reliable created date were created on ${days} in ${year}. The busiest day is ${busiest.day}, with ${pluralNotes(busiest.noteCount)}. File dates are never drawn here.`;
}

const HEATMAP_OPACITY_RANGE: [number, number] = [0.25, 1];
const LEGEND_SWATCH_COUNT = 4;
const [LEGEND_LIGHTEST, LEGEND_DARKEST] = HEATMAP_OPACITY_RANGE;
const LEGEND_SHADE_OPACITIES = Array.from(
  { length: LEGEND_SWATCH_COUNT },
  (_, step) => LEGEND_LIGHTEST + ((LEGEND_DARKEST - LEGEND_LIGHTEST) * step) / (LEGEND_SWATCH_COUNT - 1),
);

/** Explains the heatmap's shades: the same opacity range the cells use, with the busiest day as the top of the scale. The swatches sit on the page background and the cells on the chart's grid fill, so the match is close, not exact. */
function HeatmapLegend({ busiestDayCount }: { busiestDayCount: number }) {
  return (
    <p className="heatmap-legend">
      <span>Fewer</span>
      <span className="heatmap-legend-swatches" aria-hidden="true">
        {LEGEND_SHADE_OPACITIES.map((opacity) => (
          <span key={opacity} style={{ opacity }} />
        ))}
      </span>
      <span>More (up to {pluralNotes(busiestDayCount)} a day)</span>
    </p>
  );
}

/**
 * Reliable created dates only, whatever the file-dates toggle says: a copy puts every file date on
 * one day, which would make that cell the only one anybody could see.
 */
function ActivityHeatmap({ createdByDay }: { createdByDay: CreatedPeriodCount[] }) {
  const countsByDay = useMemo(
    () => new Map(createdByDay.filter((period) => period.reliableCount > 0).map((period) => [period.period, period.reliableCount])),
    [createdByDay],
  );
  const years = useMemo(() => [...new Set([...countsByDay.keys()].map((day) => Number(day.slice(0, 4))))].sort((first, second) => second - first), [countsByDay]);
  const [chosenYear, setChosenYear] = useState<number | null>(null);
  // A filter can remove the chosen year, and the heatmap then falls back to the latest one.
  const year = chosenYear !== null && years.includes(chosenYear) ? chosenYear : years[0];
  const cells = useMemo(() => (year === undefined ? [] : heatmapCells(year, countsByDay)), [year, countsByDay]);
  const addToFilter = useAddToFilter();
  const heldDate = useAppStore((state) => state.filter.date);
  const reset = useDateReset('created');
  const activeCells = useMemo(() => cells.filter((cell) => cell.noteCount > 0), [cells]);
  const choices = useMemo(() => {
    const isChosen = (position: number) => {
      const { day } = activeCells[position]!;
      return holdsDateRange(heldDate, 'created', day, day);
    };
    return {
      labels: activeCells.map((cell) => `Set the created date filter to ${cell.day}`),
      isChosen,
      reset,
      onChoose: (position: number) => {
        const { day } = activeCells[position]!;
        addToFilter((filter) => toggleDateRange(filter, 'created', day, day));
      },
    };
  }, [activeCells, addToFilter, heldDate, reset]);

  const plotOptions = useCallback(
    (palette: ChartPalette): Plot.PlotOptions => {
      const labels = monthLabelsByWeek(cells);
      const largestDay = Math.max(1, ...cells.map((cell) => cell.noteCount));
      return {
        marginLeft: 36,
        marginTop: 24,
        marginBottom: 4,
        padding: 0,
        x: { axis: 'top', label: null, tickSize: 0, ticks: [...labels.keys()], tickFormat: (week: number) => labels.get(week) ?? '' },
        y: { label: null, tickSize: 0, ticks: LABELLED_WEEKDAYS, tickFormat: (weekday: number) => WEEKDAY_LABELS[weekday] ?? '' },
        opacity: { domain: [0, largestDay], range: HEATMAP_OPACITY_RANGE },
        marks: [
          Plot.cell(cells, { x: 'week', y: 'weekday', fill: palette.grid, inset: 1 }),
          Plot.cell(activeCells, { x: 'week', y: 'weekday', fill: palette.series[0], fillOpacity: 'noteCount', inset: 1, className: CHART_CHOICE_CLASS }),
        ],
      };
    },
    [cells, activeCells],
  );

  if (year === undefined) {
    return null;
  }
  const yearPicker = (
    <label className="heatmap-year">
      Year
      <select value={year} onChange={(event) => setChosenYear(Number(event.target.value))}>
        {years.map((candidate) => (
          <option key={candidate} value={candidate}>
            {candidate}
          </option>
        ))}
      </select>
    </label>
  );
  const busiestDayCount = Math.max(1, ...cells.map((cell) => cell.noteCount));
  const controls = (
    <>
      {yearPicker}
      <HeatmapLegend busiestDayCount={busiestDayCount} />
    </>
  );
  return (
    <Chart
      title={`Notes created per day in ${year}`}
      description={describeHeatmap(cells, year)}
      table={{ columns: ['Day', 'Notes'], rows: activeCells.map((cell) => [cell.day, cell.noteCount]) }}
      plotOptions={plotOptions}
      heightPx={HEATMAP_HEIGHT_PX}
      choices={choices}
      controls={controls}
    />
  );
}

interface NoteListProps {
  title: string;
  /** What order the list is in, under the title. */
  order: string;
  notes: readonly (DatedNote | CreatedNote)[];
  emptyText: string;
}

function NoteList({ title, order, notes, emptyText }: NoteListProps) {
  const setOpenNotePath = useAppStore((state) => state.setOpenNotePath);
  const headingId = `note-list-${title.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 id={headingId}>{title}</h2>
      <p className="hint">{order}</p>
      {notes.length === 0 ? (
        <p>{emptyText}</p>
      ) : (
        <ol className="dated-notes">
          {notes.map((note) => (
            <li key={note.path}>
              <button type="button" className="link-button" title={note.path} onClick={() => setOpenNotePath(note.path)}>
                {note.title}
              </button>
              <span className="dated-note-date">
                {formatUtcDate(note.timeMs)}
                {'isFileDate' in note && note.isFileDate && ' (file date)'}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/**
 * When the filtered notes were created and modified (V2). Created charts use reliable dates
 * only unless the file-dates toggle is on, and never present a file date as one (F9).
 */
export function Time() {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const includeFileDates = useAppStore((state) => state.filter.includeFileDates);
  const matched = useMatchedNotes();
  const summary = filterEngine.aggregate('timeSummary', matched);
  const noReliableText = includeFileDates ? 'No matching note has a created date.' : 'No matching note has a reliable created date.';

  if (summary.noteCount === 0) {
    return <p>No notes match the filter.</p>;
  }
  return (
    <>
      <CoveragePanel reliableCount={summary.reliableCreatedCount} noteCount={summary.noteCount} />
      {summary.sharedFileTime && <SharedFileTimeWarning shared={summary.sharedFileTime} noteCount={summary.noteCount} />}
      <CreatedChart createdByMonth={summary.createdByMonth} includeFileDates={includeFileDates} />
      <ActivityHeatmap createdByDay={summary.createdByDay} />
      <ModifiedChart modifiedByMonth={summary.modifiedByMonth} matchedNoteCount={summary.noteCount} hasSharedFileTime={summary.sharedFileTime !== null} />
      <div className="time-lists">
        <NoteList
          title="Oldest notes"
          order="Earliest created first"
          notes={includeFileDates ? summary.oldest.withFileDates : summary.oldest.reliable}
          emptyText={noReliableText}
        />
        <NoteList
          title="Newest notes"
          order="Latest created first"
          notes={includeFileDates ? summary.newest.withFileDates : summary.newest.reliable}
          emptyText={noReliableText}
        />
        <NoteList title="Stalest notes" order="Least recently modified first" notes={summary.stalest} emptyText="No matching note has a modified date." />
      </div>
    </>
  );
}
