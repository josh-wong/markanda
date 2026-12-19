import { scalarKey, scalarsOf, type FrontmatterScalar } from '../indexing/frontmatterValues';
import type { NoteIndex } from '../indexing/noteIndex';
import type { PhraseIndex } from '../indexing/phraseIndex';
import { countWords } from '../parsing/words';
import { canonicalFilterKey, compareStrings, isOnlySeparators, normalizeFilter, type FilterState, type NormalizedCondition, type NormalizedFilter } from './filterState';
import { summarizeFrontmatter } from './frontmatterKeyStats';
import { complement, emptyIdSet, idSetFromSortedIds, intersect, union, type IdSet } from './idSet';
import { summarizeContent } from './contentSummary';
import { summarizeHygiene } from './hygieneSummary';
import { summarizeLinks } from './linkSummary';
import { summarizeTagPairs } from './tagPairs';
import { summarizeTagTree } from './tagTree';
import { summarizeTime } from './timeSummary';
import { summarizeWords } from './wordCounts';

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

export interface FolderCount {
  /** Path with `/` separators, never the root. */
  folder: string;
  /** Notes in the folder or any folder below it, which is what a folder filter matches. */
  noteCount: number;
}

export interface OverviewTotals {
  noteCount: number;
  /** Notes that were read, so not oversized and not unreadable. The mean and median cover only these. */
  readNoteCount: number;
  totalWords: number;
  totalBytes: number;
  /** 0 when no matching note was read. */
  meanWords: number;
  /** Mean of the two middle notes for an even count; 0 when no matching note was read. */
  medianWords: number;
}

/** The middle value, or the mean of the two middle values for an even count. Expects a non-empty ascending array. */
function medianOfSorted(ascending: readonly number[]): number {
  const middle = ascending.length >> 1;
  return ascending.length % 2 === 1 ? ascending[middle]! : (ascending[middle - 1]! + ascending[middle]!) / 2;
}

export interface FrontmatterKeyCount {
  key: string;
  noteCount: number;
}

export interface FrontmatterValueCount {
  value: FrontmatterScalar;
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
        if (isOnlySeparators(lowerTag)) {
          continue;
        }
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
  /** Notes per folder path, each note counted in every folder above it, in path order. Notes in the root add nothing. */
  folderCounts(index: NoteIndex, ids: IdSet): FolderCount[] {
    const countsByFolder = new Map<string, number>();
    ids.forEach((id) => {
      for (const folder of folderAndAncestors(index.notes[id]?.folder ?? '')) {
        countsByFolder.set(folder, (countsByFolder.get(folder) ?? 0) + 1);
      }
    });
    return [...countsByFolder]
      .map(([folder, noteCount]) => ({ folder, noteCount }))
      .sort((first, second) => compareStrings(first.folder, second.folder));
  },
  /** Sums over the matching notes, and the word-count mean and median over those that were read. */
  overviewTotals(index: NoteIndex, ids: IdSet): OverviewTotals {
    const readWordCounts: number[] = [];
    let noteCount = 0;
    let totalBytes = 0;
    ids.forEach((id) => {
      const note = index.notes[id];
      noteCount += 1;
      totalBytes += note?.size ?? 0;
      // Unread notes are stored with zero words, which would pull the mean and median down.
      if (note && note.readError === undefined && !note.oversized) {
        readWordCounts.push(note.words);
      }
    });
    readWordCounts.sort((first, second) => first - second);
    const readNoteCount = readWordCounts.length;
    const totalWords = readWordCounts.reduce((sum, words) => sum + words, 0);
    if (readNoteCount === 0) {
      return { noteCount, readNoteCount, totalWords, totalBytes, meanWords: 0, medianWords: 0 };
    }
    return { noteCount, readNoteCount, totalWords, totalBytes, meanWords: totalWords / readNoteCount, medianWords: medianOfSorted(readWordCounts) };
  },
  /** Notes per frontmatter key, most used first, then by key. */
  frontmatterKeyCounts(index: NoteIndex, ids: IdSet): FrontmatterKeyCount[] {
    const countsByKey = new Map<string, number>();
    ids.forEach((id) => {
      for (const key of Object.keys(index.notes[id]?.fm ?? {})) {
        countsByKey.set(key, (countsByKey.get(key) ?? 0) + 1);
      }
    });
    return [...countsByKey]
      .map(([key, noteCount]) => ({ key, noteCount }))
      .sort((first, second) => second.noteCount - first.noteCount || compareStrings(first.key, second.key));
  },
  /** Type, coverage inputs and spelling variants of every frontmatter key. */
  frontmatterSummary: summarizeFrontmatter,
  /** Created and modified dates by month and day, the oldest, newest and stalest notes, and the copy detector (F9). */
  timeSummary: summarizeTime,
  /** Pairs of tags that share notes, most shared first. */
  tagPairs: summarizeTagPairs,
  /** Tags nested on `/`, each with the notes that have it or a tag below it. */
  tagTree: summarizeTagTree,
  /** The most used words with their occurrences and notes, with and without English stopwords. */
  wordCounts: summarizeWords,
  /** Resolved and broken links, most linked notes, orphans and external domains. */
  linkSummary: summarizeLinks,
  /** Tasks, code blocks by language, images, tables and headings. */
  contentSummary: summarizeContent,
  /** The notes behind each hygiene flag. */
  hygieneSummary: summarizeHygiene,
} satisfies Record<string, (index: NoteIndex, ids: IdSet) => unknown>;

