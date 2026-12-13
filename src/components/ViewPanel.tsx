import * as Plot from '@observablehq/plot';
import { useCallback, useMemo } from 'react';
import { useAppStore } from '../appStore';
import type { TabName } from '../tabs';
import { useMatchedNotes } from '../useMatchedNotes';
import { Chart } from './Chart';
import type { ChartPalette } from './chartPalette';

const TOP_FOLDER_LIMIT = 10;
const MAX_COUNT_TICKS = 8;

/** Says what the chart shows, or why it is empty: no matching notes, or matching notes that all sit in the root. */
function describeTopFolders(topFolders: { folder: string; noteCount: number }[], matchedCount: number): string {
  const largest = topFolders[0];
  if (largest) {
    return `${largest.folder} holds the most notes, ${largest.noteCount.toLocaleString('en')}, of ${topFolders.length} top-level ${topFolders.length === 1 ? 'folder' : 'folders'} shown.`;
  }
  return matchedCount === 0 ? 'No notes match the filter.' : 'No matching note sits in a folder. Notes in the root are not counted.';
}

/**
 * Notes per top-level folder. It exercises the filter, the engine and the chart together
 * until the Overview view replaces it.
 */
function SampleChart() {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const matched = useMatchedNotes();
  const topFolders = useMemo(
    () =>
      filterEngine
        .aggregate('folderCounts', matched)
        .filter(({ folder }) => !folder.includes('/'))
        .sort((first, second) => second.noteCount - first.noteCount)
        .slice(0, TOP_FOLDER_LIMIT),
    [filterEngine, matched],
  );

  const plotOptions = useCallback(
    (palette: ChartPalette): Plot.PlotOptions => ({
      marginLeft: 120,
      // Plot picks ticks like 0.1 for a handful of whole notes, so never ask for more ticks than notes.
      x: { label: 'Notes', grid: true, ticks: Math.min(topFolders[0]?.noteCount ?? 1, MAX_COUNT_TICKS) },
      y: { label: null },
      marks: [
        Plot.ruleX([0], { stroke: palette.grid }),
        Plot.barX(topFolders, { x: 'noteCount', y: 'folder', sort: { y: '-x' }, fill: palette.series[0] }),
      ],
    }),
    [topFolders],
  );

  const description = describeTopFolders(topFolders, matched.ids.size);

  return (
    <Chart
      title="Notes per top-level folder"
      description={description}
      table={{ columns: ['Folder', 'Notes'], rows: topFolders.map(({ folder, noteCount }) => [folder, noteCount]) }}
      plotOptions={plotOptions}
    />
  );
}

/** Renders only the active tab, so a tab nobody opened costs nothing. */
export function ViewPanel({ tab }: { tab: TabName }) {
  return tab === 'Overview' ? <SampleChart /> : <p>The {tab} view arrives in a later release.</p>;
}
