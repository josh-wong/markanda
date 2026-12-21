import type { FrontmatterScalar } from '../indexing/frontmatterValues';
import { removePhrase } from './filterEdits';
import { HYGIENE_LABELS } from './hygiene';
import { normalizePhrase, type FilterState, type FrontmatterCondition } from './filterState';

export interface FilterChip {
  /** Stable while the chip stays in the filter, so React can key on it. */
  id: string;
  /** Which part of the filter the chip comes from. */
  facet: 'folder' | 'tag' | 'frontmatter' | 'date' | 'words' | 'hygiene' | 'phrase';
  label: string;
  /** The filter with only this chip's choice taken out. */
  removeFrom(filter: FilterState): FilterState;
}

/**
 * One chip per applied choice, in the order the filter bar shows them. The text search is
 * not a chip: its input stays in the bar, so the text can be edited in place.
 */
export function describeFilterChips(filter: FilterState): FilterChip[] {
  const chips: FilterChip[] = [];
  for (const folder of filter.folders) {
    chips.push({
      id: `folder:${folder}`,
      facet: 'folder',
      label: `Folder: ${folder === '' ? '(root)' : folder}`,
      removeFrom: (current) => ({ ...current, folders: current.folders.filter((candidate) => candidate !== folder) }),
    });
  }
  const tagPrefix = filter.tags.mode === 'all' && filter.tags.values.length > 1 ? 'Tag (all)' : 'Tag';
  for (const tag of filter.tags.values) {
    chips.push({
      id: `tag:${tag.toLowerCase()}`,
      facet: 'tag',
      label: `${tagPrefix}: ${tag}`,
      removeFrom: (current) => ({
        ...current,
        tags: { ...current.tags, values: current.tags.values.filter((candidate) => candidate.toLowerCase() !== tag.toLowerCase()) },
      }),
    });
  }
  filter.fm.forEach((condition, position) => {
    chips.push({
      id: `fm:${condition.key}:${condition.op}`,
      facet: 'frontmatter',
      label: describeCondition(condition),
      removeFrom: (current) => ({ ...current, fm: current.fm.filter((_candidate, index) => index !== position) }),
    });
  });
  if (filter.date) {
    chips.push({ id: 'date', facet: 'date', label: describeDate(filter.date), removeFrom: removeDate });
  }
  if (filter.words) {
    chips.push({ id: 'words', facet: 'words', label: describeWords(filter.words), removeFrom: removeWords });
  }
  if (filter.hygiene) {
    chips.push({ id: `hygiene:${filter.hygiene}`, facet: 'hygiene', label: HYGIENE_LABELS[filter.hygiene], removeFrom: removeHygiene });
  }
  for (const phrase of filter.phrases ?? []) {
    chips.push({
      id: `phrase:${normalizePhrase(phrase)}`,
      facet: 'phrase',
      label: `Phrase: ${phrase}`,
      removeFrom: (current) => removePhrase(current, phrase),
    });
  }
  return chips;
}

/** The filter with every choice of `facet` taken out, by the same removal each chip of the facet uses. */
export function clearFacet(filter: FilterState, facet: FilterChip['facet']): FilterState {
  // Frontmatter chips remove by position, so the last one goes first to leave the positions of the rest alone.
  return describeFilterChips(filter)
    .filter((chip) => chip.facet === facet)
    .reduceRight((remaining, chip) => chip.removeFrom(remaining), filter);
}

/** True when any facet narrows the notes, the text search included. */
export function isFilterApplied(filter: FilterState): boolean {
  return describeFilterChips(filter).length > 0 || (filter.text?.trim() ?? '') !== '';
}

/** True for a filter that restores nothing, so a link or saved view of it would be empty. */
export function isDefaultFilter(filter: FilterState): boolean {
  return !isFilterApplied(filter) && !filter.includeFileDates;
}

function removeDate(filter: FilterState): FilterState {
  const rest = { ...filter };
  delete rest.date;
  return rest;
}

function removeHygiene(filter: FilterState): FilterState {
  const rest = { ...filter };
  delete rest.hygiene;
  return rest;
}

function removeWords(filter: FilterState): FilterState {
  const rest = { ...filter };
  delete rest.words;
  return rest;
}

function describeScalar(value: FrontmatterScalar): string {
  if (value === null) {
    return 'empty';
  }
  return value === '' ? 'empty string' : String(value);
}

function describeCondition(condition: FrontmatterCondition): string {
  switch (condition.op) {
    case 'eq':
      return `${condition.key}: ${describeScalar(condition.value)}`;
    case 'in':
      return `${condition.key}: ${condition.value.map(describeScalar).join(', ')}`;
    case 'exists':
      return `${condition.key}: has a value`;
    case 'missing':
      return `${condition.key}: missing`;
    case 'range':
      return `${condition.key}: ${describeBounds(condition.value.min, condition.value.max)}`;
  }
}

function describeBounds(min: number | string | undefined, max: number | string | undefined): string {
  if (min !== undefined && max !== undefined) {
    return `${min} to ${max}`;
  }
  return min === undefined ? `up to ${max}` : `${min} or more`;
}

function describeDate(date: NonNullable<FilterState['date']>): string {
  const field = date.field === 'created' ? 'Created' : 'Modified';
  if (date.from !== undefined && date.to !== undefined) {
    return `${field} ${date.from} to ${date.to}`;
  }
  return date.from === undefined ? `${field} until ${date.to}` : `${field} ${date.from} onwards`;
}

function describeWords({ min, max }: NonNullable<FilterState['words']>): string {
  if (min !== undefined && max !== undefined) {
    return `${min} to ${max} words`;
  }
  return min === undefined ? `${max} words or fewer` : `${min} words or more`;
}
