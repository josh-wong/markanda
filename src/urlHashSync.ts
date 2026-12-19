import { useAppStore } from './appStore';
import { decodeFilterLink, encodeFilterLink } from './filtering/filterLink';
import { isFilterApplied } from './filtering/filterChips';
import type { FilterState } from './filtering/filterState';

/** True for a filter that restores nothing, so the page needs no hash. */
export function isDefaultFilter(filter: FilterState): boolean {
  return !isFilterApplied(filter) && !filter.includeFileDates;
}

/** The address of this page with the filter as its hash. Rejects only if the browser lacks `CompressionStream`. */
export async function buildViewLinkUrl(folderName: string, filter: FilterState): Promise<string> {
  const { origin, pathname, search } = window.location;
  return `${origin}${pathname}${search}#${await encodeFilterLink({ folderName, filter })}`;
}

// Compressing is asynchronous, so a slow write must not land after a newer one.
let latestWriteId = 0;

async function writeHashFor(folderName: string, filter: FilterState): Promise<void> {
  const writeId = ++latestWriteId;
  const { pathname, search } = window.location;
  if (isDefaultFilter(filter)) {
    window.history.replaceState(null, '', `${pathname}${search}`);
    return;
  }
  try {
    const fragment = await encodeFilterLink({ folderName, filter });
    if (writeId === latestWriteId) {
      window.history.replaceState(null, '', `${pathname}${search}#${fragment}`);
    }
  } catch {
    // A browser without CompressionStream still works; it just keeps no hash.
  }
}

/**
 * Reads the filter a link put in the hash, and from then on keeps the hash equal to the open
 * folder's filter. The hash is left alone until a folder is open, so a link survives until
 * the folder it names is chosen. Uses `replaceState`, so filtering adds no history entries.
 */
export function syncFilterWithUrlHash(): void {
  void decodeFilterLink(window.location.hash).then((filterLink) => {
    if (filterLink) {
      useAppStore.setState({ filterLink });
    }
  });
  useAppStore.subscribe((state, previous) => {
    const { openedFolder, filter } = state;
    const hasChanged = openedFolder !== previous.openedFolder || filter !== previous.filter;
    if (openedFolder && hasChanged) {
      void writeHashFor(openedFolder.source.rootName, filter);
    }
  });
}
