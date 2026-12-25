import { useEffect, useState } from 'react';
import { isAnalyticsBuild, shouldAskForConsent } from './analytics';
import { hasFolderToLose, useAppStore, type ScanState } from './appStore';
import { ConsentPanel } from './components/ConsentPanel';
import { FilterBar } from './components/FilterBar';
import { FirstRunScreen } from './components/FirstRunScreen';
import { NoteDrawer } from './components/NoteDrawer';
import { SettingsDrawer } from './components/SettingsDrawer';
import { SiteFooter } from './components/SiteFooter';
import { TopBar } from './components/TopBar';
import { ViewPanel } from './components/ViewPanel';
import { preventBrowserFileDrop } from './preventBrowserFileDrop';
import { TAB_NAMES, TAB_SUMMARIES } from './tabs';

function reusedSentence(reusedCount: number): string {
  if (reusedCount === 0) {
    return '';
  }
  const unchanged = reusedCount === 1 ? '1 was unchanged' : `${reusedCount.toLocaleString('en')} were unchanged`;
  return ` ${unchanged} since the last scan, so ${reusedCount === 1 ? 'it came' : 'they came'} from the cache.`;
}

export function ScanProgress({ scan }: { scan: ScanState }) {
  if (scan.status === 'failed') {
    return <p role="alert">{scan.error}</p>;
  }
  if (scan.status === 'idle' || scan.filesTotal === 0) {
    return null;
  }
  const noteCount = scan.filesTotal.toLocaleString('en');
  const noteWord = scan.filesTotal === 1 ? 'note' : 'notes';
  // The top bar already counts the notes, so a scan that read everything fresh keeps its summary for screen readers only.
  const isSummaryVisible = scan.status === 'scanning' || scan.reusedCount > 0;
  return (
    <>
      <p role="status" className={isSummaryVisible ? undefined : 'visually-hidden'}>
        {scan.status === 'scanning' ? (
          <>
            <progress max={scan.filesTotal} value={scan.filesParsed} aria-label="Parsing notes" />{' '}
            Parsed {scan.filesParsed.toLocaleString('en')} of {noteCount} {noteWord}…
          </>
        ) : (
          `Parsed ${noteCount} ${noteWord}.${reusedSentence(scan.reusedCount)}`
        )}
      </p>
      {scan.unreadableCount > 0 && (
        <p role="alert">
          {scan.unreadableCount.toLocaleString('en')} {scan.unreadableCount === 1 ? 'note' : 'notes'} could not be read.
        </p>
      )}
      {scan.oversizedCount > 0 && (
        <p role="status">
          {scan.oversizedCount.toLocaleString('en')} {scan.oversizedCount === 1 ? 'note is' : 'notes are'} over 2 MB, so{' '}
          {scan.oversizedCount === 1 ? 'it was' : 'they were'} listed but not read.
        </p>
      )}
    </>
  );
}

/** The consent banner closes with its focused button, so focus moves to the heading rather than being lost. */
function focusFirstScreenHeading() {
  const heading = document.querySelector<HTMLElement>('.first-run h1');
  heading?.focus({ preventScroll: true });
  // Scrolling down to a tall banner can leave the heading above the window. Only keyboard focus follows it,
  // so the page does not jump under a mouse or touch.
  if (heading?.matches(':focus-visible')) {
    heading.scrollIntoView({ block: 'nearest' });
  }
}

// Firefox and some mice report wheel movement in lines, not pixels. A page-sized notch is treated as a line, because the strip is short.
const WHEEL_LINE_HEIGHT_PX = 16;

