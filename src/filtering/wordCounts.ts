import { ENGLISH_STOPWORDS } from '../indexing/englishStopwords';
import type { NoteIndex } from '../indexing/noteIndex';
import { compareStrings } from './filterState';
import type { IdSet } from './idSet';

export interface WordCount {
  word: string;
  /** Times the word appears across the matching notes. */
  occurrences: number;
  /** Matching notes that contain the word at least once. */
  noteCount: number;
}

/**
 * Sums each note's term counts over the matching notes. Most used word first, then by word.
 * Returns [] when no matching note has a term.
 */
export function summarizeWords(index: NoteIndex, ids: IdSet): WordCount[] {
  const occurrencesByTermId = new Float64Array(index.vocabularySize);
  const noteCountByTermId = new Uint32Array(index.vocabularySize);
  ids.forEach((id) => {
    const terms = index.notes[id]?.terms;
    if (!terms) {
      return;
    }
    for (let position = 0; position < terms.length; position += 2) {
      const termId = terms[position] as number;
      occurrencesByTermId[termId] = (occurrencesByTermId[termId] ?? 0) + (terms[position + 1] as number);
      noteCountByTermId[termId] = (noteCountByTermId[termId] ?? 0) + 1;
    }
  });
  const wordCounts: WordCount[] = [];
  for (let termId = 0; termId < noteCountByTermId.length; termId++) {
    const noteCount = noteCountByTermId[termId] as number;
    if (noteCount > 0) {
      wordCounts.push({ word: index.termOf(termId) ?? '', occurrences: occurrencesByTermId[termId] as number, noteCount });
    }
  }
  return wordCounts.sort((first, second) => second.occurrences - first.occurrences || compareStrings(first.word, second.word));
}

const TYPOGRAPHIC_APOSTROPHE = /\u2019/g;

/** The first `limit` words of the sorted counts, skipping English stopwords (curly-apostrophe contractions too) when asked. */
export function topWords(wordCounts: readonly WordCount[], limit: number, hideStopwords: boolean): WordCount[] {
  const shown: WordCount[] = [];
  for (const wordCount of wordCounts) {
    if (shown.length === limit) {
      break;
    }
    if (!hideStopwords || !ENGLISH_STOPWORDS.has(wordCount.word.replace(TYPOGRAPHIC_APOSTROPHE, "'"))) {
      shown.push(wordCount);
    }
  }
  return shown;
}
