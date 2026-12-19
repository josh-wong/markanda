import { describe, expect, test } from 'vitest';
import { NoteIndex } from '../indexing/noteIndex';
import { PhraseIndex } from '../indexing/phraseIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { createUnparsedNote, folderOf, type ParsedNote } from '../parsing/parsedNote';
import { createFilterEngine, type FilterEngine } from './filterEngine';
import { EMPTY_FILTER, withoutFacet, type FilterState } from './filterState';
import { naiveMatchPaths } from './naiveMatch';
import { createRandom, randomFilter, randomNotes } from './randomCases';

function note(path: string, fields: Partial<ParsedNote> = {}): ParsedNote {
  return { ...createUnparsedNote({ path, size: 0, lastModified: 0 }, {}), folder: folderOf(path), ...fields };
}

function buildEngine(notes: ParsedNote[]): { index: NoteIndex; engine: FilterEngine } {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch(notes);
  index.reassignIdsByPath();
  return { index, engine: createFilterEngine(index) };
}

function matchedPaths(index: NoteIndex, engine: FilterEngine, filter: FilterState): string[] {
  return [...engine.match(filter).ids.toArray()].map((id) => index.notes[id]?.path as string).sort();
}

describe('match returns the same notes as a naive loop', () => {
  // Sizes either side of 32 and 64 move values between the array and bitset representations.
  const NOTE_COUNTS = [0, 1, 31, 64, 200, 700];
  const FILTERS_PER_INDEX = 400;

  for (const noteCount of NOTE_COUNTS) {
    test(`for random filters over ${noteCount} notes`, () => {
      const random = createRandom(noteCount + 1);
      const notes = randomNotes(noteCount, random);
      const { index, engine } = buildEngine(notes);

      for (let filterNumber = 0; filterNumber < FILTERS_PER_INDEX; filterNumber++) {
        const filter = randomFilter(random);
        const expectedPaths = naiveMatchPaths(notes, filter).sort();
        expect(matchedPaths(index, engine, filter), JSON.stringify(filter)).toEqual(expectedPaths);
      }
    });
  }

  test('after every batch of a scan that is still running', () => {
    const random = createRandom(7);
    const notes = randomNotes(300, random);
    const index = new NoteIndex(new Vocabulary());
    const engine = createFilterEngine(index);

    for (let start = 0; start < notes.length; start += 64) {
      index.addBatch(notes.slice(start, start + 64));
      const notesSoFar = notes.slice(0, start + 64);
      for (let filterNumber = 0; filterNumber < 50; filterNumber++) {
        const filter = randomFilter(random);
        expect(matchedPaths(index, engine, filter), JSON.stringify(filter)).toEqual(naiveMatchPaths(notesSoFar, filter).sort());
      }
    }
  });
});

describe('created-date reliability', () => {
  const notes = [
    note('from-frontmatter.md', { created: Date.UTC(2026, 0, 10), createdSource: 'frontmatter', modified: Date.UTC(2026, 0, 10) }),
    note('from-file-date.md', { created: Date.UTC(2026, 0, 10), createdSource: 'mtime', modified: Date.UTC(2026, 0, 10) }),
  ];
  const january: FilterState['date'] = { field: 'created', from: '2026-01-01', to: '2026-01-31' };

  test('a created-date range skips a note whose created date is its file date', () => {
    const { index, engine } = buildEngine(notes);

    expect(matchedPaths(index, engine, { ...EMPTY_FILTER, date: january })).toEqual(['from-frontmatter.md']);
  });

  test('a created-date range includes file dates when the toggle is on', () => {
    const { index, engine } = buildEngine(notes);

    expect(matchedPaths(index, engine, { ...EMPTY_FILTER, date: january, includeFileDates: true })).toEqual([
      'from-file-date.md',
      'from-frontmatter.md',
    ]);
  });

  test('a modified-date range includes notes whatever their created source', () => {
    const { index, engine } = buildEngine(notes);

    expect(matchedPaths(index, engine, { ...EMPTY_FILTER, date: { ...january, field: 'modified' } })).toHaveLength(2);
  });

  test('the to day is included through its last millisecond', () => {
    const { index, engine } = buildEngine([note('late.md', { created: Date.UTC(2026, 0, 31, 23, 59, 59, 999), createdSource: 'filename' })]);

    expect(matchedPaths(index, engine, { ...EMPTY_FILTER, date: january })).toEqual(['late.md']);
  });
});