export function App() {
  const activeTab = useAppStore((state) => state.activeTab);
  const selectTab = useAppStore((state) => state.selectTab);
  const openedFolder = useAppStore((state) => state.openedFolder);
  const holdsFolder = useAppStore(hasFolderToLose);
  const openFolderError = useAppStore((state) => state.openFolderError);
  const dismissOpenFolderError = useAppStore((state) => state.dismissOpenFolderError);
  const isStale = useAppStore((state) => state.isOpenedFolderStale);
  const linkNotice = useAppStore((state) => state.linkNotice);
  const dismissLinkNotice = useAppStore((state) => state.dismissLinkNotice);
  const scan = useAppStore((state) => state.scan);
  // Read once, so the panel stays to announce the result after the visitor chooses.
  const [asksForConsent] = useState(shouldAskForConsent);
  // The banner holds the reload confirmation and shows only on the first-run screen, which therefore stays up until the visitor answers.
  const [isConfirmingDecline, setIsConfirmingDecline] = useState(false);
  const folderOnScreen = isConfirmingDecline ? null : openedFolder;

  useEffect(preventBrowserFileDrop, []);

  // The tab strip scrolls sideways at narrow widths, so a tab picked from a link or the keyboard can sit off screen.
  useEffect(() => {
    const currentTab = document.querySelector<HTMLElement>('.tab-list [aria-current="page"]');
    const tabList = currentTab?.parentElement?.closest<HTMLElement>('.tab-list');
    if (!currentTab || !tabList) return;
    // Scrolls the strip only: scrollIntoView would also move the page when the strip is off screen.
    // Keeps the tab clear of the edge fades, which the strip's scroll padding is sized to match.
    const fadeSizePx = parseFloat(getComputedStyle(tabList).scrollPaddingInlineStart) || 0;
    const tabBox = currentTab.getBoundingClientRect();
    const listBox = tabList.getBoundingClientRect();
    const clearStart = listBox.left + fadeSizePx;
    const clearEnd = listBox.right - fadeSizePx;
    if (tabBox.left < clearStart) tabList.scrollBy({ left: tabBox.left - clearStart });
    else if (tabBox.right > clearEnd) tabList.scrollBy({ left: tabBox.right - clearEnd });
  }, [activeTab, folderOnScreen]);

  // A plain mouse wheel only moves the page, and the strip has no scrollbar, so turn its vertical wheel movement sideways.
  useEffect(() => {
    const tabList = document.querySelector<HTMLElement>('.tab-list');
    if (!tabList) return;
    const scrollSideways = (event: WheelEvent) => {
      const isMostlyVertical = Math.abs(event.deltaY) > Math.abs(event.deltaX);
      const maxScrollLeft = tabList.scrollWidth - tabList.clientWidth;
      const canScrollThatWay = event.deltaY < 0 ? tabList.scrollLeft > 0 : tabList.scrollLeft < maxScrollLeft;
      if (!isMostlyVertical || !canScrollThatWay) return;
      event.preventDefault();
      const wheelDeltaPx = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * WHEEL_LINE_HEIGHT_PX;
      tabList.scrollBy({ left: wheelDeltaPx });
    };
    // Not passive, because preventDefault is what stops the page from scrolling too.
    tabList.addEventListener('wheel', scrollSideways, { passive: false });
    return () => tabList.removeEventListener('wheel', scrollSideways);
  }, [folderOnScreen]);

  const hasFinishedScan = scan.status === 'done' && !isStale && (folderOnScreen?.files.length ?? 0) > 0;

  return (
    <>
      <TopBar openedFolder={folderOnScreen} />
      {openFolderError && (
        <div role="alert" className="error-banner">
          <span>
            {openFolderError}
            {isStale && ' The notes shown are from the last scan that worked.'}
          </span>
          <button type="button" onClick={dismissOpenFolderError}>
            Dismiss
          </button>
        </div>
      )}
      {linkNotice && (
        <div role="status" className="error-banner">
          <span>{linkNotice}</span>
          <button type="button" onClick={dismissLinkNotice}>
            Dismiss
          </button>
        </div>
      )}
      {/* Early in the page for keyboard users, and drawn at the bottom by CSS. isAnalyticsBuild comes
          first so an offline build drops the banner and its text. */}
      {isAnalyticsBuild && asksForConsent && !folderOnScreen && (
        <ConsentPanel
          placement="first-run"
          hasOpenFolder={holdsFolder}
          onConfirmingDeclineChange={setIsConfirmingDecline}
          onBannerClosedWithFocus={focusFirstScreenHeading}
        />
      )}
      {folderOnScreen ? (
        <>
          <FilterBar />
          <nav aria-label="Views" className="tab-bar">
            <ul className="tab-list">
              {TAB_NAMES.map((tabName) => (
                <li key={tabName}>
                  <button
                    type="button"
                    aria-current={tabName === activeTab ? 'page' : undefined}
                    onClick={() => selectTab(tabName)}
                  >
                    {tabName}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <main>
            <h1>{activeTab}</h1>
            <p className="tab-summary">{TAB_SUMMARIES[activeTab]}</p>
            {!hasFinishedScan && (
              <p className={isStale ? 'stale-count' : undefined}>
                Opened {folderOnScreen.source.rootName}: {folderOnScreen.files.length} {folderOnScreen.files.length === 1 ? 'file' : 'files'} to scan.
              </p>
            )}
            <ScanProgress scan={scan} />
            {folderOnScreen.files.length === 0 && (
              <p>The folder is empty, or every file sits in an ignored folder. Check the ignore list in Settings.</p>
            )}
            <ViewPanel tab={activeTab} />
          </main>
          <NoteDrawer />
        </>
      ) : (
        <FirstRunScreen />
      )}
      <SettingsDrawer />
      {/* The folder view fills the window, so there Settings holds the privacy notice link. */}
      {!folderOnScreen && <SiteFooter hasOpenFolder={holdsFolder} />}
    </>
  );
}
