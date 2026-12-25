import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isAnalyticsBuild } from '../analytics';
import { hasFolderToLose, useAppStore } from '../appStore';
import type { ScanSettings } from '../ingestion/scanSettings';
import type { Palette } from '../palette';
import type { ThemePreference } from '../theme';
import { ConsentPanel } from './ConsentPanel';
import { DialogHeader } from './DialogHeader';
import { useSystemScheme } from './useSystemScheme';

const THEME_CHOICES: { preference: ThemePreference; label: string }[] = [
  { preference: 'system', label: 'System' },
  { preference: 'light', label: 'Light' },
  { preference: 'dark', label: 'Dark' },
];

const PALETTE_CHOICES: { palette: Palette; label: string }[] = [
  { palette: 'petrol', label: 'Petrol' },
  { palette: 'slate', label: 'Slate' },
  { palette: 'paper', label: 'Paper' },
  { palette: 'classic', label: 'Classic' },
];

/** Drops blank lines and stray spaces, so typing only those does not count as a change. */
function trimSettings(settings: ScanSettings): ScanSettings {
  return {
    ...settings,
    ignoredFolders: settings.ignoredFolders.map((line) => line.trim()).filter((line) => line !== ''),
    createdDateKey: settings.createdDateKey.trim(),
    modifiedDateKey: settings.modifiedDateKey.trim(),
  };
}

/**
 * A modal side panel for the scan rules, the theme and, in the hosted build, the analytics choice. It stays mounted so it can slide out as well as in.
 * Saving rescans the open folder under the new rules. Saving an unchanged form only closes, unless the
 * last attempt to read a folder or parse its notes failed.
 */
