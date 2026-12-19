import { describe, expect, test } from 'vitest';
import { walkMarkdown } from './markdownStructure';

function proseOf(body: string): string {
  return walkMarkdown(body, { singleDollarMath: false }).proseText;
}

describe('prose around escapes and character references', () => {
  test.each([
    ['snake\\_case', 'snake_case'],
    ['Tom &amp; Jerry', 'Tom & Jerry'],
    ['AT&amp;T', 'AT&T'],
    ['caf&#233; and caf&#xE9;', 'café and café'],
    ['a&nosuchname;b', 'a&nosuchname;b'],
    ['bad &#0; and &#xD800;', 'bad � and �'],
  ])('%j reads as one run of text, %j', (body, expected) => {
    expect(proseOf(body)).toBe(`\n${expected}`);
  });

  test('a heading keeps an escaped character inside its text', () => {
    const structure = walkMarkdown('# Q\\&A guide', { singleDollarMath: false });
    expect(structure.firstHeadingOneText).toBe('Q&A guide');
  });

  test('code is still left out when an escape sits beside it', () => {
    expect(proseOf('keep\\_this `skip &amp; this`')).toBe('\nkeep_this ');
  });
});

describe('the first heading one title', () => {
  function titleOf(body: string): string | null {
    return walkMarkdown(body, { singleDollarMath: false }).firstHeadingOneText;
  }

  test.each([
    ['# Using `git rebase` well', 'Using git rebase well'],
    ['# `config.yaml`', 'config.yaml'],
    ['Setup `npm`\n=====', 'Setup npm'],
  ])('%j keeps its inline code, %j', (body, expected) => {
    expect(titleOf(body)).toBe(expected);
  });

  test('inline code in a heading stays out of the prose', () => {
    expect(proseOf('# Using `git rebase` well')).toBe('\nUsing \n well');
  });
});

describe('words around inline markup', () => {
  test.each([
    ['**bold**ed', 'bolded'],
    ['un*frigging*believable', 'unfriggingbelievable'],
    ['~~old~~er and _quick_ one', 'older and quick one'],
  ])('%j stays one word when markup sits inside it, %j', (body, expected) => {
    expect(proseOf(body)).toBe(`\n${expected}`);
  });

  test('a link between two words still separates them, on the same line', () => {
    expect(proseOf('see[a link](https://example.com)here')).toBe('\nsee a link here');
  });

  test('a heading marker or a line ending between words still starts a new line', () => {
    expect(proseOf('one\n\n# two')).toBe('\none\ntwo');
  });

  test('a line ending between emphasised words still separates them', () => {
    expect(proseOf('**one**\n**two**')).toBe('\none\ntwo');
  });
});

describe('an escaped hash', () => {
  test.each([
    ['use \\#hashtag here', '\nuse #\nhashtag here'],
    ['use &#35;hashtag here', '\nuse #\nhashtag here'],
    ['C\\#', '\nC#'],
  ])('%j is not followed directly by a word, so it cannot start a tag', (body, expected) => {
    expect(proseOf(body)).toBe(expected);
  });

  test('a heading title keeps an escaped hash against its word', () => {
    const structure = walkMarkdown('# Use \\#hashtag', { singleDollarMath: false });
    expect(structure.firstHeadingOneText).toBe('Use #hashtag');
  });
});
