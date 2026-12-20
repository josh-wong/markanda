import { useAppStore, type ScanState } from '../appStore';
import { nextThemePreference } from '../theme';
import { useFolderChooser } from './useFolderChooser';

const THEME_LABELS = { system: 'System', light: 'Light', dark: 'Dark' } as const;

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

/** Folder name, scan status, and the buttons that rescan, open another folder, change settings and switch theme. */
export function TopBar() {
  const openedFolder = useAppStore((state) => state.openedFolder);
  const scan = useAppStore((state) => state.scan);
  const isStale = useAppStore((state) => state.isOpenedFolderStale);
  const isOpeningFolder = useAppStore((state) => state.isOpeningFolder);
  const openSource = useAppStore((state) => state.openSource);
  const themePreference = useAppStore((state) => state.themePreference);
  const setThemePreference = useAppStore((state) => state.setThemePreference);
  const isSettingsOpen = useAppStore((state) => state.isSettingsOpen);
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const { chooseFolder, folderInput } = useFolderChooser();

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

  return (
    <header className="top-bar">
      <span className="app-title">Markanda</span>
      {openedFolder && (
        <div className="folder-status">
          <span className="folder-name">{openedFolder.source.rootName}</span>
          <span role="status" aria-live={scan.status === 'scanning' ? 'off' : 'polite'} className={isStale ? 'stale-count' : undefined}>
            {isOpeningFolder ? 'Reading the folder…' : scanSummary(scan, isStale)}
          </span>
        </div>
      )}
      <span className="filter-spacer" />
      {openedFolder && (
        <>
          <button type="button" onClick={rescan} disabled={isOpeningFolder || scan.status === 'scanning'}>
            Rescan
          </button>
          <button type="button" onClick={() => void chooseFolder()}>
            Open another folder
          </button>
          {folderInput}
        </>
      )}
      <button type="button" aria-pressed={isSettingsOpen} onClick={() => setSettingsOpen(!isSettingsOpen)}>
        Settings
      </button>
      <button
        type="button"
        onClick={() => setThemePreference(nextThemePreference(themePreference))}
        aria-label={`Theme: ${THEME_LABELS[themePreference]}. Change theme`}
      >
        Theme: {THEME_LABELS[themePreference]}
      </button>
    </header>
  );
}
