import type { NoteLink } from './links';

/** Where a note's title came from. Only a frontmatter or H1 title is a real title. */
export type TitleSource = 'frontmatter' | 'h1' | 'filename';

export type CreatedSource = 'frontmatter' | 'filename' | 'mtime';

/**
 * What a worker returns for one file. It is the design doc's `NoteRecord` before the
 * main thread indexes it: no `id`, links as written rather than resolved, and
 * term counts keyed by plain strings, because only the main thread assigns term ids.
 */
export interface ParsedNote {
  path: string;
  /** Parent path, '' for a file in the root. */
  folder: string;
  title: string;
  titleSource: TitleSource;
  size: number;
  created: number;
  createdSource: CreatedSource;
  modified: number;
  /** The file's own last-modified time, even when `modified` came from frontmatter. The copy detector reads it (F9). */
  fileModified: number;
  fm: Record<string, unknown> | null;
  /** Why the frontmatter did not parse. The rest of the record is still filled in. */
  fmError?: string;
  /** Set when the file could not be read at all. Every count is zero. */
  readError?: string;
  /** Set for files over the size limit, which are never read. Every count is zero. */
  oversized?: true;
  tags: string[];
  /** Count per heading level, h1 to h6. */
  headings: number[];
  words: number;
  /** Characters outside whitespace in the prose, which is the figure that works for Japanese and Chinese. */
  chars: number;
  tasksOpen: number;
  tasksDone: number;
  codeLangs: string[];
  images: number;
  tables: number;
  /** Distinct links in the body, as written. Resolving them needs the other notes, so the main thread does it. */
  links: NoteLink[];
  termCounts: Map<string, number>;
  /**
   * Set only when the parse asked for phrases (`ParseOptions.collectPhrases`), as plain strings
   * like `termCounts`. It never reaches the index or the cache, because pruning needs the whole folder.
   */
  phraseCounts?: Map<string, number>;
}

export interface FileDetails {
  path: string;
  size: number;
  lastModified: number;
}

/** A record for a file the parser did not or could not read: names, sizes and dates only. */
export function createUnparsedNote(
  file: FileDetails,
  reason: Pick<ParsedNote, 'oversized' | 'readError'>,
): ParsedNote {
  return {
    path: file.path,
    folder: folderOf(file.path),
    title: titleFromFileName(file.path),
    titleSource: 'filename',
    size: file.size,
    created: file.lastModified,
    createdSource: 'mtime',
    modified: file.lastModified,
    fileModified: file.lastModified,
    fm: null,
    ...reason,
    tags: [],
    headings: [0, 0, 0, 0, 0, 0],
    words: 0,
    chars: 0,
    tasksOpen: 0,
    tasksDone: 0,
    codeLangs: [],
    images: 0,
    tables: 0,
    links: [],
    termCounts: new Map(),
  };
}

export function folderOf(path: string): string {
  const lastSlash = path.lastIndexOf('/');
  return lastSlash === -1 ? '' : path.slice(0, lastSlash);
}

export function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** The endings of the files the scan reads as notes. */
export const NOTE_EXTENSION = /\.(md|markdown|mdx)$/i;

export function titleFromFileName(path: string): string {
  return fileNameOf(path).replace(NOTE_EXTENSION, '');
}

export const MAX_PARSED_FILE_BYTES = 2 * 1024 * 1024;

/** For a file over the size limit: no read, no parse. */
export function parseOversizedFile(file: FileDetails): ParsedNote {
  return createUnparsedNote(file, { oversized: true });
}

export function parseUnreadableFile(file: FileDetails, reason: string): ParsedNote {
  return createUnparsedNote(file, { readError: reason });
}
