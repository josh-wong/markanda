import { describe, expect, test } from 'vitest';
import { formatBytes, formatCount, formatDate, formatUtcDate } from './formatNumbers';

describe('formatBytes', () => {
  test.each([
    [0, '0 B'],
    [-5, '0 B'],
    [512, '512 B'],
    [1536, '1.5 KB'],
    [20 * 1024, '20 KB'],
    [3.1 * 1024 * 1024, '3.1 MB'],
    [1024 * 1024 - 1, '1 MB'],
    [1023 * 1024, '1,023 KB'],
  ])('formats %d bytes as %s', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected);
  });
});

test('formatCount groups thousands and rounds to a whole number', () => {
  expect(formatCount(611400.4)).toBe('611,400');
});

describe('formatDate', () => {
  test('pads month and day', () => {
    expect(formatDate(new Date(2026, 2, 4, 12).getTime())).toBe('2026-03-04');
  });

  test('is empty for a time that is not a date', () => {
    expect(formatDate(Number.NaN)).toBe('');
  });
});

describe('formatUtcDate', () => {
  test('shows the UTC calendar day for midnight UTC, whatever the viewer time zone', () => {
    expect(formatUtcDate(Date.UTC(2026, 2, 4))).toBe('2026-03-04');
  });

  test('is empty for a time that is not a date', () => {
    expect(formatUtcDate(Number.NaN)).toBe('');
  });
});
