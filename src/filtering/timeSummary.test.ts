import { describe, expect, test } from 'vitest';
import { NoteIndex } from '../indexing/noteIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { createUnparsedNote, folderOf, type ParsedNote } from '../parsing/parsedNote';
import { createFilterEngine } from './filterEngine';
import { EMPTY_FILTER, type FilterState } from './filterState';
import { COPY_DETECTOR, findSharedFileTime, LISTED_NOTE_LIMIT } from './timeSummary';

const JAN_10 = Date.UTC(2026, 0, 10);
const FEB_20 = Date.UTC(2026, 1, 20);
const MAR_05 = Date.UTC(2026, 2, 5);

function note(path: string, fields: Partial<ParsedNote> = {}): ParsedNote {
  return { ...createUnparsedNote({ path, size: 0, lastModified: 0 }, {}), folder: folderOf(path), ...fields };
}

function summarize(notes: ParsedNote[], filter: FilterState = EMPTY_FILTER) {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch(notes);
  index.reassignIdsByPath();
  const engine = createFilterEngine(index);
  return engine.aggregate('timeSummary', engine.match(filter));
}

describe('timeSummary created dates', () => {
  const notes = [
    note('a.md', { created: JAN_10, createdSource: 'frontmatter' }),
    note('2026-01-12.md', { created: Date.UTC(2026, 0, 12), createdSource: 'filename' }),
    note('copied.md', { created: JAN_10, createdSource: 'mtime' }),
    note('b.md', { created: FEB_20, createdSource: 'frontmatter' }),
  ];

  test('counts reliable created dates for coverage and leaves file dates out', () => {
    const summary = summarize(notes);

    expect(summary.noteCount).toBe(4);
    expect(summary.reliableCreatedCount).toBe(3);
  });

  test('splits each month into reliable and file-date counts', () => {
    expect(summarize(notes).createdByMonth).toEqual([
      { period: '2026-01', reliableCount: 2, fileDateCount: 1 },
      { period: '2026-02', reliableCount: 1, fileDateCount: 0 },
    ]);
  });

  test('splits each day into reliable and file-date counts', () => {
    expect(summarize(notes).createdByDay).toEqual([
      { period: '2026-01-10', reliableCount: 1, fileDateCount: 1 },
      { period: '2026-01-12', reliableCount: 1, fileDateCount: 0 },
      { period: '2026-02-20', reliableCount: 1, fileDateCount: 0 },
    ]);
  });

  test('buckets by UTC, so a time late on the last day of a month stays in that month', () => {
    const lateOnJanuary31 = Date.UTC(2026, 0, 31, 23, 30);

    expect(summarize([note('late.md', { created: lateOnJanuary31, createdSource: 'frontmatter' })]).createdByMonth).toEqual([
      { period: '2026-01', reliableCount: 1, fileDateCount: 0 },
    ]);
  });

  test('lists the oldest and newest notes from reliable dates only, and from all dates for the toggle', () => {
    const summary = summarize([...notes, note('older-copy.md', { created: Date.UTC(2025, 0, 1), createdSource: 'mtime' })]);

    expect(summary.oldest.reliable.map((dated) => dated.path)).toEqual(['a.md', '2026-01-12.md', 'b.md']);
    expect(summary.oldest.withFileDates[0]).toMatchObject({ path: 'older-copy.md', isFileDate: true });
    expect(summary.newest.reliable.map((dated) => dated.path)).toEqual(['b.md', '2026-01-12.md', 'a.md']);
  });

  test(`keeps at most ${LISTED_NOTE_LIMIT} notes in each list`, () => {
    const many = Array.from({ length: LISTED_NOTE_LIMIT + 3 }, (_unused, position) =>
      note(`n${position}.md`, { created: JAN_10 + position, createdSource: 'frontmatter', modified: JAN_10 + position }),
    );
    const summary = summarize(many);

    expect(summary.oldest.reliable).toHaveLength(LISTED_NOTE_LIMIT);
    expect(summary.newest.withFileDates).toHaveLength(LISTED_NOTE_LIMIT);
    expect(summary.stalest).toHaveLength(LISTED_NOTE_LIMIT);
  });

  test('follows the filter, like every other view', () => {
    const summary = summarize(notes, { ...EMPTY_FILTER, text: 'b' });

    expect(summary.noteCount).toBe(1);
    expect(summary.createdByMonth).toEqual([{ period: '2026-02', reliableCount: 1, fileDateCount: 0 }]);
  });

  test('returns zero counts and empty lists for no notes', () => {
    const summary = summarize([]);

    expect(summary).toMatchObject({ noteCount: 0, reliableCreatedCount: 0, createdByMonth: [], createdByDay: [], modifiedByMonth: [], stalest: [] });
    expect(summary.oldest).toEqual({ reliable: [], withFileDates: [] });
    expect(summary.sharedFileTime).toBeNull();
  });
});

