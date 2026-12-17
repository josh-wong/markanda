import { useRef, useState, type FormEvent } from 'react';
import { useAppStore } from '../appStore';
import type { ScanSettings } from '../ingestion/scanSettings';

/** The Settings button and the modal dialog it opens. */
export function ScanSettingsDialog() {
  const scanSettings = useAppStore((state) => state.scanSettings);
  const updateScanSettings = useAppStore((state) => state.updateScanSettings);
  const clearCache = useAppStore((state) => state.clearCache);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(scanSettings);
  const [cacheStatus, setCacheStatus] = useState<string | null>(null);

  function openDialog() {
    setDraft(scanSettings);
    setCacheStatus(null);
    dialogRef.current?.showModal();
  }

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
    dialogRef.current?.close();
  }

  function updateDraft(changes: Partial<ScanSettings>) {
    setDraft((current) => ({ ...current, ...changes }));
  }

  return (
    <>
      <button type="button" onClick={openDialog}>
        Settings
      </button>
      <dialog ref={dialogRef} aria-labelledby="scan-settings-title">
        <form onSubmit={saveAndClose}>
          <h2 id="scan-settings-title">Scan settings</h2>

          <label>
            Folders to ignore, one per line
            <textarea
              rows={6}
              autoFocus
              value={draft.ignoredFolders.join('\n')}
              onChange={(event) => updateDraft({ ignoredFolders: event.target.value.split('\n') })}
            />
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={draft.ignoreDotFolders}
              onChange={(event) => updateDraft({ ignoreDotFolders: event.target.checked })}
            />
            Ignore every folder whose name starts with a dot
          </label>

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

          <div className="dialog-actions">
            <button type="button" onClick={() => dialogRef.current?.close()}>
              Cancel
            </button>
            <button type="submit" className="primary-button">
              Save
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
