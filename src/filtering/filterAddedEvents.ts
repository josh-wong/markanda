import { activeFiltersBucket, type EventLabel, type EventNamed } from '../analytics';
import { describeFilterChips, type FilterChip } from './filterChips';
import type { FilterState } from './filterState';

/** Where a filter change came from: the filter bar, or a click in a view. */
export type FilterSource = EventLabel<'filter_added', 'source'>;

const FACET_LABELS: Record<FilterChip['facet'], EventLabel<'filter_added', 'type'>> = {
  folder: 'folder',
  tag: 'tag',
  frontmatter: 'frontmatter',
  date: 'date',
  words: 'length',
  hygiene: 'hygiene',
  phrase: 'phrase',
};

function hasText(filter: FilterState): boolean {
  return (filter.text?.trim() ?? '') !== '';
}

/**
 * One `filter_added` event per chip `after` has that `before` did not, plus one when the
 * text search goes from blank to filled. Empty when the change only removes a choice or
 * edits one in place, such as a new date range replacing the old one. The events carry
 * the kind of filter and how many are applied, never the folder, tag, value or text.
 */
export function filterAddedEvents(before: FilterState, after: FilterState, source: FilterSource): EventNamed<'filter_added'>[] {
  const chipIdsBefore = new Set(describeFilterChips(before).map((chip) => chip.id));
  const chipsAfter = describeFilterChips(after);
  const addedTypes = chipsAfter.filter((chip) => !chipIdsBefore.has(chip.id)).map((chip) => FACET_LABELS[chip.facet]);
  if (!hasText(before) && hasText(after)) {
    addedTypes.push('text');
  }
  const active = activeFiltersBucket(chipsAfter.length + (hasText(after) ? 1 : 0));
  return addedTypes.map((type) => ({ name: 'filter_added', type, source, active }));
}
