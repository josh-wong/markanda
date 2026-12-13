import { scalarKey, scalarsOf } from '../indexing/frontmatterValues';
import type { NoteIndex } from '../indexing/noteIndex';
import { compareStrings } from './filterState';
import type { IdSet } from './idSet';

export type FrontmatterType = 'string' | 'number' | 'boolean' | 'date' | 'list' | 'object' | 'mixed' | 'empty';

export interface DateFormatCount {
  /** A plain-language name for the format, such as 'YYYY-MM-DD'. */
  label: string;
  noteCount: number;
}

export interface FrontmatterKeyStats {
  key: string;
  /** Matching notes whose frontmatter has the key, null value included. */
  noteCount: number;
  /** 'empty' when every value is null; 'mixed' when the values are of more than one type. */
  type: FrontmatterType;
  /** Different scalar values across the notes, a list's items counted singly. 0 for an object or an all-empty key. */
  distinctValueCount: number;
  /** Formats of the date-like text values, most used first. Holds two or more entries when the key mixes formats. */
  dateFormats: DateFormatCount[];
}

export interface FrontmatterSummary {
  /** Most used key first, then by key. */
  keys: FrontmatterKeyStats[];
  /** Keys that differ only by letter case or a trailing 's', each group most used key first. Groups of one are left out. */
  variantGroups: string[][];
}

const MONTH_NAMES = [
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
];

function isMonthName(word: string): boolean {
  const lowerWord = word.toLowerCase().replace(/\.$/, '');
  return lowerWord.length >= 3 && MONTH_NAMES.some((month) => month.startsWith(lowerWord));
}

