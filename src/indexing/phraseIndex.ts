import type { ParsedNote } from '../parsing/parsedNote';
import { Vocabulary } from './vocabulary';
import type { NoteIndex } from './noteIndex';

/** Phrases used fewer times than this across the whole folder are dropped from every note (V5). */
export const MIN_PHRASE_OCCURRENCES = 3;

/** The phrases that survived pruning, with each note's counts of them. It lives in memory only and is never cached. */
export class PhraseIndex {
  // Built on the first lookup, since only a phrase filter needs it.
  private phraseIdsByPhrase: Map<string, number> | null = null;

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

  /**
   * Ids of the notes whose vector holds the phrase, ascending. The phrase is compared as stored:
   * lowercase words joined by single spaces. Empty for a phrase that did not survive pruning.
   */
  noteIdsUsing(phrase: string): number[] {
    this.phraseIdsByPhrase ??= new Map(this.phrases.map((candidate, phraseId) => [candidate, phraseId]));
    const phraseId = this.phraseIdsByPhrase.get(phrase);
    if (phraseId === undefined) {
      return [];
    }
    const noteIds: number[] = [];
    this.vectors.forEach((vector, noteId) => {
      if (vector && vectorHolds(vector, phraseId)) {
        noteIds.push(noteId);
      }
    });
    return noteIds;
  }
}

const EMPTY_VECTOR = new Uint32Array(0);

/** Binary search over the even positions, which hold phrase ids in ascending order. */
function vectorHolds(vector: Uint32Array, phraseId: number): boolean {
  let low = 0;
  let high = vector.length / 2 - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const middleId = vector[middle * 2] as number;
    if (middleId === phraseId) {
      return true;
    }
    if (middleId < phraseId) {
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return false;
}

/** How many distinct phrases the builder holds before it drops the ones seen only once (about 100 MB). */
const MAX_PHRASES_BEFORE_COMPACTION = 500_000;

/**
 * Collects the phrases of every batch, then prunes by global count. Phrases are interned as ids on
 * arrival, so the raw per-note string maps are freed batch by batch instead of all being held at once.
 *
 * Most distinct phrases of real prose are used once, so keeping them all until `finish` would hold
 * several times what survives. Past `maxPhrasesBeforeCompaction` distinct phrases, a batch ends by
 * dropping every phrase seen once so far. A phrase dropped that way and seen again later restarts
 * its count, so a phrase near the threshold can be undercounted by one drop per compaction.
 */
export class PhraseIndexBuilder {
  private vocabulary = new Vocabulary();
  private occurrencesByPhraseId: number[] = [];
  private readonly rawVectorsByPath = new Map<string, Uint32Array>();
  private compactionThreshold: number;

  constructor(private readonly maxPhrasesBeforeCompaction = MAX_PHRASES_BEFORE_COMPACTION) {
    this.compactionThreshold = maxPhrasesBeforeCompaction;
  }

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
    if (this.vocabulary.size > this.compactionThreshold) {
      this.dropPhrasesBelow(2);
      // Without this, a folder whose phrases mostly repeat would compact after every batch.
      this.compactionThreshold = Math.max(this.maxPhrasesBeforeCompaction, this.vocabulary.size * 2);
    }
  }

  /**
   * Drops phrases below `MIN_PHRASE_OCCURRENCES` and gives the survivors dense ids, then files each
   * vector under the note's id in `noteIndex`. A path no note has, such as a file deleted since the
   * scan, is skipped. The builder is empty afterwards, so it can start a new folder.
   */
  finish(noteIndex: NoteIndex): PhraseIndex {
    this.dropPhrasesBelow(MIN_PHRASE_OCCURRENCES);
    const vectors: (Uint32Array | undefined)[] = new Array(noteIndex.noteCount);
    for (const [path, vector] of this.rawVectorsByPath) {
      const note = noteIndex.noteAtPath(path);
      if (note) {
        vectors[note.id] = vector;
      }
    }
    const survivingPhrases = this.vocabulary.termsFrom(0);
    this.vocabulary = new Vocabulary();
    this.occurrencesByPhraseId = [];
    this.rawVectorsByPath.clear();
    this.compactionThreshold = this.maxPhrasesBeforeCompaction;
    return new PhraseIndex(survivingPhrases, vectors);
  }

  /** Renumbers the surviving phrases from 0 and rewrites every vector to match, dropping vectors left empty. */
  private dropPhrasesBelow(minOccurrences: number): void {
    const survivingVocabulary = new Vocabulary();
    const survivingOccurrences: number[] = [];
    const newIdsByOldId = new Map<number, number>();
    this.occurrencesByPhraseId.forEach((occurrences, oldId) => {
      if (occurrences >= minOccurrences) {
        newIdsByOldId.set(oldId, survivingVocabulary.intern(this.vocabulary.termOf(oldId) as string));
        survivingOccurrences.push(occurrences);
      }
    });
    for (const [path, rawVector] of this.rawVectorsByPath) {
      const vector = prunedVector(rawVector, newIdsByOldId);
      if (vector) {
        this.rawVectorsByPath.set(path, vector);
      } else {
        this.rawVectorsByPath.delete(path);
      }
    }
    this.vocabulary = survivingVocabulary;
    this.occurrencesByPhraseId = survivingOccurrences;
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
