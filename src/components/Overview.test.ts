import { describe, expect, test } from 'vitest';
import { buildFolderTree } from './Overview';

describe('buildFolderTree', () => {
  test('nests each folder under its parent', () => {
    const tree = buildFolderTree([
      { folder: 'a', noteCount: 3 },
      { folder: 'a/b', noteCount: 2 },
      { folder: 'c', noteCount: 1 },
    ]);

    expect(tree.map((node) => node.path)).toEqual(['a', 'c']);
    expect(tree[0]?.children.map((node) => [node.name, node.path])).toEqual([['b', 'a/b']]);
  });

  test('lists siblings largest first at every level', () => {
    const tree = buildFolderTree([
      { folder: 'a', noteCount: 5 },
      { folder: 'a/x', noteCount: 1 },
      { folder: 'a/y', noteCount: 4 },
      { folder: 'b', noteCount: 9 },
    ]);

    expect(tree.map((node) => node.path)).toEqual(['b', 'a']);
    expect(tree[1]?.children.map((node) => node.path)).toEqual(['a/y', 'a/x']);
  });

  test('returns no nodes for no folders', () => {
    expect(buildFolderTree([])).toEqual([]);
  });
});
