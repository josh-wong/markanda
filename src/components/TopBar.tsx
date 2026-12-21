import { useAppStore, type ScanState } from '../appStore';
import { SOURCE_URL } from '../siteLinks';
import { effectiveColorScheme, oppositeColorScheme, preferenceAfterToggle } from '../theme';
import { FolderIcon, GearIcon, GitHubIcon, MoonIcon, RefreshIcon, SunIcon } from './icons';
import { useFolderChooser } from './useFolderChooser';
import { useSystemScheme } from './useSystemScheme';

/**
 * What the folder chip says beside the folder name. Returns an empty string for a finished, current scan,
 * because the filter bar already counts the notes.
 */
function scanSummary(scan: ScanState, isStale: boolean): string {
  const noteCount = scan.filesTotal.toLocaleString('en');
  const staleNotice = '(out of date: the last attempt to read the folder failed)';
  const staleSuffix = isStale ? ` ${staleNotice}` : '';
  switch (scan.status) {
    case 'scanning':
      return `Parsing ${scan.filesParsed.toLocaleString('en')} of ${noteCount} notes…`;
    case 'done':
      return isStale ? staleNotice : '';
    case 'failed':
      return `Scan failed${staleSuffix}`;
    case 'idle':
      return `${noteCount} files${staleSuffix}`;
  }
}

/** The app name, the folder chip, and the icon buttons that rescan, open another folder, change settings, link to the source and switch theme. */
export function TopBar() {
  const openedFolder = useAppStore((state) => state.openedFolder);
  const scan = useAppStore((state) => state.scan);
  const isStale = useAppStore((state) => state.isOpenedFolderStale);
  const isOpeningFolder = useAppStore((state) => state.isOpeningFolder);
  const openSource = useAppStore((state) => state.openSource);
  const selectTab = useAppStore((state) => state.selectTab);
  const themePreference = useAppStore((state) => state.themePreference);
  const setThemePreference = useAppStore((state) => state.setThemePreference);
  const activeTab = useAppStore((state) => state.activeTab);
  const isSettingsOpen = useAppStore((state) => state.isSettingsOpen);
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const { chooseFolder, folderInput } = useFolderChooser();
  const systemScheme = useSystemScheme();
  const shownScheme = effectiveColorScheme(themePreference, systemScheme);
  const nextScheme = oppositeColorScheme(themePreference, systemScheme);
  const schemeLabels = { light: 'Light', dark: 'Dark' } as const;
  const themeButtonName = `Theme: ${schemeLabels[shownScheme]}. Switch to ${schemeLabels[nextScheme]}`;

  function rescan() {
    if (!openedFolder) {
      return;
    }
    // Only the picker keeps a live handle. A folder input or a drop is a snapshot, so the same folder must be chosen again.
    if (openedFolder.source.kind === 'picker') {
      void openSource(openedFolder.source);
    } else {
      void chooseFolder();
    }
  }

  const isAlreadyHome = activeTab === 'Overview' && !isSettingsOpen;

  return (
    <header className="top-bar">
      <button
        type="button"
        className="app-title"
        aria-label="Markanda, back to Overview"
        // A home link that keeps the filter. On Overview there is nowhere to go back to, so it only looks and
        // reports as disabled: a real `disabled` would drop keyboard focus when this click lands on Overview.
        aria-disabled={isAlreadyHome}
        onClick={() => {
          if (isAlreadyHome) {
            return;
          }
          setSettingsOpen(false);
          selectTab('Overview');
        }}
      >
        Markanda
      </button>
      {openedFolder && (
        <div className="folder-status">
          <span className="folder-name">{openedFolder.source.rootName}</span>
          <span role="status" aria-live={scan.status === 'scanning' ? 'off' : 'polite'} className={isStale ? 'stale-count' : undefined}>
            {isOpeningFolder ? 'Reading the folder…' : scanSummary(scan, isStale)}
          </span>
        </div>
      )}
      <span className="filter-spacer" />
      {/* Settings replaces the views and its Save button rescans, so these two would only compete with it. */}
      {openedFolder && !isSettingsOpen && (
        <>
          <button
            type="button"
            className="icon-button"
            title="Rescan"
            aria-label="Rescan"
            onClick={rescan}
            disabled={isOpeningFolder || scan.status === 'scanning'}
          >
            <RefreshIcon />
          </button>
          <button type="button" className="icon-button" title="Open another folder" onClick={() => void chooseFolder()}>
            <FolderIcon />
            <span className="icon-button-label">Open another folder</span>
          </button>
        </>
      )}
      {openedFolder && folderInput}
      <button
        type="button"
        className="icon-button"
        title="Settings"
        aria-label="Settings"
        aria-pressed={isSettingsOpen}
        onClick={() => setSettingsOpen(!isSettingsOpen)}
      >
        <GearIcon />
      </button>
      <a className="icon-button" href={SOURCE_URL} target="_blank" rel="noopener noreferrer" title="Source on GitHub" aria-label="Source on GitHub">
        <GitHubIcon />
      </a>
      <button
        type="button"
        className="icon-button"
        title={themeButtonName}
        aria-label={themeButtonName}
        onClick={() => setThemePreference(preferenceAfterToggle(themePreference, systemScheme))}
      >
        {shownScheme === 'dark' ? <MoonIcon /> : <SunIcon />}
      </button>
    </header>
  );
}
