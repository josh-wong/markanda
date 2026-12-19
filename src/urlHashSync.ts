import { useAppStore } from './appStore';
import { decodeFilterLink, encodeFilterLink, isFilterLinkHash } from './filtering/filterLink';
import { isDefaultFilter } from './filtering/filterChips';
import type { FilterState } from './filtering/filterState';

/** The address of this page with the filter as its hash, or null when the filter is too large for a link. Rejects only if the browser lacks `CompressionStream`. */
export async function buildViewLinkUrl(folderName: string, filter: FilterState): Promise<string | null> {
  const { origin, pathname, search } = window.location;
  const fragment = await encodeFilterLink({ folderName, filter });
  return fragment === null ? null : `${origin}${pathname}${search}#${fragment}`;
}

// Compressing is asynchronous, so a slow write must not land after a newer one.
let latestWriteId = 0;

// Typing in the search box changes the filter on every key. Safari throttles replaceState, so the hash waits for a pause.
const TEXT_WRITE_DELAY_MS = 300;
let pendingTextWrite: ReturnType<typeof setTimeout> | undefined;

async function writeHashFor(folderName: string, filter: FilterState): Promise<void> {
  const writeId = ++latestWriteId;
  const { pathname, search, hash } = window.location;
  const waitingLink = useAppStore.getState().filterLink;
  if (isDefaultFilter(filter) && waitingLink === null && (await decodeFilterLink(hash)) === null) {
    // A default filter has no link of its own, so the hash stays unless it is a link that was already applied.
    return;
  }
  // With no filter on screen, the address goes back to the link that is waiting, so a filter that was cleared leaves no hash behind.
  const linkToShow = isDefaultFilter(filter) ? waitingLink : { folderName, filter };
  let fragment: string | null = null;
  if (linkToShow !== null) {
    try {
      fragment = await encodeFilterLink(linkToShow);
    } catch {
      // A browser without CompressionStream still works; it just keeps no hash.
      return;
    }
  }
  if (fragment !== null && hash === `#${fragment}`) {
    return;
  }
  if (writeId === latestWriteId) {
    // A filter too large for a link leaves no fragment, so the hash of an older filter does not stay behind.
    try {
      window.history.replaceState(null, '', fragment === null ? `${pathname}${search}` : `${pathname}${search}#${fragment}`);
    } catch {
      // Safari throws once a page calls replaceState too often. The hash then lags the filter until the next change.
    }
  }
}

/**
 * A link for another folder waits and leaves its hash in the address bar. While a filter is
 * applied, the address must keep describing that filter, so the hash is written back.
 */
function restoreHashOfShownFilter(): void {
  const { openedFolder, filter, filterLink } = useAppStore.getState();
  if (openedFolder && filterLink !== null && !isDefaultFilter(filter)) {
    void writeHashFor(openedFolder.source.rootName, filter);
  }
}

async function takeLinkFromHash(): Promise<void> {
  const { hash } = window.location;
  const filterLink = await decodeFilterLink(hash);
  if (filterLink) {
    useAppStore.getState().receiveFilterLink(filterLink);
    restoreHashOfShownFilter();
  } else if (isFilterLinkHash(hash)) {
    useAppStore.getState().reportUnreadableLink();
  }
}

/**
 * Takes the filter a link put in the hash, now and whenever a link is pasted into the open
 * page, and keeps the hash equal to the open folder's filter. A link waiting for its folder
 * keeps its hash until the visitor filters something else. Uses `replaceState`, so filtering
 * adds no history entries and fires no `hashchange`.
 */
export function syncFilterWithUrlHash(): void {
  void takeLinkFromHash();
  window.addEventListener('hashchange', () => void takeLinkFromHash());
  useAppStore.subscribe((state, previous) => {
    const { openedFolder, filter } = state;
    const hasChanged = openedFolder !== previous.openedFolder || filter !== previous.filter;
    if (!openedFolder || !hasChanged) {
      return;
    }
    const hasFilterChanged = filter !== previous.filter;
    if (hasFilterChanged && state.filterLink !== null && !isDefaultFilter(filter)) {
      // The notice names the waiting link, so it goes with it. A rescan changes the folder but not the filter, so the link keeps waiting.
      useAppStore.setState({ filterLink: null, linkNotice: null });
    }
    clearTimeout(pendingTextWrite);
    const isTyping = filter.text !== previous.filter.text && openedFolder === previous.openedFolder;
    if (isTyping) {
      pendingTextWrite = setTimeout(() => {
        const latest = useAppStore.getState();
        if (latest.openedFolder) {
          void writeHashFor(latest.openedFolder.source.rootName, latest.filter);
        }
      }, TEXT_WRITE_DELAY_MS);
      return;
    }
    void writeHashFor(openedFolder.source.rootName, filter);
  });
}
