import { describe, expect, test } from 'vitest';
import { dedupeTags, extractInlineTags, tagsFromFrontmatter, wikilinksToDisplayText } from './tags';

const KEYS = ['tags', 'tag'];

describe('tagsFromFrontmatter', () => {
  test('a list keeps each item whole and drops a leading #', () => {
    expect(tagsFromFrontmatter({ tags: ['#a', 'b c', 3] }, KEYS)).toEqual(['a', 'b c', '3']);
  });

  test.each(['a, b', 'a b', 'a,b'])('the string %j splits on commas and spaces', (value) => {
    expect(tagsFromFrontmatter({ tag: value }, KEYS)).toEqual(['a', 'b']);
  });

  test('keys match without regard to case and both keys contribute', () => {
    expect(tagsFromFrontmatter({ Tags: ['a'], tag: 'b' }, KEYS)).toEqual(['a', 'b']);
  });

  test('a custom key list replaces the defaults', () => {
    expect(tagsFromFrontmatter({ tags: ['a'], keywords: ['k'] }, ['keywords'])).toEqual(['k']);
  });

  test('null frontmatter and non-list, non-string values give no tags', () => {
    expect(tagsFromFrontmatter(null, KEYS)).toEqual([]);
    expect(tagsFromFrontmatter({ tags: { nested: 1 } }, KEYS)).toEqual([]);
  });
});

describe('extractInlineTags', () => {
  test('nested tags are kept whole', () => {
    expect(extractInlineTags('see #projects/garden/2026 now')).toEqual(['projects/garden/2026']);
  });

  test('a tag must not follow a word character', () => {
    expect(extractInlineTags('issue#42 and a#b and (#ok)')).toEqual(['ok']);
  });

  test('a tag needs a non-digit, so numbers and dates are skipped', () => {
    expect(extractInlineTags('#2026 #1/2 #2026-01-05 #y2k')).toEqual(['y2k']);
  });

  test.each(['#fff', '#FFFF', '#a1b2c3', '#a1b2c3d4'])('the hex colour %s is skipped', (colour) => {
    expect(extractInlineTags(`colour ${colour} here`)).toEqual([]);
  });

  test('five hex digits is a tag because no colour has that length', () => {
    expect(extractInlineTags('#abcde')).toEqual(['abcde']);
  });

  test('wikilink headings and aliases never produce tags', () => {
    expect(extractInlineTags('[[#Heading]] [[note|#alias]] ![[embed#part]] #real')).toEqual(['real']);
  });

  test('trailing punctuation and separators are not part of the tag', () => {
    expect(extractInlineTags('#done, #next/. #end-')).toEqual(['done', 'next', 'end']);
  });

  test('text without tags gives an empty list', () => {
    expect(extractInlineTags('')).toEqual([]);
  });
});

describe('dedupeTags', () => {
  test('keeps the first spelling of tags that differ only by case', () => {
    expect(dedupeTags(['Project', 'project', 'PROJECT', 'other'])).toEqual(['Project', 'other']);
  });
});

describe('wikilinksToDisplayText', () => {
  test('uses the alias, else the target without its heading, and drops embeds', () => {
    expect(wikilinksToDisplayText('a [[Note#Part]] b [[Note|shown]] c ![[image.png]] d')).toBe(
      'a Note b shown c   d',
    );
  });
});
