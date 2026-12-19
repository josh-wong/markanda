import { describe, expect, test } from 'vitest';
import { createUnparsedNote, type ParsedNote } from '../parsing/parsedNote';
import { NoteIndex } from './noteIndex';
import { PhraseIndexBuilder } from './phraseIndex';
import { Vocabulary } from './vocabulary';

function note(path: string, phraseCounts?: Record<string, number>): ParsedNote {
  const unparsed = createUnparsedNote({ path, size: 0, lastModified: 0 }, {});
  return phraseCounts ? { ...unparsed, phraseCounts: new Map(Object.entries(phraseCounts)) } : unparsed;
}

function indexOf(paths: string[]): NoteIndex {
  const noteIndex = new NoteIndex(new Vocabulary());
  noteIndex.addBatch(paths.map((path) => note(path)));
  noteIndex.reassignIdsByPath();
  return noteIndex;
}

function phrasesOfNote(phraseIndex: ReturnType<PhraseIndexBuilder['finish']>, noteId: number): [string, number][] {
  const vector = phraseIndex.vectorOf(noteId);
  const pairs: [string, number][] = [];
  for (let position = 0; position < vector.length; position += 2) {
    pairs.push([phraseIndex.phraseOf(vector[position] as number) as string, vector[position + 1] as number]);
  }
  return pairs;
}

describe('PhraseIndexBuilder', () => {
  test('drops a phrase used fewer than 3 times in the folder from every note', () => {
    const builder = new PhraseIndexBuilder();
    builder.addBatch([note('a.md', { 'graph database': 2, 'rare phrase': 1 })]);
    builder.addBatch([note('b.md', { 'graph database': 1, 'rare phrase': 1 })]);

    const phraseIndex = builder.finish(indexOf(['a.md', 'b.md']));

    expect(phraseIndex.phraseCount).toBe(1);
    expect(phrasesOfNote(phraseIndex, 0)).toEqual([['graph database', 2]]);
    expect(phrasesOfNote(phraseIndex, 1)).toEqual([['graph database', 1]]);
  });

  test('counts a phrase against the folder across batches, not per batch', () => {
    const builder = new PhraseIndexBuilder();
    builder.addBatch([note('a.md', { 'open source': 2 })]);
    builder.addBatch([note('b.md', { 'open source': 1 })]);

    expect(builder.finish(indexOf(['a.md', 'b.md'])).phraseCount).toBe(1);
  });

  test('keeps a phrase used exactly 3 times', () => {
    const builder = new PhraseIndexBuilder();
    builder.addBatch([note('a.md', { 'open source': 3 })]);

    expect(builder.finish(indexOf(['a.md'])).phraseCount).toBe(1);
  });

  test('files each vector under the note id of its path after ids follow path order', () => {
    const builder = new PhraseIndexBuilder();
    builder.addBatch([note('z.md', { 'open source': 3 }), note('a.md')]);

    const phraseIndex = builder.finish(indexOf(['z.md', 'a.md']));

    expect(phrasesOfNote(phraseIndex, 0)).toEqual([]);
    expect(phrasesOfNote(phraseIndex, 1)).toEqual([['open source', 3]]);
  });

  test('skips a path no note has and gives an unknown note id an empty vector', () => {
    const builder = new PhraseIndexBuilder();
    builder.addBatch([note('gone.md', { 'open source': 3 })]);

    const phraseIndex = builder.finish(indexOf(['a.md']));

    expect(phrasesOfNote(phraseIndex, 0)).toEqual([]);
    expect(phraseIndex.vectorOf(99)).toHaveLength(0);
  });

  test('starts a new folder with dense phrase ids after finish', () => {
    const builder = new PhraseIndexBuilder();
    builder.addBatch([note('a.md', { 'old phrase': 3 })]);
    builder.finish(indexOf(['a.md']));
    builder.addBatch([note('b.md', { 'new phrase': 3 })]);

    const phraseIndex = builder.finish(indexOf(['b.md']));

    expect(phraseIndex.phraseCount).toBe(1);
    expect(phrasesOfNote(phraseIndex, 0)).toEqual([['new phrase', 3]]);
  });
});
