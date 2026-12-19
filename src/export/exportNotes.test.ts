import { describe, expect, it } from 'vitest';
import { NOTE_COLUMNS } from '../components/noteColumns';
import type { NoteRecord } from '../indexing/noteIndex';
import { guardCsvCell, notesToCsv, notesToJson } from './exportNotes';

function note(changes: Partial<NoteRecord>): NoteRecord {
  return {
    id: 0,
    path: 'a.md',
    title: 'A',
    words: 10,
    size: 100,
    created: Date.UTC(2024, 0, 2),
    createdSource: 'frontmatter',
    modified: Date.UTC(2024, 0, 3),
    tags: [],
    oversized: false,
    ...changes,
  } as NoteRecord;
}

describe('guardCsvCell', () => {
  it.each(['=SUM(A1)', '+1', '-1', '@cmd', '\tx'])('prefixes %j with an apostrophe', (cell) => {
    expect(guardCsvCell(cell)).toBe(`'${cell}`);
  });

  it('leaves ordinary text and the empty cell unchanged', () => {
    expect(guardCsvCell('Plain')).toBe('Plain');
    expect(guardCsvCell('')).toBe('');
  });
});

describe('notesToCsv', () => {
  const columns = NOTE_COLUMNS.filter((column) => ['title', 'path'].includes(column.id));

  it('gives only the header row for no notes', () => {
    expect(notesToCsv([], columns)).toBe('Title,Path\r\n');
  });

  it('writes raw numbers and ISO dates, and empty cells for unread or unknown values', () => {
    const rawColumns = NOTE_COLUMNS.filter((column) => ['words', 'size', 'created'].includes(column.id));
    const csv = notesToCsv([note({ words: 1234, size: 2048 }), note({ words: 0, oversized: true, createdSource: 'mtime' })], rawColumns);
    expect(csv).toBe('Words,Size,Created\r\n1234,2048,2024-01-02T00:00:00.000Z\r\n,100,\r\n');
  });

  it('quotes cells with commas and quotes, and guards formulas', () => {
    const csv = notesToCsv([note({ title: '=HYPERLINK("x"),y' })], columns);
    expect(csv).toBe('Title,Path\r\n"\'=HYPERLINK(""x""),y",a.md\r\n');
  });
});

describe('notesToJson', () => {
  it('summarises the notes and nulls a created date taken from a file date', () => {
    const exported = JSON.parse(notesToJson([note({}), note({ id: 1, words: 5, createdSource: 'mtime' })], 'vault'));
    expect(exported.summary).toEqual({ folder: 'vault', noteCount: 2, unreadNoteCount: 0, totalWords: 15, totalSizeBytes: 200 });
    expect(exported.notes[0].created).toBe('2024-01-02T00:00:00.000Z');
    expect(exported.notes[1].created).toBeNull();
  });

  it('gives null words for an unread note and leaves it out of the word total', () => {
    const exported = JSON.parse(notesToJson([note({}), note({ id: 1, words: 0, oversized: true })], 'vault'));
    expect(exported.notes[1].words).toBeNull();
    expect(exported.summary).toMatchObject({ unreadNoteCount: 1, totalWords: 10 });
  });

  it('gives null for a date that is not valid instead of failing the export', () => {
    const exported = JSON.parse(notesToJson([note({ modified: Number.NaN, created: Number.NaN })], 'vault'));
    expect(exported.notes[0]).toMatchObject({ created: null, modified: null });
  });
});
