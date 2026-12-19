import { deriveCreated, deriveModified } from './dates';
import type { Dialect } from './dialect';
import { parseJsonFrontmatter, parseTomlFrontmatter, parseYamlFrontmatter, splitFrontmatter, type ParsedFrontmatter } from './frontmatter';
import { splitLogseqProperties } from './logseqProperties';
import { dedupeLinks, extractWikilinks, linkFromDestination, type NoteLink } from './links';
import { walkMarkdown, type MarkdownStructure } from './markdownStructure';
import {
  createUnparsedNote,
  fileNameOf,
  folderOf,
  titleFromFileName,
  type FileDetails,
  type ParsedNote,
} from './parsedNote';
import { dedupeTags, extractInlineTags, tagsFromFrontmatter, wikilinksToDisplayText } from './tags';
import { countPhrases, countWords } from './words';

export const MAX_PARSED_FILE_BYTES = 2 * 1024 * 1024;

/**
 * Part of the cache's parse settings key. Raise it whenever a parser change alters the records it
 * returns for the same file, so every cached record is parsed again. A change to the shape of the
 * record needs a cache schema bump instead.
 */
export const PARSER_VERSION = 3;

export interface ParseOptions {
  dialect: Dialect;
  /** Frontmatter keys that hold tags, compared without regard to letter case. */
  tagKeys: string[];
  /** Frontmatter keys that mean created and modified; '' falls back to the defaults. */
  createdDateKey: string;
  modifiedDateKey: string;
  /** Also count 2 and 3 word phrases. Left out of the cache's settings key, since phrases are never cached. */
  collectPhrases?: boolean;
}

const OBSIDIAN_COMMENT = /%%[\s\S]*?%%/g;
const OBSIDIAN_CALLOUT_MARKER = /\[![\w-]+\][+-]?/g;

/** For a file over the size limit: no read, no parse. */
export function parseOversizedFile(file: FileDetails): ParsedNote {
  return createUnparsedNote(file, { oversized: true });
}

export function parseUnreadableFile(file: FileDetails, reason: string): ParsedNote {
  return createUnparsedNote(file, { readError: reason });
}

/** Frontmatter title first, then the first H1, then the file name. */
function deriveTitle(
  frontmatterTitle: unknown,
  firstHeadingOneText: string | null,
  path: string,
): Pick<ParsedNote, 'title' | 'titleSource'> {
  if (typeof frontmatterTitle === 'string' && frontmatterTitle.trim() !== '') {
    return { title: frontmatterTitle.trim(), titleSource: 'frontmatter' };
  }
  if (firstHeadingOneText) {
    return { title: firstHeadingOneText, titleSource: 'h1' };
  }
  return { title: titleFromFileName(path), titleSource: 'filename' };
}

/**
 * Parses decoded file text into one record. Never throws on odd content: a YAML error
 * lands in `fmError` and the body is still counted. Empty text gives a record of zeros.
 */
export function parseNoteText(rawText: string, file: FileDetails, options: ParseOptions): ParsedNote {
  const text = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const { body, ...frontmatter } = readFrontmatter(text, options);

  const structure = walkMarkdown(body, { singleDollarMath: options.dialect === 'obsidian' });
  const proseText = options.dialect === 'obsidian' ? withoutObsidianSyntax(structure.proseText) : structure.proseText;
  const readableText = wikilinksToDisplayText(proseText);
  const { words, chars, termCounts } = countWords(readableText);

  const fileName = fileNameOf(file.path);
  const title = deriveTitle(frontmatter.fm?.title, structure.firstHeadingOneText, file.path);
  const created = deriveCreated(frontmatter.fm, fileName, file.lastModified, options, options.dialect);

  return {
    path: file.path,
    folder: folderOf(file.path),
    ...title,
    size: file.size,
    ...created,
    modified: deriveModified(frontmatter.fm, file.lastModified, options),
    fileModified: file.lastModified,
    fm: frontmatter.fm,
    ...(frontmatter.error === undefined ? {} : { fmError: frontmatter.error }),
    tags: dedupeTags([...tagsFromFrontmatter(frontmatter.fm, options.tagKeys), ...extractInlineTags(proseText)]),
    headings: structure.headings,
    words,
    chars,
    tasksOpen: structure.tasksOpen,
    tasksDone: structure.tasksDone,
    codeLangs: structure.codeLangs,
    images: structure.images,
    tables: structure.tables,
    links: dedupeLinks([
      ...extractWikilinks(proseText),
      ...markdownLinksOf(options.dialect === 'obsidian' ? destinationsOutsideComments(structure, body) : structure.linkDestinations),
    ]),
    termCounts,
    ...(options.collectPhrases ? { phraseCounts: countPhrases(readableText) } : {}),
  };
}

/** The first block's `key:: value` lines count as frontmatter only in a Logseq folder, where Markdown has no fence for it. */
function readFrontmatter(text: string, options: ParseOptions): ParsedFrontmatter & { body: string } {
  const split = splitFrontmatter(text);
  switch (split.kind) {
    case 'yaml':
      return { ...parseYamlFrontmatter(split.yamlSource), body: split.body };
    case 'toml':
      return { ...parseTomlFrontmatter(split.tomlSource), body: split.body };
    case 'json':
      return { ...parseJsonFrontmatter(split.jsonSource), body: split.body };
    case 'none': {
      const properties = options.dialect === 'logseq' ? splitLogseqProperties(text, [...options.tagKeys, 'alias', 'aliases']) : null;
      return properties ?? { fm: null, body: split.body };
    }
  }
}

/** Turns link destinations into links, leaving out those that are not links; empty input gives no links. */
function markdownLinksOf(destinations: string[]): NoteLink[] {
  return destinations.flatMap((destination) => linkFromDestination(destination) ?? []);
}

/** A link inside `%%...%%` is hidden from readers like the rest of the comment, so it is not a link. */
function destinationsOutsideComments(
  structure: Pick<MarkdownStructure, 'linkDestinations' | 'linkDestinationStarts' | 'codeRanges'>,
  body: string,
): string[] {
  // Blanked with same-length spaces so offsets still line up, and a `%%` in code opens no comment.
  let bodyWithoutCode = body;
  for (const { start, end } of structure.codeRanges) {
    bodyWithoutCode = bodyWithoutCode.slice(0, start) + ' '.repeat(end - start) + bodyWithoutCode.slice(end);
  }
  const commentRanges = [...bodyWithoutCode.matchAll(OBSIDIAN_COMMENT)].map((match) => [match.index, match.index + match[0].length] as const);
  return structure.linkDestinations.filter((_, position) => {
    const start = structure.linkDestinationStarts[position] ?? 0;
    return !commentRanges.some(([commentStart, commentEnd]) => start >= commentStart && start < commentEnd);
  });
}

/** Obsidian comments hide text from readers, and callout markers are syntax, so neither counts. */
function withoutObsidianSyntax(proseText: string): string {
  return proseText.replace(OBSIDIAN_COMMENT, ' ').replace(OBSIDIAN_CALLOUT_MARKER, ' ');
}
