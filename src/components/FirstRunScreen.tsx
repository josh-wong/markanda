import { useEffect, useRef, useState, type DragEvent } from 'react';
import { track } from '../analytics';
import { hasFolderToLose, useAppStore } from '../appStore';
import type { ReopenableFolder } from '../caching/noteCache';
import { isDirectoryPickerAvailable, reopenWithHandle, sourceFromDrop } from '../ingestion/openFolder';
import { SOURCE_URL } from '../siteLinks';
import { BraveHint } from './BraveHint';
import { useFolderChooser } from './useFolderChooser';

/** Text and link drags have nothing to open, so the zone ignores them. */
function isFileDrag(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes('Files');
}

export function FirstRunScreen() {
  const openSource = useAppStore((state) => state.openSource);
  const reportOpenFolderError = useAppStore((state) => state.reportOpenFolderError);
  const setChoosingFolder = useAppStore((state) => state.setChoosingFolder);
  const { chooseFolder, chooseWithFolderInput, folderInput, hasDirectoryPicker } = useFolderChooser();
  const isOpeningFolder = useAppStore((state) => state.isOpeningFolder);
  const holdsFolder = useAppStore(hasFolderToLose);
  const reopenableFolder = useAppStore((state) => state.reopenableFolder);
  const loadReopenableFolder = useAppStore((state) => state.loadReopenableFolder);
  const [isDragOver, setIsDragOver] = useState(false);
  // dragenter and dragleave also fire for every child the pointer crosses, so count them.
  const dragDepthRef = useRef(0);

  useEffect(() => {
    // A kept handle is useless where the picker, and with it the permission prompt, is missing.
    if (isDirectoryPickerAvailable()) {
      void loadReopenableFolder();
    }
  }, [loadReopenableFolder]);

  async function reopen({ rootName, directoryHandle }: ReopenableFolder) {
    setChoosingFolder(true);
    try {
      const source = await reopenWithHandle(directoryHandle).finally(() => setChoosingFolder(false));
      if (!source) {
        reportOpenFolderError(`Markanda needs permission to read ${rootName}. Allow it, or choose the folder again.`);
        return;
      }
      await openSource(source);
    } catch (error) {
      reportOpenFolderError(error instanceof Error ? error.message : `Could not reopen ${rootName}.`);
    }
  }

  function openFromDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    const source = sourceFromDrop(event.dataTransfer);
    if (!source) {
      track({ name: 'problem_seen', problem: 'unsupported_file' });
      reportOpenFolderError('Drop one folder, not files.');
      return;
    }
    void openSource(source);
  }

  return (
    <main className="first-run">
      <div>
        {/* Focusable from code only, for focus to land on when the consent banner closes. */}
        <h1 tabIndex={-1}>Open a folder of Markdown notes</h1>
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
        <button
          type="button"
          className="primary-button"
          aria-describedby="upload-hint"
          onClick={() => void chooseFolder()}
        >
          Choose folder
        </button>
        {reopenableFolder && (
          <button type="button" onClick={() => void reopen(reopenableFolder)}>
            Reopen {reopenableFolder.rootName}
          </button>
        )}
        {/* The browser's own folder input prompt says "Upload", and a page can't reword it. */}
        <p id="upload-hint" className="hint">
          Your browser may call this an &ldquo;upload&rdquo;. Your files are not sent anywhere: they&rsquo;re read on
          this device.
        </p>
        {hasDirectoryPicker && (
          <button type="button" className="link-button" onClick={chooseWithFolderInput}>
            Use the folder input instead
          </button>
        )}
        {isOpeningFolder && <p role="status">Reading the folder…</p>}
        <p className="hint">Works with Obsidian, VS Code, Logseq, Typora, Hugo and any folder of .md or .mdx files</p>
        {folderInput}
      </section>

      <BraveHint />

      <section className="panel" aria-labelledby="privacy-title">
        <h2 id="privacy-title">What stays on your device</h2>
        <ul>
          <li>Files are read in your browser and never leave it. Your notes are never changed.</li>
          <li>
            Summaries of parsed notes, never their text, are kept in this browser so folders reopen faster. Clear them
            in Settings.
          </li>
          <li>
            The source is public on GitHub, so you can check it or build your own copy to run offline.{' '}
            {/* A folder being chosen, read or waiting behind this screen would be lost by leaving the page. */}
            <a href={SOURCE_URL} target={holdsFolder ? '_blank' : undefined} rel={holdsFolder ? 'noopener noreferrer' : undefined}>
              {holdsFolder ? 'View source (opens in new tab)' : 'View source'}
            </a>
          </li>
        </ul>
      </section>
    </main>
  );
}
