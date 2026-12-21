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

/** True when the date range is exactly `from` to `to` on `field`, which is what choosing that range again undoes. */
export function holdsDateRange(date: FilterState['date'], field: 'created' | 'modified', from: string, to: string): boolean {
  return date?.field === field && date.from === from && date.to === to;
}

/** Sets the date range, or removes the date filter when it already holds exactly that range. */
export function toggleDateRange(filter: FilterState, field: 'created' | 'modified', from: string, to: string): FilterState {
  return holdsDateRange(filter.date, field, from, to) ? withDateRange(filter, field, '', '') : withDateRange(filter, field, from, to);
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

/**
 * The removals and toggles below undo what a click on a chart or list added. A `holds` function says
 * whether the filter already has the choice, and a `toggle` function adds it or, when held, removes it.
 */

/** True when the filter already has `folder`. */
export function holdsFolder(filter: FilterState, folder: string): boolean {
  return filter.folders.includes(folder);
}

/** Adds `folder`, or removes it when the filter holds it. */
export function toggleFolder(filter: FilterState, folder: string): FilterState {
  return holdsFolder(filter, folder) ? { ...filter, folders: filter.folders.filter((candidate) => candidate !== folder) } : addFolder(filter, folder);
}

export function holdsTag(filter: FilterState, tag: string): boolean {
  return filter.tags.values.some((existing) => existing.toLowerCase() === tag.toLowerCase());
}

/** Adds the tag in the filter's current mode, or removes it, whatever its letter case, and keeps the other tags and the mode. */
export function toggleTag(filter: FilterState, tag: string): FilterState {
  if (!holdsTag(filter, tag)) {
    return addTag(filter, tag, filter.tags.mode);
  }
  const values = filter.tags.values.filter((existing) => existing.toLowerCase() !== tag.toLowerCase());
  return { ...filter, tags: { ...filter.tags, values } };
}

export function holdsTagPair(filter: FilterState, firstTag: string, secondTag: string): boolean {
  return holdsTag(filter, firstTag) && holdsTag(filter, secondTag);
}

/** Removes both tags when the filter holds both, and otherwise adds the pair as `addTagPair` does. */
export function toggleTagPair(filter: FilterState, firstTag: string, secondTag: string): FilterState {
  return holdsTagPair(filter, firstTag, secondTag) ? toggleTag(toggleTag(filter, firstTag), secondTag) : addTagPair(filter, firstTag, secondTag);
}

function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter((part) => part !== '');
}

/** True when the text search has every word of `word`, whatever its letter case. */
/** True when every word of `word` is in the text search. A blank `word` has no words, so it is always held and toggling it changes nothing. */
export function holdsTextWord(filter: FilterState, word: string): boolean {
  const held = new Set(wordsOf(filter.text ?? '').map((part) => part.toLowerCase()));
  return wordsOf(word).every((part) => held.has(part.toLowerCase()));
}

/**
 * Takes the words of `word` out of the text search and leaves its other words, in order. A text with no
 * word left is dropped, so the filter compares equal to one that never had a search.
 */
export function removeTextWord(filter: FilterState, word: string): FilterState {
  const removed = new Set(wordsOf(word).map((part) => part.toLowerCase()));
  const kept = wordsOf(filter.text ?? '').filter((part) => !removed.has(part.toLowerCase()));
  const rest = { ...filter };
  delete rest.text;
  return kept.length > 0 ? { ...rest, text: kept.join(' ') } : rest;
}

/** Adds the words of `word` to the text search, or removes them when all are held. A blank `word` returns the filter unchanged. */
export function toggleTextWord(filter: FilterState, word: string): FilterState {
  return holdsTextWord(filter, word) ? removeTextWord(filter, word) : addTextWord(filter, word);
}

/** True when the filter has `phrase`, ignoring case and extra spaces. */
export function holdsPhrase(filter: FilterState, phrase: string): boolean {
  return (filter.phrases ?? []).some((existing) => normalizePhrase(existing) === normalizePhrase(phrase));
}

/** Drops the `phrases` property with its last phrase, so the filter compares equal to one that never had any. */
export function removePhrase(filter: FilterState, phrase: string): FilterState {
  const { phrases: previousPhrases = [], ...rest } = filter;
  const kept = previousPhrases.filter((candidate) => normalizePhrase(candidate) !== normalizePhrase(phrase));
  return kept.length > 0 ? { ...rest, phrases: kept } : rest;
}

export function togglePhrase(filter: FilterState, phrase: string): FilterState {
  return holdsPhrase(filter, phrase) ? removePhrase(filter, phrase) : addPhrase(filter, phrase);
}

function conditionHoldsValue(condition: FilterState['fm'][number], key: string, value: FrontmatterScalar): boolean {
  if (condition.key !== key) {
    return false;
  }
  if (condition.op === 'eq') {
    return scalarKey(condition.value) === scalarKey(value);
  }
  return condition.op === 'in' && condition.value.some((candidate) => scalarKey(candidate) === scalarKey(value));
}

/** True when an `eq` condition on `key` has `value`, or an `in` condition on `key` lists it. */
export function holdsFrontmatterValue(filter: FilterState, key: string, value: FrontmatterScalar): boolean {
  return filter.fm.some((condition) => conditionHoldsValue(condition, key, value));
}

/**
 * Takes one value out of an either-or choice and leaves the other values: two left become one value,
 * and the last value takes the whole condition out. Leaves the filter alone when it does not hold the value.
 */
export function removeFrontmatterValue(filter: FilterState, key: string, value: FrontmatterScalar): FilterState {
  const position = filter.fm.findIndex((condition) => conditionHoldsValue(condition, key, value));
  const condition = filter.fm[position];
  if (!condition) {
    return filter;
  }
  const remaining = condition.op === 'in' ? condition.value.filter((candidate) => scalarKey(candidate) !== scalarKey(value)) : [];
  const [onlyValue] = remaining;
  const replacement = remaining.length === 0 ? [] : [remaining.length === 1 && onlyValue !== undefined ? { key, op: 'eq' as const, value: onlyValue } : { key, op: 'in' as const, value: remaining }];
  return { ...filter, fm: [...filter.fm.slice(0, position), ...replacement, ...filter.fm.slice(position + 1)] };
}

/** Adds `value` to the choices for `key`, or removes it when the filter holds it. */
export function toggleFrontmatterValue(filter: FilterState, key: string, value: FrontmatterScalar): FilterState {
  return holdsFrontmatterValue(filter, key, value) ? removeFrontmatterValue(filter, key, value) : addFrontmatterValue(filter, key, value);
}
