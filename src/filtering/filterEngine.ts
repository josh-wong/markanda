import type { NoteIndex } from '../indexing/noteIndex';
import { countWords } from '../parsing/words';
import { canonicalFilterKey, compareStrings, normalizeFilter, type FilterState, type NormalizedCondition, type NormalizedFilter } from './filterState';
import { complement, emptyIdSet, intersect, union, type IdSet } from './idSet';

/** The notes a filter matched, tagged with what it takes to memoise views on them. */
export interface MatchedNotes {
  readonly ids: IdSet;
  /** The index generation the ids belong to. */
  readonly generation: number;
  /** Equal for two matches of filters that normalise alike in the same generation. */
  readonly memoKey: string;
}

export interface TagCount {
  /** Spelled as on the first note, in id order, that carries the tag. Id order is path order once a scan finishes. */
  tag: string;
  noteCount: number;
}

/**
 * One pure function per view, from matching notes to that view's chart data. Each view
 * issue adds its own entry here.
 */
const AGGREGATES = {
  /** Notes per tag, most used first, then by tag. */
  tagCounts(index: NoteIndex, ids: IdSet): TagCount[] {
    const countsByLowerTag = new Map<string, number>();
    ids.forEach((id) => {
      const seenOnThisNote = new Set<string>();
      for (const tag of index.notes[id]?.tags ?? []) {
        const lowerTag = tag.toLowerCase();
        if (!seenOnThisNote.has(lowerTag)) {
          seenOnThisNote.add(lowerTag);
          countsByLowerTag.set(lowerTag, (countsByLowerTag.get(lowerTag) ?? 0) + 1);
        }
      }
    });
    return [...countsByLowerTag]
      .map(([lowerTag, noteCount]) => ({ tag: index.tagSpelling(lowerTag) ?? lowerTag, noteCount }))
      .sort((first, second) => second.noteCount - first.noteCount || compareStrings(first.tag, second.tag));
  },
} satisfies Record<string, (index: NoteIndex, ids: IdSet) => unknown>;

export type ViewName = keyof typeof AGGREGATES;
export type ViewData<View extends ViewName> = ReturnType<(typeof AGGREGATES)[View]>;

/**
 * The only way the UI reads the index, so a different engine, such as DuckDB-WASM, could
 * replace the bitsets without changing a view.
 */
export interface FilterEngine {
  match(filter: FilterState): MatchedNotes;
  /** Throws when `matched` came from an earlier generation, whose ids no longer point at the same notes. */
  aggregate<View extends ViewName>(view: View, matched: MatchedNotes): ViewData<View>;
}

// Enough for every view and filter menu on screen plus some history, without letting a long session grow without bound.
const MAX_MEMOISED_RESULTS = 64;

export function createFilterEngine(index: NoteIndex): FilterEngine {
  const matches = new BoundedMemo<MatchedNotes>(MAX_MEMOISED_RESULTS);
  const viewResults = new BoundedMemo<unknown>(MAX_MEMOISED_RESULTS);
  let memoGeneration = index.generation;

  function forgetStaleResults() {
    if (memoGeneration !== index.generation) {
      matches.clear();
      viewResults.clear();
      memoGeneration = index.generation;
    }
  }

  return {
    match(filter) {
      forgetStaleResults();
      const memoKey = `${index.generation}:${canonicalFilterKey(filter)}`;
      return matches.getOrCompute(memoKey, () => ({
        ids: matchNormalized(index, normalizeFilter(filter)),
        generation: index.generation,
        memoKey,
      }));
    },
    aggregate(view, matched) {
      forgetStaleResults();
      if (matched.generation !== index.generation) {
        throw new Error(`Cannot aggregate a match from index generation ${matched.generation} in generation ${index.generation}`);
      }
      return viewResults.getOrCompute(`${view}\0${matched.memoKey}`, () => AGGREGATES[view](index, matched.ids)) as ViewData<
        typeof view
      >;
    },
  };
}

function matchNormalized(index: NoteIndex, filter: NormalizedFilter): IdSet {
  const facetIds: IdSet[] = [];
  if (filter.folders) {
    facetIds.push(filter.folders.map((prefix) => index.folderIds(prefix)).reduce(union));
  }
  if (filter.tags) {
    const combine = filter.tags.mode === 'all' ? intersect : union;
    facetIds.push(filter.tags.values.map((tag) => index.tagIds(tag)).reduce(combine));
  }
  for (const condition of filter.fm) {
    facetIds.push(frontmatterIds(index, condition));
  }
  if (filter.date) {
    const { field, firstMs, lastMs, isReliableOnly } = filter.date;
    const inRange = index.dateRangeIds(field, firstMs, lastMs);
    facetIds.push(isReliableOnly ? intersect(inRange, index.reliableCreatedIds()) : inRange);
  }
  if (filter.words) {
    facetIds.push(index.wordCountRangeIds(filter.words.min, filter.words.max));
  }
  if (filter.text !== null) {
    facetIds.push(textIds(index, filter.text));
  }
  return facetIds.reduce(intersect, index.allIds());
}

function frontmatterIds(index: NoteIndex, condition: NormalizedCondition): IdSet {
  switch (condition.op) {
    case 'in':
      return condition.values.map((value) => index.frontmatterValueIds(condition.key, value)).reduce(union);
    case 'exists':
      return index.frontmatterKeyIds(condition.key);
    case 'missing':
      return complement(index.frontmatterKeyIds(condition.key));
    case 'range':
      return index.frontmatterRangeIds(condition.key, condition.min, condition.max);
  }
}

/** Notes holding every word of the text, plus notes whose title contains it. Text with no words matches by title only. */
function textIds(index: NoteIndex, lowerText: string): IdSet {
  const terms = [...countWords(lowerText).termCounts.keys()];
  const bodyIds = terms.length === 0 ? emptyIdSet(index.noteCount) : terms.map((term) => index.termIds(term)).reduce(intersect);
  return union(bodyIds, index.titleIds(lowerText));
}

/** A memo that forgets its oldest entry once it holds `maxEntries`. */
class BoundedMemo<Value> {
  private readonly entries = new Map<string, Value>();

  constructor(private readonly maxEntries: number) {}

  getOrCompute(key: string, compute: () => Value): Value {
    if (this.entries.has(key)) {
      return this.entries.get(key) as Value;
    }
    const value = compute();
    if (this.entries.size >= this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value as string);
    }
    this.entries.set(key, value);
    return value;
  }

  clear(): void {
    this.entries.clear();
  }
}
