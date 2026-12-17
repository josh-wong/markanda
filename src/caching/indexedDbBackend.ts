import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { CacheBackend, CachedFolder, CachedNote } from './cacheBackend';

const DATABASE_NAME = 'markanda-cache';
/**
 * Raise it when the shape of a stored record changes. Opening at a new version discards every
 * store, folder entries and vocabulary included, so no record outlives the code that wrote it.
 */
const SCHEMA_VERSION = 1;
const VOCABULARY_SIZE_KEY = 'vocabularySize';
const FOLDER_KEY_PREFIX = 'folder:';

interface CacheSchema extends DBSchema {
  /** Folder entries under `folder:` plus their identity, and the stored vocabulary's size. */
  meta: { key: string; value: CachedFolder | number };
  /** Keyed by folder identity plus path, so one key range holds exactly one folder's notes. */
  notes: { key: [string, string]; value: CachedNote };
  /** Terms in id order, in chunks keyed by the id of their first term: one chunk per write. */
  vocab: { key: number; value: string[] };
}

type CacheDatabase = IDBPDatabase<CacheSchema>;

/** Every key of one folder: an array key sorts after its own prefix, and any string sorts before any array. */
function folderNoteKeys(identity: string): IDBKeyRange {
  return IDBKeyRange.bound([identity], [identity, []]);
}

/**
 * The cache in the browser's IndexedDB. Opens the database on first use; where IndexedDB is
 * missing or refuses to open, every call rejects and the caller scans without a cache.
 */
export function createIndexedDbBackend(): CacheBackend {
  let databasePromise: Promise<CacheDatabase> | null = null;

  function database(): Promise<CacheDatabase> {
    databasePromise ??= openDB<CacheSchema>(DATABASE_NAME, SCHEMA_VERSION, {
      upgrade(upgradingDatabase) {
        for (const storeName of [...upgradingDatabase.objectStoreNames]) {
          upgradingDatabase.deleteObjectStore(storeName);
        }
        upgradingDatabase.createObjectStore('meta');
        upgradingDatabase.createObjectStore('notes');
        upgradingDatabase.createObjectStore('vocab');
      },
      // A newer version opened in another tab waits until this one lets go of the database.
      blocking() {
        void databasePromise?.then((openDatabase) => openDatabase.close());
        databasePromise = null;
      },
    }).catch((error: unknown) => {
      databasePromise = null;
      throw error;
    });
    return databasePromise;
  }

  return {
    async listFolders() {
      const folderKeys = IDBKeyRange.bound(FOLDER_KEY_PREFIX, `${FOLDER_KEY_PREFIX}￿`);
      return (await (await database()).getAll('meta', folderKeys)) as CachedFolder[];
    },
    async readPaths(identity) {
      const keys = await (await database()).getAllKeys('notes', folderNoteKeys(identity));
      return keys.map(([, path]) => path);
    },
    async readNotes(identity) {
      return (await database()).getAll('notes', folderNoteKeys(identity));
    },
    async vocabularySize() {
      return ((await (await database()).get('meta', VOCABULARY_SIZE_KEY)) as number | undefined) ?? 0;
    },
    async readTerms(firstId) {
      const transaction = (await database()).transaction('vocab');
      const [chunkStarts, chunks] = await Promise.all([
        transaction.store.getAllKeys(IDBKeyRange.lowerBound(firstId)),
        transaction.store.getAll(IDBKeyRange.lowerBound(firstId)),
      ]);
      const terms: string[] = [];
      chunks.forEach((chunk, index) => {
        if (chunkStarts[index] !== firstId + terms.length) {
          throw new Error('The stored vocabulary has a gap');
        }
        terms.push(...chunk);
      });
      return terms;
    },
    async writeFolder({ folder, notesToPut, pathsToDelete, expectedVocabularySize, newTerms }) {
      const transaction = (await database()).transaction(['meta', 'notes', 'vocab'], 'readwrite');
      const meta = transaction.objectStore('meta');
      const storedVocabularySize = ((await meta.get(VOCABULARY_SIZE_KEY)) as number | undefined) ?? 0;
      if (storedVocabularySize !== expectedVocabularySize) {
        await transaction.done;
        return false;
      }
      const notes = transaction.objectStore('notes');
      // Queued without awaiting each one: the transaction runs them in order and `done` reports the first failure.
      const requests: Promise<unknown>[] = [
        meta.put(folder, `${FOLDER_KEY_PREFIX}${folder.identity}`),
        ...pathsToDelete.map((path) => notes.delete([folder.identity, path])),
        ...notesToPut.map((note) => notes.put(note, [folder.identity, note.path])),
      ];
      if (newTerms.length > 0) {
        requests.push(transaction.objectStore('vocab').put(newTerms, expectedVocabularySize));
        requests.push(meta.put(expectedVocabularySize + newTerms.length, VOCABULARY_SIZE_KEY));
      }
      await Promise.all([...requests, transaction.done]);
      return true;
    },
    async clear() {
      const transaction = (await database()).transaction(['meta', 'notes', 'vocab'], 'readwrite');
      await Promise.all([
        transaction.objectStore('meta').clear(),
        transaction.objectStore('notes').clear(),
        transaction.objectStore('vocab').clear(),
        transaction.done,
      ]);
    },
  };
}