function isDayAndMonth(day: number, month: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

/** The shapes of date text a note author might write. A value matches the first format whose pattern and check fit. */
const DATE_FORMATS: readonly { label: string; pattern: RegExp; isValid: (match: RegExpMatchArray) => boolean }[] = [
  {
    label: 'YYYY-MM-DD',
    pattern: /^\d{4}-(\d{2})-(\d{2})$/,
    isValid: ([, month, day]) => isDayAndMonth(Number(day), Number(month)),
  },
  {
    label: 'YYYY-MM-DD with a time',
    pattern: /^\d{4}-(\d{2})-(\d{2})[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s?(?:Z|[+-]\d{2}:?\d{2})?$/,
    isValid: ([, month, day]) => isDayAndMonth(Number(day), Number(month)),
  },
  {
    label: 'YYYY/MM/DD',
    pattern: /^\d{4}\/(\d{1,2})\/(\d{1,2})$/,
    isValid: ([, month, day]) => isDayAndMonth(Number(day), Number(month)),
  },
  {
    label: 'DD/MM/YYYY or MM/DD/YYYY',
    pattern: /^(\d{1,2})[/.](\d{1,2})[/.]\d{4}$/,
    // Either order is allowed, so one number must be a possible month and the other a possible day.
    isValid: ([, first, second]) => isDayAndMonth(Number(first), Number(second)) || isDayAndMonth(Number(second), Number(first)),
  },
  {
    label: 'a written month, such as 5 March 2026',
    pattern: /^(?:(\d{1,2}) ([A-Za-z]{3,9}\.?),? \d{4}|([A-Za-z]{3,9}\.?) (\d{1,2}),? \d{4})$/,
    isValid: ([, dayFirst, monthSecond, monthFirst, dayLast]) =>
      Number(dayFirst ?? dayLast) >= 1 && Number(dayFirst ?? dayLast) <= 31 && isMonthName(monthSecond ?? monthFirst ?? ''),
  },
];

/** The name of the date format the text is written in, or null for text that is not a date. */
export function dateFormatOf(text: string): string | null {
  const trimmed = text.trim();
  for (const { label, pattern, isValid } of DATE_FORMATS) {
    const match = trimmed.match(pattern);
    if (match && isValid(match)) {
      return label;
    }
  }
  return null;
}

/** The type of one value, or null for a null value, which says nothing about the key's type. */
function typeOfValue(value: unknown): Exclude<FrontmatterType, 'mixed' | 'empty'> | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (Array.isArray(value)) {
    return 'list';
  }
  if (typeof value === 'string') {
    return dateFormatOf(value) === null ? 'string' : 'date';
  }
  if (typeof value === 'number') {
    return 'number';
  }
  return typeof value === 'boolean' ? 'boolean' : 'object';
}

class KeyAccumulator {
  noteCount = 0;
  readonly types = new Set<string>();
  readonly distinctValueKeys = new Set<string>();
  readonly noteCountsByDateFormat = new Map<string, number>();

  add(value: unknown): void {
    this.noteCount++;
    const type = typeOfValue(value);
    if (type !== null) {
      this.types.add(type);
    }
    for (const scalar of scalarsOf(value)) {
      this.distinctValueKeys.add(scalarKey(scalar));
    }
    if (typeof value === 'string') {
      const format = dateFormatOf(value);
      if (format !== null) {
        this.noteCountsByDateFormat.set(format, (this.noteCountsByDateFormat.get(format) ?? 0) + 1);
      }
    }
  }

  toStats(key: string): FrontmatterKeyStats {
    const types = new Set(this.types);
    // Text that happens to look like a date, such as a title, does not make the key mixed.
    if (types.has('string')) {
      types.delete('date');
    }
    const [onlyType] = types;
    return {
      key,
      noteCount: this.noteCount,
      type: types.size === 0 ? 'empty' : types.size === 1 ? (onlyType as FrontmatterType) : 'mixed',
      distinctValueCount: this.distinctValueKeys.size,
      dateFormats: [...this.noteCountsByDateFormat]
        .map(([label, noteCount]) => ({ label, noteCount }))
        .sort((first, second) => second.noteCount - first.noteCount || compareStrings(first.label, second.label)),
    };
  }
}

/** Endings where a final 's' belongs to the word, as in `status` and `class`, so it is not a plural. */
const NON_PLURAL_ENDINGS = ['ss', 'us', 'is'];

/** `Tag`, `tag` and `tags` share a spelling, so they read as one field written three ways. */
function variantSpelling(key: string): string {
  const lowerKey = key.toLowerCase();
  const isPlural = lowerKey.length > 1 && lowerKey.endsWith('s') && !NON_PLURAL_ENDINGS.some((ending) => lowerKey.endsWith(ending));
  return isPlural ? lowerKey.slice(0, -1) : lowerKey;
}

function groupVariantKeys(keys: readonly FrontmatterKeyStats[]): string[][] {
  const keysBySpelling = new Map<string, string[]>();
  for (const { key } of keys) {
    const spelling = variantSpelling(key);
    keysBySpelling.set(spelling, [...(keysBySpelling.get(spelling) ?? []), key]);
  }
  return [...keysBySpelling.values()].filter((group) => group.length > 1);
}

/** Per-key statistics over the matching notes. Returns no keys and no groups when no note has frontmatter. */
export function summarizeFrontmatter(index: NoteIndex, ids: IdSet): FrontmatterSummary {
  const accumulators = new Map<string, KeyAccumulator>();
  ids.forEach((id) => {
    for (const [key, value] of Object.entries(index.notes[id]?.fm ?? {})) {
      let accumulator = accumulators.get(key);
      if (!accumulator) {
        accumulator = new KeyAccumulator();
        accumulators.set(key, accumulator);
      }
      accumulator.add(value);
    }
  });
  const keys = [...accumulators]
    .map(([key, accumulator]) => accumulator.toStats(key))
    .sort((first, second) => second.noteCount - first.noteCount || compareStrings(first.key, second.key));
  return { keys, variantGroups: groupVariantKeys(keys) };
}

/** Distinct values must cover at least this share of the notes for a key to count as one value per note. */
const MOSTLY_UNIQUE_SHARE = 0.9;
/** Below this many notes a short list of values is more useful than a claim about uniqueness. */
const MOSTLY_UNIQUE_MIN_NOTES = 10;

/**
 * True for a key such as `title`, where listing every value would repeat the note list.
 * Always false for a list or mixed key, whose distinct items may be counted singly and so cannot be compared with the note count.
 */
export function hasMostlyUniqueValues({ type, noteCount, distinctValueCount }: FrontmatterKeyStats): boolean {
  return type !== 'list' && type !== 'mixed' && noteCount >= MOSTLY_UNIQUE_MIN_NOTES && distinctValueCount >= noteCount * MOSTLY_UNIQUE_SHARE;
}
