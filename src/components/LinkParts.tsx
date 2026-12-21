import type { ReactNode } from 'react';
import { useAppStore } from '../appStore';
import { SHOWN_LINK_ROWS } from '../filtering/linkSummary';
import { formatCount } from '../formatting/formatNumbers';

export function NoteButton({ path, title }: { path: string; title: string }) {
  const setOpenNotePath = useAppStore((state) => state.setOpenNotePath);
  return (
    <button type="button" className="link-button" title={path} onClick={() => setOpenNotePath(path)}>
      {title}
    </button>
  );
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${formatCount(count)} ${count === 1 ? singular : plural}`;
}

/**
 * Says how many rows a list left out; renders nothing when all of them are shown.
 * The filter advice is for lists the filter shapes. Pass `isFilterable={false}` for a list that belongs to one note.
 */
export function MoreRows({
  total,
  shown,
  limit = SHOWN_LINK_ROWS,
  isFilterable = true,
}: {
  total: number;
  shown: number;
  limit?: number;
  isFilterable?: boolean;
}) {
  if (total <= shown) return null;
  return (
    <p className="hint">
      and {formatCount(total - shown)} more, first {limit} shown.{isFilterable && ' Narrow the filter to list the rest.'}
    </p>
  );
}

/**
 * Scrolls to a list by id with buttons, one for each list with rows (none when every list is empty), because the URL hash holds the filter and a `#` link would replace it.
 * Focus moves to the heading so a keyboard or screen reader visitor lands in the list.
 */
export function JumpToLists({ lists }: { lists: { id: string; label: string; count: number }[] }) {
  const jumpTo = (headingId: string) => {
    const heading = document.getElementById(headingId);
    heading?.scrollIntoView({ block: 'start' });
    heading?.focus({ preventScroll: true });
  };
  const nonEmptyLists = lists.filter(({ count }) => count > 0);
  if (nonEmptyLists.length === 0) return null;
  return (
    <nav aria-label="Lists on this tab">
      <ul className="jump-list">
        {nonEmptyLists.map(({ id, label, count }) => (
          <li key={id}>
            <button type="button" className="link-button" onClick={() => jumpTo(id)}>
              {label} ({formatCount(count)})
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function LinkPanel({ id, title, hint, children }: { id: string; title: string; hint: string; children: ReactNode }) {
  return (
    <section className="panel link-panel" aria-labelledby={id}>
      <h2 id={id} tabIndex={-1}>{title}</h2>
      <p className="hint">{hint}</p>
      {children}
    </section>
  );
}
