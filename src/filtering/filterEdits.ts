import { scalarKey, type FrontmatterScalar } from '../indexing/frontmatterValues';
import { normalizePhrase, type FilterState } from './filterState';

/** Each function returns a new filter and leaves its argument untouched. */

export function addFolder(filter: FilterState, folder: string): FilterState {
  return filter.folders.includes(folder) ? filter : { ...filter, folders: [...filter.folders, folder] };
}

/** `mode` replaces the current one, because a filter holds a single mode for all its tags. */
export function addTag(filter: FilterState, tag: string, mode: 'any' | 'all'): FilterState {
  const isPresent = filter.tags.values.some((existing) => existing.toLowerCase() === tag.toLowerCase());
  return { ...filter, tags: { mode, values: isPresent ? filter.tags.values : [...filter.tags.values, tag] } };
}

/**
 * Adds both tags of a pair. A filter with fewer than 2 tags becomes "all of", since one tag has no
 * meaningful mode and the notes shown should carry both; a filter with 2 or more keeps its mode,
 * so the pair never turns an "any of" filter into a stricter one.
 */
export function addTagPair(filter: FilterState, firstTag: string, secondTag: string): FilterState {
  const mode = filter.tags.values.length < 2 ? 'all' : filter.tags.mode;
  return addTag(addTag(filter, firstTag, mode), secondTag, mode);
}

/** A second value of a key joins the first as one either-or choice, instead of becoming a condition no note can meet. */
export function addFrontmatterValue(filter: FilterState, key: string, value: FrontmatterScalar): FilterState {
  const position = filter.fm.findIndex((condition) => condition.key === key && (condition.op === 'eq' || condition.op === 'in'));
  const existing = filter.fm[position];
  if (!existing || (existing.op !== 'eq' && existing.op !== 'in')) {
    return { ...filter, fm: [...filter.fm, { key, op: 'eq', value }] };
  }
  const values = existing.op === 'eq' ? [existing.value] : existing.value;
  if (values.some((candidate) => scalarKey(candidate) === scalarKey(value))) {
    return filter;
  }
  const merged = { key, op: 'in' as const, value: [...values, value] };
  return { ...filter, fm: filter.fm.map((condition, index) => (index === position ? merged : condition)) };
}

/** Adds the condition once. It replaces the opposite presence condition on the same key, which could never match a note. */
export function addFrontmatterPresence(filter: FilterState, key: string, op: 'exists' | 'missing'): FilterState {
  const oppositeOp = op === 'exists' ? 'missing' : 'exists';
  const kept = filter.fm.filter((condition) => !(condition.key === key && condition.op === oppositeOp));
  const isPresent = kept.some((condition) => condition.key === key && condition.op === op);
  if (isPresent) {
    // Return the same object when nothing changed, so a repeated click is not seen as a new filter.
    return kept.length === filter.fm.length ? filter : { ...filter, fm: kept };
  }
  return { ...filter, fm: [...kept, { key, op }] };
}

/**
 * Adds the words of `word`, which may be a phrase, to the text search, which holds notes with
 * every word of it. Words the text already has are skipped, whatever their letter case, and the
 * same filter comes back when none is new.
 */
export function addTextWord(filter: FilterState, word: string): FilterState {
  const words = (filter.text ?? '').split(/\s+/).filter((existing) => existing !== '');
  const lowerWords = new Set(words.map((existing) => existing.toLowerCase()));
  const newWords: string[] = [];
  for (const part of word.split(/\s+/)) {
    if (part !== '' && !lowerWords.has(part.toLowerCase())) {
      lowerWords.add(part.toLowerCase());
      newWords.push(part);
    }
  }
  if (newWords.length === 0) {
    return filter;
  }
  return { ...filter, text: [...words, ...newWords].join(' ') };
}

/** Narrows the filter to notes that use the phrase. The same filter comes back when it already has the phrase, whatever its letter case or spacing. */
export function addPhrase(filter: FilterState, phrase: string): FilterState {
  const phrases = filter.phrases ?? [];
  const normalized = normalizePhrase(phrase);
  if (normalized === '' || phrases.some((existing) => normalizePhrase(existing) === normalized)) {
    return filter;
  }
  return { ...filter, phrases: [...phrases, phrase] };
}

/** Blank bounds are open. Two blank bounds remove the date filter. Bounds given in the wrong order swap, as ISO dates sort as text. */
export function withDateRange(filter: FilterState, field: 'created' | 'modified', from: string, to: string): FilterState {
  const rest = { ...filter };
  delete rest.date;
  if (from === '' && to === '') {
    return rest;
  }
  const [earliest, latest] = from !== '' && to !== '' && from > to ? [to, from] : [from, to];
  return { ...rest, date: { field, ...(earliest !== '' && { from: earliest }), ...(latest !== '' && { to: latest }) } };
}

/** Blank, non-numeric, negative and fractional bounds are open. Two open bounds remove the word-count filter. Bounds in the wrong order swap. */
export function withWordRange(filter: FilterState, minText: string, maxText: string): FilterState {
  const rest = { ...filter };
  delete rest.words;
  const bounds = [parseBound(minText), parseBound(maxText)];
  if (bounds[0] === undefined && bounds[1] === undefined) {
    return rest;
  }
  const [min, max] = bounds[0] !== undefined && bounds[1] !== undefined && bounds[0] > bounds[1] ? [bounds[1], bounds[0]] : bounds;
  return { ...rest, words: { ...(min !== undefined && { min }), ...(max !== undefined && { max }) } };
}

function parseBound(text: string): number | undefined {
  const bound = text.trim() === '' ? NaN : Number(text);
  return Number.isInteger(bound) && bound >= 0 ? bound : undefined;
}
