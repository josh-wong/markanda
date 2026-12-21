import { describe, expect, test } from 'vitest';
import { clearFacet, describeFilterChips, isFilterApplied } from './filterChips';
import { EMPTY_FILTER, type FilterState } from './filterState';

const labelsOf = (filter: FilterState) => describeFilterChips(filter).map((chip) => chip.label);

describe('chip labels', () => {
  test('an empty filter has no chips', () => {
    expect(describeFilterChips(EMPTY_FILTER)).toEqual([]);
  });

  test('an empty-string frontmatter value gets a readable chip', () => {
    const filter: FilterState = { ...EMPTY_FILTER, fm: [{ key: 'title', op: 'eq', value: '' }] };
    expect(labelsOf(filter)).toEqual(['title: empty string']);
  });

  test('each folder, tag and frontmatter condition gets its own chip', () => {
    const filter: FilterState = {
      ...EMPTY_FILTER,
      folders: ['Daily', ''],
      tags: { mode: 'any', values: ['project'] },
      fm: [
        { key: 'status', op: 'eq', value: 'draft' },
        { key: 'status', op: 'in', value: ['a', null] },
        { key: 'title', op: 'exists' },
        { key: 'owner', op: 'missing' },
        { key: 'year', op: 'range', value: { min: 2020, max: 2024 } },
      ],
    };

    expect(labelsOf(filter)).toEqual([
      'Folder: Daily',
      'Folder: (root)',
      'Tag: project',
      'status: draft',
      'status: a, empty',
      'title: has a value',
      'owner: missing',
      'year: 2020 to 2024',
    ]);
  });

  test('tags that must all match say so once there is more than one', () => {
    expect(labelsOf({ ...EMPTY_FILTER, tags: { mode: 'all', values: ['a', 'b'] } })).toEqual(['Tag (all): a', 'Tag (all): b']);
    expect(labelsOf({ ...EMPTY_FILTER, tags: { mode: 'all', values: ['a'] } })).toEqual(['Tag: a']);
  });

  test('dates and word counts name which bounds are set', () => {
    expect(labelsOf({ ...EMPTY_FILTER, date: { field: 'modified', from: '2025-01-01' }, words: { min: 200 } })).toEqual([
      'Modified 2025-01-01 onwards',
      '200 words or more',
    ]);
    expect(labelsOf({ ...EMPTY_FILTER, date: { field: 'created', to: '2025-12-31' }, words: { max: 50 } })).toEqual([
      'Created until 2025-12-31',
      '50 words or fewer',
    ]);
    expect(
      labelsOf({ ...EMPTY_FILTER, date: { field: 'created', from: '2025-01-01', to: '2025-12-31' }, words: { min: 1, max: 9 } }),
    ).toEqual(['Created 2025-01-01 to 2025-12-31', '1 to 9 words']);
  });
});

describe('removing a chip', () => {
  test('takes out only that chip, leaving the rest of the filter', () => {
    const filter: FilterState = {
      ...EMPTY_FILTER,
      folders: ['a', 'b'],
      tags: { mode: 'any', values: ['One', 'two'] },
      fm: [
        { key: 'x', op: 'exists' },
        { key: 'y', op: 'missing' },
      ],
      date: { field: 'created', from: '2025-01-01' },
      words: { min: 5 },
    };
    const chipFor = (label: string) => describeFilterChips(filter).find((chip) => chip.label === label)!;

    expect(chipFor('Folder: a').removeFrom(filter).folders).toEqual(['b']);
    expect(chipFor('Tag: One').removeFrom(filter).tags.values).toEqual(['two']);
    expect(chipFor('x: has a value').removeFrom(filter).fm).toEqual([{ key: 'y', op: 'missing' }]);
    expect(chipFor('Created 2025-01-01 onwards').removeFrom(filter).date).toBeUndefined();
    expect(chipFor('5 words or more').removeFrom(filter).words).toBeUndefined();
  });
});

describe('isFilterApplied', () => {
  test('is false for the empty filter and for blank text', () => {
    expect(isFilterApplied(EMPTY_FILTER)).toBe(false);
    expect(isFilterApplied({ ...EMPTY_FILTER, text: '   ' })).toBe(false);
  });

  test('is true for a chip or for text', () => {
    expect(isFilterApplied({ ...EMPTY_FILTER, folders: ['a'] })).toBe(true);
    expect(isFilterApplied({ ...EMPTY_FILTER, text: 'hello' })).toBe(true);
  });
});

describe('the hygiene chip', () => {
  test('names the flag and removes only the flag', () => {
    const filter = { ...EMPTY_FILTER, folders: ['Daily'], hygiene: 'stub' as const };
    const chip = describeFilterChips(filter).find(({ facet }) => facet === 'hygiene');
    expect(chip?.label).toBe('Empty or stub notes');
    expect(chip?.removeFrom(filter)).toEqual({ ...EMPTY_FILTER, folders: ['Daily'] });
  });
});

describe('phrase chips', () => {
  test('each phrase gets its own chip that names it', () => {
    const filter = { ...EMPTY_FILTER, phrases: ['graph database', 'open question'] };

    expect(describeFilterChips(filter).map(({ facet, label }) => [facet, label])).toEqual([
      ['phrase', 'Phrase: graph database'],
      ['phrase', 'Phrase: open question'],
    ]);
  });

  test('removing a phrase keeps the other phrases', () => {
    const filter = { ...EMPTY_FILTER, phrases: ['graph database', 'open question'] };
    const chip = describeFilterChips(filter).find(({ label }) => label === 'Phrase: graph database');

    expect(chip?.removeFrom(filter).phrases).toEqual(['open question']);
  });

  test('removing the last phrase leaves a filter equal to one that never had a phrase', () => {
    const filter = { ...EMPTY_FILTER, folders: ['Daily'], phrases: ['graph database'] };
    const chip = describeFilterChips(filter).find(({ facet }) => facet === 'phrase');

    expect(chip?.removeFrom(filter)).toEqual({ ...EMPTY_FILTER, folders: ['Daily'] });
  });
});

describe('clearing a facet', () => {
  test('removes every frontmatter condition and leaves the other facets', () => {
    const filter: FilterState = {
      ...EMPTY_FILTER,
      folders: ['Daily'],
      fm: [
        { key: 'status', op: 'eq', value: 'draft' },
        { key: 'title', op: 'exists' },
        { key: 'owner', op: 'missing' },
      ],
    };

    expect(clearFacet(filter, 'frontmatter')).toEqual({ ...EMPTY_FILTER, folders: ['Daily'] });
  });

  test('removes every tag and every phrase', () => {
    const filter: FilterState = { ...EMPTY_FILTER, tags: { mode: 'any', values: ['a', 'b'] }, phrases: ['graph database', 'open question'] };

    expect(clearFacet(filter, 'tag').tags.values).toEqual([]);
    expect(clearFacet(filter, 'phrase').phrases).toBeUndefined();
  });

  test('returns an equal filter when the facet is not set', () => {
    const filter: FilterState = { ...EMPTY_FILTER, folders: ['Daily'] };

    expect(clearFacet(filter, 'date')).toEqual(filter);
  });
});
