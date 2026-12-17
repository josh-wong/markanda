import { joinPath, toSourceFile, type FileSource, type ListOptions, type SourceFile } from './fileSource';

export function createPickerSource(rootHandle: FileSystemDirectoryHandle): FileSource {
  return {
    rootName: rootHandle.name,
    kind: 'picker',
    directoryHandle: rootHandle,
    list: (options) => walkDirectory(rootHandle, '', options),
    async probe() {
      const names: string[] = [];
      for await (const [name] of rootHandle.entries()) {
        names.push(name);
      }
      return names;
    },
  };
}

async function* walkDirectory(
  directory: FileSystemDirectoryHandle,
  directoryPath: string,
  options: ListOptions = {},
): AsyncGenerator<SourceFile> {
  for await (const [name, handle] of directory.entries()) {
    const path = joinPath(directoryPath, name);
    if (handle.kind === 'directory') {
      if (!options.shouldSkipFolder?.(path)) {
        yield* walkDirectory(handle as FileSystemDirectoryHandle, path, options);
      }
      continue;
    }

    const file = await readFileOrSkip(handle as FileSystemFileHandle);
    if (file) {
      yield toSourceFile(path, file);
    }
  }
}

// A file deleted or locked mid-walk must not abort opening the whole folder.
async function readFileOrSkip(handle: FileSystemFileHandle): Promise<File | null> {
  try {
    return await handle.getFile();
  } catch {
    return null;
  }
}
