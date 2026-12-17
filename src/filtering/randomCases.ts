import { createUnparsedNote, folderOf, type CreatedSource, type ParsedNote, type TitleSource } from '../parsing/parsedNote';
import type { FilterState, FrontmatterCondition } from './filterState';

/**
 * Seeded random notes and filters for the property tests. The pools are small on purpose,
 * so random filters hit real values often, and skewed, so some values are held by under
 * one note in 32 (stored as arrays) and others by many (stored as bitsets).
 */

/** Mulberry32: a small seeded generator returning numbers in [0, 1), so a failing case can be replayed. */
export function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

type Random = () => number;

/** Earlier items come up far more often than later ones. */
function pickSkewed<Item>(pool: readonly Item[], random: Random): Item {
  return pool[Math.floor(random() ** 3 * pool.length)] as Item;
}

function pickSome<Item>(pool: readonly Item[], random: Random, maxCount: number): Item[] {
  return Array.from({ length: Math.floor(random() * (maxCount + 1)) }, () => pickSkewed(pool, random));
}

const FOLDERS = ['Projects', '', 'Daily', 'Daily/Archive', 'Daily notes', 'Projects/Alpha', 'Projects/Alpha/Old'];
const TAGS = ['project', 'idea', 'Project', 'meeting', 'todo', 'Nested/Tag', 'rare'];
const TERMS = ['the', 'alpha', 'beta', 'gamma', '日本語', 'delta', 'rare'];
const STATUSES: unknown[] = ['draft', 'done', 'Draft', null, true, 1, '1', NaN, ''];
const DAYS = ['2025-01-01', '2025-06-15', '2025-12-31', '2026-01-01', '2026-03-10', '2026-07-04'];
const CREATED_SOURCES: CreatedSource[] = ['frontmatter', 'mtime', 'filename'];
const TITLE_SOURCES: TitleSource[] = ['h1', 'frontmatter', 'filename'];
const FIRST_MS = Date.UTC(2025, 0, 1);
const SPAN_MS = 2 * 365 * 86_400_000;

function randomFrontmatter(random: Random): Record<string, unknown> | null {
  if (random() < 0.2) {
    return null;
  }
  const fm: Record<string, unknown> = {};
  if (random() < 0.7) fm.status = pickSkewed(STATUSES, random);
  if (random() < 0.5) fm.priority = random() < 0.8 ? Math.floor(random() * 6) : String(Math.floor(random() * 6));
  if (random() < 0.4) fm.due = random() < 0.9 ? pickSkewed(DAYS, random) : 20260101;
  if (random() < 0.3) fm.aliases = random() < 0.8 ? pickSome(['a', 'b', 'draft', 1], random, 3) : ['a', ['nested'], { kind: 'object' }];
  if (random() < 0.2) fm.meta = { owner: 'someone' };
  if (random() < 0.1) fm.Status = 'draft';
  return fm;
}

function randomNote(noteNumber: number, random: Random): ParsedNote {
  const folder = pickSkewed(FOLDERS, random);
  const path = folder === '' ? `note-${noteNumber}.md` : `${folder}/note-${noteNumber}.md`;
  const termCounts = new Map<string, number>();
  for (const term of pickSome(TERMS, random, 4)) {
    termCounts.set(term, (termCounts.get(term) ?? 0) + 1);
  }
  const tagsByLowerCase = new Map(pickSome(TAGS, random, 3).map((tag) => [tag.toLowerCase(), tag]));
  return {
    ...createUnparsedNote({ path, size: 0, lastModified: 0 }, {}),
    folder: folderOf(path),
    title: random() < 0.5 ? `Note ${noteNumber}` : `${pickSkewed(TERMS, random)} plan`,
    titleSource: pickSkewed(TITLE_SOURCES, random),
    created: FIRST_MS + Math.floor(random() * SPAN_MS),
    createdSource: pickSkewed(CREATED_SOURCES, random),
    modified: FIRST_MS + Math.floor(random() * SPAN_MS),
    fm: randomFrontmatter(random),
    tags: [...tagsByLowerCase.values()],
    words: pickSkewed([Math.floor(random() ** 2 * 500), 5000, 6000], random),
    termCounts,
    ...pickSkewed<Partial<ParsedNote>>([{}, { fmError: 'bad yaml' }, { oversized: true }, { readError: 'unreadable' }], random),
  };
}

/** Notes with unique paths, in shuffled order, so arrival order differs from path order. */
export function randomNotes(noteCount: number, random: Random): ParsedNote[] {
  const notes = Array.from({ length: noteCount }, (_, noteNumber) => randomNote(noteNumber, random));
  for (let index = notes.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(random() * (index + 1));
    [notes[index], notes[swapIndex]] = [notes[swapIndex] as ParsedNote, notes[index] as ParsedNote];
  }
  return notes;
}

function randomCondition(random: Random): FrontmatterCondition {
  const key = pickSkewed(['status', 'priority', 'due', 'aliases', 'meta', 'Status', 'absent'], random);
  const scalar = pickSkewed(['draft', 1, 'done', null, true, '1', NaN, 'a', 'b', 'missing value'], random);
  switch (Math.floor(random() * 6)) {
    case 0:
      return { key, op: 'eq', value: scalar };
    case 1:
      return { key, op: 'in', value: pickSome(['draft', 'done', 1, null, true, 'a', 2], random, 3) };
    case 2:
      return { key, op: 'exists' };
    case 3:
      return { key, op: 'missing' };
    case 4:
      return { key, op: 'range', value: { min: pickSkewed([1, 0, NaN, undefined], random), max: pickSkewed([3, undefined, 5], random) } };
    default:
      return { key, op: 'range', value: { min: pickSkewed(['2025-06-15', undefined, ''], random), max: pickSkewed(['2026-01-01', undefined], random) } };
  }
}

export function randomFilter(random: Random): FilterState {
  const filter: FilterState = {
    folders: pickSome([...FOLDERS, 'Daily/', '/Projects', 'Missing'], random, 2),
    tags: { mode: random() < 0.5 ? 'any' : 'all', values: pickSome([...TAGS, 'PROJECT', 'unknown'], random, 2) },
    fm: Array.from({ length: Math.floor(random() ** 2 * 3) }, () => randomCondition(random)),
    includeFileDates: random() < 0.5,
  };
  if (random() < 0.4) {
    filter.date = {
      field: random() < 0.6 ? 'created' : 'modified',
      from: pickSkewed([...DAYS, undefined, 'not a date', '2026-02-31'], random),
      to: pickSkewed([undefined, ...DAYS.slice(2)], random),
    };
  }
  if (random() < 0.3) {
    filter.words = { min: pickSkewed([undefined, 10, 100, NaN], random), max: pickSkewed([undefined, 50, 300], random) };
  }
  if (random() < 0.2) {
    filter.hygiene = pickSkewed(['stub', 'duplicate-title', 'no-frontmatter', 'invalid-frontmatter', 'long'], random);
  }
  if (random() < 0.3) {
    filter.text = pickSkewed(['alpha', 'Alpha beta', 'note 1', 'plan', '   ', '!!!', 'unknown', '日本語'], random);
  }
  return filter;
}
