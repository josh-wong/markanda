import type { NoteRecord } from '../indexing/noteIndex';

/**
 * A note as the cache stores it: the indexed record without its id, which is valid for one
 * index generation only. Its links are as written, never resolved, and it holds no note text.
 */
export type CachedNote = Omit<NoteRecord, 'id'>;

/** One folder the cache has records for. */
export interface CachedFolder {
  /** Scopes every record and every prune, so one folder never reuses or deletes another's records. */
  identity: string;
  rootName: string;
  /** Kept from the directory picker, to recognise the folder and to reopen it on a later visit. */
  directoryHandle?: FileSystemDirectoryHandle;
  /** The parse settings the folder's records were parsed under. Records under another key are never reused. */
  parseSettingsKey: string;
  lastOpenedMs: number;
  /** When the folder's vocabulary last held only terms its notes used: when the folder was first stored, or its vocabulary last rebuilt. */
  vocabularyRebuiltMs: number;
}

/**
 * A folder's notes and vocabulary from a single read, so every term id in the notes names a term
 * in `terms`. Each folder has a vocabulary of its own, which holds only terms its notes used.
 */
export interface FolderSnapshot {
  notes: CachedNote[];
  /** The folder's terms in id order. */
  terms: string[];
  /** How many saves the folder has had. Zero for an unknown identity. */
  writeCount: number;
}

export interface FolderWrite {
  folder: CachedFolder;
  notesToPut: CachedNote[];
  pathsToDelete: string[];
  /** The folder's write count when its snapshot was read. Any save since then changes it. */
  expectedWriteCount: number;
  /** The number of terms the folder's stored vocabulary held when its snapshot was read, the id of the first of `newTerms`. */
  expectedVocabularySize: number;
  /** Terms with ids from `expectedVocabularySize` up, in id order. */
  newTerms: string[];
}

/** A folder's whole contents, to store in place of what it holds now. */
export interface FolderReplacement {
  folder: CachedFolder;
  /** Every note the folder keeps. Their term ids name `terms`. */
  notes: CachedNote[];
  /** The folder's whole vocabulary, in id order. */
  terms: string[];
  /** The folder's write count when its snapshot was read. Any save since then changes it. */
  expectedWriteCount: number;
}
export interface CacheBackend {
  listFolders(): Promise<CachedFolder[]>;
  /** The paths of every note stored for the folder. Empty for an unknown identity. */
  readPaths(identity: string): Promise<string[]>;
  /** Every note and term stored for the folder, read together. Both empty for an unknown identity. */
  readFolder(identity: string): Promise<FolderSnapshot>;
  /**
   * Applies the whole write at once and counts it. Returns false and writes nothing when the
   * folder's write count is no longer `expectedWriteCount`, because another tab saved or cleared
   * the folder. A vocabulary size would miss a save that adds no terms, such as one under other
   * date keys, and the folder entry would then name settings its notes were not parsed under.
   */
  writeFolder(write: FolderWrite): Promise<boolean>;
  /**
   * Deletes every note and term the folder holds and stores the replacement's, all at once, and
   * counts it as a write. Returns false and writes nothing when the folder's write count is no
   * longer `expectedWriteCount`.
   */
  replaceFolder(replacement: FolderReplacement): Promise<boolean>;
  /**
   * Deletes each folder's entry, notes, terms and counts, all at once. Keeps a folder whose stored
   * `lastOpenedMs` differs from the given one, because another tab saved it since it was listed.
   * Ignores an identity that is not stored.
   */
  deleteFolders(folders: readonly CachedFolder[]): Promise<void>;
  /** Deletes every folder entry, note and term. */
  clear(): Promise<void>;
}

/**
 * Keeps the stores in memory, for tests. Notes are structured-cloned on the way in and out, as
 * IndexedDB clones them, so what a test reads back is exactly what would have been stored.
 */
export function createMemoryCacheBackend(): CacheBackend & { storedValues(): unknown[] } {
  const folders = new Map<string, CachedFolder>();
  const notesByFolder = new Map<string, Map<string, CachedNote>>();
  const termsByFolder = new Map<string, string[]>();
  const writeCounts = new Map<string, number>();

  return {
    listFolders: async () => [...folders.values()].map((folder) => ({ ...folder })),
    readPaths: async (identity) => [...(notesByFolder.get(identity)?.keys() ?? [])],
    readFolder: async (identity) => ({
      notes: [...(notesByFolder.get(identity)?.values() ?? [])].map((note) => structuredClone(note)),
      terms: [...(termsByFolder.get(identity) ?? [])],
      writeCount: writeCounts.get(identity) ?? 0,
    }),
    async writeFolder({ folder, notesToPut, pathsToDelete, expectedWriteCount, newTerms }) {
      if ((writeCounts.get(folder.identity) ?? 0) !== expectedWriteCount) {
        return false;
      }
      writeCounts.set(folder.identity, expectedWriteCount + 1);
      termsByFolder.set(folder.identity, [...(termsByFolder.get(folder.identity) ?? []), ...newTerms]);
      folders.set(folder.identity, { ...folder });
      const notes = notesByFolder.get(folder.identity) ?? new Map<string, CachedNote>();
      notesByFolder.set(folder.identity, notes);
      pathsToDelete.forEach((path) => notes.delete(path));
      notesToPut.forEach((note) => notes.set(note.path, structuredClone(note)));
      return true;
    },
    async replaceFolder({ folder, notes, terms, expectedWriteCount }) {
      if ((writeCounts.get(folder.identity) ?? 0) !== expectedWriteCount) {
        return false;
      }
      writeCounts.set(folder.identity, expectedWriteCount + 1);
      termsByFolder.set(folder.identity, [...terms]);
      folders.set(folder.identity, { ...folder });
      notesByFolder.set(folder.identity, new Map(notes.map((note) => [note.path, structuredClone(note)])));
      return true;
    },
    async deleteFolders(foldersToDelete) {
      const unopened = foldersToDelete.filter(({ identity, lastOpenedMs }) => folders.get(identity)?.lastOpenedMs === lastOpenedMs);
      for (const { identity } of unopened) {
        folders.delete(identity);
        notesByFolder.delete(identity);
        termsByFolder.delete(identity);
        writeCounts.delete(identity);
      }
    },
    async clear() {
      folders.clear();
      notesByFolder.clear();
      termsByFolder.clear();
      writeCounts.clear();
    },
    /** Everything stored, handles left out because they are not clonable outside a browser. */
    storedValues: () => [
      ...[...folders.values()].map((folder) => ({ ...folder, directoryHandle: undefined })),
      ...[...notesByFolder.values()].flatMap((notes) => [...notes.values()]),
      ...termsByFolder.values(),
    ],
  };
}
