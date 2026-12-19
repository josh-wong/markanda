import { isEnglishStopword } from '../indexing/englishStopwords';

// 'en' pins the result: the host locale must not change a golden test. Japanese and
// Chinese still segment by dictionary, because that comes from the word-break rules.
const wordSegmenter = new Intl.Segmenter('en', { granularity: 'word' });
const WHITESPACE = /\s/gu;

export interface WordStatistics {
  words: number;
  chars: number;
  termCounts: Map<string, number>;
}

/** Returns zeros and an empty map for empty text. */
export function countWords(proseText: string): WordStatistics {
  const termCounts = new Map<string, number>();
  let words = 0;
  for (const { segment, isWordLike } of wordSegmenter.segment(proseText)) {
    if (!isWordLike) {
      continue;
    }
    words++;
    const term = segment.toLowerCase();
    termCounts.set(term, (termCounts.get(term) ?? 0) + 1);
  }
  return { words, chars: [...proseText.replace(WHITESPACE, '')].length, termCounts };
}

const LONGEST_PHRASE_WORDS = 3;
// A lone CR and the Unicode line and paragraph separators end a line too, so they are not spaces here.
const SPACES_WITHIN_LINE = /^[^\S\n\r\u2028\u2029]+$/u;
const HYPHEN_BETWEEN_WORDS = '-';

/**
 * Counts every run of 2 or 3 consecutive words that neither starts nor ends with an English
 * stopword, so "bag of words" counts and "bag of" does not. Punctuation and line breaks end a run,
 * so a phrase never reads across a sentence or a line. A hyphen between two touching words does not, so
 * "well-known" counts as the two words "well known". Returns an empty map for text with no such run.
 */
export function countPhrases(proseText: string): Map<string, number> {
  const phraseCounts = new Map<string, number>();
  let run: string[] = [];
  let previousWasWord = false;
  let hyphenJoinsRun = false;
  for (const { segment, isWordLike } of wordSegmenter.segment(proseText)) {
    const startsHyphenJoin = segment === HYPHEN_BETWEEN_WORDS && previousWasWord;
    previousWasWord = isWordLike === true;
    if (isWordLike) {
      hyphenJoinsRun = false;
      run.push(segment.toLowerCase());
      if (run.length > LONGEST_PHRASE_WORDS) {
        run.shift();
      }
      countPhrasesEndingAtLastWord(run, phraseCounts);
    } else if (startsHyphenJoin) {
      hyphenJoinsRun = true;
    } else if (hyphenJoinsRun || !SPACES_WITHIN_LINE.test(segment)) {
      // A hyphen only joins when a word follows at once, so "well- known" stays two runs.
      hyphenJoinsRun = false;
      run = [];
    }
  }
  return phraseCounts;
}

const DIGITS_ONLY = /^\p{N}+$/u;

/** Dates and versions split into number words ("2024-01-15"), and those pairs would crowd out real phrases. */
function isDigitsOnly(word: string): boolean {
  return DIGITS_ONLY.test(word);
}

function countPhrasesEndingAtLastWord(run: string[], phraseCounts: Map<string, number>): void {
  const lastWord = run[run.length - 1] as string;
  if (isEnglishStopword(lastWord)) {
    return;
  }
  for (let wordCount = 2; wordCount <= run.length; wordCount++) {
    const phraseWords = run.slice(run.length - wordCount);
    if (!isEnglishStopword(phraseWords[0] as string) && !phraseWords.every(isDigitsOnly)) {
      const phrase = phraseWords.join(' ');
      phraseCounts.set(phrase, (phraseCounts.get(phrase) ?? 0) + 1);
    }
  }
}
