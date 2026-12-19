import { compareStrings } from '../filtering/filterState';
import { idsWithHygieneFlag, type HygieneFlag } from '../filtering/hygiene';
import { emptyIdSet, fullIdSet, idSetFromIds, idSetFromSortedIds, type IdSet } from '../filtering/idSet';
import type { ParsedNote } from '../parsing/parsedNote';
import { buildLinkGraph, type LinkGraph } from './linkGraph';
import { scalarKey, scalarsOf, type FrontmatterScalar } from './frontmatterValues';
import type { Vocabulary } from './vocabulary';

/**
 * The design doc's `NoteRecord`: a parsed note once the main thread has given it an id and
 * turned its term counts into ids. `links` are as written; `NoteIndex.linkGraph` resolves them.
 */
export interface NoteRecord extends Omit<ParsedNote, 'termCounts' | 'phraseCounts'> {
  /** Position in every id set. Valid only for the generation it was read in, so never store it. */
  id: number;
  /** Pairs of `[termId, count, termId, count, ...]`, with ids from the index's vocabulary. */
  terms: Uint32Array;
}

/**
 * The in-memory index of one scan. Batches append notes, and every lookup reflects all of
 * them; `generation` rises on every change so callers can tell a stale result from a
 * current one. Lookups return id sets and are built when first asked for.
 */
export class NoteIndex {
  private records: NoteRecord[] = [];
  private currentGeneration = 0;
  private idsByPath: Map<string, number> | null = null;
  private resolvedLinks: { generation: number; graph: LinkGraph } | null = null;
  // Postings hold ids in ascending order, because ids are appended in order.
  private readonly idsByTag = new Map<string, number[]>();
  private readonly tagSpellings = new Map<string, string>();
  private readonly idsByFrontmatterKey = new Map<string, number[]>();
  private readonly idsByFrontmatterValue = new Map<string, Map<string, number[]>>();
  private readonly idsByTerm = new Map<number, number[]>();
  /** Lookups built on first use, dropped whenever the generation rises. */
  private readonly builtLookups = new Map<string, IdSet | ValueOrder>();

  constructor(private readonly vocabulary: Vocabulary) {}

  get notes(): readonly NoteRecord[] {
    return this.records;
  }

  get noteCount(): number {
    return this.records.length;
  }

  /** The note at the path, or undefined when no note has it, such as after a rescan removed the file. */
  noteAtPath(path: string): NoteRecord | undefined {
    if (!this.idsByPath) {
      this.idsByPath = new Map(this.records.map((record) => [record.path, record.id]));
    }
    const id = this.idsByPath.get(path);
    return id === undefined ? undefined : this.records[id];
  }

  /**
   * Every link resolved against the notes held now. Resolution depends on which notes exist, so the
   * graph is rebuilt on first use after any change and never stored. An empty index gives an empty graph.
   */
  linkGraph(): LinkGraph {
    if (this.resolvedLinks?.generation !== this.currentGeneration) {
      this.resolvedLinks = { generation: this.currentGeneration, graph: buildLinkGraph(this.records) };
    }
    return this.resolvedLinks.graph;
  }

  /** How many different terms the index's vocabulary holds. Every term id in a record is below it. */
  get vocabularySize(): number {
    return this.vocabulary.size;
  }

  /** The text of a term id from a record's `terms`. Undefined for an id the vocabulary never assigned. */
  termOf(termId: number): string | undefined {
    return this.vocabulary.termOf(termId);
  }

  /** Rises on every batch merge and every id reassignment. */
  get generation(): number {
    return this.currentGeneration;
  }

  /** Gives each note the next free id, in batch order, and interns its terms into the vocabulary. */
  addBatch(parsedNotes: readonly ParsedNote[]): void {
    this.appendRecords(parsedNotes.map((parsedNote, offset) => this.toRecord(parsedNote, this.records.length + offset)));
  }

  /**
   * Gives each note the next free id, in batch order. The notes' term ids must come from this
   * index's vocabulary, as the cache's do, so they are kept as they are.
   */
  addCachedBatch(cachedNotes: readonly Omit<NoteRecord, 'id'>[]): void {
    this.appendRecords(cachedNotes.map((cachedNote, offset) => ({ ...cachedNote, id: this.records.length + offset })));
  }

  /**
   * Reassigns ids so that id order is path order, and rebuilds every lookup on the new ids.
   * Called once a scan finishes, so the Notes list and every tie-break follow the paths.
   */
  reassignIdsByPath(): void {
    const sortedRecords = [...this.records].sort((first, second) => compareStrings(first.path, second.path));
    this.records = sortedRecords.map((record, id) => ({ ...record, id }));
    this.idsByTag.clear();
    this.tagSpellings.clear();
    this.idsByFrontmatterKey.clear();
    this.idsByFrontmatterValue.clear();
    this.idsByTerm.clear();
    for (const record of this.records) {
      this.addToPostings(record);
    }
    this.markChanged();
  }

