import { toIsoOrNull, wasRead, type NoteColumn } from '../components/noteColumns';
import type { NoteRecord } from '../indexing/noteIndex';

const REVOKE_DELAY_MS = 1000;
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
    ...notes.map((note) => columns.map((column) => column.csvText(note))),
  ];
  return rows.map((row) => row.map(quoteCsvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * The notes with the numbers that summarise them. Dates are ISO strings, null when invalid, and a created date from a
 * file date is null (F9). Notes that were never read have null words and stay out of `totalWords`.
 */
export function notesToJson(notes: readonly NoteRecord[], folderName: string): string {
  const summary = {
    folder: folderName,
    noteCount: notes.length,
    unreadNoteCount: notes.filter((note) => !wasRead(note)).length,
    totalWords: notes.reduce((sum, note) => sum + (wasRead(note) ? note.words : 0), 0),
    totalSizeBytes: notes.reduce((sum, note) => sum + note.size, 0),
  };
  const exportedNotes = notes.map((note) => ({
    title: note.title,
    path: note.path,
    words: wasRead(note) ? note.words : null,
    sizeBytes: note.size,
    created: note.createdSource === 'mtime' ? null : toIsoOrNull(note.created),
    modified: toIsoOrNull(note.modified),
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
  // Firefox and Safari ignore a click on a link outside the page, and start the download after the click returns.
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
