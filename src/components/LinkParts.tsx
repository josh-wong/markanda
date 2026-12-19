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

/** Says how many rows a list left out; renders nothing when all of them are shown. */
export function MoreRows({ total, shown, limit = SHOWN_LINK_ROWS }: { total: number; shown: number; limit?: number }) {
  return total > shown ? <p className="hint">and {formatCount(total - shown)} more, first {limit} shown</p> : null;
}

export function LinkPanel({ id, title, hint, children }: { id: string; title: string; hint: string; children: ReactNode }) {
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <p className="hint">{hint}</p>
      {children}
    </section>
  );
}