  allIds(): IdSet {
    return this.buildOnce('all', () => fullIdSet(this.noteCount));
  }

  /** Expects a prefix from `normalizeFolderPrefix`. The root prefix '' matches every note. */
  folderIds(prefix: string): IdSet {
    if (prefix === '') {
      return this.allIds();
    }
    return this.buildOnce(`folder\0${prefix}`, () => {
      const nestedPrefix = `${prefix}/`;
      const ids = this.records
        .filter((record) => record.folder === prefix || record.folder.startsWith(nestedPrefix))
        .map((record) => record.id);
      return idSetFromSortedIds(ids, this.noteCount);
    });
  }

  /**
   * Notes with the tag or any tag nested under it, so `project` matches `project/alpha` as the
   * tag tree counts it. Expects a lowercased tag. Empty for an unknown tag.
   */
  tagIds(lowerTag: string): IdSet {
    return this.buildOnce(`tag\0${lowerTag}`, () => {
      const nestedPrefix = `${lowerTag}/`;
      const ids = new Set<number>();
      for (const [tag, tagNoteIds] of this.idsByTag) {
        if (tag === lowerTag || tag.startsWith(nestedPrefix)) {
          tagNoteIds.forEach((id) => ids.add(id));
        }
      }
      return idSetFromSortedIds([...ids].sort((first, second) => first - second), this.noteCount);
    });
  }

  /** The spelling the tag had on the first note, in id order, that carries it. Undefined for an unknown tag. */
  tagSpelling(lowerTag: string): string | undefined {
    return this.tagSpellings.get(lowerTag);
  }

  /** Notes whose frontmatter has the key, whatever its value, null included. */
  frontmatterKeyIds(key: string): IdSet {
    return this.postingsIdSet(`fmKey\0${key}`, this.idsByFrontmatterKey.get(key));
  }

  /** Notes where the key's value, or an item of its list, is the same value by SameValueZero. */
  frontmatterValueIds(key: string, value: FrontmatterScalar): IdSet {
    const valueKey = scalarKey(value);
    return this.postingsIdSet(`fmValue\0${key}\0${valueKey}`, this.idsByFrontmatterValue.get(key)?.get(valueKey));
  }

  /**
   * Notes where the key's value, or an item of its list, lies within the inclusive bounds.
   * Values compare as numbers when the bounds are numbers and as strings in code-unit order
   * when they are strings; values of the other type never match. Expects at least one bound.
   */
  frontmatterRangeIds(key: string, min: number | string | undefined, max: number | string | undefined): IdSet {
    const comparedType = typeof (min ?? max) === 'number' ? 'number' : 'string';
    const order = this.buildOnce(`fmOrder\0${comparedType}\0${key}`, () => {
      const entries: ValueEntry[] = [];
      for (const id of this.frontmatterKeyIds(key).toArray()) {
        const fm = this.records[id]?.fm as Record<string, unknown>;
        for (const value of scalarsOf(fm[key])) {
          if (typeof value === comparedType && !Number.isNaN(value)) {
            entries.push({ value: value as number | string, id });
          }
        }
      }
      return new ValueOrder(entries);
    }) as ValueOrder;
    return order.idsBetween(min, max, this.noteCount);
  }

  /** Notes whose created or modified time, in ms since the epoch, lies within the inclusive bounds. */
  dateRangeIds(field: 'created' | 'modified', firstMs: number, lastMs: number): IdSet {
    const order = this.buildOnce(`dateOrder\0${field}`, () =>
      new ValueOrder(this.records.map((record) => ({ value: record[field], id: record.id }))),
    ) as ValueOrder;
    return order.idsBetween(firstMs, lastMs, this.noteCount);
  }

  /** Notes whose created date came from frontmatter or the file name, not the file date (F9). */
  reliableCreatedIds(): IdSet {
    return this.buildOnce('reliableCreated', () => {
      const ids = this.records.filter((record) => record.createdSource !== 'mtime').map((record) => record.id);
      return idSetFromSortedIds(ids, this.noteCount);
    });
  }

  wordCountRangeIds(min: number, max: number): IdSet {
    const order = this.buildOnce('wordOrder', () =>
      new ValueOrder(this.records.map((record) => ({ value: record.words, id: record.id }))),
    ) as ValueOrder;
    return order.idsBetween(min, max, this.noteCount);
  }

  /** Notes with the hygiene flag. A duplicate title is judged against every note in the index. */
  hygieneIds(flag: HygieneFlag): IdSet {
    return this.buildOnce(`hygiene\0${flag}`, () => idSetFromSortedIds(idsWithHygieneFlag(this.records, flag), this.noteCount));
  }

  /** Notes containing the term, which must be lowercase as the parser stores it. Empty for a term no note holds. */
  termIds(term: string): IdSet {
    const termId = this.vocabulary.idOf(term);
    return this.postingsIdSet(`term\0${term}`, termId === undefined ? undefined : this.idsByTerm.get(termId));
  }

