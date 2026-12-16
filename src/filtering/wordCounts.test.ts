import { describe, expect, test } from 'vitest';
import { NoteIndex } from '../indexing/noteIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { countWords } from '../parsing/words';
import { createUnparsedNote, folderOf, type ParsedNote } from '../parsing/parsedNote';
import { createFilterEngine } from './filterEngine';
import { EMPTY_FILTER, type FilterState } from './filterState';
import { SHOWN_WORD_LIMIT } from './wordCounts';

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
    const summary = wordCountsOf([note('a.md', 'tea tea coffee'), note('b.md', 'tea water')]);

    expect(summary.topWords).toEqual([
      { word: 'tea', occurrences: 3, noteCount: 2 },
      { word: 'coffee', occurrences: 1, noteCount: 1 },
      { word: 'water', occurrences: 1, noteCount: 1 },
    ]);
    expect(summary.distinctWordCount).toBe(3);
  });

  test('counts only the notes the filter matches', () => {
    const summary = wordCountsOf([note('a.md', 'tea', ['drinks']), note('b.md', 'coffee')], {
      ...EMPTY_FILTER,
      tags: { mode: 'any', values: ['drinks'] },
    });

    expect(summary.topWords.map((count) => count.word)).toEqual(['tea']);
  });

  test('returns no words for notes without terms', () => {
    expect(wordCountsOf([note('a.md', '')])).toEqual({ distinctWordCount: 0, topWords: [], topWordsWithoutStopwords: [] });
  });

  test('keeps Japanese, Chinese and Korean words the segmenter finds', () => {
    const words = wordCountsOf([note('a.md', '今日は東京で桜を見ました 我喜欢北京 서울에 갑니다')]).topWords.map((count) => count.word);

    expect(words).toContain('東京');
    expect(words).toContain('北京');
    expect(words).toContain('서울에');
  });

  test('removes English stopwords, contractions included, before applying the limit', () => {
    const summary = wordCountsOf([note('a.md', "the the the tea tea don't coffee")]);

    expect(summary.topWordsWithoutStopwords.map((count) => count.word)).toEqual(['tea', 'coffee']);
    expect(summary.topWords.map((count) => count.word)).toEqual(['the', 'tea', 'coffee', "don't"]);
  });

  test('removes contractions written with a typographic apostrophe', () => {
    const summary = wordCountsOf([note('a.md', 'don\u2019t don\u2019t tea')]);

    expect(summary.topWordsWithoutStopwords.map((count) => count.word)).toEqual(['tea']);
  });

  test('removes modal and negated contractions such as should\'ve, it\'ll and needn\'t', () => {
    const summary = wordCountsOf([note('a.md', "should've it'll needn't ain't tea")]);

    expect(summary.topWordsWithoutStopwords.map((count) => count.word)).toEqual(['tea']);
  });

  test('keeps only the shown limit, ranked by uses then word, and still counts every distinct word', () => {
    const extra = 5;
    const words = Array.from({ length: SHOWN_WORD_LIMIT + extra }, (_unused, position) => `w${String(position).padStart(3, '0')}`);
    const text = words.map((word, position) => `${word} `.repeat(position + 1)).join(' ');
    const summary = wordCountsOf([note('a.md', text)]);

    expect(summary.distinctWordCount).toBe(SHOWN_WORD_LIMIT + extra);
    expect(summary.topWords).toHaveLength(SHOWN_WORD_LIMIT);
    expect(summary.topWords[0]?.word).toBe(`w${String(SHOWN_WORD_LIMIT + extra - 1).padStart(3, '0')}`);
    expect(summary.topWords.at(-1)?.word).toBe(`w${String(extra).padStart(3, '0')}`);
  });

  test('breaks a tie on uses by word order', () => {
    const summary = wordCountsOf([note('a.md', 'pear apple mango')]);

    expect(summary.topWords.map((count) => count.word)).toEqual(['apple', 'mango', 'pear']);
  });
});
