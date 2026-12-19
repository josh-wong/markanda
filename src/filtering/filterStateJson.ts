import { HYGIENE_FLAGS } from './hygiene';
import { normalizePhrase, type FilterState, type FrontmatterCondition, type FrontmatterRange } from './filterState';
import type { FrontmatterScalar } from '../indexing/frontmatterValues';

/**
 * A filter read back from JSON that came from a link or from local storage, both of which
 * can be edited by hand. Returns null when the value is not a filter, rather than repairing
 * it, so a damaged link applies nothing. Unknown properties are dropped, and a number bound
 * that JSON could not carry (NaN or Infinity became null) counts as absent.
 */
export function readFilterState(value: unknown): FilterState | null {
  const record = asRecord(value);
  const tags = asRecord(record?.tags);
  if (
    !record ||
    !tags ||
    !isStringArray(record.folders) ||
    !isStringArray(tags.values) ||
    (tags.mode !== 'any' && tags.mode !== 'all') ||
    !Array.isArray(record.fm) ||
    typeof record.includeFileDates !== 'boolean'
  ) {
    return null;
  }
  const conditions = record.fm.map(readCondition);
  if (conditions.some((condition) => condition === null)) {
    return null;
  }
  const filter: FilterState = {
    folders: record.folders,
    tags: { mode: tags.mode, values: tags.values },
    fm: conditions as FrontmatterCondition[],
    includeFileDates: record.includeFileDates,
  };
  return withOptionalFacets(filter, record);
}

/** Adds each optional facet that is present. Null when a present facet is malformed. */
function withOptionalFacets(filter: FilterState, record: Record<string, unknown>): FilterState | null {
  if (record.date !== undefined) {
    const date = asRecord(record.date);
    if (!date || (date.field !== 'created' && date.field !== 'modified') || !isOptional(date.from, isString) || !isOptional(date.to, isString)) {
      return null;
    }
    if (date.from !== undefined || date.to !== undefined) {
      filter.date = { field: date.field, ...(date.from !== undefined && { from: date.from as string }), ...(date.to !== undefined && { to: date.to as string }) };
    }
  }
  if (record.words !== undefined) {
    const words = asRecord(record.words);
    if (!words) {
      return null;
    }
    const min = typeof words.min === 'number' && Number.isFinite(words.min) ? words.min : undefined;
    const max = typeof words.max === 'number' && Number.isFinite(words.max) ? words.max : undefined;
    if (min !== undefined || max !== undefined) {
      filter.words = { ...(min !== undefined && { min }), ...(max !== undefined && { max }) };
    }
  }
  if (record.hygiene !== undefined) {
    const flag = HYGIENE_FLAGS.find((candidate) => candidate === record.hygiene);
    if (!flag) {
      return null;
    }
    filter.hygiene = flag;
  }
  if (record.text !== undefined) {
    if (typeof record.text !== 'string') {
      return null;
    }
    filter.text = record.text;
  }
  if (record.phrases !== undefined) {
    if (!isStringArray(record.phrases)) {
      return null;
    }
    const phrases = distinctPhrases(record.phrases);
    if (phrases.length > 0) {
      filter.phrases = phrases;
    }
  }
  return filter;
}

/**
 * Drops blank phrases and keeps the first spelling of each phrase, as `addPhrase` would have,
 * so the chips and the phrase build agree with the engine. Empty when every phrase is blank.
 */
function distinctPhrases(phrases: string[]): string[] {
  const seen = new Set<string>();
  return phrases.filter((phrase) => {
    const normalized = normalizePhrase(phrase);
    if (normalized === '' || seen.has(normalized)) {
      return false;
    }
    seen.add(normalized);
    return true;
  });
}

function readCondition(value: unknown): FrontmatterCondition | null {
  const record = asRecord(value);
  if (!record || typeof record.key !== 'string') {
    return null;
  }
  const { key } = record;
  switch (record.op) {
    case 'exists':
    case 'missing':
      return { key, op: record.op };
    case 'eq':
      return isScalar(record.value) ? { key, op: 'eq', value: record.value } : null;
    case 'in':
      return Array.isArray(record.value) && record.value.every(isScalar) ? { key, op: 'in', value: record.value } : null;
    case 'range': {
      const range = readRange(record.value);
      return range ? { key, op: 'range', value: range } : null;
    }
    default:
      return null;
  }
}

/** Both bounds must be numbers, or both strings. A bound that is absent is left out. Null when neither bound is present. */
function readRange(value: unknown): FrontmatterRange | null {
  const record = asRecord(value);
  if (!record) {
    return null;
  }
  const bounds = [record.min, record.max].filter((bound) => bound !== undefined);
  if (bounds.length === 0) {
    return null;
  }
  if (bounds.every(isString)) {
    return { ...(record.min !== undefined && { min: record.min as string }), ...(record.max !== undefined && { max: record.max as string }) };
  }
  if (bounds.every(isFiniteNumber)) {
    return { ...(record.min !== undefined && { min: record.min as number }), ...(record.max !== undefined && { max: record.max as number }) };
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isOptional(value: unknown, isValid: (candidate: unknown) => boolean): boolean {
  return value === undefined || isValid(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function isScalar(value: unknown): value is FrontmatterScalar {
  return value === null || isString(value) || isFiniteNumber(value) || typeof value === 'boolean';
}
