import type { FileSource, SourceFile } from './fileSource';
import type { ScanSettings } from './scanSettings';

type IgnoreSettings = Pick<ScanSettings, 'ignoredFolders' | 'ignoreDotFolders'>;

/**
 * True when any folder on the path is ignored. Only folders count, never the
 * file name: `.gitignore.md` is a note, `.git/config` is not.
 */
export function isIgnoredPath(path: string, settings: IgnoreSettings): boolean {
  return hasIgnoredFolder(path.split('/').slice(0, -1), settings);
}

/** True when the folder, or any folder above it, is ignored. */
export function isIgnoredFolder(folderPath: string, settings: IgnoreSettings): boolean {
  return hasIgnoredFolder(folderPath.split('/'), settings);
}

function hasIgnoredFolder(folderNames: string[], settings: IgnoreSettings): boolean {
  if (settings.ignoreDotFolders && folderNames.some((name) => name.startsWith('.'))) {
    return true;
  }
  return settings.ignoredFolders.some((ignoredFolder) => containsSequence(folderNames, toSegments(ignoredFolder)));
}

/**
 * Lists the source without descending into ignored folders, and drops any ignored
 * file the source still reported (the folder input lists everything), all before
 * anything reads file content.
 */
export async function listUnignoredFiles(source: FileSource, settings: IgnoreSettings): Promise<SourceFile[]> {
  const files: SourceFile[] = [];
  const shouldSkipFolder = (folderPath: string) => isIgnoredFolder(folderPath, settings);
  for await (const file of source.list({ shouldSkipFolder })) {
    if (!isIgnoredPath(file.path, settings)) {
      files.push(file);
    }
  }
  return files;
}

function toSegments(ignoredFolder: string): string[] {
  return ignoredFolder.split('/').filter((segment) => segment !== '');
}

/** Compares names ignoring case, because macOS and Windows file systems do. */
function containsSequence(folderNames: string[], sequence: string[]): boolean {
  if (sequence.length === 0) {
    return false;
  }
  const lowerFolderNames = folderNames.map((name) => name.toLowerCase());
  const lowerSequence = sequence.map((name) => name.toLowerCase());
  for (let start = 0; start + lowerSequence.length <= lowerFolderNames.length; start++) {
    if (lowerSequence.every((segment, offset) => lowerFolderNames[start + offset] === segment)) {
      return true;
    }
  }
  return false;
}
