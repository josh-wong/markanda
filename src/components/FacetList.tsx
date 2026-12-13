import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';

export interface FacetOption {
  /** Unique within the list. */
  id: string;
  label: string;
  /** Notes the option would leave in the filter. */
  noteCount?: number;
}

interface FacetListProps {
  searchLabel: string;
  options: FacetOption[];
  onChoose: (optionId: string) => void;
}

const ROW_HEIGHT_PX = 36;
const VISIBLE_ROWS = 7;
const EXTRA_ROWS_RENDERED = 6;

/**
 * A search box over a long list of choices, drawn with a virtual window so thousands of
 * folders or tags stay cheap. Focus never leaves the search box: the arrow keys move the
 * highlighted option and Enter chooses it, as in an ARIA combobox.
 */
export function FacetList({ searchLabel, options, onChoose }: FacetListProps) {
  const [searchText, setSearchText] = useState('');
  const [highlightedPosition, setHighlightedPosition] = useState(0);
  const scrollBoxRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const shownOptions = useMemo(() => {
    const lowerSearch = searchText.trim().toLowerCase();
    return lowerSearch === '' ? options : options.filter((option) => option.label.toLowerCase().includes(lowerSearch));
  }, [options, searchText]);

  // The compiler lint cannot memoise the virtualizer's functions, and this component does not ask it to.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: shownOptions.length,
    getScrollElement: () => scrollBoxRef.current,
    estimateSize: () => ROW_HEIGHT_PX,
    overscan: EXTRA_ROWS_RENDERED,
  });

  const lastPosition = shownOptions.length - 1;
  const activePosition = Math.min(highlightedPosition, Math.max(lastPosition, 0));
  const optionDomId = (position: number) => `${listId}-option-${position}`;
  // The list is virtualised, so the active option has no element until it scrolls into the rendered window.
  const isActiveOptionRendered = virtualizer.getVirtualItems().some((row) => row.index === activePosition && shownOptions[row.index]);

  useEffect(() => {
    if (shownOptions.length > 0) {
      virtualizer.scrollToIndex(activePosition);
    }
  }, [activePosition, shownOptions.length, virtualizer]);

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const moves: Record<string, number> = {
      ArrowDown: Math.min(activePosition + 1, lastPosition),
      ArrowUp: Math.max(activePosition - 1, 0),
      PageDown: Math.min(activePosition + VISIBLE_ROWS, lastPosition),
      PageUp: Math.max(activePosition - VISIBLE_ROWS, 0),
    };
    const movedTo = moves[event.key];
    if (movedTo !== undefined) {
      event.preventDefault();
      // With no rows `lastPosition` is -1, and storing it would leave nothing highlighted once rows arrive.
      if (shownOptions.length > 0) {
        setHighlightedPosition(movedTo);
      }
      return;
    }
    const activeOption = shownOptions[activePosition];
    if (event.key === 'Enter' && activeOption) {
      event.preventDefault();
      onChoose(activeOption.id);
    }
  }

  return (
    <div className="facet-list">
      <input
        type="text"
        role="combobox"
        aria-label={searchLabel}
        aria-expanded="true"
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={isActiveOptionRendered ? optionDomId(activePosition) : undefined}
        autoComplete="off"
        autoFocus
        value={searchText}
        onChange={(event) => {
          setSearchText(event.target.value);
          setHighlightedPosition(0);
        }}
        onKeyDown={handleKeyDown}
      />
      <div ref={scrollBoxRef} className="facet-scroll" style={{ height: ROW_HEIGHT_PX * VISIBLE_ROWS }}>
        <div id={listId} role="listbox" aria-label={searchLabel} style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((row) => {
            const option = shownOptions[row.index];
            if (!option) {
              return null;
            }
            return (
              <div
                key={option.id}
                id={optionDomId(row.index)}
                role="option"
                aria-selected={row.index === activePosition}
                aria-posinset={row.index + 1}
                aria-setsize={shownOptions.length}
                className="facet-option"
                style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: row.size, transform: `translateY(${row.start}px)` }}
                // Keep focus in the search box, so a click does not drop the keyboard position.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onChoose(option.id)}
              >
                <span className="facet-option-label">{option.label}</span>
                {option.noteCount !== undefined && <span className="facet-option-count">{option.noteCount.toLocaleString('en')}</span>}
              </div>
            );
          })}
        </div>
      </div>
      {shownOptions.length === 0 && <p role="status">Nothing matches that search.</p>}
    </div>
  );
}
