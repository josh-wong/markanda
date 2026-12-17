import { createDroppedFolderSource } from './droppedFolderSource';
import type { FileSource } from './fileSource';
import { createFolderInputSource } from './folderInputSource';
import { createPickerSource } from './pickerSource';

export function isDirectoryPickerAvailable(): boolean {
  return typeof window.showDirectoryPicker === 'function';
}

/** Returns null when the user closes the picker without choosing. */
export async function pickFolderWithPicker(): Promise<FileSource | null> {
  if (!window.showDirectoryPicker) {
    throw new Error('The directory picker is not available in this browser.');
  }
  try {
    // Read-only: no code path may write to the user's notes.
    const handle = await window.showDirectoryPicker({ mode: 'read' });
    return createPickerSource(handle);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return null;
    }
    throw error;
  }
}

/**
 * Reopens a folder from a handle kept since an earlier visit. The browser forgets the read
 * permission between visits, so this asks again, which needs a click. Returns null when the
 * user refuses, and when the browser cannot ask.
 */
export async function reopenWithHandle(handle: FileSystemDirectoryHandle): Promise<FileSource | null> {
  let permission = await handle.queryPermission?.({ mode: 'read' });
  if (permission !== 'granted') {
    permission = await handle.requestPermission?.({ mode: 'read' });
  }
  return permission === 'granted' ? createPickerSource(handle) : null;
}

/** Returns null when the folder holds no files, which includes cancelling the dialog. */
export function sourceFromFolderInput(files: FileList): FileSource | null {
  return files.length === 0 ? null : createFolderInputSource([...files]);
}

/**
 * Must run synchronously inside the drop event: the browser invalidates
 * `dataTransfer.items` once the handler yields. Returns null unless exactly one
 * folder was dropped.
 */
export function sourceFromDrop(dataTransfer: DataTransfer): FileSource | null {
  const droppedEntries = [...dataTransfer.items].map((item) => item.webkitGetAsEntry());
  const [onlyEntry] = droppedEntries;
  if (droppedEntries.length !== 1 || !onlyEntry?.isDirectory) {
    return null;
  }
  return createDroppedFolderSource(onlyEntry as FileSystemDirectoryEntry);
}
