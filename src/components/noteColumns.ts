import type { NoteRecord } from '../indexing/noteIndex';
import { compareStrings } from '../filtering/filterState';
import { formatBytes, formatCount, formatDate, formatUtcDate } from '../formatting/formatNumbers';

export interface NoteColumn {
  id: 'title' | 'path' | 'words' | 'size' | 'created' | 'modified' | 'tags';
  label: string;
  isNumeric: boolean;
  /** Plain text for the cell. */
  text: (note: NoteRecord) => string;
  /** The cell in a CSV export: raw numbers and ISO dates, and an empty string where the value is unknown or was never read. */
  csvText: (note: NoteRecord) => string;
  /** Negative, zero or positive like a sort comparator, ascending. */
  compare: (first: NoteRecord, second: NoteRecord) => number;
  /** Notes with no value in this column sort after the rest in both directions. */
  hasNoValue?: (note: NoteRecord) => boolean;
}

/** A created date is reliable only from frontmatter or the file name; a file date is not (F9). */
function hasReliableCreated(note: NoteRecord): boolean {
  return note.createdSource !== 'mtime';
}

/** Oversized and unreadable notes are stored with zero counts that are not real. */
export function wasRead(note: NoteRecord): boolean {
  return !note.oversized && note.readError === undefined;
}

/** The ISO 8601 text of a timestamp, or null when it is not a valid date, which `toISOString` would throw on. */
export function toIsoOrNull(timeMs: number): string | null {
  const date = new Date(timeMs);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export const NOTE_COLUMNS: readonly NoteColumn[] = [
  { id: 'title', label: 'Title', isNumeric: false, text: (note) => note.title, csvText: (note) => note.title, compare: (a, b) => compareStrings(a.title.toLowerCase(), b.title.toLowerCase()) },
  { id: 'path', label: 'Path', isNumeric: false, text: (note) => note.path, csvText: (note) => note.path, compare: (a, b) => compareStrings(a.path, b.path) },
  { id: 'words', label: 'Words', isNumeric: true, text: (note) => (wasRead(note) ? formatCount(note.words) : 'Not read'), csvText: (note) => (wasRead(note) ? String(note.words) : ''), compare: (a, b) => a.words - b.words, hasNoValue: (note) => !wasRead(note) },
  { id: 'size', label: 'Size', isNumeric: true, text: (note) => formatBytes(note.size), csvText: (note) => String(note.size), compare: (a, b) => a.size - b.size },
  { id: 'created', label: 'Created', isNumeric: false, text: (note) => (hasReliableCreated(note) ? formatUtcDate(note.created) : 'Unknown'), csvText: (note) => (hasReliableCreated(note) ? (toIsoOrNull(note.created) ?? '') : ''), compare: (a, b) => a.created - b.created, hasNoValue: (note) => !hasReliableCreated(note) },
  { id: 'modified', label: 'Modified', isNumeric: false, text: (note) => formatDate(note.modified), csvText: (note) => toIsoOrNull(note.modified) ?? '', compare: (a, b) => a.modified - b.modified },
  { id: 'tags', label: 'Tags', isNumeric: false, text: (note) => note.tags.join(', '), csvText: (note) => note.tags.join(', '), compare: (a, b) => compareStrings(a.tags.join(', ').toLowerCase(), b.tags.join(', ').toLowerCase()), hasNoValue: (note) => note.tags.length === 0 },
];

export type NoteColumnId = NoteColumn['id'];

const NOTE_COLUMNS_BY_ID = Object.fromEntries(NOTE_COLUMNS.map((column) => [column.id, column])) as Record<NoteColumnId, NoteColumn>;

export const DEFAULT_NOTE_COLUMN_IDS: readonly NoteColumnId[] = ['title', 'path', 'words', 'modified'];

export interface NoteSort {
  columnId: NoteColumnId;
  direction: 'ascending' | 'descending';
}

/** A new array of the notes in sort order. Notes with no value in the column come last, and ties keep id order, which is path order after a scan. */
export function sortNotes(notes: readonly NoteRecord[], sort: NoteSort): NoteRecord[] {
  const column = NOTE_COLUMNS_BY_ID[sort.columnId];
  const sign = sort.direction === 'ascending' ? 1 : -1;
  const hasNoValue = column.hasNoValue ?? (() => false);
  return [...notes].sort((first, second) => {
    const missingOrder = Number(hasNoValue(first)) - Number(hasNoValue(second));
    if (missingOrder !== 0) {
      return missingOrder;
    }
    return sign * column.compare(first, second) || first.id - second.id;
  });
}
