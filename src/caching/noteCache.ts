import { compareStrings } from '../filtering/filterState';
import type { FileSource, SourceFile } from '../ingestion/fileSource';
import type { NoteRecord } from '../indexing/noteIndex';
import { Vocabulary } from '../indexing/vocabulary';
import type { ParseOptions } from '../parsing/parseNote';
import { PARSER_VERSION } from '../parsing/parserVersion';
import type { CacheBackend, CachedFolder, CachedNote } from './cacheBackend';

/** A cached folder that shares the scanned folder's name counts as the same folder when at least this share of its paths are listed. */
const MIN_SHARED_PATH_FRACTION = 0.5;

/**
 * How long the cache waits for one backend call. IndexedDB can fail to answer at all, such as
 * when another tab blocks the open, and a scan must never wait on the cache to start parsing.
 */
const BACKEND_TIME_LIMIT_MS = 3000;

/**
 * A save rebuilds the folder's vocabulary once more than this share of its stored terms is in no
 * stored note. A rebuild rewrites every note in the folder, and it leaves no term unused, so the
 * next one waits for as much change again. Below the share, words of deleted and edited notes stay
 * stored until `MAX_UNUSED_TERM_AGE_MS` passes.
 */
const MAX_UNUSED_TERM_FRACTION = 0.25;

/**
 * A save rebuilds the folder's vocabulary when any stored term is unused and the last rebuild was
 * longer ago than this, so words of deleted notes never stay for good in a folder that is opened
 * often but changes little. Once a month costs one rewrite of the folder at most.
 */
const MAX_UNUSED_TERM_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** A folder not opened for longer than this is deleted when another is opened, notes and vocabulary included. */
const MAX_UNOPENED_MS = 30 * 24 * 60 * 60 * 1000;

/** What a scan needs to read from the cache before parsing, and to write after. */
export interface ScanPlan {
  /** The vocabulary the scan's index must intern into: the folder's stored terms, which the reused notes' term ids name. */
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
  /** The plan's vocabulary. The terms it gains during the scan are stored after the folder's stored ones. */
  vocabulary: Vocabulary;
  /** How many terms the folder's stored vocabulary held when the plan read it. */
  storedVocabularySize: number;
  /** The folder's write count when the plan read it, so the save writes nothing if another tab saved since. */
  storedWriteCount: number;
  /** The cache's clear count when the plan was made. Saving after a clear would store the folder again. */
  clearCount: number;
  /** Other folders the save deletes, as the plan listed them. Never the folder the plan matched. */
  foldersToDelete: CachedFolder[];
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
 * The note cache: decides which listed files can skip parsing, and stores each scan's notes with
 * the folder's vocabulary. Every folder has a vocabulary of its own, and each plan reads it with
 * the folder's notes, so another tab's writes never change what a term id means mid-scan.
 *
 * Calls to the backend run one at a time, so a save lands before the next scan plans. A call that
 * runs past the time limit keeps running, but the queue stops waiting for it. Apart from `clear`,
 * no method rejects: when the backend fails or does not answer in time, the scan parses every file.
 */
export class NoteCache {
  private clearCount = 0;
  private backendQueue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly backend: CacheBackend,
    private readonly timeLimitMs = BACKEND_TIME_LIMIT_MS,
  ) {}

  /**
   * Finds the folder's cached records and splits the listing into notes to reuse and files to
   * parse. A note is reused when its path, size and file modified time all match and it was
   * parsed under the same settings key.
   */
  planScan(source: FileSource, files: SourceFile[], settingsKey: string): Promise<ScanPlan> {
    const uncachedPlan: ScanPlan = { vocabulary: new Vocabulary(), reusedNotes: [], filesToParse: files, target: null };
    return this.runInQueue(async () => {
      const { clearCount } = this;
      const listedPaths = new Set(files.map((file) => file.path));
      const storedFolders = await this.backend.listFolders();
      const { folder, cachedPaths } = await this.findFolder(source, listedPaths, storedFolders);
      // A new folder starts with an empty vocabulary. Changed settings reuse no note but keep the terms, which later ids follow.
      const snapshot = folder ? await this.backend.readFolder(folder.identity) : { notes: [], terms: [], writeCount: 0 };
      const vocabulary = vocabularyOf(snapshot.terms);
      const settingsMatch = folder?.parseSettingsKey === settingsKey;
      const cachedNotesByPath = new Map(settingsMatch ? snapshot.notes.map((note) => [note.path, note]) : []);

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
      const openedMs = Date.now();
      const target: CacheTarget = {
        folder: {
          identity: folder?.identity ?? newFolderIdentity(),
          rootName: source.rootName,
          directoryHandle: source.directoryHandle ?? folder?.directoryHandle,
          parseSettingsKey: settingsKey,
          lastOpenedMs: openedMs,
          // A new folder's vocabulary is built from this scan alone, so its notes use every term.
          vocabularyRebuiltMs: folder?.vocabularyRebuiltMs ?? openedMs,
        },
        cachedPaths,
        reusedPaths: new Set(reusedNotes.map((note) => note.path)),
        vocabulary,
        storedVocabularySize: snapshot.terms.length,
        storedWriteCount: snapshot.writeCount,
        clearCount,
        foldersToDelete: foldersToDelete(storedFolders, folder, source, openedMs),
      };
      return { vocabulary, reusedNotes, filesToParse, target };
    }, uncachedPlan);
  }