  /** Notes whose title contains the lowercased text. */
  titleIds(lowerText: string): IdSet {
    return this.buildOnce(`title\0${lowerText}`, () => {
      const ids = this.records
        .filter((record) => record.title.toLowerCase().includes(lowerText))
        .map((record) => record.id);
      return idSetFromSortedIds(ids, this.noteCount);
    });
  }

  /**
   * Interns the note's terms in code-unit order and keeps the pairs in id order. The parser counts
   * terms in reading order, which the vocabulary and the record would otherwise keep, and the
   * cache stores both, so together they would spell out the note's text.
   */
  private toRecord(parsedNote: ParsedNote, id: number): NoteRecord {
    // Phrases are dropped here so no path can put them in a record, and from there in the cache.
    const { termCounts, ...fields } = parsedNote;
    delete fields.phraseCounts;
    const idCountPairs = [...termCounts]
      .sort(([firstTerm], [secondTerm]) => (firstTerm < secondTerm ? -1 : 1))
      .map(([term, count]) => [this.vocabulary.intern(term), count] as const)
      .sort(([firstId], [secondId]) => firstId - secondId);
    const terms = new Uint32Array(idCountPairs.length * 2);
    idCountPairs.forEach(([termId, count], pairIndex) => {
      terms[pairIndex * 2] = termId;
      terms[pairIndex * 2 + 1] = count;
    });
    return { ...fields, id, terms };
  }

  private appendRecords(records: NoteRecord[]): void {
    for (const record of records) {
      this.records.push(record);
      this.addToPostings(record);
    }
    this.markChanged();
  }

  private addToPostings(record: NoteRecord): void {
    const { id } = record;
    for (const tag of record.tags) {
      const lowerTag = tag.toLowerCase();
      appendId(this.idsByTag, lowerTag, id);
      if (!this.tagSpellings.has(lowerTag)) {
        this.tagSpellings.set(lowerTag, tag);
      }
    }
    for (const [key, value] of Object.entries(record.fm ?? {})) {
      appendId(this.idsByFrontmatterKey, key, id);
      let idsByValue = this.idsByFrontmatterValue.get(key);
      if (!idsByValue) {
        idsByValue = new Map();
        this.idsByFrontmatterValue.set(key, idsByValue);
      }
      for (const scalar of scalarsOf(value)) {
        appendId(idsByValue, scalarKey(scalar), id);
      }
    }
    for (let position = 0; position < record.terms.length; position += 2) {
      appendId(this.idsByTerm, record.terms[position] as number, id);
    }
  }

  private markChanged(): void {
    this.currentGeneration++;
    this.builtLookups.clear();
    this.idsByPath = null;
  }

  private postingsIdSet(cacheKey: string, sortedIds: number[] | undefined): IdSet {
    if (!sortedIds) {
      return emptyIdSet(this.noteCount);
    }
    return this.buildOnce(cacheKey, () => idSetFromSortedIds(sortedIds, this.noteCount));
  }

  private buildOnce<Lookup extends IdSet | ValueOrder>(cacheKey: string, build: () => Lookup): Lookup {
    let lookup = this.builtLookups.get(cacheKey);
    if (!lookup) {
      lookup = build();
      this.builtLookups.set(cacheKey, lookup);
    }
    return lookup as Lookup;
  }
}

/** Skips the id when it is already last, so a note listing a tag or value twice is posted once. */
function appendId<Key>(postings: Map<Key, number[]>, key: Key, id: number): void {
  const ids = postings.get(key);
  if (!ids) {
    postings.set(key, [id]);
  } else if (ids[ids.length - 1] !== id) {
    ids.push(id);
  }
}

interface ValueEntry {
  value: number | string;
  id: number;
}

/** Ids sorted by one value per entry, so a range is two binary searches. A note may have several entries. */
class ValueOrder {
  private readonly entries: ValueEntry[];

  /** Expects every value to be of one type, and no NaN. */
  constructor(entries: ValueEntry[]) {
    this.entries = entries.sort((first, second) => (first.value < second.value ? -1 : first.value > second.value ? 1 : 0));
  }

  /** Ids with a value from `min` to `max`, both inclusive; an undefined bound is open. */
  idsBetween(min: number | string | undefined, max: number | string | undefined, noteCount: number): IdSet {
    const begin = min === undefined ? 0 : this.firstIndexWhere((value) => value >= min);
    const end = max === undefined ? this.entries.length : this.firstIndexWhere((value) => value > max);
    const ids: number[] = [];
    for (let index = begin; index < end; index++) {
      ids.push((this.entries[index] as ValueEntry).id);
    }
    return idSetFromIds(ids, noteCount);
  }

  /** Binary search for the first entry whose value passes, given that once one passes every later one does. */
  private firstIndexWhere(passes: (value: number | string) => boolean): number {
    let low = 0;
    let high = this.entries.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (passes((this.entries[middle] as ValueEntry).value)) {
        high = middle;
      } else {
        low = middle + 1;
      }
    }
    return low;
  }
}
