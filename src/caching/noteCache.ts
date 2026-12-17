import type { FileSource, SourceFile } from '../ingestion/fileSource';
import type { NoteRecord } from '../indexing/noteIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { PARSER_VERSION, type ParseOptions } from '../parsing/parseNote';
import type { CacheBackend, CachedFolder, CachedNote } from './cacheBackend';

/** A cached folder that shares the scanned folder's name counts as the same folder when at least this share of its paths are listed. */
const MIN_SHARED_PATH_FRACTION = 0.5;

/** What a scan needs to read from the cache before parsing, and to write after. */
export interface ScanPlan {
  /** The vocabulary the scan's index must intern into: the reused notes' term ids come from it. */
  vocabulary: Vocabulary;
  /** Unchanged notes, in listing order, ready for `NoteIndex.addCachedBatch`. */
  reusedNotes: CachedNote[];
  /** New and changed files, plus every file when the cache cannot be used. */
  filesToParse: SourceFile[];
  /** Pass to `saveScan`. Null when this scan must not write, such as when IndexedDB is unavailable. */
  target: CacheTarget | null;
}

export interface CacheTarget {
  folder: CachedFolder;
  /** Every path stored for the folder before the scan, so the save can delete the ones no longer listed. */
  cachedPaths: Set<string>;
  reusedPaths: Set<string>;
  /** The cache's clear count when the plan was made. A save after a clear would write ids from the old vocabulary. */
  clearCount: number;
}

/** Everything that changes how a file parses. A record parsed under another key is never reused. */
export function parseSettingsKey(options: ParseOptions): string {
  return JSON.stringify([PARSER_VERSION, options.dialect, options.tagKeys, options.createdDateKey, options.modifiedDateKey]);
}

/** A folder last opened with the directory picker, whose handle can reopen it. */
export interface ReopenableFolder {
  rootName: string;
  directoryHandle: FileSystemDirectoryHandle;
}

/**
 * The note cache: decides which listed files can skip parsing, and keeps the stored notes and
 * vocabulary in step with the session's. It owns the vocabulary every scan interns into, because
 * a cached note's term ids are only meaningful against it.
 *
 * Calls to the backend run one at a time, so a save always lands before the next scan plans.
 * Apart from `clear`, no method rejects: when the backend fails, the scan just parses every file.
 */
export class NoteCache {
  private currentVocabulary = new Vocabulary();
  /** How many of the vocabulary's terms the backend holds with the same ids. */
  private persistedVocabularySize = 0;
  private clearCount = 0;
  private backendQueue: Promise<unknown> = Promise.resolve();

  constructor(private readonly backend: CacheBackend) {}

  /**
   * Finds the folder's cached records and splits the listing into notes to reuse and files to
   * parse. A note is reused when its path, size and file modified time all match and it was
   * parsed under the same settings key.
   */
  planScan(source: FileSource, files: SourceFile[], settingsKey: string): Promise<ScanPlan> {
    // Any vocabulary serves a scan that reuses nothing, as long as the scan keeps to it.
    const uncachedPlan: ScanPlan = { vocabulary: this.currentVocabulary, reusedNotes: [], filesToParse: files, target: null };
    return this.runInQueue(async () => {
      const { clearCount, currentVocabulary: vocabulary } = this;
      if (!(await this.syncVocabulary())) {
        return { ...uncachedPlan, vocabulary };
      }
      const listedPaths = new Set(files.map((file) => file.path));
      const { folder, cachedPaths } = await this.findFolder(source, listedPaths);
      const settingsMatch = folder !== null && folder.parseSettingsKey === settingsKey;
      const cachedNotes = settingsMatch ? await this.backend.readNotes(folder.identity) : [];
      const cachedNotesByPath = new Map(cachedNotes.map((note) => [note.path, note]));

      const reusedNotes: CachedNote[] = [];
      const filesToParse: SourceFile[] = [];
      for (const file of files) {
        const cachedNote = cachedNotesByPath.get(file.path);
        if (cachedNote?.size === file.size && cachedNote.fileModified === file.lastModified) {
          reusedNotes.push(cachedNote);
        } else {
          filesToParse.push(file);
        }
      }
      const target: CacheTarget = {
        folder: {
          identity: folder?.identity ?? newFolderIdentity(),
          rootName: source.rootName,
          directoryHandle: source.directoryHandle ?? folder?.directoryHandle,
          parseSettingsKey: settingsKey,
          lastOpenedMs: Date.now(),
        },
        cachedPaths,
        reusedPaths: new Set(reusedNotes.map((note) => note.path)),
        clearCount,
      };
      return { vocabulary, reusedNotes, filesToParse, target };
    }, uncachedPlan);
  }

  /**
   * Stores the finished scan: every note that was parsed, minus those that could not be read so
   * they are tried again, and deletes the folder's notes that are no longer listed. Writes nothing
   * when the cache was cleared since the plan, or when another tab changed the vocabulary.
   */
  saveScan(target: CacheTarget, records: readonly NoteRecord[]): Promise<void> {
    return this.runInQueue(async () => {
      if (target.clearCount !== this.clearCount) {
        return;
      }
      const storableRecords = records.filter((record) => record.readError === undefined);
      const storablePaths = new Set(storableRecords.map((record) => record.path));
      const newTerms = this.currentVocabulary.termsFrom(this.persistedVocabularySize);
      const isWritten = await this.backend.writeFolder({
        folder: target.folder,
        notesToPut: storableRecords.filter((record) => !target.reusedPaths.has(record.path)).map(withoutId),
        pathsToDelete: [...target.cachedPaths].filter((path) => !storablePaths.has(path)),
        expectedVocabularySize: this.persistedVocabularySize,
        newTerms,
      });
      if (isWritten) {
        this.persistedVocabularySize += newTerms.length;
      }
    }, undefined);
  }

