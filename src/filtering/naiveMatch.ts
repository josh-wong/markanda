import type { ParsedNote } from '../parsing/parsedNote';
import { countWords } from '../parsing/words';
import { LONG_FROM_WORDS, STUB_BELOW_WORDS, hasRealTitle, normalizedTitle, type HygieneFlag } from './hygiene';
import type { FilterState, FrontmatterCondition } from './filterState';

/**
 * The filter semantics written as a plain loop over every note, with no index, for tests
 * to compare the engine against. Deliberately shares no matching code with the engine.
 * Returns the paths of the matching notes, in input order.
 */
export function naiveMatchPaths(notes: readonly ParsedNote[], filter: FilterState): string[] {
  return notes.filter((note) => matchesNote(note, filter, notes)).map((note) => note.path);
}

function matchesNote(note: ParsedNote, filter: FilterState, allNotes: readonly ParsedNote[]): boolean {
  return (
    matchesFolders(note, filter.folders) &&
    matchesTags(note, filter.tags) &&
    filter.fm.every((condition) => matchesCondition(note, condition)) &&
    matchesDate(note, filter) &&
    matchesWords(note, filter.words) &&
    matchesHygiene(note, filter.hygiene, allNotes) &&
    matchesText(note, filter.text)
  );
}

function matchesFolders(note: ParsedNote, folders: string[]): boolean {
  if (folders.length === 0) {
    return true;
  }
  return folders.some((folder) => {
    const prefix = folder.replace(/^\/+|\/+$/g, '');
    return prefix === '' || note.folder === prefix || note.folder.startsWith(`${prefix}/`);
  });
}

function matchesTags(note: ParsedNote, tags: FilterState['tags']): boolean {
  if (tags.values.length === 0) {
    return true;
  }
  const noteTags = note.tags.map((tag) => tag.toLowerCase());
  // A tag also matches the tags nested under it, as the tag tree counts them.
  const hasTag = (tag: string) => noteTags.some((noteTag) => noteTag === tag.toLowerCase() || noteTag.startsWith(`${tag.toLowerCase()}/`));
  return tags.mode === 'all' ? tags.values.every(hasTag) : tags.values.some(hasTag);
}

function matchesCondition(note: ParsedNote, condition: FrontmatterCondition): boolean {
  const hasKey = note.fm !== null && Object.hasOwn(note.fm, condition.key);
  const rawValue = hasKey ? (note.fm as Record<string, unknown>)[condition.key] : undefined;
  const values: unknown[] = Array.isArray(rawValue) ? rawValue : [rawValue];
  switch (condition.op) {
    case 'eq':
      return hasKey && values.includes(condition.value);
    case 'in':
      return condition.value.length === 0 || (hasKey && condition.value.some((value) => values.includes(value)));
    case 'exists':
      return hasKey;
    case 'missing':
      return !hasKey;
    case 'range':
      return matchesRange(hasKey ? values : [], condition.value);
  }
}

function matchesRange(values: unknown[], range: { min?: number | string; max?: number | string }): boolean {
  const isUsable = (bound: unknown) => typeof bound === 'string' || (typeof bound === 'number' && !Number.isNaN(bound));
  const comparedType = isUsable(range.min) ? typeof range.min : isUsable(range.max) ? typeof range.max : null;
  if (comparedType === null) {
    return true;
  }
  const min = isUsable(range.min) && typeof range.min === comparedType ? range.min : undefined;
  const max = isUsable(range.max) && typeof range.max === comparedType ? range.max : undefined;
  return values.some(
    (value) =>
      typeof value === comparedType &&
      (min === undefined || (value as number | string) >= min) &&
      (max === undefined || (value as number | string) <= max),
  );
}

function matchesDate(note: ParsedNote, filter: FilterState): boolean {
  const { date } = filter;
  const firstMs = date?.from === undefined ? null : dayStartMs(date.from);
  const lastDayStartMs = date?.to === undefined ? null : dayStartMs(date.to);
  if (!date || (firstMs === null && lastDayStartMs === null)) {
    return true;
  }
  if (date.field === 'created' && note.createdSource === 'mtime' && !filter.includeFileDates) {
    return false;
  }
  const time = note[date.field];
  const isAfterStart = firstMs === null || time >= firstMs;
  const isBeforeEnd = lastDayStartMs === null || time < lastDayStartMs + 86_400_000;
  return isAfterStart && isBeforeEnd;
}

function dayStartMs(isoDay: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDay);
  if (!match) {
    return null;
  }
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  const midnightUtc = Date.UTC(year, month - 1, day);
  const roundTrip = new Date(midnightUtc);
  const isRealDate = roundTrip.getUTCFullYear() === year && roundTrip.getUTCMonth() === month - 1 && roundTrip.getUTCDate() === day;
  return isRealDate ? midnightUtc : null;
}

function matchesHygiene(note: ParsedNote, flag: HygieneFlag | undefined, allNotes: readonly ParsedNote[]): boolean {
  if (flag === undefined) {
    return true;
  }
  if (flag === 'duplicate-title') {
    const titleOf = (candidate: ParsedNote) => normalizedTitle(candidate.title);
    return hasRealTitle(note) && allNotes.filter((other) => hasRealTitle(other) && titleOf(other) === titleOf(note)).length > 1;
  }
  if (note.oversized || note.readError !== undefined) {
    return false;
  }
  const hasFrontmatterBlock = note.fm !== null || note.fmError !== undefined || note.fmUnsupported !== undefined;
  const isFlagged = {
    stub: note.words < STUB_BELOW_WORDS,
    long: note.words >= LONG_FROM_WORDS,
    'no-frontmatter': !hasFrontmatterBlock,
    'invalid-frontmatter': note.fmError !== undefined,
  };
  return isFlagged[flag];
}

function matchesWords(note: ParsedNote, words: FilterState['words']): boolean {
  const min = words?.min === undefined || Number.isNaN(words.min) ? -Infinity : words.min;
  const max = words?.max === undefined || Number.isNaN(words.max) ? Infinity : words.max;
  return note.words >= min && note.words <= max;
}

function matchesText(note: ParsedNote, text: string | undefined): boolean {
  const lowerText = text?.trim().toLowerCase() ?? '';
  if (lowerText === '') {
    return true;
  }
  const terms = [...countWords(lowerText).termCounts.keys()];
  const hasEveryTerm = terms.length > 0 && terms.every((term) => note.termCounts.has(term));
  return hasEveryTerm || note.title.toLowerCase().includes(lowerText);
}
