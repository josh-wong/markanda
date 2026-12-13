import { decodeNamedCharacterReference } from 'decode-named-character-reference';
import { micromark } from 'micromark';
import type { HtmlExtension, Token } from 'micromark-util-types';
import { gfm } from 'micromark-extension-gfm';
import { math } from 'micromark-extension-math';

export interface MarkdownStructure {
  /**
   * Text nodes only, so code, HTML comments, math, link destinations, titles and bare
   * URLs are left out. Pieces that were not adjacent in the source are joined by a newline.
   */
  proseText: string;
  /** Count per heading level, h1 to h6. */
  headings: number[];
  firstHeadingOneText: string | null;
  images: number;
  tables: number;
  tasksOpen: number;
  tasksDone: number;
  codeLangs: string[];
}

export interface MarkdownOptions {
  /** `$5 and $10` reads as math when single dollars are on, so only math-heavy dialects enable it. */
  singleDollarMath: boolean;
}

interface TextPiece {
  start: number;
  end: number;
  text: string;
}

interface OffsetRange {
  start: number;
  end: number;
}

interface HeadingRange extends OffsetRange {
  level: number;
}

type SerializingContext = { sliceSerialize: (token: Token) => string };

// Containers whose text is syntax, not prose. micromark still reports it as `data`, so the
// tokens are matched by offset afterwards. Only types with no default `enter` handler are
// listed, so adding ours cannot disturb the compiler's own bookkeeping.
const NON_PROSE_CONTAINERS = [
  'codeFencedFence',
  'definitionLabel',
  'definitionDestination',
  'definitionTitle',
  'resourceDestination',
  'resourceTitle',
  'referenceString',
  'gfmFootnoteDefinitionLabelString',
  'gfmFootnoteCallString',
];

/**
 * Walks micromark's token stream. The library only exposes tokens through its HTML
 * compiler, so the handlers below record offsets and text and the HTML it builds is
 * discarded. A token's `end` is already set when its `enter` handler runs, which is
 * what lets every handler below be an `enter` handler except the text pieces.
 */
export function walkMarkdown(body: string, options: MarkdownOptions): MarkdownStructure {
  const structure: MarkdownStructure = {
    proseText: '',
    headings: [0, 0, 0, 0, 0, 0],
    firstHeadingOneText: null,
    images: 0,
    tables: 0,
    tasksOpen: 0,
    tasksDone: 0,
    codeLangs: [],
  };
  const pieces: TextPiece[] = [];
  // Code is not prose, but a heading's title keeps it: `# \`config.yaml\`` is titled config.yaml.
  const codeSpanPieces: TextPiece[] = [];
  const nonProseRanges: OffsetRange[] = [];
  const headingRanges: HeadingRange[] = [];
  let atxLevel = 1;
  // `data` tokens stop at an escape or a character reference, so the whole construct becomes one piece to keep the words around it joined.
  let openEscapeOrReference: OffsetRange = { start: 0, end: 0 };

  const nonProseEnterHandlers = Object.fromEntries(
    NON_PROSE_CONTAINERS.map((type) => [type, (token: Token) => void nonProseRanges.push(rangeOf(token))]),
  );

  // The library's handler map names only core tokens, not the GFM ones (`table`, task checks).
  const collector = {
    enter: {
      ...nonProseEnterHandlers,
      characterEscape(token: Token) {
        openEscapeOrReference = rangeOf(token);
      },
      characterReference(token: Token) {
        openEscapeOrReference = rangeOf(token);
      },
      atxHeadingSequence(token: Token) {
        atxLevel = token.end.offset - token.start.offset;
      },
      atxHeadingText(token: Token) {
        headingRanges.push({ ...rangeOf(token), level: atxLevel });
      },
      setextHeadingText(token: Token) {
        headingRanges.push({ ...rangeOf(token), level: 1 });
      },
      setextHeadingLineSequence(this: SerializingContext, token: Token) {
        const underlinesLevelOne = this.sliceSerialize(token).startsWith('=');
        (headingRanges[headingRanges.length - 1] as HeadingRange).level = underlinesLevelOne ? 1 : 2;
      },
      labelImageMarker() {
        structure.images++;
      },
      table() {
        structure.tables++;
      },
      taskListCheckValueChecked() {
        structure.tasksDone++;
      },
      taskListCheckValueUnchecked() {
        structure.tasksOpen++;
      },
      codeFencedFenceInfo(this: SerializingContext, token: Token) {
        const language = this.sliceSerialize(token).trim().split(/\s+/)[0]?.toLowerCase();
        if (language) {
          structure.codeLangs.push(language);
        }
      },
    },
    exit: {
      // The default pair buffers on enter and resumes on exit, so replacing one side alone would unbalance it.
      codeFencedFenceInfo() {},
      data(this: SerializingContext, token: Token) {
        pieces.push({ ...rangeOf(token), text: this.sliceSerialize(token) });
      },
      codeTextData(this: SerializingContext, token: Token) {
        codeSpanPieces.push({ ...rangeOf(token), text: this.sliceSerialize(token) });
      },
      characterEscapeValue(this: SerializingContext, token: Token) {
        pieces.push({ ...openEscapeOrReference, text: this.sliceSerialize(token) });
      },
      characterReferenceValue(this: SerializingContext, token: Token) {
        const marker = body[token.start.offset - 1];
        const text = decodeCharacterReference(this.sliceSerialize(token), marker);
        pieces.push({ ...openEscapeOrReference, text });
      },
    },
  } as unknown as HtmlExtension;

  micromark(body, {
    extensions: [gfm(), math({ singleDollarTextMath: options.singleDollarMath })],
    htmlExtensions: [collector],
  });

  // Definitions are compiled before the rest of the document, so the pieces are not in source order.
  pieces.sort((first, second) => first.start - second.start);
  const prosePieces = withoutRanges(pieces, mergeRanges(nonProseRanges));
  structure.proseText = joinPieces(prosePieces);
  for (const { level } of headingRanges) {
    structure.headings[level - 1] = (structure.headings[level - 1] ?? 0) + 1;
  }
  const firstHeadingOne = headingRanges.find(({ level }) => level === 1);
  if (firstHeadingOne) {
    const headingPieces = [...prosePieces, ...codeSpanPieces]
      .filter((piece) => piece.start >= firstHeadingOne.start && piece.end <= firstHeadingOne.end)
      .sort((first, second) => first.start - second.start);
    structure.firstHeadingOneText = joinPieces(headingPieces).replace(/\s+/g, ' ').trim();
  }
  return structure;
}

