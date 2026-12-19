import type { PhraseIndex } from '../indexing/phraseIndex';
import { compareStrings } from './filterState';
import type { IdSet } from './idSet';

/** How many phrases the Words view shows. */
export const SHOWN_PHRASE_LIMIT = 50;

export interface PhraseCount {
  phrase: string;
  /** Times the phrase appears across the matching notes. */
  occurrences: number;
  /** Matching notes that contain the phrase at least once. */
  noteCount: number;
}

function ranksBefore(first: PhraseCount, second: PhraseCount): boolean {
  return first.occurrences !== second.occurrences ? first.occurrences > second.occurrences : compareStrings(first.phrase, second.phrase) < 0;
}

/**
 * Sums the matching notes' phrase counts and keeps the most used `SHOWN_PHRASE_LIMIT`, most used
 * first, then by phrase. Returns [] when no matching note has a surviving phrase.
 */
export function summarizePhrases(phraseIndex: PhraseIndex, ids: IdSet): PhraseCount[] {
  const occurrencesByPhraseId = new Float64Array(phraseIndex.phraseCount);
  const noteCountByPhraseId = new Uint32Array(phraseIndex.phraseCount);
  ids.forEach((id) => {
    const vector = phraseIndex.vectorOf(id);
    for (let position = 0; position < vector.length; position += 2) {
      const phraseId = vector[position] as number;
      occurrencesByPhraseId[phraseId] = (occurrencesByPhraseId[phraseId] ?? 0) + (vector[position + 1] as number);
      noteCountByPhraseId[phraseId] = (noteCountByPhraseId[phraseId] ?? 0) + 1;
    }
  });
  const best: PhraseCount[] = [];
  for (let phraseId = 0; phraseId < noteCountByPhraseId.length; phraseId++) {
    const occurrences = occurrencesByPhraseId[phraseId] as number;
    const worst = best[best.length - 1];
    // Occurrences only fall below the worst when the list is full, and then the phrase cannot rank.
    if (occurrences === 0 || (best.length === SHOWN_PHRASE_LIMIT && worst && occurrences < worst.occurrences)) {
      continue;
    }
    insertRanked(best, { phrase: phraseIndex.phraseOf(phraseId) ?? '', occurrences, noteCount: noteCountByPhraseId[phraseId] as number });
  }
  return best;
}

function insertRanked(best: PhraseCount[], candidate: PhraseCount): void {
  let position = best.length;
  while (position > 0 && ranksBefore(candidate, best[position - 1] as PhraseCount)) {
    position--;
  }
  if (position >= SHOWN_PHRASE_LIMIT) {
    return;
  }
  best.splice(position, 0, candidate);
  if (best.length > SHOWN_PHRASE_LIMIT) {
    best.pop();
  }
}
