import { describe, expect, test } from 'vitest';
import { NoteIndex } from '../indexing/noteIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { createUnparsedNote, folderOf, type ParsedNote } from '../parsing/parsedNote';
import { createFilterEngine } from './filterEngine';
import { EMPTY_FILTER, type FilterState } from './filterState';

function note(path: string, tags: string[]): ParsedNote {
  return { ...createUnparsedNote({ path, size: 0, lastModified: 0 }, {}), folder: folderOf(path), tags };
}

function tagTreeOf(notes: ParsedNote[], filter: FilterState = EMPTY_FILTER) {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch(notes);
  index.reassignIdsByPath();
  const engine = createFilterEngine(index);
  return engine.aggregate('tagTree', engine.match(filter));
}

describe('tagTree', () => {
  test('nests tags under a parent no note carries on its own', () => {
    const tree = tagTreeOf([note('a.md', ['project/alpha']), note('b.md', ['project/beta'])]);

    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({ name: 'project', path: 'project', noteCount: 2 });
    expect(tree[0]?.children.map((child) => [child.path, child.noteCount])).toEqual([
      ['project/alpha', 1],
      ['project/beta', 1],
    ]);
  });

  test('counts a note once under a parent even when it has two tags below it', () => {
    const tree = tagTreeOf([note('a.md', ['project/alpha', 'project/beta'])]);

    expect(tree[0]?.noteCount).toBe(1);
  });

  test('merges tags that differ only by letter case and keeps the first spelling', () => {
    const tree = tagTreeOf([note('a.md', ['Idea']), note('b.md', ['idea'])]);

    expect(tree).toEqual([{ name: 'Idea', path: 'idea', noteCount: 2, children: [] }]);
  });

  test('orders siblings by note count, then name', () => {
    const tree = tagTreeOf([note('a.md', ['b']), note('b.md', ['a']), note('c.md', ['c']), note('d.md', ['c'])]);

    expect(tree.map((node) => node.name)).toEqual(['c', 'a', 'b']);
  });

  test('skips empty segments so no node has a blank name', () => {
    const tree = tagTreeOf([note('a.md', ['/inbox']), note('b.md', ['work//todo']), note('c.md', ['done/'])]);

    expect(tree.map((node) => node.path)).toEqual(['done', 'inbox', 'work']);
    expect(tree.find((node) => node.path === 'work')?.children.map((child) => child.path)).toEqual(['work/todo']);
  });

  test('names a parent from its own tag spelling, not from a tag nested below it', () => {
    const tree = tagTreeOf([note('a.md', ['Project/Alpha']), note('b.md', ['project'])]);

    expect(tree[0]?.name).toBe('project');
  });

  test('returns no nodes when no note has a tag', () => {
    expect(tagTreeOf([note('a.md', [])])).toEqual([]);
  });
});
