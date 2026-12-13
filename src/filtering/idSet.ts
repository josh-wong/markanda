/**
 * Sets of note ids. A set holding fewer than one note in 32 is a sorted id array, and a
 * denser one is a bitset with one bit per note, so a value unique to each note costs a few
 * bytes per note instead of a whole bitset. Callers never need to know which one they hold:
 * `intersect`, `union` and `complement` accept either.
 */
export interface IdSet {
  /** Number of notes in the index, which is the bitset length and bounds every id. */
  readonly noteCount: number;
  readonly size: number;
  has(id: number): boolean;
  /** Calls `visit` once per id, in ascending order. */
  forEach(visit: (id: number) => void): void;
  /** The ids in ascending order, as a new array. */
  toArray(): Uint32Array;
}

const BITS_PER_WORD = 32;

/** True when a set of `size` ids is sparse enough to store as an array. */
function isSparse(size: number, noteCount: number): boolean {
  return size * BITS_PER_WORD < noteCount;
}

class SortedIds implements IdSet {
  constructor(
    readonly noteCount: number,
    readonly ids: Uint32Array,
  ) {}

  get size(): number {
    return this.ids.length;
  }

  has(id: number): boolean {
    return binarySearch(this.ids, id) !== -1;
  }

  forEach(visit: (id: number) => void): void {
    for (const id of this.ids) {
      visit(id);
    }
  }

  toArray(): Uint32Array {
    return this.ids.slice();
  }
}

class Bitset implements IdSet {
  private cachedSize = -1;

  /** Bits past `noteCount` in the last word are always zero. */
  constructor(
    readonly noteCount: number,
    readonly words: Uint32Array,
  ) {}

  get size(): number {
    if (this.cachedSize === -1) {
      let bitCount = 0;
      for (const word of this.words) {
        bitCount += countBits(word);
      }
      this.cachedSize = bitCount;
    }
    return this.cachedSize;
  }

  has(id: number): boolean {
    return id < this.noteCount && ((this.words[id >>> 5] as number) & (1 << (id & 31))) !== 0;
  }

  forEach(visit: (id: number) => void): void {
    for (let wordIndex = 0; wordIndex < this.words.length; wordIndex++) {
      let word = this.words[wordIndex] as number;
      while (word !== 0) {
        const lowestBit = word & -word;
        visit(wordIndex * BITS_PER_WORD + 31 - Math.clz32(lowestBit));
        word ^= lowestBit;
      }
    }
  }

  toArray(): Uint32Array {
    const ids = new Uint32Array(this.size);
    let position = 0;
    this.forEach((id) => {
      ids[position++] = id;
    });
    return ids;
  }
}

/** Expects ids in strictly ascending order, each below `noteCount`. Picks the representation by density. */
export function idSetFromSortedIds(sortedIds: ArrayLike<number>, noteCount: number): IdSet {
  if (isSparse(sortedIds.length, noteCount)) {
    return new SortedIds(noteCount, Uint32Array.from(sortedIds));
  }
  const words = createWords(noteCount);
  for (let position = 0; position < sortedIds.length; position++) {
    setBit(words, sortedIds[position] as number);
  }
  return new Bitset(noteCount, words);
}

/** Accepts ids in any order and with repeats, each below `noteCount`. Picks the representation by density. */
export function idSetFromIds(ids: ArrayLike<number>, noteCount: number): IdSet {
  if (!isSparse(ids.length, noteCount)) {
    const words = createWords(noteCount);
    for (let position = 0; position < ids.length; position++) {
      setBit(words, ids[position] as number);
    }
    return new Bitset(noteCount, words);
  }
  const sortedIds = Uint32Array.from(ids).sort();
  return new SortedIds(noteCount, withoutRepeats(sortedIds));
}

export function emptyIdSet(noteCount: number): IdSet {
  return new SortedIds(noteCount, new Uint32Array(0));
}

/** Every id from 0 to `noteCount - 1`. */
export function fullIdSet(noteCount: number): IdSet {
  return complement(emptyIdSet(noteCount));
}

