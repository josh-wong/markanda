import { afterEach, describe, expect, test, vi } from 'vitest';
import type { SourceFile } from '../ingestion/fileSource';
import { PLAIN_OPTIONS } from '../../fixtures/fixtureNotes';
import { MAX_PARSED_FILE_BYTES } from './parseNote';
import type { ParsedNote } from './parsedNote';
import {
  FILES_PER_BATCH,
  chooseWorkerCount,
  createInProcessBatchParser,
  parseFiles,
  type BatchParser,
  type ScanProgress,
} from './workerPool';
import { createBrowserBatchParser } from './browserBatchParser';

function sourceFile(path: string, content: string, overrides: Partial<SourceFile> = {}): SourceFile {
  const file = new File([content], path, { lastModified: 1_700_000_000_000 });
  return { path, size: file.size, lastModified: file.lastModified, file: () => Promise.resolve(file), ...overrides };
}

async function scan(
  files: SourceFile[],
  createParser: () => BatchParser | Promise<BatchParser> = createInProcessBatchParser,
  workerCount = 2,
) {
  const notes: ParsedNote[] = [];
  const progressReports: ScanProgress[] = [];
  await parseFiles({
    files,
    options: PLAIN_OPTIONS,
    createParser,
    workerCount,
    onBatch: (batchNotes, progress) => {
      notes.push(...batchNotes);
      progressReports.push(progress);
    },
  });
  return { notes, progressReports };
}

describe('chooseWorkerCount', () => {
  test.each([
    [1, 1],
    [2, 1],
    [4, 3],
    [8, 4],
    [64, 4],
    [Number.NaN, 1],
    [Number.POSITIVE_INFINITY, 1],
  ])('%i cores gives %i workers', (cores, expected) => {
    expect(chooseWorkerCount(cores)).toBe(expected);
  });
});

