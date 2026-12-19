import type { Dialect } from './dialect';
import type { CreatedSource } from './parsedNote';

const DEFAULT_CREATED_KEYS = ['created', 'date', 'created_at', 'published'];
const DEFAULT_MODIFIED_KEYS = ['updated', 'modified', 'last_modified'];
// `YYYY-MM-DD`, optionally followed by a time and a zone. Date.parse also accepts text such as
// `Draft 3`, which it reads as a date in 2001, so only this shape counts as a frontmatter date.
// The zone may follow a space and may omit its colon (`2026-01-05 10:00:00 +0100`), as Jekyll and Hugo write it.
const ISO_DATE_TIME =
  /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(?: ?(Z|[+-]\d{2}(?::?\d{2})?))?)?$/;
const DATE_IN_FILE_NAME = /(?<!\d)(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})(?!\d)/;
// Logseq names journal files `2026_01_05.md`, but a Logseq folder can also hold dashed names.
// The backreference keeps a mixed name such as `2026-01_05` from reading as a date.
const DATE_IN_LOGSEQ_FILE_NAME = /(?<!\d)(?<year>\d{4})(?<separator>[-_])(?<month>\d{2})\k<separator>(?<day>\d{2})(?!\d)/;

export interface DateKeys {
  createdDateKey: string;
  modifiedDateKey: string;
}

export interface CreatedDate {
  created: number;
  createdSource: CreatedSource;
}

/**
 * Frontmatter first (the mapped key, else the defaults), then a date in the file name,
 * then the file's last-modified time, which `createdSource: 'mtime'` marks unreliable.
 */
export function deriveCreated(
  fm: Record<string, unknown> | null,
  fileName: string,
  lastModified: number,
  keys: DateKeys,
  dialect: Dialect,
): CreatedDate {
  const frontmatterDate = firstDateInFrontmatter(fm, [keys.createdDateKey, ...DEFAULT_CREATED_KEYS]);
  if (frontmatterDate !== null) {
    return { created: frontmatterDate, createdSource: 'frontmatter' };
  }
  const fileNameDate = dateFromFileName(fileName, fileNamePatternFor(dialect));
  if (fileNameDate !== null) {
    return { created: fileNameDate, createdSource: 'filename' };
  }
  return { created: lastModified, createdSource: 'mtime' };
}

export function deriveModified(
  fm: Record<string, unknown> | null,
  lastModified: number,
  keys: DateKeys,
): number {
  return firstDateInFrontmatter(fm, [keys.modifiedDateKey, ...DEFAULT_MODIFIED_KEYS]) ?? lastModified;
}

/** Candidate keys that are empty (an unset mapping) are skipped; keys match without regard to letter case. */
function firstDateInFrontmatter(fm: Record<string, unknown> | null, candidateKeys: string[]): number | null {
  if (!fm) {
    return null;
  }
  const valuesByLowerKey = new Map(Object.entries(fm).map(([key, value]) => [key.toLowerCase(), value]));
  for (const candidateKey of candidateKeys) {
    if (candidateKey.trim() === '') {
      continue;
    }
    const milliseconds = toMilliseconds(valuesByLowerKey.get(candidateKey.trim().toLowerCase()));
    if (milliseconds !== null) {
      return milliseconds;
    }
  }
  return null;
}

/** Reads a date with no time as midnight UTC, and a time with no zone as UTC, so the result does not depend on the viewer's time zone. */
function toMilliseconds(value: unknown): number | null {
  if (typeof value !== 'string') {
    return null;
  }
  const match = ISO_DATE_TIME.exec(value.trim());
  if (!match) {
    return null;
  }
  const [, date, time, zone] = match;
  if (!isRealCalendarDate(date as string)) {
    return null;
  }
  const milliseconds = Date.parse(time ? `${date}T${time}${withColonOffset(zone)}` : (date as string));
  return Number.isNaN(milliseconds) ? null : milliseconds;
}

/** Date.parse wants `+01:00`, so `+0100` and `+01` are completed; a missing zone is UTC. */
function withColonOffset(zone: string | undefined): string {
  if (zone === undefined) {
    return 'Z';
  }
  const [, sign, hours, minutes] = /^([+-])(\d{2}):?(\d{2})?$/.exec(zone) ?? [];
  return sign ? `${sign}${hours}:${minutes ?? '00'}` : zone;
}

/** Date.parse reads 2026-02-31 as 2026-03-03, so a real date is one that survives the round trip. */
function isRealCalendarDate(isoDate: string): boolean {
  const midnightUtc = Date.parse(isoDate);
  return !Number.isNaN(midnightUtc) && new Date(midnightUtc).toISOString().startsWith(isoDate);
}

function fileNamePatternFor(dialect: Dialect): RegExp {
  return dialect === 'logseq' ? DATE_IN_LOGSEQ_FILE_NAME : DATE_IN_FILE_NAME;
}

function dateFromFileName(fileName: string, datePattern: RegExp): number | null {
  const match = datePattern.exec(fileName);
  if (!match) {
    return null;
  }
  const groups = match.groups as Record<'year' | 'month' | 'day', string>;
  const year = Number(groups.year);
  const month = Number(groups.month);
  const day = Number(groups.day);
  const milliseconds = Date.UTC(year, month - 1, day);
  // Date.UTC rolls 2026-02-31 over to March and 2026-13-05 into the next year, so a round trip tells a real date from a look-alike.
  const roundTrip = new Date(milliseconds);
  const isRealDate =
    roundTrip.getUTCFullYear() === year && roundTrip.getUTCMonth() === month - 1 && roundTrip.getUTCDate() === day;
  return isRealDate ? milliseconds : null;
}