  /**
   * Stores the finished scan: every note that was parsed, minus those that could not be read so
   * they are tried again, and deletes the folder's notes that are no longer listed. When more than
   * a quarter of the folder's stored terms are in no stored note, or any is and the vocabulary was
   * last rebuilt over 30 days before the plan, it stores the folder again with only the terms its
   * notes use. Writes nothing when the cache was cleared since the plan, or when another tab saved
   * the folder since; the next save checks again. The records keep their ids either way: the next
   * plan reads new ones.
   * Then deletes the plan's `foldersToDelete`, as a call of its own, so a slow delete never costs
   * the save its time limit.
   */
  saveScan(target: CacheTarget, records: readonly NoteRecord[]): Promise<void> {
    const saved = this.runInQueue(async () => {
      if (target.clearCount !== this.clearCount) {
        return;
      }
      const storableRecords = records.filter((record) => record.readError === undefined);
      const { folder } = target;
      const isRebuildDue = folder.lastOpenedMs - folder.vocabularyRebuiltMs > MAX_UNUSED_TERM_AGE_MS;
      const maxUnusedCount = isRebuildDue ? 0 : target.storedVocabularySize * MAX_UNUSED_TERM_FRACTION;
      const rebuild = rebuiltVocabulary(target.vocabulary, storableRecords, target.storedVocabularySize, maxUnusedCount);
      if (rebuild) {
        await this.backend.replaceFolder({
          folder: { ...folder, vocabularyRebuiltMs: folder.lastOpenedMs },
          notes: storableRecords.map((record) => ({ ...withoutId(record), terms: remappedTerms(record.terms, rebuild.newIdByOldId) })),
          terms: rebuild.terms,
          expectedWriteCount: target.storedWriteCount,
        });
        return;
      }
      const storablePaths = new Set(storableRecords.map((record) => record.path));
      await this.backend.writeFolder({
        folder: target.folder,
        notesToPut: storableRecords.filter((record) => !target.reusedPaths.has(record.path)).map(withoutId),
        pathsToDelete: [...target.cachedPaths].filter((path) => !storablePaths.has(path)),
        expectedWriteCount: target.storedWriteCount,
        expectedVocabularySize: target.storedVocabularySize,
        newTerms: target.vocabulary.termsFrom(target.storedVocabularySize),
      });
    }, undefined);
    const deleted = this.runInQueue(async () => {
      if (target.clearCount !== this.clearCount || target.foldersToDelete.length === 0) {
        return;
      }
      await this.backend.deleteFolders(target.foldersToDelete);
    }, undefined);
    return Promise.all([saved, deleted]).then(() => {});
  }

  /**
   * Deletes everything stored. Rejects when the backend fails to delete or does not answer within
   * the time limit. A scan planned before the clear never saves.
   */
  clear(): Promise<void> {
    const cleared = this.backendQueue.then(() => {
      this.clearCount++;
      return withinTimeLimit(this.backend.clear(), this.timeLimitMs);
    });
    this.backendQueue = cleared.catch(() => {});
    return cleared;
  }

  /**
   * The folder most recently opened with the directory picker. Null when there is none, when the
   * latest is old enough that the next save deletes it, or when the cache cannot be read.
   */
  lastPickerFolder(): Promise<ReopenableFolder | null> {
    return this.runInQueue(async () => {
      const nowMs = Date.now();
      const pickerFolders = (await this.backend.listFolders()).filter(
        (folder) => folder.directoryHandle && !isUnopenedTooLong(folder, nowMs),
      );
      const latest = pickerFolders.sort((first, second) => second.lastOpenedMs - first.lastOpenedMs)[0];
      return latest?.directoryHandle ? { rootName: latest.rootName, directoryHandle: latest.directoryHandle } : null;
    }, null);
  }

  /** Runs after every earlier backend call. Resolves to `fallback` when this one fails or runs past the time limit. */
  private runInQueue<Value>(operation: () => Promise<Value>, fallback: Value): Promise<Value> {
    const run = this.backendQueue
      .then(() => withinTimeLimit(operation(), this.timeLimitMs))
      .catch(() => fallback);
    this.backendQueue = run;
    return run;
  }

