import type { NoteRecord } from '../indexing/noteIndex';

/** A note with fewer words than this is a stub; a note with none is empty. */
export const STUB_BELOW_WORDS = 30;
/** A note with at least this many words is flagged as very long. */
export const LONG_FROM_WORDS = 5000;

export const HYGIENE_FLAGS = ['stub', 'long', 'duplicate-title', 'no-frontmatter', 'invalid-frontmatter'] as const;

export type HygieneFlag = (typeof HYGIENE_FLAGS)[number];

export const HYGIENE_LABELS: Record<HygieneFlag, string> = {
  stub: 'Empty or stub notes',
  long: 'Very long notes',
  'duplicate-title': 'Duplicate titles',
  'no-frontmatter': 'Notes without frontmatter',
  'invalid-frontmatter': 'Notes with invalid frontmatter',
};

/** Unread notes are stored with zero counts and no frontmatter, which says nothing about their content. */
function wasRead(note: NoteRecord): boolean {
  return !note.oversized && note.readError === undefined;
}

/** Two titles are duplicates when this matches. Blank titles all normalise to '' and so count as duplicates. */
export function normalizedTitle(title: string): string {
  return title.trim().toLowerCase();
}

/**
 * Ids, ascending, of the notes with the flag. Unread notes never carry a flag except a
 * duplicate title, which needs no content. A TOML or JSON block counts as frontmatter, so
 * it is neither missing nor invalid. Empty for an empty list.
 */
export function idsWithHygieneFlag(notes: readonly NoteRecord[], flag: HygieneFlag): number[] {
  if (flag === 'duplicate-title') {
    return idsWithDuplicateTitle(notes);
  }
  return notes.filter((note) => wasRead(note) && hasFlag(note, flag)).map((note) => note.id);
}

function hasFlag(note: NoteRecord, flag: Exclude<HygieneFlag, 'duplicate-title'>): boolean {
  switch (flag) {
    case 'stub':
      return note.words < STUB_BELOW_WORDS;
    case 'long':
      return note.words >= LONG_FROM_WORDS;
    case 'no-frontmatter':
      return note.fm === null && note.fmError === undefined && note.fmUnsupported === undefined;
    case 'invalid-frontmatter':
      return note.fmError !== undefined;
  }
}

/** Titles compare without regard to letter case or surrounding space. */
function idsWithDuplicateTitle(notes: readonly NoteRecord[]): number[] {
  const noteCountByTitle = new Map<string, number>();
  for (const note of notes) {
    const title = normalizedTitle(note.title);
    noteCountByTitle.set(title, (noteCountByTitle.get(title) ?? 0) + 1);
  }
  return notes.filter((note) => (noteCountByTitle.get(normalizedTitle(note.title)) ?? 0) > 1).map((note) => note.id);
}
