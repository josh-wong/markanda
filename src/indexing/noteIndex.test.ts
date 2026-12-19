import { expect, test } from 'vitest';
import { createUnparsedNote, folderOf, type ParsedNote } from '../parsing/parsedNote';
import { NoteIndex } from './noteIndex';
import { Vocabulary } from './vocabulary';

function note(path: string, fields: Partial<ParsedNote> = {}): ParsedNote {
  return { ...createUnparsedNote({ path, size: 0, lastModified: 0 }, {}), folder: folderOf(path), ...fields };
}

function pathsOf(index: NoteIndex, ids: Iterable<number>): string[] {
  return [...ids].map((id) => index.notes[id]?.path as string);
}

test('a batch merge gives notes the next dense ids in batch order', () => {
  const index = new NoteIndex(new Vocabulary());

  index.addBatch([note('b.md'), note('a.md')]);
  index.addBatch([note('c.md')]);

  expect(index.notes.map(({ id, path }) => [id, path])).toEqual([
    [0, 'b.md'],
    [1, 'a.md'],
    [2, 'c.md'],
  ]);
});

test('term counts become id and count pairs from the shared vocabulary', () => {
  const vocabulary = new Vocabulary();
  const firstIndex = new NoteIndex(vocabulary);
  const secondIndex = new NoteIndex(vocabulary);

  firstIndex.addBatch([note('a.md', { termCounts: new Map([['garden', 2], ['plan', 1]]) })]);
  secondIndex.addBatch([note('b.md', { termCounts: new Map([['plan', 5]]) })]);

  expect([...(firstIndex.notes[0]?.terms ?? [])]).toEqual([0, 2, 1, 1]);
  expect([...(secondIndex.notes[0]?.terms ?? [])]).toEqual([1, 5]);
});

test("a note's new terms get ids in code-unit order and its pairs stay in id order, not reading order", () => {
  const vocabulary = new Vocabulary();
  vocabulary.intern('mango');
  const index = new NoteIndex(vocabulary);

  index.addBatch([note('a.md', { termCounts: new Map([['zebra', 1], ['mango', 3], ['apple', 2]]) })]);

  expect([vocabulary.termsFrom(0), [...(index.notes[0]?.terms ?? [])]]).toEqual([
    ['mango', 'apple', 'zebra'],
    [0, 3, 1, 2, 2, 1],
  ]);
});

test('the generation rises on every batch merge and id reassignment', () => {
  const index = new NoteIndex(new Vocabulary());
  const generations = [index.generation];

  index.addBatch([note('a.md')]);
  generations.push(index.generation);
  index.addBatch([]);
  generations.push(index.generation);
  index.reassignIdsByPath();
  generations.push(index.generation);

  expect(generations).toEqual([0, 1, 2, 3]);
});

test('reassigning ids by path puts ids in path order and moves every lookup with them', () => {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch([
    note('Daily/b.md', { tags: ['idea'], fm: { status: 'draft' }, words: 30, termCounts: new Map([['garden', 1]]) }),
    note('Daily/a.md', { tags: ['other'], fm: { status: 'done' }, words: 10 }),
  ]);
  const tagIdsBefore = pathsOf(index, index.tagIds('idea').toArray());

  index.reassignIdsByPath();

  expect(index.notes.map(({ id, path }) => [id, path])).toEqual([
    [0, 'Daily/a.md'],
    [1, 'Daily/b.md'],
  ]);
  expect(pathsOf(index, index.tagIds('idea').toArray())).toEqual(tagIdsBefore);
  expect(pathsOf(index, index.frontmatterValueIds('status', 'draft').toArray())).toEqual(['Daily/b.md']);
  expect(pathsOf(index, index.termIds('garden').toArray())).toEqual(['Daily/b.md']);
  expect(pathsOf(index, index.wordCountRangeIds(20, Infinity).toArray())).toEqual(['Daily/b.md']);
});

test('a tag lookup ignores letter case and remembers the first spelling', () => {
  const index = new NoteIndex(new Vocabulary());

  index.addBatch([note('a.md', { tags: ['Garden'] }), note('b.md', { tags: ['garden'] })]);

  expect([index.tagIds('garden').size, index.tagSpelling('garden'), index.tagSpelling('unknown')]).toEqual([2, 'Garden', undefined]);
});

