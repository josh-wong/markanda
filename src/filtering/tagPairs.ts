import type { NoteIndex } from '../indexing/noteIndex';
import { compareStrings } from './filterState';
import type { IdSet } from './idSet';

export interface TagPair {
  /** The two tags, spelled as the flat tag list spells them, in code-unit order of their lowercase forms. */
  tags: readonly [string, string];
  /** Matching notes that carry both tags. */
  noteCount: number;
}

// A tag never contains a NUL, so it cannot blur where one tag ends and the next begins.
const PAIR_SEPARATOR = '\0';

/** A pair on one note only repeats that note's tag list, so it is not listed. */
const MIN_NOTES_PER_PAIR = 2;

/**
 * Counts each pair of different tags once per matching note that carries both, most shared first,
 * then by tag names, for pairs shared by at least 2 notes. Case variants of a tag are one tag, and tags
 * made only of separators are left out as in the tag counts. Returns [] when no two matching notes share a pair.
 */
export function summarizeTagPairs(index: NoteIndex, ids: IdSet): TagPair[] {
  const noteCountsByPair = new Map<string, number>();
  ids.forEach((id) => {
    const lowerTags = distinctLowerTags(index.notes[id]?.tags ?? []);
    for (let first = 0; first < lowerTags.length; first++) {
      for (let second = first + 1; second < lowerTags.length; second++) {
        const pairKey = `${lowerTags[first]}${PAIR_SEPARATOR}${lowerTags[second]}`;
        noteCountsByPair.set(pairKey, (noteCountsByPair.get(pairKey) ?? 0) + 1);
      }
    }
  });
  return [...noteCountsByPair]
    .filter(([, noteCount]) => noteCount >= MIN_NOTES_PER_PAIR)
    .map(([pairKey, noteCount]): TagPair => {
      const [firstLower, secondLower] = pairKey.split(PAIR_SEPARATOR) as [string, string];
      return { tags: [index.tagSpelling(firstLower) ?? firstLower, index.tagSpelling(secondLower) ?? secondLower], noteCount };
    })
    .sort(
      (first, second) =>
        second.noteCount - first.noteCount ||
        compareStrings(first.tags[0], second.tags[0]) ||
        compareStrings(first.tags[1], second.tags[1]),
    );
}

/** Sorted, so a pair has one key whichever tag a note lists first. */
function distinctLowerTags(tags: readonly string[]): string[] {
  const lowerTags = new Set(tags.map((tag) => tag.toLowerCase()).filter((lowerTag) => lowerTag.replaceAll('/', '') !== ''));
  return [...lowerTags].sort(compareStrings);
}
