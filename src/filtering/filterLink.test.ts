import { describe, expect, test } from 'vitest';
import { decodeFilterLink, encodeFilterLink } from './filterLink';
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
  includeFileDates: true,
};

describe('a filter link', () => {
  test('restores every facet of a busy filter and the folder name', async () => {
    const fragment = await encodeFilterLink({ folderName: 'My notes', filter: BUSY_FILTER });

    expect(await decodeFilterLink(`#${fragment}`)).toEqual({ folderName: 'My notes', filter: BUSY_FILTER });
  });

  test('restores the empty filter', async () => {
    const fragment = await encodeFilterLink({ folderName: 'n', filter: EMPTY_FILTER });

    expect(await decodeFilterLink(fragment)).toEqual({ folderName: 'n', filter: EMPTY_FILTER });
  });

  test('starts with the version and uses only characters a hash can hold unescaped', async () => {
    const fragment = await encodeFilterLink({ folderName: 'My notes', filter: BUSY_FILTER });

    expect(fragment).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
  });

  test('compresses a filter with many repeated values to a short hash', async () => {
    const filter = { ...EMPTY_FILTER, tags: { mode: 'any' as const, values: Array.from({ length: 200 }, (_, index) => `project-tag-${index}`) } };

    const fragment = await encodeFilterLink({ folderName: 'n', filter });

    expect(fragment.length).toBeLessThan(JSON.stringify(filter).length / 2);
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
    const fragment = await encodeFilterLink({ folderName: 'n', filter: huge });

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
  ])('%s decodes to null', async (_description, filter) => {
    const fragment = await encodeFilterLink({ folderName: 'n', filter: filter as unknown as FilterState });

    expect(await decodeFilterLink(fragment)).toBeNull();
  });

  test('a word bound that JSON could not carry is dropped, not rejected', async () => {
    const filter = { ...EMPTY_FILTER, words: { min: Number.NaN, max: 40 } };
    const fragment = await encodeFilterLink({ folderName: 'n', filter });

    expect((await decodeFilterLink(fragment))?.filter.words).toEqual({ max: 40 });
  });
});
