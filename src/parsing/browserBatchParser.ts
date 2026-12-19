import type { BatchParser } from './workerPool';
import type { ParsedNote } from './parsedNote';
import type { ParseBatchReply, ParseBatchRequest } from './parser.worker';
// Inline, so the built worker starts from a blob: URL. A worker loaded from its own file
// takes its Content Security Policy from that file's HTTP response, which static hosts
// send without one, so the parsers could reach any server. A blob: worker inherits the
// page's policy instead.
import ParserWorker from './parser.worker.ts?worker&inline';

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
