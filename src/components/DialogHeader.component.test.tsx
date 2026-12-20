import { afterEach, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { backdropCloseProps, DialogHeader } from './DialogHeader';

const nativeClosedBy = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'closedBy');

afterEach(() => {
  if (nativeClosedBy) {
    Object.defineProperty(HTMLDialogElement.prototype, 'closedBy', nativeClosedBy);
  }
});

function removeNativeBackdropClose() {
  // Safari lacks `closedBy`, so the fallback is the only thing that can close on a backdrop click.
  delete (HTMLDialogElement.prototype as { closedBy?: string }).closedBy;
}

async function renderOpenDialog() {
  const dialogRef = { current: null as HTMLDialogElement | null };
  await render(
    <dialog
      ref={(element) => {
        dialogRef.current = element;
      }}
      style={{ width: 200, height: 100, padding: 20 }}
      {...backdropCloseProps}
    >
      <DialogHeader title="Title" dialogRef={dialogRef} />
      <input aria-label="Name" />
    </dialog>,
  );
  dialogRef.current?.showModal();
  return dialogRef.current as HTMLDialogElement;
}

function pointer(
  type: string,
  target: Element,
  clientX: number,
  clientY: number,
) {
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, clientX, clientY }),
  );
}

function click(target: Element, clientX: number, clientY: number) {
  target.dispatchEvent(
    new MouseEvent('click', { bubbles: true, clientX, clientY }),
  );
}

test('a press and release on the backdrop closes the dialog when closedby is unsupported', async () => {
  removeNativeBackdropClose();
  const dialog = await renderOpenDialog();

  pointer('pointerdown', dialog, 0, 0);
  click(dialog, 0, 0);

  expect(dialog.open).toBe(false);
});

test('a click on the dialog padding keeps the dialog open', async () => {
  removeNativeBackdropClose();
  const dialog = await renderOpenDialog();
  const { left, top } = dialog.getBoundingClientRect();

  pointer('pointerdown', dialog, left + 2, top + 2);
  click(dialog, left + 2, top + 2);

  expect(dialog.open).toBe(true);
});

test('a drag that starts inside the dialog and ends on the backdrop keeps it open', async () => {
  removeNativeBackdropClose();
  const dialog = await renderOpenDialog();
  const input = dialog.querySelector('input') as HTMLInputElement;

  pointer('pointerdown', input, 50, 50);
  click(dialog, 0, 0);

  expect(dialog.open).toBe(true);
});
