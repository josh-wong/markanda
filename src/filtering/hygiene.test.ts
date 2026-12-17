import { describe, expect, it } from 'vitest';
import { parseFixture, parseText } from '../../fixtures/fixtureNotes';
import { NoteIndex } from '../indexing/noteIndex';
import { Vocabulary } from '../indexing/vocabulary';
import { createUnparsedNote, type ParsedNote } from '../parsing/parsedNote';
import { createFilterEngine } from './filterEngine';
import { EMPTY_FILTER, withoutFacet } from './filterState';
import { LONG_FROM_WORDS, STUB_BELOW_WORDS, idsWithHygieneFlag, type HygieneFlag } from './hygiene';
import { fullIdSet } from './idSet';
import { summarizeHygiene } from './hygieneSummary';

function indexOf(notes: ParsedNote[]): NoteIndex {
  const index = new NoteIndex(new Vocabulary());
  index.addBatch(notes);
  index.reassignIdsByPath();
  return index;
}

function pathsWithFlag(index: NoteIndex, flag: HygieneFlag): string[] {
  return idsWithHygieneFlag(index.notes, flag).map((id) => index.notes[id]!.path);
}

const wordsOf = (count: number) => Array.from({ length: count }, () => 'word').join(' ');

describe('the edge-case fixtures', () => {
  const index = indexOf([
    parseFixture('edge-cases', 'duplicate-titles/a/Meeting.md'),
    parseFixture('edge-cases', 'duplicate-titles/b/Meeting.md'),
    parseFixture('edge-cases', 'invalid-yaml.md'),
    parseFixture('edge-cases', 'json-frontmatter.md'),
    parseFixture('edge-cases', 'crlf.md'),
  ]);

  it('flags both notes that share a title', () => {
    expect(pathsWithFlag(index, 'duplicate-title')).toEqual(['duplicate-titles/a/Meeting.md', 'duplicate-titles/b/Meeting.md']);
  });

  it('flags only the note whose YAML did not parse as invalid frontmatter', () => {
    expect(pathsWithFlag(index, 'invalid-frontmatter')).toEqual(['invalid-yaml.md']);
  });

  it('does not call a note with invalid or JSON frontmatter one without frontmatter', () => {
    expect(pathsWithFlag(index, 'no-frontmatter')).not.toContain('invalid-yaml.md');
    expect(pathsWithFlag(index, 'no-frontmatter')).not.toContain('json-frontmatter.md');
  });
});

describe('word-count thresholds', () => {
  const index = indexOf([
    parseText('', {}, 'empty.md'),
    parseText(wordsOf(STUB_BELOW_WORDS - 1), {}, 'just-a-stub.md'),
    parseText(wordsOf(STUB_BELOW_WORDS), {}, 'not-a-stub.md'),
    parseText(wordsOf(LONG_FROM_WORDS - 1), {}, 'not-long.md'),
    parseText(wordsOf(LONG_FROM_WORDS), {}, 'long.md'),
  ]);

  it('flags empty notes and notes just under the stub limit', () => {
    expect(pathsWithFlag(index, 'stub')).toEqual(['empty.md', 'just-a-stub.md']);
  });

  it('flags notes from the long limit up', () => {
    expect(pathsWithFlag(index, 'long')).toEqual(['long.md']);
  });
});

describe('duplicate titles', () => {
  it('match without regard to letter case or surrounding space', () => {
    const index = indexOf([parseText('# Plan', {}, 'a.md'), parseText('#  plan ', {}, 'b.md'), parseText('# Other', {}, 'c.md')]);
    expect(pathsWithFlag(index, 'duplicate-title')).toEqual(['a.md', 'b.md']);
  });

  it('flag two notes whose real H1 equals their file name', () => {
    const index = indexOf([parseText('# Meeting', {}, 'a/Meeting.md'), parseText('# Meeting', {}, 'b/Meeting.md')]);
    expect(pathsWithFlag(index, 'duplicate-title')).toEqual(['a/Meeting.md', 'b/Meeting.md']);
  });

  it('flag two notes whose frontmatter title equals their file name', () => {
    const index = indexOf([
      parseText('---\ntitle: Meeting\n---\nBody.', {}, 'a/Meeting.md'),
      parseText('---\ntitle: Meeting\n---\nBody.', {}, 'b/Meeting.md'),
    ]);
    expect(pathsWithFlag(index, 'duplicate-title')).toEqual(['a/Meeting.md', 'b/Meeting.md']);
  });

  it('do not match a real title against a file name title with the same text', () => {
    const index = indexOf([parseText('# Meeting', {}, 'a/Meeting.md'), parseText('Body.', {}, 'b/Meeting.md')]);
    expect(pathsWithFlag(index, 'duplicate-title')).toEqual([]);
  });

  it('skip notes titled only by their file name, such as several index.md files', () => {
    const index = indexOf([parseText('Intro.', {}, 'a/index.md'), parseText('Intro.', {}, 'b/index.md')]);
    expect(pathsWithFlag(index, 'duplicate-title')).toEqual([]);
  });
});

