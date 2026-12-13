import { describe, expect, test } from 'vitest';
import { NoteIndex } from '../indexing/noteIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { createUnparsedNote, folderOf, type ParsedNote } from '../parsing/parsedNote';
import { createFilterEngine } from './filterEngine';
import { EMPTY_FILTER } from './filterState';
import { dateFormatOf, hasMostlyUniqueValues, type FrontmatterKeyStats } from './frontmatterKeyStats';

function noteWithFrontmatter(path: string, fm: Record<string, unknown> | null): ParsedNote {
  return { ...createUnparsedNote({ path, size: 0, lastModified: 0 }, {}), folder: folderOf(path), fm };
}

function summarize(frontmatters: (Record<string, unknown> | null)[]) {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch(frontmatters.map((fm, position) => noteWithFrontmatter(`note-${position}.md`, fm)));
  index.reassignIdsByPath();
  const engine = createFilterEngine(index);
  return engine.aggregate('frontmatterSummary', engine.match(EMPTY_FILTER));
}

function statsFor(summary: ReturnType<typeof summarize>, key: string): FrontmatterKeyStats {
  const stats = summary.keys.find((candidate) => candidate.key === key);
  if (!stats) {
    throw new Error(`No stats for ${key}`);
  }
  return stats;
}

describe('frontmatterSummary type inference', () => {
  test.each([
    ['text', ['draft'], 'string'],
    ['a number', [3], 'number'],
    ['a boolean', [true], 'boolean'],
    ['a list', [['a', 'b']], 'list'],
    ['a mapping', [{ nested: 1 }], 'object'],
    ['ISO date text', ['2026-01-05'], 'date'],
    ['only null values', [null], 'empty'],
  ])('reads %s as its own type', (_description, values, expectedType) => {
    const summary = summarize(values.map((value) => ({ field: value })));

    expect(statsFor(summary, 'field').type).toBe(expectedType);
  });

  test('calls a key mixed when its notes disagree, as with a list on one note and text on another', () => {
    const summary = summarize([{ tags: ['a'] }, { tags: 'a, b' }]);

    expect(statsFor(summary, 'tags').type).toBe('mixed');
  });

  test('ignores a null value when the other notes agree on a type', () => {
    const summary = summarize([{ status: 'draft' }, { status: null }]);

    expect(statsFor(summary, 'status').type).toBe('string');
  });
});

describe('frontmatterSummary counts', () => {
  test('counts each note once per key, ordered by use then name', () => {
    const summary = summarize([{ b: 1, a: 1 }, { b: 2 }, { c: 1 }, null]);

    expect(summary.keys.map(({ key, noteCount }) => [key, noteCount])).toEqual([
      ['b', 2],
      ['a', 1],
      ['c', 1],
    ]);
  });

  test('counts distinct values with a list item counted singly', () => {
    const summary = summarize([{ tags: ['a', 'b'] }, { tags: ['b', 'c'] }]);

    expect(statsFor(summary, 'tags').distinctValueCount).toBe(3);
  });

  test('returns no keys and no groups when no note has frontmatter', () => {
    expect(summarize([null, {}])).toEqual({ keys: [], variantGroups: [] });
  });
});

describe('frontmatterSummary key variants', () => {
  test('does not treat the s ending a word as a plural', () => {
    expect(summarize([{ status: 1, statu: 1, class: 1, clas: 1 }]).variantGroups).toEqual([]);
  });

  test('groups keys that differ by letter case or a trailing s, most used first', () => {
    const summary = summarize([{ tags: 1 }, { tags: 1 }, { tag: 1 }, { Tags: 1 }, { status: 1 }]);

    expect(summary.variantGroups).toEqual([['tags', 'Tags', 'tag']]);
  });

  test('leaves unrelated keys out of every group', () => {
    expect(summarize([{ author: 1, title: 1 }]).variantGroups).toEqual([]);
  });
});

test('reads a key with text and one date-like text value as string, not mixed', () => {
  const summary = summarize([{ title: 'Meeting 5 March 2026' }, { title: 'Weekly sync' }]);

  expect(statsFor(summary, 'title').type).toBe('string');
});

describe('frontmatterSummary date formats', () => {
  test('lists each format a key uses, most used first', () => {
    const summary = summarize([{ created: '2026-01-05' }, { created: '2026-02-06' }, { created: '03/04/2026' }]);

    expect(statsFor(summary, 'created').dateFormats).toEqual([
      { label: 'YYYY-MM-DD', noteCount: 2 },
      { label: 'DD/MM/YYYY or MM/DD/YYYY', noteCount: 1 },
    ]);
  });

  test.each([
    ['2026-01-05', 'YYYY-MM-DD'],
    ['2026-01-05T10:30:00Z', 'YYYY-MM-DD with a time'],
    ['2026/1/5', 'YYYY/MM/DD'],
    ['March 5, 2026', 'a written month, such as 5 March 2026'],
    ['5 March 2026', 'a written month, such as 5 March 2026'],
    ['Draft 3', null],
    ['2026-99-99', null],
    ['Room 12 2026', null],
    ['Chapter 3 1999', null],
    ['31/31/2026', null],
    ['13.14.2026', null],
    ['2026-01-05 10:30 standup', null],
    ['2026-01-05 10:30', 'YYYY-MM-DD with a time'],
    ['2026-01-05T10:30:00+02:00', 'YYYY-MM-DD with a time'],
    ['25/12/2026', 'DD/MM/YYYY or MM/DD/YYYY'],
  ])('reads %s as %s', (text, expectedFormat) => {
    expect(dateFormatOf(text)).toBe(expectedFormat);
  });
});

describe('hasMostlyUniqueValues', () => {
  const titleLike: FrontmatterKeyStats = { key: 'title', noteCount: 100, type: 'string', distinctValueCount: 98, dateFormats: [] };

  test('is true when nearly every note has its own value', () => {
    expect(hasMostlyUniqueValues(titleLike)).toBe(true);
  });

  test('is false when values repeat', () => {
    expect(hasMostlyUniqueValues({ ...titleLike, distinctValueCount: 4 })).toBe(false);
  });

  test('is false for a list key, whose items are counted singly', () => {
    expect(hasMostlyUniqueValues({ ...titleLike, key: 'tags', type: 'list', noteCount: 12, distinctValueCount: 36 })).toBe(false);
  });

  test('is false for a mixed key, which may hold lists counted singly', () => {
    expect(hasMostlyUniqueValues({ ...titleLike, type: 'mixed', noteCount: 12, distinctValueCount: 36 })).toBe(false);
  });

  test('is false for a handful of notes, where listing the values is more useful', () => {
    expect(hasMostlyUniqueValues({ ...titleLike, noteCount: 3, distinctValueCount: 3 })).toBe(false);
  });
});
