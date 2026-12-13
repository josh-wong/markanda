import { describe, expect, test } from 'vitest';
import { NoteIndex, type NoteRecord } from '../indexing/noteIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { createUnparsedNote } from '../parsing/parsedNote';
import { NOTE_COLUMNS, sortNotes } from './noteColumns';

function recordsWithWords(wordCounts: Record<string, number>): NoteRecord[] {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch(
    Object.entries(wordCounts).map(([path, words]) => ({
      ...createUnparsedNote({ path, size: 0, lastModified: 0 }, {}),
      words,
    })),
  );
  return [...index.notes];
}

describe('sortNotes', () => {
  const notes = recordsWithWords({ 'a.md': 5, 'b.md': 9, 'c.md': 5 });

  test('sorts ascending by the column and keeps id order for ties', () => {
    expect(sortNotes(notes, { columnId: 'words', direction: 'ascending' }).map((note) => note.path)).toEqual(['a.md', 'c.md', 'b.md']);
  });

  test('sorts descending by the column and keeps id order for ties', () => {
    expect(sortNotes(notes, { columnId: 'words', direction: 'descending' }).map((note) => note.path)).toEqual(['b.md', 'a.md', 'c.md']);
  });

  test('returns an empty list for no notes', () => {
    expect(sortNotes([], { columnId: 'title', direction: 'ascending' })).toEqual([]);
  });
});

describe('the Created column', () => {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch([
    { ...createUnparsedNote({ path: 'file-date.md', size: 0, lastModified: 1 }, {}), created: 1, createdSource: 'mtime' },
    { ...createUnparsedNote({ path: 'late.md', size: 0, lastModified: 0 }, {}), created: 900_000_000_000, createdSource: 'frontmatter' },
    { ...createUnparsedNote({ path: 'early.md', size: 0, lastModified: 0 }, {}), created: 800_000_000_000, createdSource: 'filename' },
  ]);
  const [fileDate, late, early] = index.notes as [NoteRecord, NoteRecord, NoteRecord];
  const createdColumn = NOTE_COLUMNS.find((column) => column.id === 'created')!;

  test('shows Unknown instead of a file date', () => {
    expect(createdColumn.text(fileDate)).toBe('Unknown');
    expect(createdColumn.text(early)).not.toBe('Unknown');
  });

  test('sorts ascending with reliable dates first and file dates last', () => {
    expect(sortNotes(index.notes, { columnId: 'created', direction: 'ascending' }).map((note) => note.path)).toEqual([
      'early.md',
      'late.md',
      'file-date.md',
    ]);
    expect(late.created).toBeGreaterThan(early.created);
  });

  test('sorts descending with reliable dates newest first and file dates still last', () => {
    expect(sortNotes(index.notes, { columnId: 'created', direction: 'descending' }).map((note) => note.path)).toEqual([
      'late.md',
      'early.md',
      'file-date.md',
    ]);
  });
});

describe('Words column for notes that were not read', () => {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch([
    { ...createUnparsedNote({ path: 'empty.md', size: 0, lastModified: 0 }, {}), words: 0 },
    { ...createUnparsedNote({ path: 'big.md', size: 9, lastModified: 0 }, {}), words: 0, oversized: true },
    { ...createUnparsedNote({ path: 'two.md', size: 0, lastModified: 0 }, {}), words: 2 },
  ]);
  const wordsColumn = NOTE_COLUMNS.find((column) => column.id === 'words')!;

  test('shows Not read instead of a zero', () => {
    const [empty, big] = index.notes;
    expect(wordsColumn.text(empty!)).toBe('0');
    expect(wordsColumn.text(big!)).toBe('Not read');
  });

  test('sorts the unread note last in both directions', () => {
    for (const direction of ['ascending', 'descending'] as const) {
      expect(sortNotes(index.notes, { columnId: 'words', direction }).at(-1)?.path).toBe('big.md');
    }
  });
});

describe('Tags column for untagged notes', () => {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch(
    [
      ['untagged.md', []],
      ['tagged.md', ['alpha']],
    ].map(([path, tags]) => ({
      ...createUnparsedNote({ path: path as string, size: 0, lastModified: 0 }, {}),
      tags: tags as string[],
    })),
  );
  const notes = [...index.notes];

  test('keeps untagged notes last when sorting ascending', () => {
    expect(sortNotes(notes, { columnId: 'tags', direction: 'ascending' }).map((note) => note.path)).toEqual(['tagged.md', 'untagged.md']);
  });

  test('keeps untagged notes last when sorting descending', () => {
    expect(sortNotes(notes, { columnId: 'tags', direction: 'descending' }).map((note) => note.path)).toEqual(['tagged.md', 'untagged.md']);
  });
});
