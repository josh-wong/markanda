import * as Plot from '@observablehq/plot';
import { useCallback, useMemo } from 'react';
import { useAppStore } from '../appStore';
import type { FolderCount } from '../filtering/filterEngine';
import { formatBytes, formatCount } from '../formatting/formatNumbers';
import { useMatchedNotes } from '../useMatchedNotes';
import { Chart } from './Chart';
import type { ChartPalette } from './chartPalette';

const WORDS_PER_MINUTE = 238;
const TOP_FOLDER_LIMIT = 10;
const MAX_COUNT_TICKS = 8;

interface FolderNode {
  name: string;
  path: string;
  noteCount: number;
  children: FolderNode[];
}

/**
 * Nests the flat folder counts, which arrive in path order, so a parent is always seen before its children.
 * Returns no nodes for no folders.
 */
export function buildFolderTree(folderCounts: readonly FolderCount[]): FolderNode[] {
  const roots: FolderNode[] = [];
  const nodesByPath = new Map<string, FolderNode>();
  for (const { folder, noteCount } of folderCounts) {
    const lastSlash = folder.lastIndexOf('/');
    const node: FolderNode = { name: folder.slice(lastSlash + 1), path: folder, noteCount, children: [] };
    nodesByPath.set(folder, node);
    const siblings = lastSlash === -1 ? roots : nodesByPath.get(folder.slice(0, lastSlash))?.children;
    siblings?.push(node);
  }
  return roots;
}

/** Why no folder is listed: no matching notes, or matching notes that all sit in the root. */
function describeNoFolders(matchedCount: number): string {
  return matchedCount === 0 ? 'No notes match the filter.' : 'No matching note sits in a folder. Notes in the root are not counted.';
}

/** Says what the chart shows, or why it is empty. */
function describeTopFolders(topFolders: FolderCount[], matchedCount: number): string {
  const largest = topFolders[0];
  if (largest) {
    return `${largest.folder} holds the most notes, ${largest.noteCount.toLocaleString('en')}, of ${topFolders.length} top-level ${topFolders.length === 1 ? 'folder' : 'folders'} shown.`;
  }
  return describeNoFolders(matchedCount);
}

function TopFoldersChart({ folderCounts, matchedCount }: { folderCounts: FolderCount[]; matchedCount: number }) {
  const topFolders = useMemo(
    () =>
      folderCounts
        .filter(({ folder }) => !folder.includes('/'))
        .sort((first, second) => second.noteCount - first.noteCount)
        .slice(0, TOP_FOLDER_LIMIT),
    [folderCounts],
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

  return (
    <Chart
      title="Notes per top-level folder"
      description={describeTopFolders(topFolders, matchedCount)}
      table={{ columns: ['Folder', 'Notes'], rows: topFolders.map(({ folder, noteCount }) => [folder, noteCount]) }}
      plotOptions={plotOptions}
    />
  );
}

function StatCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <section className="stat-card">
      <h2>{label}</h2>
      <p className="stat-value">{value}</p>
      <p className="stat-detail">{detail}</p>
    </section>
  );
}

function FolderBranch({ nodes, largestCount }: { nodes: FolderNode[]; largestCount: number }) {
  return (
    <ul className="folder-tree">
      {nodes.map((node) => {
        const row = (
          <span className="folder-row">
            <span className="folder-name-cell" title={node.name}>{node.name}</span>
            <span className="folder-bar" aria-hidden="true">
              <span style={{ width: `${(node.noteCount / largestCount) * 100}%` }} />
            </span>
            <span className="folder-count">{formatCount(node.noteCount)}</span>
          </span>
        );
        return (
          <li key={node.path}>
            {node.children.length === 0 ? (
              row
            ) : (
              <details>
                <summary>{row}</summary>
                <FolderBranch nodes={node.children} largestCount={largestCount} />
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The line under the median card. Notes with no words, or none read, have no reading time to report. */
function describeMedianNote(noteCount: number, readNoteCount: number, medianWords: number, minutesToRead: number): string {
  if (noteCount === 0) {
    return 'No notes match';
  }
  if (readNoteCount === 0) {
    return 'No matching note was read';
  }
  if (medianWords === 0) {
    return 'The median note is empty';
  }
  return `about ${minutesToRead} ${minutesToRead === 1 ? 'minute' : 'minutes'} to read`;
}

/** Totals for the filtered notes, and a tree of notes per folder. */
export function Overview() {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const folderTotal = useAppStore((state) => state.scan.noteIndex.noteCount);
  const matched = useMatchedNotes();
  const totals = filterEngine.aggregate('overviewTotals', matched);
  const folderCounts = filterEngine.aggregate('folderCounts', matched);
  const folderTree = useMemo(() => buildFolderTree(folderCounts), [folderCounts]);
  const largestCount = Math.max(1, ...folderTree.map((node) => node.noteCount));
  const minutesToRead = Math.max(1, Math.round(totals.medianWords / WORDS_PER_MINUTE));

  return (
    <>
      <div className="stat-cards">
        <StatCard label="Notes" value={formatCount(totals.noteCount)} detail={`of ${formatCount(folderTotal)} in the folder`} />
        <StatCard label="Words" value={formatCount(totals.totalWords)} detail={`${formatCount(totals.meanWords)} per note on average`} />
        <StatCard
          label="Median note"
          value={`${formatCount(totals.medianWords)} words`}
          detail={describeMedianNote(totals.noteCount, totals.readNoteCount, totals.medianWords, minutesToRead)}
        />
        <StatCard
          label="Size on disk"
          value={formatBytes(totals.totalBytes)}
          detail={`${formatBytes(totals.noteCount === 0 ? 0 : totals.totalBytes / totals.noteCount)} per note on average`}
        />
      </div>
      <TopFoldersChart folderCounts={folderCounts} matchedCount={totals.noteCount} />
      <section className="panel">
        <h2>Folder tree</h2>
        {folderTree.length === 0 ? (
          <p>{describeNoFolders(totals.noteCount)}</p>
        ) : (
          <FolderBranch nodes={folderTree} largestCount={largestCount} />
        )}
      </section>
    </>
  );
}
