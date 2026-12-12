/**
 * Stops the browser from opening a file or folder that is dropped outside the
 * drop zone, which would navigate away and discard the app's state. Skips
 * drags the drop zone already handled. Returns a function that removes the listeners.
 */
export function preventBrowserFileDrop(): () => void {
  function cancelUnhandledFileDrag(event: DragEvent) {
    const isFileDrag = event.dataTransfer?.types.includes('Files');
    if (!isFileDrag || event.defaultPrevented) {
      return;
    }
    event.preventDefault();
    if (event.type === 'dragover' && event.dataTransfer) {
      // Shows the "not allowed" cursor instead of a copy cursor that promises a drop.
      event.dataTransfer.dropEffect = 'none';
    }
  }

  window.addEventListener('dragover', cancelUnhandledFileDrag);
  window.addEventListener('drop', cancelUnhandledFileDrag);
  return () => {
    window.removeEventListener('dragover', cancelUnhandledFileDrag);
    window.removeEventListener('drop', cancelUnhandledFileDrag);
  };
}
