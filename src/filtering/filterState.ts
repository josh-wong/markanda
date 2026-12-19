import { scalarKey, type FrontmatterScalar } from '../indexing/frontmatterValues';
import type { HygieneFlag } from './hygiene';

/** Inclusive bounds. The type of `min`, or of `max` when `min` is absent, decides whether values compare as numbers or strings. */
export type FrontmatterRange = { min?: number; max?: number } | { min?: string; max?: string };

/** Each entry is its own facet. A list value matches when any of its items does. */
export type FrontmatterCondition =
  | { key: string; op: 'eq'; value: FrontmatterScalar }
  | { key: string; op: 'in'; value: FrontmatterScalar[] }
  | { key: string; op: 'exists' }
  | { key: string; op: 'missing' }
  | { key: string; op: 'range'; value: FrontmatterRange };

/**
 * The one global filter. Values within a facet combine with OR, except tags in `all` mode,
 * and facets combine with AND. An empty list, a range with no usable bound, or blank text
 * leaves its facet unapplied.
 */
export interface FilterState {
  /** Folder path prefixes: 'Daily' matches 'Daily' and 'Daily/Archive' but not 'Daily notes'. */
  folders: string[];
  /** Compared without regard to letter case. */
  tags: { mode: 'any' | 'all'; values: string[] };
  fm: FrontmatterCondition[];
  /** `YYYY-MM-DD` bounds in UTC, both inclusive. A malformed bound is ignored. */
  date?: { field: 'created' | 'modified'; from?: string; to?: string };
  /** Inclusive word-count bounds. A NaN bound is ignored. */
  words?: { min?: number; max?: number };
  /** Matches notes with the hygiene flag, which the Hygiene view sets to open its notes in the Notes list. */
  hygiene?: HygieneFlag;
  /** Matches notes holding every word of the text, or whose title contains the text, without regard to letter case. */
  text?: string;
  /**
   * Matches notes that use every phrase, as the Words view counts them, so a phrase narrows rather
   * than widens like other facet values. Needs the phrase index, and matches no note without one.
   */
  phrases?: string[];
  /** When off, a created-date range never matches a note whose created date fell back to the file date (F9). */
  includeFileDates: boolean;
}

export const EMPTY_FILTER: FilterState = {
  folders: [],
  tags: { mode: 'any', values: [] },
  fm: [],
  includeFileDates: false,
};

/** A facet whose own entry a filter menu leaves out of its counts. `fmKey` names one frontmatter key. */
export type Facet = 'folders' | 'tags' | 'date' | 'words' | 'hygiene' | 'text' | { fmKey: string };

/** The filter with one facet removed, for counts that show what each choice in that facet would add. */
export function withoutFacet(filter: FilterState, facet: Facet): FilterState {
  if (typeof facet === 'object') {
    return { ...filter, fm: filter.fm.filter((condition) => condition.key !== facet.fmKey) };
  }
  switch (facet) {
    case 'folders':
      return { ...filter, folders: [] };
    case 'tags':
      return { ...filter, tags: { ...filter.tags, values: [] } };
    case 'date':
    case 'words':
    case 'hygiene':
    case 'text': {
      const rest = { ...filter };
      delete rest[facet];
      return rest;
    }
  }
}

/**
 * The filter with every choice that cannot change the result resolved: unapplied facets
 * are null, values are sorted and deduplicated, tags and text are lowercased, and dates
 * are milliseconds. Two filters that match the same notes by construction normalise alike.
 */
export interface NormalizedFilter {
  folders: string[] | null;
  tags: { mode: 'any' | 'all'; values: string[] } | null;
  fm: NormalizedCondition[];
  date: { field: 'created' | 'modified'; firstMs: number; lastMs: number; isReliableOnly: boolean } | null;
  words: { min: number; max: number } | null;
  hygiene: HygieneFlag | null;
  text: string | null;
  phrases: string[] | null;
}

/** `eq` becomes a one-value `in`, and a range keeps only the bounds of the type it compares by. */
export type NormalizedCondition =
  | { key: string; op: 'in'; values: FrontmatterScalar[] }
  | { key: string; op: 'exists' | 'missing' }
  | { key: string; op: 'range'; min?: number | string; max?: number | string };

export function normalizeFilter(filter: FilterState): NormalizedFilter {
  const folders = sortedUnique(filter.folders.map(normalizeFolderPrefix));
  const tagValues = sortedUnique(filter.tags.values.map((tag) => tag.toLowerCase()));
  const text = filter.text?.trim().toLowerCase() ?? '';
  const phrases = sortedUnique((filter.phrases ?? []).map(normalizePhrase).filter((phrase) => phrase !== ''));
  return {
    folders: folders.length > 0 ? folders : null,
    tags: tagValues.length > 0 ? { mode: filter.tags.mode, values: tagValues } : null,
    fm: normalizeConditions(filter.fm),
    date: normalizeDate(filter),
    words: normalizeWords(filter.words),
    hygiene: filter.hygiene ?? null,
    text: text === '' ? null : text,
    phrases: phrases.length > 0 ? phrases : null,
  };
}

/** The spelling the phrase index stores: lowercase words joined by single spaces. */
export function normalizePhrase(phrase: string): string {
  return phrase.trim().toLowerCase().split(/\s+/).join(' ');
}

