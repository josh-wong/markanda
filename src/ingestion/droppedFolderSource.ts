import { joinPath, toSourceFile, type FileSource, type ListOptions, type SourceFile } from './fileSource';

export function createDroppedFolderSource(rootEntry: FileSystemDirectoryEntry): FileSource {
  return {
    rootName: rootEntry.name,
    kind: 'dropped',
    list: (options) => walkDirectory(rootEntry, '', options),
    async probe() {
      const entries = await readAllEntries(rootEntry.createReader());
      return entries.map((entry) => entry.name);
    },
  };
}

/**
 * `readEntries()` returns a bounded batch per call (100 in Chromium), so a
 * single call silently drops the rest of a large folder. Calls until a batch
 * comes back empty. Returns `[]` for an empty folder; rejects if the reader errors.
 */
export async function readAllEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  const entries: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) {
      return entries;
    }
    entries.push(...batch);
  }
}

async function* walkDirectory(
  directory: FileSystemDirectoryEntry,
  directoryPath: string,
  options: ListOptions = {},
): AsyncGenerator<SourceFile> {
  for (const entry of await readAllEntries(directory.createReader())) {
    const path = joinPath(directoryPath, entry.name);
    if (entry.isDirectory) {
      if (!options.shouldSkipFolder?.(path)) {
        yield* walkDirectory(entry as FileSystemDirectoryEntry, path, options);
      }
      continue;
    }

    const file = await readFileOrSkip(entry as FileSystemFileEntry);
    if (file) {
      yield toSourceFile(path, file);
    }
  }
}

// A file deleted or locked mid-walk must not abort opening the whole folder.
function readFileOrSkip(entry: FileSystemFileEntry): Promise<File | null> {
  return new Promise((resolve) => {
    entry.file(resolve, () => resolve(null));
  });
}
