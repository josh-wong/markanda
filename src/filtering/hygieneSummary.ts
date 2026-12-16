import type { NoteIndex } from '../indexing/noteIndex';
import { compareStrings } from './filterState';
import { HYGIENE_FLAGS, normalizedTitle, type HygieneFlag } from './hygiene';
import { intersect, type IdSet } from './idSet';

/** Cap on notes listed per flag; the total stays in `noteCount`. */
export const SHOWN_HYGIENE_NOTES = 20;

export interface FlaggedNote {
  path: string;
  title: string;
}

export interface HygieneGroup {
  flag: HygieneFlag;
  /** Matching notes with the flag. */
  noteCount: number;
  /** Capped at `SHOWN_HYGIENE_NOTES`. In id order, except duplicate titles, which sit together by title. */
  notes: FlaggedNote[];
}

export interface HygieneSummary {
  /** One group per flag, in `HYGIENE_FLAGS` order, whether or not any note has it. */
  groups: HygieneGroup[];
}

/**
 * The matching notes that carry each hygiene flag. A duplicate title is judged against every
 * note, not only the matching ones, since two notes share a title whatever the filter says.
 * An empty `ids` gives every group with a count of zero.
 */
export function summarizeHygiene(index: NoteIndex, ids: IdSet): HygieneSummary {
  const groups = HYGIENE_FLAGS.map((flag): HygieneGroup => {
    const flaggedIds = intersect(ids, index.hygieneIds(flag)).toArray();
    const flaggedNotes = Array.from(flaggedIds, (id) => index.notes[id]!);
    if (flag === 'duplicate-title') {
      flaggedNotes.sort((first, second) => compareStrings(normalizedTitle(first.title), normalizedTitle(second.title)) || first.id - second.id);
    }
    return {
      flag,
      noteCount: flaggedNotes.length,
      notes: flaggedNotes.slice(0, SHOWN_HYGIENE_NOTES).map(({ path, title }) => ({ path, title })),
    };
  });
  return { groups };
}
