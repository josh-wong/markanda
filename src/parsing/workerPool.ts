import type { SourceFile } from '../ingestion/fileSource';
import { parseBatch, type BatchFile } from './parseBatch';
import { MAX_PARSED_FILE_BYTES, parseOversizedFile, parseUnreadableFile, type ParseOptions } from './parseNote';
import type { ParsedNote } from './parsedNote';
import type { ParseBatchReply, ParseBatchRequest } from './parser.worker';
// Inline, so the built worker starts from a blob: URL. A worker loaded from its own file
// takes its Content Security Policy from that file's HTTP response, which static hosts
// send without one, so the parsers could reach any server. A blob: worker inherits the
// page's policy instead.
import ParserWorker from './parser.worker.ts?worker&inline';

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
  createParser: () => BatchParser;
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

export function createBrowserBatchParser(): BatchParser {
  const worker = new ParserWorker();
  let pendingRequest: { resolve: (notes: ParsedNote[]) => void; reject: (reason: Error) => void } | null = null;
  // The worker can fail before the first `parse()` call, so a failure is kept until one asks.
  let failure: Error | null = null;

  function fail(reason: Error) {
    failure ??= reason;
    pendingRequest?.reject(reason);
    pendingRequest = null;
  }

  worker.onmessage = (event: MessageEvent<ParseBatchReply>) => {
    const request = pendingRequest;
    pendingRequest = null;
    if ('error' in event.data) {
      request?.reject(new Error(event.data.error));
    } else {
      request?.resolve(event.data.notes);
    }
  };
  worker.onerror = (event) => fail(new Error(event.message || 'The parser worker stopped'));
  worker.onmessageerror = () => fail(new Error('The parser worker sent a reply that could not be read'));

  return {
    parse: (files, options) => {
      if (failure) {
        return Promise.reject(failure);
      }
      return new Promise<ParsedNote[]>((resolve, reject) => {
        pendingRequest = { resolve, reject };
        const request: ParseBatchRequest = { files, options };
        worker.postMessage(request);
      });
    },
    terminate: () => {
      fail(new Error('The parser worker was terminated'));
      worker.terminate();
    },
  };
}

/** Runs on the calling thread, for tests and for environments without module workers. */
export function createInProcessBatchParser(): BatchParser {
  return { parse: parseBatch, terminate: () => {} };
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
      parser = createParser();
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
          parser = createParser();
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
