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
}

/**
 * A folder's notes and vocabulary from a single read, so every term id in the notes names a term
 * in `terms`. Each folder has a vocabulary of its own, which holds only terms its notes used.
 */
export interface FolderSnapshot {
  notes: CachedNote[];
  /** The folder's terms in id order. */
  terms: string[];
}

export interface FolderWrite {
  folder: CachedFolder;
  notesToPut: CachedNote[];
  pathsToDelete: string[];
  /** The number of terms the folder's stored vocabulary must hold before the write, so `newTerms` get the right ids. */
  expectedVocabularySize: number;
  /** Terms with ids from `expectedVocabularySize` up, in id order. */
  newTerms: string[];
}

/** Where the cache keeps its three stores: folder entries and settings, notes, and the vocabularies. */
export interface CacheBackend {
  listFolders(): Promise<CachedFolder[]>;
  /** The paths of every note stored for the folder. Empty for an unknown identity. */
  readPaths(identity: string): Promise<string[]>;
  /** Every note and term stored for the folder, read together. Both empty for an unknown identity. */
  readFolder(identity: string): Promise<FolderSnapshot>;
  /**
   * Applies the whole write at once. Returns false and writes nothing when the folder's stored
   * vocabulary no longer holds `expectedVocabularySize` terms, because another tab wrote or
   * cleared it.
   */
  writeFolder(write: FolderWrite): Promise<boolean>;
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

  return {
    listFolders: async () => [...folders.values()].map((folder) => ({ ...folder })),
    readPaths: async (identity) => [...(notesByFolder.get(identity)?.keys() ?? [])],
    readFolder: async (identity) => ({
      notes: [...(notesByFolder.get(identity)?.values() ?? [])].map((note) => structuredClone(note)),
      terms: [...(termsByFolder.get(identity) ?? [])],
    }),
    async writeFolder({ folder, notesToPut, pathsToDelete, expectedVocabularySize, newTerms }) {
      const terms = termsByFolder.get(folder.identity) ?? [];
      if (terms.length !== expectedVocabularySize) {
        return false;
      }
      termsByFolder.set(folder.identity, [...terms, ...newTerms]);
      folders.set(folder.identity, { ...folder });
      const notes = notesByFolder.get(folder.identity) ?? new Map<string, CachedNote>();
      notesByFolder.set(folder.identity, notes);
      pathsToDelete.forEach((path) => notes.delete(path));
      notesToPut.forEach((note) => notes.set(note.path, structuredClone(note)));
      return true;
    },
    async clear() {
      folders.clear();
      notesByFolder.clear();
      termsByFolder.clear();
    },
    /** Everything stored, handles left out because they are not clonable outside a browser. */
    storedValues: () => [
      ...[...folders.values()].map((folder) => ({ ...folder, directoryHandle: undefined })),
      ...[...notesByFolder.values()].flatMap((notes) => [...notes.values()]),
      ...termsByFolder.values(),
    ],
  };
}
