import { describe, expect, test } from 'vitest';
import { decodeFilterLink, encodeFilterLink, isFilterLinkHash, type FilterLink } from './filterLink';
import { EMPTY_FILTER, type FilterState } from './filterState';

const BUSY_FILTER: FilterState = {
  folders: ['Daily', 'Projects/Ünï'],
  tags: { mode: 'all', values: ['work', 'urgent'] },
  fm: [
    { key: 'status', op: 'eq', value: 'draft' },
    { key: 'rating', op: 'in', value: [1, 2, null, true] },
    { key: 'due', op: 'exists' },
    { key: 'owner', op: 'missing' },
    { key: 'score', op: 'range', value: { min: 3, max: 9 } },
    { key: 'start', op: 'range', value: { min: '2026-01-01' } },
  ],
  date: { field: 'created', from: '2026-01-01', to: '2026-06-30' },
  words: { min: 10, max: 500 },
  hygiene: 'stub',
  text: 'quarterly plan',
  phrases: ['graph database', 'open question'],
  includeFileDates: true,
};

async function encodeLink(link: FilterLink): Promise<string> {
  const fragment = await encodeFilterLink(link);
  if (fragment === null) {
    throw new Error('The test filter was meant to fit in a link.');
  }
  return fragment;
}

/** Builds a hash around any JSON, bypassing the size checks `encodeFilterLink` makes. */
async function fragmentAroundJson(json: string): Promise<string> {
  const compressed = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return `v1.${Buffer.from(await new Response(compressed).arrayBuffer()).toString('base64url')}`;
}

describe('a filter link', () => {
  test('restores every facet of a busy filter and the folder name', async () => {
    const fragment = await encodeLink({ folderName: 'My notes', filter: BUSY_FILTER });

    expect(await decodeFilterLink(`#${fragment}`)).toEqual({ folderName: 'My notes', filter: BUSY_FILTER });
  });

  test('restores the empty filter', async () => {
    const fragment = await encodeLink({ folderName: 'n', filter: EMPTY_FILTER });

    expect(await decodeFilterLink(fragment)).toEqual({ folderName: 'n', filter: EMPTY_FILTER });
  });

  test('starts with the version and uses only characters a hash can hold unescaped', async () => {
    const fragment = await encodeLink({ folderName: 'My notes', filter: BUSY_FILTER });

    expect(fragment).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
  });

  test('compresses a filter with many repeated values to a short hash', async () => {
    const filter = { ...EMPTY_FILTER, tags: { mode: 'any' as const, values: Array.from({ length: 200 }, (_, index) => `project-tag-${index}`) } };

    const fragment = await encodeLink({ folderName: 'n', filter });

    expect(fragment.length).toBeLessThan(JSON.stringify(filter).length / 2);
  });
});

describe('a filter too large for a link', () => {
  test('encodes to null when its JSON is past the size limit', async () => {
    const huge = { ...EMPTY_FILTER, folders: ['a'.repeat(200_000)] };

    expect(await encodeFilterLink({ folderName: 'n', filter: huge })).toBeNull();
  });

  test('encodes to null when its compressed hash is past the length limit', async () => {
    const manyTags = Array.from({ length: 1_000 }, () => crypto.randomUUID());
    const filter = { ...EMPTY_FILTER, tags: { mode: 'any' as const, values: manyTags } };

    expect(await encodeFilterLink({ folderName: 'n', filter })).toBeNull();
  });
});

