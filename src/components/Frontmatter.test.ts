import { describe, expect, test } from 'vitest';
import type { FrontmatterKeyStats } from '../filtering/frontmatterKeyStats';
import { coveragePercent, flagsOf } from './Frontmatter';

describe('coveragePercent', () => {
  test('rounds to a whole percent', () => {
    expect(coveragePercent(1, 3)).toBe(33);
  });

  test('shows 99 rather than 100 while some note lacks the key', () => {
    expect(coveragePercent(999, 1000)).toBe(99);
  });

  test('shows 1 rather than 0 while some note has the key', () => {
    expect(coveragePercent(1, 1000)).toBe(1);
  });

  test('shows 100 when every note has the key', () => {
    expect(coveragePercent(5, 5)).toBe(100);
  });

  test('returns 0 when no note matches', () => {
    expect(coveragePercent(0, 0)).toBe(0);
  });
});

describe('flagsOf', () => {
  const stats: FrontmatterKeyStats = { key: 'tags', noteCount: 4, type: 'list', distinctValueCount: 2, dateFormats: [] };

  test('counts the other keys in the key variant group', () => {
    expect(flagsOf(stats, [['tags', 'Tags', 'tag']])).toEqual(['2 variant keys']);
  });

  test('says nothing for a key with no variants and one date format', () => {
    expect(flagsOf({ ...stats, dateFormats: [{ label: 'YYYY-MM-DD', noteCount: 4 }] }, [])).toEqual([]);
  });

  test('reports mixed date formats', () => {
    const mixedDates = [
      { label: 'YYYY-MM-DD', noteCount: 3 },
      { label: 'YYYY/MM/DD', noteCount: 1 },
    ];
    expect(flagsOf({ ...stats, dateFormats: mixedDates }, [])).toEqual(['2 date formats']);
  });
});
