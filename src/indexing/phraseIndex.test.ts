import { describe, expect, test } from 'vitest';
import { createUnparsedNote, type ParsedNote } from '../parsing/parsedNote';
import { NoteIndex } from './noteIndex';
import { PhraseIndex, PhraseIndexBuilder } from './phraseIndex';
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

  test('bounds the phrases it holds by dropping those seen once past the limit', () => {
    const builder = new PhraseIndexBuilder(4);
    builder.addBatch([note('a.md', { 'common phrase': 3, 'once one': 1, 'once two': 1, 'once three': 1, 'once four': 1 })]);
    builder.addBatch([note('b.md', { 'common phrase': 1 })]);

    const phraseIndex = builder.finish(indexOf(['a.md', 'b.md']));

    expect(phraseIndex.phraseCount).toBe(1);
    expect(phrasesOfNote(phraseIndex, 0)).toEqual([['common phrase', 3]]);
    expect(phrasesOfNote(phraseIndex, 1)).toEqual([['common phrase', 1]]);
  });

  test('keeps a phrase that was used twice when it compacts, so a third use still counts', () => {
    const builder = new PhraseIndexBuilder(2);
    builder.addBatch([note('a.md', { 'twice used': 2, 'once one': 1, 'once two': 1 })]);
    builder.addBatch([note('b.md', { 'twice used': 1 })]);

    const phraseIndex = builder.finish(indexOf(['a.md', 'b.md']));

    expect(phrasesOfNote(phraseIndex, 0)).toEqual([['twice used', 2]]);
    expect(phrasesOfNote(phraseIndex, 1)).toEqual([['twice used', 1]]);
  });

  test('keeps phrases that repeat in every batch when the limit is tiny', () => {
    const builder = new PhraseIndexBuilder(2);
    for (let batch = 0; batch < 5; batch++) {
      builder.addBatch([note(`${batch}.md`, { 'phrase one': 2, 'phrase two': 2, 'phrase three': 2 })]);
    }

    const phraseIndex = builder.finish(indexOf(['0.md', '1.md', '2.md', '3.md', '4.md']));

    expect(phraseIndex.phraseCount).toBe(3);
    expect(phrasesOfNote(phraseIndex, 4)).toHaveLength(3);
  });
});

describe('PhraseIndex.noteIdsUsing', () => {
  // Phrase ids 0 to 4; note 3 has no surviving phrase.
  const phraseIndex = new PhraseIndex(
    ['alpha beta', 'beta gamma', 'gamma delta', 'delta epsilon', 'epsilon zeta'],
    [Uint32Array.of(0, 1, 2, 4, 4, 1), Uint32Array.of(1, 2), Uint32Array.of(2, 1, 3, 1, 4, 2), undefined],
  );

  test('returns the ids of the notes whose vector holds the phrase, ascending', () => {
    expect(phraseIndex.noteIdsUsing('gamma delta')).toEqual([0, 2]);
    expect(phraseIndex.noteIdsUsing('epsilon zeta')).toEqual([0, 2]);
    expect(phraseIndex.noteIdsUsing('beta gamma')).toEqual([1]);
  });

  test('returns no ids for a phrase that did not survive pruning', () => {
    expect(phraseIndex.noteIdsUsing('never seen')).toEqual([]);
  });

  test('finds a phrase the builder kept', () => {
    const builder = new PhraseIndexBuilder();
    builder.addBatch([note('a.md', { 'graph database': 2 }), note('b.md', { 'rare phrase': 1 }), note('c.md', { 'graph database': 1 })]);

    expect(builder.finish(indexOf(['a.md', 'b.md', 'c.md'])).noteIdsUsing('graph database')).toEqual([0, 2]);
  });
});