  /**
   * Deletes everything stored and starts a new vocabulary, so nothing interned before the clear is
   * written again. Rejects when the backend fails to delete. A scan planned before the clear keeps
   * its own vocabulary and never saves.
   */
  clear(): Promise<void> {
    const cleared = this.backendQueue.then(() => {
      this.clearCount++;
      this.currentVocabulary = new Vocabulary();
      this.persistedVocabularySize = 0;
      return this.backend.clear();
    });
    this.backendQueue = cleared.catch(() => {});
    return cleared;
  }

  /** The folder most recently opened with the directory picker. Null when there is none, or the cache cannot be read. */
  lastPickerFolder(): Promise<ReopenableFolder | null> {
    return this.runInQueue(async () => {
      const pickerFolders = (await this.backend.listFolders()).filter((folder) => folder.directoryHandle);
      const latest = pickerFolders.sort((first, second) => second.lastOpenedMs - first.lastOpenedMs)[0];
      return latest?.directoryHandle ? { rootName: latest.rootName, directoryHandle: latest.directoryHandle } : null;
    }, null);
  }

  /** Runs after every earlier backend call. Resolves to `fallback` when this one fails. */
  private runInQueue<Value>(operation: () => Promise<Value>, fallback: Value): Promise<Value> {
    const run = this.backendQueue.then(operation).catch(() => fallback);
    this.backendQueue = run;
    return run;
  }

  /**
   * Makes the session vocabulary and the stored one agree on every stored id, loading terms
   * another tab stored since. Returns false when they cannot agree: this tab interned terms the
   * store does not hold while the store gained others, so the same id would mean two terms.
   */
  private async syncVocabulary(): Promise<boolean> {
    const storedSize = await this.backend.vocabularySize();
    if (storedSize === this.persistedVocabularySize) {
      return true;
    }
    // Cleared in another tab: whatever this tab interned is stored afresh on the next save.
    if (storedSize === 0) {
      this.persistedVocabularySize = 0;
      return true;
    }
    if (storedSize < this.persistedVocabularySize || this.currentVocabulary.size !== this.persistedVocabularySize) {
      return false;
    }
    const storedTerms = await this.backend.readTerms(this.persistedVocabularySize);
    storedTerms.forEach((term) => this.currentVocabulary.intern(term));
    if (this.currentVocabulary.size !== storedSize) {
      return false;
    }
    this.persistedVocabularySize = storedSize;
    return true;
  }

  /**
   * The cached folder this source shows, or null for a folder seen for the first time. A stored
   * directory handle identifies a folder exactly. Without one, a folder of the same name counts
   * only when at least half of its cached paths are listed; otherwise the scanned folder gets a
   * new identity and the other folder's records are kept.
   */
  private async findFolder(
    source: FileSource,
    listedPaths: Set<string>,
  ): Promise<{ folder: CachedFolder | null; cachedPaths: Set<string> }> {
    const folders = await this.backend.listFolders();
    const handle = source.directoryHandle;
    const comparesHandles = typeof handle?.isSameEntry === 'function';
    if (handle && comparesHandles) {
      for (const folder of folders) {
        if (folder.directoryHandle && (await isSameFolder(folder.directoryHandle, handle))) {
          return { folder, cachedPaths: new Set(await this.backend.readPaths(folder.identity)) };
        }
      }
    }
    // A stored handle that matched nothing above belongs to a different folder of the same name.
    const sameNameFolders = folders.filter(
      (folder) => folder.rootName === source.rootName && !(comparesHandles && folder.directoryHandle),
    );
    let bestMatch: { folder: CachedFolder | null; cachedPaths: Set<string> } = { folder: null, cachedPaths: new Set() };
    let bestSharedCount = -1;
    for (const folder of sameNameFolders) {
      const cachedPaths = await this.backend.readPaths(folder.identity);
      const sharedCount = cachedPaths.filter((path) => listedPaths.has(path)).length;
      const sharesEnough = sharedCount >= cachedPaths.length * MIN_SHARED_PATH_FRACTION;
      if (sharesEnough && sharedCount > bestSharedCount) {
        bestMatch = { folder, cachedPaths: new Set(cachedPaths) };
        bestSharedCount = sharedCount;
      }
    }
    return bestMatch;
  }
}

/** A handle to a folder that was since deleted or moved can throw instead of answering. */
async function isSameFolder(storedHandle: FileSystemDirectoryHandle, handle: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    return await storedHandle.isSameEntry(handle);
  } catch {
    return false;
  }
}

function withoutId(record: NoteRecord): CachedNote {
  const cachedNote: Partial<NoteRecord> = { ...record };
  delete cachedNote.id;
  return cachedNote as CachedNote;
}

/** Random rather than derived from the folder name, which two different folders can share. */
function newFolderIdentity(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
