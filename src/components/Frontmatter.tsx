import { useVirtualizer } from '@tanstack/react-virtual';
import { useMemo, useRef, useState } from 'react';
import { useAppStore } from '../appStore';
import { addFrontmatterPresence, holdsFrontmatterValue, toggleFrontmatterValue } from '../filtering/filterEdits';
import {
  hasMostlyUniqueValues,
  type FrontmatterKeyStats,
  type FrontmatterSummary,
} from '../filtering/frontmatterKeyStats';
import { formatCount } from '../formatting/formatNumbers';
import { describeScalar, scalarKey } from '../indexing/frontmatterValues';
import { useMatchedNotes } from '../useMatchedNotes';
import { useAddToFilter } from './useAddToFilter';

const ROW_HEIGHT_PX = 56;
const HEADER_HEIGHT_PX = 40;
const OVERSCAN_ROWS = 10;
const SHOWN_VALUE_LIMIT = 20;
const KEY_TABLE_COLUMNS = 'minmax(0, 1fr) 4rem 6rem';

/** Whole percent of the notes, never 0 for a key some note has or 100 for a key some note lacks. */
export function coveragePercent(noteCount: number, matchedCount: number): number {
  if (matchedCount === 0 || noteCount === 0) {
    return 0;
  }
  const percent = Math.round((noteCount / matchedCount) * 100);
  if (noteCount < matchedCount) {
    return Math.min(Math.max(percent, 1), 99);
  }
  return percent;
}

/** The badges for one key, such as '2 variant keys'. Empty for a key with nothing to report. */
export function flagsOf(stats: FrontmatterKeyStats, variantGroups: readonly string[][]): string[] {
  const flags: string[] = [];
  const variantGroup = variantGroups.find((group) => group.includes(stats.key));
  if (variantGroup) {
    const variantCount = variantGroup.length - 1;
    flags.push(`${variantCount} variant ${variantCount === 1 ? 'key' : 'keys'}`);
  }
  if (stats.dateFormats.length > 1) {
    flags.push(`${stats.dateFormats.length} date formats`);
  }
  return flags;
}

