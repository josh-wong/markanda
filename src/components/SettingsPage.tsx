import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAppStore } from '../appStore';
import type { ScanSettings } from '../ingestion/scanSettings';
import type { ThemePreference } from '../theme';

const THEME_CHOICES: { preference: ThemePreference; label: string }[] = [
  { preference: 'system', label: 'System' },
  { preference: 'light', label: 'Light' },
  { preference: 'dark', label: 'Dark' },
];

/** The page that replaces the views while open. Saving rescans the open folder under the new rules. */
export function SettingsPage() {
  const scanSettings = useAppStore((state) => state.scanSettings);
  const updateScanSettings = useAppStore((state) => state.updateScanSettings);
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const clearCache = useAppStore((state) => state.clearCache);
  const themePreference = useAppStore((state) => state.themePreference);
  const setThemePreference = useAppStore((state) => state.setThemePreference);
  const [draft, setDraft] = useState(scanSettings);
  const [cacheStatus, setCacheStatus] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // The page replaces the views without a navigation, so focus moves in and returns to the Settings button on close.
    const buttonThatOpenedPage = document.activeElement;
    headingRef.current?.focus();
    return () => {
      if (buttonThatOpenedPage instanceof HTMLElement && buttonThatOpenedPage.isConnected) {
        buttonThatOpenedPage.focus();
      }
    };
  }, []);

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
    void updateScanSettings({
      ...draft,
      ignoredFolders: draft.ignoredFolders.map((line) => line.trim()).filter((line) => line !== ''),
      createdDateKey: draft.createdDateKey.trim(),
      modifiedDateKey: draft.modifiedDateKey.trim(),
    });
    setSettingsOpen(false);
  }

  function updateDraft(changes: Partial<ScanSettings>) {
    setDraft((current) => ({ ...current, ...changes }));
  }

  return (
    <main
      className="settings-page"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          setSettingsOpen(false);
        }
      }}
    >
      <div className="settings-heading-row">
        <h1 ref={headingRef} tabIndex={-1}>
          Settings
        </h1>
        <button type="button" onClick={() => setSettingsOpen(false)}>
          Close
        </button>
      </div>
      {/* Outside the form because the theme applies at once, while the form's fields wait for Save and rescan. */}
      <fieldset>
        <legend>Appearance</legend>
        {THEME_CHOICES.map(({ preference, label }) => (
          <label key={preference} className="checkbox-label">
            <input
              type="radio"
              name="theme"
              checked={themePreference === preference}
              onChange={() => setThemePreference(preference)}
            />
            {label}
          </label>
        ))}
        <p className="hint">System follows your device. The header button pins light or dark; choose System here to follow your device again.</p>
      </fieldset>

      <form onSubmit={saveAndClose}>
        <h2>Ignore list</h2>
        <label>
          Folders to ignore, one per line
          <textarea
            rows={6}
            value={draft.ignoredFolders.join('\n')}
            onChange={(event) => updateDraft({ ignoredFolders: event.target.value.split('\n') })}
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

        <h2>Date keys</h2>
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

        <h2>Stopwords</h2>
        <label>
          Stopword language
          <select value="en" onChange={() => undefined}>
            <option value="en">English</option>
          </select>
        </label>
        <p className="hint">English is the only bundled list for now. More languages will appear here.</p>

        <h2>Cache</h2>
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

        <div className="dialog-actions">
          <button type="button" onClick={() => setSettingsOpen(false)}>
            Cancel
          </button>
          <button type="submit" className="primary-button">
            Save and rescan
          </button>
        </div>
      </form>
    </main>
  );
}