  /**
   * The cached folder this source shows, or null for a folder seen for the first time. A stored
   * directory handle identifies a folder exactly. Without one, a folder of the same name counts
   * only when at least half of its cached paths are listed; otherwise the scanned folder gets a
   * new identity, and `foldersToDelete` decides what happens to the other folder's records.
   */
  private async findFolder(
    source: FileSource,
    listedPaths: Set<string>,
    folders: readonly CachedFolder[],
  ): Promise<{ folder: CachedFolder | null; cachedPaths: Set<string> }> {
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

function isUnopenedTooLong(folder: CachedFolder, nowMs: number): boolean {
  return nowMs - folder.lastOpenedMs > MAX_UNOPENED_MS;
}

/**
 * The stored folders a scan's save deletes: every folder not opened within `MAX_UNOPENED_MS`, and,
 * when a folder without a directory handle matched none, every other handle-less folder of its
 * name. That case is most often an outdated copy of the scanned folder, which no scan would match
 * again. When it is a different folder, the two evict each other when opened in turn, which costs
 * a parse but never shows wrong data. Never includes `matchedFolder`. Empty when `folders` is.
 */
function foldersToDelete(
  folders: readonly CachedFolder[],
  matchedFolder: CachedFolder | null,
  source: FileSource,
  nowMs: number,
): CachedFolder[] {
  const replacesSameName = !matchedFolder && !source.directoryHandle;
  return folders.filter((folder) => {
    if (folder.identity === matchedFolder?.identity) {
      return false;
    }
    const isReplaced = replacesSameName && folder.rootName === source.rootName && !folder.directoryHandle;
    return isReplaced || isUnopenedTooLong(folder, nowMs);
  });
}

/** Settles as `promise` does, or rejects when `timeLimitMs` passes first. */
function withinTimeLimit<Value>(promise: Promise<Value>, timeLimitMs: number): Promise<Value> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('The cache did not answer in time')), timeLimitMs);
  });
  return Promise.race([promise, timedOut]).finally(() => clearTimeout(timer));
}

/** A handle to a folder that was since deleted or moved can throw instead of answering. */
async function isSameFolder(storedHandle: FileSystemDirectoryHandle, handle: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    return await storedHandle.isSameEntry(handle);
  } catch {
    return false;
  }
}

/** Throws when a stored term repeats, because two ids would then name the same term. */
function vocabularyOf(terms: readonly string[]): Vocabulary {
  const vocabulary = new Vocabulary();
  terms.forEach((term) => vocabulary.intern(term));
  if (vocabulary.size !== terms.length) {
    throw new Error('The stored vocabulary repeats a term');
  }
  return vocabulary;
}

interface RebuiltVocabulary {
  /** The terms the notes use, in code-unit order, so the stored vocabulary keeps no order of a note's words. */
  terms: string[];
  /** Indexed by an old term id. Meaningless for a term no note uses. */
  newIdByOldId: Uint32Array;
}

/**
 * The vocabulary of only the terms the records use, or null when no more than `maxUnusedCount` of
 * the first `storedSize` terms, the ones already stored, are unused and the stored vocabulary
 * should stay. Terms the scan added are left out of the count because the scan's own notes use
 * them. Null when nothing stored is unused, so null for an empty vocabulary. With no records every
 * stored term is unused, so a non-empty stored vocabulary rebuilds empty.
 */
function rebuiltVocabulary(
  vocabulary: Vocabulary,
  records: readonly NoteRecord[],
  storedSize: number,
  maxUnusedCount: number,
): RebuiltVocabulary | null {
  const isUsed = new Uint8Array(vocabulary.size);
  for (const record of records) {
    for (let position = 0; position < record.terms.length; position += 2) {
      isUsed[record.terms[position] as number] = 1;
    }
  }
  let unusedStoredCount = 0;
  for (let id = 0; id < storedSize; id++) {
    unusedStoredCount += 1 - (isUsed[id] as number);
  }
  if (unusedStoredCount <= maxUnusedCount) {
    return null;
  }
  const allTerms = vocabulary.termsFrom(0);
  const terms = allTerms.filter((_term, id) => isUsed[id] === 1);
  terms.sort(compareStrings);
  const newIdByOldId = new Uint32Array(allTerms.length);
  terms.forEach((term, newId) => {
    newIdByOldId[vocabulary.idOf(term) as number] = newId;
  });
  return { terms, newIdByOldId };
}

/**
 * The term id and count pairs under new ids, kept in id order. A new array: the index still reads
 * the old one. A rebuild remaps every pair in the folder, so each pair sorts as one number, its new
 * id times the pair count plus its position, which a typed array sorts without a comparator. The
 * number stays exact below 2^53: a new id is below 2^32, and a note within `MAX_PARSED_FILE_BYTES`
 * has at most 2^20 different terms, since each takes a character and a separator.
 */
function remappedTerms(terms: Uint32Array, newIdByOldId: Uint32Array): Uint32Array {
  const pairCount = terms.length / 2;
  const sortKeys = new Float64Array(pairCount);
  for (let pairIndex = 0; pairIndex < pairCount; pairIndex++) {
    sortKeys[pairIndex] = (newIdByOldId[terms[pairIndex * 2] as number] as number) * pairCount + pairIndex;
  }
  sortKeys.sort();
  const remapped = new Uint32Array(terms.length);
  sortKeys.forEach((sortKey, sortedIndex) => {
    const pairIndex = sortKey % pairCount;
    remapped[sortedIndex * 2] = (sortKey - pairIndex) / pairCount;
    remapped[sortedIndex * 2 + 1] = terms[pairIndex * 2 + 1] as number;
  });
  return remapped;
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