function VariantNotice({ variantGroups, keysByName }: { variantGroups: string[][]; keysByName: Map<string, FrontmatterKeyStats> }) {
  const filter = useAppStore((state) => state.filter);
  const setFilter = useAppStore((state) => state.setFilter);
  return (
    <section className="callout" aria-labelledby="variant-notice-title">
      <h2 id="variant-notice-title">Possible duplicate keys</h2>
      <p>
        These keys differ only by letter case or a trailing s, so they may be one field written more than one way. They are reported
        here, not merged.
      </p>
      <ul>
        {variantGroups.map((group) => (
          <li key={group.join('\0')}>
            {group.map((key, position) => (
              <span key={key}>
                {position > 0 && ', '}
                <code>{key}</code> ({formatCount(keysByName.get(key)?.noteCount ?? 0)})
                <button type="button" className="link-button" onClick={() => setFilter(addFrontmatterPresence(filter, key, 'exists'), 'chart')}>
                  Show notes with <code>{key}</code>
                </button>
              </span>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

interface KeyTableProps {
  summary: FrontmatterSummary;
  matchedCount: number;
  selectedKey: string;
  onSelectKey: (key: string) => void;
}

function KeyTable({ summary, matchedCount, selectedKey, onSelectKey }: KeyTableProps) {
  const scrollBoxRef = useRef<HTMLDivElement>(null);
  // TanStack Virtual returns unmemoisable functions; this component only passes them to its own elements.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: summary.keys.length,
    scrollMargin: HEADER_HEIGHT_PX,
    getScrollElement: () => scrollBoxRef.current,
    estimateSize: () => ROW_HEIGHT_PX,
    overscan: OVERSCAN_ROWS,
  });

  return (
    <div ref={scrollBoxRef} role="table" aria-label="Frontmatter keys" aria-rowcount={summary.keys.length + 1} className="notes-table notes-scroll" tabIndex={0}>
      <div role="row" aria-rowindex={1} className="notes-row notes-header" style={{ gridTemplateColumns: KEY_TABLE_COLUMNS, height: HEADER_HEIGHT_PX }}>
        <div role="columnheader">Key</div>
        <div role="columnheader" className="numeric-cell">Notes</div>
        <div role="columnheader">Coverage</div>
      </div>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const stats = summary.keys[virtualRow.index]!;
          const percent = coveragePercent(stats.noteCount, matchedCount);
          const flags = flagsOf(stats, summary.variantGroups);
          const keyMeta = [stats.type, ...flags].join(' · ');
          return (
            <div
              key={stats.key}
              role="row"
              aria-rowindex={virtualRow.index + 2}
              aria-current={stats.key === selectedKey ? 'true' : undefined}
              className={stats.key === selectedKey ? 'notes-row is-selected' : 'notes-row'}
              style={{ gridTemplateColumns: KEY_TABLE_COLUMNS, transform: `translateY(${virtualRow.start - HEADER_HEIGHT_PX}px)`, height: ROW_HEIGHT_PX }}
            >
              <div role="cell" title={`${stats.key}: ${keyMeta}`}>
                <button type="button" className="link-button key-cell-button" aria-label={stats.key} onClick={() => onSelectKey(stats.key)}>
                  <span className="key-name">{stats.key}</span>
                  <span className="key-meta">{keyMeta}</span>
                </button>
              </div>
              <div role="cell" className="numeric-cell">{formatCount(stats.noteCount)}</div>
              <div role="cell" className="coverage-cell">
                <span className="folder-bar" aria-hidden="true">
                  <span style={{ width: `${percent}%` }} />
                </span>
                {percent}%
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function KeyDetail({ stats, matchedCount }: { stats: FrontmatterKeyStats; matchedCount: number }) {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const addToFilter = useAddToFilter();
  const filter = useAppStore((state) => state.filter);
  const matched = useMatchedNotes();
  const missingCount = matchedCount - stats.noteCount;
  const hasListedValues = stats.distinctValueCount > 0 && !hasMostlyUniqueValues(stats);
  const valueCounts = useMemo(
    () => (hasListedValues ? filterEngine.frontmatterValueCounts(stats.key, matched) : []),
    [filterEngine, matched, stats.key, hasListedValues],
  );
  const largestCount = valueCounts[0]?.noteCount ?? 1;

  return (
    <section className="panel key-detail" aria-labelledby="key-detail-title">
      <h2 id="key-detail-title">{stats.key}</h2>
      <p className="hint">
        {stats.type}, used in {formatCount(stats.noteCount)} of {formatCount(matchedCount)} notes ({coveragePercent(stats.noteCount, matchedCount)}%)
      </p>
      <h3>Values</h3>
      {hasListedValues ? (
        <ul className="value-bars">
          {valueCounts.slice(0, SHOWN_VALUE_LIMIT).map(({ value, noteCount }) => {
            const isChosen = holdsFrontmatterValue(filter, stats.key, value);
            return (
              <li key={scalarKey(value)}>
                <button
                  type="button"
                  className="link-button value-name"
                  title={describeScalar(value)}
                  aria-label={`Add ${stats.key} ${describeScalar(value)} to the filter`}
                  aria-pressed={isChosen}
                  onClick={() => addToFilter((current) => toggleFrontmatterValue(current, stats.key, value))}
                >
                  {describeScalar(value)}
                </button>
                <span className="folder-bar" aria-hidden="true">
                  <span style={{ width: `${(noteCount / largestCount) * 100}%` }} />
                </span>
                <span className="folder-count">{formatCount(noteCount)}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>{describeUnlistedValues(stats)}</p>
      )}
      {valueCounts.length > SHOWN_VALUE_LIMIT && <p className="hint">and {formatCount(valueCounts.length - SHOWN_VALUE_LIMIT)} more values</p>}
      {stats.dateFormats.length > 1 && (
        <>
          <h3>Date formats</h3>
          <ul>
            {stats.dateFormats.map(({ label, noteCount }) => (
              <li key={label}>
                {label}: {formatCount(noteCount)} {noteCount === 1 ? 'note' : 'notes'}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="detail-actions">
        <button type="button" disabled={missingCount === 0} onClick={() => addToFilter((current) => addFrontmatterPresence(current, stats.key, 'exists'))}>
          Show only notes with it
        </button>
        <button type="button" disabled={missingCount === 0} onClick={() => addToFilter((current) => addFrontmatterPresence(current, stats.key, 'missing'))}>
          Show {formatCount(missingCount)} {missingCount === 1 ? 'note' : 'notes'} without it
        </button>
      </div>
    </section>
  );
}

/** Why a key lists no values: almost all of them differ, or the key holds only objects or nothing. */
function describeUnlistedValues(stats: FrontmatterKeyStats): string {
  if (stats.distinctValueCount === 0) {
    return stats.type === 'empty' ? 'Every value is empty.' : 'Values of this type are not listed.';
  }
  return `${formatCount(stats.distinctValueCount)} different values, almost one per note`;
}

/** Every frontmatter key in the filtered notes with its coverage and type, and the values of the selected key. */
export function Frontmatter() {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const matched = useMatchedNotes();
  const summary = filterEngine.aggregate('frontmatterSummary', matched);
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const keysByName = useMemo(() => new Map(summary.keys.map((stats) => [stats.key, stats])), [summary]);
  // A filter or rescan can remove the chosen key, and the table then falls back to the most used one.
  const chosen = chosenKey === null ? undefined : keysByName.get(chosenKey);
  const selected = chosen ?? summary.keys[0];
  const chosenKeyWasDropped = chosenKey !== null && chosen === undefined;

  if (!selected) {
    return <p>{matched.ids.size === 0 ? 'No notes match the filter.' : 'No matching note has readable YAML frontmatter.'}</p>;
  }
  return (
    <>
      {summary.variantGroups.length > 0 && <VariantNotice variantGroups={summary.variantGroups} keysByName={keysByName} />}
      {chosenKeyWasDropped && selected && (
        <p className="hint">No note in the current filter has "{chosenKey}", so its details are hidden. Showing "{selected.key}" instead.</p>
      )}
      <div className="frontmatter-container">
        <div className="frontmatter-layout">
          <section className="panel" aria-labelledby="key-table-title">
            <h2 id="key-table-title">Frontmatter keys</h2>
            <p className="hint">
              Across the {formatCount(matched.ids.size)} notes in the current filter. Select a key to see its values.
            </p>
            <KeyTable summary={summary} matchedCount={matched.ids.size} selectedKey={selected.key} onSelectKey={setChosenKey} />
          </section>
          <KeyDetail stats={selected} matchedCount={matched.ids.size} />
        </div>
      </div>
    </>
  );
}