/** 'a/b/c' gives ['a', 'a/b', 'a/b/c']. The root, '', gives nothing. */
function folderAndAncestors(folder: string): string[] {
  const segments = folder === '' ? [] : folder.split('/');
  return segments.map((_segment, position) => segments.slice(0, position + 1).join('/'));
}

/** Notes per scalar value of one key, a list's items counted once per note, most used first. Empty for an unknown key. */
function countFrontmatterValues(index: NoteIndex, ids: IdSet, key: string): FrontmatterValueCount[] {
  const countsByValueKey = new Map<string, FrontmatterValueCount>();
  ids.forEach((id) => {
    const fm = index.notes[id]?.fm;
    const valuesOnThisNote = new Map(scalarsOf(fm?.[key]).map((value) => [scalarKey(value), value]));
    for (const [valueKey, value] of valuesOnThisNote) {
      const entry = countsByValueKey.get(valueKey) ?? { value, noteCount: 0 };
      entry.noteCount++;
      countsByValueKey.set(valueKey, entry);
    }
  });
  return [...countsByValueKey]
    .sort(([firstKey, first], [secondKey, second]) => second.noteCount - first.noteCount || compareStrings(firstKey, secondKey))
    .map(([, entry]) => entry);
}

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
  /** Like `aggregate`, for the values of one frontmatter key, which a fixed view name cannot carry. */
  frontmatterValueCounts(key: string, matched: MatchedNotes): FrontmatterValueCount[];
  /**
   * The phrases a phrase filter matches against, or null while there are none, when such a filter
   * matches no note. It lives outside the note index because it is built later and freed on its own.
   */
  setPhraseIndex(phraseIndex: PhraseIndex | null): void;
}

// Enough for every view and filter menu on screen plus some history, without letting a long session grow without bound.
const MAX_MEMOISED_RESULTS = 64;

export function createFilterEngine(index: NoteIndex): FilterEngine {
  const matches = new BoundedMemo<MatchedNotes>(MAX_MEMOISED_RESULTS);
  const viewResults = new BoundedMemo<unknown>(MAX_MEMOISED_RESULTS);
  let memoGeneration = index.generation;
  let phraseIndex: PhraseIndex | null = null;
  // Part of the memo key of a filter with phrases only, so a new phrase index leaves other matches memoised.
  let phraseIndexVersion = 0;

  function forgetStaleResults() {
    if (memoGeneration !== index.generation) {
      matches.clear();
      viewResults.clear();
      memoGeneration = index.generation;
    }
  }

  function requireCurrent(matched: MatchedNotes) {
    forgetStaleResults();
    if (matched.generation !== index.generation) {
      throw new Error(`Cannot aggregate a match from index generation ${matched.generation} in generation ${index.generation}`);
    }
  }

  return {
    match(filter) {
      forgetStaleResults();
      const normalized = normalizeFilter(filter);
      const phraseKey = normalized.phrases ? `phrases ${phraseIndexVersion}:` : '';
      const memoKey = `${index.generation}:${phraseKey}${canonicalFilterKey(filter)}`;
      return matches.getOrCompute(memoKey, () => ({
        ids: matchNormalized(index, phraseIndex, normalized),
        generation: index.generation,
        memoKey,
      }));
    },
    aggregate(view, matched) {
      requireCurrent(matched);
      return viewResults.getOrCompute(`${view}\0${matched.memoKey}`, () => AGGREGATES[view](index, matched.ids)) as ViewData<
        typeof view
      >;
    },
    frontmatterValueCounts(key, matched) {
      requireCurrent(matched);
      return viewResults.getOrCompute(`frontmatterValues\0${key}\0${matched.memoKey}`, () =>
        countFrontmatterValues(index, matched.ids, key),
      ) as FrontmatterValueCount[];
    },
    setPhraseIndex(nextPhraseIndex) {
      if (nextPhraseIndex !== phraseIndex) {
        phraseIndex = nextPhraseIndex;
        phraseIndexVersion++;
      }
    },
  };
}

function matchNormalized(index: NoteIndex, phraseIndex: PhraseIndex | null, filter: NormalizedFilter): IdSet {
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
  if (filter.hygiene) {
    facetIds.push(index.hygieneIds(filter.hygiene));
  }
  if (filter.text !== null) {
    facetIds.push(textIds(index, filter.text));
  }
  if (filter.phrases) {
    facetIds.push(phraseIds(index, phraseIndex, filter.phrases));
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

/** Notes that use every phrase. None without a phrase index. */
function phraseIds(index: NoteIndex, phraseIndex: PhraseIndex | null, phrases: string[]): IdSet {
  if (!phraseIndex) {
    return emptyIdSet(index.noteCount);
  }
  return phrases.map((phrase) => idSetFromSortedIds(phraseIndex.noteIdsUsing(phrase), index.noteCount)).reduce(intersect);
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
