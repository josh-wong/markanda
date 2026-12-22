import * as Plot from '@observablehq/plot';
import { useCallback, useMemo, useState } from 'react';
import { useAppStore } from '../appStore';
import { holdsFolder, toggleFolder } from '../filtering/filterEdits';
import { clearFacet } from '../filtering/filterChips';
import type { FolderCount } from '../filtering/filterEngine';
import { formatBytes, formatCount } from '../formatting/formatNumbers';
import { useMatchedNotes } from '../useMatchedNotes';
import { Chart, CHART_CHOICE_CLASS } from './Chart';
import type { ChartPalette } from './chartPalette';
import { ShowMore } from './ShowMore';
import { TreeRow } from './TreeRow';
import { useAddToFilter } from './useAddToFilter';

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
 * Siblings come back largest first at every level.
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
  sortLargestFirst(roots);
  return roots;
}

/** Orders every level by note count, largest first, so a tree reads like the chart above it. */
function sortLargestFirst(nodes: FolderNode[]): void {
  nodes.sort((first, second) => second.noteCount - first.noteCount);
  for (const node of nodes) sortLargestFirst(node.children);
}

/** Why no folder is listed: no matching notes, or matching notes that all sit in the root. */
function describeNoFolders(matchedCount: number): string {
  return matchedCount === 0 ? 'No notes match the filter.' : 'No matching note sits in a folder. Notes in the root are not counted.';
}

/** Says what the chart shows. Returns an empty string for no folders, which draw no chart. */
function describeTopFolders(topFolders: FolderCount[]): string {
  const largest = topFolders[0];
  if (!largest) {
    return '';
  }
  return `${largest.folder} holds the most notes, ${largest.noteCount.toLocaleString('en')}, of ${topFolders.length} top-level ${topFolders.length === 1 ? 'folder' : 'folders'} shown.`;
}

function TopFoldersChart({ folderCounts, matchedCount }: { folderCounts: FolderCount[]; matchedCount: number }) {
  const addToFilter = useAddToFilter();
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
        Plot.barX(topFolders, { x: 'noteCount', y: 'folder', sort: { y: '-x' }, fill: palette.series[0], className: CHART_CHOICE_CLASS }),
      ],
    }),
    [topFolders],
  );

  const heldFolders = useAppStore((state) => state.filter.folders);
  const choices = useMemo(() => {
    const isChosen = (position: number) => heldFolders.includes(topFolders[position]!.folder);
    return {
      labels: topFolders.map(({ folder }) => `Add folder ${folder} to the filter`),
      isChosen,
      reset: heldFolders.length === 0 ? undefined : { label: 'Clear folder filter', onReset: () => addToFilter((filter) => clearFacet(filter, 'folder')) },
      onChoose: (position: number) => addToFilter((filter) => toggleFolder(filter, topFolders[position]!.folder)),
    };
  }, [topFolders, addToFilter, heldFolders]);

  if (topFolders.length === 0) {
    return (
      <section className="panel" aria-labelledby="top-folders-empty-title">
        <h2 id="top-folders-empty-title">Notes per top-level folder</h2>
        <p>{describeNoFolders(matchedCount)}</p>
      </section>
    );
  }

  return (
    <Chart
      title="Notes per top-level folder"
      description={describeTopFolders(topFolders)}
      table={{ columns: ['Folder', 'Notes'], rows: topFolders.map(({ folder, noteCount }) => [folder, noteCount]) }}
      plotOptions={plotOptions}
      choices={choices}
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

/** Mounts the children only while the branch is open, so a collapsed tree stays cheap to rebuild on every filter change. */
function FolderItem({ node, largestCount }: { node: FolderNode; largestCount: number }) {
  const addToFilter = useAddToFilter();
  const isChosen = useAppStore((state) => holdsFolder(state.filter, node.path));
  const [isOpen, setIsOpen] = useState(false);
  return (
    <li>
      <TreeRow
        name={node.name}
        path={node.path}
        noteCount={node.noteCount}
        share={node.noteCount / largestCount}
        choiceLabel={`Add folder ${node.path} to the filter`}
        isChosen={isChosen}
        onChoose={() => addToFilter((filter) => toggleFolder(filter, node.path))}
        branch={node.children.length === 0 ? undefined : { isOpen, onToggle: () => setIsOpen(!isOpen) }}
      />
      {isOpen && <FolderBranch nodes={node.children} largestCount={largestCount} />}
    </li>
  );
}

function FolderBranch({ nodes, largestCount }: { nodes: FolderNode[]; largestCount: number }) {
  return (
    <ul className="folder-tree">
      {nodes.map((node) => (
        <FolderItem key={node.path} node={node} largestCount={largestCount} />
      ))}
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
          <>
            <FolderBranch nodes={folderTree.slice(0, TOP_FOLDER_LIMIT)} largestCount={largestCount} />
            {folderTree.length > TOP_FOLDER_LIMIT && (
              <ShowMore summary={`Show the other ${formatCount(folderTree.length - TOP_FOLDER_LIMIT)} top-level folders`}>
                <FolderBranch nodes={folderTree.slice(TOP_FOLDER_LIMIT)} largestCount={largestCount} />
              </ShowMore>
            )}
          </>
        )}
      </section>
    </>
  );
}
