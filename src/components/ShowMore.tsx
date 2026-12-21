import type { ReactNode } from 'react';

/** Keeps the rows past a list's cap closed until the visitor asks for them. */
export function ShowMore({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="show-more">
      <summary>{summary}</summary>
      {children}
    </details>
  );
}
