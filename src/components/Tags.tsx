import { useState } from 'react';
import { useAppStore } from '../appStore';
import type { TagTreeNode } from '../filtering/tagTree';
import { formatCount } from '../formatting/formatNumbers';
import { useMatchedNotes } from '../useMatchedNotes';

const TOP_TAG_LIMIT = 20;

function TagRow({ node, largestCount }: { node: TagTreeNode; largestCount: number }) {
  return (
    <span className="folder-row">
      <span className="folder-name-cell" title={node.name}>{node.name}</span>
      <span className="folder-bar" aria-hidden="true">
        <span style={{ width: `${(node.noteCount / largestCount) * 100}%` }} />
      </span>
      <span className="folder-count">{formatCount(node.noteCount)}</span>
    </span>
  );
}

/** Mounts the children only while the branch is open, so a collapsed tree stays cheap to rebuild on every filter change. */
function TagBranchWithChildren({ node, largestCount }: { node: TagTreeNode; largestCount: number }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <details open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)}>
      <summary>
        <TagRow node={node} largestCount={largestCount} />
      </summary>
      {isOpen && <TagBranch nodes={node.children} largestCount={largestCount} />}
    </details>
  );
}

function TagBranch({ nodes, largestCount }: { nodes: TagTreeNode[]; largestCount: number }) {
  return (
    <ul className="folder-tree">
      {nodes.map((node) => (
        <li key={node.path}>
          {node.children.length === 0 ? (
            <TagRow node={node} largestCount={largestCount} />
          ) : (
            <TagBranchWithChildren node={node} largestCount={largestCount} />
          )}
        </li>
      ))}
    </ul>
  );
}

/** The most used tags and the tree of nested tags, for the filtered notes. */
export function Tags() {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const matched = useMatchedNotes();
  const tagCounts = filterEngine.aggregate('tagCounts', matched);
  const tagTree = filterEngine.aggregate('tagTree', matched);
  const largestTopCount = tagCounts[0]?.noteCount ?? 1;
  // The tree's roots are sorted most used first, so the first root is the largest.
  const largestTreeCount = tagTree[0]?.noteCount ?? 1;

  if (tagCounts.length === 0) {
    return <p>{matched.ids.size === 0 ? 'No notes match the filter.' : 'No matching note has a tag.'}</p>;
  }
  return (
    <>
      <section className="panel" aria-labelledby="top-tags-title">
        <h2 id="top-tags-title">Most used tags</h2>
        <p className="hint">
          {formatCount(tagCounts.length)} different {tagCounts.length === 1 ? 'tag' : 'tags'} across the {formatCount(matched.ids.size)} notes in the current filter.
        </p>
        <ul className="value-bars">
          {tagCounts.slice(0, TOP_TAG_LIMIT).map(({ tag, noteCount }) => (
            <li key={tag}>
              <span className="value-name" title={tag}>{tag}</span>
              <span className="folder-bar" aria-hidden="true">
                <span style={{ width: `${(noteCount / largestTopCount) * 100}%` }} />
              </span>
              <span className="folder-count">{formatCount(noteCount)}</span>
            </li>
          ))}
        </ul>
        {tagCounts.length > TOP_TAG_LIMIT && (
          <p className="hint">
            and {formatCount(tagCounts.length - TOP_TAG_LIMIT)} more {tagTree.length > 0 ? 'tags in the tree below' : 'tags'}
          </p>
        )}
      </section>
      {tagTree.length > 0 && (
        <section className="panel" aria-labelledby="tag-tree-title">
          <h2 id="tag-tree-title">Tag tree</h2>
          <p className="hint">Tags such as project/alpha nest under project. A count includes the notes of every tag below it.</p>
          <TagBranch nodes={tagTree} largestCount={largestTreeCount} />
        </section>
      )}
    </>
  );
}
