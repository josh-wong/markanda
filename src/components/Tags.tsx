import { useState } from 'react';
import { useAppStore } from '../appStore';
import { holdsTag, holdsTagPair, toggleTag, toggleTagPair } from '../filtering/filterEdits';
import { MAX_PAIRED_TAGS_PER_NOTE, MIN_NOTES_PER_PAIR, type TagPair } from '../filtering/tagPairs';
import type { TagTreeNode } from '../filtering/tagTree';
import { formatCount } from '../formatting/formatNumbers';
import { useMatchedNotes } from '../useMatchedNotes';
import { ShowMore } from './ShowMore';
import { TreeRow } from './TreeRow';
import { useAddToFilter } from './useAddToFilter';

const TOP_TAG_LIMIT = 20;
const TOP_PAIR_LIMIT = 20;

/** A tag is added in the filter's current mode, so choosing one never flips an "all of" filter to "any of". A held tag is removed. */
function TagButton({ tag }: { tag: string }) {
  const addToFilter = useAddToFilter();
  const isChosen = useAppStore((state) => holdsTag(state.filter, tag));
  return (
    <button
      type="button"
      className="link-button value-name"
      title={tag}
      aria-label={isChosen ? `Remove tag ${tag} from the filter` : `Add tag ${tag} to the filter`}
      aria-pressed={isChosen}
      onClick={() => addToFilter((filter) => toggleTag(filter, tag))}
    >
      {tag}
    </button>
  );
}

/** Both tags are added together, or both removed; see `addTagPair` for which mode they get. */
function TagPairButton({ pair: { tags } }: { pair: TagPair }) {
  const addToFilter = useAddToFilter();
  const isChosen = useAppStore((state) => holdsTagPair(state.filter, tags[0], tags[1]));
  return (
    <button
      type="button"
      className="link-button value-name"
      aria-label={`${tags[0]} + ${tags[1]}, ${isChosen ? 'remove both tags from' : 'add both tags to'} the filter`}
      aria-pressed={isChosen}
      onClick={() => addToFilter((filter) => toggleTagPair(filter, tags[0], tags[1]))}
    >
      {tags[0]} + {tags[1]}
    </button>
  );
}

function TagBars({ tags, largestCount }: { tags: { tag: string; noteCount: number }[]; largestCount: number }) {
  return (
    <ul className="value-bars">
      {tags.map(({ tag, noteCount }) => (
        <li key={tag}>
          <TagButton tag={tag} />
          <span className="folder-bar" aria-hidden="true">
            <span style={{ width: `${(noteCount / largestCount) * 100}%` }} />
          </span>
          <span className="folder-count">{formatCount(noteCount)}</span>
        </li>
      ))}
    </ul>
  );
}

function TagPairBars({ pairs, largestCount }: { pairs: TagPair[]; largestCount: number }) {
  return (
    <ul className="value-bars">
      {pairs.map((pair) => (
        <li key={pair.tags.join('\0')}>
          <TagPairButton pair={pair} />
          <span className="folder-bar" aria-hidden="true">
            <span style={{ width: `${(pair.noteCount / largestCount) * 100}%` }} />
          </span>
          <span className="folder-count">{formatCount(pair.noteCount)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Mounts the children only while the branch is open, so a collapsed tree stays cheap to rebuild on every filter change. */
function TagItem({ node, largestCount }: { node: TagTreeNode; largestCount: number }) {
  const addToFilter = useAddToFilter();
  const isChosen = useAppStore((state) => holdsTag(state.filter, node.path));
  const [isOpen, setIsOpen] = useState(false);
  return (
    <li>
      <TreeRow
        name={node.name}
        path={node.path}
        noteCount={node.noteCount}
        share={node.noteCount / largestCount}
        choiceLabel={isChosen ? `Remove tag ${node.path} from the filter` : `Add tag ${node.path} to the filter`}
        isChosen={isChosen}
        onChoose={() => addToFilter((filter) => toggleTag(filter, node.path))}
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
  const tagPairs = filterEngine.aggregate('tagPairs', matched);
  const largestTopCount = tagCounts[0]?.noteCount ?? 1;
  const largestPairCount = tagPairs[0]?.noteCount ?? 1;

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
        <TagBars tags={tagCounts.slice(0, TOP_TAG_LIMIT)} largestCount={largestTopCount} />
        {tagCounts.length > TOP_TAG_LIMIT && (
          <ShowMore summary={`Show the other ${formatCount(tagCounts.length - TOP_TAG_LIMIT)} tags`}>
            <TagBars tags={tagCounts.slice(TOP_TAG_LIMIT)} largestCount={largestTopCount} />
          </ShowMore>
        )}
      </section>
      <section className="panel" aria-labelledby="tag-pairs-title">
        <h2 id="tag-pairs-title">Tags used together</h2>
        <p className="hint">Pairs of tags that appear together on at least {MIN_NOTES_PER_PAIR} notes, with the number of notes that carry both. A note with more than {MAX_PAIRED_TAGS_PER_NOTE} shared tags counts only the {MAX_PAIRED_TAGS_PER_NOTE} carried by the most notes, so a pair of rarer tags can show a lower count or be missing.</p>
        {tagPairs.length === 0 ? (
          <p>No two tags appear together on at least {MIN_NOTES_PER_PAIR} notes.</p>
        ) : (
          <>
            <TagPairBars pairs={tagPairs.slice(0, TOP_PAIR_LIMIT)} largestCount={largestPairCount} />
            {tagPairs.length > TOP_PAIR_LIMIT && (
              <ShowMore summary={`Show the other ${formatCount(tagPairs.length - TOP_PAIR_LIMIT)} pairs`}>
                <TagPairBars pairs={tagPairs.slice(TOP_PAIR_LIMIT)} largestCount={largestPairCount} />
              </ShowMore>
            )}
          </>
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
