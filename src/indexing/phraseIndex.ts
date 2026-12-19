import type { ParsedNote } from '../parsing/parsedNote';
import { Vocabulary } from './vocabulary';
import type { NoteIndex } from './noteIndex';

/** Phrases used fewer times than this across the whole folder are dropped from every note (V5). */
export const MIN_PHRASE_OCCURRENCES = 3;

/** The phrases that survived pruning, with each note's counts of them. It lives in memory only and is never cached. */
export class PhraseIndex {
  constructor(
    private readonly phrases: readonly string[],
    /** Per note id, pairs of `[phraseId, count, ...]` in phrase id order. Undefined for a note with no surviving phrase. */
    private readonly vectors: readonly (Uint32Array | undefined)[],
  ) {}

  get phraseCount(): number {
    return this.phrases.length;
  }

  phraseOf(phraseId: number): string | undefined {
    return this.phrases[phraseId];
  }

  /** Empty for a note with no surviving phrase and for an id no note has. */
  vectorOf(noteId: number): Uint32Array {
    return this.vectors[noteId] ?? EMPTY_VECTOR;
  }
}

const EMPTY_VECTOR = new Uint32Array(0);

/**
 * Collects the phrases of every batch, then prunes by global count. Phrases are interned as ids on
 * arrival, so the raw per-note string maps are freed batch by batch instead of all being held at once.
 */
export class PhraseIndexBuilder {
  private vocabulary = new Vocabulary();
  private occurrencesByPhraseId: number[] = [];
  private readonly rawVectorsByPath = new Map<string, Uint32Array>();

  /** Notes without `phraseCounts` add nothing. */
  addBatch(parsedNotes: readonly ParsedNote[]): void {
    for (const { path, phraseCounts } of parsedNotes) {
      if (!phraseCounts || phraseCounts.size === 0) {
        continue;
      }
      const vector = new Uint32Array(phraseCounts.size * 2);
      let position = 0;
      for (const [phrase, count] of phraseCounts) {
        const phraseId = this.vocabulary.intern(phrase);
        this.occurrencesByPhraseId[phraseId] = (this.occurrencesByPhraseId[phraseId] ?? 0) + count;
        vector[position++] = phraseId;
        vector[position++] = count;
      }
      this.rawVectorsByPath.set(path, vector);
    }
  }

  /**
   * Drops phrases below `MIN_PHRASE_OCCURRENCES` and gives the survivors dense ids, then files each
   * vector under the note's id in `noteIndex`. A path no note has, such as a file deleted since the
   * scan, is skipped. The builder is empty afterwards, so it can start a new folder.
   */
  finish(noteIndex: NoteIndex): PhraseIndex {
    const survivingPhrases: string[] = [];
    const newIdsByOldId = new Map<number, number>();
    this.occurrencesByPhraseId.forEach((occurrences, oldId) => {
      if (occurrences >= MIN_PHRASE_OCCURRENCES) {
        newIdsByOldId.set(oldId, survivingPhrases.length);
        survivingPhrases.push(this.vocabulary.termOf(oldId) as string);
      }
    });
    const vectors: (Uint32Array | undefined)[] = new Array(noteIndex.noteCount);
    for (const [path, rawVector] of this.rawVectorsByPath) {
      const note = noteIndex.noteAtPath(path);
      if (note) {
        vectors[note.id] = prunedVector(rawVector, newIdsByOldId);
      }
    }
    this.vocabulary = new Vocabulary();
    this.occurrencesByPhraseId = [];
    this.rawVectorsByPath.clear();
    return new PhraseIndex(survivingPhrases, vectors);
  }
}

/** Undefined when no phrase of the vector survived. */
function prunedVector(rawVector: Uint32Array, newIdsByOldId: ReadonlyMap<number, number>): Uint32Array | undefined {
  const pairs: [number, number][] = [];
  for (let position = 0; position < rawVector.length; position += 2) {
    const newId = newIdsByOldId.get(rawVector[position] as number);
    if (newId !== undefined) {
      pairs.push([newId, rawVector[position + 1] as number]);
    }
  }
  if (pairs.length === 0) {
    return undefined;
  }
  pairs.sort(([firstId], [secondId]) => firstId - secondId);
  return Uint32Array.from(pairs.flat());
}