describe('text search', () => {
  const notes = [
    note('both.md', { title: 'Both', termCounts: new Map([['garden', 1], ['plan', 2]]) }),
    note('one.md', { title: 'One', termCounts: new Map([['garden', 1]]) }),
    note('titled.md', { title: 'Garden Plan for spring' }),
  ];

  test('a note matches by body only when it holds every word', () => {
    const { index, engine } = buildEngine(notes);

    expect(matchedPaths(index, engine, { ...EMPTY_FILTER, text: 'Garden plan' })).toEqual(['both.md', 'titled.md']);
  });

  test('text with no words matches by title only', () => {
    const { index, engine } = buildEngine([note('punctuation.md', { title: 'What?!' }), note('plain.md')]);

    expect(matchedPaths(index, engine, { ...EMPTY_FILTER, text: '?!' })).toEqual(['punctuation.md']);
  });
});

describe('tags', () => {
  const notes = [
    note('a.md', { tags: ['Project', 'idea'] }),
    note('b.md', { tags: ['project'] }),
    note('c.md', { tags: ['idea'] }),
  ];

  test('any mode matches notes with at least one tag, ignoring letter case', () => {
    const { index, engine } = buildEngine(notes);

    expect(matchedPaths(index, engine, { ...EMPTY_FILTER, tags: { mode: 'any', values: ['PROJECT', 'idea'] } })).toEqual(['a.md', 'b.md', 'c.md']);
  });

  test('all mode matches only notes with every tag', () => {
    const { index, engine } = buildEngine(notes);

    expect(matchedPaths(index, engine, { ...EMPTY_FILTER, tags: { mode: 'all', values: ['project', 'idea'] } })).toEqual(['a.md']);
  });

  test('a parent tag matches notes that carry only a nested tag, but not a tag that merely starts with its name', () => {
    const { index, engine } = buildEngine([
      note('nested.md', { tags: ['Project/Alpha'] }),
      note('similar.md', { tags: ['projects'] }),
    ]);
    const filter: FilterState = { ...EMPTY_FILTER, tags: { mode: 'any', values: ['project'] } };

    expect(matchedPaths(index, engine, filter)).toEqual(['nested.md']);
    expect(matchedPaths(index, engine, filter)).toEqual(naiveMatchPaths([note('nested.md', { tags: ['Project/Alpha'] }), note('similar.md', { tags: ['projects'] })], filter));
  });
});

describe('faceted counts', () => {
  const notes = [
    note('Work/a.md', { tags: ['project'] }),
    note('Work/b.md', { tags: ['idea'] }),
    note('Home/c.md', { tags: ['idea'] }),
  ];
  const filter: FilterState = { ...EMPTY_FILTER, folders: ['Work'], tags: { mode: 'any', values: ['project'] } };

  test('tag counts without the tag facet show what each tag would add within the other facets', () => {
    const { engine } = buildEngine(notes);

    const counts = engine.aggregate('tagCounts', engine.match(withoutFacet(filter, 'tags')));

    expect(counts).toEqual([
      { tag: 'idea', noteCount: 1 },
      { tag: 'project', noteCount: 1 },
    ]);
  });

  test('tag counts with every facet applied count only the matching notes', () => {
    const { engine } = buildEngine(notes);

    expect(engine.aggregate('tagCounts', engine.match(filter))).toEqual([{ tag: 'project', noteCount: 1 }]);
  });
});

test('tag counts spell each tag as on the first note in path order', () => {
  const { engine } = buildEngine([note('b.md', { tags: ['project'] }), note('a.md', { tags: ['Project'] })]);

  expect(engine.aggregate('tagCounts', engine.match(EMPTY_FILTER))).toEqual([{ tag: 'Project', noteCount: 2 }]);
});