/** Ids in both sets. Throws when the sets come from indexes of different sizes. */
export function intersect(first: IdSet, second: IdSet): IdSet {
  const noteCount = sharedNoteCount(first, second);
  if (first instanceof Bitset && second instanceof Bitset) {
    const words = new Uint32Array(first.words.length);
    for (let index = 0; index < words.length; index++) {
      words[index] = (first.words[index] as number) & (second.words[index] as number);
    }
    return new Bitset(noteCount, words);
  }
  // At least one side is an array, so the result is no larger than that array.
  const [sparse, other] = first instanceof SortedIds ? [first, second] : [second as SortedIds, first];
  return new SortedIds(noteCount, sparse.ids.filter((id) => other.has(id)));
}

/** Ids in either set. Throws when the sets come from indexes of different sizes. */
export function union(first: IdSet, second: IdSet): IdSet {
  const noteCount = sharedNoteCount(first, second);
  if (first instanceof SortedIds && second instanceof SortedIds) {
    return idSetFromSortedIds(mergeSortedIds(first.ids, second.ids), noteCount);
  }
  const words = createWords(noteCount);
  for (const set of [first, second]) {
    if (set instanceof Bitset) {
      for (let index = 0; index < words.length; index++) {
        words[index] = (words[index] as number) | (set.words[index] as number);
      }
    } else {
      set.forEach((id) => setBit(words, id));
    }
  }
  return new Bitset(noteCount, words);
}

/** Ids from 0 to `noteCount - 1` that are not in the set. */
export function complement(set: IdSet): IdSet {
  const words = createWords(set.noteCount);
  words.fill(0xffffffff);
  clearBitsPastEnd(words, set.noteCount);
  set.forEach((id) => {
    words[id >>> 5] = (words[id >>> 5] as number) & ~(1 << (id & 31));
  });
  const remaining = new Bitset(set.noteCount, words);
  return isSparse(remaining.size, set.noteCount) ? new SortedIds(set.noteCount, remaining.toArray()) : remaining;
}

function sharedNoteCount(first: IdSet, second: IdSet): number {
  if (first.noteCount !== second.noteCount) {
    throw new Error(`Cannot combine id sets over ${first.noteCount} and ${second.noteCount} notes`);
  }
  return first.noteCount;
}

function createWords(noteCount: number): Uint32Array {
  return new Uint32Array(Math.ceil(noteCount / BITS_PER_WORD));
}

function setBit(words: Uint32Array, id: number): void {
  words[id >>> 5] = (words[id >>> 5] as number) | (1 << (id & 31));
}

function clearBitsPastEnd(words: Uint32Array, noteCount: number): void {
  const usedBitsInLastWord = noteCount % BITS_PER_WORD;
  if (usedBitsInLastWord !== 0) {
    const lastIndex = words.length - 1;
    words[lastIndex] = (words[lastIndex] as number) & ((2 ** usedBitsInLastWord - 1) >>> 0);
  }
}

/** Hamming weight by the standard SWAR reduction. */
function countBits(word: number): number {
  let bits = word - ((word >>> 1) & 0x55555555);
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return (Math.imul((bits + (bits >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24) & 0xff;
}

function binarySearch(sortedIds: Uint32Array, id: number): number {
  let low = 0;
  let high = sortedIds.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const middleId = sortedIds[middle] as number;
    if (middleId === id) {
      return middle;
    }
    if (middleId < id) {
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return -1;
}

function mergeSortedIds(first: Uint32Array, second: Uint32Array): Uint32Array {
  const merged = new Uint32Array(first.length + second.length);
  let firstIndex = 0;
  let secondIndex = 0;
  let mergedLength = 0;
  while (firstIndex < first.length || secondIndex < second.length) {
    const firstId = firstIndex < first.length ? (first[firstIndex] as number) : Infinity;
    const secondId = secondIndex < second.length ? (second[secondIndex] as number) : Infinity;
    const smallerId = Math.min(firstId, secondId);
    if (firstId === smallerId) firstIndex++;
    if (secondId === smallerId) secondIndex++;
    merged[mergedLength++] = smallerId;
  }
  return merged.subarray(0, mergedLength);
}

function withoutRepeats(sortedIds: Uint32Array): Uint32Array {
  let uniqueLength = 0;
  for (let index = 0; index < sortedIds.length; index++) {
    if (index === 0 || sortedIds[index] !== sortedIds[index - 1]) {
      sortedIds[uniqueLength++] = sortedIds[index] as number;
    }
  }
  return sortedIds.subarray(0, uniqueLength);
}