describe('a hash that is not a usable link', () => {
  test.each([
    ['empty', ''],
    ['just a number sign', '#'],
    ['an ordinary anchor', '#section-2'],
    ['a version this build does not read', 'v2.AAAA'],
    ['a version with no payload', 'v1.'],
    ['a payload that is not base64', 'v1.%%%%'],
    ['a payload that is not deflate data', 'v1.AAAAAAAA'],
    ['extra parts', 'v1.AAAA.BBBB'],
  ])('%s decodes to null', async (_description, fragment) => {
    expect(await decodeFilterLink(fragment)).toBeNull();
  });

  test('a payload that expands past the size limit decodes to null', async () => {
    const huge = { ...EMPTY_FILTER, folders: ['a'.repeat(200_000)] };
    const fragment = await fragmentAroundJson(JSON.stringify({ folder: 'n', filter: huge }));

    expect(fragment.length).toBeLessThan(16_000);
    expect(await decodeFilterLink(fragment)).toBeNull();
  });

  test('a hash longer than the limit decodes to null', async () => {
    expect(await decodeFilterLink(`v1.${'A'.repeat(20_000)}`)).toBeNull();
  });

  test.each([
    ['a filter with a text value in the folders list', { ...EMPTY_FILTER, folders: 'Daily' }],
    ['a frontmatter condition with an unknown operator', { ...EMPTY_FILTER, fm: [{ key: 'a', op: 'like', value: 'x' }] }],
    ['a hygiene flag that does not exist', { ...EMPTY_FILTER, hygiene: 'smelly' }],
    ['a range that mixes numbers and text', { ...EMPTY_FILTER, fm: [{ key: 'a', op: 'range', value: { min: 1, max: 'z' } }] }],
    ['a date field that does not exist', { ...EMPTY_FILTER, date: { field: 'deleted' } }],
    ['a frontmatter range with neither bound', { ...EMPTY_FILTER, fm: [{ key: 'a', op: 'range', value: {} }] }],
    ['a phrase list holding a number', { ...EMPTY_FILTER, phrases: ['graph database', 3] }],
  ])('%s decodes to null', async (_description, filter) => {
    const fragment = await encodeLink({ folderName: 'n', filter: filter as unknown as FilterState });

    expect(await decodeFilterLink(fragment)).toBeNull();
  });

  test('a word bound that JSON could not carry is dropped, not rejected', async () => {
    const filter = { ...EMPTY_FILTER, words: { min: Number.NaN, max: 40 } };
    const fragment = await encodeLink({ folderName: 'n', filter });

    expect((await decodeFilterLink(fragment))?.filter.words).toEqual({ max: 40 });
  });

  test('a phrase list of only blank phrases is left out, so it shows no empty chip', async () => {
    const filter = { ...EMPTY_FILTER, phrases: ['', '  '] };
    const fragment = await encodeLink({ folderName: 'n', filter });

    expect((await decodeFilterLink(fragment))?.filter).toEqual(EMPTY_FILTER);
  });

  test('phrases that differ only in case or spacing keep the first spelling, and blank phrases are dropped', async () => {
    const filter = { ...EMPTY_FILTER, phrases: ['Graph database', ' ', 'graph  DATABASE', 'open question'] };
    const fragment = await encodeLink({ folderName: 'n', filter });

    expect((await decodeFilterLink(fragment))?.filter.phrases).toEqual(['Graph database', 'open question']);
  });

  test('a word range with no usable bound is left out, so it shows no empty chip', async () => {
    const filter = { ...EMPTY_FILTER, words: { min: Number.NaN, max: Number.POSITIVE_INFINITY } };
    const fragment = await encodeLink({ folderName: 'n', filter });

    expect((await decodeFilterLink(fragment))?.filter).toEqual(EMPTY_FILTER);
  });
});

test('a date range with neither bound is left out, so it shows no empty chip', async () => {
  const filter = { ...EMPTY_FILTER, date: { field: 'created' } } as FilterState;
  const fragment = await encodeLink({ folderName: 'n', filter });

  expect((await decodeFilterLink(fragment))?.filter).toEqual(EMPTY_FILTER);
});

describe('telling a link hash from other hashes', () => {
  test.each([
    ['a current link', '#v1.AAAA', true],
    ['a link of a later version', '#v2.AAAA', true],
    ['a link with no number sign', 'v1.AAAA', true],
    ['an in-page anchor', '#section-2', false],
    ['an anchor that starts with v', '#video.html', false],
    ['an anchor with a version number and text that is not base64url', '#v2.0-release.notes', false],
    ['a link with a second dot', '#v1.AAAA.BBBB', false],
    ['an empty hash', '', false],
  ])('%s gives %s', (_description, hash, expected) => {
    expect(isFilterLinkHash(hash)).toBe(expected);
  });
});