describe('timeSummary modified dates', () => {
  test('counts modified dates per month whatever their source', () => {
    const summary = summarize([
      note('a.md', { modified: JAN_10 }),
      note('b.md', { modified: MAR_05 }),
      note('c.md', { modified: MAR_05 }),
    ]);

    expect(summary.modifiedByMonth).toEqual([
      { period: '2026-01', noteCount: 1 },
      { period: '2026-03', noteCount: 2 },
    ]);
  });

  test('lists the least recently modified notes first as the stalest', () => {
    const summary = summarize([note('new.md', { modified: MAR_05 }), note('old.md', { modified: JAN_10 })]);

    expect(summary.stalest.map((dated) => dated.path)).toEqual(['old.md', 'new.md']);
  });
});

describe('the copy detector', () => {
  const COPIED_AT = Date.UTC(2026, 5, 1, 12);

  function notesWithFileTimes(fileTimesMs: number[]): ParsedNote[] {
    return fileTimesMs.map((fileModified, position) => note(`note-${String(position).padStart(3, '0')}.md`, { fileModified }));
  }

  test('warns when every note shares one file time, as after a git clone', () => {
    const summary = summarize(notesWithFileTimes(Array.from({ length: COPY_DETECTOR.minNotes }, () => COPIED_AT)));

    expect(summary.sharedFileTime).toEqual({ noteCount: COPY_DETECTOR.minNotes, firstMs: COPIED_AT, lastMs: COPIED_AT });
  });

  test('stays quiet below the minimum note count, even when every note shares one time', () => {
    const summary = summarize(notesWithFileTimes(Array.from({ length: COPY_DETECTOR.minNotes - 1 }, () => COPIED_AT)));

    expect(summary.sharedFileTime).toBeNull();
  });

  test('reads the file time, not a frontmatter modified date that many notes share', () => {
    const sameFrontmatterDate = Array.from({ length: 30 }, (_unused, position) =>
      note(`note-${position}.md`, { modified: JAN_10, fileModified: JAN_10 + position * 3_600_000 }),
    );

    expect(summarize(sameFrontmatterDate).sharedFileTime).toBeNull();
  });

  test('counts times exactly one window apart as one group and a millisecond more as two', () => {
    const twenty = (timeMs: number) => Array.from({ length: 20 }, () => timeMs);
    const windowEdge = [...twenty(COPIED_AT).slice(10), ...twenty(COPIED_AT + COPY_DETECTOR.windowMs).slice(10)];
    const pastWindow = [...twenty(COPIED_AT), ...twenty(COPIED_AT + COPY_DETECTOR.windowMs + 1)];

    expect(findSharedFileTime(windowEdge, 20)?.noteCount).toBe(20);
    expect(findSharedFileTime(pastWindow, 40)?.noteCount).toBe(20);
  });

  test('needs the group to be at least half of the notes', () => {
    const shared = Array.from({ length: 25 }, () => COPIED_AT);
    const spread = Array.from({ length: 26 }, (_unused, position) => COPIED_AT + (position + 1) * 3_600_000);
    const exactlyHalf = Array.from({ length: 25 }, (_unused, position) => COPIED_AT + (position + 1) * 3_600_000);

    expect(findSharedFileTime([...shared, ...spread], 51)).toBeNull();
    expect(findSharedFileTime([...shared, ...exactlyHalf], 50)?.noteCount).toBe(25);
  });

  test('returns null for no times', () => {
    expect(findSharedFileTime([], 0)).toBeNull();
  });
});
