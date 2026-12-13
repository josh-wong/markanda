/// <reference lib="webworker" />
import { parseBatch, type BatchFile } from './parseBatch';
import type { ParseOptions } from './parseNote';
import type { ParsedNote } from './parsedNote';

export interface ParseBatchRequest {
  files: BatchFile[];
  options: ParseOptions;
}

self.onmessage = async (event: MessageEvent<ParseBatchRequest>) => {
  const notes: ParsedNote[] = await parseBatch(event.data.files, event.data.options);
  self.postMessage(notes);
};
