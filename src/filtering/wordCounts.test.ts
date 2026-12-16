import { describe, expect, test } from 'vitest';
import { NoteIndex } from '../indexing/noteIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { countWords } from '../parsing/words';
import { createUnparsedNote, folderOf, type ParsedNote } from '../parsing/parsedNote';
import { createFilterEngine } from './filterEngine';
import { EMPTY_FILTER, type FilterState } from './filterState';
import { topWords } from './wordCounts';

function note(path: string, text: string, tags: string[] = []): ParsedNote {
  const { termCounts, words } = countWords(text);
  return { ...createUnparsedNote({ path, size: 0, lastModified: 0 }, {}), folder: folderOf(path), tags, termCounts, words };
}

function wordCountsOf(notes: ParsedNote[], filter: FilterState = EMPTY_FILTER) {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch(notes);
  index.reassignIdsByPath();
  const engine = createFilterEngine(index);
  return engine.aggregate('wordCounts', engine.match(filter));
}

describe('wordCounts', () => {
  test('sums occurrences over notes and counts each note once per word', () => {
    const counts = wordCountsOf([note('a.md', 'tea tea coffee'), note('b.md', 'tea water')]);

    expect(counts).toEqual([
      { word: 'tea', occurrences: 3, noteCount: 2 },
      { word: 'coffee', occurrences: 1, noteCount: 1 },
      { word: 'water', occurrences: 1, noteCount: 1 },
    ]);
  });

  test('counts only the notes the filter matches', () => {
    const counts = wordCountsOf([note('a.md', 'tea', ['drinks']), note('b.md', 'coffee')], {
      ...EMPTY_FILTER,
      tags: { mode: 'any', values: ['drinks'] },
    });

    expect(counts.map((count) => count.word)).toEqual(['tea']);
  });

  test('returns no words for notes without terms', () => {
    expect(wordCountsOf([note('a.md', '')])).toEqual([]);
  });

  test('keeps Japanese, Chinese and Korean words the segmenter finds', () => {
    const words = wordCountsOf([note('a.md', '今日は東京で桜を見ました 我喜欢北京 서울에 갑니다')]).map((count) => count.word);

    expect(words).toContain('東京');
    expect(words).toContain('北京');
    expect(words).toContain('서울에');
  });
});

describe('topWords', () => {
  const counts = [
    { word: 'the', occurrences: 9, noteCount: 3 },
    { word: 'tea', occurrences: 5, noteCount: 3 },
    { word: "don't", occurrences: 4, noteCount: 2 },
    { word: 'coffee', occurrences: 2, noteCount: 1 },
  ];

  test('removes English stopwords, contractions included, before applying the limit', () => {
    expect(topWords(counts, 2, true).map((count) => count.word)).toEqual(['tea', 'coffee']);
  });

  test('removes contractions written with a typographic apostrophe', () => {
    const curly = [{ word: 'don\u2019t', occurrences: 4, noteCount: 2 }, { word: 'tea', occurrences: 2, noteCount: 1 }];

    expect(topWords(curly, 2, true).map((count) => count.word)).toEqual(['tea']);
  });

  test('keeps stopwords when they are not hidden', () => {
    expect(topWords(counts, 2, false).map((count) => count.word)).toEqual(['the', 'tea']);
  });

  test('returns nothing for a limit of zero', () => {
    expect(topWords(counts, 0, false)).toEqual([]);
  });
});