describe('parseFiles', () => {
  test('returns one record per file, in batches of 64, and reports progress for each batch', async () => {
    const files = Array.from({ length: FILES_PER_BATCH * 2 + 5 }, (_, index) => sourceFile(`n${index}.md`, `note ${index}`));

    const { notes, progressReports } = await scan(files, createInProcessBatchParser, 1);

    expect(notes).toHaveLength(files.length);
    expect(progressReports.map(({ filesParsed }) => filesParsed)).toEqual([64, 128, 133]);
    expect(progressReports.every(({ filesTotal }) => filesTotal === 133)).toBe(true);
  });

  test('an empty file list finishes without creating a parser', async () => {
    let parsersCreated = 0;

    await scan([], () => {
      parsersCreated++;
      return createInProcessBatchParser();
    });

    expect(parsersCreated).toBe(0);
  });

  test('never starts more parsers than there are batches', async () => {
    let parsersCreated = 0;

    await scan([sourceFile('a.md', 'a')], () => {
      parsersCreated++;
      return createInProcessBatchParser();
    }, 4);

    expect(parsersCreated).toBe(1);
  });

  test('a parser that cannot be created rejects the scan', async () => {
    const files = [sourceFile('a.md', 'a')];

    await expect(scan(files, () => Promise.reject(new Error('bundle blocked')))).rejects.toThrow('bundle blocked');
  });

  test('a parser that resolves asynchronously parses the files', async () => {
    const { notes } = await scan([sourceFile('a.md', 'two words')], () => Promise.resolve(createInProcessBatchParser()));

    expect(notes[0]?.words).toBe(2);
  });

  test('a file over the size limit is recorded by name and size, flagged, and its content never read', async () => {
    const contentReader = { wasCalled: false };
    const hugeFile = new File(['content'], 'huge.md');
    hugeFile.arrayBuffer = () => {
      contentReader.wasCalled = true;
      return Promise.resolve(new ArrayBuffer(0));
    };
    const huge = sourceFile('huge.md', '', { size: MAX_PARSED_FILE_BYTES + 1, file: () => Promise.resolve(hugeFile) });

    const { notes } = await scan([huge]);

    expect(notes[0]).toMatchObject({ path: 'huge.md', oversized: true, words: 0, size: MAX_PARSED_FILE_BYTES + 1 });
    expect(contentReader.wasCalled).toBe(false);
  });

  test('a file that cannot be opened becomes an error record and the others still parse', async () => {
    const unreadable = sourceFile('locked.md', '', { file: () => Promise.reject(new Error('permission denied')) });

    const { notes } = await scan([unreadable, sourceFile('fine.md', 'two words')]);

    expect(notes.find((note) => note.path === 'locked.md')).toMatchObject({ readError: 'permission denied', words: 0 });
    expect(notes.find((note) => note.path === 'fine.md')?.words).toBe(2);
  });

  test('a parser that fails a batch yields error records for it and is replaced', async () => {
    let parsersCreated = 0;
    const createFailingOnce = (): BatchParser => {
      parsersCreated++;
      const shouldFail = parsersCreated === 1;
      return {
        parse: (files, options) =>
          shouldFail ? Promise.reject(new Error('worker crashed')) : createInProcessBatchParser().parse(files, options),
        terminate: () => {},
      };
    };
    const files = Array.from({ length: FILES_PER_BATCH + 1 }, (_, index) => sourceFile(`n${index}.md`, 'word'));

    const { notes } = await scan(files, createFailingOnce, 1);

    expect(notes.filter((note) => note.readError === 'worker crashed')).toHaveLength(FILES_PER_BATCH);
    expect(notes.filter((note) => note.words === 1)).toHaveLength(1);
    expect(parsersCreated).toBe(2);
  });

  test('a failed batch keeps an oversized file as oversized instead of unreadable', async () => {
    let parsersCreated = 0;
    const createFailingOnce = (): BatchParser => {
      parsersCreated++;
      const shouldFail = parsersCreated === 1;
      return {
        parse: (files, options) =>
          shouldFail ? Promise.reject(new Error('worker crashed')) : createInProcessBatchParser().parse(files, options),
        terminate: () => {},
      };
    };
    const files = [sourceFile('big.md', 'word', { size: MAX_PARSED_FILE_BYTES + 1 }), sourceFile('small.md', 'word')];

    const { notes } = await scan(files, createFailingOnce, 1);

    expect(notes.find((note) => note.path === 'big.md')).toMatchObject({ oversized: true });
    expect(notes.find((note) => note.path === 'big.md')?.readError).toBeUndefined();
    expect(notes.find((note) => note.path === 'small.md')).toMatchObject({ readError: 'worker crashed' });
  });

  test('aborting stops new batches and reports nothing more', async () => {
    const controller = new AbortController();
    const reports: number[] = [];
    const files = Array.from({ length: FILES_PER_BATCH * 3 }, (_, index) => sourceFile(`n${index}.md`, 'word'));

    await parseFiles({
      files,
      options: PLAIN_OPTIONS,
      createParser: createInProcessBatchParser,
      workerCount: 1,
      signal: controller.signal,
      onBatch: ({ length }) => {
        reports.push(length);
        controller.abort();
      },
    });

    expect(reports).toEqual([FILES_PER_BATCH]);
  });
});

