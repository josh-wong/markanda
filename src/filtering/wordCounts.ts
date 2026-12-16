import { ENGLISH_STOPWORDS } from '../indexing/englishStopwords';
import type { NoteIndex } from '../indexing/noteIndex';
import { compareStrings } from './filterState';
import type { IdSet } from './idSet';

/** How many words the Words view shows, so the aggregate keeps no more than this many per list. */
export const SHOWN_WORD_LIMIT = 50;

export interface WordCount {
  word: string;
  /** Times the word appears across the matching notes. */
  occurrences: number;
  /** Matching notes that contain the word at least once. */
  noteCount: number;
}

export interface WordSummary {
  /** Different words in the matching notes, stopwords included. */
  distinctWordCount: number;
  /** The most used words, most used first, then by word. */
  topWords: WordCount[];
  /** The same ranking with English stopwords removed before the limit applies. */
  topWordsWithoutStopwords: WordCount[];
}

const TYPOGRAPHIC_APOSTROPHE = /\u2019/g;

function isEnglishStopword(word: string): boolean {
  return ENGLISH_STOPWORDS.has(word.replace(TYPOGRAPHIC_APOSTROPHE, "'"));
}

function ranksBefore(first: WordCount, second: WordCount): boolean {
  return first.occurrences !== second.occurrences ? first.occurrences > second.occurrences : compareStrings(first.word, second.word) < 0;
}

/** Keeps the best `SHOWN_WORD_LIMIT` words offered, so a vocabulary of any size costs no sort. */
class BestWords {
  readonly words: WordCount[] = [];

  /** True when a word with these occurrences could still rank inside the list, so building it is worthwhile. */
  mightAccept(occurrences: number): boolean {
    const worst = this.words[this.words.length - 1];
    return this.words.length < SHOWN_WORD_LIMIT || worst === undefined || occurrences >= worst.occurrences;
  }

  offer(candidate: WordCount): void {
    let position = this.words.length;
    while (position > 0 && ranksBefore(candidate, this.words[position - 1] as WordCount)) {
      position--;
    }
    if (position >= SHOWN_WORD_LIMIT) {
      return;
    }
    this.words.splice(position, 0, candidate);
    if (this.words.length > SHOWN_WORD_LIMIT) {
      this.words.pop();
    }
  }
}

/**
 * Sums each note's term counts over the matching notes and keeps the top words, with and without
 * English stopwords (curly-apostrophe contractions included). Memoised per filter, so it holds
 * only what the view shows, never the whole vocabulary. Returns no words and a count of 0 when no
 * matching note has a term.
 */
export function summarizeWords(index: NoteIndex, ids: IdSet): WordSummary {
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
  const best = new BestWords();
  const bestWithoutStopwords = new BestWords();
  let distinctWordCount = 0;
  for (let termId = 0; termId < noteCountByTermId.length; termId++) {
    const noteCount = noteCountByTermId[termId] as number;
    if (noteCount === 0) {
      continue;
    }
    distinctWordCount++;
    const occurrences = occurrencesByTermId[termId] as number;
    if (!best.mightAccept(occurrences) && !bestWithoutStopwords.mightAccept(occurrences)) {
      continue;
    }
    const wordCount = { word: index.termOf(termId) ?? '', occurrences, noteCount };
    best.offer(wordCount);
    if (!isEnglishStopword(wordCount.word)) {
      bestWithoutStopwords.offer(wordCount);
    }
  }
  return { distinctWordCount, topWords: best.words, topWordsWithoutStopwords: bestWithoutStopwords.words };
}