test('a tag lookup includes notes with a tag nested under it but not a tag that only shares its prefix', () => {
  const index = new NoteIndex(new Vocabulary());

  index.addBatch([
    note('a.md', { tags: ['project/alpha'] }),
    note('b.md', { tags: ['project'] }),
    note('c.md', { tags: ['projects'] }),
    note('d.md', { tags: ['project/alpha', 'project/beta'] }),
  ]);

  expect(pathsOf(index, index.tagIds('project').toArray())).toEqual(['a.md', 'b.md', 'd.md']);
  expect(pathsOf(index, index.tagIds('project/alpha').toArray())).toEqual(['a.md', 'd.md']);
});

test('a frontmatter list is matched by each scalar item, and an object by none', () => {
  const index = new NoteIndex(new Vocabulary());

  index.addBatch([note('a.md', { fm: { aliases: ['one', 2, ['nested']], meta: { owner: 'x' } } })]);

  expect([
    index.frontmatterValueIds('aliases', 'one').size,
    index.frontmatterValueIds('aliases', 2).size,
    index.frontmatterValueIds('aliases', '2').size,
    index.frontmatterValueIds('aliases', 'nested').size,
    index.frontmatterKeyIds('meta').size,
  ]).toEqual([1, 1, 0, 0, 1]);
});

test('a frontmatter range compares numbers with numbers and strings with strings only', () => {
  const index = new NoteIndex(new Vocabulary());

  index.addBatch([note('number.md', { fm: { priority: 2 } }), note('string.md', { fm: { priority: '2' } })]);

  expect(pathsOf(index, index.frontmatterRangeIds('priority', 1, 3).toArray())).toEqual(['number.md']);
  expect(pathsOf(index, index.frontmatterRangeIds('priority', '1', undefined).toArray())).toEqual(['string.md']);
});

test('a lookup for a term no note holds is empty', () => {
  const index = new NoteIndex(new Vocabulary());

  index.addBatch([note('a.md', { termCounts: new Map([['garden', 1]]) })]);

  expect(index.termIds('unknown').size).toBe(0);
});

test('a folder prefix matches its own folder and nested folders, not a sibling sharing its name', () => {
  const index = new NoteIndex(new Vocabulary());

  index.addBatch([note('Daily/a.md'), note('Daily/Archive/b.md'), note('Daily notes/c.md'), note('d.md')]);

  expect(pathsOf(index, index.folderIds('Daily').toArray())).toEqual(['Daily/a.md', 'Daily/Archive/b.md']);
  expect(index.folderIds('').size).toBe(4);
});

test('noteAtPath finds a note by path and is undefined for an unknown path', () => {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch([note('a.md'), note('b.md')]);

  expect(index.noteAtPath('b.md')?.path).toBe('b.md');
  expect(index.noteAtPath('missing.md')).toBeUndefined();
});

test('noteAtPath sees notes added after an earlier lookup', () => {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch([note('a.md')]);
  expect(index.noteAtPath('b.md')).toBeUndefined();

  index.addBatch([note('b.md')]);

  expect(index.noteAtPath('b.md')?.id).toBe(1);
});

test('noteAtPath returns the note with its new id after ids are reassigned by path', () => {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch([note('b.md'), note('a.md')]);
  expect(index.noteAtPath('a.md')?.id).toBe(1);

  index.reassignIdsByPath();

  expect(index.noteAtPath('a.md')?.id).toBe(0);
  expect(index.noteAtPath('b.md')?.id).toBe(1);
});

test('the vocabulary size covers every term id and termOf returns the interned text', () => {
  const index = new NoteIndex(new Vocabulary());

  index.addBatch([note('a.md', { termCounts: new Map([['garden', 2], ['plan', 1]]) })]);

  expect(index.vocabularySize).toBe(2);
  expect([index.termOf(0), index.termOf(1)]).toEqual(['garden', 'plan']);
  expect(index.termOf(2)).toBeUndefined();
});

test('a record keeps no phrase counts, so none can reach the cache', () => {
  const index = new NoteIndex(new Vocabulary());

  index.addBatch([note('a.md', { phraseCounts: new Map([['open source', 3]]) })]);

  expect(index.notes[0]).not.toHaveProperty('phraseCounts');
});
