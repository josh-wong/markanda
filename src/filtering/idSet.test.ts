import { describe, expect, test } from 'vitest';
import { complement, emptyIdSet, fullIdSet, idSetFromIds, idSetFromSortedIds, intersect, union, type IdSet } from './idSet';
import { createRandom } from './randomCases';

function idsOf(set: IdSet): number[] {
  return [...set.toArray()];
}

function randomSortedIds(random: () => number, noteCount: number, density: number): number[] {
  return Array.from({ length: noteCount }, (_, id) => id).filter(() => random() < density);
}

describe('representation', () => {
  test('a set holding fewer than one note in 32 is stored as a sorted array', () => {
    const set = idSetFromSortedIds([3, 40], 100);

    expect(set.constructor.name).toBe('SortedIds');
  });

  test('a set holding one note in 32 or more is stored as a bitset', () => {
    const set = idSetFromSortedIds([3, 40, 70, 99], 100);

    expect(set.constructor.name).toBe('Bitset');
  });

  test('both representations report the same ids, size and membership', () => {
    const sparse = idSetFromSortedIds([5, 33, 64], 1000);
    const dense = idSetFromSortedIds([5, 33, 64], 64 + 1);

    expect([idsOf(sparse), sparse.size, sparse.has(33), sparse.has(34)]).toEqual([[5, 33, 64], 3, true, false]);
    expect([idsOf(dense), dense.size, dense.has(33), dense.has(34)]).toEqual([[5, 33, 64], 3, true, false]);
  });

  test('idSetFromIds sorts the ids and drops repeats', () => {
    expect(idsOf(idSetFromIds([9, 2, 9, 4], 1000))).toEqual([2, 4, 9]);
    expect(idsOf(idSetFromIds([9, 2, 9, 4], 10))).toEqual([2, 4, 9]);
  });

  test('an id at or past the note count is never a member of a bitset', () => {
    const set = fullIdSet(40);

    expect([set.size, set.has(39), set.has(40), set.has(63)]).toEqual([40, true, false, false]);
  });
});

describe('set operations match a plain Set for every pair of representations', () => {
  // Densities on either side of 1 in 32, so each pair mixes arrays and bitsets.
  const DENSITIES = [0.005, 0.02, 0.2, 0.9];
  const NOTE_COUNTS = [1, 31, 32, 33, 100, 1000];

  for (const noteCount of NOTE_COUNTS) {
    test(`over ${noteCount} notes`, () => {
      const random = createRandom(noteCount);
      for (const firstDensity of DENSITIES) {
        for (const secondDensity of DENSITIES) {
          const firstIds = randomSortedIds(random, noteCount, firstDensity);
          const secondIds = randomSortedIds(random, noteCount, secondDensity);
          const first = idSetFromSortedIds(firstIds, noteCount);
          const second = idSetFromSortedIds(secondIds, noteCount);
          const secondLookup = new Set(secondIds);
          const firstLookup = new Set(firstIds);
          const everyId = Array.from({ length: noteCount }, (_, id) => id);

          const context = `densities ${firstDensity} and ${secondDensity}`;
          expect(idsOf(intersect(first, second)), context).toEqual(firstIds.filter((id) => secondLookup.has(id)));
          expect(idsOf(union(first, second)), context).toEqual(everyId.filter((id) => firstLookup.has(id) || secondLookup.has(id)));
          expect(idsOf(complement(first)), context).toEqual(everyId.filter((id) => !firstLookup.has(id)));
          expect(intersect(first, second).size, context).toBe(firstIds.filter((id) => secondLookup.has(id)).length);
        }
      }
    });
  }
});

test('the empty and full sets of zero notes are both empty', () => {
  expect([emptyIdSet(0).size, fullIdSet(0).size]).toEqual([0, 0]);
});

test('combining sets over different note counts throws', () => {
  expect(() => intersect(emptyIdSet(10), emptyIdSet(11))).toThrow('Cannot combine id sets over 10 and 11 notes');
  expect(() => union(fullIdSet(10), fullIdSet(11))).toThrow('Cannot combine id sets over 10 and 11 notes');
});
