import { describe, expect, test } from 'vitest';
import { NoteIndex, type NoteRecord } from '../indexing/noteIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { createUnparsedNote } from '../parsing/parsedNote';
import { sortNotes } from './noteColumns';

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
