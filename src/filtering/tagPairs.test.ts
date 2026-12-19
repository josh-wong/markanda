import { describe, expect, test } from 'vitest';
import { NoteIndex } from '../indexing/noteIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { createUnparsedNote, folderOf, type ParsedNote } from '../parsing/parsedNote';
import { createFilterEngine } from './filterEngine';
import { EMPTY_FILTER, type FilterState } from './filterState';

function note(path: string, tags: string[]): ParsedNote {
  return { ...createUnparsedNote({ path, size: 0, lastModified: 0 }, {}), folder: folderOf(path), tags };
}

function tagPairsOf(notes: ParsedNote[], filter: FilterState = EMPTY_FILTER) {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch(notes);
  index.reassignIdsByPath();
  const engine = createFilterEngine(index);
  return engine.aggregate('tagPairs', engine.match(filter));
}

describe('tagPairs', () => {
  test('counts the notes that carry both tags of a pair', () => {
    const pairs = tagPairsOf([note('a.md', ['project', 'idea']), note('b.md', ['idea', 'project']), note('c.md', ['project'])]);

    expect(pairs).toEqual([{ tags: ['idea', 'project'], noteCount: 2 }]);
  });

  test('lists a pair shared by two notes and leaves out a pair on one note', () => {
    const pairs = tagPairsOf([note('a.md', ['a', 'b', 'c']), note('b.md', ['a', 'b'])]);

    expect(pairs).toEqual([{ tags: ['a', 'b'], noteCount: 2 }]);
  });

  test('orders pairs by shared notes, then by tag names', () => {
    const pairs = tagPairsOf([
      note('a.md', ['x', 'y']),
      note('b.md', ['x', 'y']),
      note('c.md', ['b', 'c']),
      note('d.md', ['b', 'c']),
      note('e.md', ['b', 'c']),
      note('f.md', ['a', 'z']),
      note('g.md', ['a', 'z']),
    ]);

    expect(pairs.map((pair) => [pair.tags.join('+'), pair.noteCount])).toEqual([
      ['b+c', 3],
      ['a+z', 2],
      ['x+y', 2],
    ]);
  });

  test('treats case variants as one tag and spells them as on the first note in path order', () => {
    const pairs = tagPairsOf([note('b.md', ['project', 'idea']), note('a.md', ['Project', 'Idea'])]);

    expect(pairs).toEqual([{ tags: ['Idea', 'Project'], noteCount: 2 }]);
  });

  test('counts a tag listed twice on one note once', () => {
    expect(tagPairsOf([note('a.md', ['a', 'A', 'b']), note('b.md', ['a', 'b'])])).toEqual([{ tags: ['a', 'b'], noteCount: 2 }]);
  });

  test('leaves out a tag made only of separators', () => {
    expect(tagPairsOf([note('a.md', ['/', 'project']), note('b.md', ['/', 'project'])])).toEqual([]);
  });

  test('leaves out a tag that contains the pair separator', () => {
    const notes = [note('a.md', ['a\0b', 'c']), note('b.md', ['a\0b', 'c'])];

    expect(tagPairsOf(notes)).toEqual([]);
  });

  test('still counts a shared pair when a note also carries tags no other note has', () => {
    const rareTags = Array.from({ length: 50 }, (_, position) => `rare${position}`);

    expect(tagPairsOf([note('a.md', ['a', 'b', ...rareTags]), note('b.md', ['a', 'b'])])).toEqual([{ tags: ['a', 'b'], noteCount: 2 }]);
  });

  test('pairs only the 20 most widely shared tags of a note that carries more', () => {
    const tags = Array.from({ length: 25 }, (_, position) => `t${String(position).padStart(2, '0')}`);
    const widelyShared = note('c.md', ['zz']);
    const notes = [note('a.md', [...tags, 'zz']), note('b.md', [...tags, 'zz']), widelyShared];

    const pairs = tagPairsOf(notes);

    expect(pairs).toHaveLength(190);
    expect(pairs.some((pair) => pair.tags.includes('zz'))).toBe(true);
    expect(pairs.some((pair) => pair.tags.includes('t24'))).toBe(false);
  });

  test('counts only the notes in the filter', () => {
    const notes = [note('Work/a.md', ['a', 'b']), note('Work/b.md', ['a', 'b']), note('Home/c.md', ['a', 'b'])];

    expect(tagPairsOf(notes, { ...EMPTY_FILTER, folders: ['Work'] })).toEqual([{ tags: ['a', 'b'], noteCount: 2 }]);
    expect(tagPairsOf(notes, { ...EMPTY_FILTER, folders: ['Home'] })).toEqual([]);
  });

  test('returns no pairs when no two notes share one', () => {
    expect(tagPairsOf([note('a.md', ['a', 'b']), note('b.md', ['a'])])).toEqual([]);
    expect(tagPairsOf([])).toEqual([]);
  });

  test('counts a note with a nested tag under its parent tag, as the filter does', () => {
    const pairs = tagPairsOf([note('a.md', ['dev', 'ideas']), note('b.md', ['dev', 'ideas']), note('c.md', ['dev', 'ideas/rough'])]);

    expect(pairs).toContainEqual({ tags: ['dev', 'ideas'], noteCount: 3 });
  });

  test('spells a parent no note lists on its own from the nested tag that implies it', () => {
    const pairs = tagPairsOf([note('a.md', ['Ideas/Rough', 'Zed']), note('b.md', ['Ideas/Rough', 'Zed'])]);

    expect(pairs.map((pair) => pair.tags)).toContainEqual(['Ideas', 'Zed']);
  });

  test('never pairs a tag with its own parent', () => {
    const pairs = tagPairsOf([note('a.md', ['ideas/rough']), note('b.md', ['ideas/rough'])]);

    expect(pairs).toEqual([]);
  });

  test('leaves out the separator-only parent of a nested tag', () => {
    const pairs = tagPairsOf([note('a.md', ['//x', 'y']), note('b.md', ['//x', 'y'])]);

    expect(pairs.flatMap((pair) => pair.tags)).not.toContain('/');
  });

  test('leaves out the trailing-slash parent of a tag with an empty segment', () => {
    const pairs = tagPairsOf([note('a.md', ['a//b', 'c']), note('b.md', ['a//b', 'c'])]);

    expect(pairs.flatMap((pair) => pair.tags)).not.toContain('a/');
  });
});
