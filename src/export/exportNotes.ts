import type { NoteColumn } from '../components/noteColumns';
import type { NoteRecord } from '../indexing/noteIndex';

const FORMULA_STARTS = ['=', '+', '-', '@', '\t', '\r'];

/**
 * Prefixes a cell a spreadsheet would read as a formula with an apostrophe, which spreadsheets
 * show as plain text. Returns an empty string for an empty cell.
 */
export function guardCsvCell(cell: string): string {
  return FORMULA_STARTS.some((start) => cell.startsWith(start)) ? `'${cell}` : cell;
}

function quoteCsvCell(cell: string): string {
  const guarded = guardCsvCell(cell);
  return /[",\r\n]/.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded;
}

/** One header row, then one row per note in the order given. An empty list gives only the header row. */
export function notesToCsv(notes: readonly NoteRecord[], columns: readonly NoteColumn[]): string {
  const rows = [
    columns.map((column) => column.label),
    ...notes.map((note) => columns.map((column) => column.text(note))),
  ];
  return rows.map((row) => row.map(quoteCsvCell).join(',')).join('\r\n') + '\r\n';
}

/** The notes with the numbers that summarise them. Dates are ISO strings, and a created date from a file date is null (F9). */
export function notesToJson(notes: readonly NoteRecord[], folderName: string): string {
  const summary = {
    folder: folderName,
    noteCount: notes.length,
    totalWords: notes.reduce((sum, note) => sum + note.words, 0),
    totalSizeBytes: notes.reduce((sum, note) => sum + note.size, 0),
  };
  const exportedNotes = notes.map((note) => ({
    title: note.title,
    path: note.path,
    words: note.words,
    sizeBytes: note.size,
    created: note.createdSource === 'mtime' ? null : new Date(note.created).toISOString(),
    modified: new Date(note.modified).toISOString(),
    tags: note.tags,
  }));
  return JSON.stringify({ summary, notes: exportedNotes }, null, 2);
}

/** Saves the text through a temporary link to a Blob, so nothing is sent anywhere. */
export function downloadText(fileName: string, mimeType: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${mimeType};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
