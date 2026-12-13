import type { CreatedSource } from './parsedNote';

const DEFAULT_CREATED_KEYS = ['created', 'date', 'created_at', 'published'];
const DEFAULT_MODIFIED_KEYS = ['updated', 'modified', 'last_modified'];
const DATE_IN_FILE_NAME = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/;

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
): CreatedDate {
  const frontmatterDate = firstDateInFrontmatter(fm, [keys.createdDateKey, ...DEFAULT_CREATED_KEYS]);
  if (frontmatterDate !== null) {
    return { created: frontmatterDate, createdSource: 'frontmatter' };
  }
  const fileNameDate = dateFromFileName(fileName);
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

function toMilliseconds(value: unknown): number | null {
  if (typeof value !== 'string') {
    return null;
  }
  const milliseconds = Date.parse(value.trim());
  return Number.isNaN(milliseconds) ? null : milliseconds;
}

function dateFromFileName(fileName: string): number | null {
  const match = DATE_IN_FILE_NAME.exec(fileName);
  if (!match) {
    return null;
  }
  const [, year, month, day] = match.map(Number);
  const milliseconds = Date.UTC(year as number, (month as number) - 1, day);
  // Date.UTC rolls 2026-02-31 over to March and 2026-13-05 into the next year, so a round trip tells a real date from a look-alike.
  const roundTrip = new Date(milliseconds);
  const isRealDate =
    roundTrip.getUTCFullYear() === year && roundTrip.getUTCMonth() === (month as number) - 1 && roundTrip.getUTCDate() === day;
  return isRealDate ? milliseconds : null;
}
