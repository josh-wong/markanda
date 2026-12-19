import { describe, expect, test } from 'vitest';
import { createdMonthBars, describeCoverage, formatMonth, heatmapCells, monthBounds, monthDomain } from './Time';

describe('describeCoverage', () => {
  test('says how many notes have a reliable created date and that the rest are left out', () => {
    expect(describeCoverage(831, 1240, false)).toBe(
      '831 of 1,240 notes have a reliable created date, from frontmatter or a file name. The other 409 notes are left out of the created charts.',
    );
  });

  test('says the rest use their file date when file dates are included', () => {
    expect(describeCoverage(3, 4, true)).toBe(
      '3 of 4 notes have a reliable created date, from frontmatter or a file name. The other note uses its file date instead, shown in a separate colour.',
    );
  });

  test('says nothing about the rest when every note has a reliable date', () => {
    expect(describeCoverage(1, 1, false)).toBe('1 of 1 note has a reliable created date, from frontmatter or a file name.');
  });
});

describe('createdMonthBars', () => {
  const months = [
    { period: '2026-01', reliableCount: 2, fileDateCount: 1 },
    { period: '2026-02', reliableCount: 0, fileDateCount: 4 },
  ];

  test('leaves file-date notes out when the toggle is off', () => {
    expect(createdMonthBars(months, false)).toEqual([{ monthStart: new Date('2026-01-01T00:00:00Z'), source: 'Reliable date', noteCount: 2 }]);
  });

  test('adds file-date notes as their own segments when the toggle is on', () => {
    expect(createdMonthBars(months, true).map((bar) => [bar.source, bar.noteCount])).toEqual([
      ['Reliable date', 2],
      ['File date', 1],
      ['File date', 4],
    ]);
  });
});

describe('heatmapCells', () => {
  test('gives every day of a leap year a cell, with weeks starting on Sunday', () => {
    // 1 January 2028 is a Saturday, so 2 January starts the second column.
    const cells = heatmapCells(2028, new Map([['2028-01-02', 3]]));

    expect(cells).toHaveLength(366);
    expect(cells[0]).toEqual({ day: '2028-01-01', week: 0, weekday: 6, noteCount: 0 });
    expect(cells[1]).toEqual({ day: '2028-01-02', week: 1, weekday: 0, noteCount: 3 });
    expect(cells[365]?.day).toBe('2028-12-31');
  });

  test('fills a year below 100 rather than reading it as a year in the 1900s', () => {
    const cells = heatmapCells(26, new Map([['0026-01-05', 1]]));

    expect(cells).toHaveLength(365);
    expect(cells[0]?.day).toBe('0026-01-01');
    expect(cells[4]?.noteCount).toBe(1);
  });
});

describe('monthDomain', () => {
  test('widens a short span back to twelve months ending after the last month', () => {
    expect(monthDomain(['2026-03'])).toEqual([new Date('2025-04-01T00:00:00Z'), new Date('2026-04-01T00:00:00Z')]);
  });

  test('keeps a span longer than twelve months as it is', () => {
    expect(monthDomain(['2020-01', '2026-12'])).toEqual([new Date('2020-01-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z')]);
  });

  test('ends a span of years below 100 in that year rather than in the 1900s', () => {
    expect(monthDomain(['0026-03'])).toEqual([new Date('0025-04-01T00:00:00Z'), new Date('0026-04-01T00:00:00Z')]);
  });
});

test('formatMonth names the month in UTC, whatever the viewer time zone', () => {
  expect(formatMonth('2026-03')).toBe('March 2026');
});

describe('monthBounds', () => {
  test.each([
    ['2024-02', '2024-02-01', '2024-02-29'],
    ['2025-02', '2025-02-01', '2025-02-28'],
    ['2026-12', '2026-12-01', '2026-12-31'],
  ])('spans the whole of %s', (period, first, last) => {
    expect(monthBounds(new Date(`${period}-01T00:00:00Z`))).toEqual({ first, last });
  });
});
