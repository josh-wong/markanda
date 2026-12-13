import { describe, expect, test } from 'vitest';
import { canonicalFilterKey, EMPTY_FILTER, normalizeFilter, parseIsoDay, withoutFacet, type FilterState } from './filterState';

describe('canonicalFilterKey', () => {
  test('is equal for filters that differ only in value order, letter case of tags, slashes and repeats', () => {
    const first: FilterState = {
      ...EMPTY_FILTER,
      folders: ['Daily/', 'Projects'],
      tags: { mode: 'any', values: ['Idea', 'project'] },
      fm: [
        { key: 'status', op: 'in', value: ['done', 'draft'] },
        { key: 'priority', op: 'exists' },
      ],
      text: '  Garden ',
    };
    const second: FilterState = {
      ...EMPTY_FILTER,
      folders: ['Projects', '/Daily', 'Daily'],
      tags: { mode: 'any', values: ['PROJECT', 'idea', 'Idea'] },
      fm: [
        { key: 'priority', op: 'exists' },
        { key: 'status', op: 'in', value: ['draft', 'done', 'draft'] },
      ],
      text: 'garden',
    };

    expect(canonicalFilterKey(second)).toBe(canonicalFilterKey(first));
  });

  test('is equal for an eq and a one-value in on the same key', () => {
    const eq: FilterState = { ...EMPTY_FILTER, fm: [{ key: 'status', op: 'eq', value: 'draft' }] };
    const oneValueIn: FilterState = { ...EMPTY_FILTER, fm: [{ key: 'status', op: 'in', value: ['draft'] }] };

    expect(canonicalFilterKey(oneValueIn)).toBe(canonicalFilterKey(eq));
  });

  test('tells a number from the string of the same digits, and NaN from null', () => {
    const keyFor = (value: string | number | null) => canonicalFilterKey({ ...EMPTY_FILTER, fm: [{ key: 'k', op: 'eq', value }] });

    expect(new Set([keyFor(1), keyFor('1'), keyFor(NaN), keyFor(null)]).size).toBe(4);
  });

  test('tells an infinite bound from an absent one', () => {
    const withInfiniteMin = canonicalFilterKey({ ...EMPTY_FILTER, words: { min: Infinity, max: 5 } });
    const withoutMin = canonicalFilterKey({ ...EMPTY_FILTER, words: { max: 5 } });

    expect(withInfiniteMin).not.toBe(withoutMin);
  });

  test('is equal for an empty filter and one whose facets are all unapplied', () => {
    const unapplied: FilterState = {
      ...EMPTY_FILTER,
      tags: { mode: 'all', values: [] },
      fm: [{ key: 'status', op: 'in', value: [] }],
      date: { field: 'created', from: 'not a date' },
      words: { min: NaN },
      text: '   ',
    };

    expect(canonicalFilterKey(unapplied)).toBe(canonicalFilterKey(EMPTY_FILTER));
  });
});

describe('normalizeFilter', () => {
  test('extends the to day through its last millisecond and opens a missing from', () => {
    const { date } = normalizeFilter({ ...EMPTY_FILTER, date: { field: 'modified', to: '2026-01-31' } });

    expect(date).toEqual({ field: 'modified', firstMs: -Infinity, lastMs: Date.UTC(2026, 1, 1) - 1, isReliableOnly: false });
  });

  test('limits a created-date range to reliable dates unless file dates are included', () => {
    const created: FilterState['date'] = { field: 'created', from: '2026-01-01' };

    expect(normalizeFilter({ ...EMPTY_FILTER, date: created }).date?.isReliableOnly).toBe(true);
    expect(normalizeFilter({ ...EMPTY_FILTER, date: created, includeFileDates: true }).date?.isReliableOnly).toBe(false);
  });

  test('keeps only the range bounds of the type the first usable bound has', () => {
    const range = { min: NaN, max: 3 } as unknown as { min?: number; max?: number };

    expect(normalizeFilter({ ...EMPTY_FILTER, fm: [{ key: 'k', op: 'range', value: range }] }).fm).toEqual([
      { key: 'k', op: 'range', max: 3 },
    ]);
  });
});

describe('withoutFacet', () => {
  const filter: FilterState = {
    folders: ['Daily'],
    tags: { mode: 'all', values: ['idea'] },
    fm: [
      { key: 'status', op: 'eq', value: 'draft' },
      { key: 'status', op: 'exists' },
      { key: 'type', op: 'eq', value: 'post' },
    ],
    date: { field: 'created', from: '2026-01-01' },
    words: { min: 10 },
    text: 'garden',
    includeFileDates: true,
  };

  test('removes every entry for one frontmatter key and keeps the others', () => {
    expect(withoutFacet(filter, { fmKey: 'status' }).fm).toEqual([{ key: 'type', op: 'eq', value: 'post' }]);
  });

  test('empties the tag values but keeps the mode', () => {
    expect(withoutFacet(filter, 'tags').tags).toEqual({ mode: 'all', values: [] });
  });

  test('removes the date, words and text facets and leaves the original filter alone', () => {
    const withoutDate = withoutFacet(filter, 'date');

    expect(['date' in withoutDate, 'words' in withoutFacet(filter, 'words'), 'text' in withoutFacet(filter, 'text')]).toEqual([false, false, false]);
    expect(filter.date).toBeDefined();
  });

  test('empties the folders', () => {
    expect(withoutFacet(filter, 'folders').folders).toEqual([]);
  });
});

describe('parseIsoDay', () => {
  test('returns midnight UTC for a real date', () => {
    expect(parseIsoDay('2026-03-10')).toBe(Date.UTC(2026, 2, 10));
  });

  test.each(['2026-02-31', '2026-13-01', '2026-3-10', '2026-03-10T00:00', ''])('returns null for %j', (isoDay) => {
    expect(parseIsoDay(isoDay)).toBeNull();
  });
});
