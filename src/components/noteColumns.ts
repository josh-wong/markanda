import type { NoteRecord } from '../indexing/noteIndex';
import { compareStrings } from '../filtering/filterState';
import { formatBytes, formatCount, formatDate } from '../formatting/formatNumbers';

export interface NoteColumn {
  id: 'title' | 'path' | 'words' | 'size' | 'created' | 'modified' | 'tags';
  label: string;
  isNumeric: boolean;
  /** Plain text for the cell. */
  text: (note: NoteRecord) => string;
  /** Negative, zero or positive like a sort comparator, ascending. */
  compare: (first: NoteRecord, second: NoteRecord) => number;
}

export const NOTE_COLUMNS: readonly NoteColumn[] = [
  { id: 'title', label: 'Title', isNumeric: false, text: (note) => note.title, compare: (a, b) => compareStrings(a.title.toLowerCase(), b.title.toLowerCase()) },
  { id: 'path', label: 'Path', isNumeric: false, text: (note) => note.path, compare: (a, b) => compareStrings(a.path, b.path) },
  { id: 'words', label: 'Words', isNumeric: true, text: (note) => formatCount(note.words), compare: (a, b) => a.words - b.words },
  { id: 'size', label: 'Size', isNumeric: true, text: (note) => formatBytes(note.size), compare: (a, b) => a.size - b.size },
  { id: 'created', label: 'Created', isNumeric: false, text: (note) => formatDate(note.created), compare: (a, b) => a.created - b.created },
  { id: 'modified', label: 'Modified', isNumeric: false, text: (note) => formatDate(note.modified), compare: (a, b) => a.modified - b.modified },
  { id: 'tags', label: 'Tags', isNumeric: false, text: (note) => note.tags.join(', '), compare: (a, b) => compareStrings(a.tags.join(', ').toLowerCase(), b.tags.join(', ').toLowerCase()) },
];

export type NoteColumnId = NoteColumn['id'];

const NOTE_COLUMNS_BY_ID = Object.fromEntries(NOTE_COLUMNS.map((column) => [column.id, column])) as Record<NoteColumnId, NoteColumn>;

export const DEFAULT_NOTE_COLUMN_IDS: readonly NoteColumnId[] = ['title', 'path', 'words', 'modified'];

export interface NoteSort {
  columnId: NoteColumnId;
  direction: 'ascending' | 'descending';
}

/** A new array of the notes in sort order. Ties keep id order, which is path order after a scan. */
export function sortNotes(notes: readonly NoteRecord[], sort: NoteSort): NoteRecord[] {
  const column = NOTE_COLUMNS_BY_ID[sort.columnId];
  const sign = sort.direction === 'ascending' ? 1 : -1;
  return [...notes].sort((first, second) => sign * column.compare(first, second) || first.id - second.id);
}
