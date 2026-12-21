import { useState, type ReactNode } from 'react';

/**
 * Keeps the rows past a list's cap closed until the visitor asks for them.
 * Mounts the rows on the first open and keeps them, so a long list that was never opened costs nothing on each
 * filter change, and a row's own state (an expanded folder) survives closing the list.
 */
export function ShowMore({ summary, children }: { summary: string; children: ReactNode }) {
  const [hasBeenOpened, setHasBeenOpened] = useState(false);
  return (
    <details className="show-more" onToggle={(event) => event.currentTarget.open && setHasBeenOpened(true)}>
      <summary>{summary}</summary>
      {hasBeenOpened && children}
    </details>
  );
}
