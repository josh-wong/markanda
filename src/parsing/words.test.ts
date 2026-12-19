import { describe, expect, test } from 'vitest';
import { countPhrases } from './words';

describe('countPhrases', () => {
  test('counts 2 and 3 word phrases of consecutive words', () => {
    expect(countPhrases('Graph database design')).toEqual(
      new Map([
        ['graph database', 1],
        ['database design', 1],
        ['graph database design', 1],
      ]),
    );
  });

  test('counts a phrase once for each time it appears', () => {
    expect(countPhrases('machine learning, machine learning')).toEqual(new Map([['machine learning', 2]]));
  });

  test('drops a phrase that starts or ends with a stopword but keeps one with a stopword inside', () => {
    expect(countPhrases('bag of words')).toEqual(new Map([['bag of words', 1]]));
    expect(countPhrases('the cat sat')).toEqual(new Map([['cat sat', 1]]));
  });

  test('ends a phrase at punctuation and at a line break', () => {
    expect(countPhrases('red apples. green pears\nblue plums')).toEqual(
      new Map([
        ['red apples', 1],
        ['green pears', 1],
        ['blue plums', 1],
      ]),
    );
  });

  test('returns no phrases for a single word or for empty text', () => {
    expect(countPhrases('hello')).toEqual(new Map());
    expect(countPhrases('')).toEqual(new Map());
  });

  test('reads a hyphen between words as part of one run', () => {
    expect(countPhrases('graph well-known')).toEqual(
      new Map([
        ['graph well', 1],
        ['well known', 1],
        ['graph well known', 1],
      ]),
    );
  });

  test('ends a run at a hyphen followed by a space', () => {
    expect([...countPhrases('well- known thing').keys()]).toEqual(['known thing']);
  });

  test('ends a run at a lone carriage return or a line separator', () => {
    expect([...countPhrases('red apples\rgreen pears\u2028blue plums').keys()]).toEqual(['red apples', 'green pears', 'blue plums']);
  });

  test('skips phrases made only of numbers, such as the parts of a date', () => {
    expect([...countPhrases('2024-01-15\nversion 2')]).toEqual([['version 2', 1]]);
  });

  test('ends a run at a hyphen or dash that has a space before it', () => {
    expect(countPhrases('red apples - green pears')).toEqual(
      new Map([
        ['red apples', 1],
        ['green pears', 1],
      ]),
    );
  });
});
