import type { MouseEvent, PointerEvent, RefObject } from 'react';

interface DialogHeaderProps {
  /** The visible title, or none for a dialog that is named with `aria-label`. */
  title?: string;
  titleId?: string;
  dialogRef: RefObject<HTMLDialogElement | null>;
}

/** A title and a close button that stay at the top of a dialog while its content scrolls. */
export function DialogHeader({ title, titleId, dialogRef }: DialogHeaderProps) {
  return (
    <header className="dialog-header">
      {title !== undefined && <h2 id={titleId}>{title}</h2>}
      <button type="button" className="dialog-close" aria-label="Close" onClick={() => dialogRef.current?.close()}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
          <path d="M3 3l10 10M13 3L3 13" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      </button>
    </header>
  );
}

let pressStartedOnBackdrop = false;

function isOnBackdrop(event: MouseEvent<HTMLDialogElement> | PointerEvent<HTMLDialogElement>): boolean {
  const dialog = event.currentTarget;
  if (event.target !== dialog) {
    return false;
  }
  const { top, left, width, height } = dialog.getBoundingClientRect();
  const isInsideDialog =
    event.clientY >= top && event.clientY <= top + height && event.clientX >= left && event.clientX <= left + width;
  return !isInsideDialog;
}

/**
 * Event props that close a modal dialog on a backdrop click, for browsers without `closedby="any"` (Safari).
 * A click on the dialog's own padding also targets the dialog, so the pointer position decides. A drag that
 * starts inside the dialog and ends on the backdrop also targets the dialog, so the press must start there too.
 */
export const backdropCloseProps = {
  onPointerDown(event: PointerEvent<HTMLDialogElement>) {
    pressStartedOnBackdrop = isOnBackdrop(event);
  },
  onClick(event: MouseEvent<HTMLDialogElement>) {
    const shouldClose = !('closedBy' in HTMLDialogElement.prototype) && pressStartedOnBackdrop && isOnBackdrop(event);
    pressStartedOnBackdrop = false;
    if (shouldClose) {
      event.currentTarget.close();
    }
  },
};