/** A string that is equal for two filters when they normalise alike, for memoising results. */
export function canonicalFilterKey(filter: FilterState): string {
  const normalized = normalizeFilter(filter);
  const fm = normalized.fm.map((condition) =>
    condition.op === 'in' ? { ...condition, values: condition.values.map(scalarKey) } : condition,
  );
  return stringifyWithInfinities({ ...normalized, fm });
}

/** JSON.stringify writes Infinity and -Infinity as null, which would make `{ min: Infinity }` and an absent bound one key. */
function stringifyWithInfinities(value: unknown): string {
  return JSON.stringify(value, (_key, nested: unknown) =>
    typeof nested === 'number' && !Number.isFinite(nested) ? String(nested) : nested,
  );
}

/** Drops leading and trailing slashes, so 'Daily/' and 'Daily' are one prefix, and '/' is the root. */
export function normalizeFolderPrefix(prefix: string): string {
  return prefix.replace(/^\/+|\/+$/g, '');
}

/** Midnight UTC of a real `YYYY-MM-DD` date, or null for anything else, including 2026-02-31. */
export function parseIsoDay(isoDay: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) {
    return null;
  }
  const midnightUtc = Date.parse(isoDay);
  if (Number.isNaN(midnightUtc) || !new Date(midnightUtc).toISOString().startsWith(isoDay)) {
    return null;
  }
  return midnightUtc;
}

const MILLISECONDS_PER_DAY = 86_400_000;

function normalizeDate({ date, includeFileDates }: FilterState): NormalizedFilter['date'] {
  const firstDayMs = date?.from === undefined ? null : parseIsoDay(date.from);
  const lastDayMs = date?.to === undefined ? null : parseIsoDay(date.to);
  if (!date || (firstDayMs === null && lastDayMs === null)) {
    return null;
  }
  return {
    field: date.field,
    firstMs: firstDayMs ?? -Infinity,
    lastMs: lastDayMs === null ? Infinity : lastDayMs + MILLISECONDS_PER_DAY - 1,
    isReliableOnly: date.field === 'created' && !includeFileDates,
  };
}

function normalizeWords(words: FilterState['words']): NormalizedFilter['words'] {
  const min = words?.min === undefined || Number.isNaN(words.min) ? null : words.min;
  const max = words?.max === undefined || Number.isNaN(words.max) ? null : words.max;
  if (min === null && max === null) {
    return null;
  }
  return { min: min ?? -Infinity, max: max ?? Infinity };
}

function normalizeConditions(conditions: FrontmatterCondition[]): NormalizedCondition[] {
  const normalized: NormalizedCondition[] = [];
  for (const condition of conditions) {
    const normalizedCondition = normalizeCondition(condition);
    if (normalizedCondition) {
      normalized.push(normalizedCondition);
    }
  }
  const withKeys = normalized.map((condition) => ({ condition, sortKey: stringifyWithInfinities(conditionSortKey(condition)) }));
  withKeys.sort((first, second) => compareStrings(first.sortKey, second.sortKey));
  return withKeys
    .filter((entry, index) => index === 0 || entry.sortKey !== withKeys[index - 1]?.sortKey)
    .map((entry) => entry.condition);
}

/** Null when the condition leaves its facet unapplied: an empty `in`, or a range with no usable bound. */
function normalizeCondition(condition: FrontmatterCondition): NormalizedCondition | null {
  switch (condition.op) {
    case 'eq':
      return { key: condition.key, op: 'in', values: [condition.value] };
    case 'in': {
      if (condition.value.length === 0) {
        return null;
      }
      const valuesByKey = new Map(condition.value.map((value) => [scalarKey(value), value]));
      const sortedKeys = [...valuesByKey.keys()].sort(compareStrings);
      return { key: condition.key, op: 'in', values: sortedKeys.map((key) => valuesByKey.get(key) as FrontmatterScalar) };
    }
    case 'exists':
    case 'missing':
      return { key: condition.key, op: condition.op };
    case 'range':
      return normalizeRange(condition.key, condition.value);
  }
}

function normalizeRange(key: string, range: FrontmatterRange): NormalizedCondition | null {
  const isUsable = (bound: unknown) =>
    typeof bound === 'string' || (typeof bound === 'number' && !Number.isNaN(bound));
  const comparedType = isUsable(range.min) ? typeof range.min : isUsable(range.max) ? typeof range.max : null;
  if (comparedType === null) {
    return null;
  }
  const keepsBound = (bound: unknown) => isUsable(bound) && typeof bound === comparedType;
  return {
    key,
    op: 'range',
    ...(keepsBound(range.min) && { min: range.min }),
    ...(keepsBound(range.max) && { max: range.max }),
  };
}

function conditionSortKey(condition: NormalizedCondition): unknown[] {
  if (condition.op === 'in') {
    return [condition.key, condition.op, condition.values.map(scalarKey)];
  }
  if (condition.op === 'range') {
    return [condition.key, condition.op, typeof condition.min, condition.min ?? null, typeof condition.max, condition.max ?? null];
  }
  return [condition.key, condition.op];
}

function sortedUnique(values: string[]): string[] {
  return [...new Set(values)].sort(compareStrings);
}

/** Code-unit order, which is stable across locales, unlike `localeCompare`. */
export function compareStrings(first: string, second: string): number {
  return first < second ? -1 : first > second ? 1 : 0;
}

/** A tag such as `/` has no name to show, so the tag counts, tag tree and tag pairs leave it out. */
export function isOnlySeparators(tag: string): boolean {
  return tag.replaceAll('/', '') === '';
}
