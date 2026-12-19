import { useState } from 'react';
import { useAppStore } from '../appStore';
import { addTag } from '../filtering/filterEdits';
import type { TagTreeNode } from '../filtering/tagTree';
import { formatCount } from '../formatting/formatNumbers';
import { useMatchedNotes } from '../useMatchedNotes';
import { TreeRow } from './TreeRow';
import { useAddToFilter } from './useAddToFilter';

const TOP_TAG_LIMIT = 20;

/** A tag is added in the filter's current mode, so choosing one never flips an "all of" filter to "any of". */
function TagButton({ tag }: { tag: string }) {
  const addToFilter = useAddToFilter();
  return (
    <button
      type="button"
      className="link-button value-name"
      title={tag}
      aria-label={`Add tag ${tag} to the filter`}
      onClick={() => addToFilter((filter) => addTag(filter, tag, filter.tags.mode))}
    >
      {tag}
    </button>
  );
}

/** Mounts the children only while the branch is open, so a collapsed tree stays cheap to rebuild on every filter change. */
function TagItem({ node, largestCount }: { node: TagTreeNode; largestCount: number }) {
  const addToFilter = useAddToFilter();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <li>
      <TreeRow
        name={node.name}
        path={node.path}
        noteCount={node.noteCount}
        share={node.noteCount / largestCount}
        choiceLabel={`Add tag ${node.path} to the filter`}
        onChoose={() => addToFilter((filter) => addTag(filter, node.path, filter.tags.mode))}
        branch={node.children.length === 0 ? undefined : { isOpen, onToggle: () => setIsOpen(!isOpen) }}
      />
      {isOpen && <TagBranch nodes={node.children} />}
    </li>
  );
}

/** Bars are scaled to the largest sibling, so each level stays comparable with itself. */
function TagBranch({ nodes }: { nodes: TagTreeNode[] }) {
  // Siblings are sorted most used first, so the first one is the largest.
  const largestCount = nodes[0]?.noteCount ?? 1;
  return (
    <ul className="folder-tree">
      {nodes.map((node) => (
        <TagItem key={node.path} node={node} largestCount={largestCount} />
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
              <TagButton tag={tag} />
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
          <TagBranch nodes={tagTree} />
        </section>
      )}
    </>
  );
}
