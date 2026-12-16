import type { NoteIndex } from '../indexing/noteIndex';
import { compareStrings } from './filterState';
import type { IdSet } from './idSet';

/**
 * When file dates look copied rather than written (F9): at least `minShare` of the notes,
 * and at least `minNotes` of them, have file times within one `windowMs` window. All three
 * numbers are provisional, which is why they live together.
 */
export const COPY_DETECTOR = { minShare: 0.5, minNotes: 20, windowMs: 60_000 } as const;

/** How many notes the oldest, newest and stalest lists hold. */
export const LISTED_NOTE_LIMIT = 5;

/** Notes in one UTC month (`YYYY-MM`) or day (`YYYY-MM-DD`) by created date, split by where the date came from. */
export interface CreatedPeriodCount {
  period: string;
  /** Created dates from frontmatter or a file name. */
  reliableCount: number;
  /** Created dates that fell back to the file's last-modified time. */
  fileDateCount: number;
}

export interface ModifiedPeriodCount {
  /** `YYYY-MM` in UTC. */
  period: string;
  noteCount: number;
}

export interface DatedNote {
  path: string;
  title: string;
  timeMs: number;
}

export interface CreatedNote extends DatedNote {
  /** True when the time is a file date standing in for a created date. */
  isFileDate: boolean;
}

/** The largest group of notes whose file times sit within one `COPY_DETECTOR.windowMs` window. */
export interface SharedFileTime {
  noteCount: number;
  firstMs: number;
  lastMs: number;
}

export interface TimeSummary {
  noteCount: number;
  reliableCreatedCount: number;
  /** Ascending, and only periods holding at least one note. */
  createdByMonth: CreatedPeriodCount[];
  createdByDay: CreatedPeriodCount[];
  modifiedByMonth: ModifiedPeriodCount[];
  /** Earliest created first, from reliable dates only and from all dates, so the file-dates toggle needs no new aggregate. */
  oldest: { reliable: CreatedNote[]; withFileDates: CreatedNote[] };
  /** Latest created first, split like `oldest`. */
  newest: { reliable: CreatedNote[]; withFileDates: CreatedNote[] };
  /** Least recently modified first. */
  stalest: DatedNote[];
  /** Null unless the group meets every `COPY_DETECTOR` threshold. */
  sharedFileTime: SharedFileTime | null;
}

/**
 * Created and modified dates of the matching notes, bucketed by UTC month and day to match
 * the date filter, which reads its bounds in UTC. Returns zero counts and empty lists for no notes.
 */
export function summarizeTime(index: NoteIndex, ids: IdSet): TimeSummary {
  const createdByMonth = new Map<string, CreatedPeriodCount>();
  const createdByDay = new Map<string, CreatedPeriodCount>();
  const modifiedByMonth = new Map<string, number>();
  const byCreated: CreatedNote[] = [];
  const byModified: DatedNote[] = [];
  const fileTimesMs: number[] = [];
  let reliableCreatedCount = 0;

  ids.forEach((id) => {
    const note = index.notes[id];
    if (!note) {
      return;
    }
    const isFileDate = note.createdSource === 'mtime';
    if (!isFileDate) {
      reliableCreatedCount++;
    }
    const createdDay = utcDayOf(note.created);
    if (createdDay !== null) {
      countCreated(createdByMonth, createdDay.slice(0, 7), isFileDate);
      countCreated(createdByDay, createdDay, isFileDate);
      byCreated.push({ path: note.path, title: note.title, timeMs: note.created, isFileDate });
    }
    const modifiedDay = utcDayOf(note.modified);
    if (modifiedDay !== null) {
      const month = modifiedDay.slice(0, 7);
      modifiedByMonth.set(month, (modifiedByMonth.get(month) ?? 0) + 1);
      byModified.push({ path: note.path, title: note.title, timeMs: note.modified });
    }
    if (Number.isFinite(note.fileModified)) {
      fileTimesMs.push(note.fileModified);
    }
  });

  // Sort is stable and ids arrive in path order, so equal times stay in path order.
  byCreated.sort((first, second) => first.timeMs - second.timeMs);
  byModified.sort((first, second) => first.timeMs - second.timeMs);
  const reliableByCreated = byCreated.filter((note) => !note.isFileDate);
  fileTimesMs.sort((first, second) => first - second);

  return {
    noteCount: ids.size,
    reliableCreatedCount,
    createdByMonth: sortedByPeriod(createdByMonth),
    createdByDay: sortedByPeriod(createdByDay),
    modifiedByMonth: [...modifiedByMonth]
      .map(([period, noteCount]) => ({ period, noteCount }))
      .sort((first, second) => compareStrings(first.period, second.period)),
    oldest: {
      reliable: reliableByCreated.slice(0, LISTED_NOTE_LIMIT),
      withFileDates: byCreated.slice(0, LISTED_NOTE_LIMIT),
    },
    newest: {
      reliable: latestFirst(reliableByCreated),
      withFileDates: latestFirst(byCreated),
    },
    stalest: byModified.slice(0, LISTED_NOTE_LIMIT),
    sharedFileTime: findSharedFileTime(fileTimesMs, ids.size),
  };
}

/**
 * The largest group of times within `COPY_DETECTOR.windowMs` of its first, or null when that
 * group holds fewer than `COPY_DETECTOR.minNotes` times or less than `minShare` of `noteCount`.
 * Expects ascending times. Returns null for no times. Ties go to the earliest group.
 */
export function findSharedFileTime(ascendingTimesMs: readonly number[], noteCount: number): SharedFileTime | null {
  let bestStart = 0;
  let bestCount = 0;
  let start = 0;
  for (let end = 0; end < ascendingTimesMs.length; end++) {
    while (ascendingTimesMs[end]! - ascendingTimesMs[start]! > COPY_DETECTOR.windowMs) {
      start++;
    }
    const count = end - start + 1;
    if (count > bestCount) {
      bestStart = start;
      bestCount = count;
    }
  }
  const isCopyLike = bestCount >= COPY_DETECTOR.minNotes && bestCount >= COPY_DETECTOR.minShare * noteCount;
  if (!isCopyLike) {
    return null;
  }
  return { noteCount: bestCount, firstMs: ascendingTimesMs[bestStart]!, lastMs: ascendingTimesMs[bestStart + bestCount - 1]! };
}

/** `YYYY-MM-DD` in UTC, or null for a time outside the four-digit years a period key can hold. */
function utcDayOf(timeMs: number): string | null {
  if (!Number.isFinite(timeMs)) {
    return null;
  }
  const date = new Date(timeMs);
  const year = date.getUTCFullYear();
  if (Number.isNaN(year) || year < 0 || year > 9999) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

function countCreated(counts: Map<string, CreatedPeriodCount>, period: string, isFileDate: boolean): void {
  const entry = counts.get(period) ?? { period, reliableCount: 0, fileDateCount: 0 };
  if (isFileDate) {
    entry.fileDateCount++;
  } else {
    entry.reliableCount++;
  }
  counts.set(period, entry);
}

function sortedByPeriod(counts: Map<string, CreatedPeriodCount>): CreatedPeriodCount[] {
  // Four-digit years make code-unit order date order.
  return [...counts.values()].sort((first, second) => compareStrings(first.period, second.period));
}

/** The last `LISTED_NOTE_LIMIT` notes of an ascending list, latest first. */
function latestFirst(ascending: readonly CreatedNote[]): CreatedNote[] {
  return ascending.slice(-LISTED_NOTE_LIMIT).reverse();
}
