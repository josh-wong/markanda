import { useRef, type ReactElement } from 'react';
import { track } from '../analytics';
import { useAppStore } from '../appStore';
import { isDirectoryPickerAvailable, pickFolderWithPicker, sourceFromFolderInput } from '../ingestion/openFolder';

interface FolderChooser {
  /** Opens the directory picker, or the folder input where the browser has no picker. */
  chooseFolder: () => Promise<void>;
  chooseWithFolderInput: () => void;
  /** The hidden folder input. Render it once wherever the chooser is used. */
  folderInput: ReactElement;
  hasDirectoryPicker: boolean;
}

/** The two ways of choosing a folder that need a click, shared by the first-run screen and the top bar. */
export function useFolderChooser(): FolderChooser {
  const openSource = useAppStore((state) => state.openSource);
  const reportOpenFolderError = useAppStore((state) => state.reportOpenFolderError);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const hasDirectoryPicker = isDirectoryPickerAvailable();

  function chooseWithFolderInput() {
    folderInputRef.current?.click();
  }

  async function chooseFolder() {
    if (!hasDirectoryPicker) {
      track({ name: 'problem_seen', problem: 'picker_unavailable' });
      chooseWithFolderInput();
      return;
    }
    try {
      const source = await pickFolderWithPicker();
      if (source) {
        await openSource(source);
      }
    } catch (error) {
      track({ name: 'problem_seen', problem: 'picker_unavailable' });
      reportOpenFolderError(error instanceof Error ? error.message : 'The folder picker failed.');
    }
  }

  async function openFromFolderInput(inputElement: HTMLInputElement) {
    const source = inputElement.files ? sourceFromFolderInput(inputElement.files) : null;
    // Reset so choosing the same folder again still fires a change event.
    inputElement.value = '';
    if (!source) {
      reportOpenFolderError('That folder has no files in it.');
      return;
    }
    await openSource(source);
  }

  const folderInput = (
    <input
      ref={folderInputRef}
      type="file"
      hidden
      aria-label="Folder input"
      // React has no typed prop for the non-standard attribute.
      {...{ webkitdirectory: '' }}
      onChange={(event) => void openFromFolderInput(event.currentTarget)}
    />
  );

  return { chooseFolder, chooseWithFolderInput, folderInput, hasDirectoryPicker };
}
