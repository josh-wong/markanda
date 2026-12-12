// Test doubles that present one folder tree through each browser API, so a
// test can check that every FileSource path reports the same files.

export type FolderTree = Record<string, string>;

interface FolderNode {
  files: Map<string, File>;
  folders: Map<string, FolderNode>;
}

export const SAMPLE_TREE: FolderTree = {
  'Welcome.md': '# Welcome',
  'Daily/2026-01-05.md': 'Today',
  'Daily/Archive/2025-12-31.md': 'Last year',
  '.obsidian/app.json': '{}',
};

export function buildFile(name: string, content: string): File {
  return new File([content], name, { lastModified: 1_700_000_000_000 });
}

function buildNode(tree: FolderTree): FolderNode {
  const root: FolderNode = { files: new Map(), folders: new Map() };
  for (const [path, content] of Object.entries(tree)) {
    const segments = path.split('/');
    const fileName = segments.pop() as string;
    let node = root;
    for (const folderName of segments) {
      const child = node.folders.get(folderName) ?? { files: new Map(), folders: new Map() };
      node.folders.set(folderName, child);
      node = child;
    }
    node.files.set(fileName, buildFile(fileName, content));
  }
  return root;
}

export function asFolderInputFiles(rootName: string, tree: FolderTree): File[] {
  return Object.entries(tree).map(([path, content]) => {
    const file = buildFile(path.split('/').pop() as string, content);
    Object.defineProperty(file, 'webkitRelativePath', { value: `${rootName}/${path}` });
    return file;
  });
}

export function asPickerHandle(rootName: string, tree: FolderTree): FileSystemDirectoryHandle {
  return toDirectoryHandle(rootName, buildNode(tree));
}

function toDirectoryHandle(name: string, node: FolderNode): FileSystemDirectoryHandle {
  const fileHandles = [...node.files].map(([fileName, file]) => [
    fileName,
    { kind: 'file', name: fileName, getFile: () => Promise.resolve(file) },
  ]);
  const folderHandles = [...node.folders].map(([folderName, child]) => [
    folderName,
    toDirectoryHandle(folderName, child),
  ]);
  return {
    kind: 'directory',
    name,
    async *entries() {
      yield* [...fileHandles, ...folderHandles];
    },
  } as unknown as FileSystemDirectoryHandle;
}

/** `batchSize` mimics `readEntries()` returning a few entries per call, then an empty batch. */
export function asDroppedEntry(rootName: string, tree: FolderTree, batchSize = 2): FileSystemDirectoryEntry {
  return toDirectoryEntry(rootName, buildNode(tree), batchSize);
}

function toDirectoryEntry(name: string, node: FolderNode, batchSize: number): FileSystemDirectoryEntry {
  const fileEntries = [...node.files].map(([fileName, file]) => ({
    isFile: true,
    isDirectory: false,
    name: fileName,
    file: (onFile: (file: File) => void) => onFile(file),
  }));
  const folderEntries = [...node.folders].map(([folderName, child]) =>
    toDirectoryEntry(folderName, child, batchSize),
  );
  const children = [...fileEntries, ...folderEntries];

  return {
    isFile: false,
    isDirectory: true,
    name,
    createReader() {
      let nextIndex = 0;
      return {
        readEntries(onBatch: (batch: unknown[]) => void) {
          onBatch(children.slice(nextIndex, nextIndex + batchSize));
          nextIndex += batchSize;
        },
      };
    },
  } as unknown as FileSystemDirectoryEntry;
}