describe('unread notes', () => {
  const unreadNotes = [
    createUnparsedNote({ path: 'big.md', size: 3_000_000, lastModified: 0 }, { oversized: true }),
    createUnparsedNote({ path: 'locked.md', size: 10, lastModified: 0 }, { readError: 'denied' }),
  ];
  const index = indexOf(unreadNotes);

  it('are not called empty or without frontmatter, because they were never read', () => {
    for (const flag of ['stub', 'long', 'no-frontmatter', 'invalid-frontmatter'] as const) {
      expect(pathsWithFlag(index, flag), flag).toEqual([]);
    }
  });
});

describe('summarizeHygiene', () => {
  const index = indexOf([
    parseText('# Weekly plan\n\nA short stub.', {}, 'a/Plan.md'),
    parseText('# Weekly plan\n\nA short stub too.', {}, 'b/Plan.md'),
    parseText(`---\ntitle: Full\n---\n\n${wordsOf(STUB_BELOW_WORDS)}`, {}, 'full.md'),
  ]);

  it('lists every group, in flag order, even with no notes', () => {
    const { groups } = summarizeHygiene(index, fullIdSet(index.noteCount));
    expect(groups.map(({ flag, noteCount }) => [flag, noteCount])).toEqual([
      ['stub', 2],
      ['long', 0],
      ['duplicate-title', 2],
      ['no-frontmatter', 2],
      ['invalid-frontmatter', 0],
    ]);
  });

  it('counts only matching notes but judges duplicates against every note', () => {
    const engine = createFilterEngine(index);
    const matched = engine.match({ ...EMPTY_FILTER, folders: ['a'] });
    const duplicates = engine.aggregate('hygieneSummary', matched).groups.find(({ flag }) => flag === 'duplicate-title');
    expect(duplicates?.notes.map(({ path }) => path)).toEqual(['a/Plan.md']);
  });

  it('gives zero counts for no matching notes', () => {
    const engine = createFilterEngine(index);
    const matched = engine.match({ ...EMPTY_FILTER, folders: ['missing'] });
    expect(engine.aggregate('hygieneSummary', matched).groups.every(({ noteCount }) => noteCount === 0)).toBe(true);
  });
});

describe('the hygiene filter facet', () => {
  it('matches the notes behind a flag', () => {
    const index = indexOf([parseText('# Plan', {}, 'a.md'), parseText('# Plan', {}, 'b.md'), parseText(`# Solo\n\n${wordsOf(40)}`, {}, 'c.md')]);
    const engine = createFilterEngine(index);
    const matched = engine.match({ ...EMPTY_FILTER, hygiene: 'duplicate-title' });
    expect([...matched.ids.toArray()].map((id) => index.notes[id]!.path)).toEqual(['a.md', 'b.md']);
  });

  it('keeps every group counted when the hygiene facet is left out of the match', () => {
    const index = indexOf([parseText('# Plan', {}, 'a.md'), parseText('# Plan', {}, 'b.md'), parseText(`# Solo\n\n${wordsOf(40)}`, {}, 'c.md')]);
    const engine = createFilterEngine(index);
    const filter = { ...EMPTY_FILTER, hygiene: 'duplicate-title' as const };
    const countOf = (flag: HygieneFlag, matched: ReturnType<typeof engine.match>) =>
      engine.aggregate('hygieneSummary', matched).groups.find((group) => group.flag === flag)!.noteCount;
    expect([countOf('no-frontmatter', engine.match(filter)), countOf('no-frontmatter', engine.match(withoutFacet(filter, 'hygiene')))]).toEqual([2, 3]);
  });
});
