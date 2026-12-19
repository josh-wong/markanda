import { expect, test } from 'vitest';
import { NoteIndex } from '../indexing/noteIndex';
import { PhraseIndexBuilder } from '../indexing/phraseIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { createUnparsedNote, type ParsedNote } from '../parsing/parsedNote';
import { createFilterEngine } from './filterEngine';
import { EMPTY_FILTER, type FilterState } from './filterState';
import { summarizePhrases } from './phraseCounts';

function note(path: string, phraseCounts: Record<string, number>): ParsedNote {
  return { ...createUnparsedNote({ path, size: 0, lastModified: 0 }, {}), phraseCounts: new Map(Object.entries(phraseCounts)) };
}

function summarize(notes: ParsedNote[], filter: FilterState = EMPTY_FILTER) {
  const noteIndex = new NoteIndex(new Vocabulary());
  noteIndex.addBatch(notes);
  noteIndex.reassignIdsByPath();
  const builder = new PhraseIndexBuilder();
  builder.addBatch(notes);
  return summarizePhrases(builder.finish(noteIndex), createFilterEngine(noteIndex).match(filter).ids);
}

test('sums uses and notes per phrase, most used first, then by phrase', () => {
  const phrases = summarize([
    note('a.md', { 'open source': 2, 'data model': 2 }),
    note('b.md', { 'open source': 1, 'data model': 1, 'big data': 3 }),
  ]);

  expect(phrases).toEqual([
    { phrase: 'big data', occurrences: 3, noteCount: 1 },
    { phrase: 'data model', occurrences: 3, noteCount: 2 },
    { phrase: 'open source', occurrences: 3, noteCount: 2 },
  ]);
});

test('counts only the notes in the filter, though pruning judged the whole folder', () => {
  const notes = [note('Work/a.md', { 'open source': 2 }), note('Home/b.md', { 'open source': 1 })];

  expect(summarize(notes, { ...EMPTY_FILTER, folders: ['Work'] })).toEqual([{ phrase: 'open source', occurrences: 2, noteCount: 1 }]);
});

test('keeps no more than the shown limit', () => {
  const manyPhrases = Object.fromEntries(Array.from({ length: 80 }, (_, position) => [`phrase ${String(position).padStart(2, '0')}`, 3]));

  expect(summarize([note('a.md', manyPhrases)])).toHaveLength(50);
});

test('returns no phrases when no note has one', () => {
  expect(summarize([note('a.md', {})])).toEqual([]);
});
