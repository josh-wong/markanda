import { decodeNamedCharacterReference } from 'decode-named-character-reference';
import { micromark } from 'micromark';
import type { HtmlExtension, Token } from 'micromark-util-types';
import { gfm } from 'micromark-extension-gfm';
import { math } from 'micromark-extension-math';
import { mdxjs } from 'micromark-extension-mdxjs';
import { blankUnsupportedMdx } from './mdxSyntax';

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
  /**
   * Destinations of Markdown links, link reference definitions and autolinks, as written
   * between the brackets. Images are left out. Fragments and schemes are still attached.
   * A definition counts whether or not any text references it, because reference links
   * carry no destination of their own.
   */
  linkDestinations: string[];
  /** Where each of `linkDestinations` starts in the body, in the same order. */
  linkDestinationStarts: number[];
  /** Offsets of code block lines and code span text, where `%%` and other syntax is literal. */
  codeRanges: { start: number; end: number }[];
}

export interface MarkdownOptions {
  /** `$5 and $10` reads as math when single dollars are on, so only math-heavy dialects enable it. */
  singleDollarMath: boolean;
  /** Reads JSX, `import`, `export` and `{expressions}` as syntax. The code is parsed, never run. */
  mdx?: boolean;
}

interface TextPiece {
  start: number;
  end: number;
  text: string;
  /** An escaped or referenced `#`, which must not start a tag with the word that follows. */
  isLiteralHash?: true;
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

/** With `mdx` set, a body that is not valid MDX is read as plain Markdown, so this never throws on MDX errors. */
export function walkMarkdown(body: string, options: MarkdownOptions): MarkdownStructure {
  if (options.mdx) {
    try {
      return walkTokens(blankUnsupportedMdx(body), options);
    } catch {
      // The MDX parser rejects a whole file over one stray `<` or `{`, and counting it as Markdown beats dropping it.
      return walkTokens(body, { ...options, mdx: false });
    }
  }
  return walkTokens(body, options);
}

/**
 * Walks micromark's token stream. The library only exposes tokens through its HTML
 * compiler, so the handlers below record offsets and text and the HTML it builds is
 * discarded. A token's `end` is already set when its `enter` handler runs, which is
 * what lets every handler below be an `enter` handler except the text pieces.
 */
function walkTokens(body: string, options: MarkdownOptions): MarkdownStructure {
  const structure: MarkdownStructure = {
    proseText: '',
    headings: [0, 0, 0, 0, 0, 0],
    firstHeadingOneText: null,
    images: 0,
    tables: 0,
    tasksOpen: 0,
    tasksDone: 0,
    codeLangs: [],
    linkDestinations: [],
    linkDestinationStarts: [],
    codeRanges: [],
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
  const destinationRanges: OffsetRange[] = [];
  // A definition says nothing about how it is used, so the labels that references use are collected to decide afterwards.
  const definitions: { label: string; range: OffsetRange }[] = [];
  const labelTexts: OffsetRange[] = [];
  const referenceStrings = new Map<number, OffsetRange>();
  const imageMarkerOffsets = new Set<number>();
  let definitionLabel = '';
  const recordDestination = (token: Token) => {
    nonProseRanges.push(rangeOf(token));
    if (token.type === 'definitionDestination') {
      definitions.push({ label: definitionLabel, range: rangeOf(token) });
    } else if (!isImageDestination(body, token.start.offset)) {
      destinationRanges.push(rangeOf(token));
    }
  };
  const recordAutolink = (token: Token) => void destinationRanges.push(rangeOf(token));

  // The library's handler map names only core tokens, not the GFM ones (`table`, task checks).
  const collector = {
    enter: {
      ...nonProseEnterHandlers,
      // `definitionLabelString` has a default `enter` handler, so the bracketed `definitionLabel` is used and its brackets cut off.
      definitionLabel(token: Token) {
        nonProseRanges.push(rangeOf(token));
        definitionLabel = normalizeLabel(body.slice(token.start.offset + 1, token.end.offset - 1));
      },
      labelText(token: Token) {
        labelTexts.push(rangeOf(token));
      },
      referenceString(token: Token) {
        nonProseRanges.push(rangeOf(token));
        referenceStrings.set(token.start.offset, rangeOf(token));
      },
      definitionDestination: recordDestination,
      resourceDestination: recordDestination,
      autolinkProtocol: recordAutolink,
      literalAutolinkHttp: recordAutolink,
      literalAutolinkWww: recordAutolink,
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
      labelImageMarker(token: Token) {
        structure.images++;
        imageMarkerOffsets.add(token.start.offset);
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
      codeFlowValue(token: Token) {
        structure.codeRanges.push(rangeOf(token));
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
        structure.codeRanges.push(rangeOf(token));
        codeSpanPieces.push({ ...rangeOf(token), text: this.sliceSerialize(token) });
      },
      characterEscapeValue(this: SerializingContext, token: Token) {
        const text = this.sliceSerialize(token);
        pieces.push({ ...openEscapeOrReference, text, ...(text === '#' && { isLiteralHash: true as const }) });
      },
      characterReferenceValue(this: SerializingContext, token: Token) {
        const marker = body[token.start.offset - 1];
        const text = decodeCharacterReference(this.sliceSerialize(token), marker);
        pieces.push({ ...openEscapeOrReference, text, ...(text === '#' && { isLiteralHash: true as const }) });
      },
    },
  } as unknown as HtmlExtension;

  micromark(body, {
    extensions: [
      gfm(),
      math({ singleDollarTextMath: options.singleDollarMath }),
      ...(options.mdx ? [mdxjs()] : []),
    ],
    htmlExtensions: [collector],
  });

  const { imageLabels, linkLabels } = labelsReferenced(body, labelTexts, referenceStrings, imageMarkerOffsets);
  for (const { label, range } of definitions) {
    // A definition nothing references stays, since someone wrote that link; one only images use is a picture, not a link.
    if (linkLabels.has(label) || !imageLabels.has(label)) {
      destinationRanges.push(range);
    }
  }
  // Definitions are compiled before the rest of the document, so the pieces are not in source order.
  destinationRanges.sort((first, second) => first.start - second.start);
  structure.linkDestinations = destinationRanges.map(({ start, end }) => body.slice(start, end));
  structure.linkDestinationStarts = destinationRanges.map(({ start }) => start);
  pieces.sort((first, second) => first.start - second.start);
  const prosePieces = withoutRanges(pieces, mergeRanges(nonProseRanges));
  structure.proseText = joinPieces(prosePieces, body, { splitAfterLiteralHash: true });
  for (const { level } of headingRanges) {
    structure.headings[level - 1] = (structure.headings[level - 1] ?? 0) + 1;
  }
  const firstHeadingOne = headingRanges.find(({ level }) => level === 1);
  if (firstHeadingOne) {
    const headingPieces = [...prosePieces, ...codeSpanPieces]
      .filter((piece) => piece.start >= firstHeadingOne.start && piece.end <= firstHeadingOne.end)
      .sort((first, second) => first.start - second.start);
    structure.firstHeadingOneText = joinPieces(headingPieces, body).replace(/\s+/g, ' ').trim();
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

/** Reference labels match ignoring case and runs of white space. */
function normalizeLabel(label: string): string {
  return label.replace(/[\t\n\r ]+/g, ' ').trim().toLowerCase();
}

/**
 * The labels that `![alt][label]`, `![label][]` and `![label]` use, and the labels that the same
 * three forms of a link use. `labelTexts` holds the bracketed text of every resolved reference or
 * resource, so an image is one whose text starts right after its `![`; one with `(` after it is an
 * inline resource and has no label.
 */
function labelsReferenced(
  body: string,
  labelTexts: readonly OffsetRange[],
  referenceStrings: ReadonlyMap<number, OffsetRange>,
  imageMarkerOffsets: ReadonlySet<number>,
): { imageLabels: Set<string>; linkLabels: Set<string> } {
  const imageLabels = new Set<string>();
  const linkLabels = new Set<string>();
  for (const text of labelTexts) {
    if (body[text.end + 1] === '(') {
      continue;
    }
    // `[` after the closing `]` starts a full or collapsed reference; `[]` has no string, so the text is the label.
    const reference = body[text.end + 1] === '[' ? referenceStrings.get(text.end + 2) : undefined;
    const range = reference ?? text;
    const label = normalizeLabel(body.slice(range.start, range.end));
    (imageMarkerOffsets.has(text.start - 2) ? imageLabels : linkLabels).add(label);
  }
  return { imageLabels, linkLabels };
}

/**
 * True for the `(url)` of `![alt](url)`: it walks back from the destination over the `(` and the
 * balanced `[...]` and looks for the `!`. A reference definition has no `(`, so it is never an image.
 */
function isImageDestination(body: string, destinationStart: number): boolean {
  let position = destinationStart - 1;
  while (position >= 0 && /\s/.test(body[position] as string)) {
    position--;
  }
  if (body[position] !== '(' || body[position - 1] !== ']') {
    return false;
  }
  let depth = 0;
  for (position -= 1; position >= 0; position--) {
    if (body[position - 1] === '\\') {
      continue;
    }
    if (body[position] === ']') {
      depth++;
    } else if (body[position] === '[' && --depth === 0) {
      return body[position - 1] === '!';
    }
  }
  return false;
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

// Emphasis, strikethrough and code-span markers sit inside a word without ending it: `**bold**ed`, `un*frigging*believable`.
const WORD_INTERNAL_MARKUP = /^[*_~`]+$/;

// The source between a link's text and its neighbours: `[` before the text, `](url "title")` or `][ref]` after it. A destination may hold one level of parentheses, as in a Wikipedia address.
// A link sits in the middle of a sentence, so it separates words without ending the line.
const LINK_PUNCTUATION = /^(?:\[|\](?:\((?:[^\n()]|\([^\n()]*\))*\)|\[[^\n\]]*\])\[?)$/;

/** A link's own punctuation lets a phrase run on; any other gap ends the line. */
function separatorAcross(gap: string): string {
  return LINK_PUNCTUATION.test(gap) ? ' ' : '\n';
}

/**
 * Pieces that touch in the source, or that only emphasis or code-span markers separate, join
 * directly; a link's punctuation becomes a space; any other gap (a line ending, a heading marker)
 * becomes a newline. With
 * `splitAfterLiteralHash`, an escaped `#` is followed by a newline so that `\#word` is not read as a tag.
 */
function joinPieces(
  sortedPieces: TextPiece[],
  body: string,
  { splitAfterLiteralHash = false } = {},
): string {
  const parts: string[] = [];
  let previousEnd = -1;
  let previousWasLiteralHash = false;
  for (const piece of sortedPieces) {
    const isContinuation =
      previousEnd !== -1 &&
      !(splitAfterLiteralHash && previousWasLiteralHash) &&
      (piece.start === previousEnd || WORD_INTERNAL_MARKUP.test(body.slice(previousEnd, piece.start)));
    const gap = previousEnd === -1 ? '' : body.slice(previousEnd, piece.start);
    const separator = isContinuation ? '' : separatorAcross(gap);
    parts.push(separator, piece.text);
    previousEnd = piece.end;
    previousWasLiteralHash = piece.isLiteralHash === true;
  }
  return parts.join('');
}
