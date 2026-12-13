import {
  MAX_PARSED_FILE_BYTES,
  parseNoteText,
  parseOversizedFile,
  parseUnreadableFile,
  type ParseOptions,
} from './parseNote';
import type { FileDetails, ParsedNote } from './parsedNote';

/** One file as the worker receives it: details always, content as a `File` the worker reads itself. */
export interface BatchFile extends FileDetails {
  /** Null when the main thread could not open the file; `readError` then says why. */
  file: File | null;
  readError?: string;
}

/**
 * Parses each file in order and returns one record per file, in the same order. A file that
 * is over the size limit is never read, and one that cannot be read becomes an error
 * record, so one bad file never stops the batch.
 */
export async function parseBatch(files: BatchFile[], options: ParseOptions): Promise<ParsedNote[]> {
  const notes: ParsedNote[] = [];
  for (const batchFile of files) {
    notes.push(await parseBatchFile(batchFile, options));
  }
  return notes;
}

async function parseBatchFile({ file, readError, ...details }: BatchFile, options: ParseOptions): Promise<ParsedNote> {
  if (details.size > MAX_PARSED_FILE_BYTES) {
    return parseOversizedFile(details);
  }
  if (file === null) {
    return parseUnreadableFile(details, readError ?? 'The file could not be opened');
  }
  try {
    // TextDecoder drops a leading BOM and replaces invalid UTF-8 instead of throwing.
    const text = new TextDecoder('utf-8').decode(await file.arrayBuffer());
    return parseNoteText(text, details, options);
  } catch (error) {
    return parseUnreadableFile(details, error instanceof Error ? error.message : 'The file could not be parsed');
  }
}