test('tag counts leave out a tag made only of separators', () => {
  const { engine } = buildEngine([note('a.md', { tags: ['/', '//', 'project'] })]);

  expect(engine.aggregate('tagCounts', engine.match(EMPTY_FILTER))).toEqual([{ tag: 'project', noteCount: 1 }]);
});

describe('facet counts', () => {
  const notes = [
    note('Daily/a.md', { folder: 'Daily', fm: { status: 'draft', aliases: ['x', 'x', 'y'] } }),
    note('Daily/Archive/b.md', { folder: 'Daily/Archive', fm: { status: 'done' } }),
    note('root.md', { fm: { status: 'draft' } }),
  ];

  test('folder counts credit each note to every folder above it and skip the root', () => {
    const { engine } = buildEngine(notes);

    expect(engine.aggregate('folderCounts', engine.match(EMPTY_FILTER))).toEqual([
      { folder: 'Daily', noteCount: 2 },
      { folder: 'Daily/Archive', noteCount: 1 },
    ]);
  });

  test('frontmatter key counts order the most used key first', () => {
    const { engine } = buildEngine(notes);

    expect(engine.aggregate('frontmatterKeyCounts', engine.match(EMPTY_FILTER))).toEqual([
      { key: 'status', noteCount: 3 },
      { key: 'aliases', noteCount: 1 },
    ]);
  });

  test('frontmatter value counts count a repeated list item once per note', () => {
    const { engine } = buildEngine(notes);

    expect(engine.frontmatterValueCounts('aliases', engine.match(EMPTY_FILTER))).toEqual([
      { value: 'x', noteCount: 1 },
      { value: 'y', noteCount: 1 },
    ]);
  });

  test('frontmatter value counts are empty for a key no note has', () => {
    const { engine } = buildEngine(notes);

    expect(engine.frontmatterValueCounts('missing', engine.match(EMPTY_FILTER))).toEqual([]);
  });

  test('frontmatter value counts follow the matched notes', () => {
    const { engine } = buildEngine(notes);
    const draftsOnly = engine.match({ ...EMPTY_FILTER, fm: [{ key: 'status', op: 'eq', value: 'draft' }] });

    expect(engine.frontmatterValueCounts('status', draftsOnly)).toEqual([{ value: 'draft', noteCount: 2 }]);
  });
});

describe('memoisation', () => {
  test('filters that differ only in order and letter case share one match', () => {
    const { engine } = buildEngine([note('a.md', { tags: ['x'] })]);

    const first = engine.match({ ...EMPTY_FILTER, tags: { mode: 'any', values: ['x', 'Y'] } });
    const second = engine.match({ ...EMPTY_FILTER, tags: { mode: 'any', values: ['y', 'X'] } });

    expect(second).toBe(first);
  });

  test('a view result is reused for the same match', () => {
    const { engine } = buildEngine([note('a.md', { tags: ['x'] })]);
    const matched = engine.match(EMPTY_FILTER);

    expect(engine.aggregate('tagCounts', matched)).toBe(engine.aggregate('tagCounts', matched));
  });

  test('a batch merge makes the next match see the new notes', () => {
    const { index, engine } = buildEngine([note('a.md')]);
    const before = engine.match(EMPTY_FILTER);

    index.addBatch([note('b.md')]);
    const after = engine.match(EMPTY_FILTER);

    expect([before.ids.size, after.ids.size]).toEqual([1, 2]);
  });

  test('aggregating a match from an earlier generation throws', () => {
    const { index, engine } = buildEngine([note('a.md')]);
    const stale = engine.match(EMPTY_FILTER);

    index.addBatch([note('b.md')]);

    expect(() => engine.aggregate('tagCounts', stale)).toThrow('Cannot aggregate a match from index generation 2 in generation 3');
  });
});

