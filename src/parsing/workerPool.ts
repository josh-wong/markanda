import type { SourceFile } from '../ingestion/fileSource';
import { parseBatch, type BatchFile } from './parseBatch';
import { parseUnreadableFile, type ParseOptions } from './parseNote';
import type { ParsedNote } from './parsedNote';
import type { ParseBatchRequest } from './parser.worker';

export const FILES_PER_BATCH = 64;
const MAX_WORKERS = 4;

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
  /** Aborting stops new batches and terminates every parser; `onBatch` is not called again. */
  signal?: AbortSignal;
}

/** `min(hardwareConcurrency - 1, 4)`, and at least one. */
export function chooseWorkerCount(hardwareConcurrency: number): number {
  return Math.max(1, Math.min(hardwareConcurrency - 1, MAX_WORKERS));
}

export function createBrowserBatchParser(): BatchParser {
  const worker = new Worker(new URL('./parser.worker.ts', import.meta.url), { type: 'module' });
  return {
    parse: (files, options) =>
      new Promise<ParsedNote[]>((resolve, reject) => {
        worker.onmessage = (event: MessageEvent<ParsedNote[]>) => resolve(event.data);
        worker.onerror = (event) => reject(new Error(event.message || 'The parser worker stopped'));
        const request: ParseBatchRequest = { files, options };
        worker.postMessage(request);
      }),
    terminate: () => worker.terminate(),
  };
}

/** Runs on the calling thread, for tests and for environments without module workers. */
export function createInProcessBatchParser(): BatchParser {
  return { parse: parseBatch, terminate: () => {} };
}

/**
 * Splits the files into batches and hands them to `workerCount` parsers as each one
 * frees up. A batch whose parser fails becomes error records and gets a fresh parser,
 * so the scan always finishes.
 */
export async function parseFiles(request: ParseFilesRequest): Promise<void> {
  const { files, options, createParser, onBatch, signal } = request;
  const batches = splitIntoBatches(files);
  let nextBatchIndex = 0;
  let filesParsed = 0;

  async function runParser() {
    let parser = createParser();
    try {
      while (!signal?.aborted && nextBatchIndex < batches.length) {
        const batch = batches[nextBatchIndex++] as SourceFile[];
        const batchFiles = await openFiles(batch);
        let notes: ParsedNote[];
        try {
          notes = await parser.parse(batchFiles, options);
        } catch (error) {
          parser.terminate();
          parser = createParser();
          const reason = error instanceof Error ? error.message : 'The parser failed';
          notes = batch.map((file) => parseUnreadableFile(file, reason));
        }
        if (signal?.aborted) {
          return;
        }
        filesParsed += notes.length;
        onBatch(notes, { filesParsed, filesTotal: files.length });
      }
    } finally {
      parser.terminate();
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
