import { useEffect, useRef } from 'react';
import { useAppStore } from '../appStore';
import type { NoteRecord } from '../indexing/noteIndex';
import type { CreatedSource } from '../parsing/parsedNote';
import { formatBytes, formatCount, formatDate } from '../formatting/formatNumbers';

const CREATED_SOURCE_LABELS: Record<CreatedSource, string> = {
  frontmatter: 'from frontmatter',
  filename: 'from the file name',
  mtime: 'file date, not reliable',
};

/** Frontmatter values are untrusted text, so they are stringified and rendered as text, never as markup. */
function describeFrontmatterValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    // A cyclic YAML alias or a BigInt cannot be stringified, and one odd value must not blank the app.
    return String(value);
  }
}

function NoteDetails({ note }: { note: NoteRecord }) {
  const frontmatterEntries = Object.entries(note.fm ?? {});
  const headingTotal = note.headings.reduce((sum, count) => sum + count, 0);
  return (
    <dl className="note-details">
      <dt>Path</dt>
      <dd>{note.path}</dd>
      <dt>Created</dt>
      <dd>
        {formatDate(note.created)} ({CREATED_SOURCE_LABELS[note.createdSource]})
      </dd>
      <dt>Modified</dt>
      <dd>{formatDate(note.modified)}</dd>
      <dt>Tags</dt>
      <dd>{note.tags.length === 0 ? 'None' : note.tags.join(', ')}</dd>
      <dt>Counts</dt>
      <dd>
        {formatCount(note.words)} words, {formatCount(note.chars)} characters, {formatBytes(note.size)}, {formatCount(headingTotal)}{' '}
        {headingTotal === 1 ? 'heading' : 'headings'}, {formatCount(note.tasksDone)} of {formatCount(note.tasksOpen + note.tasksDone)} tasks done,{' '}
        {formatCount(note.images)} {note.images === 1 ? 'image' : 'images'}, {formatCount(note.tables)} {note.tables === 1 ? 'table' : 'tables'}
      </dd>
      <dt>Frontmatter</dt>
      <dd>
        {note.fmError && <p role="note">The frontmatter could not be read: {note.fmError}</p>}
        {note.fmUnsupported && <p role="note">The frontmatter is {note.fmUnsupported.toUpperCase()}, which is not read yet.</p>}
        {frontmatterEntries.length === 0 && !note.fmError && !note.fmUnsupported ? (
          'None'
        ) : (
          <dl className="frontmatter-pairs">
            {frontmatterEntries.map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{describeFrontmatterValue(value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </dd>
    </dl>
  );
}

/** A modal side panel for the note named by `openNotePath`. It shows nothing when no note has that path. */
export function NoteDrawer() {
  const openNotePath = useAppStore((state) => state.openNotePath);
  const setOpenNotePath = useAppStore((state) => state.setOpenNotePath);
  const noteIndex = useAppStore((state) => state.scan.noteIndex);
  // The index changes in place, so the generation is what re-renders the drawer after a batch or a rescan.
  useAppStore((state) => state.scan.indexGeneration);
  const note = openNotePath === null ? undefined : noteIndex.noteAtPath(openNotePath);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const isClosingForMissingNoteRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (note && !dialog.open) {
      dialog.showModal();
    } else if (!note && dialog.open) {
      isClosingForMissingNoteRef.current = true;
      dialog.close();
    }
  }, [note]);

  function handleClose() {
    // A rescan empties the index for a moment, which closes the drawer. Keep the path then,
    // so the note reopens when it is back; any other close is the user's.
    if (isClosingForMissingNoteRef.current) {
      isClosingForMissingNoteRef.current = false;
      return;
    }
    setOpenNotePath(null);
  }

  return (
    <dialog ref={dialogRef} className="note-drawer" aria-labelledby="note-drawer-title" onClose={handleClose}>
      {note && (
        <>
          <h2 id="note-drawer-title">{note.title}</h2>
          <NoteDetails note={note} />
          <div className="dialog-actions">
            <button type="button" onClick={() => dialogRef.current?.close()}>
              Close
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