describe('overviewTotals', () => {
  test('sums words and bytes and finds the mean and the median of the matching notes', () => {
    const { engine } = buildEngine([
      note('a.md', { words: 10, size: 100 }),
      note('b.md', { words: 20, size: 200 }),
      note('c.md', { words: 90, size: 300 }),
    ]);

    expect(engine.aggregate('overviewTotals', engine.match(EMPTY_FILTER))).toEqual({
      noteCount: 3,
      readNoteCount: 3,
      totalWords: 120,
      totalBytes: 600,
      meanWords: 40,
      medianWords: 20,
    });
  });

  test('takes the median of an even count as the mean of the two middle notes', () => {
    const { engine } = buildEngine([note('a.md', { words: 10 }), note('b.md', { words: 20 })]);

    expect(engine.aggregate('overviewTotals', engine.match(EMPTY_FILTER)).medianWords).toBe(15);
  });

  test('is all zeros when no note matches', () => {
    const { engine } = buildEngine([]);

    expect(engine.aggregate('overviewTotals', engine.match(EMPTY_FILTER))).toEqual({
      noteCount: 0,
      readNoteCount: 0,
      totalWords: 0,
      totalBytes: 0,
      meanWords: 0,
      medianWords: 0,
    });
  });

  test('leaves oversized and unreadable notes out of the mean and median but counts their bytes', () => {
    const { engine } = buildEngine([
      note('a.md', { words: 10, size: 100 }),
      note('b.md', { words: 30, size: 100 }),
      note('big.md', { words: 0, size: 3_000_000, oversized: true }),
      note('bad.md', { words: 0, size: 50, readError: 'denied' }),
    ]);

    expect(engine.aggregate('overviewTotals', engine.match(EMPTY_FILTER))).toEqual({
      noteCount: 4,
      readNoteCount: 2,
      totalWords: 40,
      totalBytes: 3_000_250,
      meanWords: 20,
      medianWords: 20,
    });
  });
});

describe('a phrase filter', () => {
  function buildPhraseEngine() {
    const built = buildEngine([note('a.md', { tags: ['work'] }), note('b.md'), note('c.md', { tags: ['work'] })]);
    // 'graph database' is in a.md and b.md, 'open question' in b.md and c.md.
    const phraseIndex = new PhraseIndex(['graph database', 'open question'], [Uint32Array.of(0, 2), Uint32Array.of(0, 1, 1, 3), Uint32Array.of(1, 1)]);
    return { ...built, phraseIndex };
  }

  test('matches no note while there is no phrase index', () => {
    const { index, engine } = buildPhraseEngine();

    expect(matchedPaths(index, engine, { ...EMPTY_FILTER, phrases: ['graph database'] })).toEqual([]);
  });

  test('matches the notes that use the phrase, whatever its letter case or spacing', () => {
    const { index, engine, phraseIndex } = buildPhraseEngine();
    engine.setPhraseIndex(phraseIndex);

    expect(matchedPaths(index, engine, { ...EMPTY_FILTER, phrases: [' Graph  Database'] })).toEqual(['a.md', 'b.md']);
  });

  test('matches only the notes that use every phrase', () => {
    const { index, engine, phraseIndex } = buildPhraseEngine();
    engine.setPhraseIndex(phraseIndex);

    expect(matchedPaths(index, engine, { ...EMPTY_FILTER, phrases: ['graph database', 'open question'] })).toEqual(['b.md']);
  });

  test('combines with other facets', () => {
    const { index, engine, phraseIndex } = buildPhraseEngine();
    engine.setPhraseIndex(phraseIndex);
    const filter: FilterState = { ...EMPTY_FILTER, tags: { mode: 'any', values: ['work'] }, phrases: ['open question'] };

    expect(matchedPaths(index, engine, filter)).toEqual(['c.md']);
  });

  test('matches again when the phrase index arrives or is freed, though the filter is the same', () => {
    const { index, engine, phraseIndex } = buildPhraseEngine();
    const filter = { ...EMPTY_FILTER, phrases: ['graph database'] };
    expect(matchedPaths(index, engine, filter)).toEqual([]);

    engine.setPhraseIndex(phraseIndex);
    expect(matchedPaths(index, engine, filter)).toEqual(['a.md', 'b.md']);

    engine.setPhraseIndex(null);
    expect(matchedPaths(index, engine, filter)).toEqual([]);
  });

  test('a new phrase index leaves the memoised match of a filter without phrases in place', () => {
    const { engine, phraseIndex } = buildPhraseEngine();
    const before = engine.match(EMPTY_FILTER);

    engine.setPhraseIndex(phraseIndex);

    expect(engine.match(EMPTY_FILTER)).toBe(before);
  });
});
