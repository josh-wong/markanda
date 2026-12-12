import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useAppStore } from '../appStore';
import {
  isDirectoryPickerAvailable,
  pickFolderWithPicker,
  sourceFromDrop,
  sourceFromFolderInput,
} from '../ingestion/openFolder';
import { BraveHint } from './BraveHint';

const SOURCE_URL = 'https://github.com/josh-wong/markanda';

/** Text and link drags have nothing to open, so the zone ignores them. */
function isFileDrag(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes('Files');
}

interface FirstRunScreenProps {
  /** The analytics consent panel arrives with its own issue and renders here. */
  consentPanel?: ReactNode;
}

export function FirstRunScreen({ consentPanel }: FirstRunScreenProps) {
  const openSource = useAppStore((state) => state.openSource);
  const reportOpenFolderError = useAppStore((state) => state.reportOpenFolderError);
  const isOpeningFolder = useAppStore((state) => state.isOpeningFolder);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  // dragenter and dragleave also fire for every child the pointer crosses, so count them.
  const dragDepthRef = useRef(0);
  const hasDirectoryPicker = isDirectoryPickerAvailable();

  async function chooseFolder() {
    if (!hasDirectoryPicker) {
      folderInputRef.current?.click();
      return;
    }
    try {
      const source = await pickFolderWithPicker();
      if (source) {
        await openSource(source);
      }
    } catch (error) {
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

  function openFromDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    const source = sourceFromDrop(event.dataTransfer);
    if (!source) {
      reportOpenFolderError('Drop one folder, not files.');
      return;
    }
    void openSource(source);
  }

  return (
    <main className="first-run">
      <div>
        <h1>Open a folder of Markdown notes</h1>
        <p>
          See counts, frontmatter, tags and common words for any folder of Markdown files. Nothing is uploaded, and
          your notes are never changed.
        </p>
      </div>

      <section
        className={isDragOver ? 'drop-zone drop-zone-active' : 'drop-zone'}
        aria-label="Open a folder"
        onDragEnter={(event) => {
          if (!isFileDrag(event)) {
            return;
          }
          dragDepthRef.current += 1;
          setIsDragOver(true);
        }}
        onDragOver={(event) => {
          if (isFileDrag(event)) {
            event.preventDefault();
          }
        }}
        onDragLeave={(event) => {
          if (!isFileDrag(event)) {
            return;
          }
          dragDepthRef.current -= 1;
          setIsDragOver(dragDepthRef.current > 0);
        }}
        onDrop={openFromDrop}
      >
        <p className="drop-zone-title">Drop a folder here</p>
        <p>or</p>
        <button type="button" className="primary-button" onClick={() => void chooseFolder()}>
          Choose folder
        </button>
        {hasDirectoryPicker && (
          <button type="button" className="link-button" onClick={() => folderInputRef.current?.click()}>
            Use the folder input instead
          </button>
        )}
        {isOpeningFolder && <p role="status">Reading the folder…</p>}
        <p className="hint">Works with Obsidian, VS Code, Logseq, Typora, Hugo and any folder of .md files</p>
        <input
          ref={folderInputRef}
          type="file"
          hidden
          aria-label="Folder input"
          // React has no typed prop for the non-standard attribute.
          {...{ webkitdirectory: '' }}
          onChange={(event) => void openFromFolderInput(event.currentTarget)}
        />
      </section>

      <BraveHint />

      <section className="panel" aria-labelledby="privacy-title">
        <h2 id="privacy-title">What stays on your device</h2>
        <ul>
          <li>Files are read in your browser and never leave it. Your notes are never changed.</li>
          <li>
            The source is public on GitHub, and every release is also available as a zip that runs offline.{' '}
            <a href={SOURCE_URL}>View source</a>
          </li>
        </ul>
      </section>

      {consentPanel}
    </main>
  );
}