describe('parseFiles failure and abort', () => {
  const twoBatches = () => Array.from({ length: FILES_PER_BATCH + 1 }, (_, index) => sourceFile(`n${index}.md`, 'word'));

  test('when a replacement parser cannot be created, the scan rejects and the other parsers report nothing more', async () => {
    let releaseSlowBatch: () => void = () => {};
    const slowParser: BatchParser = {
      parse: (files, options) =>
        new Promise((resolve) => {
          releaseSlowBatch = () => resolve(createInProcessBatchParser().parse(files, options));
        }),
      terminate: () => {},
    };
    const failingParser: BatchParser = { parse: () => Promise.reject(new Error('worker crashed')), terminate: () => {} };
    const parsers = [failingParser, slowParser];
    let parsersCreated = 0;
    const createParser = () => {
      const parser = parsers[parsersCreated++];
      if (!parser) {
        throw new Error('workers are blocked');
      }
      return parser;
    };
    const reportedBatches: number[] = [];

    const scanning = parseFiles({
      files: twoBatches(),
      options: PLAIN_OPTIONS,
      createParser,
      workerCount: 2,
      onBatch: ({ length }) => reportedBatches.push(length),
    });
    await expect(scanning).rejects.toThrow('workers are blocked');
    releaseSlowBatch();
    await new Promise((resolve) => setTimeout(resolve));

    expect(reportedBatches).toEqual([]);
  });

  test('a parser that fails every batch rejects the scan after three batches instead of marking every note unreadable', async () => {
    const manyBatches = Array.from({ length: FILES_PER_BATCH * 6 }, (_, index) => sourceFile(`n${index}.md`, 'word'));
    let parsersCreated = 0;
    const createParser = (): BatchParser => {
      parsersCreated++;
      return { parse: () => Promise.reject(new Error('bundle blocked')), terminate: () => {} };
    };
    const reportedBatches: number[] = [];

    const scanning = parseFiles({
      files: manyBatches,
      options: PLAIN_OPTIONS,
      createParser,
      workerCount: 1,
      onBatch: ({ length }) => reportedBatches.push(length),
    });

    await expect(scanning).rejects.toThrow('The parser failed 3 batches in a row: bundle blocked');
    expect(reportedBatches).toEqual([FILES_PER_BATCH, FILES_PER_BATCH]);
    expect(parsersCreated).toBe(3);
  });

  test('a batch that parses between two failures resets the count, so the scan finishes', async () => {
    const manyBatches = Array.from({ length: FILES_PER_BATCH * 6 }, (_, index) => sourceFile(`n${index}.md`, 'word'));
    const failsOnBatches = new Set([0, 1, 3, 4]);
    let batchesSeen = 0;
    const createParser = (): BatchParser => ({
      parse: (files, options) =>
        failsOnBatches.has(batchesSeen++)
          ? Promise.reject(new Error('worker crashed'))
          : createInProcessBatchParser().parse(files, options),
      terminate: () => {},
    });

    const { notes } = await scan(manyBatches, createParser, 1);

    expect(notes).toHaveLength(manyBatches.length);
  });

  test('aborting terminates a parser that is still parsing and settles the scan', async () => {
    const controller = new AbortController();
    let terminateCount = 0;
    let rejectParse: (reason: Error) => void = () => {};
    let markParseStarted: () => void = () => {};
    const parseStarted = new Promise<void>((resolve) => (markParseStarted = resolve));
    const hangingParser: BatchParser = {
      parse: () =>
        new Promise((_, reject) => {
          rejectParse = reject;
          markParseStarted();
        }),
      terminate: () => {
        terminateCount++;
        rejectParse(new Error('terminated'));
      },
    };
    const reportedBatches: number[] = [];

    const scanning = parseFiles({
      files: twoBatches(),
      options: PLAIN_OPTIONS,
      createParser: () => hangingParser,
      workerCount: 1,
      signal: controller.signal,
      onBatch: ({ length }) => reportedBatches.push(length),
    });
    await parseStarted;
    controller.abort();

    await expect(scanning).resolves.toBeUndefined();
    expect(terminateCount).toBeGreaterThan(0);
    expect(reportedBatches).toEqual([]);
  });
});

describe('createBrowserBatchParser', () => {
  class FakeWorker {
    static latest: FakeWorker;
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    terminated = false;
    constructor() {
      FakeWorker.latest = this;
    }
    postMessage() {}
    terminate() {
      this.terminated = true;
    }
  }

  afterEach(() => vi.unstubAllGlobals());

  function createParserWithFakeWorker() {
    vi.stubGlobal('Worker', FakeWorker);
    return createBrowserBatchParser();
  }

  test('a worker error before the first parse call rejects that parse', async () => {
    const parser = createParserWithFakeWorker();

    FakeWorker.latest.onerror?.({ message: 'module failed to load' } as ErrorEvent);

    await expect(parser.parse([], PLAIN_OPTIONS)).rejects.toThrow('module failed to load');
  });

  test('an error reply from the worker rejects the pending parse with its message', async () => {
    const parser = createParserWithFakeWorker();
    const pending = parser.parse([], PLAIN_OPTIONS);

    FakeWorker.latest.onmessage?.({ data: { error: 'bad batch' } } as MessageEvent);

    await expect(pending).rejects.toThrow('bad batch');
  });

  test('terminating rejects the pending parse and stops the worker', async () => {
    const parser = createParserWithFakeWorker();
    const pending = parser.parse([], PLAIN_OPTIONS);

    parser.terminate();

    await expect(pending).rejects.toThrow('terminated');
    expect(FakeWorker.latest.terminated).toBe(true);
  });
});

describe('createLazyBrowserBatchParser', () => {
  afterEach(() => vi.doUnmock('./browserBatchParser'));

  test('a parser chunk that fails to load rejects with a message that says to reload', async () => {
    vi.resetModules();
    vi.doMock('./browserBatchParser', () => {
      throw new Error('Failed to fetch dynamically imported module');
    });
    const { createLazyBrowserBatchParser } = await import('./workerPool');

    await expect(createLazyBrowserBatchParser()).rejects.toThrow('Reload the page');
  });
});