/**
 * `value` is what sits between `&` and `;`, and `marker` is the character before it: `#` for
 * decimal, `x` or `X` for hexadecimal, anything else for a name. An unknown name or a code
 * point that is not a character comes back as U+FFFD or as the written text, as in a browser.
 */
function decodeCharacterReference(value: string, marker: string | undefined): string {
  if (marker === '#' || marker === 'x' || marker === 'X') {
    const codePoint = Number.parseInt(value, marker === '#' ? 10 : 16);
    const isCharacter = codePoint > 0 && codePoint <= 0x10ffff && !(codePoint >= 0xd800 && codePoint <= 0xdfff);
    return isCharacter ? String.fromCodePoint(codePoint) : '\uFFFD';
  }
  return decodeNamedCharacterReference(value) || `&${value};`;
}

function rangeOf(token: Token): OffsetRange {
  return { start: token.start.offset, end: token.end.offset };
}

function mergeRanges(ranges: OffsetRange[]): OffsetRange[] {
  const merged: OffsetRange[] = [];
  for (const range of [...ranges].sort((first, second) => first.start - second.start)) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

/** Both arguments sorted by start, the ranges also merged, so one pass is enough. */
function withoutRanges(sortedPieces: TextPiece[], mergedRanges: OffsetRange[]): TextPiece[] {
  const kept: TextPiece[] = [];
  let rangeIndex = 0;
  for (const piece of sortedPieces) {
    while (mergedRanges[rangeIndex] && (mergedRanges[rangeIndex] as OffsetRange).end <= piece.start) {
      rangeIndex++;
    }
    const range = mergedRanges[rangeIndex];
    if (!range || piece.start < range.start) {
      kept.push(piece);
    }
  }
  return kept;
}

/** Pieces that touch in the source join directly; a gap (markup, a line ending) becomes a newline. */
function joinPieces(sortedPieces: TextPiece[]): string {
  const parts: string[] = [];
  let previousEnd = -1;
  for (const piece of sortedPieces) {
    parts.push(piece.start === previousEnd ? '' : '\n', piece.text);
    previousEnd = piece.end;
  }
  return parts.join('');
}
