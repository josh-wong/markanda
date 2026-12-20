import { useRef, useState, type FormEvent } from 'react';
import { track } from '../analytics';
import { useAppStore } from '../appStore';
import { isDefaultFilter } from '../filtering/filterChips';
import { backdropCloseProps, DialogHeader } from './DialogHeader';
import { buildViewLinkUrl } from '../urlHashSync';

/** The Saved views button and the modal dialog that saves, applies and deletes views and copies a link to the filter. */
export function ViewsDialog() {
  const filter = useAppStore((state) => state.filter);
  const folderName = useAppStore((state) => state.openedFolder?.source.rootName ?? '');
  const savedViews = useAppStore((state) => state.savedViews);
  const saveCurrentView = useAppStore((state) => state.saveCurrentView);
  const applySavedView = useAppStore((state) => state.applySavedView);
  const deleteView = useAppStore((state) => state.deleteView);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const [viewName, setViewName] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const trimmedName = viewName.trim();
  const hasNothingToSave = isDefaultFilter(filter);

  function openDialog() {
    setViewName('');
    setStatus(null);
    dialogRef.current?.showModal();
    // The Close button comes first in the dialog, so showModal() would focus it rather than the name field.
    nameInputRef.current?.focus();
  }

  function saveView(event: FormEvent) {
    event.preventDefault();
    const isReplacement = savedViews.some((view) => view.name === trimmedName);
    const isStored = saveCurrentView(trimmedName);
    const savedMessage = isReplacement ? `Replaced the view "${trimmedName}" with the filters on screen` : `Saved "${trimmedName}"`;
    setViewName('');
    setStatus(isStored ? `${savedMessage}.` : `${savedMessage} for this visit only: this browser would not store it.`);
  }

  function removeView(name: string) {
    setStatus(deleteView(name) ? `Deleted "${name}".` : `Deleted "${name}" for this visit only: this browser would not store the change.`);
  }

  async function copyViewLink() {
    let isTooLarge = false;
    // The write starts inside the click and takes the link as a promise: Safari rejects a write
    // that first waits for the link to compress, because the click's permission has run out by then.
    const linkBlob = buildViewLinkUrl(folderName, filter).then((url) => {
      if (url === null) {
        isTooLarge = true;
        throw new Error('The filter is too large for a link.');
      }
      return new Blob([url], { type: 'text/plain' });
    });
    // The clipboard call reports a failure of this promise itself. This keeps the failure from also
    // logging as unhandled when that call throws before it reads the promise.
    linkBlob.catch(() => undefined);
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': linkBlob })]);
      track({ name: 'feature_used', feature: 'copy_link' });
      setStatus('Link copied. Anyone who opens it and loads the same folder sees these filters.');
    } catch {
      setStatus(
        isTooLarge
          ? 'These filters are too many to fit in a link. Remove some, or save them as a view instead.'
          : 'The link could not be copied. This browser blocked the clipboard or lacks compression support.',
      );
    }
  }

  return (
    <>
      <button type="button" onClick={openDialog}>
        Saved views
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="views-title"
        closedby="any"
        {...backdropCloseProps}
      >
        <DialogHeader title="Saved views" titleId="views-title" dialogRef={dialogRef} />
        <p className="hint">
          A view is the set of filters on screen. Saved views stay in this browser, under the folder name. A link holds the
          filters and the folder name, which can include tags and other words from your notes, so share it with care.
        </p>

        <form onSubmit={saveView}>
          <label>
            Name for this view
            <input type="text" ref={nameInputRef} value={viewName} onChange={(event) => setViewName(event.target.value)} />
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
      </dialog>
    </>
  );
}
