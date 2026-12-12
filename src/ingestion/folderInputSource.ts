import { toSourceFile, type FileSource, type SourceFile } from './fileSource';

/**
 * Builds a source from the files of an `<input type=file webkitdirectory>`.
 * `webkitRelativePath` starts with the chosen folder's name, so the root name
 * comes from the first file and each path drops that first segment. Empty
 * folders never appear, because the browser only reports files.
 */
export function createFolderInputSource(files: readonly File[]): FileSource {
  const firstRelativePath = files[0]?.webkitRelativePath ?? '';
  const rootName = firstRelativePath.split('/')[0] ?? '';
  const sourceFiles = files.map((file) => toSourceFile(pathBelowRoot(file), file));

  return {
    rootName,
    kind: 'input',
    async *list(): AsyncGenerator<SourceFile> {
      yield* sourceFiles;
    },
    async probe() {
      const topLevelNames = sourceFiles.map((sourceFile) => sourceFile.path.split('/')[0] ?? '');
      return [...new Set(topLevelNames)];
    },
  };
}

function pathBelowRoot(file: File): string {
  const segments = file.webkitRelativePath.split('/');
  return segments.length > 1 ? segments.slice(1).join('/') : file.name;
}
