import type { NoteIndex } from '../indexing/noteIndex';
import { compareStrings } from './filterState';
import type { IdSet } from './idSet';

export interface TagTreeNode {
  /** The last segment, spelled as on the first note that has it. */
  name: string;
  /** The whole path in lowercase, such as `project/alpha`. */
  path: string;
  /** Matching notes with this tag or any tag nested under it. */
  noteCount: number;
  /** Most used first, then by name. */
  children: TagTreeNode[];
}

interface BuildingNode {
  name: string;
  path: string;
  noteCount: number;
  childrenByPath: Map<string, BuildingNode>;
}

/**
 * Nests tags on `/`, so `project/alpha` sits under `project` even when no note carries
 * `project` alone. A note counts once per node, however many of its tags fall under it.
 * Returns [] when no matching note has a tag.
 */
export function summarizeTagTree(index: NoteIndex, ids: IdSet): TagTreeNode[] {
  const rootsByPath = new Map<string, BuildingNode>();
  ids.forEach((id) => {
    const countedOnThisNote = new Set<BuildingNode>();
    for (const tag of index.notes[id]?.tags ?? []) {
      const spelling = index.tagSpelling(tag.toLowerCase()) ?? tag;
      let siblings = rootsByPath;
      let path = '';
      for (const segment of spelling.split('/')) {
        path = path === '' ? segment.toLowerCase() : `${path}/${segment.toLowerCase()}`;
        let node = siblings.get(path);
        if (!node) {
          node = { name: segment, path, noteCount: 0, childrenByPath: new Map() };
          siblings.set(path, node);
        }
        if (!countedOnThisNote.has(node)) {
          countedOnThisNote.add(node);
          node.noteCount++;
        }
        siblings = node.childrenByPath;
      }
    }
  });
  return finishedNodes(rootsByPath);
}

function finishedNodes(nodesByPath: Map<string, BuildingNode>): TagTreeNode[] {
  return [...nodesByPath.values()]
    .map(({ name, path, noteCount, childrenByPath }) => ({ name, path, noteCount, children: finishedNodes(childrenByPath) }))
    .sort((first, second) => second.noteCount - first.noteCount || compareStrings(first.name, second.name));
}
