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
