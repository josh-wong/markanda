import { useRef, useState, type FormEvent } from 'react';
import { track } from '../analytics';
import { useAppStore } from '../appStore';
import { buildViewLinkUrl, isDefaultFilter } from '../urlHashSync';

/** The Views button and the modal dialog that saves, applies and deletes views and copies a link to the filter. */
export function ViewsDialog() {
  const filter = useAppStore((state) => state.filter);
  const folderName = useAppStore((state) => state.openedFolder?.source.rootName ?? '');
  const savedViews = useAppStore((state) => state.savedViews);
  const saveCurrentView = useAppStore((state) => state.saveCurrentView);
  const applySavedView = useAppStore((state) => state.applySavedView);
  const deleteView = useAppStore((state) => state.deleteView);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [viewName, setViewName] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const trimmedName = viewName.trim();
  const hasNothingToSave = isDefaultFilter(filter);

  function openDialog() {
    setViewName('');
    setStatus(null);
    dialogRef.current?.showModal();
  }

  function saveView(event: FormEvent) {
    event.preventDefault();
    const isStored = saveCurrentView(trimmedName);
    setViewName('');
    setStatus(
      isStored
        ? `Saved "${trimmedName}".`
        : `Saved "${trimmedName}" for this visit only: this browser would not store it.`,
    );
  }

  function removeView(name: string) {
    setStatus(deleteView(name) ? `Deleted "${name}".` : `Deleted "${name}" for this visit only: this browser would not store the change.`);
  }

  async function copyViewLink() {
    try {
      await navigator.clipboard.writeText(await buildViewLinkUrl(folderName, filter));
      track({ name: 'feature_used', feature: 'copy_link' });
      setStatus('Link copied. Anyone who opens it and loads the same folder sees these filters.');
    } catch {
      setStatus('The link could not be copied. This browser blocked the clipboard or lacks compression support.');
    }
  }

  return (
    <>
      <button type="button" onClick={openDialog}>
        Views
      </button>
      <dialog ref={dialogRef} aria-labelledby="views-title">
        <h2 id="views-title">Views</h2>
        <p className="hint">
          A view is the set of filters on screen. Saved views stay in this browser, under the folder name. A link holds the
          filter and the folder name only, never note text.
        </p>

        <form onSubmit={saveView}>
          <label>
            Name for this view
            <input type="text" value={viewName} onChange={(event) => setViewName(event.target.value)} />
          </label>
          <div className="dialog-actions">
            <button type="submit" className="primary-button" disabled={trimmedName === '' || hasNothingToSave}>
              Save view
            </button>
            <button type="button" disabled={hasNothingToSave} onClick={() => void copyViewLink()}>
              Copy view link
            </button>
          </div>
        </form>

        <h3>Saved views</h3>
        {savedViews.length === 0 ? (
          <p className="hint">No saved views for this folder yet.</p>
        ) : (
          <ul className="saved-views">
            {savedViews.map((view) => (
              <li key={view.name}>
                <span>{view.name}</span>
                <button
                  type="button"
                  aria-label={`Apply view: ${view.name}`}
                  onClick={() => {
                    applySavedView(view);
                    dialogRef.current?.close();
                  }}
                >
                  Apply
                </button>
                <button type="button" aria-label={`Delete view: ${view.name}`} onClick={() => removeView(view.name)}>
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}

        <p role="status">{status}</p>
        <div className="dialog-actions">
          <button type="button" onClick={() => dialogRef.current?.close()}>
            Close
          </button>
        </div>
      </dialog>
    </>
  );
}
