import type { FileSource, SourceFile } from './fileSource';
import type { ScanSettings } from './scanSettings';

type IgnoreSettings = Pick<ScanSettings, 'ignoredFolders' | 'ignoreDotFolders'>;

type FolderMatcher = (folderNames: string[]) => boolean;

/**
 * True when any folder on the path is ignored. Only folders count, never the
 * file name: `.gitignore.md` is a note, `.git/config` is not.
 */
export function isIgnoredPath(path: string, settings: IgnoreSettings): boolean {
  return createFolderMatcher(settings)(path.split('/').slice(0, -1));
}

/** True when the folder, or any folder above it, is ignored. */
export function isIgnoredFolder(folderPath: string, settings: IgnoreSettings): boolean {
  return createFolderMatcher(settings)(folderPath.split('/'));
}

/** Prepares the ignore entries once, so a listing of thousands of files does not redo it per file. */
function createFolderMatcher(settings: IgnoreSettings): FolderMatcher {
  const ignoredSequences = settings.ignoredFolders.map((ignoredFolder) =>
    toSegments(ignoredFolder).map((name) => name.toLowerCase()),
  );
  return (folderNames) => {
    if (settings.ignoreDotFolders && folderNames.some((name) => name.startsWith('.'))) {
      return true;
    }
    const lowerFolderNames = folderNames.map((name) => name.toLowerCase());
    return ignoredSequences.some((sequence) => containsSequence(lowerFolderNames, sequence));
  };
}

/**
 * Lists the source without descending into ignored folders, and drops any ignored
 * file the source still reported (the folder input lists everything), all before
 * anything reads file content.
 */
export async function listUnignoredFiles(source: FileSource, settings: IgnoreSettings): Promise<SourceFile[]> {
  const files: SourceFile[] = [];
  const matchesIgnoredFolder = createFolderMatcher(settings);
  const shouldSkipFolder = (folderPath: string) => matchesIgnoredFolder(folderPath.split('/'));
  for await (const file of source.list({ shouldSkipFolder })) {
    if (!matchesIgnoredFolder(file.path.split('/').slice(0, -1))) {
      files.push(file);
    }
  }
  return files;
}

/** Accepts `/` and `\` as separators and drops `.` segments, so `./drafts` means `drafts`. */
function toSegments(ignoredFolder: string): string[] {
  return ignoredFolder.split(/[\\/]/).filter((segment) => segment !== '' && segment !== '.');
}

/** Expects both arguments already lowercased, because macOS and Windows file systems ignore case. */
function containsSequence(lowerFolderNames: string[], lowerSequence: string[]): boolean {
  if (lowerSequence.length === 0) {
    return false;
  }
  for (let start = 0; start + lowerSequence.length <= lowerFolderNames.length; start++) {
    if (lowerSequence.every((segment, offset) => lowerFolderNames[start + offset] === segment)) {
      return true;
    }
  }
  return false;
}
