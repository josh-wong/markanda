import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { CacheBackend, CachedFolder, CachedNote } from './cacheBackend';

const DATABASE_NAME = 'markanda-cache';
/**
 * Raise it when the shape of a stored record changes. Opening at a new version discards every
 * store, folder entries and vocabulary included, so no record outlives the code that wrote it.
 */
const SCHEMA_VERSION = 2;
const FOLDER_KEY_PREFIX = 'folder:';
const VOCABULARY_SIZE_KEY_PREFIX = 'vocabularySize:';
const WRITE_COUNT_KEY_PREFIX = 'writeCount:';

interface CacheSchema extends DBSchema {
  /** Folder entries under `folder:`, and each folder's vocabulary size and write count under `vocabularySize:` and `writeCount:`, all plus the folder identity. */
  meta: { key: string; value: CachedFolder | number };
  /** Keyed by folder identity plus path, so one key range holds exactly one folder's notes. */
  notes: { key: [string, string]; value: CachedNote };
  /** Each folder's terms in id order, in chunks keyed by folder identity plus the id of their first term: one chunk per write that adds terms, and a single one after a rebuild. */
  vocab: { key: [string, number]; value: string[] };
}

type CacheDatabase = IDBPDatabase<CacheSchema>;

/** Every key of one folder: an array key sorts after its own prefix, and any string or number sorts before any array. */
function folderKeys(identity: string): IDBKeyRange {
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
      const keys = await (await database()).getAllKeys('notes', folderKeys(identity));
      return keys.map(([, path]) => path);
    },
    /** Rejects when the folder's chunks leave a gap or disagree with its stored size, so the scan parses every file. */
    async readFolder(identity) {
      const transaction = (await database()).transaction(['meta', 'notes', 'vocab']);
      const meta = transaction.objectStore('meta');
      const vocab = transaction.objectStore('vocab');
      const [storedVocabularySize, writeCount, notes, chunkKeys, chunks] = await Promise.all([
        meta.get(`${VOCABULARY_SIZE_KEY_PREFIX}${identity}`) as Promise<number | undefined>,
        meta.get(`${WRITE_COUNT_KEY_PREFIX}${identity}`) as Promise<number | undefined>,
        transaction.objectStore('notes').getAll(folderKeys(identity)),
        vocab.getAllKeys(folderKeys(identity)),
        vocab.getAll(folderKeys(identity)),
      ]);
      const terms: string[] = [];
      chunks.forEach((chunk, index) => {
        if (chunkKeys[index]?.[1] !== terms.length) {
          throw new Error('The stored vocabulary has a gap');
        }
        terms.push(...chunk);
      });
      if (terms.length !== (storedVocabularySize ?? 0)) {
        throw new Error('The stored vocabulary does not match its size');
      }
      return { notes, terms, writeCount: writeCount ?? 0 };
    },
    async writeFolder({ folder, notesToPut, pathsToDelete, expectedWriteCount, expectedVocabularySize, newTerms }) {
      const transaction = (await database()).transaction(['meta', 'notes', 'vocab'], 'readwrite');
      const meta = transaction.objectStore('meta');
      const writeCountKey = `${WRITE_COUNT_KEY_PREFIX}${folder.identity}`;
      const storedWriteCount = ((await meta.get(writeCountKey)) as number | undefined) ?? 0;
      if (storedWriteCount !== expectedWriteCount) {
        await transaction.done;
        return false;
      }
      const notes = transaction.objectStore('notes');
      // Queued without awaiting each one: the transaction runs them in order and `done` reports the first failure.
      const requests: Promise<unknown>[] = [
        meta.put(expectedWriteCount + 1, writeCountKey),
        meta.put(folder, `${FOLDER_KEY_PREFIX}${folder.identity}`),
        ...pathsToDelete.map((path) => notes.delete([folder.identity, path])),
        ...notesToPut.map((note) => notes.put(note, [folder.identity, note.path])),
      ];
      if (newTerms.length > 0) {
        requests.push(transaction.objectStore('vocab').put(newTerms, [folder.identity, expectedVocabularySize]));
        requests.push(meta.put(expectedVocabularySize + newTerms.length, `${VOCABULARY_SIZE_KEY_PREFIX}${folder.identity}`));
      }
      await Promise.all([...requests, transaction.done]);
      return true;
    },
    async replaceFolder({ folder, notes, terms, expectedWriteCount }) {
      const transaction = (await database()).transaction(['meta', 'notes', 'vocab'], 'readwrite');
      const meta = transaction.objectStore('meta');
      const writeCountKey = `${WRITE_COUNT_KEY_PREFIX}${folder.identity}`;
      const storedWriteCount = ((await meta.get(writeCountKey)) as number | undefined) ?? 0;
      if (storedWriteCount !== expectedWriteCount) {
        await transaction.done;
        return false;
      }
      const notesStore = transaction.objectStore('notes');
      const vocab = transaction.objectStore('vocab');
      // The deletes are queued before the puts, and a transaction runs its requests in order.
      const requests: Promise<unknown>[] = [
        meta.put(expectedWriteCount + 1, writeCountKey),
        meta.put(folder, `${FOLDER_KEY_PREFIX}${folder.identity}`),
        meta.put(terms.length, `${VOCABULARY_SIZE_KEY_PREFIX}${folder.identity}`),
        notesStore.delete(folderKeys(folder.identity)),
        vocab.delete(folderKeys(folder.identity)),
        ...notes.map((note) => notesStore.put(note, [folder.identity, note.path])),
      ];
      if (terms.length > 0) {
        requests.push(vocab.put(terms, [folder.identity, 0]));
      }
      await Promise.all([...requests, transaction.done]);
      return true;
    },
    async deleteFolders(folders) {
      const transaction = (await database()).transaction(['meta', 'notes', 'vocab'], 'readwrite');
      const meta = transaction.objectStore('meta');
      const storedFolders = (await Promise.all(
        folders.map(({ identity }) => meta.get(`${FOLDER_KEY_PREFIX}${identity}`)),
      )) as (CachedFolder | undefined)[];
      const unopened = folders.filter(({ lastOpenedMs }, index) => storedFolders[index]?.lastOpenedMs === lastOpenedMs);
      // Without its write count, a save planned in another tab before the delete finds the count changed and writes nothing.
      const requests = unopened.flatMap(({ identity }) => [
        meta.delete(`${FOLDER_KEY_PREFIX}${identity}`),
        meta.delete(`${VOCABULARY_SIZE_KEY_PREFIX}${identity}`),
        meta.delete(`${WRITE_COUNT_KEY_PREFIX}${identity}`),
        transaction.objectStore('notes').delete(folderKeys(identity)),
        transaction.objectStore('vocab').delete(folderKeys(identity)),
      ]);
      await Promise.all([...requests, transaction.done]);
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
