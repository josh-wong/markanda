import { useState, type ReactNode } from 'react';

/**
 * Keeps the rows past a list's cap closed until the visitor asks for them.
 * Mounts the rows only while open, so a long closed list costs nothing on each filter change.
 */
export function ShowMore({ summary, children }: { summary: string; children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <details className="show-more" onToggle={(event) => setIsOpen(event.currentTarget.open)}>
      <summary>{summary}</summary>
      {isOpen && children}
    </details>
  );
}
