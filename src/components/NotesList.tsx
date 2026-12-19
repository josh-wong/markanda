import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useMemo, useRef, useState } from 'react';
import { track } from '../analytics';
import { useAppStore } from '../appStore';
import { downloadText, notesToCsv, notesToJson } from '../export/exportNotes';
import { useMatchedNotes } from '../useMatchedNotes';
import {
  DEFAULT_NOTE_COLUMN_IDS,
  NOTE_COLUMNS,
  sortNotes,
  type NoteColumnId,
  type NoteSort,
} from './noteColumns';

// The header row is as tall as a body row and sits above the virtual rows inside the scroll box.
const ROW_HEIGHT_PX = 36;
const OVERSCAN_ROWS = 10;

/** A sortable table of the filtered notes. Only the rows in view are in the page. */
export function NotesList() {
  const noteIndex = useAppStore((state) => state.scan.noteIndex);
  const setOpenNotePath = useAppStore((state) => state.setOpenNotePath);
  const matched = useMatchedNotes();
  const filter = useAppStore((state) => state.filter);
  const openedFolderName = useAppStore((state) => state.openedFolder?.source.rootName);
  const [sort, setSort] = useState<NoteSort>({ columnId: 'path', direction: 'ascending' });
  const [shownColumnIds, setShownColumnIds] = useState<readonly NoteColumnId[]>(DEFAULT_NOTE_COLUMN_IDS);
  const scrollBoxRef = useRef<HTMLDivElement>(null);

  const sortedNotes = useMemo(() => {
    const matchedNotes = Array.from(matched.ids.toArray(), (id) => noteIndex.notes[id]!);
    return sortNotes(matchedNotes, sort);
  }, [noteIndex, matched, sort]);
  useEffect(() => {
    // A new order or filter starts at the top. New scan batches must not, or the list snaps back while it parses.
    scrollBoxRef.current?.scrollTo({ top: 0 });
  }, [sort, filter]);
  const shownColumns = NOTE_COLUMNS.filter((column) => shownColumnIds.includes(column.id));
  const gridTemplate = shownColumns.map((column) => (column.isNumeric ? '6rem' : 'minmax(8rem, 1fr)')).join(' ');

  // TanStack Virtual returns unmemoisable functions; this component only passes them to its own elements.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: sortedNotes.length,
    scrollMargin: ROW_HEIGHT_PX,
    getScrollElement: () => scrollBoxRef.current,
    estimateSize: () => ROW_HEIGHT_PX,
    overscan: OVERSCAN_ROWS,
  });

  function exportAs(format: 'csv' | 'json') {
    const folderName = openedFolderName || 'notes';
    if (format === 'csv') {
      // The byte order mark makes Excel read the file as UTF-8.
      downloadText(`${folderName}-notes.csv`, 'text/csv', `\uFEFF${notesToCsv(sortedNotes, NOTE_COLUMNS)}`);
      track({ name: 'feature_used', feature: 'export_csv' });
    } else {
      downloadText(`${folderName}-notes.json`, 'application/json', notesToJson(sortedNotes, folderName));
      track({ name: 'feature_used', feature: 'export_json' });
    }
  }

  function sortBy(columnId: NoteColumnId) {
    setSort((current) => ({
      columnId,
      direction: current.columnId === columnId && current.direction === 'ascending' ? 'descending' : 'ascending',
    }));
  }

  function toggleColumn(columnId: NoteColumnId, isShown: boolean) {
    setShownColumnIds((current) => (isShown ? [...current, columnId] : current.filter((id) => id !== columnId)));
  }

  return (
    <section className="notes-list">
      <fieldset className="column-picker">
        <legend>Columns</legend>
        {NOTE_COLUMNS.map((column) => (
          <label key={column.id}>
            <input
              type="checkbox"
              title={sort.columnId === column.id ? 'Sort by another column to hide this one' : undefined}
              checked={shownColumnIds.includes(column.id)}
              // A table with no column has nothing to open a note from, and a hidden sort column leaves the order unexplained.
              disabled={(shownColumnIds.length === 1 && shownColumnIds.includes(column.id)) || sort.columnId === column.id}
              onChange={(event) => toggleColumn(column.id, event.target.checked)}
            />
            {column.label}
          </label>
        ))}
      </fieldset>
      <p role="status">
        {sortedNotes.length.toLocaleString('en')} {sortedNotes.length === 1 ? 'note matches' : 'notes match'} the filter.
      </p>
      <p>
        <button type="button" onClick={() => exportAs('csv')}>
          Export CSV
        </button>{' '}
        <button type="button" onClick={() => exportAs('json')}>
          Export JSON
        </button>
      </p>
      <div ref={scrollBoxRef} role="table" aria-label="Notes" aria-rowcount={sortedNotes.length + 1} className="notes-table notes-scroll" tabIndex={0}>
        <div role="row" aria-rowindex={1} className="notes-row notes-header" style={{ gridTemplateColumns: gridTemplate, height: ROW_HEIGHT_PX }}>
          {shownColumns.map((column) => (
            <div
              key={column.id}
              role="columnheader"
              aria-sort={sort.columnId === column.id ? sort.direction : undefined}
              className={column.isNumeric ? 'numeric-cell' : undefined}
            >
              <button type="button" onClick={() => sortBy(column.id)}>
                {column.label}
                {sort.columnId === column.id && <span aria-hidden="true">{sort.direction === 'ascending' ? ' ▲' : ' ▼'}</span>}
              </button>
            </div>
          ))}
        </div>
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const note = sortedNotes[virtualRow.index]!;
            return (
              <div
                key={note.path}
                role="row"
                aria-rowindex={virtualRow.index + 2}
                className="notes-row"
                style={{ gridTemplateColumns: gridTemplate, transform: `translateY(${virtualRow.start - ROW_HEIGHT_PX}px)`, height: ROW_HEIGHT_PX }}
              >
                {shownColumns.map((column, columnPosition) => (
                  <div key={column.id} role="cell" className={column.isNumeric ? 'numeric-cell' : undefined}>
                    {columnPosition === 0 ? (
                      <button type="button" className="link-button" onClick={() => setOpenNotePath(note.path)}>
                        {column.text(note)}
                      </button>
                    ) : (
                      column.text(note)
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
