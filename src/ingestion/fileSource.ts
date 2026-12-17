export interface SourceFile {
  /** Relative to the chosen root, with `/` separators. */
  path: string;
  size: number;
  /** Milliseconds since the epoch. */
  lastModified: number;
  /** Read lazily, one file at a time. */
  file(): Promise<File>;
}

export type FileSourceKind = 'picker' | 'input' | 'dropped';

export interface ListOptions {
  /**
   * Asked for each folder path before descending into it. Returning true skips the
   * folder and everything below it, so ignored folders such as `node_modules` are
   * never walked. The folder input path ignores it, because the browser has already
   * listed every file by the time the app sees them.
   */
  shouldSkipFolder?: (folderPath: string) => boolean;
}

/** One way of reading a folder. The parser never learns which one is in use. */
export interface FileSource {
  rootName: string;
  kind: FileSourceKind;
  /** Only the directory picker gives one. The cache uses it to recognise the folder and reopen it on a later visit. */
  directoryHandle?: FileSystemDirectoryHandle;
  /** Yields every file under the root, minus the folders `shouldSkipFolder` rejects. */
  list(options?: ListOptions): AsyncIterable<SourceFile>;
  /**
   * Names of the top-level entries, folders and config files included, before any
   * filtering, so dialect detection can see `.obsidian` and similar.
   */
  probe(): Promise<string[]>;
}

export function toSourceFile(path: string, file: File): SourceFile {
  return {
    path,
    size: file.size,
    lastModified: file.lastModified,
    file: () => Promise.resolve(file),
  };
}

export function joinPath(parentPath: string, name: string): string {
  return parentPath === '' ? name : `${parentPath}/${name}`;
}
