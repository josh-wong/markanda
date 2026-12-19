import type { SourceFile } from '../ingestion/fileSource';
import type { BatchFile } from './parseBatch';
import type { ParseOptions } from './parseNote';
import { MAX_PARSED_FILE_BYTES, parseOversizedFile, parseUnreadableFile, type ParsedNote } from './parsedNote';

export const FILES_PER_BATCH = 64;
const MAX_WORKERS = 4;
// One bad file can crash a worker, so a single failed batch is tolerated. A run of them means the parser itself is broken, for example a blocked worker bundle.
const MAX_CONSECUTIVE_BATCH_FAILURES = 3;

/** Parses one batch at a time. A rejected promise means the whole batch failed. */
export interface BatchParser {
  parse(files: BatchFile[], options: ParseOptions): Promise<ParsedNote[]>;
  terminate(): void;
}

export interface ScanProgress {
  filesParsed: number;
  filesTotal: number;
}

export interface ParseFilesRequest {
  files: SourceFile[];
  options: ParseOptions;
  /** May be async, so the browser parser's bundle can load when a scan starts. A rejection fails the scan. */
  createParser: () => BatchParser | Promise<BatchParser>;
  workerCount: number;
  /** Batches arrive in completion order, not file order. */
  onBatch: (notes: ParsedNote[], progress: ScanProgress) => void;
  /** Aborting terminates every parser at once and stops new batches; `onBatch` is not called again. */
  signal?: AbortSignal;
}

/** `min(hardwareConcurrency - 1, 4)`, and at least one. A missing or non-numeric core count gives one. */
export function chooseWorkerCount(hardwareConcurrency: number): number {
  if (!Number.isFinite(hardwareConcurrency)) {
    return 1;
  }
  return Math.max(1, Math.min(hardwareConcurrency - 1, MAX_WORKERS));
}

/**
 * Loads the parser bundle on first use, so the inlined worker is a separate file that arrives
 * when a scan begins, not with the first screen.
 *
 * Rejects with an Error that asks for a page reload when the parser chunk cannot be fetched, as
 * happens in a tab left open across a deploy. Errors from creating the worker pass through as is.
 */
export async function createLazyBrowserBatchParser(): Promise<BatchParser> {
  let parserModule: typeof import('./browserBatchParser');
  try {
    parserModule = await import('./browserBatchParser');
  } catch (error) {
    // A tab left open across a deploy asks for a chunk that no longer exists.
    throw new Error('The parser could not load. Reload the page to get the latest version.', { cause: error });
  }
  return parserModule.createBrowserBatchParser();
}

/**
 * Runs on the calling thread, for tests and for environments without module workers. The
 * parser loads on first use, so the main bundle does not carry it when workers exist.
 */
export function createInProcessBatchParser(): BatchParser {
  return {
    parse: async (files, options) => (await import('./parseBatch')).parseBatch(files, options),
    terminate: () => {},
  };
}

/**
 * Splits the files into batches and hands them to `workerCount` parsers as each one
 * frees up. A batch whose parser fails becomes error records and gets a fresh parser.
 * The scan rejects instead when a parser cannot be created, or when
 * `MAX_CONSECUTIVE_BATCH_FAILURES` batches fail with no success between them. Then the
 * other parsers stop and no further batch is reported.
 */
export async function parseFiles(request: ParseFilesRequest): Promise<void> {
  const { files, options, createParser, onBatch } = request;
  const stopAfterFailure = new AbortController();
  const signal = request.signal ? AbortSignal.any([request.signal, stopAfterFailure.signal]) : stopAfterFailure.signal;
  const batches = splitIntoBatches(files);
  let nextBatchIndex = 0;
  let filesParsed = 0;
  let consecutiveBatchFailures = 0;

  async function runParser() {
    let parser: BatchParser | null = null;
    // Stopping the worker at once also rejects the batch it is parsing.
    const terminateOnAbort = () => parser?.terminate();
    signal.addEventListener('abort', terminateOnAbort);
    try {
      parser = await createParser();
      while (!signal.aborted && nextBatchIndex < batches.length) {
        const batch = batches[nextBatchIndex++] as SourceFile[];
        const batchFiles = await openFiles(batch);
        let notes: ParsedNote[];
        try {
          notes = await parser.parse(batchFiles, options);
          consecutiveBatchFailures = 0;
        } catch (error) {
          if (signal.aborted) {
            return;
          }
          const reason = error instanceof Error ? error.message : 'The parser failed';
          if (++consecutiveBatchFailures >= MAX_CONSECUTIVE_BATCH_FAILURES) {
            throw new Error(`The parser failed ${consecutiveBatchFailures} batches in a row: ${reason}`, { cause: error });
          }
          parser.terminate();
          parser = await createParser();
          // Oversized files were never going to be read, so a crash is not why they have no words.
          notes = batch.map((file) =>
            file.size > MAX_PARSED_FILE_BYTES ? parseOversizedFile(file) : parseUnreadableFile(file, reason),
          );
        }
        if (signal.aborted) {
          return;
        }
        filesParsed += notes.length;
        onBatch(notes, { filesParsed, filesTotal: files.length });
      }
    } catch (error) {
      stopAfterFailure.abort();
      throw error;
    } finally {
      signal.removeEventListener('abort', terminateOnAbort);
      parser?.terminate();
    }
  }

  const parserCount = Math.min(request.workerCount, batches.length);
  await Promise.all(Array.from({ length: parserCount }, runParser));
}

function splitIntoBatches(files: SourceFile[]): SourceFile[][] {
  const batches: SourceFile[][] = [];
  for (let start = 0; start < files.length; start += FILES_PER_BATCH) {
    batches.push(files.slice(start, start + FILES_PER_BATCH));
  }
  return batches;
}

/** Opens the files on the main thread, because a source's `file()` may need the page's file handles. */
function openFiles(batch: SourceFile[]): Promise<BatchFile[]> {
  return Promise.all(
    batch.map(async (sourceFile): Promise<BatchFile> => {
      const { path, size, lastModified } = sourceFile;
      try {
        return { path, size, lastModified, file: await sourceFile.file() };
      } catch (error) {
        const readError = error instanceof Error ? error.message : 'The file could not be opened';
        return { path, size, lastModified, file: null, readError };
      }
    }),
  );
}
