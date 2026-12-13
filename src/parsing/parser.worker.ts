/// <reference lib="webworker" />
import { parseBatch, type BatchFile } from './parseBatch';
import type { ParseOptions } from './parseNote';
import type { ParsedNote } from './parsedNote';

export interface ParseBatchRequest {
  files: BatchFile[];
  options: ParseOptions;
}

/** A failure travels as a reply, because an unhandled rejection in a worker never reaches the page's `onerror`. */
export type ParseBatchReply = { notes: ParsedNote[] } | { error: string };

self.onmessage = async (event: MessageEvent<ParseBatchRequest>) => {
  let reply: ParseBatchReply;
  try {
    reply = { notes: await parseBatch(event.data.files, event.data.options) };
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : 'The batch could not be parsed' };
  }
  self.postMessage(reply);
};