export function SettingsDrawer() {
  const scanSettings = useAppStore((state) => state.scanSettings);
  const updateScanSettings = useAppStore((state) => state.updateScanSettings);
  const isSettingsOpen = useAppStore((state) => state.isSettingsOpen);
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const clearCache = useAppStore((state) => state.clearCache);
  const holdsFolder = useAppStore(hasFolderToLose);
  // Each close discards the consent panel, so an unanswered reload confirmation doesn't wait in a closed drawer.
  const [closeCount, setCloseCount] = useState(0);
  const isOpenedFolderStale = useAppStore((state) => state.isOpenedFolderStale);
  const hasScanFailed = useAppStore((state) => state.scan.status === 'failed');
  const themePreference = useAppStore((state) => state.themePreference);
  const setThemePreference = useAppStore((state) => state.setThemePreference);
  const palette = useAppStore((state) => state.palette);
  const setPalette = useAppStore((state) => state.setPalette);
  const [draft, setDraft] = useState(scanSettings);
  const [cacheStatus, setCacheStatus] = useState<string | null>(null);
  const [wasSettingsOpen, setWasSettingsOpen] = useState(isSettingsOpen);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const systemScheme = useSystemScheme();
  const hasUnsavedChanges = JSON.stringify(trimSettings(draft)) !== JSON.stringify(trimSettings(scanSettings));

  // Each opening starts from the saved settings, so edits that were closed without saving do not linger.
  // Reset during render rather than in the effect, so the drawer is never shown with the old status.
  if (isSettingsOpen !== wasSettingsOpen) {
    setWasSettingsOpen(isSettingsOpen);
    if (isSettingsOpen) {
      setDraft(scanSettings);
      setCacheStatus(null);
    }
  }

  // The pinned header and action bar grow with text size and wrapping, so the stylesheet needs their real heights.
  useEffect(() => {
    const dialog = dialogRef.current!;
    const header = dialog.querySelector<HTMLElement>('.dialog-header')!;
    const actionBar = dialog.querySelector<HTMLElement>('.dialog-actions')!;
    // Rounded up, because offsetHeight can round a fractional height down and leave the stylesheet too much room.
    const heightPx = (element: HTMLElement) => Math.ceil(element.getBoundingClientRect().height);
    const observer = new ResizeObserver(() => {
      dialog.style.setProperty('--drawer-header-size', `${heightPx(header)}px`);
      dialog.style.setProperty('--drawer-actions-size', `${heightPx(actionBar)}px`);
    });
    observer.observe(header, { box: 'border-box' });
    observer.observe(actionBar, { box: 'border-box' });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (isSettingsOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isSettingsOpen && dialog.open) {
      dialog.close();
    }
  }, [isSettingsOpen]);

  async function clearCacheAndReport() {
    try {
      await clearCache();
      setCacheStatus('Cache cleared.');
    } catch {
      setCacheStatus('The cache could not be cleared. Try again, or clear this site\'s data in your browser settings.');
    }
  }

  function saveAndClose(event: FormEvent) {
    event.preventDefault();
    // The settings are stored before the folder is read, so a failed rescan leaves the form looking unchanged.
    if (hasUnsavedChanges || isOpenedFolderStale || hasScanFailed) {
      void updateScanSettings(trimSettings(draft));
    }
    setSettingsOpen(false);
  }

  function updateDraft(changes: Partial<ScanSettings>) {
    setDraft((current) => ({ ...current, ...changes }));
  }

  return (
    <dialog
      ref={dialogRef}
      className="settings-drawer"
      aria-labelledby="settings-title"
      // Escape and Close discard the draft on purpose; a backdrop click does not, so a stray click cannot lose typed edits.
      closedby="closerequest"
      onClose={() => {
        setSettingsOpen(false);
        setCloseCount((count) => count + 1);
      }}
    >
      <DialogHeader title="Settings" titleId="settings-title" dialogRef={dialogRef} />
      {/* Outside the form because the theme applies at once, while the form's fields wait for Save and rescan. */}
      <fieldset>
        <legend>
          <h3>Appearance</h3>
        </legend>
        {THEME_CHOICES.map(({ preference, label }) => (
          <label key={preference} className="checkbox-label">
            <input
              type="radio"
              name="theme"
              checked={themePreference === preference}
              onChange={() => setThemePreference(preference)}
            />
            {preference === 'system' ? `${label} (currently ${systemScheme})` : label}
          </label>
        ))}
        <p className="hint">Theme changes apply at once and are not undone by Cancel. System follows your device. The header button pins light or dark; choose System here to follow your device again.</p>
      </fieldset>
      <fieldset>
        <legend>
          <h3>Color theme</h3>
        </legend>
        {PALETTE_CHOICES.map((choice) => (
          <label key={choice.palette} className="checkbox-label">
            <input
              type="radio"
              name="palette"
              checked={palette === choice.palette}
              onChange={() => setPalette(choice.palette)}
            />
            <span className="palette-swatch" data-palette={choice.palette} aria-hidden="true" />
            {choice.label}
          </label>
        ))}
        <p className="hint">Color themes change the header, page, cards and chart grid lines, and work in light and dark mode. Chart data colors stay the same. Like Theme, a color theme applies at once and is not undone by Cancel.</p>
      </fieldset>

      <form id="scan-settings-form" onSubmit={saveAndClose}>
        <h3>Ignore list</h3>
        <label>
          Folders to ignore, one per line
          <textarea
            rows={6}
            value={draft.ignoredFolders.join('\n')}
            onChange={(event) => updateDraft({ ignoredFolders: event.target.value.split('\n') })}
            // Focus scrolls only the caret into view, which can leave the rest behind the action bar.
            // Tab's keyup arrives only after keyboard focus, so a click never moves the drawer.
            onKeyUp={(event) => {
              if (event.key === 'Tab') {
                event.currentTarget.scrollIntoView({ block: 'nearest' });
              }
            }}
          />
        </label>
        <p className="hint">
          Folder names match without regard to letter case, so <code>Drafts</code> and <code>drafts</code> are both
          skipped, including on Linux where they differ.
        </p>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={draft.ignoreDotFolders}
            onChange={(event) => updateDraft({ ignoreDotFolders: event.target.checked })}
          />
          Ignore every folder whose name starts with a dot
        </label>

        <h3>Date keys</h3>
        <label>
          Frontmatter key for the created date
          <input
            type="text"
            value={draft.createdDateKey}
            placeholder="created, date, created_at or published"
            onChange={(event) => updateDraft({ createdDateKey: event.target.value })}
          />
        </label>
        <label>
          Frontmatter key for the modified date
          <input
            type="text"
            value={draft.modifiedDateKey}
            placeholder="updated, modified or last_modified"
            onChange={(event) => updateDraft({ modifiedDateKey: event.target.value })}
          />
        </label>

        <h3>Stopwords</h3>
        <p>Stopword language: English</p>
        <p className="hint">English is the only bundled list for now. More languages will appear here.</p>

        <h3>Cache</h3>
        <p className="hint">
          Summaries of parsed notes are kept in this browser so an unchanged folder reopens faster. They never include
          note text and never leave your device.
        </p>
        <p>
          <button type="button" onClick={() => void clearCacheAndReport()}>
            Clear cache
          </button>{' '}
          <span role="status">{cacheStatus}</span>
        </p>

      </form>
      {/* isAnalyticsBuild comes first so an offline build drops the section and its text. */}
      {isAnalyticsBuild && (
        <ConsentPanel
          key={closeCount}
          placement="settings"
          hasOpenFolder={holdsFolder}
          hasUnsavedSettings={hasUnsavedChanges}
        />
      )}
      {/* Outside the form so it can stick across the whole drawer, the theme choices above the form included. */}
      <div className="dialog-actions">
        <span role="status" className="hint">
          {hasUnsavedChanges ? 'Unsaved changes' : 'No scan changes'}
        </span>
        <div className="settings-action-buttons">
          <button type="button" onClick={() => setSettingsOpen(false)}>
            Cancel
          </button>
          <button type="submit" form="scan-settings-form" className="primary-button">
            Save and rescan
          </button>
        </div>
      </div>
    </dialog>
  );
}
