import type { NoteIndex } from '../indexing/noteIndex';
import { compareStrings, isOnlySeparators } from './filterState';
import type { IdSet } from './idSet';

export interface TagPair {
  /** The two tags, spelled as the flat tag list spells them, in code-unit order of their lowercase forms. */
  tags: readonly [string, string];
  /** Matching notes that carry both tags. */
  noteCount: number;
}

// Tags containing this character are left out, so a tag cannot blur where one tag ends and the next begins.
const PAIR_SEPARATOR = '\0';

/** A pair on one note only repeats that note's tag list, so it is not listed. */
export const MIN_NOTES_PER_PAIR = 2;

/**
 * A note's pairs grow with the square of its shared tags, so only its most widely shared tags are paired.
 * 20 tags make 190 pairs per note, which keeps 5,000 notes inside the filter time budget.
 */
export const MAX_PAIRED_TAGS_PER_NOTE = 20;

/**
 * Counts each pair of different tags once per matching note that carries both, most shared first,
 * then by the tags' spellings, for pairs shared by at least 2 notes. Case variants of a tag are one tag, and tags
 * made only of separators are left out as in the tag counts. A note carries the parents of its nested tags
 * too, as the tag filter does, so a count matches what the filter returns; a tag is never paired with its
 * own parent. A note with more than 20 shared tags pairs only the 20 carried by the most matching notes,
 * so a pair of rarer tags on such a note is counted for fewer notes than carry it, or can be missing.
 * Returns [] when no two matching notes share a pair.
 */
export function summarizeTagPairs(index: NoteIndex, ids: IdSet): TagPair[] {
  const tagsByNote: string[][] = [];
  const noteCountsByTag = new Map<string, number>();
  const parentSpellings = new Map<string, string>();
  ids.forEach((id) => {
    const lowerTags = distinctLowerTags(index.notes[id]?.tags ?? [], parentSpellings);
    tagsByNote.push(lowerTags);
    for (const lowerTag of lowerTags) {
      noteCountsByTag.set(lowerTag, (noteCountsByTag.get(lowerTag) ?? 0) + 1);
    }
  });

  // A pair cannot reach the minimum if either tag is rarer, so rare tags never become pair keys.
  const noteCountsByPair = new Map<string, number>();
  for (const lowerTags of tagsByNote) {
    const sharedTags = lowerTags
      .filter((lowerTag) => (noteCountsByTag.get(lowerTag) ?? 0) >= MIN_NOTES_PER_PAIR)
      .sort((first, second) => (noteCountsByTag.get(second) ?? 0) - (noteCountsByTag.get(first) ?? 0) || compareStrings(first, second))
      .slice(0, MAX_PAIRED_TAGS_PER_NOTE)
      .sort(compareStrings);
    for (let first = 0; first < sharedTags.length; first++) {
      for (let second = first + 1; second < sharedTags.length; second++) {
        if (isParentTag(sharedTags[first]!, sharedTags[second]!)) {
          continue;
        }
        const pairKey = `${sharedTags[first]}${PAIR_SEPARATOR}${sharedTags[second]}`;
        noteCountsByPair.set(pairKey, (noteCountsByPair.get(pairKey) ?? 0) + 1);
      }
    }
  }
  // A parent no note lists on its own has no indexed spelling, so it is cut from the nested tag that implies it.
  const spellingOf = (lowerTag: string) => index.tagSpelling(lowerTag) ?? parentSpellings.get(lowerTag) ?? lowerTag;
  return [...noteCountsByPair]
    .filter(([, noteCount]) => noteCount >= MIN_NOTES_PER_PAIR)
    .map(([pairKey, noteCount]): TagPair => {
      const [firstLower, secondLower] = pairKey.split(PAIR_SEPARATOR) as [string, string];
      return { tags: [spellingOf(firstLower), spellingOf(secondLower)], noteCount };
    })
    .sort(
      (first, second) =>
        second.noteCount - first.noteCount ||
        compareStrings(first.tags[0], second.tags[0]) ||
        compareStrings(first.tags[1], second.tags[1]),
    );
}

/** `parent` sorts before its own nested tags, so callers pass the tags in sorted order. */
function isParentTag(parent: string, tag: string): boolean {
  return tag.startsWith(`${parent}/`);
}

/**
 * Sorted, so a pair has one key whichever tag a note lists first. Includes the parent of each nested tag,
 * and records in `parentSpellings` the first spelling seen for each parent.
 */
function distinctLowerTags(tags: readonly string[], parentSpellings: Map<string, string>): string[] {
  const lowerTags = new Set<string>();
  for (const tag of tags) {
    const lowerTag = tag.toLowerCase();
    if (isOnlySeparators(lowerTag) || lowerTag.includes(PAIR_SEPARATOR)) {
      continue;
    }
    for (let slash = tag.indexOf('/', 1); slash !== -1; slash = tag.indexOf('/', slash + 1)) {
      const parent = tag.slice(0, slash);
      const lowerParent = parent.toLowerCase();
      // An empty segment (`a//b`) cuts a parent that ends in a slash, which no one wrote.
      if (isOnlySeparators(lowerParent) || lowerParent.endsWith('/')) {
        continue;
      }
      lowerTags.add(lowerParent);
      if (!parentSpellings.has(lowerParent)) {
        parentSpellings.set(lowerParent, parent);
      }
    }
    lowerTags.add(lowerTag);
  }
  return [...lowerTags].sort(compareStrings);
}
