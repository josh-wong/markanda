import { formatCount } from '../formatting/formatNumbers';

interface TreeRowProps {
  name: string;
  /** The whole path, shown when the name is cut short. */
  path: string;
  noteCount: number;
  /** The row's note count as a share of the largest sibling, 0 to 1. */
  share: number;
  /** What choosing the name does, for a screen reader, such as "Add folder Daily to the filter". */
  choiceLabel: string;
  /** True when the filter already holds this row, so choosing it removes it. It is the button's pressed state; `choiceLabel` stays the same. */
  isChosen: boolean;
  onChoose: () => void;
  /** Undefined for a row with nothing below it. */
  branch?: { isOpen: boolean; onToggle: () => void };
}

/**
 * One row of a folder or tag tree. The chevron that opens the branch and the name that adds it
 * to the filter are separate buttons, because a button inside a `<summary>` is nested interactive content.
 */
export function TreeRow({ name, path, noteCount, share, choiceLabel, isChosen, onChoose, branch }: TreeRowProps) {
  return (
    <span className="folder-row">
      {branch ? (
        <button
          type="button"
          className="link-button tree-toggle"
          aria-expanded={branch.isOpen}
          aria-label={`${branch.isOpen ? 'Collapse' : 'Expand'} ${path}`}
          onClick={branch.onToggle}
        >
          <span aria-hidden="true">{branch.isOpen ? '▾' : '▸'}</span>
        </button>
      ) : (
        <span aria-hidden="true" />
      )}
      <button type="button" className="link-button folder-name-cell" title={path} aria-label={choiceLabel} aria-pressed={isChosen} onClick={onChoose}>
        {name}
      </button>
      <span className="folder-bar" aria-hidden="true">
        <span style={{ width: `${share * 100}%` }} />
      </span>
      <span className="folder-count">{formatCount(noteCount)}</span>
    </span>
  );
}
